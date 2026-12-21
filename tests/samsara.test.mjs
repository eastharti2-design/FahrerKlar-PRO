import test from 'node:test'
import assert from 'node:assert/strict'
import { samsaraEU } from '../platform/samsara.mjs'
import { synchronise } from '../platform/connect.mjs'
const now = Date.parse('2026-10-10T09:00:00Z'),
  id = '12345'
const binding = {
  provider: 'Samsara',
  tenant: 't',
  externalId: id,
  vehicle: 'v',
  enabled: true,
  authorisedUntil: now + 60000,
  revision: 1,
}
const c = { ...binding, region: 'EU', readVehicleStats: true, token: 'synthetic-value-for-offline-tests' }
const time = new Date(now).toISOString()
const sample = {
  id,
  obdOdometerMeters: [{ time, value: 125699 }],
  engineStates: [{ time, value: 'On' }],
  fuelConsumedMilliliters: [{ time, value: 60000 }],
  name: 'exclude',
  gps: [{ time, latitude: 0, longitude: 0 }],
}
const feed = (row) => Response.json({ data: [row], pagination: { endCursor: 'c2', hasNextPage: false } })
test('EU Abruf mit festem Host, Leserecht und einem Fahrzeug. Kein GPS und kein Fahrername', async () => {
  let saved, call
  const adapter = samsaraEU(async (url, options) => {
    call = { url, options }
    return feed(sample)
  })
  const status = await synchronise({
    now,
    binding,
    adapters: new Map([['Samsara', adapter]]),
    vault: { forBinding: async () => c },
    store: {
      checkpoint: async () => ({ cursor: 'c1' }),
      commitIfCurrent: async (scope, data) => {
        saved = data
        return true
      },
    },
  })
  assert.equal(status.status, 'saved')
  assert.equal(call.url.origin, 'https://api.eu.samsara.com')
  assert.equal(call.url.searchParams.get('vehicleIds'), id)
  assert.equal(call.url.searchParams.get('after'), 'c1')
  assert.ok(!call.url.href.includes(c.token) && !call.url.href.includes('gps'))
  assert.equal(call.options.redirect, 'error')
  assert.equal(call.options.headers.Authorization, 'Bearer ' + c.token)
  assert.deepEqual(saved.records, [{ at: now, odometerM: 125699, engine: 'On', totalFuelMl: 60000 }])
  assert.equal(saved.cursor, 'c2')
})
test('Falsche Zuordnung, Regionswechsel, fehlende Rechte und unbekannte Daten bleiben gesperrt', async () => {
  let calls = 0
  const adapter = samsaraEU(async () => {
    calls++
    return feed(sample)
  })
  for (const x of [
    { externalId: '888' },
    { region: 'US' },
    { readVehicleStats: false },
    { token: 'invalid' },
  ])
    await assert.rejects(adapter.pull({ id, credentials: { ...c, ...x } }))
  assert.equal(calls, 0)
  for (const fn of [
    () => feed({ ...sample, id: '11' }),
    () => feed({ ...sample, engineStates: [{ time, value: 'other' }] }),
    () => new Response('', { status: 429 }),
    () => {
      throw Error(c.token)
    },
  ])
    await assert.rejects(samsaraEU(fn).pull({ id, credentials: c }), (e) => !e.message.includes(c.token))
})
