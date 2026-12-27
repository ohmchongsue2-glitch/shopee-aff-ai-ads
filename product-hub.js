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
// Only from recorded paid sales, never from attributed Meta purchase value.
function profitDigest(r,hour){
 const all=r.rows??[];
 const rows=all.filter(x=>x.input&&Number.isSafeInteger(x.profit)&&Number.isSafeInteger(x.gross));
 if(!rows.length)return '💰 กำไรตามยอดชำระ: ยอดขายหรือต้นทุนยังไม่ครบ';
 const partial=all.some(x=>!rows.includes(x)&&(x.input||x.ads>0||x.partialSpend>0))||r.accounts.some(x=>!x.ok)||r.unmapped?.spend>0;
 const total=(xs,k)=>xs.reduce((n,x)=>n+x[k],0);
 const gross=total(rows,'gross'),profit=total(rows,'profit');
 const money=n=>(n<0?'−':n>0?'+':'')+'฿'+fmt(Math.abs(n));
 const per=(p,g)=>g>0?(100*p/g).toFixed(1)+'%':null;
 const margin=per(profit,gross);
 const prior=previousSlot(hour);
 const saved=(r.history??[]).find(x=>normalizeSlot(x.hour)===prior&&x.metric==='meta-v1');
 const before=rows.map(x=>saved?.rows.find(y=>x.sku===y.sku&&x.mapping===y.mapping&&Number.isSafeInteger(y.gross)&&Number.isSafeInteger(y.profit)));
 let change='ยังเทียบรอบก่อนไม่ได้';
 if(saved?.adSnapshot?.complete!==false&&r.accounts.every(a=>a.ok)&&before.every(Boolean)&&saved.rows.filter(y=>Number.isSafeInteger(y.gross)&&Number.isSafeInteger(y.profit)).length===rows.length){
  const old=total(before,'profit'),diff=profit-old,oldMargin=per(old,total(before,'gross'));
  const ratio=old>0&&profit>=0?' ('+(diff>0?'+':'')+(100*diff/old).toFixed(1)+'%)':'';
  const points=margin!==null&&oldMargin!==null?Number(margin.slice(0,-1))-Number(oldMargin.slice(0,-1)):null;
  change='รอบก่อน '+money(old)+' · '+(diff>0?'เพิ่ม ':diff<0?'ลด ':'คงเดิม ')+money(diff)+ratio+
   (points===null?'':' · มาร์จิ้น '+(points>0?'+':'')+points.toFixed(1)+' จุดเปอร์เซ็นต์');
 }
 return '💰 '+(profit<0?'ขาดทุน ':'กำไร ')+money(profit)+(margin===null?'':' ('+margin+' ของยอดขาย)')+
  (partial?' · เฉพาะสินค้าที่มีข้อมูล':'')+' ก่อนค่าใช้จ่ายประจำ\n'+change;
}
// Keep the count and the spend denominator on the same campaign cohort.
function hourSnapshot(r){
 const rows=r.campaigns.filter(x=>x.spend>0).map(({key,spend,actions})=>({key,spend,actions}));
 return {complete:r.accounts.every(a=>a.ok),spend:r.spendTotal??rows.reduce((n,x)=>n+x.spend,0),
  rows,size:r.spentRows.length};
}
function metricText(title,costLabel,count,spend,partial){
 if(count===null)return title+' — · '+costLabel+' —';
 return title+' '+count+' · '+costLabel+' '+(count>0?'฿'+fmt(Math.round(spend/count)):'—')+(partial?' (เฉพาะแคมที่เทียบได้)':'');
}
function hourlyPerformance(r,hour){
 const cur=hourSnapshot(r);
 const chat=observedActions(cur.rows,conversationType,0),buy=purchaseCost(cur.rows);
 const known=(m)=>!cur.complete||cur.rows.length<cur.size||m.missing>0;
 const lastFull=(r.history??[]).filter(x=>x.hour.startsWith(r.date)&&x.adSnapshot?.complete&&Number.isSafeInteger(x.adSnapshot.spend)).at(-1);
 const lastLine=!cur.complete&&lastFull?'\nล่าสุดที่อ่านครบ '+lastFull.hour.slice(11,16)+' น. · ค่าแอด ฿'+fmt(lastFull.adSnapshot.spend):'';
 const today='สะสมวันนี้ · ค่าแอด '+(cur.complete?'฿'+fmt(cur.spend):cur.spend>0?'฿'+fmt(cur.spend)+' (บางบัญชี)':'— (ยังอ่านไม่ครบ)')+lastLine+
  '\n'+metricText('แชท','ต้นทุนแชท',chat.count,chat.spend,known(chat))+
  '\n'+metricText('ซื้อ Meta','ต้นทุนซื้อ',buy.count,buy.spend,known(buy));
 const previous=previousSlot(hour);
 const prev=(r.history??[]).find(x=>normalizeSlot(x.hour)===previous)?.adSnapshot;
 if(previous.slice(0,10)!==r.date||!prev?.complete)return today+'\n\nรอบนี้: ยังไม่มีข้อมูลรอบก่อนให้เทียบ';
 const prior=new Map(prev.rows.map(x=>[x.key,x]));
 function paired(type){
  const pair=cur.rows.flatMap(x=>{
   const p=prior.get(x.key),n=type?x.actions?.[type]:null,k=type?p?.actions?.[type]:null;
   if(!p||!Number.isSafeInteger(n)||!Number.isSafeInteger(k)||n<k||x.spend<p.spend)return [];
   return [{spend:x.spend-p.spend,count:n-k}];
  });
  return {count:pair.length?pair.reduce((n,x)=>n+x.count,0):null,
   spend:pair.reduce((n,x)=>n+x.spend,0),
   partial:!cur.complete||!prev.complete||pair.length<Math.max(cur.size,prev.size)};
 }
 const dc=paired(conversationType),db=paired(buy.type);
 const spend=cur.complete&&prev.complete&&cur.spend>=prev.spend?'+'+'฿'+fmt(cur.spend-prev.spend):'—';
 return 'รอบนี้เทียบ '+previous.slice(11)+' · ค่าแอด '+spend+
  '\n'+metricText('แชทเพิ่ม','ต้นทุนแชท',dc.count,dc.spend,dc.partial)+
  '\n'+metricText('ซื้อ Meta เพิ่ม','ต้นทุนซื้อ',db.count,db.spend,db.partial)+'\n\n'+today;
}
function hourlyDigest(r,live,already=[],base='',hour=slot(local(Date.parse(r.at)))){
 const sent=new Set(already), status=new Map(live.map(x=>[x.label,x.enabled]));
 const failed=r.accounts.filter(x=>!x.ok||!status.get(x.label)).map(x=>x.label);
 const full=r.accounts.every(a=>a.ok);
 const header='📊 Meta Ads '+r.date+' · '+local(Date.parse(r.at)).slice(11,16)+' น. ไทย';
 const parts=[];
 let text=header,keys=[];
 function append(line,ids=[],section='รายสินค้า'){
  if(text.length+line.length+2>3850){
   parts.push({text,keys});text=header+' · '+section+' (ต่อ)';keys=[];
  }
  text+='\n\n'+line;keys.push(...ids);
 }
 append('1️⃣ รายสินค้า · สะสมวันนี้ ทุกสถานะที่จับคู่ได้\n— = ไม่มีข้อมูลหรือคำนวณไม่ได้ · ต้นทุนต่อผลใช้เฉพาะแคมที่รายงานผล\nกำไรจากยอดจ่ายจริงที่บันทึกและต้นทุนครบ ก่อนค่าใช้จ่ายประจำ'+
  (failed.length?'\nข้อมูลไม่ครบ: '+failed.join(', '):''));
 for(const x of r.rows??[]){
  const spend=x.ads==null?(x.partialSpend>0?'฿'+fmt(x.partialSpend)+' (บางส่วน)':'—'):'฿'+fmt(x.ads);
  const metric=(label,cost,m)=>metricText(label,cost,m?.count??null,m?.spend,x.ads==null||m?.missing>0);
  const profit=x.input&&Number.isSafeInteger(x.profit)&&Number.isSafeInteger(x.gross)?
   'จ่ายจริง ฿'+fmt(x.gross)+' · '+(x.profit<0?'ขาดทุน':'กำไร')+' ฿'+fmt(Math.abs(x.profit)):'กำไร —';
  append('• '+(x.name||x.sku)+' · แอด '+spend+'\n'+metric('แชท','ต้นทุนแชท',x.chats)+'\n'+
   metric('ซื้อ Meta','ต้นทุนซื้อ',x.metaOrders)+'\n'+profit);
 }
 if(r.unmapped?.count)append('ยังไม่จับคู่ '+r.unmapped.count+' แคม · ฿'+fmt(r.unmapped.spend)+(full?'':' (บางบัญชี)'));
 const coverage=full?'ใช้เงิน '+r.spentRows.length+' แคม':r.spentRows.length?'พบ '+r.spentRows.length+' แคมที่ใช้เงินในบัญชีที่อ่านได้':'ยังสรุปจำนวนแคมที่ใช้เงินไม่ได้';
 append('ภาพรวมที่อ่านได้ รวมแคมที่ยังไม่จับคู่ · '+coverage+'\n'+hourlyPerformance(r,hour)+'\n'+profitDigest(r,hour));
 const alerts=[];
 let ongoing=0,missing=0;
 for(const x of r.campaigns){
  if(x.spend<5000||!status.get(x.account)?.has(x.key.split(':')[1]))continue;
  const chats=x.actions?.[conversationType];
  const values=metaTypes.map(k=>x.actions?.[k]).filter(Number.isSafeInteger);
  // A narrower event can be zero while a broader purchase event is positive.
  const buy=values[0]===0&&values.some(n=>n>0)?null:purchaseCost([x]).count;
  const hits=[];
  if(chats===0)hits.push(['zero-chat','0 แชท']);
  if(x.spend>=10000&&buy===0)hits.push(['zero-buy','0 ซื้อ Meta']);
  if(buy>0&&x.spend>10000*buy)hits.push(['high-buy','CPA Meta '+(Math.round(x.spend/buy)===10000?'> ฿100':'฿'+fmt(Math.round(x.spend/buy)))+' ('+buy+' ซื้อ)']);
  if(chats==null||(x.spend>=10000&&buy===null))missing++;
  const fresh=hits.filter(([kind])=>!sent.has(x.key+':'+kind));
  if(!fresh.length){if(hits.length)ongoing++;continue;}
  alerts.push({line:'• '+clean(x.name,62)+' · '+x.account+' · …'+x.key.slice(-9)+'\n  ฿'+fmt(x.spend)+' · '+fresh.map(a=>a[1]).join(' / '),
   ids:fresh.map(([kind])=>x.key+':'+kind)});
 }
 append('2️⃣ แคมเปิดอยู่ · แจ้งเท่านั้น · สะสมวันนี้\n'+(alerts.length?'🚨 เข้าเกณฑ์ใหม่ '+alerts.length+' แคม':'ไม่พบรายการใหม่จากข้อมูลที่อ่านได้')+
  (ongoing?' · ยังเข้าเกณฑ์เดิม '+ongoing+' แคม':'')+
  (missing?'\nข้อมูลแชทหรือซื้อไม่ครบ '+missing+' แคม · ข้อมูลที่ขาดไม่นับเป็น 0':'')+
  (failed.length?'\nตรวจไม่ครบ: '+failed.join(', '):''),[],'เตือนแคม');
 for(const a of alerts)append(a.line,a.ids,'เตือนแคม');
 if(base)append(base,[],'รายละเอียด');
 parts.push({text,keys});return parts;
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
  const local=['scope','data','row','paging'].includes(e?.message)?e.message:null;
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
       if(x.date_start!==d||x.date_stop!==d||x.account_currency!=='THB'||spend===null||imp===null||!id(x.campaign_id)||seen.has(x.campaign_id))throw Error('row');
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
 async function report(d,deadline=0){
  if(!day(d)||d>local(now()).slice(0,10))throw err('เลือกวันที่ไม่เกินวันนี้');
  const a=await ads(d,deadline),s=read(),by=new Map(a.rows.map(x=>[x.key,x])),status=new Map(a.accounts.map(x=>[x.label,x.ok]));
  const products=Object.values(s.products),manual=new Map(products.flatMap(p=>p.links.map(k=>[k,p.sku]))),auto=new Map();
  for(const c of a.rows){
   if(manual.has(c.key))continue;
   const key=namedProduct(c.name);
   if(key&&Object.hasOwn(s.products,key))auto.set(c.key,key);
  }
  const claimed=new Map([...manual,...auto]),namedBy=new Map();
  for(const [k,key] of auto){if(!namedBy.has(key))namedBy.set(key,[]);namedBy.get(key).push(k);}
  const rows=products.map(p=>{
   const autoLinks=namedBy.get(p.sku)??[],effectiveLinks=[...p.links,...autoLinks];
   const matches=effectiveLinks.map(x=>by.get(x)).filter(Boolean),partialSpend=matches.length?matches.reduce((t,x)=>t+x.spend,0):null;
   // A failed account may contain unobserved new matches; never imply these totals are complete.
   const missingAccount=autoProducts.has(p.sku)&&a.accounts.some(x=>!x.ok);
   const spend=!missingAccount&&effectiveLinks.length&&effectiveLinks.every(x=>status.get(x.split(':')[0]))?(partialSpend??0):null;
   const imp=matches.reduce((t,x)=>t+x.imp,0),input=s.sales[d+'/'+p.sku]??null;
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
   const mapping=createHash('sha256').update([...effectiveLinks].sort().join('|')).digest('hex').slice(0,20);
   return {...p,effectiveLinks,autoLinks,offerPrice:offerOf(p),offerBE:offerBreakEven(p),productSettings:{shipping:p.shipping,vat:p.vat,adVat:p.adVat},...calc({...p,...input?.settings},input,spend),input,partialSpend,metaGross,metaPartial,metaMissing,metaCount:known.length,metaRoas,observedRoas,observedSpend,metaType,chats,metaOrders,closeRate,mapping,seen:matches.length,cpm:spend!==null&&imp?Math.round(spend*1000/imp):null};
  });
  return {date:d,at:new Date(a.at).toISOString(),hourly:s.hourly,accounts:a.accounts,rows,
   spendTotal:a.rows.reduce((sum,x)=>sum+x.spend,0),
   spentRows:a.rows.filter(x=>x.spend>0).map(x=>({key:x.key,account:x.account})),
   unmapped:a.rows.filter(x=>!claimed.has(x.key)&&x.spend>0).reduce((t,x)=>({count:t.count+1,spend:t.spend+x.spend}),{count:0,spend:0}),
   campaigns:a.rows.map(x=>{const metric=metaTypes.find(k=>Object.hasOwn(x.meta,k))??null;const metaGross=metric===null?null:x.meta[metric];return {...x,mapped:claimed.has(x.key),mappedSku:claimed.get(x.key)??null,matchSource:manual.has(x.key)?'manual':auto.has(x.key)?'name':null,metaGross,metaRoas:metaGross!==null&&x.spend>0?metaGross/x.spend:null};}).sort((x,y)=>y.spend-x.spend).slice(0,deadline?Infinity:500),history:s.history.filter(x=>x.hour.startsWith(d)).slice(-48)};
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
   const chatCost=chats.count>0?'฿'+fmt(Math.round(chats.spend/chats.count))+(chats.missing?' (เฉพาะแคมที่มีข้อมูล)':''):'—';
   const orderCost=orders.count>0?'฿'+fmt(Math.round(orders.spend/orders.count))+(orders.missing||r.accounts.some(a=>!a.ok)?' (เฉพาะแคมที่มีข้อมูล)':''):'—';
   const close=x.closeRate;
   const closeText=close.chats>0&&close.orders<=close.chats?
    (100*close.orders/close.chats).toFixed(1)+'% ('+close.orders+' ออเดอร์ / '+close.chats+' แชท'+(close.missing?' · เฉพาะแคมที่มีทั้งสองตัวเลข':'')+')':
    close.chats>0?'— (ยอดซื้อ Meta สูงกว่าจำนวนแชท)':'— (ไม่มีข้อมูลที่เทียบกันได้)';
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
   logger('PRODUCT_HUB HOURLY_DELIVERED COMPACT products-v2 '+h+' parts='+list.length+' insights='+r.accounts.filter(a=>a.ok).length+' active='+live.filter(a=>a.enabled).length+' alerts='+list.flatMap(m=>m.keys).length);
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
