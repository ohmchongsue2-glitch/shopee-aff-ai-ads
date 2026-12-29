'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHub,calc,purchaseCost,hourlyDigest}=require('./product-hub');
assert.deepEqual(purchaseCost([{spend:10000,actions:{omni_purchase:1,purchase:1}},{spend:9000,actions:{omni_purchase:3,purchase:3}},{spend:15000,actions:{}}]),{type:'omni_purchase',count:4,spend:19000,excludedSpend:15000,missing:1,cpa:4750});
assert.equal(purchaseCost([{spend:4000,actions:{purchase:0}}]).cpa,null);
assert.equal(purchaseCost([{spend:null,actions:{}}]).count,null);
const mixedPurchase=[{spend:10000,actions:{omni_purchase:0}},{spend:20000,actions:{purchase:4}}];
const chosenPurchase=purchaseCost(mixedPurchase);
assert.equal(chosenPurchase.type,'omni_purchase');
assert.equal(chosenPurchase.excludedSpend,20000);
assert.equal(purchaseCost([mixedPurchase[1]],chosenPurchase.type).count,null);
assert.equal(purchaseCost([...mixedPurchase,{spend:30000,actions:{purchase:6}}]).cpa,5000);
const {createCommands}=require('./telegram-campaigns');
const chatType='onsite_conversion.messaging_conversation_started_7d';
const shortRows=[
 ['100001',4999,0,null],['100002',5000,0,null],['100003',5000,null,null],
 ['100004',20000,2,2],['100005',20001,2,2],['100006',12000,8,3],['100007',64000,0,1]
].map(([id,spend,chats,buys])=>({key:'BU1-4:'+id,account:'BU1-4',name:'แคม '+id,spend,actions:{
 ...(chats===null?{}:{[chatType]:chats}),...(buys===null?{}:{omni_purchase:buys,purchase:buys})}}));
const shortReport={date:'2026-12-14',at:'2026-12-14T08:00:00Z',accounts:[{label:'BU1-4',ok:true}],
 campaigns:shortRows,spentRows:shortRows,spendTotal:shortRows.reduce((n,x)=>n+x.spend,0)};
const status=[{label:'BU1-4',enabled:new Set(shortRows.slice(0,6).map(x=>x.key.split(':')[1]))}];
const first=hourlyDigest(shortReport,status,[],'https://example.test/roas.html');
assert.deepEqual(first.flatMap(x=>x.keys),['BU1-4:100005:high-buy','BU1-4:100002:zero-chat']);
assert.match(first[0].text,/0 แชท/);
assert.match(first[0].text,/ข้อมูลแชทหรือซื้อไม่ครบ/);
assert.doesNotMatch(first[0].text,/100003|100007/);
const boundary=[9999,10000,10001].map((spend,i)=>({...shortRows[i],spend,actions:{[chatType]:1,purchase:0}}));
const atLimit=hourlyDigest({...shortReport,campaigns:boundary},status);
assert.deepEqual(atLimit.flatMap(x=>x.keys),['BU1-4:100002:zero-buy','BU1-4:100003:zero-buy']);
assert.match(atLimit[0].text,/0 ซื้อ Meta/);
assert.doesNotMatch(first[0].text,/100007/);
const second=hourlyDigest(shortReport,status,first.flatMap(x=>x.keys));
assert.doesNotMatch(second[0].text,/🚨/);
assert.ok(first.every(x=>x.text.length<=3900));
const many=Array.from({length:150},(_,i)=>({...shortRows[1],key:'BU1-4:'+String(200000+i),name:'แคม '.repeat(35)}));
const multi=hourlyDigest({...shortReport,campaigns:many,spentRows:many},[{label:'BU1-4',enabled:new Set(many.map(r=>r.key.split(':')[1]))}]);
assert.equal(multi.length,1);
assert.equal(multi[0].keys.length,5);
assert.match(multi[0].text,/อีก 145 แคม/);
assert.match(first[0].text,/🔴.*\n.*100005.*฿100[.]01.*2 ซื้อ\n🟢.*\n.*100006.*40\.00.*3 ซื้อ/);
assert.doesNotMatch(first[0].text,/[|\/]/);
assert.match(second[0].text,/100005[\s\S]*100002/);
assert.equal(second[0].keys.length,0);
assert.ok(multi.every(x=>x.text.length<=3900));
const rankedRows=many.slice(0,6).map((x,i)=>({...x,spend:8000-i*100,actions:{purchase:1,[chatType]:1}}));
const ranked=hourlyDigest({...shortReport,campaigns:rankedRows,spentRows:rankedRows},[{label:'BU1-4',enabled:new Set(rankedRows.map(x=>x.key.split(':')[1]))}])[0];
assert.match(ranked.text,/🟢 ซื้อ Meta ไม่เกิน ฿80 · อีก 3 แคม/);
assert.match(ranked.text,/💬 แชทถูกสุดอยู่ด้านบน · อีก 4 แคม/);
assert.equal(ranked.text.match(/BU1-4…/g).length,3);
assert.equal(ranked.text.match(/💬 ฿/g).length,2);
assert.match(ranked.text,/200005.*75\.00.*\n.*200004.*76\.00.*\n.*200003.*77\.00/);
const both={...shortRows[1],spend:10001,actions:{purchase:1,[chatType]:0}};
const dual=hourlyDigest({...shortReport,campaigns:[both],spentRows:[both]},status)[0];
assert.equal(dual.keys.length,2);
assert.equal(dual.text.match(/BU1-4…/g).length,1);
assert.match(dual.text,/100\.01 · 1 ซื้อ · 0 แชท/);
const large=hourlyDigest({...shortReport,rows:Array.from({length:80},(_,i)=>({name:'ลอง | ทดสอบ / '+i,ads:12000,chats:{count:2},metaOrders:{count:3}}))},status);
assert.equal(large.length,1);assert.ok(large[0].text.length<3900);assert.doesNotMatch(large[0].text,/[|\/]/);
const paired={sku:'cup',name:'ถ้วยส้ม',ads:50000,chats:{count:10,spend:20000,missing:1},
 metaOrders:{count:2,spend:15000,missing:1},closeRate:{chats:4,orders:1,missing:2}};
