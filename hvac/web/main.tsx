import React,{useState,useEffect,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {ResponsiveContainer,LineChart,Line,CartesianGrid,XAxis,YAxis,Tooltip} from 'recharts';
import './style.css';

type Reading={date:string,temp:number,humidity:number,occupied:number};
type Config={low:number,high:number,band:number,hold:number,vacancy:number,start:string,end:string};
type Session={id:string,source:string,total:number,current:Reading|null,trend:Reading[],settings:Config,state:{i:number,mode:string,reason:string,manual:string|null,run:boolean,a:number,b:number,excluded:number,gap:number},events:{id:number,stamp:string|null,kind:string,detail:{detail:unknown}}[]};
type History={id:string,name:string,readings:number}[];

async function api(url:string,body?:unknown){const r=await fetch('/api/'+url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const x=await r.json();if(!r.ok)throw Error(x.detail||r.statusText);return x;}
const fmt=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:1});
const DEFAULTS:Config={low:20,high:24,band:.5,hold:5,vacancy:10,start:'08:00',end:'18:00'};

/* Plain-language notes for every setting. */
const FIELDS:{group:string,intro:string,keys:{k:keyof Config,label:string,unit:string,note:string,example:string}[]}[]=[
 {group:'Comfort range',intro:'The temperatures people should feel comfortable at. The controller tries to keep the room between these two numbers.',keys:[
  {k:'low',label:'Lower comfort limit',unit:'°C',note:'If the room gets colder than this, the controller starts heating.',example:'20 °C → heating starts at 19.9 °C.'},
  {k:'high',label:'Upper comfort limit',unit:'°C',note:'If the room gets warmer than this, the controller starts cooling.',example:'24 °C → cooling starts at 24.1 °C.'}]},
 {group:'Avoid rapid on/off switching',intro:'Sensor readings wobble a little. These two settings stop the HVAC from turning on and off every minute, which wastes energy and wears out equipment.',keys:[
  {k:'band',label:'Hysteresis (buffer)',unit:'°C',note:'Once heating or cooling starts, it keeps running until the room is this far back inside the comfort range. Must be less than half the comfort range.',example:'0.5 °C → heating that started below 20 °C stops only at 20.5 °C.'},
  {k:'hold',label:'Minimum mode duration',unit:'min',note:'After switching mode (e.g. to Heating), the controller must stay in it at least this long before switching again.',example:'5 min → no mode change for 5 minutes after any switch.'}]},
 {group:'Occupancy (energy saving)',intro:'This is what makes Roomwise "occupancy-aware": it saves energy when nobody is in the room.',keys:[
  {k:'vacancy',label:'Vacancy delay',unit:'min',note:'How long the room must be empty before switching to Eco (energy-saving) mode. A short delay saves more energy; a longer one avoids reacting to someone just stepping out.',example:'10 min → Eco after 10 minutes with nobody in the room.'}]},
 {group:'Comparison schedule (baseline)',intro:'The "old-fashioned" thermostat Roomwise is compared against: it runs on a fixed daily timetable and ignores whether anyone is in the room. It is only used for the Report, never to control the room.',keys:[
  {k:'start',label:'Baseline starts',unit:'',note:'Time of day the fixed-schedule thermostat switches on.',example:'08:00 → active from 8 am.'},
  {k:'end',label:'Baseline ends',unit:'',note:'Time of day it switches off (Eco). Must be later than the start, same day.',example:'18:00 → off from 6 pm.'}]},
];

