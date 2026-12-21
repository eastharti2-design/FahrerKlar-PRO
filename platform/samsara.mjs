// Server only. Protocol references in operations/INTEGRATION-TESTS.md.
// Read a single vehicle. Location is excluded until trip-specific consent is verifiable.
const endpoint = 'https://api.eu.samsara.com/fleet/vehicles/stats/feed'
const cursorOK = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value)
const denied = () => {
  throw new Error('Datenquelle derzeit nicht verfügbar')
}
async function limited(response) {
  const max = 1024 * 1024
  if (
    response.status !== 200 ||
    response.redirected ||
    !response.headers.get('content-type')?.toLowerCase().startsWith('application/json') ||
    Number(response.headers.get('content-length')) > max
  )
    denied()
  const reader = response.body.getReader(),
    d = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0,
    text = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if ((bytes += value.byteLength) > max) {
      await reader.cancel()
      denied()
    }
    text += d.decode(value, { stream: true })
  }
  return JSON.parse(text + d.decode())
}
export function samsaraEU(transport = globalThis.fetch) {
  return {
    async pull({ id, credentials: c, cursor, signal }) {
      if (
        c?.provider !== 'Samsara' ||
        !c.tenant ||
        c.externalId !== id ||
        c.region !== 'EU' ||
        typeof id !== 'string' ||
        !/^[1-9][0-9]{0,24}$/.test(id) ||
        c.readVehicleStats !== true ||
        typeof c.token !== 'string' ||
        !/^[!-~]{16,4096}$/.test(c.token) ||
        (cursor != null && !cursorOK(cursor))
      )
        denied()
      const url = new URL(endpoint)
      url.searchParams.set('vehicleIds', id)
      url.searchParams.set('types', 'obdOdometerMeters,engineStates,fuelConsumedMilliliters')
      if (cursor != null) url.searchParams.set('after', cursor)
      try {
        const payload = await limited(
          await transport(url, {
            method: 'GET',
            redirect: 'error',
            cache: 'no-store',
            credentials: 'omit',
            signal: signal ?? AbortSignal.timeout(8000),
            headers: { Accept: 'application/json', Authorization: 'Bearer ' + c.token },
          }),
        )
        const next = payload?.pagination
        if (
          !Array.isArray(payload.data) ||
          payload.data.length > 1 ||
          !cursorOK(next?.endCursor) ||
          typeof next.hasNextPage !== 'boolean' ||
          (next.hasNextPage && next.endCursor === cursor)
        )
          denied()
        const points = new Map()
        for (const vehicle of payload.data) {
          if (vehicle.id !== id) denied()
          for (const [source, field] of [
            ['obdOdometerMeters', 'odometerM'],
            ['engineStates', 'engine'],
            ['fuelConsumedMilliliters', 'totalFuelMl'],
          ]) {
            if (!(source in vehicle)) continue
            if (!Array.isArray(vehicle[source]) || vehicle[source].length > 1000) denied()
            for (const { time, value } of vehicle[source]) {
              if (
                typeof time !== 'string' ||
                !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d\d:\d\d)$/.test(time) ||
                !Number.isSafeInteger(Date.parse(time))
              )
                denied()
              if (
                field === 'engine'
                  ? !['On', 'Off', 'Idle'].includes(value)
                  : !Number.isSafeInteger(value) || value < 0
              )
                denied()
              const at = Date.parse(time),
                point = points.get(at) ?? { externalId: id, at }
              if (field in point && point[field] !== value) denied()
              point[field] = value
              points.set(at, point)
            }
          }
        }
        if (points.size > 1000) denied()
        return {
          records: [...points.values()].sort((a, b) => a.at - b.at),
          cursor: next.endCursor,
          more: next.hasNextPage,
        }
      } catch {
        denied()
      }
    },
  }
}
