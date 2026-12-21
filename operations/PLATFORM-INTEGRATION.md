# Plattformintegration

Status: Entwicklungszweig; keine Produktionsfreigabe.

## Bestand
Die App verwendet bereits Supabase Auth und einen öffentlichen Publishable Key. Das Schema ist nicht im Repository versioniert. Vor Migrationen vorhandene Tabellen, Views, Funktionen, Storage-Policies und RLS prüfen. Keine echten Kundendaten in GitHub exportieren.

## Supabase
1. Bestehendes Projekt im Dashboard öffnen.
2. Schema ohne Daten und ohne Geheimnisse inventarisieren; insbesondere profiles, tours, tour_stops, work_records, vehicles, gps_points, driver_card_imports, monthly_summary, gps_distance und RPCs complete_tour / preview_expenses.
3. Migrationen gegen eine isolierte Testdatenbank prüfen. Keine produktive Migration ohne Backup und überprüften Rollback.
4. Mandantentrennung, Rollen, private Chats, abgeschlossene Touren und Storage-Zugriffe mit negativen Tests absichern.
5. API-Zugangsdaten ausschließlich serverseitig speichern.

## Cloudflare
Bestehendes Pages-Projekt und GitHub-Verknüpfung prüfen. Website-Ausgabeverzeichnis: website (vor Änderung mit aktuellem Projekt abgleichen). Produktionsbranch main unverändert lassen. Preview-Deployments nur mit Zugriffsschutz; keine echten Kundendaten. DNS und Mail-Einträge unverändert lassen.

## Release-Reihenfolge
Schema-Audit → Auth/RLS → atomare Tourenerstellung → SmartLoad/KVA → Connect/TachoConnect → Tracking → EasyStart/White-Label → Privacy Center → Tests → Freigabe.
Externe APIs bleiben deaktiviert bis Vertrag, Berechtigung und echte Verbindung geprüft sind. Keine kostenpflichtigen Tarife ohne Freigabe.