const MODES:Record<string,{icon:string,meaning:string}>={
 Ready:{icon:'▶',meaning:'Nothing processed yet. Press Play or Step to start the replay.'},
 Heating:{icon:'🔥',meaning:'The room is too cold, so the HVAC is heating.'},
 Cooling:{icon:'❄',meaning:'The room is too warm, so the HVAC is cooling.'},
 Standby:{icon:'✓',meaning:'The room is comfortable. The HVAC is idle but ready.'},
 Eco:{icon:'🌿',meaning:'Nobody has been in the room for a while, so the HVAC rests to save energy.'},
 Unavailable:{icon:'⚠',meaning:'Sensor data is missing for more than 5 minutes, so no decision can be made.'},
};
const REASONS:Record<string,string>={
 'Below lower limit':'The temperature dropped below the lower comfort limit.',
 'Above upper limit':'The temperature rose above the upper comfort limit.',
 'Within comfort range':'The temperature is inside the comfort range.',
 'Heating hysteresis':'Still heating: the room has not yet reached the lower limit plus the hysteresis buffer.',
 'Cooling hysteresis':'Still cooling: the room has not yet dropped to the upper limit minus the hysteresis buffer.',
 'Minimum mode duration':'Holding the current mode: the minimum mode duration has not passed yet.',
 'Vacancy delay reached':'The room has been empty longer than the vacancy delay.',
 'Manual override':'A person chose this mode manually.',
 'Input gap exceeds five minutes':'More than 5 minutes passed since the previous reading.',
};
const MODE_KEYS=Object.keys(MODES);

