import { createHash } from 'node:crypto'
import { integer } from './economics.mjs'
export const providers = Object.freeze({
  telematics: Object.freeze([
    'My Scania',
    'Fleetboard',
    'MAN RIO',
    'Volvo Connect',
    'PACCAR Connect',
    'Optifleet',
    'IVECO ON',
    'Webfleet',
    'Geotab',
    'Samsara',
  ]),
  tacho: Object.freeze(['VDO', 'Continental', 'AUMOVIO', 'Stoneridge', 'Intellic EFAS', 'ACTIA']),
  freight: Object.freeze([
    'TIMOCOM',
    'Trans.eu',
    'Teleroute',
    'Wtransnet',
    'Transporeon',
    'B2PWeb',
    '123cargo',
  ]),
})
const id = (x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(x)
const digest = (data) => createHash('sha256').update(data).digest('hex')
const fresh = (stamp, now, max) =>
  Number.isSafeInteger(stamp) && stamp > 0 && stamp <= now && now - stamp <= max
const location = (x) =>
  Number.isFinite(x?.lat) && Math.abs(x.lat) <= 90 && Number.isFinite(x?.lon) && Math.abs(x.lon) <= 180
const day = 86400000
// Supply a server-side adapter for each contracted feed. Never accept URLs, tenants or scopes from clients.
export async function synchronise({ binding, adapters, vault, store, now = Date.now() }) {
  const b = binding
  if (
    !id(b?.tenant) ||
    !id(b?.vehicle) ||
    !id(b?.externalId) ||
    !providers.telematics.includes(b?.provider) ||
    b.enabled !== true ||
    !Number.isSafeInteger(b.authorisedUntil) ||
    b.authorisedUntil <= now
  )
    return { status: 'not-authorised' }
  const adapter = adapters.get(b.provider)
  if (!adapter || typeof adapter.pull !== 'function') return { status: 'no-adapter' }
  const scope = { tenant: b.tenant, provider: b.provider, vehicle: b.vehicle }
  try {
    const prev = await store.checkpoint(scope)
    const credentials = await vault.forBinding(scope)
    if (!credentials || credentials.tenant !== b.tenant || credentials.provider !== b.provider) throw Error()
    const allowLocation =
      b.businessTrip === true && b.tracking === true && b.privateTrip === false && b.visibleToDriver === true
    const items = await adapter.pull({
      id: b.externalId,
      credentials,
      cursor: prev.cursor,
      allowLocation,
      signal: AbortSignal.timeout(8000),
    })
    if (!Array.isArray(items.records) || items.records.length > 1000 || !id(items.cursor)) throw Error()
    let stamp = prev.at ?? 0,
      metres = prev.odometerM ?? 0
    const records = []
    for (const x of items.records) {
      if (x.externalId !== b.externalId || !fresh(x.at, now, day) || x.at <= stamp) throw Error()
      const record = { at: x.at }
      if (x.odometerM !== undefined)
        record.odometerM = metres = integer(x.odometerM, 'Kilometerstand', Number.MAX_SAFE_INTEGER, metres)
      if (x.totalFuelMl !== undefined)
        record.totalFuelMl = integer(x.totalFuelMl, 'Gesamtverbrauch', Number.MAX_SAFE_INTEGER)
      if (['On', 'Off', 'Idle'].includes(x.engine)) record.engine = x.engine
      if (x.usedMl !== undefined) record.usedMl = integer(x.usedMl, 'Verbrauch')
      if (x.status !== undefined && ['moving', 'stopped', 'off', 'unknown'].includes(x.status))
        record.status = x.status
      if (
        allowLocation &&
        x.privateTrip === false &&
        x.tripId === b.tripId &&
        id(b.tripId) &&
        fresh(x.at, now, 120000) &&
        location(x)
      )
        record.position = { lat: x.lat, lon: x.lon, tripId: b.tripId }
      records.push(record)
      stamp = x.at
    }
    // Optimistic commit must re-check the binding and tracking permission inside the transaction.
    const ok = await store.commitIfCurrent(scope, {
      previous: prev.cursor,
      revision: b.revision,
      cursor: items.cursor,
      records,
      at: stamp,
      odometerM: metres,
    })
    return ok === true
      ? { status: 'saved', count: records.length, more: items.more === true }
      : { status: 'conflict' }
  } catch {
    return { status: 'unavailable' }
  }
}
// No DDD decoding or signature claim. Store exact bytes in a private, append-only quarantine.
export async function archiveDDD({ tenant, driver, kind, bytes, store }) {
  if (
    !id(tenant) ||
    !id(driver) ||
    !['card', 'unit'].includes(kind) ||
    !(bytes instanceof Uint8Array) ||
    !bytes.length ||
    bytes.length > 20 * 1024 * 1024
  )
    throw Error('Ungültiger Import')
  const original = Buffer.from(bytes),
    sha256 = digest(original)
  const ref = { tenant, driver, kind, sha256 }
  const result = await store.putIfAbsent(ref, original)
  if (!['stored', 'exists'].includes(result) || digest(await store.read(ref)) !== sha256)
    throw Error('Archivprüfung fehlgeschlagen')
  return { ...ref, duplicate: result === 'exists', signature: 'unchecked', payrollReady: false }
}
export function downloadReminder(kind, oldestUncopiedEvent, now = Date.now()) {
  if (!['card', 'unit'].includes(kind)) throw Error('Datenart fehlt')
  integer(oldestUncopiedEvent, 'Ältestes ungesichertes Ereignis', now, 1)
  // Conservative reminder on the preceding calendar day in Europe/Berlin, not a legal deadline decision.
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const date = parts.format(oldestUncopiedEvent)
  const reminder = new Date(Date.parse(date + 'T00:00:00Z') + day * (kind === 'card' ? 27 : 89))
    .toISOString()
    .slice(0, 10)
  return { reminder, due: parts.format(now) >= reminder }
}
export function activitySummary(events) {
  // Pre-parsed chronological intervals. Missing, overlapping or dual-driver intervals need review.
  const totals = { driving: 0, work: 0, standby: 0, break: 0, rest: 0 }
  if (!Array.isArray(events) || !events.length) throw Error('Keine Ereignisse')
  let previous = null,
    review = false,
    driven = 0,
    split = false
  const warnings = []
  for (const e of events) {
    if (
      !Object.hasOwn(totals, e.kind) ||
      !Number.isSafeInteger(e.start) ||
      !Number.isSafeInteger(e.end) ||
      e.start < 0 ||
      e.end <= e.start ||
      e.start < previous
    )
      throw Error('Zeitfolge')
    if (previous !== null && e.start !== previous) {
      review = true
      split = false
      driven = 0
    }
    const minutes = (e.end - e.start) / 60000
    if (e.crew === true) review = true
    totals[e.kind] += minutes
    if (e.kind === 'driving') {
      if (driven <= 270 && driven + minutes > 270)
        warnings.push({ type: 'review-driving-break', at: e.start + (270 - driven) * 60000 })
      driven += minutes
    }
    if (['break', 'rest'].includes(e.kind) && e.assisting === false) {
      if (minutes >= 45 || (split && minutes >= 30)) {
        driven = 0
        split = false
      } else if (minutes >= 15) split = true
    } else if (['break', 'rest'].includes(e.kind)) review = true
    previous = e.end
  }
  return { totals, warnings, review, payrollReady: false }
}
export function recipientStatus({ grant, shipment, eta, fix, now = Date.now() }) {
  // Caller resolves a scoped token and a single authorised shipment. No object spreads here.
  if (
    !id(grant?.shipment) ||
    !id(grant.tenant) ||
    grant.authorised !== true ||
    grant.revoked !== false ||
    !Number.isSafeInteger(grant.until) ||
    grant.until <= now ||
    grant.shipment !== shipment?.id ||
    grant.tenant !== shipment.tenant ||
    !['planned', 'enroute', 'arrived', 'delivered', 'cancelled'].includes(shipment.status)
  )
    return null
  const out = { shipment: shipment.id, status: shipment.status }
  if (
    shipment.status !== 'enroute' ||
    !eta ||
    eta.shipment !== shipment.id ||
    eta.tenant !== shipment.tenant ||
    !id(shipment.trip) ||
    eta.trip !== shipment.trip ||
    eta.verified !== true ||
    !fresh(eta.at, now, 120000) ||
    !Number.isSafeInteger(eta.arrival) ||
    eta.arrival <= now
  )
    return out
  out.arrival = eta.arrival
  if (Number.isSafeInteger(shipment.promised)) out.delayed = eta.arrival > shipment.promised
  if (
    eta.arrival - now <= 1800000 &&
    shipment.previousStopDeparted === true &&
    grant.location === true &&
    shipment.isNext === true &&
    shipment.driverSharing === true &&
    shipment.privateTrip === false &&
    location(fix) &&
    fix.tenant === shipment.tenant &&
    fix.trip === shipment.trip &&
    fresh(fix.at, now, 90000) &&
    Number.isSafeInteger(shipment.departedAt) &&
    fix.at >= shipment.departedAt &&
    fix.privateTrip === false
  ) {
    out.position = { lat: Math.round(fix.lat * 100) / 100, lon: Math.round(fix.lon * 100) / 100 }
  }
  return out
}
