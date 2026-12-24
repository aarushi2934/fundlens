/* Runs on GitHub Actions. Uses the same functions as the page, read straight
   out of site/index.html, so the two can never disagree. No packages needed.
   Writes data/funds.json (fund list), data/nav/<code>.json (price histories),
   data/watch.json (what changed) and data/ranks.json (three-year category ranks).
   Each night one seventh of the histories is downloaded again in full. The rest get
   the day's price from AMFI's own daily file, so the free feed is not hammered. */
import fs from 'node:fs';
const root=new URL('../site/',import.meta.url), data=new URL('data/',root);
const API=process.env.MFAPI||'https://api.mfapi.in', DAY=864e5;
const read=f=>{try{return JSON.parse(fs.readFileSync(new URL(f,data),'utf8'))}catch{return null}};
const save=(f,j)=>fs.writeFileSync(new URL(f,data),JSON.stringify(j));

export function engine(){
  const h=fs.readFileSync(new URL('index.html',root),'utf8'), research=fs.readFileSync(new URL('research.js',root),'utf8');
  const a=h.indexOf('const API='), b=h.indexOf('/* ============================================================\n   FETCHING');
  const c=h.indexOf('function isDebtCat('), k=h.indexOf('function fmtDate('), d=h.indexOf('function seriesIntegrity('), e=h.indexOf('function integrityNote(');
  return new Function(research+'\n'+h.slice(a,b)+'\n'+h.slice(c,h.indexOf('\n',c))+'\n'+h.slice(k,h.indexOf('\n',k))+'\n'+h.slice(d,e)+
    '\nreturn {computeMetrics,seriesIntegrity,lastBreak,isDebtCat,regularOf,build(m){MASTER=m;return buildUniverse()}}')();
}
async function get(path,tries=4){
  for(let i=0;;i++){
    try{const r=await fetch(API+path,{signal:AbortSignal.timeout(90000)}); if(!r.ok) throw new Error('HTTP '+r.status); return await r.json()}
    catch(e){if(i>=tries-1) throw e; await new Promise(s=>setTimeout(s,2000*2**i))}
  }
}
async function pool(items,fn,n){let i=0; await Promise.all(Array.from({length:n},async()=>{while(i<items.length){const k=i++; await fn(items[k],k)}}))}