function Tip({text}:{text:string}){return <span className="tip" tabIndex={0} aria-label={text} data-tip={text}>?</span>;}
function Leaf(){return <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M20 3c-9 0-15 4-15 11 0 2 .6 3.6 1.5 4.8L4 21.3 5.4 22.7l2.5-2.5C9 21 10.5 21.5 12 21.5c7 0 9-8 8-18.5Zm-8 16c-.9 0-1.8-.2-2.6-.6 2.3-3 5-5.4 8.1-7.2-3.6 1.1-6.6 3.1-9 5.8C8.2 16.3 8 15.4 8 14.5 8 9.6 12 6.2 18.1 5.1 18.5 13 16.6 19 12 19Z"/></svg>;}

function App(){const [d,set]=useState<Session|null>(null),[tab,T]=useState('Overview'),[err,E]=useState(''),[ok,O]=useState(''),[draft,F]=useState<Config|null>(null),[hist,H]=useState<History>([]),[past,P]=useState<Session|null>(null),[speed,V]=useState(4),[busy,B]=useState(false);
const file=useRef<HTMLInputElement>(null),pending=useRef(false);
useEffect(()=>{api('session').then(x=>{set(x);F(x.settings)}).catch(e=>E(e.message))},[]);
async function act(action:string,payload:unknown={},done=''){if(!d||pending.current)return;pending.current=true;B(true);try{const x=await api('session/'+d.id+'/'+action,payload);set(x);E('');O(done);if(action==='settings'||x.id!==d.id)F(x.settings);if(x.id!==d.id)P(null);}catch(e){E((e as Error).message);O('')}finally{pending.current=false;B(false)}}
useEffect(()=>{if(!d?.state.run)return;const timer=setInterval(()=>act('tick'),1000/speed);return()=>clearInterval(timer)},[d?.id,d?.state.run,speed]);
useEffect(()=>{if(tab==='Report')api('history').then(H).catch(e=>E(e.message))},[tab,d?.id]);
useEffect(()=>{if(!ok)return;const t=setTimeout(()=>O(''),3500);return()=>clearTimeout(t)},[ok]);
if(!d||!draft)return <main><h1>Roomwise</h1><p>{err||'Loading room readings…'}</p></main>;
const s=d.state,r=d.current,ended=s.i===d.total-1,report=past||d,rs=report.state;
const mode=MODES[s.mode]||MODES.Ready,dirty=JSON.stringify(draft)!==JSON.stringify(d.settings);
const num=(k:keyof Config)=>typeof draft[k]==='number'?draft[k] as number:NaN;
const preview=`Heat when below ${fmt(num('low'))} °C until ${fmt(num('low')+num('band'))} °C · Cool when above ${fmt(num('high'))} °C until ${fmt(num('high')-num('band'))} °C · Eco after ${fmt(num('vacancy'))} min with nobody in the room.`;
const titles:Record<string,[string,string]>={Overview:['Room overview','Watch recorded room conditions and see what the HVAC controller decides at each moment.'],Settings:['Control settings','Choose the comfort temperatures and how the controller saves energy. Every setting is explained below.'],Report:['Session report','See how much less the HVAC ran with occupancy-aware control than with a fixed daily schedule.']};

return <><header><div className="brand"><span className="logo"><Leaf/></span>Roomwise</div><span className="sim">● &nbsp;Energy-saving HVAC simulator</span></header><main>
<div className="eyebrow">FACILITIES &nbsp;/&nbsp; SINGLE-ROOM CONTROL</div><h1>{titles[tab][0]}</h1><p className="sub">{titles[tab][1]}</p>
<nav>{['Overview','Settings','Report'].map(t=><button className={tab===t?'selected':''} key={t} onClick={()=>T(t)}>{t}</button>)}</nav>
{err&&<p role="alert" className="error">⚠ {err}</p>}{ok&&<p role="status" className="ok">✓ {ok}</p>}

{tab==='Overview'&&<>
{s.i<0&&<section className="howto"><h3>How it works</h3><ol><li><b>Press Play</b> to replay real sensor readings from an office, one by one.</li><li>For each reading, the controller decides whether to <b>heat, cool, stand by or save energy</b>, and tells you why.</li><li>Open <b>Report</b> to see how much HVAC running time occupancy-aware control saves.</li></ol></section>}
<section className={'hero mode-'+s.mode}><div><div className="eyebrow">CONTROLLER DECISION <Tip text="What the simulated HVAC is doing right now, based on the current reading and your settings."/></div><h2><span className="modeicon" aria-hidden="true">{mode.icon}</span>{s.mode}</h2><p className="meaning">{mode.meaning}</p><p className="why"><b>Why:</b> {s.reason}{REASONS[s.reason]&&<> — {REASONS[s.reason]}</>}</p></div><div className="heroRight"><span className="pill">{s.manual?'Manual control':'Automatic control'}</span><small>{r?'Reading from '+r.date:'Awaiting replay'}</small></div></section>
<div className="cards">{([['Temperature',r?fmt(r.temp)+' °C':'—','Measured room temperature at this moment.'],['Relative humidity',r?fmt(r.humidity)+' %':'—','Moisture in the air. Shown for context; it does not affect decisions.'],['Occupancy',r?(r.occupied?'Occupied':'Vacant'):'—','Whether the motion sensor saw someone in the room.']] as const).map(([k,v,n])=><article key={k}><small>{k} <Tip text={n}/></small><strong>{v}</strong></article>)}</div>
<section><div className="sectiontop"><h3>Sensor playback <Tip text="Replays recorded sensor readings (about one per minute) as if they were arriving live. All timers use the recorded time, so playback speed never changes the results."/></h3><small>Data: {d.source}</small></div><p className="sub">{fmt(s.i+1)} of {fmt(d.total)} readings · <b>{ended?'Complete':s.run?'Playing':'Paused'}</b></p><progress value={s.i+1} max={d.total}/><div className="row">
<button className="primary" disabled={ended||busy} onClick={()=>act(s.run?'pause':'play')}>{s.run?'❚❚ Pause':'▶ Play'}</button>
<button disabled={ended||s.run||busy} onClick={()=>act('step')} title="Process just the next reading">Step +1</button>
<button disabled={ended||busy} onClick={()=>act('finish')} title="Process every remaining reading at once">Run to end</button>
<button disabled={busy} onClick={()=>act('reset',{},'New replay started with the current settings.')} title="Start over from the first reading">↺ New replay</button>
<label className="speed">Speed <select value={speed} onChange={e=>V(+e.target.value)}>{[1,4,12].map(n=><option key={n} value={n}>{n}</option>)}</select> readings/s</label></div>
<dl className="legend"><div><dt>Play / Pause</dt><dd>Replay readings automatically.</dd></div><div><dt>Step +1</dt><dd>Advance one reading to study a single decision.</dd></div><div><dt>Run to end</dt><dd>Skip straight to the final results.</dd></div><div><dt>New replay</dt><dd>Start again from the first reading using the current settings. The old run stays in Report.</dd></div></dl></section>
<section><div className="sectiontop"><h3>Temperature &amp; occupancy</h3><small>Latest 60 readings</small></div>{d.trend.length?<><ResponsiveContainer width="100%" height={200}><LineChart data={d.trend}><CartesianGrid vertical={false} stroke="#dcefe2"/><XAxis dataKey="date" tickFormatter={v=>v.slice(11,16)} minTickGap={55}/><YAxis domain={['auto','auto']} width={48} tickFormatter={v=>(+v).toFixed(1)}/><Tooltip/><Line dataKey="temp" name="Temperature °C" stroke="#16a34a" strokeWidth={2.5} dot={d.trend.length===1} isAnimationActive={false}/><YAxis yAxisId="occ" orientation="right" domain={[0,1]} ticks={[0,1]} width={55} tickFormatter={v=>v?'In':'Out'}/><Line yAxisId="occ" type="stepAfter" dataKey="occupied" name="Occupancy (1 = in)" stroke="#d97706" strokeDasharray="4 3" dot={false} isAnimationActive={false}/></LineChart></ResponsiveContainer><div className="keys"><span><i className="k-temp"/>Temperature (°C, left axis)</span><span><i className="k-occ"/>Someone in the room (right axis: In / Out)</span></div></>:<div className="empty">Press Play or Step to draw the temperature trace.</div>}</section>
<section><div className="sectiontop"><h3>Manual override <Tip text="Lets a person force a mode, like pressing a button on a real thermostat."/></h3><select aria-label="Control override" value={s.manual||''} disabled={busy} onChange={e=>act('manual',{mode:e.target.value||null})}>{['','Heating','Cooling','Standby','Eco'].map(m=><option key={m} value={m}>{m||'Automatic (recommended)'}</option>)}</select></div><p className="note">Choose a mode to take control yourself; choose <b>Automatic</b> to hand control back. Time spent in manual control is left out of both runtime totals in the Report, so the comparison stays fair.</p></section>
<section><h3>What the modes mean</h3><div className="modes">{MODE_KEYS.filter(m=>m!=='Ready').map(m=><div key={m} className={'modechip mode-'+m}><b>{MODES[m].icon} {m}</b><span>{MODES[m].meaning}</span></div>)}</div></section>
</>}

{tab==='Settings'&&<>
<form onSubmit={e=>{e.preventDefault();act('settings',draft,'Settings saved. They apply from the next reading.')}}>
{FIELDS.map(g=><section key={g.group}><h3>{g.group}</h3><p className="note">{g.intro}</p><div className="fields">{g.keys.map(({k,label,unit,note,example})=><label key={k}><span className="flabel">{label}{unit&&<em> ({unit})</em>}</span><input required type={k==='start'||k==='end'?'time':'number'} step="any" value={draft[k]} onChange={e=>F({...draft,[k]:k==='start'||k==='end'?e.target.value:e.target.value===''?'':+e.target.value})}/><span className="help">{note}</span><span className="example">Example: {example} <span className="def">Default: {DEFAULTS[k]}{unit&&' '+unit}</span></span></label>)}</div></section>)}
<section className="savebar"><p className="preview"><b>In plain words:</b> {preview}</p><div className="row"><button className="primary" disabled={busy||!dirty}>Save settings</button><button type="button" disabled={busy} onClick={()=>F({...DEFAULTS})}>Restore defaults</button>{dirty&&<small>You have unsaved changes.</small>}</div><p className="note">Saved settings apply from the next reading. To see their full effect from the start, press <b>New replay</b> on Overview.</p></section>
</form>
<section><h3>Import your own readings</h3><p className="note">Upload a CSV or text file (max 5 MB) with the columns <code>date, Temperature, Humidity, Occupancy</code>. Occupancy must be 0 (empty) or 1 (occupied). A valid file starts a new replay.</p><pre className="sample">date,Temperature,Humidity,Occupancy{'\n'}2015-02-04 17:51:00,23.18,27.27,1{'\n'}2015-02-04 17:52:00,23.15,27.26,1</pre><input ref={file} type="file" accept=".csv,.txt" disabled={busy} onChange={async e=>{const f=e.target.files?.[0];if(f){if(f.size>5000000){E('Maximum file size is 5 MB.');return;}await act('import',{name:f.name,text:await f.text()},'Imported '+f.name+'. A new replay has started.')}if(file.current)file.current.value=''}}/></section>
<section><h3>Glossary</h3><dl className="glossary">
<div><dt>HVAC</dt><dd>Heating, Ventilation and Air Conditioning — the system that heats and cools the room.</dd></div>
<div><dt>Occupancy-aware control</dt><dd>Roomwise's approach: it reacts to temperature <i>and</i> to whether anyone is in the room.</dd></div>
<div><dt>Baseline / fixed schedule</dt><dd>A traditional thermostat that runs on a timetable (e.g. 8 am–6 pm) whether or not anyone is there. Used only for comparison.</dd></div>
<div><dt>Hysteresis</dt><dd>A small temperature buffer so the HVAC does not flick on and off when the temperature hovers at a limit.</dd></div>
<div><dt>Eco mode</dt><dd>Energy-saving rest state used when the room has been empty for the vacancy delay.</dd></div>
<div><dt>Runtime</dt><dd>Minutes the HVAC spends heating or cooling. Less runtime means less energy used.</dd></div>
<div><dt>Data gap</dt><dd>More than 5 minutes between two readings. That time is left out of the comparison because nothing is known about it.</dd></div>
</dl></section></>}

{tab==='Report'&&<>
<section><div className="sectiontop"><h3>Runtime comparison</h3><label className="pick">Show <select aria-label="Select session" value={past?.id||''} onChange={async e=>{try{P(e.target.value?await api('session/'+e.target.value):null)}catch(x){E((x as Error).message)}}}><option value="">Current session</option>{hist.filter(a=>a.id!==d.id).map(a=><option key={a.id} value={a.id}>{a.name} · {a.id} · {fmt(a.readings)} readings</option>)}</select></label></div>
<p className="note">Both thermostats see exactly the same readings. Every <b>New replay</b> creates a session; pick an earlier one above to compare runs with different settings.</p>
<div className="cards">{([['Occupancy-aware (Roomwise)',fmt(rs.a)+' min','Minutes Roomwise spent heating or cooling.'],['Fixed schedule (baseline)',fmt(rs.b)+' min','Minutes a timetable-based thermostat would have spent heating or cooling.'],['Runtime saved',rs.b?fmt((rs.b-rs.a)/rs.b*100)+'%':'N/A','How much less the HVAC ran with Roomwise. N/A until the baseline has run.']] as const).map(([k,v,n],i)=><article key={k} className={i===2?'win':''}><small>{k} <Tip text={n}/></small><strong>{v}</strong></article>)}</div>
{rs.b>0&&<div className="bar" aria-hidden="true"><div className="bar-b"><span style={{width:'100%'}}/><b>Baseline · {fmt(rs.b)} min</b></div><div className="bar-a"><span style={{width:Math.max(1,Math.min(100,rs.a/rs.b*100))+'%'}}/><b>Roomwise · {fmt(rs.a)} min</b></div></div>}
<p className="note"><b>Left out of both totals: {fmt(rs.excluded)} min</b>, of which {fmt(rs.gap)} min were data gaps (over 5 minutes without a reading). Time under manual override is also left out. Runtime is a simulation measure; actual electricity use is not measured.</p></section>
<section><h3>Decision history</h3><small>Latest 100 events · Session {report.id} · <b>Mode</b> = the controller switched mode, <b>Settings</b> = settings were changed, <b>Control</b> = manual override on/off</small>{!report.events.length?<p className="note">No events yet. Start a replay to record decisions.</p>:<div className="log">{report.events.map(e=><div key={e.id}><time>{e.stamp||'Before replay'}</time><b className={'kind-'+e.kind}>{e.kind}</b><span>{typeof e.detail.detail==='string'?e.detail.detail:JSON.stringify(e.detail.detail)}</span></div>)}</div>}</section></>}
<footer>ROOMWISE &nbsp;/&nbsp; HVAC SIMULATOR <span>Recorded inputs · simulated outputs</span></footer></main></>}
createRoot(document.getElementById('root')!).render(<App/>);
