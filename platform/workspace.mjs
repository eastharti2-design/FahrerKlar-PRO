import { csv, xml, xlsx, preview } from './easystart.mjs'
import { searchCatalogue } from './catalogue.mjs'
import { quote } from './economics.mjs'
const plans = new Map()
export function clearLocalState() {
  plans.clear()
}
const cash = (n) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n / 100)
export function toolsFor(job) {
  return [
    'Kalender',
    'Datenschutz',
    ...(job === 'spediteur' ? ['Fahrzeugdaten', 'Kalkulation', 'EasyStart'] : []),
  ]
}
export async function renderTools(name, s, { el, field, btn, profile, db, get, stopGPS }) {
  if (!toolsFor(profile.role).includes(name)) return
  if (name === 'Datenschutz') {
    el(
      'p',
      'Dein Zugang ist an deinen Betrieb und deine Rolle gebunden. Standortdaten werden nur nach deinem Start während einer aktiven Tour erfasst. Beende die Aufzeichnung vor Privatfahrten.',
      s,
    )
    btn(s, 'Standortfreigabe in der App beenden', () => {
      stopGPS()
      el('p', 'Die Ortung ist beendet.', s)
    })
    el(
      'p',
      'Bei Fragen zu betrieblichen Unterlagen, zur Berichtigung, Einschränkung oder Löschung wende dich an den Datenschutzkontakt deines Betriebs. Der folgende Auszug enthält nur dein Profil und die dir zugeordneten Touren.',
      s,
    )
    btn(s, 'Eigenen Auszug herunterladen', async () => {
      const trips = await get(
        db
          .from('tours')
          .select('tour_date,tour_number,planned_start,planned_end,planned_km,status')
          .eq('driver_id', profile.id)
          .order('tour_date'),
      )
      if (!s.isConnected) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify({ profil: profile, touren: trips }, null, 2)], { type: 'application/json' }),
      )
      a.download = 'FahrerKlar-Auszug.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    })
  }
  if (name === 'Kalender') {
    const today = new Date(),
      date = field(
        s,
        'Monat',
        'month',
        today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0'),
      )
    const box = el('div', null, s)
    let generation = 0
    async function draw() {
      const token = ++generation
      box.replaceChildren()
      if (!/^\d{4}-\d{2}$/.test(date.value)) return
      const month = date.value,
        [y, m] = month.split('-').map(Number)
      const upper = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)
      let query = db
        .from('tours')
        .select('tour_date,tour_number,planned_start,planned_end,status')
        .gte('tour_date', month + '-01')
        .lt('tour_date', upper)
      if (profile.role === 'fahrer') query = query.eq('driver_id', profile.id)
      const rows = await get(query.order('planned_start'))
      if (token !== generation || !box.isConnected) return
      let day
      for (const t of rows) {
        if (t.tour_date !== day) {
          day = t.tour_date
          el(
            'h3',
            new Date(day + 'T12:00:00').toLocaleDateString('de-DE', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            }),
            box,
          )
        }
        const a = el('article', null, box)
        el('strong', t.tour_number, a)
        el(
          'p',
          [t.planned_start, t.planned_end]
            .map((v) =>
              v ? new Date(v).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : 'offen',
            )
            .join(' – '),
          a,
        )
        el('small', t.status, a)
      }
      if (!rows.length) el('p', 'Für diesen Monat sind keine Touren eingetragen.', box)
    }
    date.onchange = () =>
      draw().catch(() => {
        box.textContent = 'Kalender derzeit nicht verfügbar.'
      })
    await draw()
  }
  if (name === 'EasyStart') {
    el(
      'p',
      'Datei auf diesem Gerät prüfen. Es werden keine Daten hochgeladen oder geändert. Verwende für Excel ein Blatt mit reinen Werten. Nummern und Datumsangaben bitte als Text speichern.',
      s,
    )
    const input = field(s, 'Datei auswählen', 'file')
    input.accept = '.csv,.xml,.xlsx'
    const sep = el('select', null, el('label', 'CSV-Trennzeichen', s))
    for (const [text, x] of [
      ['Semikolon', ';'],
      ['Komma', ','],
      ['Tabulator', '\t'],
    ])
      el('option', text, sep).value = x
    const out = el('div', null, s)
    const clear = () => out.replaceChildren()
    input.onchange = clear
    sep.onchange = clear
    btn(s, 'Vorschau prüfen', async () => {
      clear()
      const file = input.files[0]
      if (!file || file.size > 2_000_000) throw Error('Datei bis 2 MB auswählen')
      const ext = file.name.split('.').at(-1).toLowerCase()
      if (!['xml', 'csv', 'xlsx'].includes(ext)) throw Error('CSV, XML oder XLSX auswählen')
      const rows =
        ext === 'xlsx'
          ? await xlsx(new Uint8Array(await file.arrayBuffer()))
          : ext === 'xml'
            ? xml(await file.text())
            : csv(await file.text(), sep.value)
      if (file !== input.files[0]) return
      clear()
      const key = el('select', null, el('label', 'Eindeutige Spalte für Dubletten', out))
      rows[0].forEach((x, i) => (el('option', x, key).value = i))
      const data = el('div', null, out)
      const show = () => {
        data.replaceChildren()
        const records = preview(rows, Number(key.value))
        el(
          'p',
          records.length +
            ' Zeilen · ' +
            records.filter((x) => x.faults.length).length +
            ' mit Prüfhinweisen. Abgleich innerhalb der Datei. Vorschau der ersten 20 Zeilen.',
          data,
        )
        for (const r of records.slice(0, 20)) {
          const card = el('article', null, data)
          el('strong', 'Zeile ' + r.row + ' · ' + (r.faults.join(', ') || 'ohne Hinweis'), card)
          r.cells.forEach((v, i) => el('p', (rows[0][i] || 'Zusatzfeld') + ' · ' + v.slice(0, 160), card))
        }
      }
      key.onchange = show
      show()
    })
  }
  if (name === 'Fahrzeugdaten') {
    el(
      'p',
      'Herstellerangaben zu Varianten. Fehlende Werte sind offen. Für die Einsatzplanung sind die Papiere des tatsächlichen Fahrzeugs und die aktuelle Beladung erforderlich.',
      s,
    )
    const search = field(s, 'Marke, Baureihe oder Motor', 'search')
    const list = el('div', null, s)
    const draw = () => {
      list.replaceChildren()
      const matches = searchCatalogue(search.value.trim())
      el('small', matches.length + ' Varianten', list)
      for (const row of matches) {
        const a = el('article', null, list)
        el('strong', row.make + ' · ' + row.model, a)
        el('p', row.variant, a)
        if (row.nm) el('p', (row.kW ? row.kW + ' kW' : row.ps + ' PS') + ' · ' + row.nm + ' Nm', a)
        if (row.floorWithPartitionMm)
          el(
            'p',
            'Bodenlänge mit Trennwand ' +
              row.floorWithPartitionMm +
              ' mm · Breite zwischen Radkästen ' +
              row.betweenWheelArchesMm +
              ' mm',
            a,
          )
        el('p', 'Baujahr ' + (row.modelYear ?? 'offen') + ' · Achslasten offen · Leergewicht offen', a)
        const link = el('a', 'Herstellerquelle öffnen', a)
        link.href = row.source
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
      }
    }
    search.oninput = draw
    draw()
  }
  if (name === 'Kalkulation') {
    el(
      'p',
      'Netto in Euro. Geprüfte Preise und Quellen selbst eintragen. Das Fahrzeugprofil bleibt bis zur Abmeldung oder zum Neuladen im Arbeitsspeicher. Null nur bei tatsächlich entfallenden Kosten eintragen.',
      s,
    )
    const scope = profile.company_id + '/' + profile.id,
      previous = plans.get(scope) ?? {}
    const form = el('form', null, s),
      details = el('details', null, form)
    details.open = !previous.vehicle
    el('summary', 'Fahrzeug und Kostensätze', details)
    const inputs = {},
      value = (parent, k, label, type = 'text') => {
        const el = field(parent, label, type, previous[k] ?? '')
        inputs[k] = el
        el.required = true
        if (type === 'number') {
          el.min = '0'
          el.step = '0.001'
          el.inputMode = 'decimal'
        }
      }
    value(details, 'vehicle', 'Fahrzeugtyp')
    for (const [k, l] of Object.entries({
      diesel: 'Kraftstoff €/l',
      consumption: 'Verbrauch l/100 km',
      hourly: 'Personal €/h',
      leasing: 'Leasing oder Finanzierung €/km',
      insurance: 'Versicherung €/km',
      maintenance: 'Wartung €/km',
      tyres: 'Reifen €/km',
      depreciation: 'Weiterer Verschleiß €/km',
      overhead: 'Gemeinkosten €/km',
      margin: 'Zielmarge auf den Umsatz in %',
    }))
      value(details, k, l, 'number')
    value(details, 'fuelSource', 'Preisquelle')
    value(details, 'checked', 'Preis geprüft am', 'date')
    value(details, 'until', 'Preis gültig bis einschließlich', 'date')
    const keys = Object.keys(inputs)
    value(form, 'route', 'Strecke / Routenreferenz')
    for (const [k, l] of Object.entries({
      km: 'Gesamtkilometer einschließlich Leerfahrt',
      minutes: 'Arbeitszeit in Minuten',
      expenses: 'Spesen €',
      toll: 'Gesamtmaut €',
    }))
      value(form, k, l, 'number')
    value(form, 'tollSource', 'Quelle der Maut für diese Fahrt')
    value(form, 'tollDate', 'Maut geprüft am', 'date')
    value(form, 'tollUntil', 'Maut gültig bis einschließlich', 'date')
    el('button', 'Nettoangebot berechnen', form).type = 'submit'
    const out = el('article', null, s)
    out.hidden = true
    form.oninput = () => {
      out.hidden = true
    }
    form.onsubmit = (e) => {
      e.preventDefault()
      out.replaceChildren()
      out.hidden = false
      const v = (k) => inputs[k].value.trim(),
        n = (k, factor = 100) => {
          const a = Number(v(k)) * factor
          if (!v(k) || !Number.isSafeInteger(Math.round(a)) || Math.abs(a - Math.round(a)) > 1e-6)
            throw Error(k)
          return Math.round(a)
        }
      const src = (k, d, u) => ({
        currency: 'EUR',
        source: v(k),
        checkedAt: Date.parse(v(d) + 'T00:00:00'),
        validUntil: Date.parse(v(u) + 'T23:59:59'),
      })
      const base = { tenant: profile.company_id, vehicleType: v('vehicle') }
      try {
        const result = quote(
          {
            ...base,
            diesel: { ...src('fuelSource', 'checked', 'until'), milliEurPerL: n('diesel', 1000) },
            mlPer100Km: n('consumption', 1000),
            hourlyCents: n('hourly'),
            marginBps: n('margin'),
            milliEurPerKm: Object.fromEntries(
              ['leasing', 'insurance', 'maintenance', 'tyres', 'depreciation', 'overhead'].map((k) => [
                k,
                n(k, 1000),
              ]),
            ),
          },
          {
            ...base,
            routeId: v('route'),
            distanceM: n('km', 1000),
            expenseCents: n('expenses'),
            toll: {
              ...src('tollSource', 'tollDate', 'tollUntil'),
              routeId: v('route'),
              vehicleType: v('vehicle'),
              cents: n('toll'),
            },
          },
          n('minutes', 1),
        )
        plans.set(scope, Object.fromEntries(keys.map((k) => [k, v(k)])))
        el('h3', cash(result.priceCents) + ' netto', out)
        el('p', 'Kosten ' + cash(result.costCents) + ' · Gewinn ' + cash(result.profitCents), out)
        el('small', 'Interne Kalkulation. Unterlagen für Kunden getrennt erstellen.', out)
      } catch (error) {
        el('p', 'Angaben oder Gültigkeit prüfen. Hinweis zum Feld ' + error.message, out)
      }
    }
  }
}