export function trim(all){
  const direct=all.filter(x=>/direct/i.test(x.schemeName)).length;
  return {made:new Date().toISOString(),total:all.length,direct,rows:all.filter(x=>/growth/i.test(x.schemeName)).map(x=>[x.schemeCode,x.schemeName])};
}
/* what counts as news: thresholds are deliberately plain and few */
export function eventsFor(u,m,prev,E){
  const out=[], s=m.series, last=s.at(-1), debt=E.isDebtCat(u.cat), add=(kind,text)=>out.push({fund:u.n,code:u.code,kind,text});
  const age=Math.floor((Date.now()-last.t)/DAY);
  if(age>7){ if(age<=60||!prev?.stale) add('stale','has not published a NAV for '+age+' days.'); return out }
  if(!prev||prev.t>=last.t) return out;
  const since=s.filter(p=>p.t>prev.t), lim=debt?1:3;
  let v=prev.v; for(const p of since){const c=(p.v/v-1)*100; if(Math.abs(c)>=lim) add('move',(c>0?'rose ':'fell ')+Math.abs(c).toFixed(1)+'% in one reported day.'); v=p.v}
  if(m.mdd<prev.mdd-0.05) add('deepest','has set a new worst fall on record, '+Math.abs(m.mdd).toFixed(1)+'% below its high.');
  const yr=s.filter(p=>p.t>=last.t-365*DAY&&p.t<=prev.t);
  if(m.years>1&&yr.length&&last.v<Math.min(...yr.map(p=>p.v))) add('low','is at its lowest NAV in a year.');
  /* the good news, on the same terms: a real fall, now fully made back */
  if(m.years>1&&yr.length){const top=yr.reduce((a,p)=>p.v>a.v?p:a), low=Math.min(...yr.filter(p=>p.t>=top.t).map(p=>p.v)), fell=(1-low/top.v)*100;
    if(last.v>top.v&&fell>=(debt?1:5)) add('recovered','is back above its earlier high, after falling '+fell.toFixed(1)+'% below it.')}
  return out;
}
/* ---- price histories, packed small ---- */
const dayNo=s=>{const [d,m,y]=s.split('-'); return Date.UTC(+y,/^\d+$/.test(m)?m-1:'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m)/3,+d)/DAY};
export function pack(rows){
  const s=[]; for(let i=rows.length-1;i>=0;i--){const v=+rows[i].nav; if(v>0) s.push([dayNo(rows[i].date),v])}
  return s.length<2?null:{t0:s[0][0],d:s.slice(1).map((x,i)=>x[0]-s[i][0]),v:s.map(x=>x[1])};
}
export const lastDay=p=>p.d.reduce((a,b)=>a+b,p.t0);
export function rowsOf(p){let d=p.t0; return p.v.map((v,i)=>{if(i) d+=p.d[i-1]; return {date:new Date(d*DAY).toISOString().slice(0,10).split('-').reverse().join('-'),nav:v}}).reverse()}
export function append(p,day,v){const gap=day-lastDay(p); if(!(v>0)) return false;
  if(gap===0&&p.v.at(-1)!==v&&p.v.length>1){const was=p.v.pop(); if(Math.abs(v/p.v.at(-1)-1)>.2){p.v.push(was); return false} p.v.push(v); return true}   /* a corrected price for the same day */
  if(gap<=0||Math.abs(v/p.v.at(-1)-1)>.2) return false;                    /* a 20% step is checked against the full history instead */ p.d.push(gap); p.v.push(v); return true}
/* AMFI's daily file: code;isin;isin;name;nav;date */
export function parseAmfi(t){const m=new Map(); for(const l of t.split('\n')){const c=l.trim().split(';'); if(c.length>=6&&/^\d+$/.test(c[0])&&+c.at(-2)>0) m.set(+c[0],[dayNo(c.at(-1)),+c.at(-2)])} return m}
async function histories(U){
  fs.mkdirSync(new URL('nav/',data),{recursive:true});
  const out=new Map(), turn=Math.floor(Date.now()/DAY)%7; let amfi=new Map(), bad=0, fresh=0, got=0, down=false; const again=[];
  try{const r=await fetch(process.env.AMFI||'https://portal.amfiindia.com/spages/NAVAll.txt',{signal:AbortSignal.timeout(60000)}); if(r.ok) amfi=parseAmfi(await r.text())}catch(e){console.warn('AMFI daily file:',e.message)}
  console.log('AMFI prices',amfi.size);
  await pool(U,async u=>{
    const f='nav/'+u.code+'.json'; let p=read(f), today=amfi.get(+u.code);
    const dead=p&&!today&&amfi.size>0&&Date.now()/DAY-lastDay(p)>90;      /* wound up: nothing new will come */
    if(!down&&(!p||(!dead&&(u.code%7===turn||!today)))){
      try{const n=pack((await get('/mf/'+u.code,3)).data||[]); if(n&&(!p||lastDay(n)>=lastDay(p))){p=n; save(f,p); fresh++}; got++}catch{bad++; again.push(u); if(!got&&bad>=30) down=true}
    }
    if(p){if(today&&append(p,today[0],today[1])) {save(f,p); fresh++} out.set(u.code,p)}
  },6);
  /* a second, slower try for anything still missing, researched funds first */
  const miss=again.filter(u=>!out.has(u.code)).sort((x,y)=>!!y.dossier?.flags-!!x.dossier?.flags); let rescued=0;
  if(!down&&miss.length<U.length*.5) await pool(miss,async u=>{try{const n=pack((await get('/mf/'+u.code,3)).data||[]); if(n){save('nav/'+u.code+'.json',n); out.set(u.code,n); rescued++}}catch{}},2);
  if(!amfi.size&&!fresh&&!rescued&&process.env.ALLOW_PARTIAL!=='1') throw new Error('Both price feeds are down. Keeping the last good site.');
  if(bad) console.warn('histories not refreshed at first',bad,'rescued',rescued);
  for(const u of U) if(u.dossier?.flags&&!out.has(u.code)) console.warn('::warning::No prices for a researched fund: '+u.n);
  return out;
}
async function main(){
  fs.mkdirSync(data,{recursive:true});
  const E=engine(); let list=read('funds.json');
  try{const all=await get('/mf'); if(!Array.isArray(all)||all.length<5000) throw new Error('list too short: '+all.length); const t=trim(all); if(t.rows.length<3000||(list&&t.rows.length<list.rows.length*.8)) throw new Error('only '+t.rows.length+' usable names'); list=t}
  catch(e){if(!list) throw e; console.warn('Kept the previous fund list:',e.message)}
  const U=E.build(list.rows.map(x=>({schemeCode:x[0],schemeName:x[1]}))); console.log('universe',U.length);
  if(U.length<500&&process.env.ALLOW_PARTIAL!=='1') throw new Error('Too few funds. Not publishing.');
  save('funds.json',list);

  /* regular plans of the funds people actually hold: active categories only, and only if still reporting */
  const passive=/Other|ETF|Index|Target|Overnight|Fund of Funds|Retirement|Children|Historic/, regs=U.filter(u=>u.dossier?.flags||!passive.test(u.cat)).map(u=>E.regularOf(u)).filter(Boolean); console.log('regular plans',regs.length);
  const nav=await histories(U.concat(regs)); console.log('histories',nav.size,'of',U.length+regs.length);
  if(U.filter(u=>nav.has(u.code)).length<U.length*.5&&process.env.ALLOW_PARTIAL!=='1') throw new Error('Too few price histories. Not publishing.');

  const watch=read('watch.json')||{last:{},days:[]}, mine=U.filter(u=>u.dossier?.flags), day={ran:new Date().toISOString(),total:mine.length,checked:0,events:[]};
  if(!Object.keys(watch.last).length) day.first=true;
  day.missing=[];
  for(const u of mine){
    const p=nav.get(u.code), m=p&&E.computeMetrics(rowsOf(p)); if(!m){day.missing.push(u.n);continue}
    const was=watch.last[u.code]; day.checked++; day.events.push(...eventsFor(u,m,was,E));
    watch.last[u.code]={t:m.latest.t,v:m.latest.v,mdd:m.mdd,stale:(Date.now()-m.latest.t)/DAY>60};
  }
  const w={deepest:0,stale:1,move:2,low:3}; day.events.sort((a,b)=>w[a.kind]-w[b.kind]);
  /* a second run on the same day adds to that day, it does not wipe what was found */
  const same=watch.days[0]&&watch.days[0].ran.slice(0,10)===day.ran.slice(0,10)?watch.days.shift():null;
  if(same){day.events=[...day.events,...same.events]; if(same.first) day.first=true}
  if(day.checked){watch.days=[day,...watch.days].slice(0,30); save('watch.json',watch)}
  console.log('checked',day.checked,'events',day.events.length);

  const skip=/Other|ETF|Index|Target|Overnight|Commodity|Fund of Funds|Retirement|Children|Historic|International/, by={}, funds={};
  for(const u of U){
    const p=nav.get(u.code); if(!p||skip.test(u.cat)||Date.now()/DAY-lastDay(p)>45) continue;
    const m=E.computeMetrics(rowsOf(p)); const b=m&&E.lastBreak(u,m); if(m&&m.r3!==null&&(!b||(m.latest.t-b.t)/DAY>3.05*365.25))(by[u.cat]??=[]).push([u.code,m.r3]);
  }
  for(const c in by){const r=by[c].sort((a,b)=>b[1]-a[1]); if(r.length>=5) r.forEach(([code],i)=>funds[code]=[i+1,r.length])}
  save('ranks.json',{made:new Date().toISOString(),funds}); console.log('ranked',Object.keys(funds).length);
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href) await main();
