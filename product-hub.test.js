'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHub,calc}=require('./product-hub');
const {createCommands}=require('./telegram-campaigns');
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
 const send=async(owner,text)=>sent.push({owner,text}); const runner=createCommands({graph,owner:'554433',ids:{'BU1-4':'111111','BU1-5':'222222','BU1-7':'333333'},hub,now:()=>clock,send});
 const m={chat:{id:554433,type:'private'},from:{id:554433},date:Math.floor(clock/1000),text:'/roas heart'};
 assert.equal(await runner({...m,chat:{id:554433,type:'group'}}),false);
 assert.equal(sent.length,0);assert.equal(await runner(m),true);assert.match(sent[0].text,/โมบายหัวใจ/);
 await runner({...m,text:'/sale heart 500 2 3 100'});assert.equal((await hub.report('2026-12-14')).rows[0].gross,50000);
 hub.authorize('554433',send,()=>true);const prev=sent.length;await hub.tick();await hub.tick();assert.equal(sent.length,prev+1);
 const reopened=createHub({dir,graph,env,now:()=>clock,logger:()=>{}});assert.equal((await reopened.report('2026-12-14')).rows[0].gross,50000);
 assert.equal((await reopened.report('2026-12-14')).history.length,1);
 assert.equal((await reopened.report('2026-12-14')).history[0].metric,'meta-v1');
 assert.doesNotMatch(sent.at(-1).text,/ต้นทุน ฿/);
 assert.match(sent.at(-1).text,/ยังไม่มีรอบชั่วโมงก่อน/);
 reopened.authorize('554433',send,()=>true);await reopened.tick();assert.equal(sent.length,prev+1);
 fail=false; spend='100.00'; value='300.00';
 clock=Date.parse('2026-12-14T09:00:15Z');await reopened.tick();
 assert.match(sent.at(-1).text,/ROAS 3\.00×/);assert.match(sent.at(-1).text,/แคมเปิดอยู่ 3 แคม \(BU1-4 2 · BU1-5 0 · BU1-7 1\)/);assert.match(sent.at(-1).text,/แคมที่ใช้เงินในวันที่รายงาน: 2 แคม \(เปิด 1 · ปิด 1\)/);
 spend='120.00'; value='270.00';clock=Date.parse('2026-12-14T10:00:15Z');await reopened.tick();
 assert.match(sent.at(-1).text,/↑ \+20\.0%/);assert.match(sent.at(-1).text,/ROAS 2\.25× · ↓ -25\.0%/);
 assert.match(sent.at(-1).text,/มูลค่าซื้อ Meta ฿540\.00/);
 const after=sent.length;await reopened.tick();assert.equal(sent.length,after);
 
 const routes={};hub.mount({get:(p,f)=>routes[p]=f,post:(p,f)=>routes[p]=f});
 const reply={status(n){this.code=n;return this},json(v){this.body=v;}};
 await routes['/api/product-hub']({query:{date:'2026-12-14'}},reply);assert.equal(reply.body.rows[0].gross,50000);
 let fullTestSends=0;hub.authorize('554433',async(recipient,body)=>{
  assert.equal(recipient,'554433');assert.match(body,/ทดสอบรายงานจริงนอกเวลา/);assert.match(body,/แคมที่ใช้เงินในวันที่รายงาน/);assert.doesNotMatch(body,/ต้นทุน ฿/);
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
 console.log('product hub: math, stale/partial data, campaign ownership, dedupe, owner-only commands, daily storage, route and hourly restart passed');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
