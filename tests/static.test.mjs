import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const app=readFileSync('app.js','utf8');
test('JavaScript parses',()=>{const r=spawnSync(process.execPath,['--input-type=module','--check'],{input:app,encoding:'utf8'});assert.equal(r.status,0,r.stderr)});
test('relative assets exist',()=>{const html=readFileSync('index.html','utf8');for(const p of ['app.js','style.css','manifest.webmanifest']){assert.ok(html.includes('./'+p));readFileSync(p)}});
test('manifest scope relative',()=>{const m=JSON.parse(readFileSync('manifest.webmanifest','utf8'));assert.equal(m.scope,'./');assert.equal(m.start_url,'./')});
test('completion saves work and checks stops',()=>{const code=app.split("btn(d,'Tour verbindlich abschließen'")[1].split("if(t.status")[0];assert.match(code,/tourStops.some/);assert.match(code,/await saveWork\(\)/);assert.ok(code.indexOf('await saveWork()')<code.indexOf('complete_tour'))});
test('first login checks onboarding',()=>assert.match(app,/settings\?\.onboarding_completed\?'Touren':'Hilfe'/));

test('tour creation uses atomic RPC',()=>assert.match(app,/rpc\('create_tour_atomic'/));
test('chat uses named partner RPC',()=>assert.match(app,/rpc\('chat_partners'/));
test('migration has transaction and completion guard',()=>{const sql=readFileSync('supabase/update-2.1.sql','utf8');assert.match(sql,/^BEGIN;/);assert.match(sql,/COMMIT;/);assert.match(sql,/CREATE TRIGGER fk_completion_guard/)});
test('calendar, import and privacy tools stay inside the app',()=>assert.match(app,/renderTools\(name/));
test('2.2 compatibility excludes new rule columns',()=>assert.match(app,/else if\(advanced\)data.bonus_intervals=null/));
test('GPS stops on navigation and background; a business trip is explicit',()=>{for(const token of ['business.checked','pagehide','visibilitychange','trackingGeneration'])assert.ok(app.includes(token))});
