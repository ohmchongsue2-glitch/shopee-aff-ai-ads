'use strict';
const {randomBytes,createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const {purchaseCost}=require('./product-hub');
const labels=['BU1-4','BU1-5','BU1-7'];
const idOK=x=>typeof x==='string'&&/^\d{6,25}$/.test(x);
const date=(ms,d=0)=>new Date(ms+7*3600000+d*86400000).toISOString().slice(0,10);
const number=x=>/^\d{1,12}(?:\.\d{1,2})?$/.test(String(x??''))?Number(x):null;
const th=x=>new Intl.NumberFormat('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2}).format(x);
const percent=(v,i)=>i>0?Math.round(v*100000/i)/100:null;
const safeName=(x)=>String(x??'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,90);
const isOwner=(message,owner)=>/^[1-9]\d{3,19}$/.test(owner)&&message?.chat?.type==='private'&&
  String(message.chat.id)===owner&&String(message.from?.id)===owner&&message.from.is_bot!==true&&
  !message.forward_origin&&!message.sender_chat&&!message.via_bot;
const productKeys=Object.assign(Object.create(null),{นก:'bird',โมบายนก:'bird',โมบายรูปนก:'bird',หัวใจ:'heart',โมบายหัวใจ:'heart',แก้ว:'cupglass',ถ้วย:'cup',ถ้วยส้ม:'cup',ถ้วยส้มมงคล:'cup',ถ้วยเซรามิก:'cup',ชุดถ้วยเซรามิก:'cup',พัดลม:'fan',วิก:'wig',วิกผม:'wig',โคมไฟ:'lamp',led:'lamp'});
const help=['คำสั่งแอด Meta (เฉพาะแชตส่วนตัว)', '/ads all today  ดูค่าแอดและ CPM', '/ads BU1-4 yesterday  ดูเมื่อวาน',
  '/calc ยอดขาย ออเดอร์ ต้นทุนรวม ค่าแอด  คำนวณกำไรหลัง VAT ขาย 7% และค่าส่ง ฿18/ออเดอร์',
  'พิมพ์ได้เลย: ค่าแอดวันนี้ · เช็กค่าแอด BU1-4 เมื่อวาน · ค่าแอดนก · ROAS แยกสินค้า',
 '/cpm all 200  ดูรายชื่อ CPM เกินเกณฑ์เพื่อเลือกพัก', '/pause BU1-4 เลขแคมเปญ  เตรียมพักตัวเดียว',
  '/resume BU1-4 เลขแคมเปญ  เตรียมเปิดตัวเดียว',
  '/campaigns [สินค้า/บัญชี] [เมื่อวาน]  ระบุสินค้าเพื่อดูแคมที่เปิด เช่น /campaigns ถ้วยส้ม · พิมพ์ 1 ดูรายละเอียด · ถัดไป ดูหน้าต่อไป',
  'พิมพ์ได้เลย: ปิดแอด BU1-4 เลขแคมเปญ · เปิดแอด BU1-4 เลขแคมเปญ',
  'ปิดแคมที่25 — เตรียมพักแคมลำดับ 25 ในรายการล่าสุด ยังไม่พักจนกว่าจะยืนยัน',
  'ยืนยัน รหัส หรือ /confirm รหัส — ครั้งเดียวใน 5 นาที · ยกเลิก หรือ /cancel',
  '/pin  ปักหมุดคู่มือในแชตนี้'].join('\n');
const pinnedGuide=[
 '📌 คู่มือคำสั่งแอด Meta',
 'ค่าแอดถ้วยส้ม / ค่าแอดนก / ค่าแอดหัวใจ — สรุปสินค้า',
 '/roas cup — ROAS ถ้วยส้ม',
 '/ads all today — ค่าแอดและ CPM ทั้ง 3 บัญชี',
 '/campaigns ถ้วยส้ม — แคมถ้วยส้มที่เปิดอยู่ (ใช้ชื่อสินค้าอื่นแทนได้)',
 '/campaigns all — ทุกแคมในรายงาน',
 '1 / 2 / 3 — ดูรายละเอียด · ถัดไป / ก่อนหน้า — เปลี่ยนหน้า',
 'เปิดแอด BU1-4 เลขแคมเปญ',
 'ปิดแอด BU1-4 เลขแคมเปญ',
 'ปิดแคมที่25 — ให้บอททวนชื่อแคมลำดับ 25 ก่อนพัก',
 'แตะ พักแคม / เปิดแคม เพื่อยืนยัน หรือ ยกเลิก · ปุ่มมีอายุ 5 นาที',
 'ใช้ BU1-4 / BU1-5 / BU1-7 · พิมพ์เลขอย่างเดียวไม่เปลี่ยนสถานะแอด',
 '/help — ดูทุกคำสั่ง · /pin — ปักหมุดอีกครั้ง'
].join('\n');
const pinRequestedUntil=Date.parse('2026-12-15T04:50:00Z');

// Plain Thai requests are read-only aliases, never another path to write commands.
function readOnlyAlias(input, ms) {
 const raw=input.normalize('NFKC').trim();
 if(!raw||raw.length>220||raw.startsWith('/')||/[\r\n]/.test(raw))return null;
 let q=raw.toLowerCase().replace(/[?？]+$/,'').trim()
  .replace(/^(?:ช่วย|ขอ)\s*/,'')
  .replace(/^(?:ดู|เช[็้]?ค|เช็ก|สรุป|รายงาน)\s*/,'')
  .replace(/\s*(?:(?:ให้หน่อย|หน่อย|เท่าไหร่|เท่าไร|กี่บาท|ดิ|สิ|ครับ|ค่ะ|คับ)\s*)+$/,'').trim();
 const shortcuts=productKeys;
 const short=q.match(/^(.+?)(?:\s*(วันนี้|เมื่อวาน))?$/);
 if(short&&Object.hasOwn(shortcuts,short[1]))return {text:['/roas',shortcuts[short[1]],date(ms,short[2]==='เมื่อวาน'?-1:0)].join(' '),product:true };
 const metric=/^(ค่า\s*แอด|ค่า\s*โฆษณา|roas|ยอด\s*แอด)(?=$|[\sก-๙])/.exec(q);
 if(!metric)return null;
 q=q.slice(metric[0].length).trim();
 const accountRE=/(^|\s)(bu\s*1\s*-\s*[457]|all|ทุกบัญชี)(?=$|\s|วันนี้|เมื่อวาน|ย้อนหลัง)/g;
 const accounts=[...q.matchAll(accountRE)].map(m=>m[2].replace(/\s/g,'').toUpperCase().replace('ทุกบัญชี','ALL'));
 q=q.replace(accountRE,' ').trim();
 const periods=q.match(/วันนี้|เมื่อวาน|ย้อนหลัง\s*7\s*วัน/g)||[];
 q=q.replace(/วันนี้|เมื่อวาน|ย้อนหลัง\s*7\s*วัน/g,' ').trim();
 if(accounts.length>1||periods.length>1)return null;
 const when=periods[0]==='เมื่อวาน'?'yesterday':periods[0]?.startsWith('ย้อนหลัง')?'7d':'today';
 const allProducts=/^(?:แยก(?:ตาม)?สินค้า|รายสินค้า|ทุกสินค้า|รวมสินค้า|รวมทุกสินค้า)$/.test(q);
 const key=Object.hasOwn(shortcuts,q)?shortcuts[q]:null;
 const wantsProducts=!!key||allProducts||metric[0]==='roas';
 if(wantsProducts){
   if(accounts.length||when==='7d'||(q&&!key&&!allProducts))return null;
   return { text: ['/roas',key,date(ms,when==='yesterday'?-1:0)].filter(Boolean).join(' '), product:true };
 }
 if(q&&q!=='รวม'&&q!=='ทั้งหมด')return null;
 return {text:'/ads '+(accounts[0]||'all')+' '+when,product:false};
}

function createCommands({graph, send, owner, ids, hub=null, pinGuide=null, now=Date.now, code=()=>randomBytes(4).toString('hex'), logger=()=>{}, botId=null}) {
 ids=Object.freeze(Object.fromEntries(labels.map(a=>[a,ids?.[a]])));
 if(!labels.every(a=>idOK(ids[a]))||new Set(Object.values(ids)).size!==3)throw Error('Campaign command account scope invalid');
 let pending=null,listing=null;
 const get=(p)=>graph(p,{},true);
 const params=(p,v)=>p+'?'+new URLSearchParams(v).toString();
 async function paged(p,q,maxPages=8){
   let cursor='', limit=0;const seen=new Set(),all=[];
   while(++limit<=maxPages){
     let result=await get(params(p,{...q,...(cursor?{after:cursor}:{})}));
     if(!Array.isArray(result?.data))throw Error('reports');
     all.push(...result.data);
     if(!result.paging?.next)return all;
     const next=result.paging?.cursors?.after;
     if(typeof next!=='string'||!next||next.length>4096||seen.has(next))break;
     seen.add(next);cursor=next;
   }
   throw Error('paging');
 }
 async function insight(account,day,end,scope){
   const a=ids[account];
   const fields=scope==='campaign'?'campaign_id,campaign_name,spend,impressions,account_currency,date_start,date_stop':'spend,impressions,account_currency,date_start,date_stop';
   const [meta, data]=await Promise.all([
     get(params('/act_'+a,{fields:'account_id,currency,timezone_name'})),
     paged('/act_'+a+'/insights',{level:scope,time_range:JSON.stringify({since:day,until:end}),fields,limit:'200'})
   ]);
   if(String(meta.account_id)!==a||meta.currency!=='THB'||meta.timezone_name!=='Asia/Bangkok')throw Error('account');
   const unique=new Set();
   for(const x of data){
      const impr=x.impressions;
      if(x.account_currency!=='THB'||x.date_start!==day||x.date_stop!==end||number(x.spend)===null||!/^\d{1,12}$/.test(String(impr)))throw Error('bad report');
      if(scope==='campaign'){
        if(!idOK(x.campaign_id)||unique.has(x.campaign_id))throw Error('bad ID');
        unique.add(x.campaign_id);
      }
   }
   if(scope==='account'&&data.length>1)throw Error('multiple');
   return data;
 }
 async function lookup(a,id,force=false){
   if(!idOK(id))throw Error('campaign');
   const x=await get(params('/'+id,{fields:force?'status,id,account_id,name,objective,effective_status':'id,account_id,name,objective,status,effective_status'}));
   if(x.id!==id||String(x.account_id)!==ids[a]||typeof x.objective!=='string'||!x.objective)throw Error('scope');
   return x;
 }
 async function caps(a,limit,today){
   const rows=await insight(a,today,today,'campaign');
   const above=rows.map(x=>({account:a,id:x.campaign_id,name:safeName(x.campaign_name),cpm:percent(Number(x.spend),Number(x.impressions))}))
     .filter(x=>x.cpm!==null&&x.cpm>limit).sort((x,y)=>y.cpm-x.cpm);
   if(above.length>45)throw Error('scope');
   const campaigns=await paged('/act_'+ids[a]+'/campaigns',{fields:'id,status',effective_status:'["ACTIVE"]',limit:'250'});
   const active=new Set(campaigns.filter(x=>x.status==='ACTIVE'&&idOK(x.id)).map(x=>x.id));
   return above.filter(x=>active.has(x.id));
 }
 const say=(s,keyboard)=>send(owner,s,keyboard);
 async function preview(rows, mode, target='PAUSED') {
   if(!rows.length){pending=null;return say('ไม่พบแคมเปญที่ยังเปิดและเกินเกณฑ์ในรายงานนี้');}
   if(rows.length>25){pending=null;return say('พบเกิน 25 รายการ ให้เลือกเช็กทีละบัญชีก่อนพัก');}
   const ref=code(),verb=target==='ACTIVE'?'เปิด':'พัก';
   const job={ref,rows,mode,target,until:now()+300000,messageId:null};
   pending=job;
   const button=!mode&&rows.length===1&&botId!==null;
   const first='ยังไม่ได้'+verb+'แอด ต้องยืนยัน '+rows.length+' แคมเปญ\n'+
    rows.map(x=>x.account+' · '+x.name+' · '+x.id+(x.cpm===null?'':' · CPM ฿'+th(x.cpm))).join('\n');
   const msg=await say(first+(button?'\n\nตรวจชื่อแล้วแตะปุ่มภายใน 5 นาที':'\n\nยืนยันด้วย /confirm '+ref+' ภายใน 5 นาที'),button?
     [[{text:'✅ '+verb+'แคม',callback_data:'act:yes:'+ref},{text:'ยกเลิก',callback_data:'act:no:'+ref}]]:undefined);
   if(button&&pending===job&&Number.isSafeInteger(msg?.message_id)&&String(msg.chat?.id)===owner&&msg.chat?.type==='private')job.messageId=msg.message_id;
   return msg;
 }

 const keywords={bird:'นำเข้า',heart:'หัวใจ',cupglass:'แก้ว',cup:'ถ้วย',lamp:'led',fan:'พัดลม',wig:'วิก'};
 const unit=n=>n==null?'—':'฿'+th(n/100);
 const count=n=>n==null?'—':n.toLocaleString('th-TH');
 const ratio=n=>n==null?'—':n.toFixed(2)+'×';
 const chatCount=x=>x.actions?.['onsite_conversion.messaging_conversation_started_7d']??null;
 const campaignOrderCost=(x,type)=>{const p=purchaseCost([x],type);return 'ออเดอร์ Meta '+count(p.count)+' · ค่าแอด/ออเดอร์ '+unit(p.cpa);};
 const summaryOrderCost=s=>{const p=s.purchase;return 'รวมในรายการ: '+count(p.count)+' ออเดอร์ Meta · ค่าแอด/ออเดอร์ '+unit(p.cpa)+
   (p.missing||s.bad.length||s.truncated?' (เฉพาะแคมที่มีข้อมูลเทียบกันได้)':'')+
   (p.excludedSpend>0?'\nค่าแอดที่ไม่ถูกนำมาคำนวณ: '+unit(p.excludedSpend):'');};
 const nPage=8,life=15*60000;
 const candidateLabel='เจอจากชื่อแคม · ยังไม่รวมในยอดสรุปสินค้า';
 function pageCampaigns(){
   const s=listing,start=s.page*nPage,end=Math.min(start+nPage,s.rows.length);
   const hint=s.bad.length?'\nอ่านไม่สำเร็จ: '+s.bad.join(', '):'';
   return say('📊 แคมเปญ '+s.label+' · '+s.day+' (เวลาไทย)'+(s.onlyOn?'\nเฉพาะแคมที่เปิดอยู่ตอนนี้ · รวมตัวที่ยังไม่มีข้อมูลการใช้เงิน':'')+'\nเรียงตามค่าแอด · '+(start+1)+'–'+end+' จาก '+s.rows.length+
     (s.truncated?' (แสดงจากรายงานสูงสุด 500 แคม)':'')+hint+
     (s.candidates?'\n'+candidateLabel+': '+s.candidates+' แคม':'')+'\n'+summaryOrderCost(s)+'\n\n'+
     s.rows.slice(start,end).map((x,i)=>(start+i+1)+'. '+safeName(x.name)+' ['+x.account+']'+(x.keywordOnly?' · ยังไม่จับคู่':'')+'\nแอด '+unit(x.spend)+' · ซื้อ Meta '+unit(x.metaGross)+' · เริ่มแชท '+count(chatCount(x))+' · ROAS '+ratio(x.metaRoas)+'\n'+campaignOrderCost(x,s.purchase.type)).join('\n\n')+
     '\n\nพิมพ์เลขเพื่อดูรายละเอียด'+(end<s.rows.length?' · ถัดไป':'')+(start?' · ก่อนหน้า':'')+'\n— = ไม่มีข้อมูล ไม่ใช่ 0 · ยอด Meta ไม่ใช่ยอดรับเงินจริง');
 }
 async function sendAllProductCampaigns(s){
   const title='📊 แคมเปิดอยู่: '+s.label+' · '+s.rows.length+' แคม · '+s.day+' (เวลาไทย)';
   const caveats=(s.bad.length?'\nข้อมูลบางส่วนอ่านไม่สำเร็จ: '+s.bad.join(', '):'')+
     (s.candidates?'\n* ยังไม่จับคู่ '+s.candidates+' แคม ไม่รวมในยอดสรุปสินค้า':'');
   const blocks=[];
   let entries=[],len=0;
   for(const [i,x] of s.rows.entries()){
     const row=(i+1)+'. '+safeName(x.name)+' ['+x.account+']'+(x.keywordOnly?' * ยังไม่จับคู่':'')+
       '\nแอด '+unit(x.spend)+' · ซื้อ '+unit(x.metaGross)+' · แชท '+count(chatCount(x))+' · ROAS '+ratio(x.metaRoas)+'\n'+campaignOrderCost(x,s.purchase.type);
     if(entries.length&&len+row.length+2>3150){blocks.push(entries);entries=[];len=0;}
     entries.push(row);len+=row.length+2;
   }
   if(entries.length)blocks.push(entries);
   for(const [i,part] of blocks.entries()){
     const header=title+(blocks.length>1?' · ส่วน '+(i+1)+'/'+blocks.length:'')+(i===0?caveats+'\n'+summaryOrderCost(s):'');
     await say(header+'\n\n'+part.join('\n\n')+'\n\nพิมพ์เลขเพื่อดูรายละเอียด · — คือไม่มีข้อมูล ไม่ใช่ 0 · ยอดซื้อเป็นยอดที่ Meta นับ');
   }
 }
 async function campaignCommand(raw,{liveTest=false}={}){
   const nav=/^(?:(?:แคม(?:เปญ)?|ข้อ)\s*)?([1-9]\d{0,3})$/.exec(raw);
   if(nav||raw==='ถัดไป'||raw==='ก่อนหน้า'){
     if(!listing||listing.until<=now()){const expired=!!listing;listing=null;if(!expired&&nav&&!/^(?:แคม|ข้อ)/.test(raw))return false;await say('ขอรายการแคมเปญใหม่ด้วย /campaigns ก่อนครับ');return true;}
     if(!nav){
       const p=listing.page+(raw==='ถัดไป'?1:-1);
       if(p<0||p*nPage>=listing.rows.length)await say('ไม่มีหน้า'+raw+'แล้ว');
       else{listing.page=p;await pageCampaigns();}
       return true;
     }
     const n=Number(nav[1]),x=listing.rows[n-1];
     if(!x){await say('เลือกเลข 1–'+listing.rows.length+' จากรายการล่าสุด');return true;}
     const chats=chatCount(x),cp=chats>0&&x.spend!==null?x.spend/chats:null;
     await say(n+'. '+safeName(x.name)+'\n'+x.account+' · แคมเปญ ID '+x.key.split(':')[1]+' · '+listing.day+(x.keywordOnly?'\n'+candidateLabel:'')+
       '\nค่าแอด '+unit(x.spend)+'\nมูลค่าซื้อที่ Meta นับ '+unit(x.metaGross)+'\nเริ่มสนทนา '+count(chats)+' แชท · '+unit(cp)+'/แชท\n'+campaignOrderCost(x,listing.purchase.type)+'\nROAS '+ratio(x.metaRoas)+
       '\n\n— = ไม่มีข้อมูล ไม่ใช่ 0 · ไม่ใช่ยอดรับเงินจริง');
     return true;
   }
   const cmd=/^\/campaigns(?:@[A-Za-z0-9_]+)?(?:\s+(.+))?$/i.exec(raw);
   const thai=/^(?:ขอ|ดู|เช็ก|เช็ค|สรุป)?\s*(?:(?:ลาย|ราย)?ละเอียด|รายงาน|รายการ|รายชื่อ|ลิสต์)\s*(?:แต่ละ\s*|ราย\s*|ทุก\s*)?แคม(?:เป[ญน]|แปน)?\s*(.*)$/i.exec(raw);
   const openThai=/^(?:ขอ|ดู|เช็ก|เช็ค|สรุป)?\s*(?:ทุก\s*)?แคม(?:เป[ญน]|แปน)?\s*(?:ที่\s*เปิด(?:อยู่)?\s*)?(?:ของ\s*)?(.+)$/i.exec(raw);
   if(!cmd&&!thai&&(!openThai||!Object.hasOwn(productKeys,openThai[1].trim().replace(/\s*(?:วันนี้|เมื่อวาน)$/,''))))return false;
   listing=null;
   if(!hub?.report){await say('ยังไม่พร้อมอ่านรายงานแคมเปญ');return true;}
   let scope=(cmd?.[1]??thai?.[1]??openThai?.[1]??'').trim().toLowerCase().replace(/^(?:ที่\s*)?เปิด(?:อยู่)?\s*(?:ของ\s*)?/,'').replace(/^ของ\s*/,'');
   const past=/\s*เมื่อวาน$/.test(scope);
   scope=scope.replace(/\s*(?:วันนี้|เมื่อวาน)$/,'').trim();
   if(thai)scope=scope.replace(/(?:\s+|^)(?:โดย\s*)?(?:ใช้|เรียงตาม)?\s*ลำดับ[ \t]*\d+(?:[ \t,]+\d+)*\s*$/i,'').trim()
    .replace(/(?:\s+|^)(?:(?:ยอดใช้เงิน|ค่าแอด|ยอดขาย|ข้อความ|จำนวนแชท|roas)[ \t]*)+$/i,'').trim();
   const acct=labels.includes(scope.toUpperCase())?scope.toUpperCase():null;
   const sku=Object.hasOwn(productKeys,scope)?productKeys[scope]:Object.values(productKeys).includes(scope)?scope:null;
   if(!acct&&!sku&&!['','all','ทั้งหมด','ทุกบัญชี'].includes(scope)){await say('ใช้ /campaigns นก หรือ /campaigns BU1-4 หรือ /campaigns all');return true;}
   if(!liveTest){await say('รับคำสั่งแล้ว กำลังดึง'+(sku?'แคมที่เปิดอยู่':'รายงานแคมเปญ')+'จาก Meta ครับ');logger('TELEGRAM_CAMPAIGNS REPORT_ACK_SENT');}
   const d=date(now(),past?-1:0);
   const activeFor=async account=>{
     try{
       const a=ids[account];
       const data=await paged('/act_'+a+'/campaigns',{fields:'id,name,status,effective_status',effective_status:'["ACTIVE","IN_PROCESS","WITH_ISSUES"]',limit:'250'},12);
       const seen=new Set();
       for(const c of data){
         if(!idOK(c.id)||typeof c.name!=='string'||!['ACTIVE','PAUSED','ARCHIVED','DELETED'].includes(c.status)||seen.has(c.id))throw Error('bad status');
         seen.add(c.id);
       }
       return {account,ok:true,rows:data.filter(c=>c.status==='ACTIVE')};
     }catch{return {account,ok:false,rows:[]};}
   };
   const timeout=(p,alt,ms)=>new Promise(resolve=>{
     const t=setTimeout(()=>resolve(alt),ms);t?.unref?.();
     Promise.resolve(p).then(v=>{clearTimeout(t);resolve(v);},()=>{clearTimeout(t);resolve(alt);});
   });
   const fallbacks={rows:[],campaigns:[],spentRows:[],accounts:labels.map(label=>({label,ok:false}))};
   const [v,live]=await Promise.all([timeout(hub.report(d),fallbacks,22000),sku?Promise.all(labels.map(account=>timeout(activeFor(account),{account,ok:false,rows:[]},22000))):[]]);
   const p=sku?v.rows.find(x=>x.sku===sku):null,links=new Set(p?.effectiveLinks??p?.links??[]);
   const claimed=new Set(v.rows.flatMap(x=>x.effectiveLinks??x.links??[])),kw=sku?keywords[sku]:null;
   const reports=new Map(v.campaigns.map(x=>[x.key,x]));
   const namedMatch=(name,account)=>sku==='cup'
     ? /ถ้วย(?:เซรามิก|ส้ม)/.test(name)||(['BU1-5','BU1-7'].includes(account)&&/^ถ้วย(?:\s*-\s*สำเนา)+$/i.test(name.trim()))
     : !!kw&&name.toLowerCase().includes(kw);
   const candidates=sku?live.flatMap(a=>a.rows.flatMap(c=>{
     const key=a.account+':'+c.id;
     if(!links.has(key)&&(claimed.has(key)||!namedMatch(c.name,a.account)))return [];
     const obs=reports.get(key);
     return [{...obs,key,account:a.account,name:c.name,spend:obs?.spend??null,metaGross:obs?.metaGross??null,metaRoas:obs?.metaRoas??null,keywordOnly:!links.has(key)}];
   })):v.campaigns.filter(x=>(!acct||x.account===acct)&&(x.spend>0||x.metaGross!==null||chatCount(x)!==null));
   const rows=candidates.sort((a,b)=>(b.spend??-1)-(a.spend??-1)||a.key.localeCompare(b.key));
   const bad=[...new Set([...v.accounts.filter(x=>!x.ok&&(!acct||x.label===acct)).map(x=>x.label),...live.filter(x=>!x.ok).map(x=>x.account)])];
   if(!rows.length){await say((liveTest?'รายงานแคมเปญนก · ':'')+(bad.length?'ยังตรวจได้ไม่ครบ ('+bad.join(', ')+') · ':'')+(sku?'ไม่พบแคมเปญของสินค้านี้ที่เปิดอยู่':'ไม่พบแคมเปญที่มีข้อมูลในช่วงนี้'));return true;}
   listing={rows,purchase:purchaseCost(rows),page:0,day:d,onlyOn:!!sku,candidates:rows.filter(x=>x.keywordOnly).length,label:p?.name||scope||'ทุกบัญชี',bad,truncated:!sku&&v.spentRows.length>v.campaigns.filter(x=>x.spend>0).length,until:now()+life};
   if(sku)await sendAllProductCampaigns(listing);else await pageCampaigns();
   if(!liveTest)logger('TELEGRAM_CAMPAIGNS REPORT_RESULT_SENT');return true;
 }
 const run=async function run(m) {
   if(!isOwner(m,owner)||!Number.isInteger(m.date)||Math.abs(now()/1000-m.date)>240) return false;
   let raw=typeof m.text==='string'?m.text.trim():'';
   if(raw.length>220||/[\r\n]/.test(raw))return false;
   try { if(await campaignCommand(raw))return true; }
   catch {await say('ดึงรายงานแคมเปญจาก Meta ไม่สำเร็จ ลองใหม่อีกครั้ง');return true;}
   const colloquial=/^(?:ปิด|พัก)(?:แอด|แคม(?:เปญ)?)?(?:[ \t]+(BU1-[457]|all))?[ \t]*CPM[ \t]*(?:เกิน|>|มากกว่า)[ \t]*([0-9]+(?:\.[0-9]{1,2})?)(?:[ \t]*บาท)?$/i.exec(raw);
   const alias=readOnlyAlias(raw,now());
   const selectedPause=/^(?:ปิด|พัก)\s*(?:แคม(?:เป[ญน]|แปน)?|แอด)\s*(?:ที่\s*|เลข\s*|ข้อ\s*)?([1-9]\d{0,3})$/i.exec(raw.normalize('NFKC'));
   const thaiConfirm=/^ยืนยัน[ \t]+([a-f0-9]{8})$/i.exec(raw);
   if(selectedPause){
     pending=null;
     if(!listing||listing.until<=now()){await say('รายการหมดอายุหรือยังไม่มีรายการ พิมพ์ชื่อสินค้า เช่น แคมนก ก่อน แล้วดูเลขล่าสุด');return true;}
     const row=listing.rows[Number(selectedPause[1])-1];
     const id=row?.key?.split(':')[1];
     if(!row||!ids[row.account]||!idOK(id)){await say('ไม่พบลำดับนี้ในรายการล่าสุด ยังไม่ได้พักแอด');return true;}
     raw='/pause '+row.account+' '+id;
   }else if(thaiConfirm)raw='/confirm '+thaiConfirm[1].toLowerCase();
   else if(raw==='ยืนยัน'){await say('พิมพ์ ยืนยัน ตามด้วยรหัสที่บอทให้ เช่น ยืนยัน abcd1234 ยังไม่ได้เปลี่ยนแอด');return true;}
   else if(raw==='ยกเลิก')raw='/cancel';
   else if(colloquial)raw='/cpm '+(colloquial[1]||'all')+' '+colloquial[2];
   else if (/^(?:เปิด|ปิด|พัก)[ \t]*(?:แอด|โฆษณา|แคม(?:เปญ)?)(?:[ \t]|$)/i.test(raw)) {
     const change=/^(เปิด|ปิด|พัก)\s*(?:แอด|โฆษณา|แคม(?:เปญ)?)[ \t]+(BU1-[457])[ \t]+(\d{6,25})$/i.exec(raw);
     if(!change){await say('ระบุบัญชีและเลขแคมเปญ เช่น เปิดแอด BU1-4 เลขแคมเปญ หรือ ปิดแอด BU1-4 เลขแคมเปญ');return true;}
     raw=(change[1]==='เปิด'?'/resume ':'/pause ')+change[2]+' '+change[3];
   } else if(alias)raw=alias.text;
   else if(/^(?:ปักหมุด|ปักหมุดคำสั่ง|ปักหมุดคู่มือ)$/.test(raw))raw='/pin';
   else if(/^(?:คำนวณ|คำนวน)แอด[ \t]+/.test(raw))raw=raw.replace(/^(?:คำนวณ|คำนวน)แอด[ \t]+/,'/calc ');
   
   if(alias?.product&&!hub){await say('ยังไม่พร้อมอ่านค่าแอดรายสินค้า');return true;}
   const roas=/^\/roas(?:@[A-Za-z0-9_]+)?(?:[ \t]+([^ \t]+))?(.*)$/i.exec(raw);
   const productArg=roas?.[1];
   const normalizedReport=roas?'/roas'+(productArg?' '+(productKeys[productArg.toLowerCase()]??productArg):'')+roas[2]:null;
   if(hub&&await hub.telegram({m:normalizedReport?{...m,text:normalizedReport}:alias?.product?{...m,text:raw}:m,send,owner}))return true;
   const x=/^\/(start|help|ads|calc|cpm|pause|resume|confirm|cancel|pin)(?:@[A-Za-z0-9_]+)?(?:\s+(.+))?$/i.exec(raw);
   if(!x)return false;
   const action=x[1].toLowerCase(),args=(x[2]||'').trim().split(/\s+/).filter(Boolean);
   try{
     if(action==='pin'){
       if(args.length||!pinGuide){await say('ใช้ /pin ในแชตส่วนตัวของบอท');return true;}
       try{await pinGuide();await say('ปักหมุดคู่มือคำสั่งแล้วครับ 📌');}
       catch{await say('Telegram ยังไม่ยืนยันการปักหมุด ลอง /pin อีกครั้ง');}
     } else if(action==='start'||action==='help')await say(help+(hub?'\n/hub เว็บต้นทุน · /roas [รหัสสินค้า] · /hourly on/off':''));
     else if(action==='ads'){
       let a=(args[0]||'all').toUpperCase(),period=(args[1]||'today').toLowerCase();
       if(a==='YESTERDAY'||a==='TODAY'||a==='7D'){period=a.toLowerCase();a='ALL';}
       if((a!=='ALL'&&!ids[a])||!['today','yesterday','7d'].includes(period)||args.length>2){await say(help);return true;}
       const t=now(),since=date(t,period==='yesterday'?-1:period==='7d'?-6:0),until=date(t,period==='yesterday'?-1:0);
       const list=a==='ALL'?Object.keys(ids):[a];
       const vals=await Promise.allSettled(list.map(v=>insight(v,since,until,'account')));
       let spend=0,im=0,known=0;
       const lines=vals.map((y,i)=>{
         if(y.status!=='fulfilled'||!y.value.length)return list[i]+' · ยังไม่มีข้อมูลยืนยัน';
         const a=y.value[0],v=Number(a.spend),n=Number(a.impressions),c=percent(v,n);spend+=v;im+=n;known++;
         return list[i]+' · ฿'+th(v)+' · CPM '+(c===null?'—':'฿'+th(c));
       });
       await say(since+(since!==until?' ถึง '+until:'')+' (เวลาไทย)\n'+lines.join('\n')+
         (known?'\nรวม '+known+'/'+list.length+' บัญชี ฿'+th(spend)+' ก่อน VAT ค่าแอด'+(im?' · CPM รวม ฿'+th(percent(spend,im)):''):''));
     }else if(action==='calc'){
       const [gross,n,cost,spend]=args.map(number);
       if(args.length!==4||args.map(number).some(v=>v===null)||!Number.isSafeInteger(n)||n<1||n>100000){await say('ใช้ /calc ยอดขาย ออเดอร์ ต้นทุนรวม ค่าแอด\nเช่น /calc 6411 16 2750 2200');return true;}
       const vat=gross*7/107, ship=n*18, gain=gross-vat-ship-cost-spend;
       await say('ค่าแอด/ออเดอร์ ฿'+th(spend/n)+'\nVAT ขาย ฿'+th(vat)+' · ค่าส่ง ฿'+th(ship)+'\nเหลือ ฿'+th(gain)+' ก่อนค่าใช้จ่ายอื่น\nใช้ค่าแอดตามต้นทุนจริงที่คุณกรอก');
     }else if(action==='cpm'){
       pending=null;
       const a=(args[0]||'all').toUpperCase(),limit=number(args[1]||'200'),today=date(now());
       if((a!=='ALL'&&!ids[a])||limit===null||limit<1||limit>10000||args.length>2){await say('ใช้ /cpm all 200 หรือ /cpm BU1-4 200');return true;}
       const rows=(await Promise.all((a==='ALL'?Object.keys(ids):[a]).map(q=>caps(q,limit,today)))).flat();
       await preview(rows,{limit,today});
     }else if(action==='pause'||action==='resume'){
       pending=null;
       const a=(args[0]||'').toUpperCase(),id=args[1];
       if(args.length!==2||!ids[a]||!idOK(id)){await say('ใช้ /'+action+' BU1-4 เลขแคมเปญ');return true;}
       const v=await lookup(a,id);
       const target=action==='resume'?'ACTIVE':'PAUSED', expected=target==='ACTIVE'?'PAUSED':'ACTIVE';
       if(v.status!==expected){await say(v.status===target?'แคมเปญอยู่ในสถานะที่ต้องการแล้ว':'สถานะปัจจุบันไม่อนุญาตให้เปลี่ยนผ่านบอท');return true;}
       await preview([{account:a,id,name:safeName(v.name),cpm:null}],null,target);
     }else if(action==='cancel'){
       if(args.length){await say('ใช้ /cancel โดยไม่ต้องใส่รหัส');return true;}
       const had=!!pending;pending=null;
       await say(had?'ยกเลิกรายการรอยืนยันแล้ว ไม่ได้เปลี่ยนแอด':'ไม่มีรายการรอยืนยัน');
     }else if(action==='confirm'){
       if(args.length!==1||!pending||pending.until<=now()||args[0]!==pending.ref){await say('รหัสหมดอายุหรือไม่ตรง ให้สั่งเปิดหรือพักแคมเปญใหม่');return true;}
       const job=pending;pending=null;
       const opening=job.target==='ACTIVE',expected=opening?'PAUSED':'ACTIVE';
       let allowed=new Set(job.rows.map(v=>v.id));
       if(job.mode){
         if(job.mode.today!==date(now())){await say('เปลี่ยนวันแล้ว ให้ดึง CPM ใหม่');return true;}
         const accounts=[...new Set(job.rows.map(r=>r.account))];
         const fresh=(await Promise.all(accounts.map(a=>caps(a,job.mode.limit,job.mode.today)))).flat();
         allowed=new Set(fresh.map(x=>x.id));
       }
       const audit=[];
       for(const row of job.rows){
         let sent=false;
         try{
           if(!allowed.has(row.id)){audit.push(row.id+' · ไม่เข้าเกณฑ์ล่าสุด');continue;}
           const cur=await lookup(row.account,row.id);
           if(cur.status!==expected){audit.push(row.id+' · สถานะเปลี่ยนไปแล้ว ไม่ได้ส่งคำสั่ง');continue;}
           sent=true;
           await graph('/'+row.id,{method:'POST',body:JSON.stringify({status:job.target})},true);
           const after=await lookup(row.account,row.id,true);
           audit.push(row.id+(after.status!==job.target?' · ยังยืนยันสถานะไม่ได้':
             opening?' · เปิดแคมเปญแล้ว ✅'+(after.effective_status==='ACTIVE'?'':' (ยังไม่ยืนยันการนำส่ง)'):' · พักแล้ว ✅'));
         }catch(e){const denied=[10,200].includes(Number(e?.meta?.code));audit.push(row.id+(denied?' · Meta ปฏิเสธสิทธิ์จัดการแอด':sent?' · Meta ไม่ยืนยัน (ตรวจสถานะก่อนลองซ้ำ)':' · อ่านสิทธิ์หรือสถานะไม่ได้ ไม่ได้ส่งคำสั่ง'));if(e?.metaRate)break;}
       }
       await say((opening?'ผลเปิดแคมเปญ · ':'ผลพักแคมเปญ · ')+audit.length+'/'+job.rows.length+' รายการ\n'+audit.join('\n'));
     }
   }catch(e){await say(e?.metaRate?'Meta จำกัดคำขอชั่วคราว จึงหยุดทำรายการต่อ':'ยังอ่านหรือยืนยันข้อมูล Meta ไม่สำเร็จ ไม่ได้เปลี่ยนสถานะจากข้อมูลที่อ่านไม่ได้');}
   return true;
 };
 Object.defineProperty(run,'checkBirdCampaigns',{value:()=>campaignCommand('/campaigns นก',{liveTest:true})});
 Object.defineProperty(run,'onButton',{value:async(query,{answer,remove})=>{
   const pick=/^act:(yes|no):([a-f0-9]{8})$/.exec(query?.data??'');
   const msg=query?.message;
   if(!pick||!botId||String(query?.from?.id)!==owner||query.from.is_bot===true||msg?.chat?.type!=='private'||
      String(msg.chat.id)!==owner||String(msg.from?.id)!==String(botId)||msg.from?.is_bot!==true||
      !Number.isSafeInteger(msg.message_id)||typeof query.id!=='string'||!query.id)return false;
   const matched=()=>!!pending&&pending.until>now()&&pending.messageId===msg.message_id&&pending.ref===pick[2]&&!pending.mode&&pending.rows.length===1;
   if(!matched()){
     await answer(query.id,'ปุ่มหมดอายุหรือมีรายการใหม่แล้ว').catch(()=>{});
     await remove(owner,msg.message_id).catch(()=>{});
     return true;
   }
   await answer(query.id,pick[1]==='yes'?'รับการยืนยันแล้ว':'รับการยกเลิกแล้ว').catch(()=>{});
   if(!matched())return true;
   try{
     await run({text:pick[1]==='yes'?'/confirm '+pick[2]:'/cancel',date:Math.floor(now()/1000),chat:msg.chat,from:query.from});
   }finally{await remove(owner,msg.message_id).catch(()=>{});}
   return true;
 }});
 return run;
}
function installPolling({dir, tgConfig, graph, fetcher=fetch, logger=console.log, env=process.env, hub=null}) {
 if(env.TELEGRAM_COMMANDS_ENABLED!=='true')return;
 const ids=Object.fromEntries(labels.map(a=>[a,env['TELEGRAM_AD_ACCOUNT_'+a.replace('-','')]]));
 if(!labels.every(a=>idOK(ids[a]))||new Set(Object.values(ids)).size!==3){logger('TELEGRAM_CAMPAIGNS ACCOUNT_SCOPE_UNCONFIGURED');return;}
 const file=path.join(dir,'telegram-campaign-offset.json');
 const pinFile=path.join(dir,'telegram-campaign-guide.json');
 let pinInitAttempted=false,liveBirdCheckAttempted=false;
 function readPin(key){
   try{const j=JSON.parse(fs.readFileSync(pinFile,'utf8'));return j.key===key&&Number.isSafeInteger(j.id)&&j.id>0?j:null;}
   catch(e){if(e.code==='ENOENT')return null;throw e;}
 }
 function savePin(j){
   fs.mkdirSync(dir,{recursive:true,mode:0o700});
   const tmp=pinFile+'.tmp';
   fs.writeFileSync(tmp,JSON.stringify(j),{mode:0o600});
   fs.renameSync(tmp,pinFile);
 }
 let stop=false, fingerprint='',runner=null,offset=0;
 const hash=(t)=>createHash('sha256').update(t).digest('hex');
 async function api(token,method,data={}){
   const r=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify(data),signal:AbortSignal.timeout(method==='getUpdates'?22000:14000)});
   const j=await r.json();
   if(!r.ok||!j.ok)throw Object.assign(Error('Telegram API failed'),{code:j.error_code||r.status,notModified:j.error_code===400&&/message is not modified/i.test(String(j.description||''))});
   return j.result;
 }
 function readOffset(){
   try{const j=JSON.parse(fs.readFileSync(file,'utf8'));return j.key===fingerprint&&Number.isSafeInteger(j.offset)&&j.offset>=0?j.offset:0;}
   catch(e){if(e.code==='ENOENT')return 0;throw e;}
 }
 function saveOffset(v){
   fs.mkdirSync(dir,{recursive:true,mode:0o700});
   const tmp=file+'.tmp';
   fs.writeFileSync(tmp,JSON.stringify({key:fingerprint,offset:v}),{mode:0o600});
   fs.renameSync(tmp,file);offset=v;
 }
 let logged=null;
 const note=(x)=>{if(logged!==x){logger('TELEGRAM_CAMPAIGNS '+x);logged=x;}};
 async function loop(){
   let delay=1000;
   try{
     const c=tgConfig(),owner=String(c.chat||'');
     if(!/^[1-9]\d{3,19}$/.test(owner)||!/^\d+:[\w-]+$/.test(c.token||'')){note('PRIVATE_OWNER_UNCONFIGURED');delay=30000;return;}
     const f=hash(c.token+'|'+owner);
     if(fingerprint!==f||!runner){
       const info=await api(c.token,'getWebhookInfo');
       if(info.url){note('EXISTING_WEBHOOK_LEFT_UNCHANGED');delay=60000;return;}
       const chat=await api(c.token,'getChat',{chat_id:owner});
       if(chat.type!=='private'||String(chat.id)!==owner){note('PRIVATE_OWNER_NOT_VERIFIED');delay=60000;return;}
       const bot=await api(c.token,'getMe');
       fingerprint=f;offset=readOffset();
       const send=(chat_id,text,keyboard)=>api(c.token,'sendMessage',{chat_id,text:String(text).slice(0,3900),link_preview_options:{is_disabled:true},...(keyboard?{reply_markup:{inline_keyboard:keyboard}}:{})});
       const pinGuide=async()=>{
         if(hash(tgConfig().token+'|'+String(tgConfig().chat||''))!==f)throw Error('Telegram owner changed');
         let record=readPin(f);
         if(!record){
           const m=await api(c.token,'sendMessage',{chat_id:owner,text:pinnedGuide,disable_notification:true});
           if(m?.chat?.type!=='private'||String(m.chat.id)!==owner||!Number.isSafeInteger(m?.message_id)||m.message_id<=0)throw Error('Telegram did not confirm delivery');
           record={key:f,id:m.message_id,pinned:false};
           savePin(record);
         }
         const version=hash(pinnedGuide);
         if(record.pinned&&record.version!==version){
           try{await api(c.token,'editMessageText',{chat_id:owner,message_id:record.id,text:pinnedGuide,link_preview_options:{is_disabled:true}});}
           catch(e){if(!e.notModified)throw e;}
           savePin({...record,version});
           logger('TELEGRAM_CAMPAIGNS COMPACT_GUIDE_EDITED');
           // The edited message is already pinned. Explicit /pin must still ensure it is pinned.
         }
         if(await api(c.token,'pinChatMessage',{chat_id:owner,message_id:record.id,disable_notification:true})!==true)throw Error('Telegram did not confirm pin');
         savePin({...record,pinned:true,version});
         logger('TELEGRAM_CAMPAIGNS GUIDE_PINNED');
       };
       runner=createCommands({graph,owner,ids,send,hub,pinGuide,logger,botId:bot.id});
       if(hub)hub.authorize(owner,send,()=>!stop&&Boolean(runner)&&hash(tgConfig().token+'|'+String(tgConfig().chat||''))===f);
       note('READY @'+String(bot.username||'').replace(/[^a-zA-Z0-9_]/g,'')+' (pause/resume with confirmation; numbered campaign report)');
       // One-time, owner-requested read-only production check. No admin commands or ad writes.
       const liveCheckTime=Date.now();
       if(!liveBirdCheckAttempted&&bot.username==='Xhud_bot'&&hub?.report&&
          liveCheckTime>=Date.parse('2026-12-15T04:08:00Z')&&liveCheckTime<Date.parse('2026-12-15T04:23:00Z')){
         liveBirdCheckAttempted=true;
         void (async()=>{
           const once=path.join(dir,'telegram-bird-all-20261215.flag');
           try{
             fs.mkdirSync(dir,{recursive:true,mode:0o700});
             fs.closeSync(fs.openSync(once,'wx',0o600));
           }catch(e){if(e.code!=='EEXIST')logger('TELEGRAM_CAMPAIGNS BIRD_ALL_CHECK_STORAGE_ERROR');return;}
           try{
             const ok=await runner.checkBirdCampaigns();
             if(ok)logger('TELEGRAM_CAMPAIGNS BIRD_ALL_CHECK_DELIVERED');
           }catch{logger('TELEGRAM_CAMPAIGNS BIRD_ALL_CHECK_FAILED');}
         })();
       }
       if(!pinInitAttempted&&bot.username==='Xhud_bot'&&Date.now()<pinRequestedUntil){
         pinInitAttempted=true;
         try{const p=readPin(f);if(!p?.pinned||p.version!==hash(pinnedGuide))await pinGuide();}
         catch{logger('TELEGRAM_CAMPAIGNS GUIDE_PIN_NOT_CONFIRMED');}
       }
     }
     const updates=await api(c.token,'getUpdates',{allowed_updates:['message','callback_query'],offset,timeout:15,limit:20});
     for(const u of updates){
       if(!Number.isSafeInteger(u.update_id)||u.update_id<offset)continue;
       saveOffset(u.update_id+1); // Never replay a potentially committed pause.
       if(hash(tgConfig().token+'|'+String(tgConfig().chat||''))!==fingerprint)break;
       if(u.callback_query){
         await runner.onButton(u.callback_query,{answer:(id,text)=>api(c.token,'answerCallbackQuery',{callback_query_id:id,text}),remove:(chat_id,message_id)=>api(c.token,'editMessageReplyMarkup',{chat_id,message_id,reply_markup:{inline_keyboard:[]}})});
         continue;
       }
       const m=u.message;
       // Fresh read-only campaign requests can survive a brief deployment; never replay state-changing commands.
       const survive=typeof m?.text==='string'&&/^\/campaigns(?:@[A-Za-z0-9_]+)?(?:[ \t]+[^\r\n]*)?$/i.test(m.text.trim());
       if(m?.date*1000>=startedAt-1000||survive)await runner(m);
     }
   }catch(e){if(e.code===409){note('OTHER_POLLER_DETECTED');delay=120000;runner=null;}else{note('TEMPORARY_API_OR_STORAGE_ERROR');delay=20000;}}
   finally{if(!stop)setTimeout(loop,delay).unref();}
 }
 const startedAt=Date.now();
 setTimeout(loop,2000).unref();
 return ()=>{stop=true;};
}
module.exports={createCommands,installPolling,isOwner};
