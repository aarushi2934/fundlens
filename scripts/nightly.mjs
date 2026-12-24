/* Runs on GitHub Actions. Uses the same functions as the page, read straight
   out of site/index.html, so the two can never disagree. No packages needed.
   Every night:  data/funds.json (fund list) and data/watch.json (what changed)
   Weekly:       data/ranks.json (three-year category ranks) */
import fs from 'node:fs';
const root=new URL('../site/',import.meta.url), data=new URL('data/',root);
const API=process.env.MFAPI||'https://api.mfapi.in', DAY=864e5;
const read=f=>{try{return JSON.parse(fs.readFileSync(new URL(f,data),'utf8'))}catch{return null}};
const save=(f,j)=>fs.writeFileSync(new URL(f,data),JSON.stringify(j));

export function engine(){
  const h=fs.readFileSync(new URL('index.html',root),'utf8');
  const a=h.indexOf('function f(q,n'), b=h.indexOf('/* ============================================================\n   FETCHING');
  const c=h.indexOf('function isDebtCat('), d=h.indexOf('function seriesIntegrity('), e=h.indexOf('function integrityNote(');
  return new Function(h.slice(a,b)+'\n'+h.slice(c,h.indexOf('\n',c))+'\n'+h.slice(d,e)+
    '\nreturn {computeMetrics,seriesIntegrity,isDebtCat,build(m){MASTER=m;return buildUniverse()}}')();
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
  return out;
}
async function main(){
  fs.mkdirSync(data,{recursive:true});
  const E=engine(); let list=read('funds.json');
  try{const all=await get('/mf'); if(!Array.isArray(all)||all.length<5000) throw new Error('list too short: '+all.length); list=trim(all); save('funds.json',list)}
  catch(e){if(!list) throw e; console.warn('Kept the previous fund list:',e.message)}
  const U=E.build(list.rows.map(x=>({schemeCode:x[0],schemeName:x[1]}))); console.log('universe',U.length);

  const watch=read('watch.json')||{last:{},days:[]}, mine=U.filter(u=>u.dossier?.flags), day={ran:new Date().toISOString(),total:mine.length,checked:0,events:[]};
  if(!Object.keys(watch.last).length) day.first=true;
  await pool(mine,async u=>{
    try{
      const m=E.computeMetrics((await get('/mf/'+u.code)).data); if(!m) return;
      const p=watch.last[u.code]; day.checked++; day.events.push(...eventsFor(u,m,p,E));
      watch.last[u.code]={t:m.latest.t,v:m.latest.v,mdd:m.mdd,stale:(Date.now()-m.latest.t)/DAY>60};
    }catch(e){console.warn(u.n,e.message)}
  },4);
  const w={deepest:0,stale:1,move:2,low:3}; day.events.sort((a,b)=>w[a.kind]-w[b.kind]);
  if(day.checked){watch.days=[day,...watch.days].slice(0,30); save('watch.json',watch)} else console.warn('No fund could be checked; kept the last result');
  console.log('checked',day.checked,'events',day.events.length);

  const old=read('ranks.json'), due=!old||(Date.now()-Date.parse(old.made))/DAY>=6.5||process.env.RANKS==='1';
  if(due&&process.env.RANKS!=='0'){
    const skip=/Other|ETF|Index|Target|Overnight|Commodity|Fund of Funds|Retirement|Children|Historic|International/;
    const todo=U.filter(u=>!skip.test(u.cat)), by={}; let bad=0;
    await pool(todo,async u=>{
      try{const m=E.computeMetrics((await get('/mf/'+u.code,2)).data);
        if(m&&m.r3!==null&&(Date.now()-m.latest.t)/DAY<=45&&E.seriesIntegrity(u,m).ok)(by[u.cat]??=[]).push([u.code,m.r3])}catch{bad++}
    },5);
    const funds={}; for(const c in by){const r=by[c].sort((a,b)=>b[1]-a[1]); if(r.length>=5) r.forEach(([code],i)=>funds[code]=[i+1,r.length])}
    if(bad<=todo.length*.05) save('ranks.json',{made:new Date().toISOString(),funds}); else console.warn('Too many gaps ('+bad+'), kept the old ranks');
    console.log('ranked',Object.keys(funds).length,'missed',bad);
  }
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href) await main();
