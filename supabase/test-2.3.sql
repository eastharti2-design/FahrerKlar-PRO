WITH tests(name,actual,expected) AS (
 VALUES
 ('01 Nacht, Sonntag, fiktiver Feiertag',
 public.calculate_bonus_minutes('[{"start":"2026-12-19T21:00:00Z","end":"2026-12-20T01:00:00Z"}]', '22:00','06:00','2026-01-01','2026-12-31',ARRAY[date '2026-12-20']),
 '{"work_minutes":240,"night_minutes":240,"sunday_minutes":120,"holiday_minutes":120}'::jsonb),
 ('02 Zwei Intervalle mit Pause',
 public.calculate_bonus_minutes('[{"start":"2026-12-20T04:00:00Z","end":"2026-12-20T05:00:00Z"},{"start":"2026-12-20T06:00:00Z","end":"2026-12-20T08:00:00Z"}]', '22:00','06:00','2026-01-01','2026-12-31','{}'::date[]),
 '{"work_minutes":180,"night_minutes":60,"sunday_minutes":180,"holiday_minutes":0}'::jsonb),
 ('03 Zeitumstellung Herbst',
 public.calculate_bonus_minutes('[{"start":"2026-10-25T00:00:00Z","end":"2026-10-25T03:00:00Z"}]', '22:00','06:00','2026-01-01','2026-12-31','{}'::date[]),
 '{"work_minutes":180,"night_minutes":180,"sunday_minutes":180,"holiday_minutes":0}'::jsonb)
)
SELECT name AS pruefung, CASE WHEN actual=expected THEN 'OK' ELSE 'FEHLER' END AS ergebnis,actual,expected FROM tests ORDER BY name;
