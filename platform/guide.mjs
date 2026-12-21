// The labels also link to the view they describe. No data are created by the guide.
export const guides = {
  fahrer: [
    [
      'Kalender',
      'Deine Woche ansehen',
      'Wähle den Monat und prüfe die geplanten Zeiten. Bei einer Änderung schreibst du der Disposition im Chat.',
    ],
    [
      'Touren',
      'Am Fahrzeug und beim Kunden',
      'Öffne die Details deiner Tour. Starte die Tour vor der Dienstfahrt. Bei jedem Kunden tippst du zuerst auf „Ankunft erfassen“, danach auf „Abfahrt erfassen“.',
    ],
    [
      'Touren',
      'Die Schicht prüfen',
      'Gib deine tatsächlichen Zeiten und Pausen ein und speichere sie. Prüfe die Spesenvorschau und die Stopps vor dem Abschluss. Korrekturen müssen anschließend dokumentiert werden.',
    ],
    ['Abrechnung', 'Den Monat sichern', 'Prüfe den gewünschten Monat und wähle „Drucken / PDF“.'],
  ],
  disponent: [
    [
      'Aufträge',
      'Auftrag erfassen',
      'Trage Auftrag, Kunde und beide Adressen ein. Überprüfe Zeitfenster, Ladung und Lademeter anhand der Originalunterlagen.',
    ],
    [
      'Touren',
      'Tour planen',
      'Wähle Fahrer und Fahrzeug aus. Trage Zeiten ein, füge die Stopps in Fahrtreihenfolge hinzu und speichere die Tour.',
    ],
    [
      'Touren',
      'Aufträge zuordnen',
      'Öffne die geplante Tour. Wähle die Aufträge aus und erzeuge die Kundenstopps nur einmal. Prüfe Reihenfolge und Kapazität.',
    ],
    [
      'Chat',
      'Änderungen besprechen',
      'Wähle den richtigen Fahrer aus. Der Chat ist für die direkte Abstimmung zwischen Fahrer und Disposition vorgesehen.',
    ],
  ],
  spediteur: [
    [
      'EasyStart',
      'Bestandsdaten prüfen',
      'Wähle die Kopie einer Tabelle aus. Prüfe die Vorschau anhand einer eindeutigen Spalte. Die Datei wird dabei nicht übernommen.',
    ],
    [
      'Fahrzeugdaten',
      'Referenz finden',
      'Suche Hersteller und Variante. Gleiche die Angaben mit den Fahrzeugpapieren ab. Unbekannte Werte bleiben offen.',
    ],
    [
      'Fuhrpark',
      'Fahrzeugdaten ergänzen',
      'Öffne das zugeordnete Fahrzeug. Prüfe Nutzlast und Innenmaße direkt am Fahrzeug und anhand der Papiere.',
    ],
    [
      'Kalkulation',
      'Angebot vorbereiten',
      'Trage zuerst die Kostensätze ein. Nutze geprüfte Preise für Kraftstoff und Maut. Das interne Ergebnis enthält vertrauliche Kosten.',
    ],
    [
      'Abrechnung',
      'Monate vergleichen',
      'Prüfe die Beträge und dokumentiere erforderliche Korrekturen getrennt.',
    ],
  ],
}
export function introduction(root, job, { el, btn, open }) {
  const title = { fahrer: 'Fahrdienst', disponent: 'Disposition', spediteur: 'Unternehmensleitung' }[job]
  el('h3', 'Erste Schritte · ' + title, root)
  const list = el('ol', null, root)
  list.className = 'steps'
  for (const [view, label, detail] of guides[job]) {
    const li = el('li', null, list)
    el('strong', label, li)
    el('p', detail, li)
    btn(li, view + ' öffnen', () => open(view))
  }
  el('h3', 'Häufige Fragen', root)
  const faqs = [
    [
      'Warum sehe ich keine Tour?',
      'Prüfe Monat, Rolle und Zuordnung. Bitte die Disposition, den Eintrag zu prüfen. Lege die Tour bei einem Verbindungsfehler nicht erneut an.',
    ],
    [
      'Wie stoppe ich GPS?',
      'Tippe in den Tourdetails auf „GPS stoppen“ oder im Bereich Datenschutz auf „Standortfreigabe in der App beenden“. Beende die Erfassung vor jeder Privatfahrt. Beim Wechsel in den Hintergrund stoppt sie in dieser App-Ansicht.',
    ],
    [
      'Warum weichen die Kilometer ab?',
      'GPS kann in Tunneln oder bei schwachem Empfang Lücken haben. Prüfe vor dem Speichern die tatsächlich gefahrenen Kilometer am Fahrzeug.',
    ],
    [
      'Was fehlt bei einer Berechnung?',
      'Prüfe die Zeiten, Unternehmensregeln, Einheiten und Gültigkeitsdaten. Lasse fehlende Pflichtwerte klären. Der Rechner ersetzt keine Prüfung von Lenkzeiten und Ladungssicherung.',
    ],
    [
      'Wie melde ich einen Fehler?',
      'Öffne Feedback und beschreibe den letzten Schritt und die Fehlermeldung. Lasse Namen, PINs, Anmeldedaten, genaue Positionen und private Nachrichten weg.',
    ],
  ]
  for (const [question, answer] of faqs) {
    const row = el('details', null, root)
    el('summary', question, row)
    el('p', answer, row)
  }
}
