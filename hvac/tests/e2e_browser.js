// End-to-end browser tests E01-E18 (see docs/Roomwise_Testing_Report.pdf, section 5.4).
// Start the app on a fresh database first, for example:
//   HVAC_DB=/tmp/e2e.sqlite3 python -m uvicorn server:app --port 8010
// then run:  node tests/e2e_browser.js results.json
// Requires Playwright (npm install playwright) with a Chromium browser.
const { chromium } = require('playwright');
const U=process.env.ROOMWISE_URL||'http://127.0.0.1:8010/'; const results=[];
function rec(id,ok,observed){results.push({id,ok,observed});console.log((ok?'PASS':'FAIL'),id,'|',observed);}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const b=await chromium.launch(); const p=await b.newPage({viewport:{width:1200,height:900}});
 const errs=[]; p.on('pageerror',e=>errs.push(String(e))); p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
 for(let i=0;i<30;i++){try{await p.goto(U);break}catch(e){await sleep(500)}}
 const count=async()=>(await p.locator('text=/of 20,560 readings/').first().textContent()).trim();
 const hero=async()=>(await p.locator('.hero h2').textContent()).trim();
 // E01
 await p.waitForSelector('text=How it works');
 rec('E01', (await p.title())==='Roomwise · HVAC simulator' && (await count()).startsWith('0 of'), `title "${await p.title()}", "${await count()}", hero "${await hero()}"`);
 // E02 step
 await p.click('text=Step +1'); await p.waitForSelector('text=/^1 of 20,560/');
 const cards=(await p.locator('.cards strong').allTextContents()).join(' / ');
 const svg=await p.locator('.recharts-surface').count();
 rec('E02', (await count()).startsWith('1 of') && !cards.includes('—') && svg>0, `"${await count()}"; cards ${cards}; chart drawn=${svg>0}; mode ${await hero()}`);
 // E03 play/pause
 await p.selectOption('.speed select','12'); await p.click('text=▶ Play'); await sleep(3000);
 const during=await count(); await p.click('text=❚❚ Pause'); await sleep(400); const a=await count(); await sleep(1500); const c=await count();
 rec('E03', parseInt(during.replace(/,/g,''))>10 && a===c && /Paused/.test(await p.locator('.sub >> nth=1').textContent()), `after 3 s at 12/s: "${during}"; after pause: "${a}" then 1.5 s later "${c}"`);
 // E04 tooltips & legends
 const tips=await p.locator('.tip[data-tip]').count(); await p.hover('.cards .tip >> nth=0'); const tipText=await p.locator('.cards .tip >> nth=0').getAttribute('data-tip');
 const modes=await p.locator('.modechip').count();
 rec('E04', tips>=5 && modes===5 && tipText.length>10, `${tips} help icons on Overview; first: "${tipText}"; ${modes} mode explanations`);
 // E05 settings help
 await p.click('nav >> text=Settings'); const helps=await p.locator('.fields .help').count(); const defs=await p.locator('.fields .def').count(); const gl=await p.locator('.glossary dt').count();
 rec('E05', helps===7 && defs===7 && gl===7, `${helps} settings with a plain-language note, ${defs} with a default badge, ${gl} glossary terms`);
 // E06 preview
 const nums=p.locator('.fields input[type=number]'); await nums.nth(1).fill('22'); const prev=await p.locator('.preview').textContent();
 const dirty=await p.locator('text=You have unsaved changes.').count();
 rec('E06', prev.includes('above 22 °C until 21.5 °C') && dirty===1, `preview: "${prev.replace('In plain words: ','')}"; unsaved-changes notice shown=${dirty===1}`);
 // E07 invalid settings
 await nums.nth(0).fill('24'); await nums.nth(1).fill('20'); await p.click('text=Save settings'); await sleep(500);
 const err=(await p.locator('.error').textContent().catch(()=>''))||''; const saved=await (await fetch(U+'api/session')).json();
 rec('E07', err.includes('Check comfort bounds') && saved.settings.low===20 && saved.settings.high===24, `error shown: "${err.trim()}"; stored range still ${saved.settings.low}–${saved.settings.high} °C`);
 // E08 restore defaults
 await p.click('text=Restore defaults'); const vals=await nums.evaluateAll(es=>es.map(e=>e.value));
 rec('E08', vals.join(',')==='20,24,0.5,5,10' && (await p.locator('text=You have unsaved changes.').count())===0, `fields after Restore defaults: ${vals.join(', ')}; Save disabled=${await p.locator('text=Save settings').isDisabled()}`);
 // E09 save narrowed range -> cooling appears
 await nums.nth(1).fill('22'); await p.click('text=Save settings'); await p.waitForSelector('.ok'); const ok=(await p.locator('.ok').textContent()).trim();
 await p.click('nav >> text=Overview'); await p.click('text=↺ New replay'); await sleep(400); await p.click('text=Run to end'); await p.waitForSelector('text=/Complete/',{timeout:60000});
 const s9=await (await fetch(U+'api/session')).json(); const cool=s9.events.filter(e=>e.kind==='Mode'&&String(e.detail.detail).includes('→ Cooling')).length;
 rec('E09', ok.startsWith('✓ Settings saved') && s9.settings.high===22 && cool>0, `confirmation "${ok}"; new replay with 20–22 °C run to end: ${cool} switches to Cooling in the latest 100 events; Roomwise ${s9.state.a.toFixed(1)} min vs baseline ${s9.state.b.toFixed(1)} min`);
 // restore defaults & save
 await p.click('nav >> text=Settings'); await p.click('text=Restore defaults'); await p.click('text=Save settings'); await p.waitForSelector('.ok');
 // E10 manual override
 await p.click('nav >> text=Overview'); await p.click('text=↺ New replay'); await sleep(400); for(let i=0;i<3;i++){await p.click('text=Step +1');await sleep(150);}
 await p.selectOption('select[aria-label="Control override"]','Standby'); await sleep(300); await p.click('text=Step +1'); await sleep(300);
 const m1=await hero(), pill1=await p.locator('.pill').textContent();
 await p.selectOption('select[aria-label="Control override"]',''); await sleep(300); const pill2=await p.locator('.pill').textContent();
 const s10=await (await fetch(U+'api/session')).json(); const ctl=s10.events.filter(e=>e.kind==='Control').map(e=>e.detail.detail);
 rec('E10', m1.includes('Standby') && pill1==='Manual control' && pill2==='Automatic control' && ctl.includes('Standby') && ctl.includes('Automatic') && s10.state.excluded>0, `override Standby → mode "${m1.replace(/^\W+/,'')}", label "${pill1}"; back to Automatic → "${pill2}"; Control events logged: ${ctl.reverse().join(', ')}; excluded ${s10.state.excluded} min`);
 // E11 reference result
 await p.click('text=↺ New replay'); await sleep(400); const sid11=(await (await fetch(U+'api/session')).json()).id;
 await p.click('text=Run to end'); await p.waitForSelector('text=/Complete/',{timeout:60000});
 await p.click('nav >> text=Report'); await sleep(600); const rc=(await p.locator('.cards strong').allTextContents()); const note=await p.locator('p.note:has-text("Left out of both totals")').textContent();
 rec('E11', rc.join('|')==='125 min|1,215.1 min|89.7%' && note.includes('2,185 min') && note.includes('2,183 min'), `Roomwise ${rc[0]}, baseline ${rc[1]}, saved ${rc[2]}; "${note.trim().slice(0,80)}…"`);
 // E12 decision history
 const rows=await p.locator('.log > div').count(); const kinds=new Set(await p.locator('.log b').allTextContents());
 const apiN=(await (await fetch(U+'api/session/'+sid11)).json()).events.length;
 rec('E12', rows>0 && rows<=100 && rows===apiN && kinds.has('Mode'), `${rows} events listed (cap 100), equal to the ${apiN} stored for the session; kinds: ${[...kinds].join(', ')}`);
 // E13 session selector
 const opts=await p.locator('select[aria-label="Select session"] option').count(); const firstOther=await p.locator('select[aria-label="Select session"] option >> nth=1').getAttribute('value');
 await p.selectOption('select[aria-label="Select session"]',firstOther); await sleep(600); const shown=await p.locator('text=/Session [0-9a-f]{12}/').textContent();
 rec('E13', opts>=4 && shown.includes(firstOther) && !shown.includes(sid11), `${opts-1} earlier sessions listed; selecting ${firstOther} switches the cards and history to it ("${shown.trim().slice(0,40)}…")`);
 // E14 persistence across reload
 await p.reload(); await p.waitForSelector('text=Sensor playback'); const after=await count();
 rec('E14', after.startsWith('20,560 of') && /Complete/.test(await p.locator('.sub >> nth=1').textContent()), `after browser reload: "${after}", state Complete (session ${sid11} restored from SQLite)`);
 // E15 import valid
 await p.click('nav >> text=Settings');
 const csv='date,Temperature,Humidity,Occupancy\n2025-01-01 09:00:00,19,40,1\n2025-01-01 09:01:00,19.5,40,1\n2025-01-01 09:02:00,21,40,0\n';
 await p.setInputFiles('input[type=file]',{name:'tiny.csv',mimeType:'text/csv',buffer:Buffer.from(csv)}); await p.waitForSelector('.ok'); const okI=(await p.locator('.ok').textContent()).trim();
 const s15=await (await fetch(U+'api/session')).json();
 rec('E15', s15.source==='tiny.csv' && s15.total===3 && s15.state.i===-1, `"${okI}"; new session ${s15.id} with source "${s15.source}", ${s15.total} readings`);
 // E16 import invalid
 const bad='date,Temperature,Humidity,Occupancy\n2025-01-01 09:00:00,19,140,1\n';
 await p.setInputFiles('input[type=file]',{name:'bad.csv',mimeType:'text/csv',buffer:Buffer.from(bad)}); await p.waitForSelector('.error'); const e16=(await p.locator('.error').textContent()).trim();
 const s16=await (await fetch(U+'api/session')).json();
 rec('E16', e16.includes('line 2: invalid reading') && s16.id===s15.id, `error "${e16}"; current session unchanged (${s16.id})`);
 // E17 mobile
 await p.setViewportSize({width:390,height:844}); for(const t of ['Overview','Settings','Report']){await p.click('nav >> text='+t);await sleep(250);}
 const ov=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 rec('E17', !ov, `390×844 viewport, all three pages: horizontal overflow=${ov}`);
 // E18 console errors
 const unexpected=errs.filter(e=>!e.includes('status of 422')); const expected=errs.length-unexpected.length;
 rec('E18', unexpected.length===0 && expected===2, unexpected.length?unexpected.join(' ; '):`no unexpected errors; the only console entries were the ${expected} intended 422 responses from E07 and E16`);
 if(process.argv[2])require('fs').writeFileSync(process.argv[2],JSON.stringify(results,null,1)); if(results.some(r=>!r.ok))process.exitCode=1; await b.close();
})().catch(e=>{console.error('CRASH',e);process.exit(1)});
