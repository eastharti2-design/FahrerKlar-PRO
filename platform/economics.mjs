// Operational EUR calculations. Integer cents, distance in metres, time in minutes.
// "marginBps" is a fraction of sales. Do not copy a legacy cost markup into this field.
export function integer(n, label, max = 1_000_000_000, min = 0) {
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new RangeError(label)
  return n
}
const text = (s, label) => {
  if (typeof s !== 'string' || !s.trim()) throw Error(label)
  return s.trim()
}
const scaled = (n, d) => Number((n + d / 2n) / d)
const product = (d, ...ns) =>
  scaled(
    ns.reduce((a, b) => a * BigInt(b), 1n),
    BigInt(d),
  )
const costKeys = ['leasing', 'insurance', 'maintenance', 'tyres', 'depreciation', 'overhead']
export function quote(profile, route, minutes, now = Date.now()) {
  const vehicle = text(profile.vehicleType, 'Fahrzeugtyp fehlt')
  if (vehicle !== route.vehicleType || text(profile.tenant, 'Mandant fehlt') !== route.tenant)
    throw Error('Profil passt nicht zur Fahrt')
  const distance = integer(route.distanceM, 'Strecke', 10_000_000, 1)
  integer(minutes, 'Arbeitszeit', 60 * 24 * 60, 1)
  integer(now, 'Zeit', Number.MAX_SAFE_INTEGER, 1)
  for (const source of [profile.diesel, route.toll]) {
    if (!source || source.currency !== 'EUR' || !text(source.source, 'Quelle fehlt'))
      throw Error('Geprüfte EUR-Kosten fehlen')
    integer(source.checkedAt, 'Prüfdatum', now, 1)
    integer(source.validUntil, 'Quelle veraltet', Number.MAX_SAFE_INTEGER, now + 1)
  }
  if (text(route.routeId, 'Routenbezug fehlt') !== route.toll.routeId || route.toll.vehicleType !== vehicle)
    throw Error('Mautbezug fehlt')
  const costs = {
    fuel: product(
      1_000_000_000,
      distance,
      integer(profile.mlPer100Km, 'Verbrauch', 300000, 1),
      integer(profile.diesel.milliEurPerL, 'Kraftstoffpreis', 20000, 1),
    ),
    wages: product(60, minutes, integer(profile.hourlyCents, 'Personalkosten', 1_000_000, 1)),
    expenses: integer(route.expenseCents, 'Spesen'),
    toll: integer(route.toll.cents, 'Maut'),
  }
  for (const k of costKeys)
    costs[k] = product(10000, distance, integer(profile.milliEurPerKm?.[k], k, 100000))
  const costCents = Object.values(costs).reduce((a, b) => a + b, 0)
  const rate = integer(profile.marginBps, 'Zielmarge', 9900)
  const priceCents = Number((BigInt(costCents) * 10000n + BigInt(9999 - rate)) / BigInt(10000 - rate))
  return {
    costs,
    costCents,
    priceCents,
    profitCents: priceCents - costCents,
    vehicle,
    routeId: route.routeId,
    currency: 'EUR',
  }
}

export function benefits(day, rules) {
  // Accumulate once per local calendar day. The caller supplies verified intervals
  // without overlap and amounts already booked for that day.
  const absence = integer(day.absenceMin, 'Abwesenheit', 1500)
  const threshold = integer(rules.thresholdMin, 'Schwelle', 1500, 1)
  const eligible = absence >= threshold
  if (!Number.isInteger(day.isoDay) || day.isoDay < 1 || day.isoDay > 7) throw Error('Wochentag fehlt')
  const result = {
    allowance: eligible ? integer(rules.allowanceCents, 'Spesen') : 0,
    saturday: day.isoDay === 6 && day.manualSaturday === true ? integer(rules.saturdayCents, 'Samstag') : 0,
  }
  for (const k of ['night', 'sunday', 'holiday']) {
    result[k] = product(
      600000,
      integer(day[k + 'Min'], k, absence),
      integer(rules.hourlyCents, 'Lohn', 1000000),
      integer(rules[k + 'Bps'], k, 50000),
    )
  }
  for (const k of Object.keys(result)) result[k] -= integer(day.booked?.[k], 'Bisher verbucht: ' + k)
  return result
}

export function backhaul(profile, state, offer, now = Date.now()) {
  const rejected = (reason) => ({ eligible: false, reason, bookable: false })
  if (!state || !offer || state.tenant !== profile.tenant || offer.tenant !== state.tenant)
    return rejected('Mandant')
  const route = offer.route
  if (
    !route ||
    route.includesHome !== true ||
    route.start !== text(state.unload, 'Entladeort') ||
    route.home !== text(state.home, 'Heimziel') ||
    route.originFix !== text(state.positionId, 'Standort') ||
    route.vehicleType !== profile.vehicleType ||
    offer.vehicleType !== profile.vehicleType
  )
    return rejected('Route oder Fahrzeug')
  if (!Number.isSafeInteger(offer.validUntil) || offer.validUntil <= now || offer.verified !== true)
    return rejected('Angebot unbestätigt')
  if (
    !Array.isArray(offer.projectedAxleKg) ||
    !Array.isArray(state.axleLimitsKg) ||
    offer.projectedAxleKg.length < 2 ||
    offer.projectedAxleKg.length !== state.axleLimitsKg.length ||
    offer.projectedAxleKg.some(
      (kg, i) => integer(kg, 'Achslast', 100000, 1) > integer(state.axleLimitsKg[i], 'Achslimit', 100000, 1),
    )
  )
    return rejected('Achslasten')
  if (
    offer.adrRequired !== false &&
    (offer.adrRequired !== true || offer.adrApproved !== true || state.adrApproved !== true)
  )
    return rejected('ADR')
  const limits = [
    ['weightKg', 'freeKg'],
    ['loadingMm', 'freeLoadingMm'],
    ['driveMin', 'remainingDriveMin'],
    ['workMin', 'remainingWorkMin'],
    ['detourM', 'maxDetourM'],
  ]
  for (const [need, remaining] of limits)
    if (
      integer(offer[need], need, 100000000, need === 'detourM' ? 0 : 1) > integer(state[remaining], remaining)
    )
      return rejected(remaining)
  if (offer.driveMin > offer.workMin || offer.detourM > route.distanceM) return rejected('Zeit oder Umweg')
  const estimate = quote(profile, route, offer.workMin, now)
  const revenue = integer(offer.revenueCents, 'Erlös', 1_000_000_000, 1),
    profit = revenue - estimate.costCents
  return {
    eligible: revenue >= estimate.priceCents,
    estimate,
    revenue,
    profit,
    marginBps: Math.floor((profit * 10000) / revenue),
    requiredApprovals: ['driver', 'dispo'],
    bookable: false,
  }
}
