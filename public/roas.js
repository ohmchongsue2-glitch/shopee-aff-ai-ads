'use strict';
const $=x=>document.getElementById(x), pf=$('product'), sf=$('sales');
const today=new Date(Date.now()+25200000).toISOString().slice(0,10);
$('date').value=today;$('date').max=today;
const money=n=>n==null?'—':'฿'+(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2});
const ratio=n=>n==null?'—':n.toFixed(2)+'×';
const el=(t,s,c)=>{const x=document.createElement(t);if(s!=null)x.textContent=s;if(c)x.className=c;return x;};
const status=s=>{$('status').textContent=s;};
let model=null,seq=0,csrf;
async function json(url,opt={}){const r=await fetch(url,{cache:'no-store',...opt});if(r.status===401){location.replace('/login.html?next=roas');throw Error('กรุณาเข้าสู่ระบบ');}const d=await r.json();if(!r.ok)throw Error(d.error||'อ่านข้อมูลไม่สำเร็จ');return d;}
async function write(path,b){if(!csrf)csrf=(await json('/api/auth/session')).csrf;return json('/api/product-hub/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(b)});}
function fillProduct(p){for(const k of ['sku','name'])pf.elements[k].value=p[k];pf.elements.unitCost.value=p.unitCost===null?'':p.unitCost/100;pf.elements.offerPrice.value=p.offerPrice==null?'':p.offerPrice/100;pf.elements.shipping.value=p.productSettings.shipping/100;pf.elements.vat.checked=p.productSettings.vat;pf.elements.adVat.checked=p.productSettings.adVat;pf.elements.links.value=p.links.join('\n');}
function fillSales(){
 const r=model?.rows.find(x=>x.sku===$('salesSku').value)?.input;
 sf.elements.gross.value=r?r.gross/100:'';sf.elements.orders.value=r?.orders??'';sf.elements.qty.value=r?.qty??'';sf.elements.cost.value=r?.cost==null?'':r.cost/100;
}
function renderCampaigns(){
 const area=$('campaigns');area.replaceChildren();if(!model)return;
 const q=$('search').value.toLowerCase().trim();
 const hits=model.campaigns.filter(x=>!q||(x.name+' '+x.key).toLowerCase().includes(q));
 if(!hits.length){area.append(el('p','ไม่พบแถวแคมเปญในวันที่เลือก ใช้รหัสจาก Ads Manager กรอกเองได้'));return;}
 const table=el('table'), head=el('tr');
 for(const title of ['แคมเปญ','บัญชี / รหัส','ค่าแอด','มูลค่าซื้อ Meta','ROAS Meta','ผูกสินค้า'])head.append(el('th',title));
 table.append(head);
 for(const x of hits.slice(0,35)){const row=el('tr');row.append(el('td',x.name),el('td',x.key),el('td',money(x.spend)),el('td',x.metaGross===null?'— ยังไม่มีข้อมูล':money(x.metaGross)),el('td',ratio(x.metaRoas)));
  const cell=el('td'),b=el('button',x.matchSource==='name'?'จับจากชื่อ':x.mapped?'ผูกแล้ว':'เพิ่ม','secondary');b.type='button';b.disabled=x.mapped;
  b.addEventListener('click',()=>{const field=pf.elements.links;field.value=[...new Set([...field.value.split(/\s+/).filter(Boolean),x.key])].join('\n');status('เพิ่ม '+x.key+' ในรายการแล้ว กดบันทึกสินค้าเพื่อยืนยัน');});cell.append(b);row.append(cell);table.append(row);}
 area.append(table);if(hits.length>35)area.append(el('p','แสดง 35 จาก '+hits.length+' รายการ ลองพิมพ์ชื่อหรือรหัสเพื่อกรอง'));
}
function render(){
 const b=$('hourly');b.disabled=false;b.textContent=model.hourly?'Telegram ทุก 30 นาที: เปิด':'Telegram ทุก 30 นาที: ปิด';
 const ac=$('accounts');ac.replaceChildren(...model.accounts.map(x=>el('span',x.label+(x.ok?' ✓':' ยังอ่านไม่ได้'),x.ok?'pill':'pill off')));
 const rows=$('rows'),summary=$('summary');rows.replaceChildren();summary.replaceChildren();
 const test=$('testSku'),testOld=test.value;test.replaceChildren(new Option('เลือกสินค้า',''),...model.rows.map(r=>new Option(r.name,r.sku)));if(model.rows.some(r=>r.sku===testOld))test.value=testOld;
 const old=$('salesSku').value;$('salesSku').replaceChildren(el('option','เลือกสินค้า'));$('salesSku').options[0].value='';
 for(const r of model.rows){const o=el('option',r.name);o.value=r.sku;$('salesSku').append(o);}
 if(model.rows.some(r=>r.sku===old))$('salesSku').value=old;fillSales();
 const complete=model.rows.filter(x=>x.profit!==null);
 const total=(key)=>complete.length?complete.reduce((s,r)=>s+r[key],0):null;
 for(const [name,value] of [['สินค้าที่ข้อมูลครบ',complete.length+' / '+model.rows.length],['ค่าแอดของรายการครบ',money(total('ads'))],['ยอดชำระของรายการครบ',money(total('gross'))],['เหลือของรายการครบ',money(total('profit'))]]){
  const k=el('article',null,'box');k.append(el('div',name,'sub'),el('div',value,'value'));summary.append(k);}
 if(!model.rows.length){const tr=el('tr'),td=el('td','ยังไม่มีสินค้า เริ่มที่ช่องตั้งสินค้าด้านล่าง');td.colSpan=8;tr.append(td);rows.append(tr);}
 for(const r of model.rows){
  const tr=el('tr'),td=el('td');const edit=el('button',r.name,'secondary');edit.type='button';edit.addEventListener('click',()=>{fillProduct(r);$('salesSku').value=r.sku;fillSales();pf.scrollIntoView({block:'center'});});
  td.append(edit);const keys=r.effectiveLinks??r.links;if(r.autoLinks?.length)td.append(el('div','จับจากชื่อ '+r.autoLinks.length+' แคม','sub'));if(r.seen!==keys.length||!keys.length)td.append(el('div',keys.length?'พบ '+r.seen+'/'+keys.length+' แคมเปญ':'ยังไม่ผูกแคมเปญ','sub'));
  tr.append(td,el('td',money(r.ads)+(r.ads===null&&r.partialSpend!==null?' (บางส่วน '+money(r.partialSpend)+')':'')),el('td',money(r.gross)),el('td',r.orders??'—'),el('td',money(r.cost)),el('td',ratio(r.roas)),el('td',ratio(r.be)),el('td',money(r.profit),r.profit===null?'':r.profit<0?'neg':'pos'));rows.append(tr);
 }
 renderCampaigns();
 const h=$('history');h.replaceChildren();const table=el('table');
 for(const snap of [...model.history].reverse()){for(const x of snap.rows){const tr=el('tr');for(const key of [(snap.hour.length===13?snap.hour.slice(11)+':00':snap.hour.slice(11,16))+' · '+x.name,money(x.ads),money(x.gross),ratio(x.roas),money(x.profit)])tr.append(el('td',key));table.append(tr);}}
 if(table.childElementCount)h.append(table);else h.append(el('p','ยังไม่มีรอบรายงานที่บันทึกในวันนี้'));
}
async function load(note){
 const s=++seq;status('กำลังดึงค่าแอดและยอดที่บันทึก…');
 try{const r=await json('/api/product-hub?date='+encodeURIComponent($('date').value));if(s!==seq)return;model=r;render();status(note||'ค่าแอด ณ '+new Date(r.at).toLocaleTimeString('th-TH',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit'})+' น. (เวลาไทย)');}
 catch(e){if(s===seq)status(e.message);}
}
const run=(form,fn)=>form.addEventListener('submit',async e=>{e.preventDefault();const b=form.querySelector('button');b.disabled=true;try{await fn();await load('บันทึกแล้ว');}catch(e){status(e.message);}finally{b.disabled=false;}});
const input=(f,k)=>f.elements[k].value;
run(pf,()=>write('product',{sku:input(pf,'sku'),name:input(pf,'name'),unitCost:input(pf,'unitCost')||null,offerPrice:input(pf,'offerPrice')||null,shipping:input(pf,'shipping'),vat:pf.elements.vat.checked,adVat:pf.elements.adVat.checked,links:input(pf,'links').split(/\s+/).filter(Boolean)}));
run(sf,()=>{if(!model||model.date!==$('date').value)throw Error('รอรายงานวันที่เลือกโหลดก่อน');return write('sales',{date:model.date,sku:input(sf,'sku'),gross:input(sf,'gross'),orders:input(sf,'orders'),qty:input(sf,'qty')||null,cost:input(sf,'cost')||null});});
$('clear').addEventListener('click',()=>pf.reset());$('salesSku').addEventListener('change',fillSales);$('search').addEventListener('input',renderCampaigns);
$('load').addEventListener('click',()=>load());$('date').addEventListener('change',()=>load());
$('hourly').addEventListener('click',async()=>{if(!model)return;$('hourly').disabled=true;try{await write('hourly',{enabled:!model.hourly});await load('อัปเดตสถานะรายงาน Telegram แล้ว');}catch(e){status(e.message);}finally{$('hourly').disabled=false;}});
let oldRows=[];
$('previewOld').addEventListener('click',()=>{
 const view=$('oldList');view.replaceChildren();$('importOld').hidden=true;oldRows=[];
 try{
  const raw=JSON.parse(localStorage.getItem('ohm-meta-sales-history-v1')||'[]');
  if(!Array.isArray(raw))throw Error('อ่านประวัติเดิมไม่ได้');
  oldRows=raw.filter(r=>r&&typeof r.label==='string'&&typeof r.day==='string'&&Number.isFinite(r.revenue)&&Number.isInteger(r.paid)).sort((a,b)=>b.day.localeCompare(a.day)).slice(0,250)
   .map(({day,label,revenue,paid,cost,shipping,vat})=>({day,label,revenue,paid,cost,shipping,vat}));
  if(!oldRows.length){view.append(el('p','ไม่พบยอดสรุปที่เคยบันทึกใน Chrome นี้'));return;}
  view.append(el('p','พบ '+oldRows.length+' รายการ ไม่ทับยอดในเว็บกลาง'));
  const table=el('table');for(const x of oldRows){const tr=el('tr');[x.day,x.label,money(x.revenue*100),x.paid,x.cost==null?'—':money(x.cost*100)].forEach(v=>tr.append(el('td',v)));table.append(tr);}view.append(table);
  $('importOld').hidden=false;
 }catch(e){view.append(el('p',e.message));}
});
$('importOld').addEventListener('click',async()=>{
 const b=$('importOld');b.disabled=true;
 try{const s=await write('import',{rows:oldRows});b.hidden=true;await load('ย้ายยอดรวม '+s.added+' รายการ · ข้าม '+s.skipped+' รายการซ้ำหรือข้อมูลไม่ครบ');}
 catch(e){status(e.message);}finally{b.disabled=false;}
});

const testForm=$('metaTest'),testOut=$('metaTestPreview'),testSend=$('sendMetaTest');
let testParams=null;
const invalidateTest=()=>{testParams=null;testSend.disabled=true;testOut.textContent='';};
testForm.addEventListener('input',invalidateTest);$('date').addEventListener('change',invalidateTest);
testForm.addEventListener('submit',async e=>{
 e.preventDefault();invalidateTest();const b=e.currentTarget.querySelector('button');b.disabled=true;
 const p={date:$('date').value,...Object.fromEntries(new FormData(testForm)),correction:testForm.elements.correction.checked};
 try{const r=await write('meta-preview',p);if(JSON.stringify(p)===JSON.stringify({date:$('date').value,...Object.fromEntries(new FormData(testForm)),correction:testForm.elements.correction.checked})){testParams=p;testOut.textContent=r.text;testSend.disabled=false;}}
 catch(e){testOut.textContent=e.message;}finally{b.disabled=false;}
});
testSend.addEventListener('click',async()=>{const p=testParams;if(!p)return;testSend.disabled=true;testParams=null;
 try{await write('meta-test',p);testOut.textContent+='\n\nส่งเข้า Telegram แล้ว';}
 catch(e){testOut.textContent+='\n\n'+e.message;}
});
load();

$('reportTest').addEventListener('click',async()=>{
 const b=$('reportTest');b.disabled=true;b.textContent='กำลังส่งรายงานวันนี้…';
 try{const r=await write('report-test',{});if(!r.sent)throw Error('ยังยืนยันผลการส่งไม่ได้');status('ส่งรายงานทดสอบวันนี้เข้า Telegram แล้ว');}
 catch(e){status(e.message);}
 finally{b.disabled=false;b.textContent='ส่งเทสต์รายงานวันนี้เข้า Telegram';}
});
