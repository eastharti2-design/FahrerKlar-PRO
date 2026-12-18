# FahrerKlar PRO 2.0 – Testfreigabe

Entwicklungsstand, nicht produktiv freigegeben. Main bleibt unverändert.

## Prüfen
- node --input-type=module --check < app.js
- Safari iPhone: Anmeldung, Navigation, Abmeldung, relative Assets.
- Zwei Testmandanten, je Fahrer/Disponent/Spediteur: fremde Daten per REST/RPC dürfen nicht lesbar oder änderbar sein.
- Auftrag erstellen, zuordnen, Stopps erzeugen, Reihenfolge ändern, Zuordnung lösen, stornieren.
- Fahrer startet eigene Tour, zweiter Start muss scheitern, Ankunft vor Abfahrt, Arbeitszeit speichern, Vorschau, Abschluss, Monatsabrechnung.
- Fehlende Ladungsdaten, Überlast, unzulässige Reihenfolge, leere Eingaben testen.
- Feedback, Chat, Einstellungen, GPS nur Vordergrund, DDD-Upload.

## Offen vor Produktivfreigabe
Atomare Touranlage samt Aufträgen, sichere serverseitige Statusübergänge und Spesen pro Kalendertag, Korrekturworkflow, Mehrtagestouren/Doppelbesatzung, Registrierung und Einladungen, Fahrzeuganlage, Testdaten für drei Monate, automatische Feiertage, echte Routing-/Parkplatz-/DDD-Anbindung, Datenschutzprüfung. Keine realen Kundendaten vor bestandenen Mandantentests.
