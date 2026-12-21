// Manufacturer variants only. Never copy these into an operating vehicle without a document check.
const sources = {
  ford: 'https://www.ford.de/content/dam/guxeu/de/documents/price-list/commercial-vehicles/transit-custom/PL-FordTransitCustomKastenwagenDoppelkabineLKWMSRT_DE_1662_15022024160901_sicher.pdf#page=43',
  volvo:
    'https://www.volvotrucks.de/content/dam/volvo-trucks/markets/master/p2764/trucks/models/volvo-fh-aero/landing/Volvo-FH-aero-infosheet-EN-Global.pdf#page=2',
  scania: 'https://www.scania.com/de/de/home/products/trucks/xt/xt-specifications.html',
  man: 'https://www.man.eu/content/dam/man/countries/doc/bw-master/truck/broschueren/industry/man-lkw-branchen-feuerwehrfahrzeuge-de.pdf/_jcr_content/renditions/original./man-lkw-branchen-feuerwehrfahrzeuge-de.pdf#page=22',
  daimler:
    'https://www.mercedes-benz-trucks.com/content/dam/brandhub/global/files/bauma-2025/CIFA-SPA-Arocs-4453-K-8x4-4---DE.pdf.coredownload.pdf#page=2',
  iveco:
    'https://www.iveco.com/czechrepublic/-/media/IVECOdotcom/MY26/Products/Brochures/IVECO_S-Way_MY26_brochure.pdf?rev=-1#page=12',
}
const records = []
function add(source, make, model, variant, fields) {
  const id = [source, model, variant].join('/').toLowerCase()
  if (records.some((x) => x.id === id)) throw Error('Doppelte Variante')
  records.push(
    Object.freeze({
      id,
      make,
      model,
      variant,
      ...fields,
      source: sources[source],
      checked: '2026-12-21',
      referenceOnly: true,
    }),
  )
}
for (const [size, length, height] of [
  ['L1', 2602, 1427],
  ['L2', 3002, 1425],
]) {
  add('ford', 'Ford', 'Transit Custom MS-RT Kastenwagen', size + ' H1 FWD/AWD', {
    floorWithPartitionMm: length,
    insideWidthMm: 1777,
    betweenWheelArchesMm: 1392,
    insideHeightMm: height,
  })
}
for (const [engine, kW, nm] of [
  ['D13 I-Save', 338, 2600],
  ['D13 I-Save', 353, 2700],
  ['D13', 368, 2500],
  ['D13 I-Save', 368, 2800],
  ['D13', 397, 2600],
]) {
  add('volvo', 'Volvo', 'FH Aero', engine + ' ' + kW + ' kW', { engine, kW, nm })
}
for (const [ps, nm] of [
  [420, 2300],
  [460, 2500],
  [500, 2650],
  [560, 2800],
]) {
  add('scania', 'Scania', 'XT', 'Super 13 l ' + ps + ' PS', { engine: 'Super 13 l', ps, nm })
}
const engines = {
  D0834: [
    [118, 600],
    [140, 750],
    [162, 850],
  ],
  D0836: [
    [184, 1050],
    [213, 1150],
    [235, 1250],
  ],
  D1556: [
    [243, 1600],
    [265, 1700],
    [294, 1800],
  ],
  D2676: [
    [324, 2250],
    [353, 2450],
    [382, 2650],
    [397, 2650],
  ],
  D3066: [
    [279, 2100],
    [302, 2180],
    [324, 2300],
    [353, 2500],
    [382, 2650],
    [412, 2800],
  ],
  D3876: [
    [397, 2700],
    [427, 2900],
    [471, 3000],
  ],
}
for (const [engine, variants] of Object.entries(engines))
  for (const [kW, nm] of variants)
    add('man', 'MAN', 'Motorenprogramm Euro VI', engine + ' ' + kW + ' kW', {
      engine,
      kW,
      nm,
      emission: 'Euro VI',
    })
add('daimler', 'Mercedes-Benz', 'Arocs 4453 K', 'CIFA 8x4/4 M3E', { engine: 'OM471', kW: 390, nm: 2600 })
for (const [engine, kW, nm, series] of [
  ['C9', 251, 1400, 'AT/AD'],
  ['C9', 265, 1650, 'AT/AD'],
  ['C9', 294, 1700, 'AT/AD'],
  ['XC13', 338, 2500, 'AS und AT/AD'],
  ['XC13', 368, 2600, 'AS und AT/AD'],
  ['XC13', 397, 2700, 'AT/AD'],
  ['XC13', 426, 2800, 'AS'],
])
  add('iveco', 'IVECO', 'S-Way MY26', series + ' ' + engine + ' ' + kW + ' kW', {
    engine,
    kW,
    nm,
    modelYear: 2026,
  })
export const catalogue = Object.freeze(records)
export const fields = Object.freeze([
  'modelYear',
  'body',
  'engine',
  'gearbox',
  'axleLayout',
  'wheelbaseMm',
  'emptyKg',
  'grossKg',
  'trainKg',
  'ratedAxlesKg',
  'fifthWheelKg',
  'trailerKg',
  'lengthMm',
  'widthMm',
  'heightMm',
  'loadingMm',
  'emission',
  'co2Class',
  'manufacturerConsumption',
  'floorWithPartitionMm',
  'insideWidthMm',
  'betweenWheelArchesMm',
  'insideHeightMm',
  'ps',
  'kW',
  'nm',
])
export function searchCatalogue(query = '', year) {
  if (year !== undefined && (!Number.isInteger(year) || year < 2005 || year > new Date().getUTCFullYear()))
    throw Error('Baujahr prüfen')
  return catalogue
    .filter(
      (x) =>
        ((year === undefined || x.modelYear === year) && x.id.includes(query.toLowerCase())) ||
        ((year === undefined || x.modelYear === year) &&
          [x.make, x.model, x.variant].join(' ').toLowerCase().includes(query.toLowerCase())),
    )
    .map((x) => ({ ...x, missing: fields.filter((k) => x[k] === undefined) }))
}
