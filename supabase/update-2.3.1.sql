BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.app_versions WHERE version='2.3') THEN RAISE EXCEPTION 'Bitte zuerst Update 2.3 installieren'; END IF;
END $$;
ALTER TABLE public.expense_rules
 ADD COLUMN IF NOT EXISTS partial_day_threshold_minutes integer NOT NULL DEFAULT 480 CHECK(partial_day_threshold_minutes BETWEEN 0 AND 1440),
 ADD COLUMN IF NOT EXISTS partial_day_inclusive boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS partial_day_basis text NOT NULL DEFAULT 'absence' CHECK(partial_day_basis IN ('absence','work')),
 ADD COLUMN IF NOT EXISTS full_day_threshold_minutes integer NOT NULL DEFAULT 1440 CHECK(full_day_threshold_minutes BETWEEN 1 AND 1440),
 ADD COLUMN IF NOT EXISTS overnight_travel_allowance boolean NOT NULL DEFAULT true,
 ADD COLUMN IF NOT EXISTS long_shift_threshold_minutes integer NOT NULL DEFAULT 720 CHECK(long_shift_threshold_minutes BETWEEN 1 AND 1440),
 ADD COLUMN IF NOT EXISTS long_shift_basis text NOT NULL DEFAULT 'work' CHECK(long_shift_basis IN ('work','absence')),
 ADD COLUMN IF NOT EXISTS weekend_mode text NOT NULL DEFAULT 'manual' CHECK(weekend_mode IN ('manual','saturday_sunday','disabled'));

CREATE OR REPLACE FUNCTION public.company_daily_entitlements(p_rules public.expense_rules,p_day_type text,p_work numeric,p_absence numeric,p_overnight boolean,p_weekend boolean,p_day date)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE base_minutes numeric; long_minutes numeric; meal numeric:=0; shift_bonus numeric:=0; weekend numeric:=0;
BEGIN
 IF p_work IS NULL OR p_absence IS NULL OR p_work<0 OR p_absence<0 OR p_day IS NULL OR NOT COALESCE(p_day_type IN ('single','arrival','departure','full'),false) THEN RAISE EXCEPTION 'Tagesdaten ungueltig'; END IF;
 IF LEAST(COALESCE(p_rules.partial_day,0),COALESCE(p_rules.full_day,0),COALESCE(p_rules.twelve_hour_bonus,0),COALESCE(p_rules.weekend_bonus,0),COALESCE(p_rules.hourly_wage,0),COALESCE(p_rules.night_percent,0),COALESCE(p_rules.sunday_percent,0),COALESCE(p_rules.holiday_percent,0))<0 THEN RAISE EXCEPTION 'Negative Unternehmenssaetze sind ungueltig'; END IF;
 base_minutes:=CASE p_rules.partial_day_basis WHEN 'work' THEN p_work ELSE p_absence END;
 long_minutes:=CASE p_rules.long_shift_basis WHEN 'absence' THEN p_absence ELSE p_work END;
 IF p_day_type='full' AND p_absence>=p_rules.full_day_threshold_minutes THEN
  meal:=COALESCE(p_rules.full_day,0);
 ELSIF (p_day_type IN ('arrival','departure') AND p_overnight AND p_rules.overnight_travel_allowance)
 OR (p_rules.partial_day_inclusive AND base_minutes>=p_rules.partial_day_threshold_minutes)
 OR (NOT p_rules.partial_day_inclusive AND base_minutes>p_rules.partial_day_threshold_minutes) THEN
  meal:=COALESCE(p_rules.partial_day,0);
 END IF;
 IF long_minutes>=p_rules.long_shift_threshold_minutes THEN shift_bonus:=COALESCE(p_rules.twelve_hour_bonus,0); END IF;
 IF (p_rules.weekend_mode='manual' AND p_weekend)
 OR (p_rules.weekend_mode='saturday_sunday' AND extract(isodow FROM p_day) IN (6,7)) THEN weekend:=COALESCE(p_rules.weekend_bonus,0); END IF;
 RETURN jsonb_build_object('expenses',meal,'twelve_hour_bonus',shift_bonus,'weekend_bonus',weekend);
END $$;
REVOKE ALL ON FUNCTION public.company_daily_entitlements(public.expense_rules,text,numeric,numeric,boolean,boolean,date) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.preview_expenses(p_tour_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 t public.tours%ROWTYPE; w public.work_records%ROWTYPE; e public.expense_rules%ROWTYPE;
 base jsonb; prior_count integer; prior_work numeric; prior_absence numeric;
 paid_meal numeric; paid_12 numeric; paid_weekend numeric;
 minutes_work numeric; daily_work numeric; daily_absence numeric;
 meal numeric; bonus12 numeric; weekend numeric; total numeric; ent jsonb;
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
  ent:=public.company_daily_entitlements(e,w.day_type,minutes_work,w.absence_minutes,w.overnight,w.weekend_eligible,t.tour_date);
  meal:=(ent->>'expenses')::numeric; bonus12:=(ent->>'twelve_hour_bonus')::numeric; weekend:=(ent->>'weekend_bonus')::numeric;
  total:=COALESCE((base->>'total_amount')::numeric,0)-COALESCE((base->>'expenses')::numeric,0)-COALESCE((base->>'twelve_hour_bonus')::numeric,0)-COALESCE((base->>'weekend_bonus')::numeric,0)+meal+bonus12+weekend;
  RETURN base||jsonb_build_object('expenses',meal,'twelve_hour_bonus',bonus12,'weekend_bonus',weekend,'total_amount',total);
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
 ent:=public.company_daily_entitlements(e,'single',daily_work,daily_absence,false,COALESCE(w.weekend_eligible,false) OR paid_weekend>0,t.tour_date);
 meal:=(ent->>'expenses')::numeric; bonus12:=(ent->>'twelve_hour_bonus')::numeric; weekend:=(ent->>'weekend_bonus')::numeric;
 IF meal<paid_meal OR bonus12<paid_12 OR weekend<paid_weekend THEN RAISE EXCEPTION 'Regelaenderung: Tagesabrechnung manuell pruefen'; END IF;
 meal:=meal-paid_meal; bonus12:=bonus12-paid_12; weekend:=weekend-paid_weekend;
 total:=COALESCE((base->>'total_amount')::numeric,0)
 -COALESCE((base->>'expenses')::numeric,0)-COALESCE((base->>'twelve_hour_bonus')::numeric,0)-COALESCE((base->>'weekend_bonus')::numeric,0)
 +meal+bonus12+weekend;
 RETURN base||jsonb_build_object('expenses',meal,'twelve_hour_bonus',bonus12,'weekend_bonus',weekend,'total_amount',total,'daily_work_hours',round(daily_work/60,2),'daily_absence_minutes',daily_absence,'already_paid_expenses',paid_meal);
END $$;
REVOKE ALL ON FUNCTION public.preview_expenses(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.preview_expenses(uuid) TO authenticated;


INSERT INTO public.app_versions(version,description) VALUES('2.3.1','Konfigurierbare betriebliche Spesen und Anspruchsregeln') ON CONFLICT(version) DO NOTHING;
COMMIT;
SELECT version,description,installed_at FROM public.app_versions WHERE version='2.3.1';