const coverage=hourlyDigest({...shortReport,rows:[paired]},status)[0].text;
assert.match(coverage,/ถ้วยส้ม · ฿500.00 · 10 × ฿50.00\* · 2 × ฿250.00\* · 20.0%\*/);
const exactRows=[
 {...paired,sku:'cup',name:'ถ้วยส้ม',ads:5762,chats:{count:4,spend:1000,missing:1},metaOrders:{count:1,spend:1000,missing:1}},
 {...paired,sku:'bird',name:'นก',ads:163286,chats:{count:51,spend:90000,missing:2},metaOrders:{count:9,spend:30000,missing:2}},
 {...paired,sku:'lamp',name:'โคมไฟ',ads:113100,chats:{count:43,spend:65000,missing:2},metaOrders:{count:9,spend:40000,missing:2}}];
const exact=hourlyDigest({...shortReport,rows:exactRows},status)[0].text;
assert.match(exact,/ถ้วยส้ม .*1 × ฿57\.62\*/);
assert.match(exact,/นก · ฿1,632\.86 · 51 × ฿32\.02\* · 9 × ฿181\.43\* · 17\.6%\*/);
assert.match(exact,/โคมไฟ · ฿1,131\.00 · 43 × ฿26\.30\* · 9 × ฿125\.67\* · 20\.9%\*/);
assert.match(exact,/จำนวนที่ Meta รายงานยังไม่ครบ/);
const noTotal=hourlyDigest({...shortReport,rows:[{...exactRows[0],ads:null,partialSpend:5762}]},status)[0].text;
assert.match(noTotal,/ถ้วยส้ม · ฿57\.62\* · 4 × —\* · 1 × —\* · 25\.0%\*/);
const unknownZero=hourlyDigest({...shortReport,rows:[{...paired,metaOrders:{count:0,missing:1},closeRate:{chats:4,orders:0,missing:1}}]},status)[0].text;
assert.match(unknownZero,/ถ้วยส้ม .* · — · —$/);
const confirmedZero=hourlyDigest({...shortReport,rows:[{...paired,metaOrders:{count:0,missing:0},closeRate:{chats:4,orders:0,missing:0}}]},status)[0].text;
assert.match(confirmedZero,/ถ้วยส้ม .* · 0 × — · 0.0%\*$/);
const withProfit={...shortReport,rows:[{sku:'bird',mapping:'m',ads:1000,input:{},gross:100000,profit:10000}],
 history:[{hour:'2026-12-14T14:30',metric:'meta-v1',rows:[{sku:'bird',mapping:'m',gross:80000,profit:8000}]}]};
