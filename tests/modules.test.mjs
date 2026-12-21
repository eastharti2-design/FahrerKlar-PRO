import test from 'node:test'
import assert from 'node:assert/strict'
import { benefits, quote, backhaul } from '../platform/economics.mjs'
import {
  archiveDDD,
  recipientStatus,
  downloadReminder,
  activitySummary,
  synchronise,
} from '../platform/connect.mjs'
import { csv, preview } from '../platform/easystart.mjs'
import { catalogue, searchCatalogue } from '../platform/catalogue.mjs'
import { toolsFor } from '../platform/workspace.mjs'
const now = Date.now(),
  source = { source: 'fixture', currency: 'EUR', checkedAt: now - 1, validUntil: now + 100 }
const base = { tenant: 'alpha', vehicleType: 'fixture' }
const profile = {
  ...base,
  mlPer100Km: 30000,
  hourlyCents: 3000,
  marginBps: 2000,
  diesel: { ...source, milliEurPerL: 1500 },
  milliEurPerKm: {
    leasing: 100,
    insurance: 100,
    maintenance: 100,
    tyres: 100,
    depreciation: 100,
    overhead: 100,
  },
}
const route = {
  ...base,
  distanceM: 100000,
  routeId: 'a',
  toll: { ...source, routeId: 'a', vehicleType: 'fixture', cents: 1000 },
  expenseCents: 4000,
  includesHome: true,
  home: 'A',
  start: 'B',
  originFix: '7',
}
test('KVA anteilige Kosten und Zielmarge auf Umsatz', () => {
  const r = quote(profile, route, 120, now)
  assert.equal(r.costs.fuel, 4500)
  assert.equal(r.costs.wages, 6000)
  assert.equal(r.costs.tyres, 1000)
  assert.equal(r.costCents, 21500)
  assert.equal(r.priceCents, 26875)
  assert.equal(r.profitCents, 5375)
})
test('KVA keine Schätzwerte bei fehlenden oder veralteten Angaben', () => {
  for (const bad of [
    { toll: null },
    { toll: { ...route.toll, validUntil: now } },
    { expenseCents: null },
    { tenant: 'x' },
    { routeId: 'b' },
  ])
    assert.throws(() => quote(profile, { ...route, ...bad }, 120, now))
  assert.throws(() => quote({ ...profile, milliEurPerKm: {} }, route, 120, now))
})
test('Spesen ab zwölf Stunden und manueller Samstag nur einmal', () => {
  const rules = {
    thresholdMin: 720,
    allowanceCents: 4000,
    saturdayCents: 17500,
    hourlyCents: 2000,
    nightBps: 2500,
    sundayBps: 0,
    holidayBps: 0,
  }
  const d = {
    absenceMin: 720,
    isoDay: 6,
    nightMin: 60,
    sundayMin: 0,
    holidayMin: 0,
    booked: { allowance: 0, saturday: 0, night: 0, sunday: 0, holiday: 0 },
  }
  assert.equal(benefits({ ...d, absenceMin: 719 }, rules).allowance, 0)
  assert.deepEqual(benefits(d, rules), { allowance: 4000, saturday: 0, night: 500, sunday: 0, holiday: 0 })
  assert.equal(benefits({ ...d, manualSaturday: true }, rules).saturday, 17500)
  assert.equal(
    benefits({ ...d, manualSaturday: true, booked: { ...d.booked, saturday: 17500 } }, rules).saturday,
    0,
  )
})
test('Rückladung prüft Kapazität, Zeit, ADR und Erlös und bucht nie selbst', () => {
  const state = {
    tenant: 'alpha',
    freeKg: 4000,
    freeLoadingMm: 5000,
    axleLimitsKg: [5000, 8000],
    home: 'A',
    unload: 'B',
    positionId: '7',
    remainingDriveMin: 120,
    remainingWorkMin: 180,
    maxDetourM: 14000,
  }
  const offer = {
    ...base,
    route,
    verified: true,
    validUntil: now + 300,
    projectedAxleKg: [4000, 6000],
    weightKg: 3000,
    loadingMm: 3500,
    driveMin: 90,
    workMin: 120,
    detourM: 5000,
    adrRequired: false,
    revenueCents: 30000,
  }
  const result = backhaul(profile, state, offer, now)
  assert.equal(result.bookable, false)
  assert.equal(result.eligible, true)
  assert.equal(result.profit, 8500)
  for (const x of [
    { adrRequired: true },
    { weightKg: 4001 },
    { workMin: 181 },
    { driveMin: 121 },
    { loadingMm: 5001 },
    { detourM: 14001 },
    { revenueCents: 20000 },
    { projectedAxleKg: [5001, 6000] },
    { tenant: 'b' },
    { verified: false },
  ])
    assert.equal(backhaul(profile, state, { ...offer, ...x }, now).eligible, false)
})
test('Einzelne Sendung, dynamische Grenze, Privatfahrt, Zeitüberschreitung und Zustellung', () => {
  const shipment = {
    tenant: 'a',
    id: 's',
    trip: 't',
    privateTrip: false,
    departedAt: now - 30000,
    status: 'enroute',
    isNext: true,
    previousStopDeparted: true,
    driverSharing: true,
    promised: now + 30000,
    secrets: 'never',
  }
  const grant = {
    tenant: 'a',
    shipment: 's',
    authorised: true,
    revoked: false,
    location: true,
    until: now + 3000,
  }
  const eta = { tenant: 'a', shipment: 's', trip: 't', verified: true, at: now, arrival: now + 1800000 }
  const fix = { tenant: 'a', trip: 't', privateTrip: false, at: now, lat: 50.1234, lon: 9.1234 }
  const check = (x) => recipientStatus({ grant, shipment, eta, fix, now, ...x })
  assert.deepEqual(check({}), {
    shipment: 's',
    status: 'enroute',
    arrival: eta.arrival,
    delayed: true,
    position: { lat: 50.12, lon: 9.12 },
  })
  for (const item of [
    { eta: { ...eta, arrival: eta.arrival + 1 } },
    { shipment: { ...shipment, privateTrip: true } },
    { shipment: { ...shipment, status: 'delivered' } },
    { shipment: { ...shipment, isNext: false } },
    { fix: { ...fix, at: now - 90001 } },
    { fix: { ...fix, trip: 'other' } },
    { eta: null },
  ])
    assert.ok(!check(item).position)
  assert.equal(check({ grant: { ...grant, tenant: 'z' } }), null)
})
test('DDD bytegenau, Dublette und defekter Rücklesetest', async () => {
  let stored
  const store = {
    putIfAbsent: async (_, x) => (stored ? 'exists' : ((stored = x), 'stored')),
    read: async () => stored,
  }
  const args = { tenant: 't', driver: 'd', kind: 'card', bytes: new Uint8Array([0, 2, 255, 1]), store }
  const a = await archiveDDD(args)
  assert.equal(a.duplicate, false)
  assert.equal(a.payrollReady, false)
  assert.equal((await archiveDDD(args)).duplicate, true)
  stored[0] = 1
  await assert.rejects(archiveDDD(args))
})
test('Terminhinweis ab ältestem Ereignis und 15 + 30 Minuten', () => {
  const at = Date.UTC(2026, 0, 1, 1)
  assert.equal(downloadReminder('card', at, at).reminder, '2026-01-28')
  assert.equal(downloadReminder('unit', at, at).reminder, '2026-03-31')
  const item = (start, end, kind = 'driving') => ({
    kind,
    start: start * 60000,
    end: end * 60000,
    assisting: false,
  })
  const events = [
    item(0, 120),
    item(120, 135, 'break'),
    item(135, 285),
    item(285, 315, 'break'),
    item(315, 320),
  ]
  assert.equal(activitySummary(events).warnings.length, 0)
  assert.equal(activitySummary([item(0, 271)]).warnings.length, 1)
  assert.equal(activitySummary([{ ...item(0, 120), crew: true }]).review, true)
  assert.throws(() => activitySummary([item(0, 20), item(10, 30)]))
})
test('Synchronisierung ohne echten Anbieter bleibt inaktiv, privater Fix wird verworfen', async () => {
  const b = {
    tenant: 'a',
    vehicle: 'v',
    externalId: 'e',
    provider: 'My Scania',
    enabled: true,
    authorisedUntil: now + 5000,
    tracking: true,
    privateTrip: true,
    businessTrip: false,
    visibleToDriver: true,
    tripId: 't',
  }
  const adapters = new Map()
  let saved
  const args = {
    binding: b,
    adapters,
    now,
    vault: { forBinding: async () => ({ tenant: 'a', provider: b.provider }) },
    store: {
      checkpoint: async () => ({ cursor: 'before', odometerM: 100 }),
      commitIfCurrent: async (_, x) => {
        saved = x
        return true
      },
    },
  }
  assert.equal((await synchronise(args)).status, 'no-adapter')
  adapters.set(b.provider, {
    pull: async () => ({
      cursor: 'new',
      records: [
        { externalId: 'e', at: now, odometerM: 102, privateTrip: false, tripId: 't', lat: 3, lon: 5 },
      ],
    }),
  })
  assert.equal((await synchronise(args)).status, 'saved')
  assert.deepEqual(saved.records, [{ at: now, odometerM: 102 }])
  adapters.set(b.provider, {
    pull: async () => {
      throw Error('private data')
    },
  })
  assert.deepEqual(await synchronise(args), { status: 'unavailable' })
})
test('CSV-Vorschau, Text mit Trennzeichen, Mehrzeiler, Dubletten und Formelhinweis', () => {
  const rows = csv('Nr;Adresse\r\nA;"B;C"\r\na;"ein\nText"\r\nD;=A1')
  const r = preview(rows, 0)
  assert.equal(r[0].cells[1], 'B;C')
  assert.deepEqual(r[1].faults, ['Dublette'])
  assert.deepEqual(r[2].faults, ['Formelzeichen prüfen'])
  assert.throws(() => csv('a;A\n1;2'))
  assert.throws(() => csv('a;b\n1;"unfertig'))
})
test('Katalogeinträge bleiben Referenzen und unbekannte Baujahre werden nicht geraten', () => {
  assert.equal(catalogue.length, 41)
  assert.ok(catalogue.every((t) => t.source.startsWith('https://') && t.referenceOnly))
  assert.equal(searchCatalogue('IVECO', 2026).length, 7)
  assert.equal(searchCatalogue('Scania', 2005).length, 0)
  assert.ok(searchCatalogue('Volvo')[0].missing.includes('grossKg'))
  assert.equal(toolsFor('disponent').includes('Kalkulation'), false)
})
