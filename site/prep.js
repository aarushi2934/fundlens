/* ============================================================
   CALL PREP
   Paste what a client holds, get a one-page brief.
   Matching, maths and the written-rules brief all run in the browser.
   The AI only rewords facts, and any number it writes that is not in
   the facts it cites is thrown away.
   ============================================================ */
(function(){
const PREP={text:'',items:[],facts:[],brief:null,ai:null,state:'idle',msg:''};
let RANKS=null, WATCH=null;
const plain=s=>{const d=document.createElement('textarea'); d.innerHTML=String(s||'').replace(/<[^>]+>/g,''); return d.value};

/* ---------- reading a messy list ---------- */
const ALIAS=[[/\bppfas\b|\bparag\b(?! parikh)|\bpp(?=\s*flexi)/g,'parag parikh'],[/\bmosl\b|\bmotilal\b(?! oswal)/g,'motilal oswal'],
 [/\babsl\b|\bbirla\b|\baditya birla\b(?! sun)/g,'aditya birla sun life'],[/\bi\s?pru\b|\bicici pru\b|\bicici\b(?! pru)/g,'icici prudential'],
 [/\bmirae\b(?! asset)/g,'mirae asset'],[/\bnippon\b(?! india)/g,'nippon india'],[/\bcanara\b(?! robeco)/g,'canara robeco'],
 [/\bfranklin\b(?! india)/g,'franklin india'],[/\bbaf\b/g,'balanced advantage'],[/\bflexi\s?(cap)?\b/g,'flexi cap'],
 [/\bmid\s?cap\b/g,'mid cap'],[/\bsmall\s?cap\b/g,'small cap'],[/\blarge\s?cap\b/g,'large cap'],[/\bmulti\s?cap\b/g,'multi cap'],
 [/\bbluechip\b|\bblue chip\b/g,'large cap'],[/\belss\b|\btax\s?saver\b|\blong term equity\b/g,'elss'],[/\bn50\b/g,'nifty 50'],[/\bfocussed\b/g,'focused']];
const STOP=new Set(('fund funds direct regular growth plan option scheme mf sip lumpsum the some a an and has have holds of in his her my their '+
 'client also about around approx rs inr worth invested she he they is with has got one more old new cap').split(' '));
function expand(s){let x=' '+normalise(s)+' '; for(const [re,to] of ALIAS) x=x.replace(re,to); return x.replace(/\b(\w+) \1\b/g,'$1').replace(/\s+/g,' ').trim()}
const UNIT={cr:1e7,crore:1e7,crores:1e7,l:1e5,lac:1e5,lacs:1e5,lakh:1e5,lakhs:1e5,k:1e3,thousand:1e3};
function takeAmount(s){
  let amt=null,share=null;
  s=s.replace(/(\d+(?:\.\d+)?)\s*%/,(m,a)=>{share=+a;return ' '});
  s=s.replace(/(?:₹|\brs\.?|\binr)?\s*(\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|l|k|thousand)\b/i,(m,a,u)=>{amt=a*UNIT[u.toLowerCase()];return ' '});
  if(amt===null) s=s.replace(/(?:₹|\brs\.?|\binr)\s*(\d+(?:\.\d+)?)|\b(\d{4,})(?:\.\d+)?\b/i,(m,a,b)=>{amt=+(a||b);return ' '});
  return {rest:s,amt:amt,share:share};
}
function splitHoldings(t){
  return String(t).replace(/(\d),(?=\d)/g,'$1').split(/[\n;,]+|\s\+\s|\s&\s(?=[A-Za-z]+ (?:flexi|small|mid|large|multi|elss|focus))|\band\b(?!\s*(?:mid|psu|debt|financial))/i)
    .map(x=>x.replace(/^[\s\-•*\d.)]*(?=[A-Za-z])/,m=>/^\s*360/.test(m)?m:'').trim()).filter(x=>/[a-z]{2}/i.test(x));
}
/* a fund answers to its current name and to the older one the research was filed under */
function coreKey(u){return u._ck||(u._ck=' '+expand(u.n)+' ')}
function names(u){return u._nm||(u._nm=[coreKey(u)].concat((u.dossier?[u.dossier.n,u.dossier.alt,u.dossier.q]:[]).filter(Boolean).map(x=>' '+expand(x)+' ')))}
const OLD=[['hdfc mid cap opportunities','hdfc mid cap'],['kotak emerging equity','kotak mid cap']];
function matchOne(line){
  const a=takeAmount(line), ph=OLD.reduce((x,[o,n])=>x.replace(o,n),expand(a.rest)), out={raw:line,amt:a.amt,share:a.share,u:null,opts:[]};
  const toks=ph.split(' ').filter(t=>t&&!STOP.has(t));
  if(!toks.length) return null;
  const house=AMC_MATCH.find(([n,p])=>(' '+ph+' ').indexOf(' '+p.trim())>=0);
  const hp=house&&' '+(house[1]==='ppfas'?'parag parikh':house[1].trim());
  const pool0=house?UNIVERSE.filter(u=>coreKey(u).indexOf(hp)>=0&&!(house[0]==='Quant'&&u.amc!=='Quant')):UNIVERSE;
  const scored=pool0.map(u=>names(u).map(k=>({u:u,s:toks.filter(t=>k.indexOf(' '+t)>=0).length/toks.length,
      x:k.trim().split(' ').filter(t=>!STOP.has(t)&&toks.indexOf(t)<0).length,passive:/ index | etf | fof |nifty|sensex/.test(k)})).sort((p,q)=>q.s-p.s||p.x-q.x)[0])
    .sort((p,q)=>q.s-p.s||p.x-q.x||p.passive-q.passive||p.u.n.length-q.u.n.length);
  if(!scored.length) return out;
  const top=scored[0], hc=house?house[1].trim().split(' ').concat(['india','oswal','robeco','asset','sun','life','prudential','parikh']):[];
  const specific=toks.some(t=>hc.indexOf(t)<0);
  const rivals=scored.filter(r=>r.s===top.s&&r.x===top.x);
  if(top.s===1&&specific&&rivals.length===1&&(house||toks.length>1)) out.u=top.u;
  else out.opts=(house?scored:scored.filter(r=>r.s>=.5)).slice(0,30).map(r=>r.u);
  return out;
}
function readHoldings(t){
  const items=splitHoldings(t).map(matchOne).filter(Boolean).slice(0,12);
  const seen=new Map(), out=[];
  for(const it of items){
    if(it.u&&seen.has(it.u)){const p=seen.get(it.u); if(it.amt) p.amt=(p.amt||0)+it.amt; continue}
    if(it.u) seen.set(it.u,it); out.push(it);
  }
  return out;
}
const firstLine=t=>{const m=plain(t).match(/^.*?[.!?](?=\s+[A-Z]|$)/); return m?m[0]:plain(t)};
function money(v){return v>=1e7?'₹'+(+(v/1e7).toFixed(2))+' crore':v>=1e5?'₹'+(+(v/1e5).toFixed(2))+' lakh':'₹'+Math.round(v).toLocaleString('en-IN')}
function shares(items){
  if(items.every(i=>i.share)) return items.map(i=>i.share);
  if(items.every(i=>i.amt)){const s=items.reduce((a,b)=>a+b.amt,0); return items.map(i=>i.amt/s*100)}
  return null;
}

/* ---------- facts: every sentence here is computed or hand-researched ---------- */
async function buildFacts(items,onStep){
  const F=[], add=(o)=>{o.id='F'+(F.length+1); F.push(o); return o}, ms=[];
  let done=0;
  await pool(items,async(it,i)=>{ms[i]=await metricsFor(it.u); onStep(++done,items.length)},4);
  const large=await benchMetrics('large',null), mid=await benchMetrics('mid',null), small=await benchMetrics('small',null);
  const houseSaid={};
  for(let i=0;i<items.length;i++){
    const u=items[i].u, m=ms[i], nm=u.n, d=u.dossier||{};
    const src=((d.src||[])[0]||[])[1];
    (d.flags||[]).filter(f=>f.s!=='g').slice(0,3).forEach(f=>add({fund:nm,u:u,kind:f.s==='r'?'red':'amber',
      title:plain(f.t),brief:nm+': '+plain(f.t)+'. '+firstLine(f.b),text:nm+': '+plain(f.t)+'. '+plain(f.b)+(f.e?' ('+plain(f.e)+')':''),src:src,by:'your research'}));
    if(u.amcDossier&&!houseSaid[u.amc]){
      houseSaid[u.amc]=1;
      const own=(d.flags||[]).filter(f=>f.s==='r').length;
      (u.amcDossier.flags||[]).filter(f=>f.s==='r').slice(0,own?0:1).forEach(f=>add({fund:nm,u:u,house:u.amc,kind:'red',
        title:plain(f.t),brief:u.amc+' (the fund house): '+plain(f.t)+'. '+firstLine(f.b),text:u.amc+' (the fund house): '+plain(f.t)+'. '+plain(f.b)+(f.e?' ('+plain(f.e)+')':''),src:((u.amcDossier.src||[])[0]||[])[1],by:'your research'}));
    }
    if(!m){add({fund:nm,u:u,kind:'gap',title:'No usable NAV history',text:nm+': NAV history could not be loaded, so no return figure can be quoted for it.',by:'computed'});continue}
    const g=seriesIntegrity(u,m), sd=staleDays(m);
    if(sd>45){add({fund:nm,u:u,kind:'break',title:'Stopped publishing a NAV',text:nm+': the last NAV was '+fmtDate(m.latest.t)+', which is '+sd+' days ago. It has probably merged or been wound up, so confirm what the client holds today.',by:'computed'});continue}
    if(!g.ok){
      const j=g.jumps[0];
      add({fund:nm,u:u,kind:'break',title:'The NAV record is broken',text:nm+': '+(j?'the NAV moved '+j.pct.toFixed(0)+'% in one day on '+fmtDate(j.t):'the NAV did not move for '+g.frozen.n+' reported days from '+fmtDate(g.frozen.from))+'. That is not performance, so no return for this fund should be quoted.',by:'computed'});
      continue;
    }
    const base=m.r3!==null?['three years',m.r3]:m.r1!==null?['one year',m.r1]:null;
    if(base) add({fund:nm,u:u,kind:'ret',title:'Returns',text:nm+': '+base[1].toFixed(1)+'% a year over '+base[0]+', NAV as of '+fmtDate(m.latest.t)+'.',by:'computed'});
    if(isEquity(u.cat)){
      const b=/Small/.test(u.cat)?small:/Mid Cap/.test(u.cat)&&!/Large/.test(u.cat)?mid:large;
      if(b&&b.u!==u&&m.r3!==null&&b.m.r3!==null&&!/International|Commodity/.test(u.cat)){const x=m.r3-b.m.r3;
        add({fund:nm,u:u,kind:x<-1?'lag':'lead',title:(x<0?'Behind':'Ahead of')+' its index fund',text:nm+': '+Math.abs(x).toFixed(1)+' points a year '+(x<0?'behind':'ahead of')+' '+b.u.n+' over three years ('+m.r3.toFixed(1)+'% against '+b.m.r3.toFixed(1)+'%).',by:'computed'})}
    }
    const rk=RANKS&&RANKS.funds[u.code];
    if(rk) add({fund:nm,u:u,kind:rk[0]/rk[1]>.75?'lag':'rank',title:'Category rank',text:nm+': ranked '+rk[0]+' of '+rk[1]+' '+u.cat+' funds on three-year return, as of '+fmtDate(Date.parse(RANKS.made))+'.',by:'computed'});
    let pk=0; for(const p of m.series) if(p.v>pk) pk=p.v;
    const now=(m.latest.v/pk-1)*100;
    if(now<=-5) add({fund:nm,u:u,kind:'down',v:now,title:'Below its high',text:nm+': currently '+Math.abs(now).toFixed(0)+'% below its highest NAV.',by:'computed'});
    add({fund:nm,u:u,kind:'fall',v:m.mdd,title:'Worst fall',text:nm+': its worst fall on record was '+Math.abs(m.mdd).toFixed(0)+'%'+(m.recoveryDays?', and it took '+yrs(m.recoveryDays)+' years to get back to the earlier high.':', and it has not yet got back to the earlier high.'),by:'computed'});
    if(m.years<3) add({fund:nm,u:u,kind:'short',title:'Short record',text:nm+': only '+m.years.toFixed(1)+' years of history, so it has not been through a full cycle.',by:'computed'});
    if(u.cat==='ELSS') add({fund:nm,u:u,kind:'lock',title:'Three-year lock-in',text:nm+': every instalment is locked for three years from its own date.',by:'scheme rule'});
  }
  const cat={}, amc={};
  items.forEach(it=>{(cat[it.u.cat]=cat[it.u.cat]||[]).push(it.u.n);(amc[it.u.amc]=amc[it.u.amc]||[]).push(it.u.n)});
  let best=null;
  for(let i=0;i<items.length;i++) for(let j=i+1;j<items.length;j++) if(ms[i]&&ms[j]&&isEquity(items[i].u.cat)&&isEquity(items[j].u.cat)
     &&seriesIntegrity(items[i].u,ms[i]).ok&&seriesIntegrity(items[j].u,ms[j]).ok){
    const o=overlapOf(ms[i],ms[j],null,null); if(o&&o.corr>=.93&&(!best||o.corr>best.c)) best={c:o.corr,a:items[i].u,b:items[j].u};
  }
  if(best) add({kind:'overlap',title:'Two funds moving together',u:best.a,text:best.a.n+' and '+best.b.n+' have moved almost in step, with a correlation of '+best.c.toFixed(2)+' in weekly returns over up to three years. Holding both adds less variety than it looks.',by:'computed'});
  for(const c in cat) if(cat[c].length>1) add({kind:'overlap',title:cat[c].length+' funds in one category',text:cat[c].join(' and ')+' are all '+c+' funds.',by:'computed'});
  for(const a in amc) if(amc[a].length>2) add({kind:'conc',title:amc[a].length+' funds from one house',text:amc[a].length+' of the '+items.length+' funds are run by '+a+'.',by:'computed'});
  /* shares are shown on screen only: local facts are never sent to the AI */
  const sh=shares(items);
  if(sh&&items.length>1){const k=sh.indexOf(Math.max.apply(null,sh)); if(sh[k]>=40) add({kind:'conc',local:true,title:'One fund is '+sh[k].toFixed(0)+'% of this list',u:items[k].u,text:items[k].u.n+' is '+sh[k].toFixed(0)+'% of the holdings pasted.',by:'computed'})}
  return F;
}

/* ---------- the written-rules brief: always available, no AI ---------- */
const ORDER={break:0,red:1,conc:3,overlap:4,lag:5,amber:6,down:7,gap:8,short:9,fall:10,lock:11};
const MUST=f=>f.kind==='break'||f.kind==='red';
function rulesBrief(F){
  const ranked=F.filter(f=>ORDER[f.kind]!==undefined).sort((a,b)=>ORDER[a.kind]-ORDER[b.kind]);
  /* three points, plus every fund with a red flag or a broken record */
  const first=[],used={};
  for(const f of ranked){const k=f.fund||f.id; if(used[k]) continue; if(first.length>=3&&!MUST(f)) break; used[k]=1; first.push({say:f.brief||f.text,cites:[f.id]})}
  const asks=[], get=k=>ranked.find(f=>f.kind===k);
  const red=get('red'),brk=get('break'),ov=F.find(f=>f.kind==='overlap'),lag=get('lag'),down=F.filter(f=>f.kind==='down').sort((a,b)=>a.v-b.v)[0],
    fall=F.filter(f=>f.kind==='fall').sort((a,b)=>a.v-b.v)[0];
  if(brk) asks.push({q:'What has my money in '+brk.fund+' actually done?',a:brk.text,cites:[brk.id]});
  if(red) asks.push({q:'I read something about '+(red.house||red.fund)+'. Should I be worried?',a:red.brief||red.text,cites:[red.id]});
  if(down) asks.push({q:'Why is '+down.fund+' still down?',a:down.text+(fall&&fall.fund===down.fund?' For context, '+fall.text.replace(fall.fund+': ','').trim():''),cites:[down.id].concat(fall&&fall.fund===down.fund?[fall.id]:[])});
  if(lag) asks.push({q:'Is '+lag.fund+' doing its job?',a:lag.text,cites:[lag.id]});
  if(ov) asks.push({q:'Do I need all of these funds?',a:ov.text,cites:[ov.id]});
  if(fall&&asks.length<3) asks.push({q:'How bad could it get?',a:fall.text,cites:[fall.id]});
  return {first:first,asks:asks.slice(0,3)};
}

/* ---------- the AI brief, and the check on it ---------- */
const numsIn=s=>(String(s).replace(/(\d),(?=\d)/g,'$1').match(/\d+(?:\.\d+)?/g)||[]).map(Number);
const WORDNUM=/\b(two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty|fifty|half|double|doubled|triple|quarter)\b/i;
const ADVICE=/\b(you should|i(?:'d| would) (?:suggest|recommend)|we recommend|recommend(?:ed)?|must (?:buy|sell|exit|switch)|(?:buy|sell|redeem|exit|switch out of|switch to|book profits?) (?:this|it|now|the fund|your))\b|guarantee/i;
function supported(text,cites,F){
  const src=cites.map(id=>F.find(f=>f.id===id)); if(!src.length||src.some(x=>!x)) return false;
  const hay=src.map(x=>x.text).join(' '), have=new Set(numsIn(hay));
  if(!numsIn(text).every(n=>have.has(n))) return false;
  const w=String(text).match(WORDNUM); if(w&&hay.toLowerCase().indexOf(w[0].toLowerCase())<0) return false;
  /* a fund may only be named if the cited facts are about it */
  if(F.some(f=>f.fund&&text.indexOf(f.fund)>=0&&hay.indexOf(f.fund)<0)) return false;
  return !ADVICE.test(text);
}
function checkAI(j,F){
  const base=rulesBrief(F); let dropped=0;
  const ok=(arr,f)=>(Array.isArray(arr)?arr:[]).slice(0,3).filter(x=>{const y=x&&Array.isArray(x.cites)&&f(x); if(!y) dropped++; return y});
  const first=ok(j.first,x=>typeof x.say==='string'&&supported(x.say,x.cites,F));
  const asks=ok(j.asks,x=>typeof x.q==='string'&&typeof x.a==='string'&&supported(x.q+' '+x.a,x.cites,F));
  /* red flags and broken records can never be left out by the AI */
  const fundOf=id=>{const f=F.find(z=>z.id===id); return f.fund||f.id};
  const said=new Set(first.filter(x=>x.cites.some(c=>MUST(F.find(f=>f.id===c)))).flatMap(x=>x.cites.map(fundOf)));
  const missing=base.first.filter(x=>MUST(F.find(f=>f.id===x.cites[0]))&&!said.has(fundOf(x.cites[0])));
  const outF=missing.concat(first);
  for(const b of base.first){if(outF.length>=3) break; if(!outF.some(x=>x.cites.some(c=>b.cites.indexOf(c)>=0))) outF.push(b)}
  const outA=asks.slice(); for(const b of base.asks){if(outA.length>=3) break; if(!outA.some(x=>x.cites.some(c=>b.cites.indexOf(c)>=0))) outA.push(b)}
  return {first:outF.slice(0,Math.max(3,missing.length+said.size)),asks:outA,dropped:dropped};
}
async function askAI(){
  const url=window.FUNDLENS_AI; if(!url) return;
  PREP.state='writing'; renderPrep();
  try{
    const facts=PREP.facts.filter(f=>!f.local).map(f=>({id:f.id,kind:f.kind,text:f.text}));
    const c=new AbortController(), t=setTimeout(()=>c.abort(),45000);
    const r=await fetch(url.replace(/\/$/,'')+'/brief',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({facts:facts}),signal:c.signal});
    clearTimeout(t);
    if(!r.ok) throw new Error(r.status===429?'limit':'down');
    PREP.ai=checkAI(await r.json(),PREP.facts); PREP.msg='';
  }catch(e){PREP.msg=e.message==='limit'?'Today’s free AI allowance is used up. The brief below is written from your rules.':'The AI writer did not answer. The brief below is written from your rules.'}
  PREP.state='done'; renderPrep();
}

/* ---------- screens ---------- */
const PH='hdfc flexi 5L, quant small cap 2L, some axis fund';
function boxHTML(){return '<div class="prepbox"><textarea id="ptext" aria-label="What the client holds" placeholder="'+esc(PH)+'">'+esc(PREP.text)+'</textarea>'+
  '<div class="prow"><button class="pbtn" id="pgo">Prepare the call</button><span class="phint">Paste it as they sent it. Leave out names. It stays in your browser.</span></div></div>'}
function wireBox(root){
  const t=root.querySelector('#ptext'), b=root.querySelector('#pgo'); if(!t) return;
  t.oninput=()=>PREP.text=t.value;
  b.onclick=()=>{PREP.text=t.value; if(!t.value.trim()){t.focus();return}
    PREP.items=readHoldings(t.value); PREP.facts=[]; PREP.brief=PREP.ai=null; PREP.msg=PREP.items.length?'':'No fund names found in that. Try one fund per line.'; PREP.state='matched';
    view='prep'; selected=null; document.getElementById('q').value=''; activeChip='All'; renderChips(); renderList(); ['cmp','houses','framework','datapg'].forEach(x=>document.getElementById(x).classList.remove('on')); document.getElementById('prep').classList.add('on');
    if(PREP.items.length&&PREP.items.every(i=>i.u)) runPrep(); else {renderPrep(); document.getElementById('detail').scrollTop=0}};
}
async function runPrep(){
  const items=PREP.items.filter(i=>i.u); if(!items.length) return;
  if(!ONLINE){PREP.msg='Live NAV data is not loading, so a brief cannot be prepared yet.';PREP.state='matched';return renderPrep()}
  PREP.state='reading'; PREP.msg='Reading NAV histories…'; renderPrep();
  const mine=PREP.items;
  const F=await buildFacts(items,(d,n)=>{const e=document.getElementById('pstep'); if(e) e.textContent='Read '+d+' of '+n+' NAV histories…'});
  if(PREP.items!==mine) return;
  PREP.facts=F; PREP.brief=rulesBrief(F); PREP.msg=''; PREP.state='done'; renderPrep();
  if(matchMedia('(max-width:820px)').matches){const r=document.getElementById('raise'); if(r) r.scrollIntoView()}
}
function citeHTML(ids){return '<div class="cite">'+ids.map(id=>{const f=PREP.facts.find(x=>x.id===id); return f?'<button data-f="'+id+'">'+esc(f.title)+'</button>':''}).join('')+'</div>'}
function renderPrep(){
  const el=document.getElementById('detail'), P=PREP, b=P.ai||P.brief, keep=el.dataset.v==='prep'?el.scrollTop:0; el.dataset.v='prep';
  let h='<div class="wrap doc"><h1>Call prep</h1><div class="kicker">what the client holds, turned into what to say</div>'+boxHTML();
  if(P.items.length){
    h+='<h2 class="sec">What I read</h2>'+P.items.map((it,i)=>'<div class="hold">'+
      (it.u?'<div class="hn">'+esc(it.u.n)+'<small>from “'+esc(it.raw)+'”</small></div>'
        :'<div class="hn">Which fund is “'+esc(it.raw)+'”?'+(it.opts.length?'':'<small>No match found. Edit the text above and try again.</small>')+'</div>'+
         (it.opts.length?'<select data-i="'+i+'" aria-label="Choose the fund"><option value="">Choose the fund</option>'+it.opts.map((u,k)=>'<option value="'+k+'">'+esc(u.n)+'</option>').join('')+'</select>':''))+
      (it.amt?'<div class="ha">'+money(it.amt)+'</div>':it.share?'<div class="ha">'+it.share+'%</div>':'')+
      '<button class="hx" data-x="'+i+'">Remove</button></div>').join('');
    if(P.state==='matched'){const n=P.items.filter(i=>i.u).length;
      if(n) h+='<div class="prow"><button class="pbtn" id="prun">Prepare with '+n+' fund'+(n===1?'':'s')+'</button></div>'}
  }
  if(P.msg) h+='<div class="note" style="margin-top:18px" id="pstep" role="status">'+esc(P.msg)+'</div>';
  if(b&&(P.state==='done'||P.state==='writing')){
    h+='<h2 class="sec" id="raise">Raise first</h2>'+(b.first.length?'<ol class="brief">'+b.first.map(x=>'<li><div class="say">'+esc(x.say)+'</div>'+citeHTML(x.cites)+'</li>').join('')+'</ol>'
        :'<div class="note">Nothing in the numbers or the research needs raising. That is worth telling the client too.</div>');
    if(b.asks.length) h+='<h2 class="sec">They may ask</h2><ol class="brief">'+b.asks.map(x=>'<li><div class="qq">'+esc(x.q)+'</div><div class="say">'+esc(x.a)+'</div>'+citeHTML(x.cites)+'</li>').join('')+'</ol>';
    h+='<div class="prow noprint">'+(window.FUNDLENS_AI&&!P.ai?'<button class="pbtn" id="pai"'+(P.state==='writing'?' disabled':'')+'>'+(P.state==='writing'?'Writing…':'Write it for me')+'</button>':'')+
      '<button class="pbtn q" id="pcopy">Copy brief</button><button class="pbtn q" id="pprint">Print</button></div>'+
      '<div class="phint noprint" style="margin-top:9px">'+(P.ai?'Worded by AI from the facts below.'+(P.ai.dropped?' '+P.ai.dropped+' line'+(P.ai.dropped===1?' was':'s were')+' dropped for not matching the facts.':'')
        :'Written from fixed rules, using the facts below.'+(window.FUNDLENS_AI?' “Write it for me” sends the fund facts to an AI model, never your text or amounts.':''))+'</div>';
    const noDos=P.items.filter(i=>i.u&&!i.u.dossier?.flags&&!i.u.amcDossier).map(i=>i.u.n);
    h+='<h2 class="sec">Check before you dial</h2><ul class="bl">'+
      (P.facts.some(f=>f.by==='your research')?'<li>Manager and regulatory points come from written research. Confirm they are still current with the fund house.</li>':'')+
      (noDos.length?'<li>No written research yet on '+esc(noDos.join(', '))+'. Only the numbers were checked.</li>':'')+
      '<li>All figures are for direct plans. A client on a regular plan has earned less.</li></ul>'+
      '<h2 class="sec">The facts</h2>'+P.facts.map(f=>'<div class="fx" id="fx-'+f.id+'"><b>'+f.id+'</b>'+esc(f.text)+' <span class="phint">'+esc(f.by)+(f.src?', <a href="'+esc(f.src)+'" target="_blank" rel="noopener">source</a>':'')+'</span></div>').join('')+
      '<div class="note" style="margin-top:22px">Talking points for a conversation, not a recommendation to buy or sell.</div>';
  }
  el.innerHTML=h+'</div>'; el.scrollTop=keep; wireBox(el);
  el.querySelectorAll('select[data-i]').forEach(s=>s.onchange=()=>{const it=P.items[+s.dataset.i]; if(s.value!==''){it.u=it.opts[+s.value]; P.brief=P.ai=null; P.state='matched'; P.items.every(i=>i.u)?runPrep():renderPrep()}});
  el.querySelectorAll('[data-x]').forEach(x=>x.onclick=()=>{P.items=P.items.filter((_,i)=>i!==+x.dataset.x); P.brief=P.ai=null; P.state='matched'; P.msg=''; P.items.length&&P.items.every(i=>i.u)?runPrep():renderPrep()});
  el.querySelectorAll('[data-f]').forEach(c=>c.onclick=()=>{const f=document.getElementById('fx-'+c.dataset.f); el.querySelectorAll('.fx.hit').forEach(z=>z.classList.remove('hit')); f.classList.add('hit'); f.scrollIntoView({block:'center'})});
  const on=(id,fn)=>{const e=document.getElementById(id); if(e) e.onclick=fn};
  on('prun',runPrep); on('pai',askAI); on('pprint',()=>window.print());
  on('pcopy',async e=>{const t='RAISE FIRST\n'+b.first.map((x,i)=>(i+1)+'. '+x.say).join('\n')+'\n\nTHEY MAY ASK\n'+b.asks.map(x=>'Q: '+x.q+'\nA: '+x.a).join('\n\n');
    try{await navigator.clipboard.writeText(t); e.target.textContent='Copied'}catch(_){e.target.textContent='Copy blocked by browser'}});
}

/* ---------- home: prep box, then what changed overnight ---------- */
function watchHTML(){
  if(!WATCH) return '';
  const d=WATCH.days[0]; if(!d) return '';
  const late=(Date.now()-Date.parse(d.ran))/DAY>2;
  return '<h2 class="sec">Since the last check</h2><div class="phint" style="margin-bottom:10px">'+d.checked+' of '+d.total+' researched funds checked on '+fmtDate(Date.parse(d.ran))+(late?'. The nightly check has not run since then.':'')+'</div>'+
    '<ul class="watch">'+(d.first?'<li>First check done. Changes will show here from tomorrow.</li>':d.events.length?d.events.slice(0,6).map(e=>'<li><b>'+esc(e.fund)+'</b> '+esc(e.text)+'</li>').join(''):'<li>Nothing unusual. No sharp moves, new lows or missing NAVs.</li>')+'</ul>';
}
const listBase=renderList;
renderList=function(){
  const q=document.getElementById('q').value.trim();
  document.body.classList.toggle('browsing',view==='compare'||((view==='home'||view==='prep')&&(!!q||activeChip!=='All')));
  listBase();
};
const homeBase=renderHome;
renderHome=function(){
  homeBase(); const el=document.getElementById('detail'), w=el.querySelector('.wrap'); el.dataset.v='home';
  w.insertAdjacentHTML('afterbegin','<h1>Who are you calling next?</h1><div class="kicker">paste their funds, get a one-page brief</div>'+boxHTML()+'<div style="height:34px"></div>'+watchHTML());
  const m=w.querySelectorAll('h1')[1]; if(m){const n=document.createElement('h2'); n.className='sec'; n.textContent=m.textContent; m.replaceWith(n)}
  wireBox(el);
};
(async()=>{
  const j=async p=>{try{const r=await fetch(p,{cache:'no-cache'}); return r.ok?await r.json():null}catch(e){return null}};
  const [,rk,w]=await Promise.all([boot(),j('data/ranks.json'),j('data/watch.json')]);
  RANKS=rk&&rk.funds?rk:null; WATCH=w&&w.days?w:null; render();
})();
window.renderPrep=renderPrep; window.CallPrep={state:PREP,read:readHoldings,check:checkAI};
})();