const line=hourlyDigest(withProfit,status)[0].text;
assert.match(line,/ชำระจริง ฿1,000\.00 · กำไร ฿100\.00/);
const noCost=hourlyDigest({...withProfit,rows:[{...withProfit.rows[0],profit:null},{sku:'idle',ads:0}]},status)[0].text;
assert.match(noCost,/ชำระจริงที่บันทึก ฿1,000[.]00 · กำไร —/);assert.match(noCost,/idle · ฿0.00 · — · — · —/);
const loss=hourlyDigest({...withProfit,rows:[{...withProfit.rows[0],profit:-2000}]},status)[0].text;
assert.match(loss,/ขาดทุน ฿20\.00/);
assert.match(first[0].text,/ชำระจริงและกำไร —/);
const hourRows=[{...shortRows[4],spend:30000,actions:{[chatType]:10,omni_purchase:3}}];
const hourData={...shortReport,campaigns:hourRows,spentRows:hourRows,spendTotal:30000,
 history:[{hour:'2026-12-14T14:30',adSnapshot:{complete:true,spend:20000,size:1,rows:[
  {key:hourRows[0].key,spend:20000,actions:{[chatType]:5,omni_purchase:2}}]}}]};
const hr=hourlyDigest(hourData,status)[0].text;
assert.match(hr,/เทียบ 14:30 \+฿100\.00 \(\+50\.0%\)/);
assert.match(hr,/แชท 10 เฉลี่ย ฿30\.00 · ซื้อ Meta 3 เฉลี่ย ฿100\.00/);
const zeroBase=hourlyDigest({...hourData,history:[{hour:'2026-12-14T14:30',adSnapshot:{complete:true,spend:0}}]},status)[0].text;
assert.match(zeroBase,/เทียบ 14:30 \+฿300\.00\n/);
const incompleteBase=hourlyDigest({...hourData,history:[{hour:'2026-12-14T14:30',adSnapshot:{complete:false,spend:10000}}]},status)[0].text;
assert.match(incompleteBase,/เทียบ 14:30 —/);
const missingRead=hourlyDigest({...hourData,accounts:[{label:'BU1-4',ok:false}]},status)[0].text;
assert.match(missingRead,/เทียบ 14:30 —/);
assert.match(missingRead,/แชท 10 บางส่วน/);
assert.doesNotMatch(missingRead,/แชท 10 เฉลี่ย/);
const zeroFromOtherAccounts={...hourData,accounts:[{label:'BU1-4',ok:false},{label:'BU1-5',ok:true}],campaigns:[],spentRows:[],spendTotal:0};
const partial=hourlyDigest(zeroFromOtherAccounts,status)[0].text;
assert.match(partial,/สะสมวันนี้ · ค่าแอด — \(ยังอ่านไม่ครบ\)/);
assert.match(partial,/ล่าสุดที่อ่านครบ 14:30 น. · ค่าแอด ฿200\.00/);
assert.match(partial,/อ่านไม่ครบ BU1-4/);
assert.doesNotMatch(partial,/ค่าแอด ฿0\.00|ใช้เงิน 0 แคม/);
const trueZero=hourlyDigest({...zeroFromOtherAccounts,accounts:[{label:'BU1-4',ok:true}]},status)[0].text;
assert.match(trueZero,/สะสมวันนี้ · ค่าแอด ฿0\.00/);
assert.doesNotMatch(trueZero,/ยังอ่านไม่ครบ/);



