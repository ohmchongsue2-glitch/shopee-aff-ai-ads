'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const accounts=['BU1-4','BU1-5','BU1-7'];
const local=t=>new Date(t+25200000).toISOString(), day=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const slot=t=>t.slice(0,13)+(Number(t.slice(14,16))>=30?':30':':00');
const normalizeSlot=h=>typeof h==='string'&&h.length===13?h+':00':h;
const previousSlot=h=>new Date(Date.parse(normalizeSlot(h)+':00Z')-1800000).toISOString().slice(0,16);
const cash=x=>/^\d{1,9}(?:\.\d{1,2})?$/.test(String(x??''))?Math.round(Number(x)*100):null;
const int=x=>/^\d{1,8}$/.test(String(x??''))?Number(x):null;
const id=x=>typeof x==='string'&&/^\d{6,25}$/.test(x);
const sku=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{0,19}$/.test(x)&&!['constructor','prototype'].includes(x);
const clean=(x,n=80)=>String(x??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
const err=m=>Object.assign(Error(m),{known:true});
const fmt=n=>n==null?'—':(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2});
// Explicit campaign links win. Use only specific, unambiguous aliases.
function namedProduct(name){
 const text=String(name??'').normalize('NFC').replace(/[\s\u200b-\u200d\ufeff]+/gu,'');
 const bird=text.includes('นำเข้าตามเทรนด์'),glass=/แก้ว(?:น้ำ)?(?:เก็บ|ก็บ)ความเย็น/u.test(text);
 return bird===glass?null:bird?'bird':'cupglass';
}
// Report-only assignments. Never infer other copies from these titles.
// Require both the observed offer and a single creative Page matching the reference.
const candidates=new Map();
function register(sku,offer,ids){
 for(const id of ids.split(' '))candidates.set('BU1-4:'+id,{sku,offer});
}
register('cup',/^🥣\s*ถ้วยเซรามิกพร้อมฝาปิด คุณอาพูด 2 - look(?: - สำเนา)+$/u,
 '120251162998020420 120251162997990420 120251224132080420 120251224132070420 120251224132060420 120251224132050420 120251224132040420');
register('lamp',/^โคมไฟแขวนโซลาร์เซลล์ \/ เตียจิงฮ้ง ค้าขาย \/ 04(?: - สำเนา)+$/,
 '120251224010560420 120251224010550420 120251224010660420 120251224010580420 120251224010540420');
register('lamp',/^LED ตะเกียง \| เตียจิงฮ้ง ค้าขาย \| ซื้อ 1-1-1 \| กลางวัน-กลางคืน ฿199(?: - สำเนา)*(?: - สำ)?$/,
 '120251162767870420 120251186168490420');
register('bird',/^GTP03 นก 2 ชุด 389 \| โคลนเที่ยงคืน 25 ธ.ค. \| 0[13]$/,
 '120251189610410420 120251189610610420');
register('bird',/^นกหลัก \| กดถามก่อน 01 \| ซื้อ 1-1-1 \| 199\/389 - สำเนา$/,
 '120251224370430420 120251224370380420 120251224370410420');
register('bird',/^นกหลัก \| ซื้อ 1-1-1 \| ฿199 \| ของขวัญ 1:07 \| 26 ธ.ค. - สำเนา$/,
 '120251224274210420 120251224274190420 120251224274200420');
