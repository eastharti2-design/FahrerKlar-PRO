// Preview only. No upsert or network I/O. All imported strings are untrusted.
const max = 5000
function validate(rows) {
  if (rows.length < 2 || rows.length > max + 1 || !rows[0].length || rows[0].length > 80)
    throw Error('Eine Kopfzeile und 1 bis 5.000 Datenzeilen erforderlich')
  const keys = rows[0].map((x) => x.trim().normalize('NFKC').toLowerCase())
  if (keys.some((x) => !x || x.length > 100) || new Set(keys).size !== keys.length)
    throw Error('Spaltenüberschriften fehlen oder sind doppelt')
  return rows
}
export function csv(text, separator = ';') {
  if (
    ![';', ',', '\t'].includes(separator) ||
    typeof text !== 'string' ||
    text.length > 2_000_000 ||
    text.includes('\0')
  )
    throw Error('Format oder Dateigröße prüfen')
  const rows = []
  let row = [],
    value = '',
    quoted = false,
    closed = false
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? '\n'
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        value += '"'
        i++
      } else if (c === '"') {
        quoted = false
        closed = true
      } else value += c
    } else if (c === separator || c === '\n') {
      row.push(value)
      value = ''
      closed = false
      if (row.length > 80 || rows.length > max + 1) throw Error('Datei zu groß')
      if (c === '\n') {
        if (row.some((x) => x.trim())) rows.push(row)
        row = []
      }
    } else if (c === '"' && !value && !closed) quoted = true
    else if (c === '"' || closed) throw Error('Anführungszeichen prüfen')
    else value += c
  }
  if (quoted) throw Error('Unvollständige CSV-Datei')
  return validate(rows)
}
function xmlDocument(text) {
  if (text.length > 4_000_000 || /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text))
    throw Error('XML-Verweise sind nicht erlaubt')
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error('Ungültiges XML')
  return doc
}
export function xml(text) {
  const rows = [...xmlDocument(text).documentElement.children]
  const columns = [...(rows[0]?.children ?? [])].map((n) => n.localName)
  return validate([
    columns,
    ...rows.map((row) => {
      const parts = [...row.children]
      if (
        parts.length !== columns.length ||
        parts.some((n, i) => n.localName !== columns[i] || n.children.length)
      )
        throw Error('Nur gleich aufgebaute, flache XML-Datensätze')
      return parts.map((n) => n.textContent)
    }),
  ])
}
// Restricted OOXML subset for values-only first sheets. Reject macros, formulas and unbounded decompression.
export async function xlsx(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22 || bytes.length > 2_000_000)
    throw Error('Excel-Dateigröße prüfen')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    u16 = (n) => view.getUint16(n, true),
    u32 = (n) => view.getUint32(n, true)
  const end = bytes.length - 22,
    decoder = new TextDecoder('utf-8', { fatal: true })
  if (u32(end) !== 0x06054b50 || u16(end + 10) > 200 || u16(end + 20) !== 0)
    throw Error('Kein unterstütztes XLSX-Archiv')
  let p = u32(end + 16),
    total = 0
  const sheets = new Map()
  for (let i = 0; i < u16(end + 10); i++) {
    if (u32(p) !== 0x02014b50 || u16(p + 8) & 1) throw Error('Verschlüsseltes oder ungültiges Excel-Archiv')
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + u16(p + 28))),
      len = u32(p + 20),
      loc = u32(p + 42),
      kind = u16(p + 10),
      size = u32(p + 24)
    p += 46 + u16(p + 28) + u16(p + 30) + u16(p + 32)
    if (/vbaProject|externalLinks|embeddings|worksheets\/sheet(?!1\.xml$)/i.test(name))
      throw Error('Eine reine Datentabelle ohne Makros oder Verknüpfungen verwenden')
    if (!['xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml'].includes(name)) continue
    if (sheets.has(name) || u32(loc) !== 0x04034b50 || ![0, 8].includes(kind) || size > 4_000_000)
      throw Error('Excel-Inhalt prüfen')
    const start = loc + 30 + u16(loc + 26) + u16(loc + 28)
    if (start + len > end) throw Error('Unvollständiges Archiv')
    const chunk = bytes.subarray(start, start + len)
    let stream = new Blob([chunk]).stream()
    if (kind === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'))
    const reader = stream.getReader()
    const parts = []
    let actual = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      actual += value.length
      if (total > 6_000_000 || actual > size) {
        await reader.cancel()
        throw Error('Tabelle zu groß')
      }
      parts.push(value)
    }
    if (actual !== size) throw Error('Unvollständige Tabelle')
    sheets.set(name, xmlDocument(decoder.decode(await new Blob(parts).arrayBuffer())))
  }
  const sheet = sheets.get('xl/worksheets/sheet1.xml')
  if (!sheet || sheet.querySelector('f,hyperlink')) throw Error('Eine Tabelle mit reinen Werten verwenden')
  const strings = [...(sheets.get('xl/sharedStrings.xml')?.querySelectorAll('si') ?? [])].map(
    (e) => e.textContent,
  )
  const rows = []
  for (const node of sheet.querySelectorAll('sheetData > row')) {
    const row = []
    for (const c of node.querySelectorAll('c')) {
      const ref = c.getAttribute('r')?.match(/^([A-Z]{1,2})\d+$/)
      const col = ref && [...ref[1]].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0)
      if (!col || col > 80 || row[col - 1] !== undefined) throw Error('Spalten prüfen')
      const type = c.getAttribute('t'),
        v = c.querySelector('v')?.textContent ?? ''
      if (![null, 's', 'inlineStr', 'n', 'str'].includes(type)) throw Error('Zelltyp prüfen')
      const val =
        type === 's' ? strings[Number(v)] : type === 'inlineStr' ? c.querySelector('is')?.textContent : v
      if (val == null || (type === 's' && !/^\d+$/.test(v))) throw Error('Textzelle prüfen')
      row[col - 1] = val
    }
    if (row.length) rows.push(Array.from(row, (x) => x ?? ''))
    if (rows.length > max + 1) throw Error('Tabelle zu groß')
  }
  return validate(rows)
}
export function preview(rows, key, existing = []) {
  validate(rows)
  if (!Number.isInteger(key) || key < 0 || key >= rows[0].length) throw Error('Schlüsselspalte wählen')
  const norm = (x) => x.normalize('NFKC').trim().toLowerCase()
  const seen = new Set(existing.map(norm))
  return rows.slice(1).map((cells, i) => {
    const id = norm(cells[key] ?? '')
    const faults = []
    if (cells.length !== rows[0].length) faults.push('Spaltenzahl')
    if (!id) faults.push('Schlüssel fehlt')
    if (id && seen.has(id)) faults.push('Dublette')
    if (cells.some((x) => /^\s*[=+@-]/.test(x))) faults.push('Formelzeichen prüfen')
    if (id) seen.add(id)
    return { row: i + 2, cells: cells.slice(), faults }
  })
}
