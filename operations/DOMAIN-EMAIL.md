# FahrerKlar – Domain und E-Mail-Einrichtung
Status: Domain und Pages-Platzhalter laut Betreiber erreichbar. Kein Zugriff auf das Cloudflare-Konto über die verfügbaren GitHub-Werkzeuge; die folgenden Dashboard-Schritte sind noch nicht ausgeführt.

## E-Mail Routing (Empfang, keine Mailbox)
1. https://dash.cloudflare.com/ öffnen, fahrerklar.de auswählen. Email Routing bzw. Compute > Email Service > Email Routing öffnen.
2. Zieladresse des geschäftlichen FahrerKlar-Gmail-Kontos hinzufügen und per Bestätigungsmail verifizieren. Kein privates Postfach verwenden. Bestehende MX/SPF-Einträge prüfen und nicht ungeprüft entfernen; bei bisher ungenutzter Domain die von Cloudflare angezeigten erforderlichen DNS-Einträge bestätigen.
3. Je eine aktive Regel mit Aktion Weiterleiten an die verifizierte Zieladresse anlegen: info@fahrerklar.de, support@fahrerklar.de, feedback@fahrerklar.de, buchhaltung@fahrerklar.de; zusätzlich kontakt@fahrerklar.de als Alias. Catch-all deaktiviert lassen.
4. Von einem anderen Konto an jede Adresse eine neutrale Testnachricht senden; Zustellung, Spamordner und Antwortadresse prüfen. Keine echten Personal- oder Rechnungsdaten als Test versenden.
5. Antworten aus Gmail gehen zunächst von der Gmail-Adresse ab. Domain-Absender erfordert gesonderten SMTP-/Mailbox- oder passenden Versanddienst und verifizierte SPF/DKIM/DMARC-Konfiguration. Kein kostenpflichtiges Paket ohne ausdrückliche Freigabe.

## Website
Das bestehende Pages-Projekt bleibt bei der Platzhalter-Konfiguration. Die eigentliche Website liegt in website/. Vor öffentlichem Start Impressum und Datenschutzhinweise fertigstellen. Für private Vorschau Cloudflare Access bei Preview Deployments aktivieren und Schutz aus einem privaten Browserfenster prüfen. Die Preview-Policy allein schützt nicht die Produktionsdomain oder das öffentliche GitHub-Repository. In einem gesonderten geschützten Vorschauprojekt nur website/ als Ausgabe verwenden; nicht die Repository-Wurzel. Keine echten Daten und keine Veröffentlichung von rechtlichen Platzhaltern.

Nach rechtlicher und technischer Freigabe: fahrerklar-pro > Settings > Build: main, Framework None, Build command leer, Output directory website; erneut deployen. HTTPS, iPhone, Desktop, Links, Anbieterkennzeichnung, Datenschutzhinweise und E-Mail-Empfang überprüfen.
App und Demo erst später in getrennten Projekten und mit separater Zugriffskontrolle bzw. Testdaten bereitstellen.

Offizielle Anleitungen:
https://developers.cloudflare.com/email-service/get-started/route-emails/
https://developers.cloudflare.com/email-service/configuration/email-routing-addresses/
https://developers.cloudflare.com/pages/configuration/preview-deployments/
https://developers.cloudflare.com/pages/framework-guides/deploy-anything/
