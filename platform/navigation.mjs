const choices = new Map([
  ['ask','Jedes Mal auswählen'], ['apple','Apple Karten'], ['google','Google Maps'],
  ['share','Teilen mit einer App'], ['copy','Adresse kopieren'], ['gpx','GPX für Navigationsgeräte']
])
const key = id => 'fahrerklar.navigation.v1.' + id
function saved(id) {
  try {
    const value = localStorage.getItem(key(id))
    if (choices.has(value)) return value
  } catch {}
  return 'ask'
}
function picker(parent,id,el) {
  const label = el('label','Zielübergabe',parent)
  const select = el('select',null,label)
  for (const [value,name] of choices) el('option',name,select).value = value
  select.value = saved(id)
  return select
}
export function navigationSettings(parent,id,{el}) {
  const select = picker(parent,id,el)
  const status = el('p','Die Auswahl gilt für dein Konto in diesem Browser.',parent)
  status.setAttribute('role','status')
  select.onchange = () => {
    try {
      localStorage.setItem(key(id),select.value)
      status.textContent = 'Gespeichert. Du kannst die Auswahl bei jeder Tour ändern.'
    } catch { status.textContent = 'Speichern ist gesperrt. Wähle die App in der Tour.' }
  }
  el('h3','Lkw und Bordgeräte',parent)
  el('p','Öffne Touren → Details → Navigation. Für Sygic Truck und andere Apps kannst du die Adresse kopieren oder das Teilen-Menü nutzen, wenn die App dort Adressen annimmt.',parent)
  el('p','Für kompatible Geräte kannst du GPX mit geprüften Koordinaten exportieren. Direkte Fahrzeuganbindung und Rückmeldungen zu Position oder Ankunftszeit sind noch nicht aktiv.',parent)
}
const clean = v => typeof v === 'string' ? v.trim().replace(/\s+/g,' ') : ''
export function address(stop) {
  const street = clean(stop.street), city = clean(stop.city)
  return street && city ? [street,[clean(stop.postal_code),city].filter(Boolean).join(' '),clean(stop.country)].filter(Boolean).join(', ') : ''
}
export function mapsLink(mode,targets) {
  if (!targets.length || targets.some(t=>!t || /[|]/.test(t))) return null
  let url
  if (mode === 'apple' && targets.length === 1) {
    url = new URL('https://maps.apple.com/')
    url.searchParams.set('daddr',targets[0])
    url.searchParams.set('dirflg','d')
  } else if (mode === 'google' && targets.length <= 4) {
    url = new URL('https://www.google.com/maps/dir/')
    url.searchParams.set('api','1')
    url.searchParams.set('destination',targets.at(-1))
    url.searchParams.set('travelmode','driving')
    if (targets.length > 1) url.searchParams.set('waypoints',targets.slice(0,-1).join('|'))
  } else return null
  return url.href.length <= 2048 ? url.href : null
}
export function gpx(rows) {
  if (!rows.length) throw Error('Keine Stopps ausgewählt.')
  const points = rows.map(([a,b],i)=>{
    const parse = (input,max) => {
      const s = String(input).trim().replace(',','.')
      if (!/^-?\d{1,3}(\.\d{1,9})?$/.test(s) || Math.abs(Number(s))>max)
        throw Error('Koordinaten für Ziel '+(i+1)+' prüfen.')
      return s
    }
    return '<rtept lat="'+parse(a,90)+'" lon="'+parse(b,180)+'"><name>Ziel '+(i+1)+'</name></rtept>'
  })
  return '<?xml version="1.0" encoding="UTF-8"?><gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="FahrerKlar"><rte><name>Tour</name>'+points.join('')+'</rte></gpx>'
}
export function tourNavigation(parent,stops,id,{el,btn,field}) {
  const pending = stops.filter(s=>!s.actual_departure && !s.actual_arrival && s.stop_type!=='start')
  if (!pending.length) return
  const panel = el('details',null,parent)
  el('summary','Navigation · Stopp '+pending[0].stop_number,panel)
  const select = picker(panel,id,el)
  const target = el('select',null,el('label','Ziel',panel))
  const actions = el('div',null,panel)
  function render() {
    actions.replaceChildren()
    const mode = select.value
    const all = target.value==='all'
    const selected = all ? pending : [pending[Number(target.value)]]
    const targets = selected.map(address)
    if (mode==='ask') return
    if (mode==='gpx') {
      el('p','Geprüfte Koordinaten in Dezimalgrad eintragen. Das Gerät berechnet die Strecke selbst. Die Datei enthält nur die Zielpunkte.',actions)
      const inputs = selected.map(s=>{
        el('strong','Stopp '+s.stop_number+' · '+(address(s)||'Adresse fehlt'),actions)
        return [['Breite',s.latitude],['Länge',s.longitude]].map(([label,v])=>{
          const input = field(actions,label,'text',v??'')
          input.inputMode='decimal'
          return input
        })
      })
      btn(actions,'GPX herunterladen',()=>{
        const xml = gpx(inputs.map(pair=>pair.map(input=>input.value)))
        const file = URL.createObjectURL(new Blob([xml],{type:'application/gpx+xml'}))
        const link = el('a','GPX',actions)
        link.href=file
        link.download='FahrerKlar-Tour.gpx'
        link.click()
        link.remove()
        setTimeout(()=>URL.revokeObjectURL(file),60000)
      })
      return
    }
    if (targets.some(t=>!t)) return el('p','Straße oder Ort fehlt. Bitte die Adresse vervollständigen.',actions)
    el('p',targets.join(' → '),actions)
    if (mode==='google'||mode==='apple') {
      el('p','Nur Pkw-Routen. Keine Prüfung von Lkw-Maßen, Gewicht oder ADR. Beim Öffnen erhält '+choices.get(mode)+' die angezeigten Adressen. Ziele und Reihenfolge prüfen.',actions)
      const url = mapsLink(mode,targets)
      if (!url) return el('p','Übergabe nicht möglich. Bitte ein einzelnes Ziel wählen und die Adresse prüfen.',actions)
      btn(actions,'In '+choices.get(mode)+' öffnen',()=>window.open(url,'_blank','noopener,noreferrer'))
    } else {
      const text = targets.join('\n')
      if (mode==='share' && navigator.share) btn(actions,'Adressen teilen',async()=>{
        try { await navigator.share({text}) } catch(e) { if(e.name!=='AbortError') throw e }
      })
      else if (mode==='share') el('p','Teilen ist in diesem Browser nicht verfügbar.',actions)
      const status = el('p','',actions)
      status.setAttribute('role','status')
      btn(actions,'Kopieren',async()=>{
        try { await navigator.clipboard.writeText(text); status.textContent='Kopiert. Im Navi einfügen und Ziel prüfen.' }
        catch { status.textContent='Bitte die Adresse oben manuell kopieren.' }
      })
    }
    el('small','Keine ETA-Rückmeldung. Beim Wechsel in eine andere App endet die GPS-Aufzeichnung in FahrerKlar.',actions)
  }
  select.onchange = ()=>{
    const previous = target.value
    target.replaceChildren()
    pending.forEach((s,i)=>{el('option',s.stop_number+' · '+(address(s)||'Adresse fehlt'),target).value=String(i)})
    if(pending.length>1 && select.value!=='apple' && select.value!=='ask' && (select.value!=='google'||pending.length<=4))
      el('option','Alle offenen Ziele',target).value='all'
    if([...target.options].some(o=>o.value===previous)) target.value=previous
    render()
  }
  target.onchange=render
  select.onchange()
}
