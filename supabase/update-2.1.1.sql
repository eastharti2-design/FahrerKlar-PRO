BEGIN;
ALTER TABLE public.tour_stops
 ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.transport_orders(id);
CREATE UNIQUE INDEX IF NOT EXISTS fk_unique_order_stop
 ON public.tour_stops(tour_id,order_id,stop_type) WHERE order_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.generate_order_stops(p_tour_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 t public.tours%ROWTYPE;
 o public.transport_orders%ROWTYPE;
 v_end uuid;
 v_max integer;
 v_number integer;
 v_count integer:=0;
 v_orders integer;
BEGIN
 IF auth.uid() IS NULL OR NOT COALESCE(public.current_role() IN ('disponent','spediteur'),false)
 THEN RAISE EXCEPTION 'Kein Zugriff'; END IF;

 SELECT * INTO t FROM public.tours WHERE id=p_tour_id FOR UPDATE;
 IF NOT FOUND OR t.company_id IS DISTINCT FROM public.current_company()
 OR t.status IS DISTINCT FROM 'planned'
 THEN RAISE EXCEPTION 'Tour nicht verfuegbar'; END IF;

 IF (SELECT count(*) FROM public.tour_stops WHERE tour_id=t.id AND stop_type='end')>1
 THEN RAISE EXCEPTION 'Mehrere Tourendpunkte'; END IF;

 SELECT id INTO v_end FROM public.tour_stops WHERE tour_id=t.id AND stop_type='end';
 SELECT COALESCE(max(stop_number),0) INTO v_max FROM public.tour_stops WHERE tour_id=t.id;
 SELECT count(*) INTO v_orders FROM public.tour_orders a JOIN public.transport_orders b ON b.id=a.order_id
 WHERE a.tour_id=t.id AND b.company_id=t.company_id AND b.status='planned';

 -- Move the end stop temporarily to make room for additional stops.
 IF v_end IS NOT NULL THEN
 UPDATE public.tour_stops SET stop_number=v_max+2*v_orders+1 WHERE id=v_end;
 END IF;
 SELECT COALESCE(max(stop_number),0) INTO v_number FROM public.tour_stops
 WHERE tour_id=t.id AND stop_type IS DISTINCT FROM 'end';

 FOR o IN SELECT b.* FROM public.transport_orders b JOIN public.tour_orders a ON a.order_id=b.id
 WHERE a.tour_id=t.id AND b.company_id=t.company_id AND b.status='planned'
 ORDER BY b.pickup_at NULLS LAST,b.id LOOP

 IF NOT EXISTS(SELECT 1 FROM public.tour_stops WHERE tour_id=t.id AND order_id=o.id AND stop_type='loading') THEN
 v_number:=v_number+1;
 INSERT INTO public.tour_stops(tour_id,order_id,stop_number,stop_type,customer_name,street,order_number,arrival_from,cargo_description,cargo_weight_kg,cargo_length_m,cargo_width_m,cargo_height_m,loading_meters,pallet_count)
 VALUES(t.id,o.id,v_number,'loading',COALESCE(NULLIF(o.pickup_company,''),o.customer_name),o.pickup_address,o.order_number,o.pickup_at,o.cargo_description,o.weight_kg,o.length_m,o.width_m,o.height_m,o.loading_meters,o.pallet_count);
 v_count:=v_count+1;
 END IF;

 IF NOT EXISTS(SELECT 1 FROM public.tour_stops WHERE tour_id=t.id AND order_id=o.id AND stop_type='unloading') THEN
 v_number:=v_number+1;
 INSERT INTO public.tour_stops(tour_id,order_id,stop_number,stop_type,customer_name,street,order_number,arrival_from,cargo_description,cargo_weight_kg,cargo_length_m,cargo_width_m,cargo_height_m,loading_meters,pallet_count)
 VALUES(t.id,o.id,v_number,'unloading',COALESCE(NULLIF(o.delivery_company,''),o.customer_name),o.delivery_address,o.order_number,o.delivery_at,o.cargo_description,o.weight_kg,o.length_m,o.width_m,o.height_m,o.loading_meters,o.pallet_count);
 v_count:=v_count+1;
 END IF;
 END LOOP;

 IF v_end IS NOT NULL THEN
 UPDATE public.tour_stops SET stop_number=v_number+1 WHERE id=v_end;
 END IF;

 IF EXISTS(SELECT 1 FROM public.tour_stops a JOIN public.tour_stops b
 ON a.tour_id=b.tour_id AND a.order_id=b.order_id
 WHERE a.tour_id=t.id AND a.stop_type='loading' AND b.stop_type='unloading'
 AND a.stop_number>=b.stop_number)
 THEN RAISE EXCEPTION 'Ladereihenfolge ungueltig'; END IF;
 RETURN v_count;
END; $$;

REVOKE ALL ON FUNCTION public.generate_order_stops(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.generate_order_stops(uuid) TO authenticated;
INSERT INTO public.app_versions(version,description)
 VALUES('2.1.1','Kundenstopps wiederherstellen und Endpunkt erhalten')
 ON CONFLICT(version) DO NOTHING;
COMMIT;

SELECT version,description,installed_at FROM public.app_versions WHERE version='2.1.1';