(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hub-'));
 try{
 const env={TELEGRAM_AD_ACCOUNT_BU14:'111111',TELEGRAM_AD_ACCOUNT_BU15:'222222',TELEGRAM_AD_ACCOUNT_BU17:'333333'};
 let clock=Date.parse('2026-12-14T08:00:45Z'), fail=false, noValue=false, spend='100.00', value='300.00', sent=[];
 const graph=async url=>{
  const u=new URL('https://example.test'+url), a=u.pathname.match(/act_(\d+)/)?.[1];
  if(!a)return {id:u.pathname.slice(1),account_id:u.pathname==='/999999'?'333333':'111111'};
  if(fail&&a==='333333')throw Error('provider');
  if(u.pathname.endsWith('/campaigns'))return {data:[
   {id:a==='333333'?'999999':'444444',status:a==='111111'?'ACTIVE':'PAUSED'},
   {id:'888888',status:a==='222222'?'ARCHIVED':'ACTIVE'}]};
  if(!u.pathname.endsWith('/insights'))return {account_id:a,currency:'THB',timezone_name:'Asia/Bangkok'};
  const d=JSON.parse(u.searchParams.get('time_range')).since;
  return {data:a==='222222'?[]:[{campaign_id:a==='111111'?'444444':'999999',campaign_name:a,spend,action_values:noValue&&a==='333333'?[]:[{action_type:'omni_purchase',value},{action_type:'purchase',value}],impressions:'1500',account_currency:'THB',date_start:d,date_stop:d}]};
 };
 // Exercise the same authorize + tick path as the polling bot, without network access.
 for(const mode of ['recovered','timeout','permanent','rate','provider','hint','dash','active']){
  const delays=[],out=[],logs=[];
  let attempts=0,time=clock;
  const folder=path.join(dir,mode);
  const config={dir:folder,env,now:()=>time,logger:v=>logs.push(v),sleep:async ms=>{delays.push(ms);time+=ms;},
   graph:async(url,opt)=>{
    assert.equal(opt.method,undefined);
    if(url.startsWith('/act_111111/'+(mode==='active'?'campaigns':'insights'))){
     attempts++;
     if(mode==='hint')throw Object.assign(Error(),{status:503,retryAfter:10000});
     if(mode==='rate')throw Object.assign(Error(),{metaRate:true,status:429});
     if(mode==='provider')throw Object.assign(Error(),{meta:{code:17},transient:true});
     if(mode==='permanent')throw Object.assign(Error(),{meta:{code:190}});
     if(mode==='timeout'||(mode!=='dash'&&attempts===1))throw Object.assign(Error(),{name:'TimeoutError'});
    }
    const result=await graph(url);
    if(url.includes('/insights')){
     if(!url.startsWith('/act_111111/'))return {data:[]};
     result.data[0].actions=[{action_type:chatType,value:mode==='dash'?'—':'0'},{action_type:'purchase',value:mode==='dash'?'-':'0'}];
    }
    return result;
   }};
  const sendMock=async(owner,text)=>{out.push(text);return {message_id:out.length}};
  const bot=createHub(config);
  await bot.product({sku:'bird',name:'นก',unitCost:10,shipping:0,vat:false,links:['BU1-4:444444']});
  bot.sale({sku:'bird',date:'2026-12-14',orders:1,qty:1,gross:200});
  bot.authorize('554433',sendMock,()=>true);
  await Promise.all([bot.tick(),bot.tick()]);
  const restart=createHub(config);
  restart.authorize('554433',sendMock,()=>true);
  await restart.tick();
  assert.equal(out.length,1);
  const recovered=mode==='recovered'||mode==='active';
  assert.equal(attempts,recovered?2:mode==='timeout'?3:1);
  assert.deepEqual(delays,recovered?[2000]:mode==='timeout'?[2000,4000]:[]);
  const saved=JSON.parse(fs.readFileSync(path.join(folder,'product-hub-v1.json')));
  assert.equal(saved.history[0].adSnapshot.complete,recovered||mode==='dash');
  if(mode==='dash'){
   assert.doesNotMatch(out[0],/🚨/);assert.match(out[0],/แชท —[\s\S]*ซื้อ Meta —/);
   continue;
  }
  if(recovered){
   assert.match(out[0],/🚨.*444444.*0 แชท · 0 ซื้อ Meta[\s\S]*แชท 0 · ซื้อ Meta 0[\s\S]*กำไร ฿90\.00[\s\S]*นก · ฿100\.00 · 0 × — · 0 × — · —/);
   assert.ok(out[0].length<500);
   time+=1800000;await restart.tick();
   assert.equal(out.length,2);assert.doesNotMatch(out[1],/🚨/);assert.match(out[1],/444444.*0 แชท · 0 ซื้อ Meta/);
  }else{
   assert.doesNotMatch(out[0],/🚨|แอด ฿0\.00|กำไร ฿/);
   assert.match(out[0],/ยังอ่านไม่ครบ/);
  }
 }
 // Production-shaped, read-only fixtures. The spend for missing chat rows must never enter chat cost.
 const cups=['120251162998020420','120251162997990420','120251224132080420','120251224132070420','120251224132060420','120251224132050420','120251224132040420'];
 const amounts=['44.17','33.89','26.93','29.65','39.61','29.46','24.92'];
 const lamp='120251224010560420',bird='120251189610410420';
 const fixture=[...cups,lamp,bird,'123456789'];
 for(const mode of ['ok','conflict','partial','manual','mixed','none']){
  let proofs=0;const received=[];
  const readOnly=async(url,opt)=>{
   assert.equal(opt.method,undefined);
   const u=new URL('https://example.test'+url);
   if(!u.pathname.startsWith('/act_'))return {id:u.pathname.slice(1),account_id:'111111'};
   if(u.pathname.endsWith('/campaigns'))return {data:[]};
   if(u.pathname.endsWith('/ads')){
    proofs++;
    assert.equal(u.pathname,'/act_111111/ads');
    const ids=JSON.parse(u.searchParams.get('filtering'))[0].value;
    if(mode==='manual')assert(!ids.includes(cups[0]));
    const data=ids.map(campaign_id=>{
     const page=cups.includes(campaign_id)?'482298738306257':[lamp,'120251215838950420'].includes(campaign_id)?'111110':'222220';
     return {campaign_id,creative:{effective_object_story_id:page+'_888888'}};
    });
    if(mode==='conflict')data.push({campaign_id:cups[0],creative:{effective_object_story_id:'222220_987654'}});
    return {data,...(mode==='partial'?{paging:{next:'more'}}:{})};
   }
   if(!u.pathname.endsWith('/insights'))return graph(url);
   if(!url.startsWith('/act_111111/')||mode==='none')return {data:[]};
   return {data:fixture.map((campaign_id,i)=>({
    campaign_id,campaign_name:i===7?'โคมไฟแขวนโซลาร์เซลล์ / เตียจิงฮ้ง ค้าขาย   / 04 - สำเนา - สำเนา':
     i===8?'GTP03 นก 2 ชุด 389 | โคลนเที่ยงคืน 25 ธ.ค. | 01':i===9?'ถ้วย - สำเนา':
     mode==='mixed'&&i===0?'ถ้วย + แก้วเก็บความเย็น':'🥣 ถ้วยเซรามิกพร้อมฝาปิด คุณอาพูด 2 - look - สำเนา',
    spend:amounts[i]??'50.00',impressions:'100',account_currency:'THB',date_start:'2026-12-14',date_stop:'2026-12-14',
    actions:i===8?[{action_type:'omni_purchase',value:2},{action_type:'purchase',value:2},{action_type:chatType,value:5}]:
     [0,3,5,6].includes(i)?[{action_type:chatType,value:'1'}]:[]
   }))};
  };
  const bot=createHub({dir:path.join(dir,'proof-'+mode),env,graph:readOnly,now:()=>clock,logger:()=>{}});
  for(const [sku,name,links] of [['cup','ถ้วยส้ม',['BU1-4:666666']],['bird','นก',['BU1-4:120251156858050420']],['lamp','โคมไฟ',['BU1-4:120251215838950420']],['cupglass','แก้ว',mode==='manual'?['BU1-4:'+cups[0]]:[]]])
   await bot.product({sku,name,links,unitCost:10,shipping:18});
  bot.sale({sku:'bird',date:'2026-12-14',orders:1,qty:1,gross:200});
  bot.authorize('554433',async(_,body)=>{received.push(body);return {message_id:1}},()=>true);
  await bot.tick();await bot.tick();
  assert.equal(received.length,1);
  const details=await bot.report('2026-12-14'),cup=details.rows.find(x=>x.sku==='cup');
  assert.equal(proofs,mode==='none'?0:1);
  assert.match(received[0],/ถ้วยส้ม · /);assert.match(received[0],/แก้ว · /);
  assert.doesNotMatch(received[0],/[|\/]/);
  if(mode==='ok'){
   assert.equal(cup.ads,22863);assert.equal(cup.chats.spend,12820);assert.equal(cup.metaOrders.count,null);
   assert.equal(details.unmapped.count,1);
   assert.match(received[0],/ถ้วยส้ม · ฿228.63 · 4 × ฿57.16\* · — · —/);
   assert.match(received[0],/นก · ฿50.00 · 5 × ฿10.00 · 2 × ฿25.00 · 40.0% · ปิดบิลรวม 20.0%/);
   assert.match(received[0],/123456789 · ยังไม่ยืนยันสินค้า/);
  }else if(mode==='manual'){
   assert.equal(cup.ads,18446);assert.equal(details.rows.find(x=>x.sku==='cupglass').ads,4417);
  }else{
   assert.equal(cup.ads,null);
   if(mode==='none')assert.match(received[0],/ถ้วยส้ม · — · — · — · —/);
   if(mode==='conflict'||mode==='partial')assert.match(received[0],/เพจไม่ครบ/);
   if(mode==='mixed')assert.match(received[0],/สินค้าไม่ชัด/);
  }
 }
 const p={sku:'heart',name:'โมบายหัวใจ',unitCost:75,shipping:18,vat:true,adVat:false,links:['BU1-4:444444','BU1-7:999999']};
 const hub=createHub({dir,graph,env,now:()=>clock,logger:()=>{}});
 await hub.product(p);await assert.rejects(hub.product({...p,sku:'other'}),/สินค้าอื่น/);
 await assert.rejects(hub.product({...p,sku:'other',links:['BU1-5:555555']}),/ไม่ได้อยู่/);
 assert.equal((await hub.report('2026-12-14')).rows[0].roas,null);
 hub.sale({sku:'heart',date:'2026-12-14',gross:6411,orders:16,qty:22,cost:2750});
 let r=await hub.report('2026-12-14'), x=r.rows[0];
 assert.equal(x.ads,20000);assert.equal(x.gross,641100);assert.equal(x.cost,275000);assert.equal(x.vat,41941);assert.equal(x.shipping,28800);assert.equal(x.profit,275359);assert.equal(x.roas,32.055);
 assert.equal(calc({unitCost:1500,shipping:1800,vat:true,adVat:false},{gross:0,orders:0,qty:null,cost:null},2000).profit,-2000);
 await hub.product({...p,unitCost:90});assert.equal((await hub.report('2026-12-14')).rows[0].cost,275000);
 const pre=await hub.previewTest({sku:'heart',date:'2026-12-14',gross:597,orders:3,qty:3});assert.match(pre.text,/ไม่ใช่ยอดรับเงินจริง/);assert.match(pre.text,/2\.98×/);assert.match(pre.text,/ค่าส่ง ฿54\.00 · VAT ขาย ฿39\.06/);assert.equal((await hub.report('2026-12-14')).rows[0].productSettings.shipping,1800);assert.equal((await hub.report('2026-12-14')).rows[0].gross,641100);
 let scenarioSends=0;hub.authorize('554433',async(recipient,body)=>{assert.equal(recipient,'554433');assert.match(body,/มูลค่าการซื้อตาม Meta/);scenarioSends++;return {message_id:999};},()=>true);const scenarioInput={sku:'heart',date:'2026-12-14',gross:597,orders:3,qty:3};assert.deepEqual(await hub.sendTest(scenarioInput),{sent:true});await assert.rejects(hub.sendTest(scenarioInput),/รายการนี้|ชุดนี้แล้ว/);assert.equal(scenarioSends,1);
 fail=true;clock+=150000;r=await hub.report('2026-12-14');assert.equal(r.rows[0].roas,null);assert.equal(r.rows[0].partialSpend,10000);
 const send=async(owner,text)=>{sent.push({owner,text});return {message_id:sent.length};}; const runner=createCommands({graph,owner:'554433',ids:{'BU1-4':'111111','BU1-5':'222222','BU1-7':'333333'},hub,now:()=>clock,send});
 const m={chat:{id:554433,type:'private'},from:{id:554433},date:Math.floor(clock/1000),text:'/roas heart'};
 assert.equal(await runner({...m,chat:{id:554433,type:'group'}}),false);
 assert.equal(sent.length,0);assert.equal(await runner(m),true);assert.match(sent[0].text,/โมบายหัวใจ/);
 await runner({...m,text:'/sale heart 500 2 3 100'});assert.equal((await hub.report('2026-12-14')).rows[0].gross,50000);
 hub.authorize('554433',send,()=>true);const prev=sent.length;await hub.tick();await hub.tick();assert.equal(sent.length,prev+1);
 const reopened=createHub({dir,graph,env,now:()=>clock,logger:()=>{}});assert.equal((await reopened.report('2026-12-14')).rows[0].gross,50000);
 assert.equal((await reopened.report('2026-12-14')).history.length,1);
 assert.equal((await reopened.report('2026-12-14')).history[0].metric,'meta-v1');
 assert.doesNotMatch(sent.at(-1).text,/ต้นทุน ฿/);
 assert.match(sent.at(-1).text,/Meta Ads/);
 assert.match(sent.at(-1).text,/ข้อมูลแชทหรือซื้อไม่ครบ/);
 reopened.authorize('554433',send,()=>true);await reopened.tick();assert.equal(sent.length,prev+1);
 fail=false; spend='100.00'; value='300.00';
 clock=Date.parse('2026-12-14T09:30:15Z');await reopened.tick();
 assert.match(sent.at(-1).text,/สะสมวันนี้ · ค่าแอด ฿200\.00/);
 assert.doesNotMatch(sent.at(-1).text,/🚨/);
 spend='120.00'; value='270.00';clock=Date.parse('2026-12-14T10:00:15Z');await reopened.tick();
 assert.match(sent.at(-1).text,/เทียบ 16:30 \+฿40\.00/);
 const after=sent.length;await reopened.tick();assert.equal(sent.length,after);
 clock=Date.parse('2026-12-14T10:20:15Z');await reopened.tick();assert.equal(sent.length,after);
 clock=Date.parse('2026-12-14T10:30:15Z');await reopened.tick();assert.equal(sent.length,after+1);
 assert.match(sent.at(-1).text,/เทียบ 17:00/);
 await reopened.tick();assert.equal(sent.length,after+1);
 
 const routes={};hub.mount({get:(p,f)=>routes[p]=f,post:(p,f)=>routes[p]=f});
 const reply={status(n){this.code=n;return this},json(v){this.body=v;}};
 await routes['/api/product-hub']({query:{date:'2026-12-14'}},reply);assert.equal(reply.body.rows[0].gross,50000);
 let fullTestSends=0;hub.authorize('554433',async(recipient,body)=>{
  assert.equal(recipient,'554433');assert.match(body,/ทดสอบรายงานจริงนอกเวลา/);assert.match(body,/สะสมวันนี้ · ค่าแอด ฿240[.]00/);assert.doesNotMatch(body,/ต้นทุน ฿/);
  fullTestSends++;return {message_id:1000};
 },()=>true);
 await routes['/api/product-hub/report-test']({},reply);assert.equal(reply.body.sent,true);
 await routes['/api/product-hub/report-test']({},reply);assert.equal(reply.code,400);assert.equal(fullTestSends,1);
 noValue=true;clock+=121000;const partial=await hub.report('2026-12-14');
 assert.equal(partial.rows[0].metaGross,null);assert.equal(partial.rows[0].metaPartial,27000);assert.equal(partial.rows[0].metaMissing,1);assert.equal(partial.rows[0].metaRoas,null);assert.equal(partial.rows[0].observedRoas,2.25);assert.equal(partial.rows[0].observedSpend,12000);
 assert.equal(partial.campaigns.find(c=>c.key==='BU1-7:999999').metaGross,null);
 await hub.telegram({m:{text:'/roas heart'},owner:'554433',send:async(owner,body)=>{
  assert.match(body,/มูลค่าซื้อ Meta ฿270\.00 \(เฉพาะ 1 แคม · ขาด 1 แคม\)/);assert.match(body,/ROAS เฉพาะ 1 แคม 2\.25× \(ค่าแอด ฿120\.00\)/);assert.match(body,/ROAS รวมค่าแอด 1\.13×/);assert.match(body,/ค่าแอดแคมที่ยังไม่มียอดซื้อ ฿120\.00/);
 }});
 const past={day:'2026-12-13',label:'นก',revenue:3146,paid:11,shipping:198,vat:205.81,cost:1102};
 assert.deepEqual(hub.importDaily([past,past]),{added:1,skipped:1});
 const imported=(await hub.report('2026-12-13')).rows.find(x=>x.sku==='bird');assert.equal(imported.cost,110200);assert.equal(imported.ads,null);
 await runner({...m,date:Math.floor(clock/1000),text:'/hourly off'});assert.equal((await hub.report('2026-12-14')).hourly,false);

 // Live-shaped test: future IDs are discovered from current insights, without editing saved products.
 const fixtureRows=[
  ['661101','นกยอดซื้อ / นำเข้าตามเทรนด์ BY ร้านแป๋ม','100.00','300.00'],
  ['661102','นำเข้าตามเทรนด์ / แคมใหม่','40.00',null],
  ['661103','โคมไฟวินเทจ / แก้วน้ำก็บความเย็น / 04','25.00','100.00'],
  ['661104','แก้ว เก็บความเย็น / แคมใหม่','35.00','125.00'],
  ['661105','ไฟปักสนาม / สินค้านำเข้า','12.00',null],
  ['661106','นำเข้าตามเทรนด์ / แก้วน้ำเก็บความเย็น','11.00',null],
  ['661107','นำเข้าตามเทรนด์ / ผูกเองเป็นหัวใจ','15.00',null],
  ['661108','ชุดถ้วยเซรามิก','10.00',null]
 ];
 let aggFail=false;
 const autoGraph=async raw=>{
  const u=new URL('https://example.test'+raw), aid=u.pathname.match(/act_(\d+)/)?.[1];
  if(!aid)return {id:u.pathname.slice(1),account_id:'111111'};
  if(aggFail&&aid==='333333')throw Error('unavailable account');
  if(u.pathname.endsWith('/campaigns'))return {data:aid==='111111'?fixtureRows.map(([id])=>({id,status:'ACTIVE'})):[]};
  if(!u.pathname.endsWith('/insights'))return {account_id:aid,currency:'THB',timezone_name:'Asia/Bangkok'};
  const d=JSON.parse(u.searchParams.get('time_range')).since;
  return {data:aid==='111111'?fixtureRows.map(([campaign_id,campaign_name,spend,value])=>({
   campaign_id,campaign_name,spend,impressions:'500',action_values:value?[{action_type:'omni_purchase',value}]:[],account_currency:'THB',date_start:d,date_stop:d})):[]};
 };
 const autoHub=createHub({dir:path.join(dir,'names'),graph:autoGraph,env,now:()=>clock,logger:()=>{}});
 for(const [sku,name,links] of [['bird','นก',['BU1-4:661101']],['cupglass','แก้ว',[]],['heart','หัวใจ',['BU1-4:661107']]])await autoHub.product({sku,name,links,unitCost:80,shipping:18});
 const named=await autoHub.report('2026-12-14'),select=k=>named.rows.find(r=>r.sku===k),row=k=>named.campaigns.find(r=>r.key==='BU1-4:'+k);
 assert.equal(select('bird').ads,14000);assert.equal(select('bird').metaPartial,30000);assert.equal(select('bird').metaGross,null);assert.deepEqual(select('bird').links,['BU1-4:661101']);assert.deepEqual(select('bird').autoLinks,['BU1-4:661102']);
 assert.equal(select('cupglass').ads,6000);assert.equal(select('cupglass').metaGross,22500);assert.equal(select('cupglass').metaRoas,3.75);
 assert.deepEqual(named.unmapped,{count:3,spend:3300});
 assert.equal(row('661103').matchSource,'name');assert.equal(row('661104').mappedSku,'cupglass');assert.equal(row('661107').matchSource,'manual');assert.equal(row('661107').mappedSku,'heart');assert.equal(row('661106').mapped,false);
 let autoMessage='';
 await autoHub.telegram({m:{text:'/roas bird'},owner:'554433',send:async(_,body)=>{autoMessage+=body;}});
 assert.match(autoMessage,/รวมแคมที่จับจากชื่อ 1 แคม/);assert.match(autoMessage,/ROAS รวมค่าแอด 2\.14×/);assert.match(autoMessage,/ใช้เงิน 2 แคม/);
 aggFail=true;clock+=121000;
 const partialAuto=(await autoHub.report('2026-12-14')).rows.find(r=>r.sku==='bird');
 assert.equal(partialAuto.ads,null);assert.equal(partialAuto.partialSpend,14000);
 console.log('product hub: math, stale/partial data, campaign ownership, dedupe, owner-only commands, daily storage, route and hourly restart passed');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
