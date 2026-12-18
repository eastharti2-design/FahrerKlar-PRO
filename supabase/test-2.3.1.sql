CREATE TEMP TABLE IF NOT EXISTS fk_test_session(id integer);
CREATE OR REPLACE FUNCTION pg_temp.fk_test_configurable()
RETURNS TABLE(pruefung text,ergebnis text)
LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE
 results jsonb:='{}'; c uuid; f uuid; d uuid; chief uuid; vehicle uuid;
 t1 uuid; t2 uuid; p jsonb; m jsonb; n integer;
 day date:=date '2001-01-06';
 a timestamptz; b timestamptz; a2 timestamptz; b2 timestamptz;
BEGIN
 SELECT id,company_id INTO STRICT f,c FROM public.profiles WHERE id=(SELECT id FROM auth.users WHERE email='fahrer@fahrerklar.example') AND role='fahrer';
 SELECT id INTO STRICT d FROM public.profiles WHERE id=(SELECT id FROM auth.users WHERE email='dispo@fahrerklar.example') AND role='disponent' AND company_id=c;
 SELECT id INTO STRICT chief FROM public.profiles WHERE id=(SELECT id FROM auth.users WHERE email='chef@fahrerklar.example') AND role='spediteur' AND company_id=c;
 SELECT id INTO vehicle FROM public.vehicles WHERE company_id=c AND active LIMIT 1;
 IF vehicle IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_versions WHERE version='2.3.1') THEN RAISE EXCEPTION 'Update oder Fahrzeug fehlt'; END IF;
 BEGIN
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM set_config('request.jwt.claim.sub',chief::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',chief,'role','authenticated')::text,true);
 UPDATE public.expense_rules SET partial_day=19.50,full_day=38,
 partial_day_threshold_minutes=300,partial_day_inclusive=true,partial_day_basis='absence',
 full_day_threshold_minutes=1440,overnight_travel_allowance=true,
 twelve_hour_bonus=60,long_shift_threshold_minutes=600,long_shift_basis='absence',
 weekend_bonus=80,weekend_mode='saturday_sunday',
 hourly_wage=20,night_percent=25,sunday_percent=30,holiday_percent=50,
 night_start='22:00',night_end='06:00',calendar_from=day,calendar_until=day,calendar_label='FIKTIVER Testkalender',holiday_dates=ARRAY[day]
 WHERE company_id=c;
 GET DIAGNOSTICS n=ROW_COUNT;
 results:=results||jsonb_build_object('01 Spediteur kann Regeln speichern',CASE WHEN n=1 THEN 'OK' ELSE 'FEHLER' END);
 PERFORM set_config('request.jwt.claim.sub',d::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated')::text,true);
 BEGIN
 UPDATE public.expense_rules SET partial_day=999 WHERE company_id=c;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION USING ERRCODE='PZ002',MESSAGE='Unerlaubte Aenderung'; END IF;
 results:=results||jsonb_build_object('02 Disponent darf Regeln nicht aendern','OK');
 EXCEPTION WHEN insufficient_privilege THEN results:=results||jsonb_build_object('02 Disponent darf Regeln nicht aendern','OK: verweigert');
 WHEN OTHERS THEN results:=results||jsonb_build_object('02 Disponent darf Regeln nicht aendern','FEHLER: '||SQLERRM);
 END;
 a:=(day+time '05:00') AT TIME ZONE 'Europe/Berlin';
 b:=(day+time '10:00') AT TIME ZONE 'Europe/Berlin';
 a2:=(day+time '11:00') AT TIME ZONE 'Europe/Berlin';
 b2:=(day+time '16:00') AT TIME ZONE 'Europe/Berlin';
 p:=jsonb_build_object('driver_id',f,'vehicle_id',vehicle,'tour_date',day,'tour_number','TEST-'||gen_random_uuid(),'planned_start',a,'planned_end',b,'planned_km',100);
 t1:=public.create_tour_atomic(p,'[]');
 t2:=public.create_tour_atomic(p||jsonb_build_object('tour_number','TEST-'||gen_random_uuid(),'planned_start',a2,'planned_end',b2),'[]');
 PERFORM set_config('request.jwt.claim.sub',f::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',f,'role','authenticated')::text,true);
 BEGIN
 UPDATE public.expense_rules SET partial_day=999 WHERE company_id=c;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION USING ERRCODE='PZ002',MESSAGE='Unerlaubte Aenderung'; END IF;
 results:=results||jsonb_build_object('03 Fahrer darf Regeln nicht aendern','OK');
 EXCEPTION WHEN insufficient_privilege THEN results:=results||jsonb_build_object('03 Fahrer darf Regeln nicht aendern','OK: verweigert');
 WHEN OTHERS THEN results:=results||jsonb_build_object('03 Fahrer darf Regeln nicht aendern','FEHLER: '||SQLERRM);
 END;
 PERFORM public.start_tour(t1);
 INSERT INTO public.work_records(tour_id,driver_id,work_start,work_end,break_minutes,driving_minutes,availability_minutes,absence_minutes,night_minutes,sunday_minutes,holiday_minutes,actual_km,overnight,day_type,weekend_eligible,source,bonus_intervals)
 VALUES(t1,f,a,b,0,240,0,300,0,0,0,100,false,'single',false,'manual',jsonb_build_array(jsonb_build_object('start',a,'end',b)));
 SELECT jsonb_build_object('night',night_minutes,'sunday',sunday_minutes,'holiday',holiday_minutes) INTO m FROM public.work_records WHERE tour_id=t1;
 results:=results||jsonb_build_object('04 Automatische Zuschlagsminuten',CASE WHEN m='{"night":60,"sunday":0,"holiday":300}'::jsonb THEN 'OK: '||m::text ELSE 'FEHLER: '||m::text END);
 p:=public.preview_expenses(t1);
 results:=results||jsonb_build_object('05 Individuelle Pauschale ab exakt 5 Stunden',CASE WHEN (p->>'expenses')::numeric=19.50 THEN 'OK' ELSE 'FEHLER: '||p::text END);
 results:=results||jsonb_build_object('06 Automatischer Samstagszuschlag',CASE WHEN (p->>'weekend_bonus')::numeric=80 THEN 'OK' ELSE 'FEHLER: '||p::text END);
 results:=results||jsonb_build_object('07 Individuelle Nacht- und Feiertagsbetraege',CASE WHEN (p->>'night_bonus')::numeric=5 AND (p->>'holiday_bonus')::numeric=50 THEN 'OK' ELSE 'FEHLER: '||p::text END);
 PERFORM public.complete_tour(t1);
 PERFORM public.start_tour(t2);
 INSERT INTO public.work_records(tour_id,driver_id,work_start,work_end,break_minutes,driving_minutes,availability_minutes,absence_minutes,night_minutes,sunday_minutes,holiday_minutes,actual_km,overnight,day_type,weekend_eligible,source,bonus_intervals)
 VALUES(t2,f,a2,b2,0,240,0,300,0,0,0,100,false,'single',false,'manual',jsonb_build_array(jsonb_build_object('start',a2,'end',b2)));
 p:=public.preview_expenses(t2);
 results:=results||jsonb_build_object('08 Langschicht ab 10 Stunden und keine Doppelpauschale',CASE WHEN (p->>'twelve_hour_bonus')::numeric=60 AND (p->>'expenses')::numeric=0 AND (p->>'weekend_bonus')::numeric=0 THEN 'OK' ELSE 'FEHLER: '||p::text END);
 PERFORM public.complete_tour(t2);
 SELECT jsonb_build_object('total',sum(total_amount),'meal',sum(expenses),'shift',sum(twelve_hour_bonus),'weekend',sum(weekend_bonus),'night',sum(night_bonus),'holiday',sum(holiday_bonus)) INTO m FROM public.settlements WHERE tour_id IN(t1,t2);
 results:=results||jsonb_build_object('09 Gesamtbetrag 264,50 EUR',CASE WHEN m='{"total":264.50,"meal":19.50,"shift":60,"weekend":80,"night":5,"holiday":100}'::jsonb THEN 'OK: '||m::text ELSE 'FEHLER: '||m::text END);
 RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='Rollback';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN results:=results||jsonb_build_object('10 Testdaten und Regeln zurueckgerollt','OK');
 WHEN OTHERS THEN results:=results||jsonb_build_object('99 Testabbruch',SQLSTATE||': '||SQLERRM,'10 Testdaten und Regeln zurueckgerollt','OK');
 END;
 RETURN QUERY SELECT key,value FROM jsonb_each_text(results) ORDER BY key;
END $$;
SELECT * FROM pg_temp.fk_test_configurable();
