# FahrerKlar PRO · Integration

Der Entwicklungszweig führt den vorhandenen App-Stand von release-2.0 mit der Projektstruktur von main zusammen. Die Website und das vorgelagerte PIN-Formular werden nicht geändert. Die private Zugangskontrolle gehört zum bestehenden Serverprojekt. Dieser Zweig ist keine Bereitstellungsfreigabe.

## Lokale Prüfung

- Node 24 mit `node --test tests/*.test.mjs` für die statischen Prüfungen und Rechen-, Datenschutz- und Adaptertests.
- Optional mit lokal installiertem Playwright und Chromium `node tests/mobile.mjs`. Der Test ersetzt den Client im Browser durch eine lokale Attrappe, sperrt alle ausgehenden Aufrufe und verwendet erfundene Rollen. CHROMIUM kann den Pfad zum Browser angeben. XLSX_FIXTURE kann eine Datei mit der Spalte Nr und den Zeilen 1, 1, 2 angeben. Auf dem iPhone die Bedienung und den Wechsel in den Hintergrund separat abnehmen.
- Keine der historischen SQL-Dateien automatisch ausführen. Die App prüft den Datenbankstand. Kalender und manuelle Zeiten verwenden die vorhandenen Schnittstellen von 2.2. Die erweiterte Konfiguration von Zuschlägen und die Intervallautomatik verlangen 2.3.1. Die Dateien unter supabase dokumentieren den bestehenden Versionsverlauf, keine initiale Vollsicherung.
- Der Katalog enthält Referenzdaten. Verbrauch, tatsächliche Achslasten und Streckenfreigabe müssen separat geprüft werden. Der KVA berechnet eine Umsatzmarge. Eine bestehende Einstellung für Gewinnaufschlag darf nicht übernommen werden.
- Importe sind lokale Vorschauen mit Dublettenprüfung innerhalb der Datei. Ohne bestätigte Zuordnung keine Schreiboperation. Die Kalenderansicht ist lesend. Der Datenschutzauszug ist ein begrenzter Auszug.
- Connect benötigt einen geprüften Serveradapter, Mandantenbindung, Secret-Speicher und atomare Checkpoints. Keine Zugangsdaten ins Frontend. Die Tacho-Funktionen arbeiten mit bereits dekodierten Zeitintervallen und einem expliziten Archiv-Adapter. Die Rückladungsbewertung erlaubt keine Buchung.

## Freigabeverfahren

1. Im bestehenden abgeschotteten System Datenbankstand, RLS, Storage, Zugriffsmasken, TTLs und Zielhosts abgleichen. Reale Daten bleiben gesperrt.
2. Versionsstände von Worker und Assets sowie eine verschlüsselte Sicherung von Datenbank, Dateien und Laufzeitkonfiguration getrennt verwahren. Rücksicherung auf dem isolierten Stand nachweisen.
3. Server, Mandantenrollen und Zugriffsentzug auf allen Geräten im Test gegen die vorgesehenen Schnittstellen prüfen. Abbruch bei fehlender Anmeldung, fehlender API-Freigabe, Datenlücke oder nicht sicherer Sperre.
4. App- und Datenbankrevision dokumentieren und unabhängig freigeben. Vor dem Wechsel sämtliche Domains einschließlich technischer und älterer Vorschauen abnehmen. Nur den überprüften Stand über die bestehende Auslieferung bereitstellen.
5. Bei Fehlern zuerst Zugriffe sperren und den letzten geprüften Worker samt Assets wiederherstellen. Keine unkontrollierte Datenbankrücksetzung. Änderungen seit der Sicherung sichern und eine geprüfte Vorwärtskorrektur oder Wiederherstellung im isolierten System durchführen.

Keine Produktivdaten, Identifikatoren einzelner Kunden, PINs, GPS-Daten oder privaten Inhalte in die Build-Protokolle aufnehmen.

## Samsara EU im Serverbetrieb

Der nur lesende Adapter für den [Fahrzeugdatenstrom](https://developers.samsara.com/reference/getvehiclestatsfeed) verwendet den [EU-Endpunkt](https://developers.samsara.com/docs/multi-region-deployment-faq) und [Fortsetzungsmarken](https://developers.samsara.com/docs/vehicle-stats-feed). Nach schriftlicher Berechtigung und Prüfung des Zugriffsbereichs wird samsaraEU() in der serverseitigen Adapter-Map unter Samsara eingetragen. Das Secret muss zum hinterlegten Kunden, zum Anbieter und zur Fahrzeugzuordnung gehören. Keine Zugangsdaten im Browser oder Repository. Nur Leseberechtigung für Fahrzeugstatistiken vorsehen. Keine Freigabe für Standortdaten.

Der Adapter übernimmt OBD-Kilometerstand in Metern, Motorzustand und kumulativen Kraftstoffzähler in Millilitern. Motor an ist kein Nachweis einer Fahrt. Der unverarbeitete Zähler ist kein verifizierter Streckenverbrauch. Transaktionen müssen Zuordnung und Revision beim Schreiben erneut prüfen. Pro Abruf nur eine Seite verarbeiten. Bei more=false mindestens fünf Sekunden warten. Bei Fehlern mit steigender Wartezeit wiederholen und Verantwortliche ohne Rohdaten benachrichtigen. Fehlende, alte oder zeitlich überlappende Daten, Zählertausch, Anbieterlimits und echte Exportformate im Realtest klären. Der Adapter ist nicht im laufenden Dienst registriert.
