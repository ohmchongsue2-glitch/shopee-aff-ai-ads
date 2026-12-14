'use strict';
const assert=require('node:assert/strict');
const {createCommands}=require('./telegram-campaigns');
const ids={'BU1-4':'100002','BU1-5':'100003','BU1-7':'100004'};
const owner='123456789';
const now=Date.parse('2026-12-14T07:05:00Z');
const id='123456789012345';
const day='2026-12-14';
let status='ACTIVE',write=0, spend='306.00';const messages=[], calls=[];
const graph=async(p,o)=>{
 calls.push([p,o]);
 let [route,data]=p.split('?');let q=new URLSearchParams(data);
 let a=route.split('/')[1].replace(/^act_/,'');
 if(o.method==='POST'){assert.equal(route,'/'+id);assert.deepEqual(JSON.parse(o.body),{status:'PAUSED'});status='PAUSED';write++;return{success:true}}
 if(route.startsWith('/act_')&&route.endsWith('/insights'))return {data:[{campaign_id:id,campaign_name:'สินค้าเทสต์',spend,impressions:'1000',account_currency:'THB',date_start:day,date_stop:day}]};
 if(route.endsWith('/campaigns'))return {data:[{id,status}]};
 if(route.startsWith('/act_'))return {account_id:a,currency:'THB',timezone_name:'Asia/Bangkok'};
 assert.equal(a,id);return {account_id:ids['BU1-4'],id,objective:'OUTCOME_SALES',name:'สินค้าเทสต์',status};
};
const say=async(a,text)=>{assert.equal(a,owner);messages.push(text)};
const m=(text,patch={})=>({text,date:now/1000,chat:{id:Number(owner),type:'private'},from:{id:Number(owner)},...patch});
(async()=>{
 const run=createCommands({owner,graph,ids,send:say,now:()=>now,code:()=>'abcd1234'});
 assert.equal(await run(m('/ads all',{from:{id:9}})),false);
 assert.equal(await run(m('/ads all',{chat:{id:Number(owner),type:'group'}})),false);
 assert.equal(await run(m('/pause BU1-4 '+id,{forward_origin:{type:'user'}})),false);
 assert.equal(await run(m('/pause BU1-4 '+id,{date:now/1000-600})),false);
 assert.equal(calls.length,0);
 await run(m('/ads BU1-4 today'));assert.match(messages.at(-1),/306\.00/);
 await run(m('/calc 199 1 75 92.98'));assert.match(messages.at(-1),/เหลือ ฿0\.00/);
 await run(m('/cpm BU1-4 200'));assert.match(messages.at(-1),/confirm abcd1234/);assert.equal(write,0);
 spend='199.99';await run(m('/confirm abcd1234'));assert.match(messages.at(-1),/ไม่เข้าเกณฑ์ล่าสุด/);assert.equal(write,0);
 spend='200.00';await run(m('/cpm BU1-4 200'));assert.match(messages.at(-1),/ไม่พบแคมเปญ/);
 await run(m('/pause BU1-5 '+id));assert.match(messages.at(-1),/ยังอ่านหรือยืนยัน/);assert.equal(write,0);
 spend='306.00';await run(m('ปิดแอด BU1-4 CPM เกิน 200'));assert.match(messages.at(-1),/confirm abcd1234/);assert.equal(write,0);
 await run(m('/confirm abcd1234'));assert.match(messages.at(-1),/พักแล้ว/);assert.equal(write,1);
 await run(m('/confirm abcd1234'));assert.match(messages.at(-1),/รหัสหมดอายุ/);assert.equal(write,1);
 console.log('Telegram owner/private/staleness, strict CPM, VAT and cost math, authorization, revalidation, idempotent confirmation and verified campaign pause passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
