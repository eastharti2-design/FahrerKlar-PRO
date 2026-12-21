BEGIN;
ALTER TABLE public.expense_rules
 ADD COLUMN IF NOT EXISTS night_start time,
 ADD COLUMN IF NOT EXISTS night_end time,
 ADD COLUMN IF NOT EXISTS calendar_from date,
 ADD COLUMN IF NOT EXISTS calendar_until date,
 ADD COLUMN IF NOT EXISTS calendar_label text,
 ADD COLUMN IF NOT EXISTS holiday_dates date[] DEFAULT '{}'::date[];
ALTER TABLE public.work_records ADD COLUMN IF NOT EXISTS bonus_intervals jsonb;
-- Exact net work intervals, UTC timestamps, classification in German local time.
-- The company supplies its own applicable holiday calendar and night window.
CREATE OR REPLACE FUNCTION public.calculate_bonus_minutes(p_intervals jsonb,p_night_start time,p_night_end time,p_calendar_from date,p_calendar_until date,p_holidays date[])
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE item jsonb; a timestamptz; b timestamptz; previous_end timestamptz;
 total integer:=0; nights integer:=0; sundays integer:=0; holidays integer:=0;
 n integer; su integer; h integer; mins integer;
BEGIN
 IF p_intervals IS NULL OR jsonb_typeof(p_intervals)<>'array' OR jsonb_array_length(p_intervals) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Arbeitsintervalle fehlen oder ungueltig'; END IF;
 IF p_night_start IS NULL OR p_night_end IS NULL OR p_night_start=p_night_end
 OR extract(second FROM p_night_start)<>0 OR extract(second FROM p_night_end)<>0
 OR p_calendar_from IS NULL OR p_calendar_until IS NULL OR p_calendar_until<p_calendar_from OR p_holidays IS NULL
 THEN RAISE EXCEPTION 'Zuschlagsregeln oder Feiertagskalender fehlen'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_intervals) ORDER BY (value->>'start')::timestamptz LOOP
  IF COALESCE(item->>'start','') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' OR COALESCE(item->>'end','') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' THEN RAISE EXCEPTION 'Zeitstempel mit Zeitzone erforderlich'; END IF;
  a:=(item->>'start')::timestamptz; b:=(item->>'end')::timestamptz;
  IF NOT isfinite(a) OR NOT isfinite(b) OR b<=a OR b-a>interval '24 hours' OR mod(extract(epoch FROM a),60)<>0 OR mod(extract(epoch FROM b),60)<>0 THEN RAISE EXCEPTION 'Arbeitsintervalle muessen minutengenau sein'; END IF;
  IF previous_end IS NOT NULL AND a<previous_end THEN RAISE EXCEPTION 'Arbeitsintervalle ueberschneiden sich'; END IF;
  IF (a AT TIME ZONE 'Europe/Berlin')::date<p_calendar_from OR ((b-interval '1 minute') AT TIME ZONE 'Europe/Berlin')::date>p_calendar_until THEN RAISE EXCEPTION 'Feiertagskalender deckt Arbeitsdatum nicht ab'; END IF;
  mins:=extract(epoch FROM b-a)/60; total:=total+mins;
  IF total>1440 THEN RAISE EXCEPTION 'Mehr als 24 Stunden Nettoarbeitszeit'; END IF;
  SELECT count(*) FILTER(WHERE CASE WHEN p_night_start<p_night_end THEN local_time::time>=p_night_start AND local_time::time<p_night_end ELSE local_time::time>=p_night_start OR local_time::time<p_night_end END),
  count(*) FILTER(WHERE extract(isodow FROM local_time)=7),
  count(*) FILTER(WHERE local_time::date=ANY(p_holidays))
  INTO n,su,h FROM (SELECT x AT TIME ZONE 'Europe/Berlin' AS local_time FROM generate_series(a,b-interval '1 minute',interval '1 minute') x) q;
  nights:=nights+n; sundays:=sundays+su; holidays:=holidays+h; previous_end:=b;
 END LOOP;
 RETURN jsonb_build_object('work_minutes',total,'night_minutes',nights,'sunday_minutes',sundays,'holiday_minutes',holidays);
END $$;
REVOKE ALL ON FUNCTION public.calculate_bonus_minutes(jsonb,time,time,date,date,date[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.calculate_bonus_minutes(jsonb,time,time,date,date,date[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.fk_derive_bonus_minutes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.expense_rules%ROWTYPE; t public.tours%ROWTYPE; m jsonb;
BEGIN
 IF NEW.bonus_intervals IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO STRICT t FROM public.tours WHERE id=NEW.tour_id;
 SELECT * INTO STRICT e FROM public.expense_rules WHERE company_id=t.company_id;
 IF COALESCE(trim(e.calendar_label),'')='' THEN RAISE EXCEPTION 'Feiertagsregion in Unternehmensregeln fehlt'; END IF;
 m:=public.calculate_bonus_minutes(NEW.bonus_intervals,e.night_start,e.night_end,e.calendar_from,e.calendar_until,e.holiday_dates);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.bonus_intervals) i WHERE (i->>'start')::timestamptz<NEW.work_start OR (i->>'end')::timestamptz>NEW.work_end) THEN RAISE EXCEPTION 'Arbeitsintervalle ausserhalb der Schicht'; END IF;
 IF (m->>'work_minutes')::numeric IS DISTINCT FROM extract(epoch FROM NEW.work_end-NEW.work_start)/60-NEW.break_minutes-NEW.availability_minutes THEN RAISE EXCEPTION 'Nettointervalle passen nicht zu Arbeitszeit minus Pausen und Bereitschaft'; END IF;
 NEW.night_minutes:=(m->>'night_minutes')::integer;
 NEW.sunday_minutes:=(m->>'sunday_minutes')::integer;
 NEW.holiday_minutes:=(m->>'holiday_minutes')::integer;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fk_derive_bonus_minutes ON public.work_records;
CREATE TRIGGER fk_derive_bonus_minutes BEFORE INSERT OR UPDATE ON public.work_records FOR EACH ROW EXECUTE FUNCTION public.fk_derive_bonus_minutes();
REVOKE ALL ON FUNCTION public.fk_derive_bonus_minutes() FROM PUBLIC,anon,authenticated;
INSERT INTO public.app_versions(version,description) VALUES('2.3','Zuschlagsminuten aus Nettoarbeitsintervallen') ON CONFLICT(version) DO NOTHING;
COMMIT;
SELECT version,description,installed_at FROM public.app_versions WHERE version='2.3';
