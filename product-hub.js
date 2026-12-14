'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const accounts=['BU1-4','BU1-5','BU1-7'];
const local=t=>new Date(t+25200000).toISOString(), day=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const cash=x=>/^\d{1,9}(?:\.\d{1,2})?$/.test(String(x??''))?Math.round(Number(x)*100):null;
const int=x=>/^\d{1,8}$/.test(String(x??''))?Number(x):null;
const id=x=>typeof x==='string'&&/^\d{6,25}$/.test(x);
const sku=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{0,19}$/.test(x)&&!['constructor','prototype'].includes(x);
const clean=(x,n=80)=>String(x??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
const err=m=>Object.assign(Error(m),{known:true});
const fmt=n=>n==null?'—':(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2});
function calc(p,s,ads){
 const gross=s?.gross??null,orders=s?.orders??null;
 const cost=s?s.cost??(orders===0?0:p.unitCost!==null&&s.qty!==null?p.unitCost*s.qty:null):null;
 const vat=gross===null?null:p.vat?Math.round(gross*7/107):0, shipping=orders===null?null:orders*p.shipping;
 const effective=ads===null?null:p.adVat?Math.round(ads*1.07):ads;
 const pre=[gross,vat,shipping,cost].includes(null)?null:gross-vat-shipping-cost;
 return {gross,orders,cost,vat,shipping,ads,effective,profit:pre===null||effective===null?null:pre-effective,
 roas:gross===null||!ads?null:gross/ads,be:pre>0?gross/pre*(p.adVat?1.07:1):null,cpa:!orders||effective===null?null:Math.round(effective/orders)};
}
function createHub({dir,graph,env=process.env,now=Date.now,logger=console.log}){
 const file=path.join(dir,'product-hub-v1.json'), base=()=>new URL(env.APP_ORIGIN||'https://shopee-aff-ai-ads-production.up.railway.app').origin+'/roas.html';
 let state;
 function read(){
  if(state)return state;
  try{const j=JSON.parse(fs.readFileSync(file,'utf8'));if(j.v!==1||!j.products||!j.sales||!Array.isArray(j.history))throw Error('bad state');return state=j;}
  catch(e){if(e.code!=='ENOENT')throw e;return state={v:1,products:{},sales:{},hourly:true,last:'',history:[]};}
 }
 function update(fn){const next=structuredClone(read());fn(next);fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600});fs.renameSync(file+'.tmp',file);state=next;}
 async function product(b){
  const key=clean(b.sku,24).toLowerCase(),name=clean(b.name,60),unitCost=cash(b.unitCost),shipping=cash(b.shipping);
  if(!sku(key)||!name||!Array.isArray(b.links)||b.links.length>100||shipping===null||(b.unitCost!=null&&unitCost===null))throw err('กรอกชื่อ รหัส ต้นทุน และค่าส่งให้ถูกต้อง');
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
   s.products[key]={sku:key,name,unitCost,shipping,vat:b.vat!==false,adVat:b.adVat===true,links};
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
 const cache=new Map(), pending=new Map();
 async function ads(d){
  const c=cache.get(d);if(c&&now()-c.at<120000)return c;
  if(pending.has(d))return pending.get(d);
  if(pending.size>=3)throw err('กำลังโหลดค่าแอด กรุณาลองอีกครั้ง');
  const get=(p,q)=>graph(p+'?'+new URLSearchParams(q),{},true);
  const job=(async()=>{
   const a=await Promise.all(accounts.map(async label=>{
    try{
     const a=env['TELEGRAM_AD_ACCOUNT_'+label.replace('-','')];if(!id(a))throw Error('scope');
     const m=await get('/act_'+a,{fields:'account_id,currency,timezone_name'});
     if(String(m.account_id)!==a||m.currency!=='THB'||m.timezone_name!=='Asia/Bangkok')throw Error('scope');
     const rows=[],seen=new Set(),cursors=new Set();let cursor='';
     for(let i=0;i<8;i++){
      const j=await get('/act_'+a+'/insights',{level:'campaign',time_range:JSON.stringify({since:d,until:d}),fields:'campaign_id,campaign_name,spend,impressions,account_currency,date_start,date_stop',limit:'200',...(cursor?{after:cursor}:{})});
      if(!Array.isArray(j?.data))throw Error('data');
      for(const x of j.data){
       const spend=cash(x.spend),imp=int(x.impressions);
       if(x.date_start!==d||x.date_stop!==d||x.account_currency!=='THB'||spend===null||imp===null||!id(x.campaign_id)||seen.has(x.campaign_id))throw Error('row');
       seen.add(x.campaign_id);rows.push({key:label+':'+x.campaign_id,account:label,name:clean(x.campaign_name),spend,imp});
      }
      if(!j.paging?.next)return{label,ok:true,rows};
      cursor=j.paging?.cursors?.after;if(typeof cursor!=='string'||!cursor||cursor.length>4096||cursors.has(cursor))throw Error('paging');cursors.add(cursor);
     }throw Error('paging');
    }catch{return{label,ok:false,rows:[]};}
   }));
   const result={at:now(),accounts:a.map(({label,ok,rows})=>({label,ok,hasRows:rows.length>0})),rows:a.flatMap(x=>x.rows)};
   if(cache.size>30)cache.clear();cache.set(d,result);return result;
  })();
  pending.set(d,job);try{return await job;}finally{pending.delete(d);}
 }
 async function report(d){
  if(!day(d)||d>local(now()).slice(0,10))throw err('เลือกวันที่ไม่เกินวันนี้');
  const a=await ads(d),s=read(),by=new Map(a.rows.map(x=>[x.key,x])),status=new Map(a.accounts.map(x=>[x.label,x.ok&&x.hasRows])),claimed=new Set();
  const rows=Object.values(s.products).map(p=>{
   p.links.forEach(x=>claimed.add(x));const matches=p.links.map(x=>by.get(x)).filter(Boolean),partialSpend=matches.length?matches.reduce((t,x)=>t+x.spend,0):null;
   const spend=p.links.length&&p.links.every(x=>status.get(x.split(':')[0]))?(partialSpend??0):null;
   const imp=matches.reduce((t,x)=>t+x.imp,0),input=s.sales[d+'/'+p.sku]??null;
   return {...p,productSettings:{shipping:p.shipping,vat:p.vat,adVat:p.adVat},...calc({...p,...input?.settings},input,spend),input,partialSpend,seen:matches.length,cpm:spend!==null&&imp?Math.round(spend*1000/imp):null};
  });
  return {date:d,at:new Date(a.at).toISOString(),hourly:s.hourly,accounts:a.accounts,rows,
   campaigns:a.rows.map(x=>({...x,mapped:claimed.has(x.key)})).sort((x,y)=>y.spend-x.spend).slice(0,500),history:s.history.filter(x=>x.hour.startsWith(d)).slice(-24)};
 }
 function messages(r,key){
  const rows=r.rows.filter(x=>!key||x.sku===key);
  if(key&&!rows.length)throw err('ไม่พบรหัสสินค้านี้');
  let out='แอดรายสินค้า '+r.date+' · '+local(Date.parse(r.at)).slice(11,16)+' น. (ยอดสะสม)';const parts=[];
  const missing=r.accounts.filter(x=>!x.ok).map(x=>x.label);
  if(missing.length)out+='\nอ่าน Meta ไม่ครบ: '+missing.join(', ');
  if(!rows.length)out+='\nยังไม่มีสินค้าที่ตั้งค่าไว้';
  for(const x of rows){
   const line='\n\n'+x.name+' ['+x.sku+']\nแอด ฿'+fmt(x.ads)+(x.ads===null&&x.partialSpend!==null?' (เจอบางส่วน ฿'+fmt(x.partialSpend)+')':'')+
    ' · ยอดชำระ ฿'+fmt(x.gross)+' · ROAS '+(x.roas===null?'—':x.roas.toFixed(2)+'x')+'\nต้นทุน ฿'+fmt(x.cost)+' · เหลือ ฿'+fmt(x.profit);
   if(out.length+line.length>3450){parts.push(out);out='สรุปรายสินค้า (ต่อ)';}out+=line;
  }
  return [...parts,out+'\n\n— = ข้อมูลยังไม่ครบ\n'+base()];
 }
 let route=null,busy=false,timer=null,retry=0;
 function authorize(owner,send,verified){route={owner,send,verified};if(!timer){timer=setInterval(()=>void tick(),45000);timer.unref();}}
 async function tick(){
  const t=local(now()),h=t.slice(0,13);
  if(busy||!route?.verified()||!/^[1-9]\d{3,19}$/.test(route.owner)||Number(t.slice(14,16))>9||now()<retry)return;
  const receiver=route;busy=true;
  try{
   const s=read();if(!s.hourly||s.last===h||!Object.keys(s.products).length)return;
   const r=await report(t.slice(0,10)),list=messages(r);
   if(route!==receiver||!receiver.verified()||!read().hourly)return;
   update(x=>{x.last=h;x.history=[...x.history,{hour:h,rows:r.rows.map(({name,ads,gross,roas,profit})=>({name,ads,gross,roas,profit}))}].slice(-744);});
   for(const m of list){if(route!==receiver||!receiver.verified())return;await receiver.send(receiver.owner,m);}
   logger('PRODUCT_HUB HOURLY_DELIVERED');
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
    if(a[0])update(s=>{s.hourly=a[0]==='on';});await say(read().hourly?'เปิดรายงานทุกต้นชั่วโมง (เวลาไทย)':'ปิดรายงานทุกชั่วโมงแล้ว');
   }else if(cmd==='/sale'){
    if(a.length<4||a.length>5)throw err('ใช้ /sale รหัสสินค้า ยอดชำระ ออเดอร์ ชิ้น [ต้นทุนรวม]');
    const s=sale({sku:a[0].toLowerCase(),date:today,gross:a[1],orders:a[2],qty:a[3]==='-'?null:a[3],cost:a[4]??null});
    await say('อัปเดตยอดชำระสะสมวันนี้ '+a[0]+' ฿'+fmt(s.gross)+' · '+s.orders+' ออเดอร์ (แทนยอดเดิม)');
   }else{
    if(a.length>2||(day(a[0])&&a.length!==1))throw err('ใช้ /roas [รหัสสินค้า] [YYYY-MM-DD]');
    for(const x of messages(await report(day(a[0])?a[0]:a[1]||today),day(a[0])?null:a[0]?.toLowerCase()))await say(x);
   }
  }catch(e){await say(e.known?e.message:'ระบบยังอ่านข้อมูลไม่สำเร็จ กรุณาลองใหม่');}return true;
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
  app.get('/api/product-hub',safe(q=>report(q.query.date||local(now()).slice(0,10))));
  app.post('/api/product-hub/product',safe(q=>product(q.body||{})));
  app.post('/api/product-hub/sales',safe(q=>sale(q.body||{})));
  app.post('/api/product-hub/meta-preview',safe(q=>previewTest(q.body||{}).then(v=>({text:v.text}))));
  app.post('/api/product-hub/meta-test',safe(q=>sendTest(q.body||{})));
  app.post('/api/product-hub/import',safe(q=>importDaily(q.body?.rows)));
  app.post('/api/product-hub/hourly',safe(q=>{if(typeof q.body?.enabled!=='boolean')throw err('ระบุเปิดหรือปิดรายงาน');update(s=>{s.hourly=q.body.enabled;});return {hourly:read().hourly};}));
 }
 return{mount,telegram,authorize,report,product,sale,tick,importDaily,previewTest,sendTest};
}
module.exports={createHub,calc};
