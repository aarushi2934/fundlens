/* ============================================================
   CALL PREP
   Paste what a client holds, get a one-page brief.
   Matching, maths and the brief itself all run in the browser.
   The optional AI only picks which facts matter most and predicts
   the client's questions. It never writes a statement or a number.
   ============================================================ */
(function(){
const PREP={text:'',items:[],facts:[],brief:null,ai:null,state:'idle',msg:''};
let RANKS=null, WATCH=null;
const plain=s=>{const d=document.createElement('textarea'); d.innerHTML=String(s||'').replace(/<[^>]+>/g,''); return d.value};

/* ---------- reading a messy list ---------- */
const ALIAS=[[/\bppfas\b|\bparag\b(?! parikh)|\bpp(?= flexi)/g,'parag parikh'],[/\bmosl\b|\bmotilal\b(?! oswal)/g,'motilal oswal'],
 [/\babsl\b|\baditya birla\b(?! sun)|(?<!aditya )\bbirla\b(?! sun)/g,'aditya birla sun life'],[/\bi ?pru\b|\bicici pru\b|\bicici\b(?! pru)/g,'icici prudential'],
 [/\bmirae\b(?! asset)/g,'mirae asset'],[/\bnippon\b(?! india)/g,'nippon india'],[/\bcanara\b(?! robeco)/g,'canara robeco'],
 [/\bfranklin\b(?! india)/g,'franklin india'],[/\bbaf\b/g,'balanced advantage'],[/\b(nifty|bse|midcap|smallcap)(\d)/g,'$1 $2'],
 [/\bemerging blue ?chip\b/g,'large and mid cap'],[/\blarge ?(?:and )?mid ?cap\b/g,'large and mid cap'],
 [/\bflexi ?(cap)?\b/g,'flexi cap'],[/\bmid ?cap\b/g,'mid cap'],[/\bsmall ?cap\b/g,'small cap'],[/\blarge ?cap\b/g,'large cap'],[/\bmulti ?cap\b/g,'multi cap'],
 [/\bblue ?chip\b/g,'large cap'],[/\belss\b|\btax ?saver\b|\blong term equity\b/g,'elss'],[/\bn50\b/g,'nifty 50'],[/\bfocussed\b/g,'focused'],[/\bshort term debt\b/g,'short term'],
 [/\bsmallcap\b/g,'small cap'],[/\bfund of funds?\b/g,'fof'],[/\bnasdaq\b(?! 100)/g,'nasdaq 100']];
/* words that carry no information about which fund it is */
const STOP=new Set(('fund funds direct regular growth plan option scheme mf sip lumpsum the some a an and has have holds of in his her my their mera meri mere '+
 'client also about around approx rs inr worth invested she he they is with has got one more old new cap allocation monthly pm per month me hai ka ki ke aur mein').split(' '));
function expand(s){let x=' '+normalise(String(s).replace(/&/g,' and '))+' '; for(const [re,to] of ALIAS) x=x.replace(re,to); return x.replace(/\b(\w+)(?: \1\b)+/g,'$1').replace(/\s+/g,' ').trim()}
const UNIT={cr:1e7,crore:1e7,crores:1e7,l:1e5,lac:1e5,lacs:1e5,lakh:1e5,lakhs:1e5,k:1e3,thousand:1e3};
/* Statements and apps write the plan in many ways: "Dir Growth", "Reg (G)", "Direct-Gr".
   None of it says which fund it is, and nor do folio numbers, units or ISINs. */
function dropPlan(s){
  return String(s).replace(/\bIN[FE][0-9A-Z]{9}\b/gi,' ').replace(/\bfolio\b(?:\s*(?:no|number))?[\s.:#]*[\d\/ ]*\d/gi,' ')
    .replace(/\b\d+(?:\.\d+)?\s*units?\b|\bunits?\s*[:\-]?\s*\d+(?:\.\d+)?|\bnav\b\s*[:\-]?\s*(?:₹|rs\.?)?\s*(?:\d+(?:\.\d+)?)?/gi,' ')
    .replace(/\b(dir|direct|reg|regular)(?=(?:plan|gr|growth|g|idcw|div)\b)/gi,'$1 ')
    .replace(/\(\s*(?:g|d|dg|rg|gr|dir|reg)\s*\)/gi,' ').replace(/[-–]\s*g\b(?=\s*(?:₹|rs|inr|\d|$))/i,' ')
    .replace(/\b(?:dir|direct|reg|regular|gr|grw?th|growth|cumulative|idcw|payout|re-?invest(?:ment)?|bonus)\b\.?/gi,' ')
    .replace(/\bdiv(?:idend)?\b(?!\s*yield)/gi,' ');
}
const bareName=x=>normalise(x).replace(/\b(?:plan|option|scheme)\b/g,' ').replace(/\s+/g,' ').trim();
function takeAmount(s){
  let amt=null,share=null;
  s=s.replace(/(\d+(?:\.\d+)?)\s*%/,(m,a)=>{share=+a;return ' '});
  s=s.replace(/(?:₹|\brs\.?|\binr)?\s*(\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|l|k|thousand)\b/i,(m,a,u)=>{amt=a*UNIT[u.toLowerCase()];return ' '});
  if(amt===null) s=s.replace(/(?:₹|\brs\.?|\binr)\s*(\d+(?:\.\d+)?)/i,(m,a)=>{amt=+a;return ' '});
  /* bare numbers: 2027 may be a maturity year, and a row of several (units, NAV, value) is not guessed at */
  const bare=/\b(?!20[2-4]\d\b(?!\.))(?:\d{4,}(?:\.\d+)?|\d+\.\d+)\b/g, nums=s.match(bare)||[];
  if(amt===null&&nums.length===1&&+nums[0]>=1000) amt=+nums[0];
  s=s.replace(bare,' ');
  return {rest:s,amt:amt,share:share};
}
const words=x=>x.split(' ').filter(t=>t&&!STOP.has(t));
const HOUSE_RE=()=>AMC_MATCH.map(h=>h[1].trim()).concat(['icici','nippon','mirae','parag','ppfas','mosl','absl','birla']).map(x=>x.replace(/[^a-z0-9 ]/g,'.')).join('|');
/* one piece of text may hold several funds. Keep it whole if it is a fund's exact
   name, else try "and"/"+", else start a new fund at each house name. */
function pieces(seg){
  if(/\((?:erstwhile|formerly)/i.test(seg)) return [seg];
  const one=matchOne(seg); if(!one||one.u) return [seg];
  const by=seg.split(/\s\+\s|\s&\s|\band\b|\baur\b/i).map(x=>x.trim()).filter(Boolean);
  const re=new RegExp('(?:^|[^a-z0-9])(?='+'(?:'+HOUSE_RE()+')\\b)','gi');
  if(by.length>1&&by.every(x=>/[a-z]{2}/i.test(x)&&new RegExp('\\b(?:'+HOUSE_RE()+')\\b','i').test(x))) return by.flatMap(pieces);
  const at=[]; let m; while((m=re.exec(seg))){at.push(m.index+m[0].length); if(re.lastIndex===m.index) re.lastIndex++}
  if(at.length>1){
    const cuts=at.map((p,i)=>i?p:0), out=cuts.map((p,i)=>seg.slice(p,cuts[i+1]).trim());
    if(out.every(x=>words(expand(takeAmount(dropPlan(x)).rest)).length>1)) return out;
  }
  return [seg];
}
function splitHoldings(t){
  return String(t).replace(/(\d),(?=\d)/g,'$1').split(/[\n;,]+/).map(x=>x.replace(/^[\s\-•*\d.)]*(?=[A-Za-z])/,m=>/^\s*360/.test(m)?m:/\d\s*$/.test(m)?m:'').trim())
    .filter(x=>/[a-z]{2}/i.test(x)).flatMap(pieces);
}
/* a fund answers to its current name and to the older one the research was filed under */
function coreKey(u){return u._ck||(u._ck=' '+expand(u.n)+' ')}
function names(u){return u._nm||(u._nm=[...new Set(fullNames(u.n).concat(u.dossier?fullNames(u.dossier.n):[]).concat(u.n).map(expand))])}
const OLD=[['franklin india prima plus','franklin india flexi cap'],['franklin prima plus','franklin india flexi cap'],['hdfc short term debt','hdfc short term'],['aditya birla sun life frontline equity','aditya birla sun life large cap'],['canara robeco large cap equity','canara robeco large cap'],['hdfc mid cap opportunities','hdfc mid cap'],['kotak emerging equity','kotak mid cap'],['hdfc top 100','hdfc large cap'],['hdfc top 200','hdfc large cap'],
 ['canara robeco emerging equities','canara robeco large and mid cap'],['hdfc hybrid equity','hdfc aggressive hybrid'],['hdfc hybrid debt','hdfc conservative hybrid'],['kotak standard multi cap','kotak flexi cap'],['axis focused 25','axis focused'],['hdfc focused 30','hdfc focused']];
/* Certain only when every telling word matches and the fund has no telling word left
   over. "Nifty 50" never takes "Nifty 500", and "Midcap" never takes "Large and Midcap".
   Anything less certain becomes a question. */
/* names SEBI retired in February 2026. Statements still carry them, so they are tried when nothing matches as written */
const RENAMED=[[/\bultra short duration\b/i,'ultra short term'],[/\blow duration\b/i,'ultra short to short term'],[/\bmedium to long duration\b/i,'medium to long term'],[/\bshort duration\b/i,'short term'],[/\bmedium duration\b/i,'medium term'],[/\blong duration\b/i,'long term'],[/\bdynamic bond\b/i,'dynamic term'],[/\bfloat(?:er|ing rate)\b(?! interest)/i,'floating interest rates']];
function matchOne(line){
  const m=matchAs(line); if(!m||m.u) return m;
  const hit=RENAMED.find(([o])=>o.test(line)); if(!hit) return m;
  const n=matchAs(line.replace(hit[0],hit[1])); if(n&&n.u) m.u=n.u; return m;
}
function matchAs(line){
  const a=takeAmount(dropPlan(line)), ph=OLD.reduce((x,[o,n])=>x.replace(o,n),expand(a.rest)), out={raw:line,amt:a.amt,share:a.share,u:null,opts:[]};
  const toks=[...new Set(words(ph))]; if(!toks.length) return null;
  /* pasted exactly as the fund list writes it */
  const own=normalise(line), same=UNIVERSE.filter(u=>u.key===own||normalise(u.raw)===own); if(same.length===1){out.u=same[0]; return out}
  /* the same, once plan wording and the amount are set aside */
  const mine=bareName(a.rest), alike=mine.indexOf(' ')>0?UNIVERSE.filter(u=>(u._bn||(u._bn=bareName(dropPlan(u.n))))===mine):[]; if(alike.length===1){out.u=alike[0]; return out}
  const house=AMC_MATCH.find(([n,p])=>(' '+ph+' ').indexOf(' '+p.trim()+' ')>=0||(' '+ph).indexOf(' '+p.trim()+' ')>=0);
  const hp=house&&' '+(house[1]==='ppfas'?'parag parikh':house[1].trim())+' ';
  const soft=t=>t==='india'||t==='tax'||t==='saver'||(t==='index'&&/nifty|sensex|bse/.test(ph));
  const rate=(u,k)=>{const w=[...new Set(words(k))]; return {u:u,hit:toks.filter(t=>w.indexOf(t)>=0).length,left:w.filter(t=>toks.indexOf(t)<0&&!soft(t)).length}};
  const pool0=house?UNIVERSE.filter(u=>(' '+coreKey(u)+' ').indexOf(hp)>=0):UNIVERSE;
  const scored=pool0.map(u=>names(u).map(k=>rate(u,k)).sort((p,q)=>q.hit-p.hit||p.left-q.left)[0]).filter(r=>r.hit>0)
    .sort((p,q)=>q.hit-p.hit||p.left-q.left||p.u.n.length-q.u.n.length);
  const sure=scored.filter(r=>r.hit===toks.length&&r.left===0);
  if(sure.length===1&&toks.length>1) out.u=sure[0].u;
  else out.opts=(house?scored:scored.filter(r=>r.hit>=Math.max(1,toks.length*.5))).slice(0,30).map(r=>r.u);
  return out;
}
const MAX=25;
function readHoldings(t){
  const all=splitHoldings(t).map(matchOne).filter(Boolean), items=all.slice(0,MAX); readHoldings.left=all.length-items.length;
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
/* the whole before the parts: what the pasted money is actually in */
const BUCKET=c=>/^(Liquid|Overnight|Money Market|Ultra Short|Arbitrage)/.test(c)?'cash-like':/^(Commodity)/.test(c)?'gold and silver':/^International/.test(c)?'overseas equity':
  /^(Aggressive|Balanced|Multi Asset|Conservative|Equity Savings|Retirement|Children|Life Cycle)/.test(c)?'hybrid':isDebtCat(c)?'debt':/^(Fund of Funds|ETF|Other|Index — Other)/.test(c)?'not classified':'Indian equity';
function mixOf(items){
  const ok=items.filter(i=>i.u), left=items.filter(i=>!i.u); if(!ok.length) return null;
  const sh=shares(ok), by={}, cats={}; ok.forEach((it,i)=>{const w=sh?sh[i]:100/ok.length, k=/gold|silver/i.test(it.u.n)?'gold and silver':BUCKET(it.u.cat); by[k]=(by[k]||0)+w; cats[it.u.cat]=(cats[it.u.cat]||0)+w});
  const round=o=>{const k=Object.keys(o), f=k.map(x=>Math.floor(o[x])); let left=Math.round(k.reduce((a,x)=>a+o[x],0))-f.reduce((a,b)=>a+b,0); k.map((x,i)=>[o[x]-f[i],i]).sort((a,b)=>b[0]-a[0]).forEach(([,i])=>{if(left-->0) f[i]++}); return Object.fromEntries(k.map((x,i)=>[x,f[i]]))}, list=o=>Object.keys(o).sort((a,b)=>o[b]-o[a]), t=list(by), top=list(cats)[0];
  let say=sh?t.map(k=>(round(by)[k]||'under 1')+'% '+k).join(', ')+'.':ok.length+' funds: '+t.map(k=>Math.round(by[k]/100*ok.length)+' '+k).join(', ')+'. Add amounts to see the split of money.';
  if(ok.length>1&&cats[top]>=60) say+=' '+(cats[top]>99.5?'All of it is':Math.round(cats[top])+(sh?'% of the money is':'% of the funds are'))+' '+cn(top)+'.';
  return {say:say,left:left.map(i=>i.raw)};
}
const RUN_BY_A_MANAGER=/^(Flexi|Large|Mid|Small|Multi|Focused|Value|ELSS|Dividend|Sectoral|Thematic|Aggressive|Balanced|Equity)/;
const PEOPLE=/key person|style|process|continuity|depth|capacity|leadership/i;
const HAS_INDEX=/^(Flexi Cap|Large Cap|Large & Mid Cap|Mid Cap|Small Cap|Multi Cap|Focused|Value|ELSS|Dividend Yield)$/;
async function buildFacts(items,onStep){
  const F=[], add=(o)=>{o.id='F'+(F.length+1); F.push(o); return o}, ms=[];
  let done=0;
  await pool(items,async(it,i)=>{
    it.reg=null; const g=/\breg(?:ular)?\b|\breg(?=gr|growth|plan)/i.test(it.raw)&&regularOf(it.u);
    if(g){const m=await metricsFor({code:g.code}); if(m&&staleDays(m)<=45){ms[i]=m; it.reg=g}}
    if(!ms[i]) ms[i]=await metricsFor(it.u); onStep(++done,items.length)},4);
  const large=await benchMetrics('large',null), mid=await benchMetrics('mid',null), small=await benchMetrics('small',null), broad=await benchMetrics('broad',null), YARD={large:large,mid:mid,small:small,broad:broad};
  const wts=shares(items), anchor={};
  items.forEach((it,i)=>{const h=it.u.amc, j=anchor[h], rk=k=>(RUN_BY_A_MANAGER.test(items[k].u.cat)?1000:0)+(wts?wts[k]:0); if(j===undefined||rk(i)>rk(j)) anchor[h]=i});
  for(let i=0;i<items.length;i++){
    const u=items[i].u, nm=u.n, d=u.dossier||{}; let m=ms[i];
    const src=((d.src||[])[0]||[])[1];
    
    (d.flags||[]).filter(f=>f.s==='r'||f.s==='a').slice(0,3).forEach(f=>add({w:f.w,body:plain(f.b),fund:nm,u:u,kind:f.s==='r'?'red':'amber',
      title:plain(f.t),brief:nm+': '+plain(f.t)+'. '+firstLine(f.b),text:nm+': '+plain(f.t)+'. '+plain(f.b)+(f.e?' ('+plain(f.e)+')':''),src:f.c?f.u:f.e?src:'',by:standing(f)}));
    /* the good is held to the same standard as the bad: research with a source, or a number past the same cut-off */
    (d.flags||[]).filter(f=>f.s==='g').slice(0,3).forEach(f=>add({w:f.w,body:plain(f.b),fund:nm,u:u,kind:'good',
      title:plain(f.t),brief:nm+': '+plain(f.t)+'. '+firstLine(f.b),text:nm+': '+plain(f.t)+'. '+plain(f.b)+(f.e?' ('+plain(f.e)+')':''),src:f.c?f.u:f.e?src:'',by:standing(f)}));
    /* the fund house, once per house, on the largest fund someone actively manages. A manager
       leaving says nothing about an index, gold or debt fund, so with none of those held
       the people notes stay out. Order of the pasted list must never decide what is said. */
    if(u.amcDossier&&anchor[u.amc]===i){
      const own=items.filter(x=>x.u.amc===u.amc).flatMap(x=>(x.u.dossier||{}).flags||[]), run=RUN_BY_A_MANAGER.test(u.cat), hf=(u.amcDossier.flags||[]).filter(f=>(run||!PEOPLE.test(f.w))&&!own.some(o=>o.t===f.t||(o.w===f.w&&o.s!=='g'&&f.s!=='g')));
      const hsrc=((u.amcDossier.src||[])[0]||[])[1], put=(f,kind)=>add({w:f.w,body:plain(f.b),fund:nm,u:u,house:u.amc,kind:kind,
        title:plain(f.t),brief:u.amc+' (the fund house): '+plain(f.t)+'. '+firstLine(f.b),text:u.amc+' (the fund house): '+plain(f.t)+'. '+plain(f.b)+(f.e?' ('+plain(f.e)+')':''),src:f.c?f.u:f.e?hsrc:'',by:standing(f)});
      hf.filter(f=>f.s==='r').forEach(f=>put(f,'red')); hf.filter(f=>f.s==='a'&&f.c).slice(0,2).forEach(f=>put(f,'amber'));
      const g=hf.find(f=>f.s==='g'&&f.c); if(g) put(g,'good');
    }
    if(!m){add({fund:nm,u:u,kind:'gap',title:'No usable NAV history',text:nm+': its NAV history is too short or could not be loaded, so no return figure can be quoted for it.',by:'computed'});continue}
    const sd=staleDays(m);
    if(sd>45){add({fund:nm,u:u,kind:'break',title:'Stopped publishing a NAV',text:nm+': the last NAV was '+fmtDate(m.latest.t)+', which is '+sd+' days ago. It has probably merged or been wound up, so confirm what the client holds today.',by:'computed'});continue}
    /* a break in the record only matters to figures that span it */
    const bad=lastBreak(u,m); let since='';
    if(bad&&(m.latest.t-bad.t)/DAY<3.05*365.25){
      add({fund:nm,u:u,kind:'break',title:'The NAV record is broken',text:nm+': '+bad.text+'. That is not performance, so no return for this fund should be quoted.',by:'computed'});
      continue;
    }
    if(bad){
      m=ms[i]=computeMetricsFrom(m,bad.t); since=' since '+fmtDate(bad.t);
      add({fund:nm,u:u,kind:'note',title:'Older NAVs left out',text:nm+': '+bad.text+', which looks like a restatement and not performance. Figures here use only the record after that.',by:'computed'});
    }
    if(sd>10) add({fund:nm,u:u,kind:'gap',title:'NAV is '+sd+' days old',text:nm+': the latest NAV here is from '+fmtDate(m.latest.t)+', '+sd+' days ago. Check today’s NAV before quoting anything.',by:'computed'});
    const base=m.r3!==null?['three years',m.r3]:m.r1!==null?['one year',m.r1]:null;
    if(base) add({fund:nm,u:u,kind:'ret',v:base[1],title:'Returns',text:nm+': '+base[1].toFixed(1)+'%'+(base[0]==='one year'?'':' a year')+' over '+base[0]+(items[i].reg?' on the regular plan':'')+', NAV as of '+fmtDate(m.latest.t)+'.',by:'computed'});
    const rk=RANKS&&RANKS.funds[u.code], half=!rk||rk[0]/rk[1]<=.5;   /* beating an index is no praise for a fund in the bottom half of its own category */
    if(HAS_INDEX.test(u.cat)){
      const b=YARD[benchFor(u.cat)];
      if(b&&b.u!==u&&m.r3!==null&&b.m.r3!==null&&Math.abs(b.m.latest.t-m.latest.t)<=7*DAY){const x=+m.r3.toFixed(1)-+b.m.r3.toFixed(1), pair=' ('+m.r3.toFixed(1)+'% against '+b.m.r3.toFixed(1)+'%).';
        if(Math.abs(x)<.5) add({fund:nm,u:u,kind:'level',title:'Level with an index fund',text:nm+': about level with '+b.u.n+' over three years'+pair,by:'computed'});
        else add({fund:nm,u:u,kind:x<-1?'lag':x>1&&half?'lead':'level',title:(x<0?'Behind':'Ahead of')+' an index fund',text:nm+': '+Math.abs(x).toFixed(1)+' points a year '+(x<0?'behind':'ahead of')+' '+b.u.n+' over three years'+(items[i].reg?', on the regular plan':'')+pair,by:'computed'})}
    }
    if(rk) add({fund:nm,u:u,kind:rk[0]/rk[1]>.75?'weak':rk[0]/rk[1]<=.25?'top':'rank',title:'Category rank',text:nm+': ranked '+rk[0]+' of '+rk[1]+' '+cn(u.cat)+' funds on three-year return'+(items[i].reg?', comparing direct plans':'')+', as of '+fmtDate(Date.parse(RANKS.made))+'.',by:'computed'});
    /* a strength only if the worst stretch beat 5% a year and the fund is not near the bottom of its category today */
    if(m.roll3&&m.roll3.min>=5&&m.roll3.years>5&&isEquity(u.cat)&&!(rk&&rk[0]/rk[1]>.75))
      add({fund:nm,u:u,kind:'steady',title:'Worst three years so far',text:nm+': its worst three-year stretch '+(since?since.trim():'on record')+' still returned '+m.roll3.min.toFixed(1)+'% a year, checked for every NAV date. That is history, not a floor.',by:'computed'});
    let pk=0; for(const p of m.series) if(p.v>pk) pk=p.v;
    const now=(m.latest.v/pk-1)*100;
    if(now<=-5&&sd<=10) add({fund:nm,u:u,kind:'down',v:now,title:'Below its high',text:nm+': currently '+Math.abs(now).toFixed(0)+'% below its highest NAV.',by:'computed'});
    if(m.mdd<=-1) add({fund:nm,u:u,kind:'fall',v:m.mdd,title:'Worst fall',text:nm+': its worst fall '+(since?since.trim():sinceY(m).trim())+' was '+Math.abs(m.mdd).toFixed(0)+'%'+(m.recoveryDays?', and it took '+(m.recoveryDays<350?m.recoveryDays+' days':yrs(m.recoveryDays)+' years')+' to get back to the earlier high.':', and it has not yet got back to the earlier high.'),by:'computed'});
    if(m.years<3&&!since) add({fund:nm,u:u,kind:'short',title:'Short record',text:nm+': only '+m.years.toFixed(1)+' years of history, so it has not been through a full cycle.',by:'computed'});
    if(u.cat==='ELSS'&&!(d.flags||[]).some(f=>/lock/i.test(f.t))) add({fund:nm,u:u,kind:'lock',title:'Three-year lock-in',text:nm+': every instalment is locked for three years from its own date.',by:'scheme rule'});
  }
  const cat={}, amc={};
  items.forEach(it=>{(cat[it.u.cat]=cat[it.u.cat]||[]).push(it.u.n);(amc[it.u.amc]=amc[it.u.amc]||[]).push(it.u.n)});
  let best=null;
  for(let i=0;i<items.length;i++) for(let j=i+1;j<items.length;j++) if(ms[i]&&ms[j]&&isEquity(items[i].u.cat)&&isEquity(items[j].u.cat)
     &&!lastBreak(items[i].u,ms[i])&&!lastBreak(items[j].u,ms[j])){
    const o=overlapOf(ms[i],ms[j],null,null); if(o&&o.corr>=.93&&(!best||o.corr>best.c)) best={c:o.corr,a:items[i].u,b:items[j].u};
  }
  if(best) add({kind:'overlap',title:'Two funds moving together',u:best.a,text:best.a.n+' and '+best.b.n+' have moved almost in step, with a correlation of '+best.c.toFixed(2)+' in weekly returns over up to three years. Holding both adds less variety than it looks.',by:'computed'});
  for(const c in cat) if(cat[c].length>1) add({kind:'overlap',title:cat[c].length+' funds in one category',text:cat[c].slice(0,-1).join(', ')+' and '+cat[c][cat[c].length-1]+' are all '+c+' funds.',by:'computed'});
  const hw=a=>items.reduce((t,it,i)=>t+(it.u.amc===a?wts[i]:0),0);
  for(const a in amc) if(amc[a].length>2) add({kind:'conc',title:amc[a].length+' funds from one house',local:!!wts,wt:wts?hw(a):0,text:amc[a].length+' of the '+items.length+' funds are run by '+a+(wts?', '+Math.round(hw(a))+'% of the money':'')+'.',by:'computed'});
  /* shares are shown on screen only: local facts are never sent to the AI */
  const sh=PREP.items.every(i=>i.u)?shares(items):null;   /* a share is only true if every fund was counted */
  if(sh&&items.length>1){const k=sh.indexOf(Math.max.apply(null,sh)); if(sh[k]>=40) add({kind:'conc',local:true,title:'One fund is '+sh[k].toFixed(0)+'% of this list',u:items[k].u,text:items[k].u.n+' is '+sh[k].toFixed(0)+'% of the holdings pasted.',by:'computed'})}
  const w=shares(items); F.forEach(f=>{const k=items.findIndex(i=>i.u===f.u); if(f.wt===undefined) f.wt=w&&k>=0?w[k]:0});
  return F;
}

/* ---------- the written-rules brief: always available, no AI ---------- */
const ORDER={red:0,break:0,weak:1,conc:2,overlap:4,lag:5,amber:6,down:7,gap:8,short:9,fall:10,lock:11};
/* the other side of the page: one line per fund, starting with the funds just raised */
const GOOD={top:0,lead:1,good:2,steady:3};
/* a return earned by a manager who has left is not a strength of the fund today */
const bestOf=(F,fund)=>{const left=F.some(f=>f.fund===fund&&!f.house&&f.kind==='red'&&f.w==='Key person'), rk=f=>GOOD[f.kind]+(left&&f.kind!=='good'?5:0);
  return F.filter(f=>f.fund===fund&&GOOD[f.kind]!==undefined).sort((a,b)=>rk(a)-rk(b))[0]};
/* which strength answers which concern */
const SAME=(g,b)=>g.w===b.w||(g.w==='Outcome'&&b.w==='Liquidity')||(g.w==='Remediation'&&b.w==='Governance');
const BAD=f=>f.kind==='red'||f.kind==='amber', about=(x,f)=>x.fund===f.fund||(x.house&&f.u&&x.house===f.u.amc);
function goodSide(F,first){
  const seen=new Set(first.flatMap(x=>x.cites)), raised=[...seen].map(id=>(F.find(f=>f.id===id)||{}).fund), funds=[...new Set(raised.concat(F.map(f=>f.fund)))].filter(Boolean);
  const all=funds.map(n=>bestOf(F,n)).filter(Boolean), pick=all.slice(0,Math.max(3,first.length)), shown=new Set(pick.map(f=>f.id));
  /* no strength without the concern beside it, and no concern without its answer */
  const show=pick.map(f=>{const run=f.u&&RUN_BY_A_MANAGER.test(f.u.cat), c=F.filter(x=>BAD(x)&&about(x,f)&&!(PEOPLE.test(x.w)&&!run)), p=c.find(x=>SAME(f,x))||c.find(x=>/governance|ownership|key person|leadership/i.test(x.w));
    return {say:(f.brief||f.text)+(p?' Read with: '+p.title+'.':''),cites:[f.id].concat(p?[p.id]:[])}});
  first.forEach(x=>{const b=x.cites.map(id=>F.find(f=>f.id===id)).filter(BAD), g=F.find(f=>f.kind==='good'&&!shown.has(f.id)&&b.some(c=>about(f,c)&&SAME(f,c))); if(g&&x.cites.indexOf(g.id)<0){x.say+=' Read with: '+g.title+'.'; x.cites.push(g.id)}});
  return {show:show,more:all.length-show.length,none:funds.filter(n=>!bestOf(F,n))};
}
/* an answer built only on bad news also carries the best thing on record for that fund */
function bothSides(a,F){
  const c=a.cites.map(id=>F.find(f=>f.id===id)), n=c[0]&&c[0].fund; if(!n||c.some(f=>GOOD[f.kind]!==undefined||f.fund!==n)) return a;
  /* a question about conduct or people is never answered with returns, and a question about numbers is answered with numbers */
  if(c[0].kind==='fall') return a;
  const conduct=c.some(f=>MUST(f)||f.kind==='amber'), g=bestOf(F.filter(f=>conduct?f.kind==='good'&&c.some(x=>SAME(f,x)):f.kind!=='good'),n); if(!g||(g.house&&!c[0].house)||c.some(f=>f.kind==='break')) return a;
  const t=(g.brief||g.text).replace(n+': ','').replace(/^[^:]{3,60} \(the fund house\): /,'').replace(/^ranked/,'it is ranked'); return {q:a.q,a:a.a+' On the other side: '+t,cites:a.cites.concat(g.id)};
}
const MUST=f=>f.kind==='break'||f.kind==='red';
/* how much a point deserves the consultant's first minute: a regulator or a broken record,
   then a bottom-quarter rank or a manager change, then the house, each lifted by the size of the holding */
const LEAVER=f=>f.kind==='amber'&&/key person|continuity|leadership/i.test(f.w);
const heft=f=>f.kind==='break'?4:f.kind==='red'?(f.house?(/governance/i.test(f.w)?(f.wt>=20?2.4:1.6):1.2):/governance/i.test(f.w)?3:2):f.kind==='weak'?2:LEAVER(f)?.5:f.kind==='conc'?.4:0;
const tier=f=>LEAVER(f)?1.9:ORDER[f.kind]+(!f.house?0:f.kind==='red'?1.5:/ownership/i.test(f.w)?.5:2.5);
function rulesBrief(F){
  const ranked=F.filter(f=>ORDER[f.kind]!==undefined).sort((a,b)=>tier(a)-tier(b)||b.wt-a.wt);
  /* every red flag, broken record and bottom-quarter fund, then others up to three, one entry per fund */
  const first=[],at={},score=new Map(), put=(x,f)=>{first.push(x); score.set(x,heft(f)+(heft(f)?f.wt/25:0)); return x};
  for(const f of ranked){const k=f.conc?f.id:f.fund||f.id, had=at[k], big=MUST(f)||f.kind==='weak';
    if(had){if(!big&&!LEAVER(f)) continue;
      if(had.cites.length<3){had.say+=' '+(f.house?(MUST(f)?'The fund house: ':'At the fund house: ')+f.brief.replace(/^[^:]{3,60} \(the fund house\): /,''):f.kind==='weak'?'It is also '+f.text.replace(f.fund+': ',''):'Also: '+(f.brief||f.text).replace(f.fund+': ','')); had.cites.push(f.id); score.set(had,score.get(had)+heft(f))}
      else if(big) put({say:f.brief||f.text,cites:[f.id]},f); continue}
    if(!big&&first.length>=(LEAVER(f)?5:3)) continue;
    at[k]=put({say:f.brief||f.text,cites:[f.id]},f)}
  first.sort((a,b)=>score.get(b)-score.get(a));
  const raised=new Set(first.flatMap(x=>x.cites));
  const asks=[], get=k=>ranked.find(f=>f.kind===k);
  const reds=ranked.filter(f=>f.kind==='red').sort((a,b)=>heft(b)+b.wt/25-heft(a)-a.wt/25).filter((f,i,L)=>L.findIndex(x=>(x.house||x.fund)===(f.house||f.fund))===i).slice(0,2),brk=get('break'),ov=F.find(f=>f.kind==='overlap'),lag=get('lag'),down=F.filter(f=>f.kind==='down').sort((a,b)=>a.v-b.v)[0],
    fall=F.filter(f=>f.kind==='fall').sort((a,b)=>a.v-b.v)[0];
  const num=(k,n)=>F.find(f=>f.kind===k&&f.fund===n), tail=f=>f.text.replace(f.fund+': ','').trim(), Cap=x=>x.charAt(0).toUpperCase()+x.slice(1);
  if(brk) asks.push({q:'What has my money in '+brk.fund+' actually done?',a:brk.text,cites:[brk.id]});
  /* a full answer, starting with the main fact */
  reds.forEach(red=>asks.push({q:'I read something about '+(red.house||red.fund)+'. Should I be worried?',a:red.body,cites:[red.id]}));
  if(down){const g=num('ret',down.fund), fl=fall&&fall.fund===down.fund?fall:null; asks.push({q:'Why is '+down.fund+' still down?',a:down.text+(g&&g.v>0?' It has still returned '+tail(g):'')+(fl?' '+Cap(tail(fl)):''),cites:[down.id].concat(g&&g.v>0?[g.id]:[],fl?[fl.id]:[])})}
  if(lag) asks.push({q:'Is '+lag.fund+' doing its job?',a:lag.text,cites:[lag.id]});
  if(ov&&!raised.has(ov.id)) asks.push({q:'Do I need all of these funds?',a:ov.text,cites:[ov.id]});
  if(fall&&asks.length<3&&!asks.some(a=>a.cites.indexOf(fall.id)>=0)) asks.push({q:'How bad could '+fall.fund+' get?',a:fall.text,cites:[fall.id]});
  const good=goodSide(F,first); return {first:first,asks:asks.slice(0,3).map(a=>bothSides(a,F)),good:good};
}

/* ---------- the AI's part ----------
   The AI chooses what matters most across these funds and predicts what the client
   will ask. It never states anything itself: every statement on screen is one of the
   facts above, word for word. Reworded facts cannot be checked reliably ("behind"
   becomes "ahead"), so rewording is not allowed at all. */
const LOADED=/\b(guilty|convict\w*|clear(?:ed)?|fraud\w*|scam\w*|cheat\w*|illegal|crime|criminal|jail\w*|arrest\w*|bann?ed|safe now|guarantee\w*|buy|sell|redeem|switch|exit|invest more|book profits?|bech\w*|nikal\w*)\b/i;
const NUMBER=/\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakh|crore|percent|half|double[d]?|triple|quarter)\b/i;
function goodQuestion(q,cited,F){
  if(typeof q!=='string') return false; q=q.trim();
  const own=cited.map(f=>f.text).join(' ');
  if(q.length<8||q.length>140||!/\?$/.test(q)||/[<>{}]/.test(q)||(q.match(/[.!?]/g)||[]).length>1) return false;
  let rest=q; F.forEach(f=>{if(f.fund&&own.indexOf(f.fund)>=0) rest=rest.split(f.fund).join('')});
  if(NUMBER.test(rest)||LOADED.test(rest)) return false;
  return !UNIVERSE.some(u=>rest.indexOf(u.n)>=0)&&!F.some(f=>f.fund&&rest.indexOf(f.fund)>=0);
}
function checkAI(j,F){
  const base=rulesBrief(F), byId=id=>F.find(f=>f.id===id&&!f.local), say=f=>f.brief||f.text; let dropped=0;
  j=j&&typeof j==='object'?j:{};
  const must=base.first.filter(x=>x.cites.some(c=>{const f=F.find(f=>f.id===c); return MUST(f)||f.kind==='weak'})), used=new Set(must.flatMap(x=>x.cites)), first=must.slice();
  for(const id of Array.isArray(j.first)?j.first.slice(0,6):[]){
    const f=typeof id==='string'&&byId(id); if(!f||ORDER[f.kind]===undefined){dropped++;continue}
    if(used.has(id)||first.length>=Math.max(3,must.length+1)) continue; used.add(id); first.push({say:say(f),cites:[id]});
  }
  for(const b of base.first){if(first.length>=3) break; if(!used.has(b.cites[0])){used.add(b.cites[0]); first.push(b)}}
  const asks=[];
  for(const a of Array.isArray(j.asks)?j.asks.slice(0,5):[]){
    const c=a&&Array.isArray(a.cites)?a.cites.slice(0,2).map(byId):[];
    if(asks.length<3&&c.length&&c.every(Boolean)&&goodQuestion(a.q,c,F)) asks.push(bothSides({q:a.q.trim(),a:c.map(say).join(' '),cites:c.map(f=>f.id)},F)); else if(asks.length<3) dropped++;
  }
  for(const b of base.asks){if(asks.length>=3) break; if(!asks.some(x=>x.cites.some(c=>b.cites.indexOf(c)>=0))) asks.push(b)}
  return {first:first,asks:asks,good:goodSide(F,first),dropped:dropped};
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

/* ---------- what each fund is, in words a client would use ---------- */
const PLAIN={
 'Flexi Cap':'Buys shares of companies of any size. The manager decides the mix.',
 'Large Cap':'Buys shares of India’s 100 biggest companies, mostly. Usually steadier than smaller-company funds.',
 'Large & Mid Cap':'Splits its money between India’s biggest companies and medium-sized ones.',
 'Mid Cap':'Buys shares of medium-sized companies, mostly. More room to grow, and bigger falls than large companies.',
 'Small Cap':'Buys shares of smaller companies, mostly. These can rise the most and fall the hardest.',
 'Multi Cap':'Always keeps a share of its money in large, medium and small companies.',
 'Focused':'Buys no more than 30 companies, so each one matters a lot.',
 'Value':'Buys companies whose shares look cheap for what they are worth. It can take years to pay off.',
 'Dividend Yield':'Buys companies that pay out more of their profits to shareholders.',
 'ELSS':'Buys shares, and can save tax under the old tax regime. Each instalment is locked in for three years.',
 'Aggressive Hybrid':'Mostly shares, with some bonds to soften the falls.',
 'Conservative Hybrid':'Mostly bonds, with a small part in shares.',
 'Balanced Advantage':'Moves between shares and bonds as the market changes. It can still fall when shares fall.',
 'Multi Asset':'Spreads money across shares, bonds and usually gold.',
 'Equity Savings':'Mixes shares, bonds and low-risk trades. Calmer than a full share fund.',
 'Arbitrage':'Earns from small price gaps between two markets. Usually steady, with modest returns.',
 'Liquid':'Lends for up to about three months. Often used to park money for a short time.',
 'Overnight':'Lends for one day at a time. Among the lowest-risk funds there are, with low returns.',
 'Money Market':'Lends for up to a year. Often used for short-term money.',
 'Ultra Short':'Lends for a few months. Small ups and downs.',
 'Low Duration':'Lends for about six months to a year. Small ups and downs.',
 'Short Duration':'Lends for about one to three years. It can dip when interest rates rise.',
 'Medium Duration':'Lends for about three to four years. It moves more when interest rates change.',
 'Medium to Long Duration':'Lends for about four to seven years. It can fall when interest rates rise.',
 'Life Cycle':'Starts mostly in shares and moves towards bonds as the year in its name gets closer.',
 'Long Duration':'Lends for many years. It can fall noticeably when interest rates rise.',
 'Corporate Bond':'Lends mostly to companies with the highest credit ratings. It can dip when interest rates rise.',
 'Banking & PSU':'Lends mostly to banks and government-owned companies.',
 'Gilt':'Lends to the government. Very little risk of not being repaid, but it can fall when interest rates rise.',
 'Credit Risk':'Lends to companies with lower credit ratings for higher interest. The risk is that some may not repay.',
 'Dynamic Bond':'Buys bonds, and the manager changes how long it lends for based on where rates may go.',
 'Floater':'Buys bonds whose interest changes with market rates.',
 'Target Maturity':'Buys bonds that end on a set date. Holding until then makes the return easier to predict.',
 'Debt — Other':'Lends money by buying bonds. The scheme document says how long for and to whom.',
 'Debt — Historic Case':'A bond fund that has been wound up. It cannot be bought today.',
 'Index — Nifty 50':'Copies the Nifty 50, India’s 50 leading large companies. No manager picks the shares.',
 'Index — Large Cap':'Copies an index of India’s largest companies. No manager picks the shares.',
 'Index — Next 50':'Copies the Nifty Next 50, the companies just below the Nifty 50. Bumpier than the Nifty 50.',
 'Index — Sensex':'Copies the Sensex, 30 of India’s largest companies. No manager picks the shares.',
 'Index — Mid Cap':'Copies an index of medium-sized companies. No manager steps in during a fall.',
 'Index — Small Cap':'Copies an index of smaller companies. Expect big rises and big falls.',
 'Index — Other':'Copies the index in its name. No manager picks what it holds.',
 'ETF':'Copies an index, and is bought and sold like a share.',
 'Fund of Funds':'Buys other funds instead of buying shares or bonds itself.',
 'International':'Invests outside India, so currency changes also affect the return.',
 'Commodity':'Invests around commodities such as metals and energy. The scheme document says how.',
 'Retirement':'Built for retirement savings, with a lock-in of at least five years or until retirement.',
 'Children':'Built for a child’s future, with a lock-in of at least five years or until they turn 18.',
 'Equity — Other':'Buys shares. The scheme document says which kind.'};
const OWN={122639:'It buys when prices look cheap, holds cash when they do not, and owns some foreign shares.',120828:'This one buys and sells often.',127042:'This one makes a few large bets.',145552:'It follows 100 large US-listed companies, many of them in technology.'};
function plainly(u){
  const c=u.cat, k=c.split(' — ')[1]; let t=PLAIN[c];
  if(/\b(gold|silver)\b/i.test(u.n)&&!/mining|miners|income|debt|equity|multi/i.test(u.n)&&/fund of fund|fof|etf|commodity/i.test(u.n+c)) t='Follows the price of '+(/gold/i.test(u.n)?/silver/i.test(u.n)?'gold and silver':'gold':'silver')+', not shares.';
  else if(c==='ETF'&&/fof|fund of fund/i.test(u.n)) t=PLAIN['Fund of Funds'];
  else if(c==='Equity — Other'&&!/equity|opportunit|share|stock/i.test(u.n)) t='';
  else if(!t&&/^Sectoral/.test(c)) t='Puts almost all its money in one industry'+(k?' ('+k.toLowerCase()+')':'')+', so it depends on how that industry does.';
  else if(!t&&/^Thematic/.test(c)) t='Buys companies that fit one theme'+(k?' ('+(/^[A-Z]{2,}$/.test(k)?k:k.toLowerCase())+')':'')+', so it depends on how that theme does.';
  return (t||'The scheme document says what this one invests in.')+(OWN[u.code]?' '+OWN[u.code]:'');
}

/* ---------- screens ---------- */
const PH='HDFC Flexi Cap 5L\nQuant Small Cap 2L\nAxis Large Cap Regular 3L';
const TRY=[['Mixed funds','HDFC Flexi Cap Dir Growth 8L\nAxis Bluechip Reg Growth 5L\nParag Parikh Flexi Cap Dir Growth 6L\nHDFC Gold ETF FoF 2L\nICICI Pru Balanced Advantage Dir Growth 4L'],
 ['All small caps','sbi small cap 4L\nnippon small cap 3L\nquant small cap 3L\ntata small cap 2L'],
 ['Debt and index funds','HDFC Corporate Bond Dir Growth 10L\nSBI Liquid Dir Growth 6L\nUTI Nifty 50 Index Dir Growth 4L']];
function boxHTML(first){return '<div class="prepbox"><textarea id="ptext" aria-label="What the client holds" placeholder="'+esc(PH)+'">'+esc(PREP.text)+'</textarea>'+
  '<div class="prow"><button class="pbtn" id="pgo">Prepare the call</button><span class="phint">Don’t add the client’s name. Your list is not saved or sent anywhere.</span></div>'+
  (first?'<div class="try">Just looking? See an example: '+TRY.map((t,i)=>'<button data-try="'+i+'">'+t[0].toLowerCase()+'</button>').join(', ').replace(/, (?=[^,]*$)/,' or ')+'.</div>':'')+'</div>'}
function wireBox(root){
  const t=root.querySelector('#ptext'), b=root.querySelector('#pgo'); if(!t) return;
  t.oninput=()=>PREP.text=t.value;
  root.querySelectorAll('[data-try]').forEach(x=>x.onclick=()=>{t.value=TRY[+x.dataset.try][1]; b.click()});
  b.onclick=()=>{PREP.text=t.value; if(!t.value.trim()){t.focus();return}
    PREP.items=readHoldings(t.value); PREP.facts=[]; PREP.brief=PREP.ai=null; PREP.note=readHoldings.left?'Only the first '+MAX+' funds were read. '+readHoldings.left+' more are not in this brief, so run them separately.':''; PREP.msg=PREP.items.length?'':'We could not find any funds in that. Type one fund on each line, like “HDFC Flexi Cap 5L”.'; PREP.state='matched';
    view='prep'; selected=null; document.getElementById('q').value=''; activeChip='All'; renderChips(); renderList(); navOff(); document.getElementById('prep').classList.add('on');
    if(PREP.items.length&&PREP.items.every(i=>i.u)) runPrep(); else {renderPrep(); document.getElementById('detail').scrollTop=0}};
}
async function runPrep(){
  const items=PREP.items.filter(i=>i.u); if(!items.length) return;
  if(!ONLINE){PREP.msg='Live NAV data is not loading, so a brief cannot be prepared yet.';PREP.state='matched';return renderPrep()}
  PREP.state='reading'; PREP.msg='Reading NAV histories…'; renderPrep();
  const mine=PREP.items;
  const F=await buildFacts(items,(d,n)=>{const e=document.getElementById('pstep'); if(e) e.textContent='Read '+d+' of '+n+' NAV histories…'});
  if(PREP.items!==mine) return;
  PREP.facts=F; PREP.brief=rulesBrief(F); PREP.msg=''; PREP.state='done'; renderPrep(); {const r=document.getElementById('raise'); if(r) r.focus({preventScroll:true})}
  if(matchMedia('(max-width:820px)').matches){const r=document.getElementById('raise'); if(r) r.scrollIntoView()}
}
function citeHTML(ids){return '<div class="cite">'+ids.map(id=>{const f=PREP.facts.find(x=>x.id===id); return f?'<button data-f="'+id+'">'+(ids.length>1?esc(f.title):'See the full note')+'</button>':''}).join('')+'</div>'}
function holdHTML(it,i){
  return '<div class="hold">'+(it.u?'<div class="hn">'+esc(it.u.n)+(it.reg?' <i>regular</i>':'')+'<small>'+esc(it.raw)+'</small></div>'
      :'<div class="hn">Which fund did you mean by “'+esc(it.raw)+'”?'+(it.opts.length?'':'<small>We could not find this one. Check the spelling above and try again.</small>')+'</div>'+
       (it.opts.length?'<select data-i="'+i+'" aria-label="Choose the fund"><option value="">Choose the fund</option>'+it.opts.map((u,k)=>'<option value="'+k+'">'+esc(u.n)+'</option>').join('')+'</select>':''))+
    (it.amt?'<div class="ha">'+money(it.amt)+'</div>':it.share?'<div class="ha">'+it.share+'%</div>':'')+
    '<button class="hx" data-x="'+i+'" aria-label="Remove '+esc(it.u?it.u.n:it.raw)+'">Remove</button></div>';
}
/* the question already names the fund */
const bare=x=>{const t=x.a.replace(/^([^:]{3,90}): /,(m,n)=>x.q.indexOf(n.replace(/ \(the fund house\)$/,''))>=0?'':m); return t.charAt(0).toUpperCase()+t.slice(1)};
const sayHTML=x=>'<li><div class="say">'+esc(x.say).replace(/^([^:]{3,90}): (.)/,(m,n,c)=>'<b>'+n+'</b><br>'+c.toUpperCase())+'</div>'+citeHTML(x.cites)+'</li>';
function renderPrep(){
  const el=document.getElementById('detail'), P=PREP, b=P.ai||P.brief, done=b&&(P.state==='done'||P.state==='writing'), keep=el.dataset.v==='prep'?el.scrollTop:0; el.dataset.v='prep';
  let h='<div class="wrap doc sheet"><h1>'+(done?'The call sheet':'Who are you calling next?')+'</h1>'+boxHTML(!P.items.length);
  if(P.items.length){
    const n=P.items.filter(i=>i.u).length, all=n===P.items.length, list='<div class="holds">'+P.items.map(holdHTML).join('')+'</div>';
    h+=done&&all?'<details class="more read"><summary>'+n+' fund'+(n===1?'':'s')+' found. Check '+(n===1?'it is':'they are')+' right</summary><div class="inner">'+list+'</div></details>':'<h2 class="sec">'+(all?'Funds found':(P.items.length-n===1?'One quick question':(P.items.length-n)+' quick questions'))+'</h2>'+list;
    if(P.state==='matched'&&n) h+='<div class="prow"><button class="pbtn" id="prun">'+(all?'Prepare the call':'Go ahead with '+n+' fund'+(n===1?'':'s'))+'</button></div>';
  }
  if(P.note) h+='<div class="note warn" role="alert">'+esc(P.note)+'</div>';
  if(P.msg) h+='<div class="note" style="margin-top:18px" id="pstep" role="status">'+esc(P.msg)+'</div>';
  if(done){
    const mx=mixOf(P.items), g=b.good;
    if(mx) h+='<p class="mix">'+esc(mx.say.charAt(0).toUpperCase()+mx.say.slice(1))+'</p>'+(mx.left.length?'<div class="note warn">Not counted anywhere below: '+esc(mx.left.join(', '))+'.</div>':'');
    h+='<div class="sides"><section><h2 id="raise" tabindex="-1">Raise first</h2>'+(b.first.length?'<ol class="brief">'+b.first.map(sayHTML).join('')+'</ol>':'<p class="none">Nothing needs raising. That is worth telling the client too.</p>')+'</section>'+
      '<section><h2>In their favour</h2>'+(g.show.length?'<ol class="brief">'+g.show.map(sayHTML).join('')+'</ol>':'')+(g.more?'<p class="none">'+g.more+' more in the facts below.</p>':'')+
        (g.none.length?'<p class="none">Nothing stood out for '+esc(g.none.join(', '))+'.</p>':'')+'</section></div>';
    if(b.asks.length) h+='<h2 class="big">They may ask</h2><div class="asks">'+b.asks.map(x=>'<div><div class="qq">“'+esc(x.q)+'”</div><div class="say">'+esc(bare(x))+'</div>'+citeHTML(x.cites)+'</div>').join('')+'</div>';
    h+='<h2 class="big">What each fund is</h2><dl class="what">'+P.items.filter(i=>i.u).map(i=>'<div><dt>'+esc(i.u.n)+'<small>'+esc(cn(i.u.cat))+'</small></dt><dd>'+esc(plainly(i.u))+'</dd></div>').join('')+'</dl>';
    const noDos=P.items.filter(i=>i.u&&!(i.u.dossier&&i.u.dossier.flags)&&!i.u.amcDossier).map(i=>i.u.n);
    h+='<h2 class="big">Before you dial</h2><ul class="bl">'+(P.facts.some(f=>/^(Not|Due|Our)/.test(f.by))?'<li>Some points below are our reading, or are due a recheck. They say so. Confirm those with the fund house.</li>':'')+
      (function(){const g=P.items.filter(i=>i.u&&i.reg), miss=P.items.filter(i=>i.u&&!i.reg&&/\breg(ular)?\b/i.test(i.raw));
        return (g.length?'<li>'+esc(g.map(i=>i.u.n).join(', '))+': figures are for the regular plan, as written.</li>':'')+
          (miss.length?'<li><b>Regular plan prices are not loaded here for '+esc(miss.map(i=>i.u.n).join(', '))+'.</b> The figures are for the direct plan, so the client earned less.</li>':'')+
          (g.length+miss.length<P.items.filter(i=>i.u).length?'<li>'+(g.length||miss.length?'The rest are':'Figures are')+' for direct plans. If the client has a regular plan, type “Regular” after that fund’s name.</li>':'')})()+
      
      (noDos.length?'<li>No written research on '+esc(noDos.join(', '))+' yet. Only the numbers were checked.</li>':'')+
      '<li>Ask when they bought, what the money is for and when they need it. That decides exit load, tax and whether any of this matters.</li></ul>'+
      '<div class="prow noprint">'+(window.FUNDLENS_AI&&!P.ai?'<button class="pbtn" id="pai"'+(P.state==='writing'?' disabled':'')+'>'+(P.state==='writing'?'Thinking…':'Sharpen with AI')+'</button>':'')+
      '<button class="pbtn q" id="pcopy">Copy for my notes</button><button class="pbtn q" id="pprint">Print</button></div>'+
      (window.FUNDLENS_AI?'<div class="phint noprint" style="margin-top:9px">'+(P.ai?'AI chose the order and the questions. Every statement is still one of the facts below, unchanged.':'“Sharpen with AI” sends the facts about these funds to an AI model, never your text or the amounts.')+'</div>':'')+
      '<details class="more" id="factsbox"><summary>All '+P.facts.length+' facts, with sources</summary><div class="inner">'+P.facts.map(f=>'<div class="fx" id="fx-'+f.id+'">'+esc(f.text)+' <span class="phint">'+esc(f.by==='computed'?'Worked out from prices.':f.by==='scheme rule'?'Scheme rule.':f.by)+(f.src?' <a href="'+esc(f.src)+'" target="_blank" rel="noopener">Source</a>':'')+'</span></div>').join('')+'</div></details>'+
      '<p class="phint">Notes for the consultant, not a recommendation to buy or sell. Past performance may or may not be sustained.</p>';
  }
  el.innerHTML=h+'</div>'; el.scrollTop=keep; wireBox(el);
  el.querySelectorAll('select[data-i]').forEach(s=>s.onchange=()=>{const it=P.items[+s.dataset.i]; if(s.value!==''){it.u=it.opts[+s.value]; P.brief=P.ai=null; P.state='matched'; P.items.every(i=>i.u)?runPrep():renderPrep()}});
  el.querySelectorAll('[data-x]').forEach(x=>x.onclick=()=>{P.items=P.items.filter((_,i)=>i!==+x.dataset.x); P.brief=P.ai=null; P.state='matched'; P.msg=''; P.items.length&&P.items.every(i=>i.u)?runPrep():renderPrep()});
  el.querySelectorAll('[data-f]').forEach(c=>c.onclick=()=>{const f=document.getElementById('fx-'+c.dataset.f); el.querySelectorAll('.fx.hit').forEach(z=>z.classList.remove('hit')); f.classList.add('hit'); document.getElementById('factsbox').open=true; f.scrollIntoView({block:'center'})});
  const on=(id,fn)=>{const e=document.getElementById(id); if(e) e.onclick=fn};
  on('prun',runPrep); on('pai',askAI); on('pprint',()=>{document.getElementById('factsbox').open=true; window.print()});
  on('pcopy',async e=>{const mx=mixOf(P.items), t='INTERNAL NOTES, NOT FOR FORWARDING\n\nTHE WHOLE PICTURE\n'+mx.say+(mx.left.length?' Not counted: '+mx.left.join(', ')+'.':'')+'\n\nRAISE FIRST\n'+b.first.map((x,i)=>(i+1)+'. '+x.say).join('\n')+'\n\nIN THEIR FAVOUR\n'+b.good.show.map((x,i)=>(i+1)+'. '+x.say).join('\n')+(b.good.none.length?'\nNothing stood out in favour of '+b.good.none.join(', ')+' in what was checked.':'')+'\n\nTHEY MAY ASK\n'+b.asks.map(x=>'Q: '+x.q+'\nA: '+x.a).join('\n\n')+'\n\nWHAT EACH FUND IS\n'+P.items.filter(i=>i.u).map(i=>i.u.n+': '+plainly(i.u)).join('\n')+'\n\nBEFORE YOU DIAL\n'+[...el.querySelectorAll('.bl li')].map(l=>'- '+l.textContent).join('\n')+'\n\nTalking points for a conversation, not a recommendation to buy or sell. Past performance may or may not be sustained.';
    try{await navigator.clipboard.writeText(t); e.target.textContent='Copied'}catch(_){e.target.textContent='This browser blocked copying'}});
}

/* ---------- home: prep box, then what changed overnight ---------- */
function watchHTML(){
  if(!WATCH) return ''; const d=WATCH.days[0]; if(!d) return '';
  const late=(Date.now()-Date.parse(d.ran))/DAY>2, when=fmtDate(Date.parse(d.ran));
  return '<h2 class="big">Overnight</h2><ul class="watch">'+(d.first?'<li>Tonight’s changes will show here from tomorrow.</li>':d.events.length?d.events.slice(0,6).map(e=>'<li><b>'+esc(e.fund)+'</b> '+esc(e.text)+'</li>').join(''):'<li>All quiet. No sharp moves, new lows, recoveries or missing prices.</li>')+'</ul>'+
    '<p class="phint">'+d.checked+' of '+d.total+' researched funds checked on '+when+(late?'. The nightly check has not run since then':'')+(d.missing&&d.missing.length?'. No prices for '+esc(d.missing.join(', ')):'')+'.</p>';
}
const listBase=renderList;
renderList=function(){
  document.body.classList.toggle('browsing',['browse','category','compare','fund'].indexOf(view)>=0);
  document.body.classList.toggle('listing',['browse','compare'].indexOf(view)>=0&&(view==='compare'||activeChip!=='All'||!!document.getElementById('q').value.trim()));
  listBase();
  document.querySelectorAll('#list .row').forEach(r=>{r.tabIndex=0; r.setAttribute('role','button'); r.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault(); r.click()}}});
};
const homeBase=renderHome;
renderHome=function(){
  const el=document.getElementById('detail');
  if(view==='browse'){homeBase(); el.dataset.v='browse'; return}
  el.innerHTML='<div class="wrap doc sheet"><h1>Who are you calling next?</h1><p class="lede">Type or paste your client’s mutual funds, one on each line. Add the amount if you know it. You’ll get a one-page sheet for the call: what to bring up first, what is going well, and questions they may ask.</p>'+boxHTML(true)+watchHTML()+
    '<p class="phint" style="margin-top:34px">'+UNIVERSE.length.toLocaleString('en-IN')+' funds, '+Object.keys(AMCS).length+' fund houses, one page per call.</p></div>';
  el.scrollTop=0; el.dataset.v='home'; wireBox(el);
};
(async()=>{
  const j=async p=>{try{const r=await fetch(p,{cache:'no-cache'}); return r.ok?await r.json():null}catch(e){return null}};
  const [,rk,w]=await Promise.all([boot(),j('data/ranks.json'),j('data/watch.json')]);
  RANKS=window.FL_RANKS=rk&&rk.funds?rk:null; WATCH=w&&w.days?w:null; render();
})();
window.renderPrep=renderPrep; window.CallPrep={plain:plainly,state:PREP,read:readHoldings,check:checkAI};
})();
