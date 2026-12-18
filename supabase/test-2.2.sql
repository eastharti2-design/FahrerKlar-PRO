CREATE TEMP TABLE IF NOT EXISTS fk_test_session(id integer);
CREATE OR REPLACE FUNCTION pg_temp.fk_test_22()
RETURNS TABLE(pruefung text,ergebnis text)
LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE
 r jsonb:='{}'; d uuid; f uuid; c uuid; v uuid;
 other_c uuid:=gen_random_uuid(); other_d uuid:=gen_random_uuid(); other_order uuid;
 t1 uuid; t2 uuid; t3 uuid; p jsonb; e public.expense_rules%ROWTYPE;
 day date:=date '2001-01-02'; s timestamptz; z timestamptz; n integer;
BEGIN
 SELECT id,company_id INTO STRICT f,c FROM public.profiles WHERE id=(SELECT id FROM auth.users WHERE email='fahrer@fahrerklar.example') AND role='fahrer';
 SELECT id INTO STRICT d FROM public.profiles WHERE id=(SELECT id FROM auth.users WHERE email='dispo@fahrerklar.example') AND role='disponent' AND company_id=c;
 SELECT id INTO v FROM public.vehicles WHERE company_id=c AND active LIMIT 1;
 SELECT * INTO STRICT e FROM public.expense_rules WHERE company_id=c;
 IF v IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_versions WHERE version='2.2') THEN RAISE EXCEPTION 'Fahrzeug oder Update 2.2 fehlt'; END IF;
 BEGIN
 -- A second tenant exists only inside this rollback block. No real login is created.
 INSERT INTO public.companies(id,name,address) VALUES(other_c,'FIKTIVER SQL Testmandant','Testadresse');
 INSERT INTO auth.users(id,aud,role,email) VALUES(other_d,'authenticated','authenticated','sql-test-'||other_d||'@fahrerklar.example');
 INSERT INTO public.profiles(id,company_id,full_name,role) VALUES(other_d,other_c,'Fiktiver Disponent','disponent');
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM set_config('request.jwt.claim.sub',other_d::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',other_d,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM public.companies WHERE id=c;
 r:=r||jsonb_build_object('01 Fremdes Unternehmen lesen',CASE WHEN n=0 THEN 'OK' ELSE 'FEHLER' END);
 SELECT count(*) INTO n FROM public.tours WHERE company_id=c;
 r:=r||jsonb_build_object('02 Fremde Touren lesen',CASE WHEN n=0 THEN 'OK' ELSE 'FEHLER' END);
 SELECT count(*) INTO n FROM public.vehicles WHERE company_id=c;
 r:=r||jsonb_build_object('03 Fremde Fahrzeuge lesen',CASE WHEN n=0 THEN 'OK' ELSE 'FEHLER' END);
 SELECT count(*) INTO n FROM public.profiles WHERE company_id=c;
 r:=r||jsonb_build_object('04 Fremde Profile lesen',CASE WHEN n=0 THEN 'OK' ELSE 'FEHLER' END);
 SELECT count(*) INTO n FROM public.tour_stops;
 r:=r||jsonb_build_object('05 Fremde Kundenstopps lesen',CASE WHEN n=0 THEN 'OK' ELSE 'FEHLER' END);
 BEGIN
 INSERT INTO public.transport_orders(company_id,order_number,customer_name,pickup_address,delivery_address)
 VALUES(c,'TEST-'||gen_random_uuid(),'Test','A','B');
 RAISE EXCEPTION USING ERRCODE='PZ002',MESSAGE='Unerlaubtes Schreiben erfolgreich';
 EXCEPTION WHEN insufficient_privilege THEN r:=r||jsonb_build_object('06 Fremden Auftrag anlegen','OK: verweigert');
 WHEN OTHERS THEN r:=r||jsonb_build_object('06 Fremden Auftrag anlegen','FEHLER: '||SQLERRM);
 END;
 INSERT INTO public.transport_orders(company_id,order_number,customer_name,pickup_address,delivery_address)
 VALUES(other_c,'TEST-'||gen_random_uuid(),'Test','A','B') RETURNING id INTO other_order;
 r:=r||jsonb_build_object('07 Eigener Auftrag im zweiten Mandanten','OK');
 PERFORM set_config('request.jwt.claim.sub',d::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated')::text,true);
 SELECT count(*) INTO n FROM public.transport_orders WHERE id=other_order;
 r:=r||jsonb_build_object('08 Fremden Auftrag lesen',CASE WHEN n=0 THEN 'OK' ELSE 'FEHLER' END);
 UPDATE public.transport_orders SET customer_name='Unerlaubt' WHERE id=other_order;
 GET DIAGNOSTICS n=ROW_COUNT;
 r:=r||jsonb_build_object('09 Fremden Auftrag aendern',CASE WHEN n=0 THEN 'OK' ELSE 'FEHLER' END);
 s:=(day+time '05:00') AT TIME ZONE 'Europe/Berlin';
 z:=(day+time '10:00') AT TIME ZONE 'Europe/Berlin';
 p:=jsonb_build_object('driver_id',f,'vehicle_id',v,'tour_date',day,'tour_number','TEST-'||gen_random_uuid(),'planned_start',s,'planned_end',z,'planned_km',100);
 t1:=public.create_tour_atomic(p,'[]');
 BEGIN
 PERFORM public.assign_orders(t1,ARRAY[other_order]);
 RAISE EXCEPTION USING ERRCODE='PZ002',MESSAGE='Unerlaubte Zuordnung erfolgreich';
 EXCEPTION WHEN OTHERS THEN r:=r||jsonb_build_object('10 Mandantenfremden Auftrag zuordnen',CASE WHEN SQLERRM ILIKE '%Auftrag nicht verfuegbar%' THEN 'OK: verweigert' ELSE 'FEHLER: '||SQLERRM END);
 END;
 t2:=public.create_tour_atomic(p||jsonb_build_object('tour_number','TEST-'||gen_random_uuid(),'planned_start',(day+time '11:00') AT TIME ZONE 'Europe/Berlin','planned_end',(day+time '19:00') AT TIME ZONE 'Europe/Berlin'),'[]');
 t3:=public.create_tour_atomic(p||jsonb_build_object('tour_number','TEST-'||gen_random_uuid()),'[]');
 PERFORM set_config('request.jwt.claim.sub',other_d::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',other_d,'role','authenticated')::text,true);
 BEGIN
 PERFORM public.generate_order_stops(t1);
 RAISE EXCEPTION USING ERRCODE='PZ002',MESSAGE='Unerlaubter Zugriff erfolgreich';
 EXCEPTION WHEN OTHERS THEN r:=r||jsonb_build_object('11 Fremde Tour per RPC bearbeiten',CASE WHEN SQLERRM ILIKE '%Tour nicht verfuegbar%' THEN 'OK: verweigert' ELSE 'FEHLER: '||SQLERRM END);
 END;
 PERFORM set_config('request.jwt.claim.sub',f::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',f,'role','authenticated')::text,true);
 PERFORM public.start_tour(t1);
 INSERT INTO public.work_records(tour_id,driver_id,work_start,work_end,break_minutes,driving_minutes,availability_minutes,absence_minutes,night_minutes,sunday_minutes,holiday_minutes,actual_km,overnight,day_type,weekend_eligible,source)
 VALUES(t1,f,s,z,0,240,0,300,0,0,0,100,false,'single',true,'manual');
 p:=public.preview_expenses(t1);
 r:=r||jsonb_build_object('12 Erste Tour 5 Stunden',CASE WHEN (p->>'expenses')::numeric=0 AND (p->>'twelve_hour_bonus')::numeric=0 AND (p->>'weekend_bonus')::numeric=e.weekend_bonus THEN 'OK: '||p::text ELSE 'FEHLER: '||p::text END);
 PERFORM public.complete_tour(t1);
 PERFORM public.start_tour(t2);
 INSERT INTO public.work_records(tour_id,driver_id,work_start,work_end,break_minutes,driving_minutes,availability_minutes,absence_minutes,night_minutes,sunday_minutes,holiday_minutes,actual_km,overnight,day_type,weekend_eligible,source)
 VALUES(t2,f,(day+time '11:00') AT TIME ZONE 'Europe/Berlin',(day+time '19:00') AT TIME ZONE 'Europe/Berlin',0,240,0,480,0,0,0,100,false,'single',true,'manual');
 p:=public.preview_expenses(t2);
 r:=r||jsonb_build_object('13 Zweite Tour, Tagesaggregation',CASE WHEN (p->>'expenses')::numeric=e.partial_day AND (p->>'twelve_hour_bonus')::numeric=e.twelve_hour_bonus AND (p->>'weekend_bonus')::numeric=0 AND (p->>'daily_work_hours')::numeric=13 THEN 'OK: '||p::text ELSE 'FEHLER: '||p::text END);
 PERFORM public.complete_tour(t2);
 SELECT count(*) INTO n FROM public.settlements WHERE tour_id IN(t1,t2);
 r:=r||jsonb_build_object('14 Zwei Tourabschluesse an einem Tag',CASE WHEN n=2 THEN 'OK' ELSE 'FEHLER' END);
 SELECT jsonb_build_object('expenses',sum(expenses),'twelve_hour_bonus',sum(twelve_hour_bonus),'weekend_bonus',sum(weekend_bonus)) INTO p FROM public.settlements WHERE tour_id IN(t1,t2);
 r:=r||jsonb_build_object('15 Keine doppelte Pauschale',CASE WHEN (p->>'expenses')::numeric=e.partial_day AND (p->>'twelve_hour_bonus')::numeric=e.twelve_hour_bonus AND (p->>'weekend_bonus')::numeric=e.weekend_bonus THEN 'OK: '||p::text ELSE 'FEHLER: '||p::text END);
 PERFORM public.start_tour(t3);
 INSERT INTO public.work_records(tour_id,driver_id,work_start,work_end,break_minutes,driving_minutes,availability_minutes,absence_minutes,night_minutes,sunday_minutes,holiday_minutes,actual_km,overnight,day_type,weekend_eligible,source)
 VALUES(t3,f,s,z,0,240,0,300,0,0,0,100,false,'single',false,'manual');
 BEGIN
 PERFORM public.preview_expenses(t3);
 RAISE EXCEPTION USING ERRCODE='PZ002',MESSAGE='Ueberschneidung akzeptiert';
 EXCEPTION WHEN OTHERS THEN r:=r||jsonb_build_object('16 Ueberschneidende Arbeitszeiten',CASE WHEN SQLERRM ILIKE '%Arbeitszeiten ueberschneiden%' THEN 'OK: verweigert' ELSE 'FEHLER: '||SQLERRM END);
 END;
 RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='Rollback';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN r:=r||jsonb_build_object('17 Testdatenbereinigung','OK: zurueckgerollt');
 WHEN OTHERS THEN r:=r||jsonb_build_object('99 Testabbruch',SQLSTATE||': '||SQLERRM,'17 Testdatenbereinigung','OK: zurueckgerollt');
 END;
 RETURN QUERY SELECT key,value FROM jsonb_each_text(r) ORDER BY key;
END $$;
SELECT * FROM pg_temp.fk_test_22();
