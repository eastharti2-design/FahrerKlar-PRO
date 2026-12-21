// Run from the repository root with Playwright available. Intercept every request before navigating.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
const mock = `
export function createClient(){
 const user={id:'u',email_confirmed_at:'confirmed'};
 const profile={id:'u',company_id:'t',full_name:'Fiktives Konto',role:window.role};
 return {auth:{
  onAuthStateChange(){},async getUser(){return {data:{user}}},async getSession(){return {data:{session:{user}}}},async signOut(){}
 },from(name){
 let version;
 const data=()=>name==='profiles'?profile:name==='user_settings'?{onboarding_completed:true}:name==='app_versions'?(version==='2.2'?{version}:null):[];
 const chain={select(){return this},eq(k,v){if(k==='version')version=v;return this},lt(){return this},gte(){return this},order(){return this},
 single(){return this},maybeSingle(){return this},then(done){done({data:data()})}};return chain
 }}}
`
const origin = 'https://app.test.invalid'
try {
  for (const role of ['fahrer', 'disponent', 'spediteur']) {
    const p = await browser.newPage({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
      locale: 'de-DE',
    })
    p.setDefaultTimeout(4000)
    await p.addInitScript((r) => {
      window.role = r
    }, role)
    const failures = []
    p.on('pageerror', (e) => failures.push(e.message))
    await p.route('**/*', (r) => {
      const u = new URL(r.request().url())
      if (u.host === 'cdn.jsdelivr.net' && u.pathname.includes('supabase-js'))
        return r.fulfill({
          body: mock,
          contentType: 'text/javascript',
          headers: { 'Access-Control-Allow-Origin': origin },
        })
      if (
        u.origin !== origin ||
        !/^\/(?:app\.js|style\.css|manifest\.webmanifest|platform\/[a-z]+\.mjs)?$/.test(u.pathname)
      )
        return r.abort()
      const path = u.pathname === '/' ? 'index.html' : u.pathname.slice(1)
      return r.fulfill({
        body: readFileSync(path),
        contentType: path.endsWith('html')
          ? 'text/html'
          : path.endsWith('.css')
            ? 'text/css'
            : path.endsWith('.webmanifest')
              ? 'application/json'
              : 'text/javascript',
      })
    })
    await p.goto(origin)
    const button = (name) => p.getByRole('button', { name, exact: true })
    const menu = async () => {
      if (!(await p.locator('.menu[open]').count())) await p.locator('.menu summary').tap()
    }
    const go = async (name) => {
      await menu()
      await button(name).tap()
      await p.getByRole('heading', { name, exact: true }).waitFor()
    }
    await go('Hilfe')
    await p.getByText('Wie stoppe ich GPS?').tap()
    await p.getByText('Tippe in den Tourdetails', { exact: false }).waitFor()
    await p.evaluate(()=>window.scrollTo(0,0))
    if (process.env.FK_SCREENSHOTS)
      await p.screenshot({ path: process.env.FK_SCREENSHOTS + '/hilfe-' + role + '.png' })
    await menu()
    const check = async () =>
      assert.ok(await p.locator('html').evaluate((x) => x.scrollWidth <= x.clientWidth))
    await go('Kalender')
    await p.getByText('Für diesen Monat', { exact: false }).waitFor()
    await check()
    await menu()
    assert.equal(await button('Abrechnung').count(), role === 'disponent' ? 0 : 1)
    assert.equal(await button('Chat').count(), role === 'spediteur' ? 0 : 1)
    await go('Datenschutz')
    await button('Eigenen Auszug herunterladen').waitFor()
    await check()
    await menu()
    assert.equal(await button('Kalkulation').count(), role === 'spediteur' ? 1 : 0)
    if (role === 'spediteur') {
      await go('Fahrzeugdaten')
      await p.locator('input[type=search]').fill('Scania')
      await p.getByText('4 Varianten').waitFor()
      if (process.env.FK_SCREENSHOTS)
        await p.screenshot({ path: process.env.FK_SCREENSHOTS + '/katalog.png' })
      await check()
      await go('EasyStart')
      const files = [
        ['csv', 'Nr;Ort\n1;A\n1;B\n2;C'],
        ['xml', '<rows><r><id>1</id></r><r><id>1</id></r><r><id>2</id></r></rows>'],
      ]
      if (process.env.XLSX_FIXTURE) files.push(['xlsx', readFileSync(process.env.XLSX_FIXTURE)])
      for (const [type, raw] of files) {
        await p.locator('input[type=file]').setInputFiles({
          name: 'sample.' + type,
          mimeType: 'application/octet-stream',
          buffer: Buffer.from(raw),
        })
        await button('Vorschau prüfen').tap()
        await p.getByText('3 Zeilen · 1 mit Prüfhinweisen', { exact: false }).waitFor()
        await check()
        console.log('preview ok', type)
      }
      await go('Kalkulation')
      await check()
      const values = [
        'Fahrzeug',
        '1.5',
        '30',
        '30',
        '0.1',
        '0.1',
        '0.1',
        '0.1',
        '0.1',
        '0.1',
        '20',
        'Quelle',
        '2025-01-01',
        '2099-12-31',
        'A–B',
        '100',
        '120',
        '40',
        '10',
        'Quelle',
        '2025-01-01',
        '2099-12-31',
      ]
      const inputs = p.locator('form input')
      assert.equal(await inputs.count(), values.length)
      for (const [i, v] of values.entries()) await inputs.nth(i).fill(v)
      await button('Nettoangebot berechnen').tap()
      await p.getByText(/268,75.*netto/).waitFor()
      await check()
    }
    await button('Abmelden').tap()
    await button('Anmelden').waitFor()
    assert.deepEqual(failures, [])
    await p.close()
    console.log('mobile ok', role)
  }
} finally {
  await browser.close()
}