const reference={bird:'120251156858050420',lamp:'120251215838950420'};
const linkHash=links=>createHash('sha256').update([...links].sort().join('|')).digest('hex').slice(0,20);
const autoProducts=new Set(['bird','cupglass']);
const reportLinks=p=>p.effectiveLinks??p.links;
const metaTypes=['omni_purchase','purchase','onsite_conversion.purchase','onsite_conversion.messaging_purchase'];
const conversationType='onsite_conversion.messaging_conversation_started_7d';
function actionCounts(input){
 const out={};
 if(!Array.isArray(input))return out;
 for(const type of [conversationType,...metaTypes]){
  const vals=input.filter(x=>x?.action_type===type);
  if(vals.length===1&&int(vals[0].value)!==null)out[type]=int(vals[0].value);
 }
 return out;
}
function observedActions(rows,type,unavailable){
 const known=type?rows.filter(x=>Object.hasOwn(x.actions,type)):[];
 return {count:known.length?known.reduce((n,x)=>n+x.actions[type],0):null,
  spend:known.reduce((n,x)=>n+x.spend,0),missing:rows.length-known.length+unavailable};
}
// Display-only rates use whole scoped spend and observed counts. Do not feed these into campaign ranking/controls.
function scopedDisplayCost(spend,m){
 return Number.isSafeInteger(spend)&&spend>=0&&m?.count>0?Math.round(spend/m.count):null;
}
function scopedDisplayClose(chats,orders,partial){
 const p=partial||!!chats?.missing||!!orders?.missing;
 const c=chats?.count,n=orders?.count;
 return {chats:c,orders:n,partial:p,pct:c>0&&Number.isSafeInteger(n)&&n>=0&&(n>0||(!partial&&!orders?.missing))?100*n/c:null};
}
// Keep the spend and purchase denominator on the same set of campaigns.
function purchaseCost(rows,fixedType){
 const relevant=rows.filter(x=>x.spend!==null||Object.keys(x.actions??{}).length);
 const matches=(x,k)=>Number.isSafeInteger(x.actions?.[k])&&x.actions[k]>=0&&Number.isSafeInteger(x.spend)&&x.spend>=0;
 const type=fixedType!==undefined?fixedType:
  metaTypes.map(k=>({k,n:relevant.filter(x=>matches(x,k)).length})).sort((a,b)=>b.n-a.n).find(x=>x.n>0)?.k??null;
 const known=type?relevant.filter(x=>matches(x,type)):[];
 const count=known.length?known.reduce((n,x)=>n+x.actions[type],0):null;
 const spend=known.reduce((n,x)=>n+x.spend,0);
 const excludedSpend=relevant.reduce((sum,x)=>sum+(Number.isSafeInteger(x.spend)&&x.spend>=0?x.spend:0),0)-spend;
 return {type,count,spend,excludedSpend,missing:relevant.length-known.length,cpa:count>0?Math.round(spend/count):null};
}
function metaValues(input){
 const out={};
 if(!Array.isArray(input))return out;
 for(const type of metaTypes){
  const v=input.filter(x=>x?.action_type===type);
  if(v.length===1&&cash(v[0].value)!==null)out[type]=cash(v[0].value);
 }
 return out;
}
const pct=(n,p)=>!Number.isFinite(n)||!Number.isFinite(p)||p<=0?null:100*(n/p-1);
const pctLabel=v=>v===null?'🟡 ยังเทียบไม่ได้':Math.abs(v)<0.05?'➖ คงที่ 0%':(v>0?'📈 +':'📉 ')+v.toFixed(1)+'%';
// User-provided first-offer prices (satang); editable per product.
const initialOffer={bird:19900,wig:19900,fan:12900,lamp:19900,cupglass:19900};
const offerOf=p=>Object.hasOwn(p,'offerPrice')?p.offerPrice:(Object.hasOwn(initialOffer,p.sku)?initialOffer[p.sku]:null);
function offerBreakEven(p){
 const gross=offerOf(p);
 if(!gross||p.unitCost==null||!Number.isInteger(p.shipping))return null;
 const pre=gross-(p.vat?Math.round(gross*7/107):0)-p.unitCost-p.shipping;
 return pre>0?Math.ceil(gross/pre*(p.adVat?1.07:1)*100)/100:null;
}
function calc(p,s,ads){
 const gross=s?.gross??null,orders=s?.orders??null;
 const cost=s?s.cost??(orders===0?0:p.unitCost!==null&&s.qty!==null?p.unitCost*s.qty:null):null;
 const vat=gross===null?null:p.vat?Math.round(gross*7/107):0, shipping=orders===null?null:orders*p.shipping;
 const effective=ads===null?null:p.adVat?Math.round(ads*1.07):ads;
 const pre=[gross,vat,shipping,cost].includes(null)?null:gross-vat-shipping-cost;
 return {gross,orders,cost,vat,shipping,ads,effective,profit:pre===null||effective===null?null:pre-effective,
 roas:gross===null||!ads?null:gross/ads,be:pre>0?gross/pre*(p.adVat?1.07:1):null,cpa:!orders||effective===null?null:Math.round(effective/orders)};
}
async function hourlyAdvice(r,live,advise){
 const enabled=new Map(live.map(x=>[x.label,x.enabled]));
 const prior=r.history.findLast(x=>x.metric==='meta-v1');
 const picks=[];
 for(const x of r.rows){
  if(!reportLinks(x).length||!Number.isFinite(x.ads)||x.ads<=0)continue;
  const isOn=reportLinks(x).some(k=>{const [a,id]=k.split(':');return enabled.get(a)?.has(id);});
  if(!isOn)continue;
  const tracked=x.metaRoas??(x.metaPartial!=null?x.metaPartial/x.ads:null);
  const comparable=prior?.rows.find(y=>y.sku===x.sku&&y.mapping===x.mapping);
  const spendChange=pct(x.ads,comparable?.ads);
  const incomplete=x.metaGross==null||x.metaOrders?.missing>0||r.accounts.some(a=>!a.ok);
  const gap=tracked!=null&&x.offerBE?tracked-x.offerBE:null;
  let kind='watch',action='เฝ้าดู',why='';
  if(incomplete){kind='incomplete';why='ยอดซื้อยังไม่ครบ'+(tracked!=null?' · ROAS ที่เห็น '+tracked.toFixed(2)+'×':'');}
  else if(gap!==null&&gap<=-0.1&&(x.metaOrders?.count??0)>=3&&x.ads>=10000){kind='review';action='ทบทวนงบ';why='ROAS '+tracked.toFixed(2)+'× ต่ำกว่าเกณฑ์ '+x.offerBE.toFixed(2)+'×';}
  else if(gap!==null){why='ROAS '+tracked.toFixed(2)+'× เทียบเกณฑ์ '+x.offerBE.toFixed(2)+'×';}
  else {why='ยังไม่มีเกณฑ์คุ้มทุนหรือยอดซื้อพอให้เทียบ';}
  picks.push({name:x.name,action,why,kind,spend:x.ads/100,roas:tracked,breakEven:x.offerBE,spendChange,purchases:x.metaOrders?.count??null});
 }
 if(!picks.length)return {text:'🧭 แนะนำรอบนี้: ยังไม่มีแคมที่เปิดและมีค่าแอดให้ประเมิน',via:'SKIPPED'};
 picks.sort((a,b)=>(b.kind==='review')-(a.kind==='review')||b.spend-a.spend);
 const considered=picks.slice(0,16),defaults=considered.slice(0,3);
 let selected=defaults,via='FALLBACK';
 if(advise){
  try{
   const input=considered.map(({kind,spend,roas,breakEven,spendChange,purchases},i)=>({id:i+1,kind,spend,roas,breakEven,spendChange,purchases}));
   const ids=await advise(input);
   if(!Array.isArray(ids)||ids.length<1||ids.length>3||new Set(ids).size!==ids.length||ids.some(i=>!Number.isInteger(i)||i<1||i>considered.length))throw Error('format');
   selected=ids.map(i=>considered[i-1]);via='AI';
  }catch{}
 }
 return {text:(via==='AI'?'🧭 AI แนะนำรอบนี้':'🧭 สรุปตามเกณฑ์ (AI ไม่พร้อม)')+
   '\n'+selected.map(x=>'• '+x.name+': '+x.action+' ('+x.why+')').join('\n'),via};
}
// Keep the count and the spend denominator on the same campaign cohort.
function hourSnapshot(r){
 const rows=r.campaigns.filter(x=>x.spend>0).map(({key,spend,actions})=>({key,spend,actions}));
 return {complete:r.accounts.every(a=>a.ok),spend:r.spendTotal??rows.reduce((n,x)=>n+x.spend,0),
  rows,size:r.spentRows.length};
}
function compactName(value,n=22){
 const chars=Array.from(clean(value).replace(/[|\/]+/g,' ').replace(/\s+/g,' ').trim());
 return chars.length>n?chars.slice(0,n-6).join('')+'…'+chars.slice(-5).join(''):chars.join('');
}
function hourlyDigest(r,live,already=[],base='',hour=slot(local(Date.parse(r.at)))){
 const sent=new Set(already),status=new Map(live.map(x=>[x.label,x.enabled]));
 const cur=hourSnapshot(r),full=cur.complete;
 const failed=r.accounts.filter(a=>!a.ok||!status.get(a.label)).map(a=>a.label);
 const pool=r.campaigns.filter(x=>x.spend>0&&status.get(x.account)?.has(x.key.split(':')[1]));
 const rows=pool.map(x=>{
  const chats=x.actions?.[conversationType];
  const values=metaTypes.map(k=>x.actions?.[k]).filter(Number.isSafeInteger);
  const buy=values[0]===0&&values.some(n=>n>0)?null:purchaseCost([x]).count;
  const hits=[];
  if(x.spend>=5000&&chats===0)hits.push('zero-chat');
  if(x.spend>=10000&&buy===0)hits.push('zero-buy');
  if(buy>0&&x.spend>10000*buy)hits.push('high-buy');
  return {...x,chats,buy,hits,fresh:hits.map(k=>x.key+':'+k).filter(k=>!sent.has(k))};
 });
 const lines=['Meta Ads · '+r.date+' '+hour.slice(11)+' น. ไทย · แคมเปิด'],keys=[];
 const high=rows.filter(x=>x.hits.includes('high-buy')).sort((a,b)=>Number(!!b.fresh.length)-Number(!!a.fresh.length)||b.spend/b.buy-a.spend/a.buy);
 const cheap=rows.filter(x=>x.buy>0&&x.spend<=8000*x.buy).sort((a,b)=>a.spend/a.buy-b.spend/b.buy);
 const chat=rows.filter(x=>x.chats>0).sort((a,b)=>a.spend/a.chats-b.spend/b.chats);
 const bestChats=chat.slice(0,2);
 const ranked=new Set([...high.slice(0,5),...cheap.slice(0,3)]);
 const extraHigh=high.slice(5).filter(x=>!bestChats.includes(x)).length;
 const zero=rows.filter(x=>x.hits.length&&!x.hits.includes('high-buy')&&!ranked.has(x)&&!bestChats.includes(x))
  .sort((a,b)=>Number(!!b.fresh.length)-Number(!!a.fresh.length)||b.spend-a.spend);
 const suffix=new Map();
 for(const x of rows){
  const k=x.account+'…'+x.key.slice(-6);
  suffix.set(k,(suffix.get(k)||0)+1);
 }
 let shown=0;
 function group(title,items,limit,kind,more=Math.max(0,items.length-limit)){
  if(!items.length)return;
  const selected=items.slice(0,limit);
  lines.push(title+(more?' · อีก '+more+' แคม':''));
  for(const x of selected){
   const tag=x.account+'…'+x.key.slice(-6);
   const label=compactName(x.name)+' '+(suffix.get(tag)>1?x.key:tag);
   const cost=kind==='chat'?x.spend/x.chats:kind==='buy'?x.spend/x.buy:0;
   const info=kind==='zero'?[]:[(kind==='buy'&&cost>10000&&Math.round(cost)===10000?'>฿100':'฿'+fmt(Math.round(cost)))+' · '+(kind==='chat'?x.chats+' แชท':x.buy+' ซื้อ')];
   if(kind==='buy'&&bestChats.includes(x))info.push('💬 ฿'+fmt(Math.round(x.spend/x.chats))+' · '+x.chats+' แชท');
   if(kind==='chat'&&x.hits.includes('high-buy'))info.push('🔴 '+(Math.round(x.spend/x.buy)===10000?'>฿100':'฿'+fmt(Math.round(x.spend/x.buy)))+' · '+x.buy+' ซื้อ');
   if(x.hits.includes('zero-chat'))info.push('0 แชท');
   if(x.hits.includes('zero-buy'))info.push('0 ซื้อ Meta');
   if(x.hits.some(k=>k.startsWith('zero')))info.push('ใช้ ฿'+fmt(x.spend));
   keys.push(...x.fresh);shown++;
   lines.push((x.fresh.length?'🚨 ':'')+label+' · '+info.join(' · '));
  }
 }
 group('🔴 ซื้อ Meta เกิน ฿100',high,5,'buy',extraHigh);
 group('🟢 ซื้อ Meta ไม่เกิน ฿80',cheap,3,'buy');
 const separate=bestChats.filter(x=>!ranked.has(x));
 if(separate.length)group('💬 แชทถูกสุด',separate,2,'chat',Math.max(0,chat.length-2));
 else if(bestChats.length)lines.push('💬 แชทถูกสุดอยู่ด้านบน'+(chat.length>2?' · อีก '+(chat.length-2)+' แคม':''));
 group('⚠️ ถึงเกณฑ์ 0 แชทหรือ 0 ซื้อ',zero,5,'zero');
 const missing=rows.filter(x=>x.chats==null||x.buy==null).length;
 if(!shown)lines.push('ไม่มีรายการเด่นจากข้อมูลที่อ่านได้');
 if(missing)lines.push('ข้อมูลแชทหรือซื้อไม่ครบ '+missing+' แคม');
 if(failed.length)lines.push('อ่านไม่ครบ '+failed.join(', '));
 const prevHour=previousSlot(hour);
 const prev=(r.history??[]).find(x=>normalizeSlot(x.hour)===prevHour&&x.hour.startsWith(r.date))?.adSnapshot;
 const total=full?'฿'+fmt(cur.spend):cur.spend>0?'฿'+fmt(cur.spend)+' บางบัญชี':'— (ยังอ่านไม่ครบ)';
 let change='—';
 if(full&&prev?.complete&&Number.isSafeInteger(prev.spend)){
  const d=cur.spend-prev.spend,sign=d>0?'+':d<0?'−':'';
  change=sign+'฿'+fmt(Math.abs(d))+(prev.spend>0?' ('+sign+(100*Math.abs(d)/prev.spend).toFixed(1)+'%)':'');
 }
 lines.push('','สะสมวันนี้ · ค่าแอด '+total+' · เทียบ '+prevHour.slice(11)+' '+change);
 if(!full){
  const last=(r.history??[]).findLast(x=>x.hour.startsWith(r.date)&&x.adSnapshot?.complete&&Number.isSafeInteger(x.adSnapshot.spend));
  if(last)lines.push('ล่าสุดที่อ่านครบ '+last.hour.slice(11)+' น. · ค่าแอด ฿'+fmt(last.adSnapshot.spend));
 }
 const metric=(title,m,partial)=>{
  const avg=scopedDisplayCost(partial?null:cur.spend,m);
  return title+' '+(m?.count==null||(!m.count&&(partial||m.missing))?'—':m.count+
   (avg!==null?' เฉลี่ย ฿'+fmt(avg):'')+(partial||m.missing?' บางส่วน':''));
 };
 lines.push(metric('แชท',observedActions(cur.rows,conversationType,0),!full)+' · '+metric('ซื้อ Meta',purchaseCost(cur.rows),!full));
 const products=(r.rows??[]).filter(x=>x.ads>0||x.partialSpend>0||x.chats?.count>0||x.metaOrders?.count>0||x.gross>0||x.metaGross>0||x.metaPartial>0)
  .sort((a,b)=>(b.ads??b.partialSpend??0)-(a.ads??a.partialSpend??0));
 const recorded=products.filter(x=>x.input&&Number.isSafeInteger(x.gross));
 const paid=recorded.filter(x=>Number.isSafeInteger(x.profit)&&Number.isSafeInteger(x.ads));
 const sum=k=>paid.reduce((n,x)=>n+x[k],0);
 if(paid.length){
  const profit=sum('profit');
  lines.push('ชำระจริง ฿'+fmt(sum('gross'))+' · '+(profit<0?'ขาดทุน':'กำไร')+' ฿'+fmt(Math.abs(profit))+
   (paid.length<products.length||r.unmapped?.count||!full?' เฉพาะ '+paid.length+' สินค้าที่ครบ':''));
 }else if(recorded.length)lines.push('ชำระจริงที่บันทึก ฿'+fmt(recorded.reduce((n,x)=>n+x.gross,0))+' · กำไร —');
 else lines.push('ชำระจริงและกำไร —');
 const all=[...(r.rows??[])].sort((a,b)=>Number(b.sku==='cup')-Number(a.sku==='cup')||
  (b.ads??b.partialSpend??0)-(a.ads??a.partialSpend??0));
 const perResult=(m,partial,spend)=>{
  if(m?.count==null||(!m.count&&(partial||m.missing)))return '—';
  const avg=scopedDisplayCost(partial?null:spend,m);
  return m.count+(avg!==null?' × ฿'+fmt(avg):' × —')+(partial||m.missing?'*':'');
 };
 const productLines=all.map(x=>{
  const partial=x.ads==null,rate=scopedDisplayClose(x.chats,x.metaOrders,partial);
  const amount=!partial?'฿'+fmt(x.ads):x.partialSpend>0?'฿'+fmt(x.partialSpend)+'*':'—';
  const ratio=rate.pct!==null?rate.pct.toFixed(1)+'%'+(rate.partial?'*':''):'—';
  const paidRate=x.input&&Number.isSafeInteger(x.orders)&&!partial&&x.chats?.count>0&&!x.chats.missing?
   ' · ปิดบิลรวม '+(100*x.orders/x.chats.count).toFixed(1)+'%':'';
  return [compactName(x.name||x.sku,18),amount,perResult(x.chats,partial,x.ads),perResult(x.metaOrders,partial,x.ads),ratio].join(' · ')+paidRate;
 });
 if(productLines.length)lines.push('','สินค้า · แอด · แชท × ต้นทุน · ซื้อ Meta × ต้นทุน · %ซื้อ Meta เทียบแชท');
 if(productLines.some(t=>t.includes('*')))lines.push('* จำนวนที่ Meta รายงานยังไม่ครบ · ต้นทุนคิดจากค่าแอดรวมเมื่ออ่านครบ');
 const tail=[];
 if(r.unmapped)tail.push('ไม่จับคู่ '+(!full&&!r.unmapped.count?'—':r.unmapped.count+' แคม · ฿'+fmt(r.unmapped.spend)+(full?'':' บางบัญชี')));
 const pending=r.campaigns.filter(x=>x.mapped===false&&x.spend>0);
 const tags=new Map();
 for(const x of pending)tags.set(x.key.slice(-9),(tags.get(x.key.slice(-9))??0)+1);
 for(const x of pending){
  const tag=x.account+'…'+x.key.slice(-9);
  tail.push(compactName(x.name,16)+' '+(tags.get(x.key.slice(-9))>1?x.key:tag)+' · '+(x.reason||'ยังไม่ยืนยันสินค้า'));
 }
 const append=(items,unit,reserve=0)=>{
  for(const [i,line] of items.entries()){
   if(lines.join('\n').length+line.length+reserve>3810){lines.push('อีก '+(items.length-i)+' '+unit);break;}
   lines.push(line);
  }
 };
 append(productLines,'สินค้า',tail.length?100:0);
 append(tail,'แคม');
 return [{text:lines.join('\n'),keys}];
}
function createHub({dir,graph,advise=null,env=process.env,now=Date.now,logger=console.log,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const file=path.join(dir,'product-hub-v1.json'), base=()=>new URL(env.APP_ORIGIN||'https://shopee-aff-ai-ads-production.up.railway.app').origin+'/roas.html';
 let state;
 function read(){
  if(state)return state;
  try{const j=JSON.parse(fs.readFileSync(file,'utf8'));if(j.v!==1||!j.products||!j.sales||!Array.isArray(j.history))throw Error('bad state');
   // Apply the confirmed offer to existing saved state once. The next ordinary save
   // persists this marker and preserves any subsequent manual offer edits.
   if(j.products.bird?.sku==='bird'&&j.birdOfferDec15_2026!==true){
    j.products.bird.offerPrice=19900;
    j.birdOfferDec15_2026=true;
   }
   return state=j;}
  catch(e){if(e.code!=='ENOENT')throw e;return state={v:1,products:{},sales:{},hourly:true,last:'',history:[]};}
 }
 function update(fn){const next=structuredClone(read());fn(next);fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600});fs.renameSync(file+'.tmp',file);state=next;}
 async function product(b){
  const key=clean(b.sku,24).toLowerCase(),name=clean(b.name,60),unitCost=cash(b.unitCost),shipping=cash(b.shipping),offerPrice=cash(b.offerPrice);
  if(!sku(key)||!name||!Array.isArray(b.links)||b.links.length>100||shipping===null||(b.unitCost!=null&&unitCost===null)||(b.offerPrice!=null&&!offerPrice))throw err('กรอกชื่อ รหัส ต้นทุน และค่าส่งให้ถูกต้อง');
  const links=[...new Set(b.links)];if(links.some(x=>typeof x!=='string'||!/^BU1-[457]:\d{6,25}$/.test(x)))throw err('ใช้รูปแบบ BU1-4:รหัสแคมเปญ');
  const verified=new Set(Object.values(read().products).flatMap(x=>x.links));
  for(const link of links){
   if(verified.has(link))continue;
   const [label,campaign]=link.split(':'),expected=env['TELEGRAM_AD_ACCOUNT_'+label.replace('-','')];
   if(!id(expected))throw err('ยังไม่พบการเชื่อมบัญชี '+label);
   let m;try{m=await graph('/'+campaign+'?fields=id%2Caccount_id',{},true);}
   catch{throw err('Meta ยังยืนยันรหัสแคมเปญ '+link+' ไม่ได้');}
   if(String(m?.id)!==campaign||String(m?.account_id).replace(/^act_/,'')!==expected)throw err('รหัสแคมเปญไม่ได้อยู่ใน '+label);
  }
  update(s=>{if(!s.products[key]&&Object.keys(s.products).length>=80)throw err('ครบ 80 สินค้าแล้ว');
   if(Object.values(s.products).some(p=>p.sku!==key&&p.links.some(x=>links.includes(x))))throw err('รหัสแคมเปญนี้อยู่ในสินค้าอื่นแล้ว');
   s.products[key]={sku:key,name,unitCost,shipping,vat:b.vat!==false,adVat:b.adVat===true,links,...(Object.hasOwn(b,'offerPrice')?{offerPrice}:Object.hasOwn(s.products[key]??{},'offerPrice')?{offerPrice:s.products[key].offerPrice}:{})};
  });return read().products[key];
 }
 function sale(b){
  if(!day(b.date)||b.date>local(now()).slice(0,10)||!sku(b.sku)||!Object.hasOwn(read().products,b.sku))throw err('ไม่พบสินค้า หรือวันที่ไม่ถูกต้อง');
  const gross=cash(b.gross),orders=int(b.orders),qty=int(b.qty),cost=cash(b.cost);
  if(gross===null||orders===null||(b.qty!=null&&qty===null)||(b.cost!=null&&cost===null)||
     (orders===0&&(gross!==0||qty>0||cost>0))||(orders>0&&(!gross||(qty!==null&&qty<orders))))throw err('กรอกยอดชำระ ออเดอร์ และจำนวนชิ้นให้สอดคล้องกัน');
  update(s=>{if(!s.sales[b.date+'/'+b.sku]&&Object.keys(s.sales).length>=15000)throw err('ข้อมูลสะสมเต็ม');
   const p=s.products[b.sku];s.sales[b.date+'/'+b.sku]={gross,orders,qty,cost,at:new Date(now()).toISOString(),settings:{unitCost:p.unitCost,vat:p.vat,adVat:p.adVat,shipping:p.shipping}};});
  return read().sales[b.date+'/'+b.sku];
 }
 function importDaily(input){
  if(!Array.isArray(input)||!input.length||input.length>250)throw err('เลือกประวัติ 1–250 รายการ');
  let added=0,skipped=0;
  const knownNames=new Map([['นก','bird'],['โมบายนก','bird'],['หัวใจ','heart'],['โมบายหัวใจ','heart'],['ถ้วย','cup'],['ชุดถ้วยเซรามิก','cup']]);
  update(s=>{
   for(const r of input){
    const d=r?.day,name=clean(r?.label,60),gross=cash(r?.revenue),orders=int(r?.paid),cost=cash(r?.cost),shipping=cash(r?.shipping),vat=cash(r?.vat);
    if(!day(d)||d>local(now()).slice(0,10)||!name||gross===null||orders===null||(orders===0&&gross!==0)||(orders>0&&!gross)||
       shipping!==orders*1800||vat===null||(vat!==0&&Math.abs(vat-Math.round(gross*7/107))>1)){skipped++;continue;}
    const exact=Object.values(s.products).find(p=>p.name===name);
    const preferred=knownNames.get(name);
    const fallback='old-'+createHash('sha256').update(name).digest('hex').slice(0,14);
    const key=exact?.sku||preferred||fallback;
    if(s.sales[d+'/'+key]){skipped++;continue;}
    if(Object.keys(s.sales).length>=15000||(!s.products[key]&&Object.keys(s.products).length>=80)){skipped++;continue;}
    if(!s.products[key])s.products[key]={sku:key,name,unitCost:null,shipping:1800,vat:vat!==0,adVat:false,links:[]};
    s.sales[d+'/'+key]={gross,orders,qty:null,cost,at:new Date(now()).toISOString(),
     origin:'report-history',settings:{unitCost:null,vat:vat!==0,adVat:s.products[key].adVat,shipping:1800}};
    added++;
   }
  });return {added,skipped};
 }
 function logMetaReadFailure(stage,label,e){
  const code=Number(e?.meta?.code);
  const local=['scope','data','row','paging','row_date','row_currency','row_spend','row_impressions','row_campaign_id','row_duplicate_campaign'].includes(e?.message)?e.message:null;
  const reason=e?.metaRate?'rate_limit':Number.isSafeInteger(code)&&code>0?'meta_code_'+code:e?.name==='TimeoutError'?'timeout':local||'request_failed';
  logger('PRODUCT_HUB META_READ_FAILED '+stage+' '+label+' '+reason);
 }
 const cache=new Map(), pending=new Map();
 // Retry only failed GETs through the same account guard, within the scheduled window.
 async function readGraph(url,deadline){
  for(let attempt=0;;attempt++){
   try{return await graph(url,{},true);}
   catch(e){
    const code=Number(e.meta?.code),status=Number(e.status),delay=2000*2**attempt;
    const limited=e.metaRate||e.retryAt||e.retryAfter||status===429||[4,17,32,341,613,80000,80004].includes(code);
    const transient=e.transient||[1,2].includes(code)||(!code&&status>=500)||status===408||
     e.name==='TimeoutError'||e.message==='fetch failed'||/^(ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR_SOCKET)$/.test(e.cause?.code||e.code);
    if(!deadline||limited||!transient||attempt>=2||now()+delay>=deadline)throw e;
    logger('PRODUCT_HUB META_READ_RETRY '+(attempt+1));
    await sleep(delay);
    if(now()>=deadline)throw e;
   }
  }
 }
 async function ads(d,deadline){
  const c=cache.get(d);if(c&&now()-c.at<120000&&(!deadline||c.accounts.every(a=>a.ok)))return c;
  if(pending.has(d)){
   const result=await pending.get(d);
   if(!deadline||result.accounts.every(a=>a.ok))return result;
  }
  if(pending.size>=3)throw err('กำลังโหลดค่าแอด กรุณาลองอีกครั้ง');
  const get=(p,q)=>readGraph(p+'?'+new URLSearchParams(q),deadline);
  const job=(async()=>{
   const a=await Promise.all(accounts.map(async label=>{
    try{
     const a=env['TELEGRAM_AD_ACCOUNT_'+label.replace('-','')];if(!id(a))throw Error('scope');
     const m=await get('/act_'+a,{fields:'account_id,currency,timezone_name'});
     if(String(m.account_id)!==a||m.currency!=='THB'||m.timezone_name!=='Asia/Bangkok')throw Error('scope');
     const rows=[],seen=new Set(),cursors=new Set();let cursor='';
     for(let i=0;i<8;i++){
      const j=await get('/act_'+a+'/insights',{level:'campaign',time_range:JSON.stringify({since:d,until:d}),fields:'campaign_id,campaign_name,spend,impressions,account_currency,date_start,date_stop,action_values,actions',use_unified_attribution_setting:'true',limit:'200',...(cursor?{after:cursor}:{})});
      if(!Array.isArray(j?.data))throw Error('data');
      for(const x of j.data){
       const spend=cash(x.spend),imp=int(x.impressions);
       const reason=x.date_start!==d||x.date_stop!==d?'row_date':x.account_currency!=='THB'?'row_currency':spend===null?'row_spend':!id(x.campaign_id)?'row_campaign_id':seen.has(x.campaign_id)?'row_duplicate_campaign':null;
       if(reason)throw Error(reason);
       seen.add(x.campaign_id);rows.push({key:label+':'+x.campaign_id,account:label,name:clean(x.campaign_name),spend,imp,meta:metaValues(x.action_values),actions:actionCounts(x.actions)});
      }
      if(!j.paging?.next)return{label,ok:true,rows};
      cursor=j.paging?.cursors?.after;if(typeof cursor!=='string'||!cursor||cursor.length>4096||cursors.has(cursor))throw Error('paging');cursors.add(cursor);
     }throw Error('paging');
    }catch(e){logMetaReadFailure('insights',label,e);return{label,ok:false,rows:[]};}
   }));
   const result={at:now(),accounts:a.map(({label,ok,rows})=>({label,ok,hasRows:rows.length>0})),rows:a.flatMap(x=>x.rows)};
   if(cache.size>30)cache.clear();cache.set(d,result);return result;
  })();
  pending.set(d,job);try{return await job;}finally{pending.delete(d);}
 }
 let activeCache=null,activePending=null;
 async function currentlyOn(deadline){
  if(activeCache&&now()-activeCache.at<90000&&(!deadline||activeCache.data.every(a=>a.enabled)))return activeCache.data;
  if(activePending){const result=await activePending;if(!deadline||result.every(a=>a.enabled))return result;}
  activePending=Promise.all(accounts.map(async label=>{
   try{
    const a=env['TELEGRAM_AD_ACCOUNT_'+label.replace('-','')];if(!id(a))throw Error('scope');
    const ids=new Set(),cursors=new Set(),enabled=new Set();let cursor='';
    for(let i=0;i<30;i++){
     const q=new URLSearchParams({fields:'id,status',limit:'250',...(cursor?{after:cursor}:{})});
     const j=await readGraph('/act_'+a+'/campaigns?'+q,deadline);
     if(!Array.isArray(j?.data))throw Error('data');
     for(const x of j.data){
      if(!id(x.id)||!['ACTIVE','PAUSED','ARCHIVED','DELETED'].includes(x.status)||ids.has(x.id))throw Error('row');
      ids.add(x.id);if(x.status==='ACTIVE')enabled.add(x.id);
     }
     if(!j.paging?.next)return {label,on:enabled.size,ids,enabled};
     cursor=j.paging?.cursors?.after;if(typeof cursor!=='string'||!cursor||cursor.length>4096||cursors.has(cursor))throw Error('paging');cursors.add(cursor);
    }
    throw Error('paging');
   }catch(e){logMetaReadFailure('active',label,e);return {label,on:null};}
  }));
  try{const data=await activePending;activeCache={at:now(),data};return data;}finally{activePending=null;}
 }
 const proofCache=new Map();
 async function verifyPages(rows,deadline){
  const account=env.TELEGRAM_AD_ACCOUNT_BU14;
  const ids=[...new Set([...rows.map(x=>x.key.split(':')[1]),...Object.values(reference)])].sort();
  const cacheKey=account+':'+ids.join(',');
  const saved=proofCache.get(cacheKey);
  if(saved?.expires>now())return saved.pages;
  const pages=new Map();
  try{
   // One filtered account read via the existing guard. Never accept a partial ad list.
   const q=new URLSearchParams({fields:'campaign_id,creative{effective_object_story_id}',limit:'200',
    filtering:JSON.stringify([{field:'campaign.id',operator:'IN',value:ids}])});
   const result=await readGraph('/act_'+account+'/ads?'+q,deadline);
   if(!Array.isArray(result?.data)||result.paging?.next)throw Error('paging');
   for(const ad of result.data){
    if(!ids.includes(ad.campaign_id))throw Error('scope');
    const page=/^(\d+)_[0-9]+$/.exec(ad.creative?.effective_object_story_id)?.[1]??null;
    if(!pages.has(ad.campaign_id))pages.set(ad.campaign_id,page);
    else if(pages.get(ad.campaign_id)!==page)pages.set(ad.campaign_id,null);
   }
  }catch(e){pages.clear();logMetaReadFailure('creative','BU1-4',e);}
  if(proofCache.size>=8)proofCache.clear();
  proofCache.set(cacheKey,{pages,expires:now()+(pages.size?1800000:120000)});
  return pages;
 }
 async function report(d,deadline=0){
  if(!day(d)||d>local(now()).slice(0,10))throw err('เลือกวันที่ไม่เกินวันนี้');
  const a=await ads(d,deadline),s=read(),by=new Map(a.rows.map(x=>[x.key,x])),status=new Map(a.accounts.map(x=>[x.label,x.ok]));
  const products=Object.values(s.products),manual=new Map(products.flatMap(p=>p.links.map(k=>[k,p.sku]))),auto=new Map();
  const pendingProof=a.rows.filter(c=>candidates.has(c.key)&&!manual.has(c.key));
  const pages=pendingProof.length?await verifyPages(pendingProof,deadline):new Map();
  const reasons=new Map(),verified=new Map(),uncertain=new Set();
  for(const c of a.rows){
   if(manual.has(c.key))continue;
   const spec=candidates.get(c.key);
   if(spec){
    const {sku,offer}=spec;
    const expected=sku==='cup'?'482298738306257':manual.get('BU1-4:'+reference[sku])===sku?pages.get(reference[sku]):null;
    const actual=pages.get(c.key.split(':')[1]);
    if(!offer.test(c.name.replace(/\s+/gu,' '))||!s.products[sku])reasons.set(c.key,'สินค้าไม่ชัด');
    else if(!expected||!actual)reasons.set(c.key,'เพจไม่ครบ');
    else if(actual!==expected)reasons.set(c.key,'เพจต่างกัน');
    else verified.set(c.key,sku);
    if(reasons.has(c.key)&&c.spend>0)uncertain.add(sku);
    continue;
   }
   const key=namedProduct(c.name);
   if(key&&Object.hasOwn(s.products,key))auto.set(c.key,key);
  }
  // Reconcile the incident against the saved Thai slot, never against today's later spend.
  if(deadline&&d==='2026-12-28'&&a.accounts.every(x=>x.ok)){
   const old=s.history.find(h=>h.hour===d+'T08:00');
   const snap=old?.adSnapshot;
   if(snap?.complete&&snap.size===snap.rows.length){
    const historical=new Set(snap.rows.map(x=>x.key));
    const before=new Map([...manual,...[...auto].filter(([k])=>historical.has(k))]);
    const checks=old.rows.every(x=>x.mapping===linkHash([...before].filter(([,sku])=>sku===x.sku).map(([key])=>key)));
    const gap=snap.rows.filter(x=>!before.has(x.key));
    const exact=new Set(gap.map(x=>x.key)).size===candidates.size&&gap.every(x=>candidates.has(x.key))&&gap.reduce((n,x)=>n+x.spend,0)===151721;
    logger('PRODUCT_HUB RECONCILE_0800 links='+checks+' exact='+exact+' confirmed='+gap.filter(x=>verified.has(x.key)).length);
   }
  }
  const claimed=new Map([...manual,...auto,...verified]),namedBy=new Map();
  for(const [k,key] of auto){if(!namedBy.has(key))namedBy.set(key,[]);namedBy.get(key).push(k);}
  const rows=products.map(p=>{
   const autoLinks=namedBy.get(p.sku)??[],verifiedLinks=[...verified].filter(([,sku])=>sku===p.sku).map(([k])=>k);
   const effectiveLinks=[...p.links,...autoLinks,...verifiedLinks];
   const matches=effectiveLinks.map(x=>by.get(x)).filter(Boolean),partialSpend=matches.length?matches.reduce((t,x)=>t+x.spend,0):null;
   // A failed account may contain unobserved new matches; never imply these totals are complete.
   const missingAccount=uncertain.has(p.sku)||(autoProducts.has(p.sku)&&a.accounts.some(x=>!x.ok))||
    (['cup','lamp','bird'].includes(p.sku)&&!status.get('BU1-4'));
   const spend=!missingAccount&&effectiveLinks.length&&effectiveLinks.every(x=>status.get(x.split(':')[0]))?partialSpend:null;
   // Impression coverage affects CPM only, not verified spend or actions.
   const imp=matches.every(x=>x.imp!==null)?matches.reduce((t,x)=>t+x.imp,0):null,input=s.sales[d+'/'+p.sku]??null;
   const active=matches.filter(x=>x.spend>0||x.imp>0||Object.keys(x.meta).length>0||Object.keys(x.actions).length>0);
   const metaType=spend!==null&&active.length?metaTypes.find(k=>active.every(x=>Object.hasOwn(x.meta,k)))??null:null;
   const seenType=metaType||metaTypes.find(k=>active.some(x=>Object.hasOwn(x.meta,k)))||null;
   const known=seenType?active.filter(x=>Object.hasOwn(x.meta,seenType)):[];
   const unavailable=effectiveLinks.filter(x=>!a.accounts.find(ac=>ac.label===x.split(':')[0])?.ok).length;
   const chats=observedActions(active,conversationType,unavailable);
   // Select one purchase event type; overlapping purchase aliases must not be added together.
   const orderType=[...new Set([metaType,...metaTypes].filter(Boolean))].find(k=>active.length&&active.every(x=>Object.hasOwn(x.actions,k)))??(seenType&&active.some(x=>Object.hasOwn(x.actions,seenType))?seenType:metaTypes.find(k=>active.some(x=>Object.hasOwn(x.actions,k))));
   const metaOrders=observedActions(active,orderType,unavailable);
   // Compare purchases and conversation starts for the same campaigns only.
   const comparable=orderType?active.filter(x=>Object.hasOwn(x.actions,conversationType)&&Object.hasOwn(x.actions,orderType)):[];
   const closeRate={chats:comparable.reduce((n,x)=>n+x.actions[conversationType],0),
    orders:comparable.reduce((n,x)=>n+x.actions[orderType],0),missing:active.length-comparable.length+unavailable};
   const metaMissing=active.length-known.length+unavailable;
   const metaPartial=known.length?known.reduce((sum,x)=>sum+x.meta[seenType],0):null;
   const metaGross=metaType?metaPartial:null;
   const metaRoas=metaGross!==null&&spend>0?metaGross/spend:null;
   const observedSpend=known.length?known.reduce((sum,x)=>sum+x.spend,0):null;
   const observedRoas=metaGross===null&&metaPartial!==null&&observedSpend>0?metaPartial/observedSpend:null;
   const mapping=linkHash(effectiveLinks);
   return {...p,effectiveLinks,autoLinks,verifiedLinks,offerPrice:offerOf(p),offerBE:offerBreakEven(p),productSettings:{shipping:p.shipping,vat:p.vat,adVat:p.adVat},...calc({...p,...input?.settings},input,spend),input,partialSpend,metaGross,metaPartial,metaMissing,metaCount:known.length,metaRoas,observedRoas,observedSpend,metaType,chats,metaOrders,closeRate,mapping,seen:matches.length,cpm:spend!==null&&imp?Math.round(spend*1000/imp):null};
  });
  return {date:d,at:new Date(a.at).toISOString(),hourly:s.hourly,accounts:a.accounts,rows,
   spendTotal:a.rows.reduce((sum,x)=>sum+x.spend,0),
   spentRows:a.rows.filter(x=>x.spend>0).map(x=>({key:x.key,account:x.account})),
   unmapped:a.rows.filter(x=>!claimed.has(x.key)&&x.spend>0).reduce((t,x)=>({count:t.count+1,spend:t.spend+x.spend}),{count:0,spend:0}),
   campaigns:a.rows.map(x=>{const metric=metaTypes.find(k=>Object.hasOwn(x.meta,k))??null;const metaGross=metric===null?null:x.meta[metric];return {...x,mapped:claimed.has(x.key),mappedSku:claimed.get(x.key)??null,reason:reasons.get(x.key),matchSource:manual.has(x.key)?'manual':verified.has(x.key)?'verified':auto.has(x.key)?'name':null,metaGross,metaRoas:metaGross!==null&&x.spend>0?metaGross/x.spend:null};}).sort((x,y)=>y.spend-x.spend).slice(0,deadline?Infinity:500),history:s.history.filter(x=>x.hour.startsWith(d)).slice(-48)};
 }
 function messages(r,key,hour=null,live=[]){
  const rows=r.rows.filter(x=>!key||x.sku===key);
  if(key&&!rows.length)throw err('ไม่พบรหัสสินค้านี้');
  let out='Meta Ads รายสินค้า '+r.date+' · '+local(Date.parse(r.at)).slice(11,16)+' น. (สะสมวันนี้)';const parts=[];
  if(live.length){
   const total=live.every(x=>x.on!==null)?live.reduce((n,x)=>n+x.on,0):null;
   out+='\nแคมเปิดอยู่ '+(total===null?'นับรวมยังไม่ครบ':total+' แคม')+
    ' ('+live.map(x=>x.label+' '+(x.on===null?'—':x.on)).join(' · ')+')';
  }
  const liveBy=new Map(live.map(x=>[x.label,x])),dayRows=r.spentRows??[];
  function spending(rows){
   const counts={on:0,off:0,unknown:0};
   for(const c of rows){
    const a=liveBy.get(c.account), id=c.key.split(':')[1];
    if(!a?.ids?.has(id))counts.unknown++;
    else if(a.enabled.has(id))counts.on++;else counts.off++;
   }
   return rows.length+' แคม (เปิด '+counts.on+' · ปิด '+counts.off+(counts.unknown?' · ไม่ทราบ '+counts.unknown:'')+')';
  }
  if(!key)out+='\nแคมที่ใช้เงินในวันที่รายงาน'+(r.accounts.some(x=>!x.ok)?' (ข้อมูลบางบัญชี)':'')+': '+spending(dayRows);
  const missing=r.accounts.filter(x=>!x.ok).map(x=>x.label);
  if(missing.length)out+='\nอ่าน Meta ไม่ครบ: '+missing.join(', ');
  if(!rows.length)out+='\nยังไม่มีสินค้าที่ตั้งค่าไว้';
  const h=hour||slot(local(Date.parse(r.at)));
  const prior=previousSlot(h);
  const prev=r.history.find(x=>normalizeSlot(x.hour)===prior&&x.metric==='meta-v1');
  out+=prev?'\n% เทียบรอบ '+prior.slice(11)+' น.':'\nยังไม่มีรอบชั่วโมงก่อนให้เทียบ';
  for(const x of rows){
   const before=prev?.rows.find(y=>y.sku===x.sku&&y.mapping===x.mapping);
   const spendPct=pct(x.ads,before?.ads),roasPct=before?.metaType===x.metaType?pct(x.metaRoas,before?.metaRoas):null;
   const name='\n\n'+x.name+' ['+x.sku+']';
   const rMain=x.metaRoas??(x.metaPartial!==null&&x.ads>0?x.metaPartial/x.ads:null);
   let margin='';
   if(x.profit!==null){
    margin='\nตามยอดชำระที่บันทึก: '+(x.profit>0?'กำไร ':x.profit<0?'ขาดทุน ':'เท่าทุน ')+
     '฿'+fmt(Math.abs(x.profit))+' ก่อนค่าใช้จ่ายอื่น';
   }
   if(!x.offerBE) margin+='\n🟡 จุดคุ้มทุน: ยังไม่มีราคาโปรหรือต้นทุนที่ใช้คำนวณได้';
   else if(rMain===null)margin+='\n🟡 จุดคุ้มทุน '+x.offerBE.toFixed(2)+'× · ยังประเมินไม่ได้';
   else{
    const delta=rMain-x.offerBE,di=Math.abs(delta)<0.005?'➖ ใกล้จุดคุ้มทุน':delta>0?'🟢 เหนือจุดคุ้มทุน':'🔴 เสี่ยงขาดทุน';
    margin+='\nประมาณการจาก Meta: '+di+' · คุ้มทุน '+x.offerBE.toFixed(2)+'×'+
     (Math.abs(delta)<0.005?'':(' · ห่าง '+(delta>0?'+':'−')+Math.abs(delta).toFixed(2)+'×'))+
     ' (โปร 1 ชิ้น'+(x.metaGross===null?' · ยอดซื้อยังไม่ครบ':'')+')';
   }
   const chats=x.chats, orders=x.metaOrders;
   const coverage=m=>m.count===null?'':m.missing?' (บางแคม · ขาด '+m.missing+' แคม)':'';
   const cpChat=scopedDisplayCost(x.ads,chats),cpBuy=scopedDisplayCost(x.ads,orders);
   const scope=' (ค่าแอดรวม หารด้วยจำนวนที่ Meta รายงาน)';
   const chatCost=cpChat!==null?'฿'+fmt(cpChat)+scope:'—';
   const orderCost=cpBuy!==null?'฿'+fmt(cpBuy)+scope:'—';
   const close=scopedDisplayClose(chats,orders,x.ads==null);
   const closeText=close.pct!==null&&close.orders<=close.chats?
    close.pct.toFixed(1)+'% ('+close.orders+' ซื้อ Meta / '+close.chats+' แชท'+(close.partial?' · ข้อมูลบางส่วน':'')+')':
    close.pct!==null?'— (ยอดซื้อ Meta สูงกว่าจำนวนแชท)':'— (ไม่มีข้อมูลที่เทียบกันได้)';
   const more='\nเริ่มสนทนา '+(chats.count===null?'—':chats.count+' แชท')+coverage(chats)+
    '\nต้นทุนต่อการเริ่มสนทนา '+chatCost+
    '\nออเดอร์ที่ Meta นับ '+(orders.count===null?'—':orders.count+' ออเดอร์')+coverage(orders)+
    '\nค่าแอดต่อออเดอร์ Meta '+orderCost+
    '\nอัตราปิดการขายโดยประมาณ '+closeText;
   const line=!reportLinks(x).length?name+'\nยังไม่ได้จับคู่แคมเปญ':name+
    '\nแอด '+(x.ads===null?'—':'฿'+fmt(x.ads))+' · '+pctLabel(spendPct)+(x.autoLinks?.length?'\nรวมแคมที่จับจากชื่อ '+x.autoLinks.length+' แคม':'')+
    '\n'+(x.metaRoas!==null?'ROAS '+x.metaRoas.toFixed(2)+'× · '+pctLabel(roasPct):
     x.metaPartial!==null&&x.ads>0?'ROAS รวมค่าแอด '+(x.metaPartial/x.ads).toFixed(2)+'× (ยอดซื้อยังไม่ครบ)':'ROAS —')+
    (x.metaGross===null&&x.observedRoas!==null?'\nROAS เฉพาะ '+x.metaCount+' แคม '+x.observedRoas.toFixed(2)+'× (ค่าแอด ฿'+fmt(x.observedSpend)+')':'')+
    (x.metaGross===null&&x.ads!==null&&x.ads>(x.observedSpend??0)?'\nค่าแอดแคมที่ยังไม่มียอดซื้อ ฿'+fmt(x.ads-(x.observedSpend??0)):'')+
    '\nมูลค่าซื้อ Meta '+(x.metaGross!==null?'฿'+fmt(x.metaGross):
     x.metaPartial!==null?'฿'+fmt(x.metaPartial)+' (เฉพาะ '+x.metaCount+' แคม'+(x.metaMissing?' · ขาด '+x.metaMissing+' แคม':' · ยังยืนยันรวมไม่ได้')+')':
     '—'+(x.metaMissing?' (ยังไม่มีข้อมูล '+x.metaMissing+' แคม)':''))+
    more+'\nใช้เงิน '+spending(dayRows.filter(c=>reportLinks(x).includes(c.key)))+margin;
   if(out.length+line.length>3450){parts.push(out);out='Meta Ads รายสินค้า (ต่อ)';}out+=line;
  }
  if(!key&&r.unmapped.count)out+='\n\nแคมเปญมีค่าแอดที่ยังไม่ได้จับคู่ '+r.unmapped.count+' รายการ · ฿'+fmt(r.unmapped.spend);
  return [...parts,out+'\n\n— = ข้อมูลไม่ครบ ไม่ใช่ศูนย์\nยอดซื้อที่ Meta นับ ไม่ใช่ยอดรับเงินจริง\n'+base()];
 }
 let route=null,busy=false,timer=null,retry=0;
 function authorize(owner,send,verified){route={owner,send,verified};if(!timer){timer=setInterval(()=>void tick(),45000);timer.unref();}}
 async function tick(){
  const t=local(now()),h=slot(t);
  if(busy||!route?.verified()||!/^[1-9]\d{3,19}$/.test(route.owner)||Number(t.slice(14,16))%30>9||now()<retry)return;
  const receiver=route;busy=true;
  try{
   const s=read();if(!s.hourly||normalizeSlot(s.last)===h||!Object.keys(s.products).length)return;
   const deadline=Date.parse(h+':00+07:00')+600000;
   const [r,live]=await Promise.all([report(t.slice(0,10),deadline),currentlyOn(deadline)]);
   if(slot(local(now()))!==h)return;
   const list=hourlyDigest(r,live,s.campaignAlerts?.date===r.date?s.campaignAlerts.keys:[],base(),h);
   if(route!==receiver||!receiver.verified()||!read().hourly)return;
   update(x=>{x.last=h;x.history=[...x.history.map(({adSnapshot,...old})=>old.hour.startsWith(r.date)?{...old,adSnapshot}:old),{hour:h,metric:'meta-v1',adSnapshot:hourSnapshot(r),rows:r.rows.map(({sku,name,ads,gross,roas,profit,mapping,metaRoas,metaType})=>({sku,name,ads,gross,roas,profit,mapping,metaRoas,metaType}))}].slice(-1488);});
   for(const m of list){
    if(route!==receiver||!receiver.verified()||!read().hourly)return;
    const result=await receiver.send(receiver.owner,m.text);
    if(!Number.isInteger(result?.message_id))throw Error('delivery');
    if(m.keys.length)update(x=>{
     const old=x.campaignAlerts?.date===r.date?x.campaignAlerts.keys:[];
     x.campaignAlerts={date:r.date,keys:[...new Set([...old,...m.keys])]};
    });
   }
   logger('PRODUCT_HUB HOURLY_DELIVERED COMPACT coverage-v4 '+h+' confirmed='+r.rows.reduce((n,x)=>n+x.verifiedLinks.length,0)+' cup='+r.rows.find(x=>x.sku==='cup')?.verifiedLinks.length+' unmatched='+r.unmapped.count+' products='+r.rows.length+' parts='+list.length+' insights='+r.accounts.filter(a=>a.ok).length+' active='+live.filter(a=>a.enabled).length+' alerts='+list.flatMap(m=>m.keys).length);
  }catch{retry=now()+120000;logger('PRODUCT_HUB HOURLY_TEMPORARY_ERROR');}finally{busy=false;}
 }
 async function telegram({m,send,owner}){
  let [cmd,...a]=String(m.text||'').trim().split(/\s+/);cmd=cmd.toLowerCase();
  if(!['/hub','/roas','/sale','/hourly'].includes(cmd))return false;
  const say=x=>send(owner,x),today=local(now()).slice(0,10);
  try{
   if(cmd==='/hub'){await say(base()+'\n/roas [รหัสสินค้า] [YYYY-MM-DD]\n/sale รหัสสินค้า ยอดชำระ ออเดอร์ ชิ้น [ต้นทุนรวม]\n/hourly on หรือ off');}
   else if(cmd==='/hourly'){
    if(a.length>1||a[0]&&!['on','off'].includes(a[0]))throw err('ใช้ /hourly on หรือ /hourly off');
    if(a[0])update(s=>{s.hourly=a[0]==='on';});await say(read().hourly?'เปิดรายงานทุก 30 นาที (เวลาไทย)':'ปิดรายงานอัตโนมัติแล้ว');
   }else if(cmd==='/sale'){
    if(a.length<4||a.length>5)throw err('ใช้ /sale รหัสสินค้า ยอดชำระ ออเดอร์ ชิ้น [ต้นทุนรวม]');
    const s=sale({sku:a[0].toLowerCase(),date:today,gross:a[1],orders:a[2],qty:a[3]==='-'?null:a[3],cost:a[4]??null});
    await say('อัปเดตยอดชำระสะสมวันนี้ '+a[0]+' ฿'+fmt(s.gross)+' · '+s.orders+' ออเดอร์ (แทนยอดเดิม)');
   }else{
    if(a.length>2||(day(a[0])&&a.length!==1))throw err('ใช้ /roas [รหัสสินค้า] [YYYY-MM-DD]');
    for(const x of messages(await report(day(a[0])?a[0]:a[1]||today),day(a[0])?null:a[0]?.toLowerCase(),null,await currentlyOn()))await say(x);
   }
  }catch(e){await say(e.known?e.message:'ระบบยังอ่านข้อมูลไม่สำเร็จ กรุณาลองใหม่');}return true;
 }

 let lastReportTest=null,reportTestBusy=false;
 async function sendReportTest(){
  if(reportTestBusy||(lastReportTest!==null&&now()-lastReportTest<120000))throw err('เพิ่งส่งเทสต์ไป กรุณารอสองนาทีก่อนส่งอีกครั้ง');
  const receiver=route;
  if(!receiver?.verified()||!/^[1-9]\d{3,19}$/.test(receiver.owner))throw err('บอท Telegram ยังไม่พร้อม');
  reportTestBusy=true;
  try{
   const [r,live]=await Promise.all([report(local(now()).slice(0,10)),currentlyOn()]);
   if(route!==receiver||!receiver.verified())throw err('ตรวจสอบ Telegram ไม่สำเร็จ');
   const parts=hourlyDigest(r,live,[],base()).map(p=>p.text);
   lastReportTest=now();
   for(const p of parts){
    if(route!==receiver||!receiver.verified())throw err('ยังยืนยันว่าข้อความไปครบไม่ได้');
    const j=await receiver.send(receiver.owner,'ทดสอบรายงานจริงนอกเวลา\n'+p);
    if(!Number.isInteger(j?.message_id))throw err('ยังยืนยันว่าข้อความไปครบไม่ได้ กรุณาตรวจในแชทก่อนส่งซ้ำ');
   }
   logger('PRODUCT_HUB FULL_REPORT_TEST_DELIVERED');
   return {sent:true,parts:parts.length};
  }finally{reportTestBusy=false;}
 }
 const attempts=new Map();let sendingTest=false;
 async function previewTest(b){
  if(!sku(b.sku))throw err('เลือกสินค้าก่อน');
  const orders=int(b.orders),qty=int(b.qty),gross=cash(b.gross);
  if(!orders||qty===null||qty<orders||!gross||orders>100000||qty>100000)throw err('กรอกมูลค่าการซื้อจาก Meta จำนวนซื้อ และจำนวนชิ้น');
  const all=await report(b.date),p=all.rows.find(x=>x.sku===b.sku);
  if(!p||p.ads===null||p.ads<=0||p.unitCost===null)throw err('ยังไม่มีค่าแอดหรือต้นทุนครบสำหรับสินค้านี้');
  const config=read().products[b.sku];
  const m=calc(config,{gross,orders,qty,cost:null},p.ads);
  const text=[(b.correction===true?'แก้ไขผลเทสต์จาก Meta · ':'เทสต์รายงานจาก Meta · ')+p.name+' · '+all.date,
   'ค่าแอด ฿'+fmt(m.ads)+' · การซื้อ '+orders+' รายการ',
   'มูลค่าการซื้อตาม Meta ฿'+fmt(gross)+' · ROAS '+m.roas.toFixed(2)+'×',
   'ต้นทุน ฿'+fmt(m.cost)+' (ใช้ '+qty+' ชิ้นในการคำนวณ)',
   'ค่าส่ง ฿'+fmt(m.shipping)+' · VAT ขาย ฿'+fmt(m.vat),
   'เหลือประมาณ ฿'+fmt(m.profit)+' ก่อนค่าธรรมเนียมและของคืน',
   'มูลค่าตาม Meta ไม่ใช่ยอดรับเงินจริง ไม่บันทึกเป็นยอดชำระ'].join('\n');
  return {text,key:[all.date,p.sku,gross,orders,qty,m.ads,m.cost,m.shipping,m.vat,m.effective].join('|')};
 }
 async function sendTest(b){
  if(sendingTest)throw err('กำลังส่งรายการทดสอบ');
  sendingTest=true;
  try{
   const receiver=route;
   if(!receiver?.verified())throw err('บอท Telegram ยังไม่พร้อมรับคำสั่ง');
   const p=await previewTest(b);
   if(route!==receiver||!receiver.verified())throw err('ตรวจสอบ Telegram ไม่สำเร็จ');
   for(const [k,t] of attempts)if(now()-t>300000)attempts.delete(k);
   if(attempts.has(p.key))throw err('มีการส่งตัวเลขชุดนี้แล้วหรือยังรอผล Telegram กรุณาตรวจแชตก่อนส่งซ้ำ');
   attempts.set(p.key,now());
   const j=await receiver.send(receiver.owner,p.text);
   if(!Number.isInteger(j?.message_id))throw err('ยังยืนยันข้อความ Telegram ไม่ได้');
   logger('PRODUCT_HUB MANUAL_META_TEST_DELIVERED');
   return {sent:true};
  }finally{sendingTest=false;}
 }
 function mount(app){
  const safe=fn=>async(q,s)=>{try{s.json(await fn(q));}catch(e){s.status(e.known?400:503).json({error:e.known?e.message:'ระบบรายงานยังไม่พร้อม'});}};
  app.get('/api/product-hub',safe(async q=>{const {history,...rest}=await report(q.query.date||local(now()).slice(0,10));return {...rest,history:history.map(({adSnapshot,...x})=>x)};}));
  app.post('/api/product-hub/product',safe(q=>product(q.body||{})));
  app.post('/api/product-hub/sales',safe(q=>sale(q.body||{})));
  app.post('/api/product-hub/meta-preview',safe(q=>previewTest(q.body||{}).then(v=>({text:v.text}))));
  app.post('/api/product-hub/report-test',safe(()=>sendReportTest()));
  app.post('/api/product-hub/meta-test',safe(q=>sendTest(q.body||{})));
  app.post('/api/product-hub/import',safe(q=>importDaily(q.body?.rows)));
  app.post('/api/product-hub/hourly',safe(q=>{if(typeof q.body?.enabled!=='boolean')throw err('ระบุเปิดหรือปิดรายงาน');update(s=>{s.hourly=q.body.enabled;});return {hourly:read().hourly};}));
 }
 return{mount,telegram,authorize,report,product,sale,tick,importDaily,previewTest,sendTest};
}
module.exports={createHub,calc,hourlyAdvice,purchaseCost,hourlyDigest};
