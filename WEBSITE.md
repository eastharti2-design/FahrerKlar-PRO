# FahrerKlar Website

Die öffentliche Produktseite befindet sich getrennt vom App-Quellcode in `website/`. Die Dateien im Repository-Hauptverzeichnis sind nicht Teil des Website-Deployments.

## Cloudflare Pages
Aktueller Produktionszweig: main.
Nach rechtlicher Freigabe und Sichtprüfung:
- Framework preset: None
- Build command: leer (bisheriger Platzhalter-Befehl muss entfernt werden)
- Build output directory: website
- Root directory: Repository-Wurzel
- Production branch: main

Alternativ, falls die Oberfläche einen Build-Befehl verlangt: `exit 0`.
Nur das Verzeichnis website veröffentlichen, niemals die gesamte Repository-Wurzel.

Die Seite ist eine Produktvorschau ohne Formulare, Tracking, externe Skripte oder Login. Alle dargestellten Beispieldaten sind fiktiv. Keine Freigabe für Bestellungen oder Kundenregistrierung.

Vor öffentlichem geschäftlichen Start: Anbieterkennzeichnung, Kontaktinformationen und Datenschutzhinweise mit bestätigten Angaben ergänzen, rechtlich prüfen lassen, mobile Darstellung und HTTPS prüfen. Erst dann die Noindex-Einstellungen bei gewünschter Suchmaschinenindexierung entfernen. Die bestehende Cloudflare-Platzhalterseite bleibt bis zur Anpassung der Build-Einstellungen unverändert.

## App
Eine spätere separate, zugriffsgeschützte Bereitstellung unter app.fahrerklar.de und ggf. demo.fahrerklar.de einrichten. Kein Verweis auf eine ungeschützte unfertige App und keine Freigabe realer Kundendaten.

## Tests
Interne Navigationsziele, lokale Assets, mobile Layoutregeln und Kennzeichnung der Produktvorschau statisch prüfen. Browser- und Cloudflare-Tests erst nach Bereitstellung möglich.
