BEGIN;
-- Conservative release guard: do not settle incomplete or duplicate-day tours.
CREATE OR REPLACE FUNCTION public.fk_completion_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.status='completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
  IF OLD.status <> 'active' THEN RAISE EXCEPTION 'Tour zuerst starten'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.driver_id::text,0));
  IF EXISTS(SELECT 1 FROM public.tour_stops s WHERE s.tour_id=NEW.id AND s.stop_type IN ('loading','unloading') AND (s.actual_arrival IS NULL OR s.actual_departure IS NULL)) THEN RAISE EXCEPTION 'Kundenstopps unvollstaendig'; END IF;
  IF EXISTS(SELECT 1 FROM public.tour_orders a WHERE a.tour_id=NEW.id AND (NOT EXISTS(SELECT 1 FROM public.tour_stops s WHERE s.tour_id=NEW.id AND s.order_id=a.order_id AND s.stop_type='loading') OR NOT EXISTS(SELECT 1 FROM public.tour_stops s WHERE s.tour_id=NEW.id AND s.order_id=a.order_id AND s.stop_type='unloading'))) THEN RAISE EXCEPTION 'Auftragsstopps fehlen'; END IF;
  IF EXISTS(SELECT 1 FROM public.tours t WHERE t.driver_id=NEW.driver_id AND t.tour_date=NEW.tour_date AND t.id<>NEW.id AND t.status='completed') THEN RAISE EXCEPTION 'Weitere Tagesabrechnung gesperrt: Tagesaggregation fehlt'; END IF;
 END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS fk_completion_guard ON public.tours;
CREATE TRIGGER fk_completion_guard BEFORE UPDATE OF status ON public.tours FOR EACH ROW EXECUTE FUNCTION public.fk_completion_guard();
CREATE OR REPLACE FUNCTION public.create_tour_atomic(p_tour jsonb,p_stops jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; v_driver uuid; v_vehicle uuid; v_stop jsonb; v_n integer:=0;
BEGIN
 IF auth.uid() IS NULL OR NOT COALESCE(public.current_role() IN ('disponent','spediteur'),false) THEN RAISE EXCEPTION 'Kein Zugriff'; END IF;
 v_driver:=(p_tour->>'driver_id')::uuid; v_vehicle:=(p_tour->>'vehicle_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=v_driver AND company_id=public.current_company() AND role='fahrer') THEN RAISE EXCEPTION 'Fahrer ungueltig'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.vehicles WHERE id=v_vehicle AND company_id=public.current_company() AND active) THEN RAISE EXCEPTION 'Fahrzeug ungueltig'; END IF;
 IF COALESCE(trim(p_tour->>'tour_number'),'')='' OR (p_tour->>'planned_end')::timestamptz <= (p_tour->>'planned_start')::timestamptz OR (p_tour->>'planned_km')::numeric<0 THEN RAISE EXCEPTION 'Tourdaten ungueltig'; END IF;
 INSERT INTO public.tours(company_id,driver_id,vehicle_id,tour_date,tour_number,planned_start,planned_end,planned_km,status) VALUES(public.current_company(),v_driver,v_vehicle,(p_tour->>'tour_date')::date,p_tour->>'tour_number',(p_tour->>'planned_start')::timestamptz,(p_tour->>'planned_end')::timestamptz,(p_tour->>'planned_km')::numeric,'planned') RETURNING id INTO v_id;
 FOR v_stop IN SELECT value FROM jsonb_array_elements(p_stops) LOOP
 v_n:=v_n+1;
 IF NOT COALESCE(v_stop->>'stop_type' IN ('start','loading','unloading','end'),false) THEN RAISE EXCEPTION 'Stopptyp ungueltig'; END IF;
 INSERT INTO public.tour_stops(tour_id,stop_number,stop_type,customer_name,street,postal_code,city,contact_person,order_number,cargo_description,notes) VALUES(v_id,v_n,v_stop->>'stop_type',v_stop->>'customer_name',v_stop->>'street',v_stop->>'postal_code',v_stop->>'city',v_stop->>'contact_person',v_stop->>'order_number',v_stop->>'cargo_description',v_stop->>'notes');
 END LOOP;
 RETURN v_id;
END; $$;
CREATE OR REPLACE FUNCTION public.chat_partners()
RETURNS TABLE(id uuid,full_name text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p.id,p.full_name FROM public.profiles p WHERE auth.uid() IS NOT NULL AND p.company_id=public.current_company() AND ((public.current_role()='fahrer' AND p.role='disponent') OR (public.current_role()='disponent' AND p.role='fahrer')) ORDER BY p.full_name
$$;
REVOKE ALL ON FUNCTION public.create_tour_atomic(jsonb,jsonb),public.chat_partners() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_tour_atomic(jsonb,jsonb),public.chat_partners() TO authenticated;
REVOKE ALL ON FUNCTION public.fk_completion_guard() FROM PUBLIC,anon,authenticated;
INSERT INTO public.app_versions(version,description) VALUES('2.1','Atomare Touranlage und Abschluss-Schutz') ON CONFLICT(version) DO NOTHING;
COMMIT;
