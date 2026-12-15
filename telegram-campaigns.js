'use strict';
const {randomBytes,createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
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
const help=['คำสั่งแอด Meta (เฉพาะแชตส่วนตัว)', '/ads all today  ดูค่าแอดและ CPM', '/ads BU1-4 yesterday  ดูเมื่อวาน',
  '/calc ยอดขาย ออเดอร์ ต้นทุนรวม ค่าแอด  คำนวณกำไรหลัง VAT ขาย 7% และค่าส่ง ฿18/ออเดอร์',
  'พิมพ์ได้เลย: ค่าแอดวันนี้ · เช็กค่าแอด BU1-4 เมื่อวาน · ค่าแอดนก · ROAS แยกสินค้า',
 '/cpm all 200  ดูรายชื่อ CPM เกินเกณฑ์เพื่อเลือกพัก', '/pause BU1-4 เลขแคมเปญ  เตรียมพักตัวเดียว',
  '/resume BU1-4 เลขแคมเปญ  เตรียมเปิดตัวเดียว',
  'พิมพ์ได้เลย: ปิดแอด BU1-4 เลขแคมเปญ · เปิดแอด BU1-4 เลขแคมเปญ',
  '/confirm รหัส  ยืนยันการเปิดหรือพัก (ครั้งเดียวใน 5 นาที) · /cancel ยกเลิก'].join('\n');

// Plain Thai requests are read-only aliases, never another path to write commands.
function readOnlyAlias(input, ms) {
 const raw=input.normalize('NFKC').trim();
 if(!raw||raw.length>220||raw.startsWith('/')||/[\r\n]/.test(raw))return null;
 let q=raw.toLowerCase().replace(/[?？]+$/,'').trim()
  .replace(/^(?:ช่วย|ขอ)\s*/,'')
  .replace(/^(?:ดู|เช[็้]?ค|เช็ก|สรุป|รายงาน)\s*/,'')
  .replace(/\s*(?:(?:ให้หน่อย|หน่อย|เท่าไหร่|เท่าไร|กี่บาท|ดิ|สิ|ครับ|ค่ะ|คับ)\s*)+$/,'').trim();
 const shortcuts={'นก':'bird','โมบายนก':'bird','โมบายรูปนก':'bird','หัวใจ':'heart','โมบายหัวใจ':'heart','แก้ว':'cupglass','ถ้วย':'cup','พัดลม':'fan','วิกผม':'wig','วิก':'wig','โคมไฟ':'lamp','led':'lamp'};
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

function createCommands({graph, send, owner, ids, hub=null, now=Date.now, code=()=>randomBytes(4).toString('hex')}) {
 ids=Object.freeze(Object.fromEntries(labels.map(a=>[a,ids?.[a]])));
 if(!labels.every(a=>idOK(ids[a]))||new Set(Object.values(ids)).size!==3)throw Error('Campaign command account scope invalid');
 let pending=null;
 const get=(p)=>graph(p,{},true);
 const params=(p,v)=>p+'?'+new URLSearchParams(v).toString();
 async function paged(p,q){
   let cursor='', limit=0;const seen=new Set(),all=[];
   while(++limit<=8){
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
 const say=(s)=>send(owner,s);
 function preview(rows, mode, target='PAUSED') {
   if(!rows.length){pending=null;return say('ไม่พบแคมเปญที่ยังเปิดและเกินเกณฑ์ในรายงานนี้');}
   if(rows.length>25){pending=null;return say('พบเกิน 25 รายการ ให้เลือกเช็กทีละบัญชีก่อนพัก');}
   const ref=code();
   const verb=target==='ACTIVE'?'เปิด':'พัก';
   pending={ref,rows,mode,target,until:now()+300000};
   return say('ยังไม่ได้'+verb+'แอด ต้องยืนยัน '+rows.length+' แคมเปญ\n'+
    rows.map(x=>x.account+' · '+x.name+' · '+x.id+(x.cpm===null?'':' · CPM ฿'+th(x.cpm))).join('\n')+
    '\n\nยืนยันด้วย /confirm '+ref+' ภายใน 5 นาที');
 }
 return async function run(m) {
   if(!isOwner(m,owner)||!Number.isInteger(m.date)||Math.abs(now()/1000-m.date)>240) return false;
   let raw=typeof m.text==='string'?m.text.trim():'';
   if(raw.length>220||/[\r\n]/.test(raw))return false;
   const colloquial=/^(?:ปิด|พัก)(?:แอด|แคม(?:เปญ)?)?(?:[ \t]+(BU1-[457]|all))?[ \t]*CPM[ \t]*(?:เกิน|>|มากกว่า)[ \t]*([0-9]+(?:\.[0-9]{1,2})?)(?:[ \t]*บาท)?$/i.exec(raw);
   const alias=readOnlyAlias(raw,now());
   if(colloquial)raw='/cpm '+(colloquial[1]||'all')+' '+colloquial[2];
   else if (/^(?:เปิด|ปิด|พัก)[ \t]*(?:แอด|โฆษณา|แคม(?:เปญ)?)(?:[ \t]|$)/i.test(raw)) {
     const change=/^(เปิด|ปิด|พัก)\s*(?:แอด|โฆษณา|แคม(?:เปญ)?)[ \t]+(BU1-[457])[ \t]+(\d{6,25})$/i.exec(raw);
     if(!change){await say('ระบุบัญชีและเลขแคมเปญ เช่น เปิดแอด BU1-4 เลขแคมเปญ หรือ ปิดแอด BU1-4 เลขแคมเปญ');return true;}
     raw=(change[1]==='เปิด'?'/resume ':'/pause ')+change[2]+' '+change[3];
   } else if(alias)raw=alias.text;
   else if(/^(?:คำนวณ|คำนวน)แอด[ \t]+/.test(raw))raw=raw.replace(/^(?:คำนวณ|คำนวน)แอด[ \t]+/,'/calc ');
   
   if(alias?.product&&!hub){await say('ยังไม่พร้อมอ่านค่าแอดรายสินค้า');return true;}
   if(hub&&await hub.telegram({m:alias?.product?{...m,text:raw}:m,send,owner}))return true;
   const x=/^\/(start|help|ads|calc|cpm|pause|resume|confirm|cancel)(?:@[A-Za-z0-9_]+)?(?:\s+(.+))?$/i.exec(raw);
   if(!x)return false;
   const action=x[1].toLowerCase(),args=(x[2]||'').trim().split(/\s+/).filter(Boolean);
   try{
     if(action==='start'||action==='help')await say(help+(hub?'\n/hub เว็บต้นทุน · /roas [รหัสสินค้า] · /hourly on/off':''));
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
 }
}
function installPolling({dir, tgConfig, graph, fetcher=fetch, logger=console.log, env=process.env, hub=null}) {
 if(env.TELEGRAM_COMMANDS_ENABLED!=='true')return;
 const ids=Object.fromEntries(labels.map(a=>[a,env['TELEGRAM_AD_ACCOUNT_'+a.replace('-','')]]));
 if(!labels.every(a=>idOK(ids[a]))||new Set(Object.values(ids)).size!==3){logger('TELEGRAM_CAMPAIGNS ACCOUNT_SCOPE_UNCONFIGURED');return;}
 const file=path.join(dir,'telegram-campaign-offset.json');
 let stop=false, fingerprint='',runner=null,offset=0;
 const hash=(t)=>createHash('sha256').update(t).digest('hex');
 async function api(token,method,data={}){
   const r=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify(data),signal:AbortSignal.timeout(method==='getUpdates'?22000:14000)});
   const j=await r.json();
   if(!r.ok||!j.ok)throw Object.assign(Error('Telegram API failed'),{code:j.error_code||r.status});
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
       const send=(chat_id,text)=>api(c.token,'sendMessage',{chat_id,text:String(text).slice(0,3900),link_preview_options:{is_disabled:true}});
       runner=createCommands({graph,owner,ids,send,hub});
       if(hub)hub.authorize(owner,send,()=>!stop&&Boolean(runner)&&hash(tgConfig().token+'|'+String(tgConfig().chat||''))===f);
       note('READY @'+String(bot.username||'').replace(/[^a-zA-Z0-9_]/g,'')+' (pause/resume with confirmation)');
     }
     const updates=await api(c.token,'getUpdates',{allowed_updates:['message'],offset,timeout:15,limit:20});
     for(const u of updates){
       if(!Number.isSafeInteger(u.update_id)||u.update_id<offset)continue;
       saveOffset(u.update_id+1); // Never replay a potentially committed pause.
       if(hash(tgConfig().token+'|'+String(tgConfig().chat||''))!==fingerprint)break;
       const m=u.message;
       if(m?.date*1000>=startedAt-1000)await runner(m);
     }
   }catch(e){if(e.code===409){note('OTHER_POLLER_DETECTED');delay=120000;runner=null;}else{note('TEMPORARY_API_OR_STORAGE_ERROR');delay=20000;}}
   finally{if(!stop)setTimeout(loop,delay).unref();}
 }
 const startedAt=Date.now();
 setTimeout(loop,2000).unref();
 return ()=>{stop=true;};
}
module.exports={createCommands,installPolling,isOwner};
