import test from 'node:test'; import assert from 'node:assert/strict';
import {engine,trim,eventsFor,pack,rowsOf,append,lastDay,parseAmfi} from '../scripts/nightly.mjs'; import w,{parse,textOf} from '../worker/index.js';
const E=engine(), DAY=864e5;
const rows=(n,fn,end=Date.now())=>Array.from({length:n},(_,i)=>{const d=new Date(end-i*DAY);return {date:[String(d.getUTCDate()).padStart(2,'0'),String(d.getUTCMonth()+1).padStart(2,'0'),d.getUTCFullYear()].join('-'),nav:String(fn(n-1-i))}});
test('Quantum funds are not filed under Quant',()=>{
  const U=E.build(['Quantum Value Fund - Direct Plan - Growth','Quant Small Cap Fund - Direct Plan - Growth'].map((n,i)=>({schemeCode:i+1,schemeName:n})));
  assert.equal(U[0].amc,'Quantum'); assert.equal(U[1].amc,'Quant');
});
test('house research reaches every fund of the house',()=>{
  const U=E.build(['Aditya Birla Sun Life Gilt Fund - Direct Plan - Growth','Parag Parikh Liquid Fund - Direct Plan - Growth'].map((n,i)=>({schemeCode:i+1,schemeName:n})));
  assert.ok(U.every(u=>u.amcDossier));
});
test('a three-year loss on a single date is never missed',()=>{
  const m=E.computeMetrics(rows(3000,i=>i===2500?60:100+i/50)); assert.ok(m.roll3.min<0); assert.ok(m.roll3.neg>0);
});
test('the trimmed list keeps growth plans and honest totals',()=>{
  const t=trim([{schemeCode:1,schemeName:'A Direct Growth'},{schemeCode:2,schemeName:'A Direct IDCW'},{schemeCode:3,schemeName:'A Regular Growth'}]);
  assert.equal(t.total,3); assert.equal(t.direct,2); assert.equal(t.rows.length,2);
});
test('a sharp fall is reported once',()=>{
  const m=E.computeMetrics(rows(800,i=>i===799?90:100+i*.001)), u={n:'X',code:1,cat:'Flexi Cap'};
  const ev=eventsFor(u,m,{t:m.series.at(-2).t,v:m.series.at(-2).v,mdd:0},E); assert.ok(ev.some(e=>e.kind==='move'));
  assert.equal(eventsFor(u,m,{t:m.latest.t,v:90,mdd:m.mdd},E).length,0); assert.equal(eventsFor(u,m,undefined,E).length,0);
});
test('a full recovery is reported, and an ordinary new high is not',()=>{
  const u={n:'X',code:1,cat:'Flexi Cap'}, kinds=f=>{const m=E.computeMetrics(rows(800,f)); return eventsFor(u,m,{t:m.series.at(-2).t,v:m.series.at(-2).v,mdd:m.mdd},E).map(e=>e.kind)};
  assert.deepEqual(kinds(i=>i===799?120.5:i<700?100+i/35:i<750?120-(i-700)*.2:110+(i-750)*.2),['recovered']);
  assert.deepEqual(kinds(i=>100+i/35),[]);
});
test('the worker reads each reply shape and refuses strangers',async()=>{
  const ok='x {"first":[],"asks":[]} y';
  for(const r of [ok,{response:ok},{response:{first:[],asks:[]}},{choices:[{message:{content:ok}}]},{output:[{type:'message',content:[{text:ok}]}]}]) assert.ok(parse(textOf(r)));
  assert.equal(parse('no'),null);
  const env={ORIGINS:'https://a.io',AI:{run:async()=>({response:ok})}}, rq=(o,b)=>new Request('https://w/brief',{method:'POST',headers:{origin:o},body:JSON.stringify(b)});
  assert.equal((await w.fetch(rq('https://evil.io',{}),env)).status,403); assert.equal((await w.fetch(rq('https://a.io',{facts:[]}),env)).status,400);
  assert.equal((await w.fetch(rq('https://a.io',{facts:[{id:'F1',kind:'red',text:'x'}]}),env)).status,200);
});
test('packed prices unpack to the same history, and take a new day once',()=>{
  const r=rows(50,i=>10+i/7), p=pack(r); assert.deepEqual(rowsOf(p).map(x=>[x.date,+x.nav]),r.map(x=>[x.date,+x.nav]));
  const d=lastDay(p)+1; assert.ok(append(p,d,20)); assert.ok(!append(p,d,21)); assert.equal(rowsOf(p)[0].nav,20);
});
test('the AMFI daily file is read',()=>{
  const m=parseAmfi('Scheme Code;ISIN;ISIN;Name;Net Asset Value;Date\r\n\r\nAxis Mutual Fund\r\n120503;INF1;-;Axis X - Direct;101.25;23-Dec-2026\r\n5;a;b;c;N.A.;23-Dec-2026\r\n');
  assert.equal(m.size,1); assert.deepEqual(m.get(120503),[Date.UTC(2026,11,23)/DAY,101.25]);
});
test('research sits on the exact fund, never on a lookalike',()=>{
  const U=E.build([[120186,'ICICI Prudential US Bluechip Equity Fund - Direct Plan - Growth'],[120586,'ICICI Prudential Large Cap Fund (erstwhile Bluechip Fund) - Direct Plan - Growth'],
    [136464,'HDFC Retirement Fund - Hybrid-Equity Plan - Direct Plan - Growth Option'],[147704,'Motilal Oswal Large and Midcap Fund - Direct Plan - Growth']].map(x=>({schemeCode:x[0],schemeName:x[1]})));
  const by=c=>U.find(u=>u.code===c);
  assert.equal(by(120186).dossier.flags,undefined); assert.equal(by(120186).cat,'International');
  assert.equal(by(120586).dossier.n,'ICICI Prudential Bluechip Fund');
  assert.equal(by(136464).dossier,undefined); assert.equal(by(147704).dossier,undefined);
  assert.equal(by(127042).dossier.n,'Motilal Oswal Midcap Fund');
});
test('bad prices are refused, corrections accepted',()=>{
  const p=pack(rows(50,()=>100)), d=lastDay(p);
  assert.ok(!append(p,d+1,.01)); assert.ok(append(p,d+1,101)); assert.ok(append(p,d+1,102)); assert.equal(rowsOf(p)[0].nav,102); assert.ok(!append(p,d+1,1));
});
test('an old break does not hide recent figures',()=>{
  const m=E.computeMetrics(rows(2500,i=>(i<200?1:100)*(100+i*.01))), b=E.lastBreak({cat:'Liquid'},m);
  assert.ok(b&&(m.latest.t-b.t)/DAY>2000);
});
