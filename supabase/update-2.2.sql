BEGIN;
-- Retain the tested per-tour calculator. The wrapper allocates daily allowances
-- incrementally, without rewriting immutable historical settlements.
DO $$
BEGIN
 IF to_regprocedure('public.preview_expenses_base_21(uuid)') IS NULL THEN
  ALTER FUNCTION public.preview_expenses(uuid) RENAME TO preview_expenses_base_21;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.preview_expenses_base_21(uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.preview_expenses(p_tour_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 t public.tours%ROWTYPE; w public.work_records%ROWTYPE; e public.expense_rules%ROWTYPE;
 base jsonb; prior_count integer; prior_work numeric; prior_absence numeric;
 paid_meal numeric; paid_12 numeric; paid_weekend numeric;
 minutes_work numeric; daily_work numeric; daily_absence numeric;
 meal numeric; bonus12 numeric; weekend numeric; total numeric;
BEGIN
 -- Original function verifies the authenticated user's role and tenant.
 base:=public.preview_expenses_base_21(p_tour_id);
 SELECT * INTO STRICT t FROM public.tours WHERE id=p_tour_id;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(t.driver_id::text,0));
 SELECT * INTO STRICT w FROM public.work_records WHERE tour_id=t.id;
 SELECT * INTO STRICT e FROM public.expense_rules WHERE company_id=t.company_id;
 IF w.driver_id IS DISTINCT FROM t.driver_id THEN RAISE EXCEPTION 'Fahrer stimmt nicht ueberein'; END IF;
 IF w.work_start IS NULL OR w.work_end IS NULL OR w.work_end<=w.work_start THEN RAISE EXCEPTION 'Arbeitszeit ungueltig'; END IF;
 minutes_work:=extract(epoch FROM (w.work_end-w.work_start))/60-w.break_minutes-w.availability_minutes;
 IF minutes_work<0 OR w.night_minutes>minutes_work OR w.sunday_minutes>minutes_work OR w.holiday_minutes>minutes_work THEN
  RAISE EXCEPTION 'Zuschlagsminuten uebersteigen Arbeitszeit'; END IF;
 IF EXISTS(SELECT 1 FROM public.tours a JOIN public.work_records b ON b.tour_id=a.id
   WHERE a.company_id=t.company_id AND a.driver_id=t.driver_id AND a.status='completed' AND a.id<>t.id
   AND b.work_start<w.work_end AND b.work_end>w.work_start)
 THEN RAISE EXCEPTION 'Arbeitszeiten ueberschneiden sich'; END IF;
 SELECT count(*) INTO prior_count FROM public.tours a
 WHERE a.company_id=t.company_id AND a.driver_id=t.driver_id AND a.tour_date=t.tour_date AND a.id<>t.id AND a.status='completed';
 IF w.day_type IS DISTINCT FROM 'single' THEN
  IF prior_count>0 THEN RAISE EXCEPTION 'Mehrtagestouren erfordern separate Tagesabrechnung'; END IF;
  RETURN base;
 END IF;
 IF (w.work_start AT TIME ZONE 'Europe/Berlin')::date IS DISTINCT FROM t.tour_date
 OR (w.work_end AT TIME ZONE 'Europe/Berlin')::date IS DISTINCT FROM t.tour_date
 OR w.absence_minutes>extract(epoch FROM (w.work_end-w.work_start))/60
 THEN RAISE EXCEPTION 'Eintaegige Tour: Datum oder Abwesenheit pruefen'; END IF;
 IF EXISTS(SELECT 1 FROM public.tours a LEFT JOIN public.work_records b ON b.tour_id=a.id
 LEFT JOIN public.settlements c ON c.tour_id=a.id
 WHERE a.company_id=t.company_id AND a.driver_id=t.driver_id AND a.tour_date=t.tour_date AND a.status='completed' AND a.id<>t.id
 AND (b.id IS NULL OR c.id IS NULL OR b.day_type IS DISTINCT FROM 'single'
 OR (b.work_start AT TIME ZONE 'Europe/Berlin')::date IS DISTINCT FROM t.tour_date
 OR (b.work_end AT TIME ZONE 'Europe/Berlin')::date IS DISTINCT FROM t.tour_date
 OR b.absence_minutes>extract(epoch FROM (b.work_end-b.work_start))/60))
 THEN RAISE EXCEPTION 'Vorherige Abrechnung muss geprueft werden'; END IF;
 SELECT COALESCE(sum(extract(epoch FROM (b.work_end-b.work_start))/60-b.break_minutes-b.availability_minutes),0),
 COALESCE(sum(b.absence_minutes),0),COALESCE(sum(c.expenses),0),
 COALESCE(sum(c.twelve_hour_bonus),0),COALESCE(sum(c.weekend_bonus),0)
 INTO prior_work,prior_absence,paid_meal,paid_12,paid_weekend
 FROM public.tours a JOIN public.work_records b ON b.tour_id=a.id JOIN public.settlements c ON c.tour_id=a.id
 WHERE a.company_id=t.company_id AND a.driver_id=t.driver_id AND a.tour_date=t.tour_date AND a.id<>t.id AND a.status='completed';
 daily_work:=prior_work+minutes_work; daily_absence:=prior_absence+w.absence_minutes;
 IF daily_absence>1440 OR daily_work>1440 THEN RAISE EXCEPTION 'Tagessummen ungueltig'; END IF;
 meal:=CASE WHEN daily_absence>480 THEN COALESCE(e.partial_day,0) ELSE 0 END;
 bonus12:=CASE WHEN daily_work>=720 THEN COALESCE(e.twelve_hour_bonus,0) ELSE 0 END;
 -- Weekend remains a manually confirmed contractual entitlement, at most once per calendar day.
 weekend:=CASE WHEN w.weekend_eligible OR paid_weekend>0 THEN COALESCE(e.weekend_bonus,0) ELSE 0 END;
 IF meal<paid_meal OR bonus12<paid_12 OR weekend<paid_weekend THEN RAISE EXCEPTION 'Regelaenderung: Tagesabrechnung manuell pruefen'; END IF;
 meal:=meal-paid_meal; bonus12:=bonus12-paid_12; weekend:=weekend-paid_weekend;
 total:=COALESCE((base->>'total_amount')::numeric,0)
 -COALESCE((base->>'expenses')::numeric,0)-COALESCE((base->>'twelve_hour_bonus')::numeric,0)-COALESCE((base->>'weekend_bonus')::numeric,0)
 +meal+bonus12+weekend;
 RETURN base||jsonb_build_object('expenses',meal,'twelve_hour_bonus',bonus12,'weekend_bonus',weekend,'total_amount',total,'daily_work_hours',round(daily_work/60,2),'daily_absence_minutes',daily_absence,'already_paid_expenses',paid_meal);
END $$;
REVOKE ALL ON FUNCTION public.preview_expenses(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.preview_expenses(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.fk_completion_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v jsonb; s public.settlements%ROWTYPE;
BEGIN
 IF NEW.status='completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
  IF OLD.status<>'active' THEN RAISE EXCEPTION 'Tour zuerst starten'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.driver_id::text,0));
  IF EXISTS(SELECT 1 FROM public.tour_stops a WHERE a.tour_id=NEW.id AND a.stop_type IN ('loading','unloading') AND (a.actual_arrival IS NULL OR a.actual_departure IS NULL)) THEN RAISE EXCEPTION 'Kundenstopps unvollstaendig'; END IF;
  IF EXISTS(SELECT 1 FROM public.tour_orders a WHERE a.tour_id=NEW.id AND (NOT EXISTS(SELECT 1 FROM public.tour_stops b WHERE b.tour_id=NEW.id AND b.order_id=a.order_id AND b.stop_type='loading') OR NOT EXISTS(SELECT 1 FROM public.tour_stops b WHERE b.tour_id=NEW.id AND b.order_id=a.order_id AND b.stop_type='unloading'))) THEN RAISE EXCEPTION 'Auftragsstopps fehlen'; END IF;
  v:=public.preview_expenses(NEW.id);
  SELECT * INTO STRICT s FROM public.settlements WHERE tour_id=NEW.id;
  IF s.expenses IS DISTINCT FROM (v->>'expenses')::numeric OR s.twelve_hour_bonus IS DISTINCT FROM (v->>'twelve_hour_bonus')::numeric OR s.weekend_bonus IS DISTINCT FROM (v->>'weekend_bonus')::numeric THEN RAISE EXCEPTION 'Abrechnung stimmt nicht mit Tagesberechnung ueberein'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.fk_completion_guard() FROM PUBLIC,anon,authenticated;

-- Additional tenant integrity: a linked stop must belong to an assigned order
-- of the same company. Prevent direct changes to actual event times by dispatchers.
CREATE OR REPLACE FUNCTION public.fk_stop_integrity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.order_id IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM public.tour_orders a JOIN public.tours t ON t.id=a.tour_id
 JOIN public.transport_orders o ON o.id=a.order_id
 WHERE a.tour_id=NEW.tour_id AND a.order_id=NEW.order_id AND t.company_id=o.company_id)
 THEN RAISE EXCEPTION 'Auftrag gehoert nicht zur Tour'; END IF;
 IF public.current_role() IN ('disponent','spediteur') THEN
  IF TG_OP='INSERT' THEN
   IF NEW.actual_arrival IS NOT NULL OR NEW.actual_departure IS NOT NULL THEN RAISE EXCEPTION 'Istzeiten nur durch Fahrer'; END IF;
  ELSIF NEW.actual_arrival IS DISTINCT FROM OLD.actual_arrival OR NEW.actual_departure IS DISTINCT FROM OLD.actual_departure THEN
   RAISE EXCEPTION 'Istzeiten nur durch Fahrer';
  END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fk_stop_integrity ON public.tour_stops;
CREATE TRIGGER fk_stop_integrity BEFORE INSERT OR UPDATE ON public.tour_stops FOR EACH ROW EXECUTE FUNCTION public.fk_stop_integrity();
REVOKE ALL ON FUNCTION public.fk_stop_integrity() FROM PUBLIC,anon,authenticated;
INSERT INTO public.app_versions(version,description) VALUES('2.2','Tagesaggregation und Mandantenintegritaet') ON CONFLICT(version) DO NOTHING;
COMMIT;
SELECT version,description,installed_at FROM public.app_versions WHERE version='2.2';
