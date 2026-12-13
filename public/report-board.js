'use strict';
const H=(v)=>v.replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[\s_]+/g,' ');
const metrics={ad:[['amount spent (thb)','amount spent','spend','ค่าแอด','จำนวนเงินที่ใช้จ่าย (thb)','จำนวนเงินที่ใช้จ่าย','ยอดใช้จ่าย']],sales:[['net sales','net revenue','ยอดรับจริง','ยอดขายสุทธิ'],['paid orders','settled orders','ออเดอร์จ่ายแล้ว','ออเดอร์รับเงินจริง']]};
const dates=['date','day','reporting starts','วันที่','วัน','การรายงานเริ่มต้น','วันที่เริ่มรายงาน'];
function readCSV(input){
 const t=input.replace(/^\uFEFF/,'');const first=t.split(/\r?\n/).find(x=>x.trim())??'';const sep=first.includes('\t')?'\t':first.includes(',')?',':';';
 let inQuote=false, field='', row=[], rows=[];
 for(let i=0;i<t.length;i++){const c=t[i];if(c==='"'){if(inQuote&&t[i+1]==='"'){field+='"';i++;}else inQuote=!inQuote;}else if(!inQuote&&(c===sep||c==='\n'||c==='\r')){row.push(field);field='';if(c!==sep){if(row.some(x=>x.trim()))rows.push(row);row=[];if(c==='\r'&&t[i+1]==='\n')i++;}}else field+=c;}
 if(inQuote)throw Error('พบเครื่องหมายคำพูดไม่ครบใน CSV');row.push(field);if(row.some(x=>x.trim()))rows.push(row);return rows;
}
function day(v){v=String(v??'').trim();let m=v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/),y,b,d;
 if(m){[,y,b,d]=m;}else{m=v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);if(!m)return '';[,d,b,y]=m;}
 y=+y;if(y>2400)y-=543;const dt=new Date(Date.UTC(y,+b-1,+d));return dt.getUTCFullYear()===y&&dt.getUTCMonth()+1===+b&&dt.getUTCDate()===+d?dt.toISOString().slice(0,10):'';
}
function num(v){const s=String(v??'').trim().replace(/[,฿\s]/g,'');return /^-?\d+(\.\d+)?$/.test(s)&&Number.isFinite(+s)?+s:NaN;}
function importCSV(t,kind){
 const rows=readCSV(t);if(!rows.length)throw Error('ไฟล์ว่าง');const h=rows.shift().map(H), index=(keys)=>h.findIndex(x=>keys.includes(x));const k=index(dates), values=metrics[kind].map(index);
 if(k<0||values.some(x=>x<0))throw Error(kind==='ad'?'ต้องมีคอลัมน์วันที่ และ Amount spent (THB) หรือ ค่าแอด':'ต้องมีคอลัมน์วันที่, ยอดรับจริง, ออเดอร์จ่ายแล้ว');
 const end=index(['reporting ends','การรายงานสิ้นสุด','วันที่สิ้นสุดรายงาน']),cur=index(['currency','account currency','สกุลเงิน']);
 if(kind==='ad'&&h.some(x=>/^(amount spent|จำนวนเงินที่ใช้จ่าย) \((?!thb\))/.test(x)))throw Error('รองรับเฉพาะบาทไทย (THB)');
 const data=Object.create(null), buckets=Object.create(null);let skipped=0, count=0;
 const prod=index(['product','product name','สินค้า','ชื่อสินค้า']), camp=index(['campaign name','campaign','ชื่อแคมเปญ','แคมเปญ']), campID=index(['campaign id','id แคมเปญ','รหัสแคมเปญ']);
 for(const r of rows){const d=day(r[k]);if(!d&&(/^(total|all|รวม|ทั้งหมด|ยอดรวม)(\s|$)/i.test((r[k]??'').trim())||r.some(x=>/^total( results)?$/i.test(x.trim())))){skipped++;continue;}
 if(kind==='ad'&&cur>=0&&r[cur]?.trim()&&!['thb','บาท','฿'].includes(H(r[cur])))throw Error('รองรับเฉพาะบาทไทย (THB)');
 if(kind==='ad'&&end>=0&&day(r[end])&&day(r[end])!==d)throw Error('รายงาน Meta ต้องแยกรายวัน: วันเริ่มและวันสิ้นสุดต้องตรงกัน');
 const ns=values.map(i=>num(r[i]));if(!d||ns.some(x=>!Number.isFinite(x))||(kind==='ad'&&ns[0]<0)||(kind==='sales'&&(!Number.isInteger(ns[1])||ns[1]<0))){skipped++;continue;}
 const a=data[d]??(data[d]=[0,0]);a[0]+=ns[0];a[1]+=ns[1]??0;count++;
 const product=String(r[prod]??'').trim(), name=String(r[camp]??'').trim(), id=String(r[campID]??'').trim();
 const campaign=kind==='ad'&&(id||name)?{key:id?'id:'+id:'name:'+H(name),label:name||id,id}:null;
 const key=JSON.stringify(product?['product',H(product),campaign?.key??'']:campaign?['campaign',campaign.key]:['none']);
 const b=buckets[key]??(buckets[key]={product,campaign,data:Object.create(null)});const t=b.data[d]??(b.data[d]=[0,0]);t[0]+=ns[0];t[1]+=ns[1]??0;
 }
 if(!count)throw Error('ไม่มีแถวที่อ่านได้ ใช้วันที่ YYYY-MM-DD หรือ DD/MM/YYYY และตัวเลขตามแม่แบบ');return {data,count,skipped,buckets:Object.values(buckets)};
}
function calc(a,s,from,to,vat){
 const dates=[...new Set([...Object.keys(a??{}),...Object.keys(s??{})])].filter(d=>(!from||d>=from)&&(!to||d<=to)).sort();let spent=0,revenue=0,orders=0,ca=0,cs=0;
 const daily=dates.map(d=>{const aa=a?.[d],ss=s?.[d],x=aa?aa[0]*(vat?1.07:1):null,y=ss?ss[0]:null,z=ss?ss[1]:null;
 if(aa){ca++;spent+=x;}if(ss){cs++;revenue+=y;orders+=z;}return {d,x,y,z};});
 return {daily,ca,cs,spent,revenue,orders,comparable:ca>0&&ca===cs&&ca===dates.length};
}
function productView(ad,sales,map){
 const groups=new Map(), campaigns=new Map();
 for(const [k,src] of [['ad',ad],['sales',sales]]) if(src){
  for(const b of src.buckets??[{data:src.data}]){
   const c=b.campaign;if(c&&!b.product)campaigns.set(c.key,c);
   const label=b.product||(c&&Object.hasOwn(map,c.key)?map[c.key]:'')||'';
   const key=label?'p:'+H(label):'unassigned';
   const g=groups.get(key)??{label:label||'ยังไม่ระบุสินค้า'};
   groups.set(key,g);
   const side=g[k]??(g[k]=Object.create(null));
   for(const [d,vals] of Object.entries(b.data??{})){
    const t=side[d]??(side[d]=[0,0]);t[0]+=vals[0];t[1]+=vals[1];
   }
  }
 }
 return {groups,campaigns};
}
if(typeof module!=='undefined')module.exports={readCSV,day,num,importCSV,calc,productView};

;
'use strict';
const $=id=>document.getElementById(id), cash=n=>n==null?'—':new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB',maximumFractionDigits:2}).format(n), qty=n=>n==null?'—':n.toLocaleString('th-TH'), ratio=(a,b)=>a!=null&&b>0?(a/b).toFixed(2)+'×':'—';
const adT='Date,Campaign ID,Campaign name,Amount spent (THB)\n2026-12-01,101,โมบายหัวใจ แคมเปญ A,480\n2026-12-02,101,โมบายหัวใจ แคมเปญ A,520\n2026-12-03,102,โคมไฟสวน แคมเปญ B,600\n', salesT='Date,Product,Net sales,Paid orders\n2026-12-01,โมบายหัวใจ,1890,8\n2026-12-02,โมบายหัวใจ,2190,9\n2026-12-03,โคมไฟสวน,1990,8\n';
const key='ohm-meta-sales-v1';let state={};try{state=JSON.parse(localStorage.getItem(key))??{};}catch{}
const save=()=>{try{localStorage.setItem(key,JSON.stringify(state));}catch{$('notice').textContent='เบราว์เซอร์ไม่สามารถบันทึกข้อมูลไว้หลังปิดหน้า';}};
function el(tag,value){const node=document.createElement(tag);if(value!=null)node.textContent=value;return node;}
function show(){
 $('demo').hidden=!state.demo;$('sources').textContent=['ad','sales'].filter(k=>state[k]).map(k=>(k==='ad'?'แอด: ':'ยอดขาย: ')+state[k].name+' ('+state[k].count+' แถว'+(state[k].skipped?', ข้าม '+state[k].skipped+' แถว':'')+')').join('  ·  ')||'ยังไม่มีไฟล์จริง';
 const from=$('from').value,to=$('to').value;
 const vat=$('vat').checked, map=state.campaignMap??{}, view=productView(state.ad,state.sales,map), selector=$('productSelect');
 for(const o of state.orders?.model?.data??[]){if(!view.groups.has(o.key))view.groups.set(o.key,{label:o.label});}
 const productList=[...view.groups].sort((a,b)=>a[0]==='unassigned'?1:b[0]==='unassigned'?-1:a[1].label.localeCompare(b[1].label,'th'));
 selector.replaceChildren(new Option('รวมทุกสินค้า',''),...productList.map(([k,g])=>new Option(g.label,k)));
 selector.value=view.groups.has(state.product)?state.product:'';
 const g=view.groups.get(selector.value);
 const r=calc(g?g.ad:state.ad?.data,g?g.sales:state.sales?.data,from,to,vat);
 $('products').replaceChildren(...productList.flatMap(([k,p])=>{
  const x=calc(p.ad,p.sales,from,to,vat);if(!x.daily.length)return [];
  const row=el('tr'), cell=el('td'), btn=el('button',p.label);btn.type='button';btn.onclick=()=>{state.product=k;save();show();$('productDetail').scrollIntoView({behavior:'smooth'});$('productSelect').focus({preventScroll:true});};cell.append(btn);row.append(cell,...[cash(x.ca?x.spent:null),cash(x.cs?x.revenue:null),qty(x.cs?x.orders:null),cash(x.comparable&&x.orders?x.spent/x.orders:null)].map(v=>el('td',v)));return [row];
 }));
 $('prodHint').textContent=!$('products').children.length?'ยังไม่มีข้อมูลในช่วงที่เลือก':view.groups.has('unassigned')?'ยอดที่ยังไม่ระบุสินค้ายังรวมในยอดร้าน แต่ไม่ปนกับสินค้าที่จับคู่แล้ว':'';
 $('mapping').hidden=!view.campaigns.size;
 $('campaignMap').replaceChildren(...[...view.campaigns].map(([key,c])=>{
  const label=el('label');label.className='mrow';const inp=el('input');inp.type='text';inp.maxLength=120;inp.value=Object.hasOwn(map,key)?map[key]:'';inp.placeholder='ชื่อสินค้า';inp.onchange=()=>{state.campaignMap={...(state.campaignMap??{}),[key]:inp.value.trim()};save();show();};inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();inp.blur();}};label.append(el('span',c.label+(c.id&&c.id!==c.label?' ('+c.id+')':'')),inp);return label;
 }));
 $('coverage').textContent=from&&to&&from>to?'วันเริ่มต้องไม่เกินวันสิ้นสุด':r.daily.length?'มีข้อมูลแอด '+r.ca+' วัน · ยอดขาย '+r.cs+' วัน'+(!r.comparable?' · วันที่ไม่ตรงกันทุกวัน จึงงดสรุปอัตรารวม':''):'เลือกไฟล์หรือลองข้อมูลตัวอย่างก่อน';
 const cards=[['ค่าแอดรวม',cash(r.ca?r.spent:null)],['ยอดรับจริง',cash(r.cs?r.revenue:null)],['ออเดอร์จ่ายแล้ว',qty(r.cs?r.orders:null)],['ค่าแอด / ออเดอร์',cash(r.comparable&&r.orders?r.spent/r.orders:null)],['ยอดขาย ÷ ค่าแอด',r.comparable?ratio(r.revenue,r.spent):'—'],['ยอดรับจริง − ค่าแอด',cash(r.comparable?r.revenue-r.spent:null)]];
 $('cards').replaceChildren(...cards.map(([n,v])=>{const c=el('article');c.className='card';c.append(el('span',n),el('strong',v));return c;}));
 $('rows').replaceChildren(...r.daily.map(({d,x,y,z})=>{const tr=el('tr');tr.append(...[d,cash(x),cash(y),qty(z),ratio(y,x)].map(v=>el('td',v)));return tr;}));
 const ct=r.daily.slice(-14), peak=Math.max(1,...ct.flatMap(d=>[d.x??0,d.y??0]));$('chart').replaceChildren(...ct.map(({d,x,y})=>{const line=el('div');line.className='plot';const track=el('div');track.className='track';for(const [n,v] of [['ค่าแอด',x],['ยอดรับจริง',y]]){const b=el('div');b.className='bar';b.style.width=Math.max(0,(v??0)/peak*100)+'%';b.title=n+': '+cash(v);track.append(b);}line.append(el('span',d.slice(8)+'/'+d.slice(5,7)),track);return line;}));
 $('chartHint').textContent=!ct.length?'ยังไม่มีข้อมูลในช่วงนี้':r.daily.length>14?'กราฟแสดง 14 วันที่มีข้อมูลล่าสุด ดูวันอื่นได้ในตาราง':'';
 if(window.renderOrderSheet) window.renderOrderSheet();
 if(window.renderCampaignSearch) window.renderCampaignSearch();
 if(window.renderShippingSummary) window.renderShippingSummary();
 if(window.renderTierCosts) window.renderTierCosts();
}
function dateReset(){const all=[...Object.keys(state.ad?.data??{}),...Object.keys(state.sales?.data??{}),...(state.orders?.model?.data??[]).map(x=>x.d)].sort();$('from').value=all[0]??'';$('to').value=all.at(-1)??'';}
for(const k of ['ad','sales'])$(k==='ad'?'adFile':'salesFile').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>20*1024*1024)throw Error('ไฟล์เกิน 20 MB กรุณาแยกไฟล์หรือสรุปรายวัน');let raw=await f.text();if(raw.includes('\uFFFD'))raw=new TextDecoder('windows-874').decode(await f.arrayBuffer());const data=importCSV(raw,k);if(state.demo)state={};state[k]={...data,name:f.name};dateReset();$('notice').textContent=data.skipped?'ตรวจ '+data.skipped+' แถวที่ข้ามก่อนใช้รายงานจริง (รวมแถว Total หากมี)':'';save();show();}catch(err){$('notice').textContent=err.message;}finally{e.target.value='';}});
$('sample').onclick=()=>{if((state.ad||state.sales)&&!state.demo&&!confirm('แทนข้อมูลที่เปิดอยู่ด้วยตัวอย่างหรือไม่?'))return;state={demo:true,campaignMap:{'id:101':'โมบายหัวใจ','id:102':'โคมไฟสวน'},ad:{...importCSV(adT,'ad'),name:'ตัวอย่างค่าแอด'},sales:{...importCSV(salesT,'sales'),name:'ตัวอย่างยอดขาย'}};dateReset();$('notice').textContent='';save();show();};
$('reset').onclick=()=>{if((state.ad||state.sales)&&!confirm('ล้างข้อมูลที่บันทึกไว้ในเบราว์เซอร์นี้หรือไม่?'))return;state={};dateReset();$('vat').checked=false;if($('salesVat'))$('salesVat').checked=true;$('notice').textContent='';save();show();};
function csv(name,x){const url=URL.createObjectURL(new Blob(['\uFEFF'+x],{type:'text/csv;charset=utf-8'}));const a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('tplA').onclick=()=>csv('meta-template.csv','Date,Product,Campaign ID,Campaign name,Amount spent (THB)\n');$('tplS').onclick=()=>csv('sales-template.csv','Date,Product,Net sales,Paid orders\n');
for(const id of ['from','to','vat'])$(id).onchange=()=>{state.filters={from:$('from').value,to:$('to').value,vat:$('vat').checked};save();show();};
$('productSelect').onchange=()=>{state.product=$('productSelect').value;save();show();};
dateReset();if(state.filters){$('from').value=state.filters.from;$('to').value=state.filters.to;$('vat').checked=!!state.filters.vat;}show();

;
'use strict';

const MetaMonths={'มค':1,'กพ':2,'มีค':3,'เมย':4,'พค':5,'มิย':6,'กค':7,'สค':8,'กย':9,'ตค':10,'พย':11,'ธค':12,
 'มกราคม':1,'กุมภาพันธ์':2,'มีนาคม':3,'เมษายน':4,'พฤษภาคม':5,'มิถุนายน':6,'กรกฎาคม':7,'สิงหาคม':8,'กันยายน':9,'ตุลาคม':10,'พฤศจิกายน':11,'ธันวาคม':12};
function pastedDay(raw) {
 const v=String(raw??'').trim();
 const plain=day(v)||day(v.match(/^\d{1,2}\/\d{1,2}\/\d{4}/)?.[0]);
 if(plain)return plain;
 const a=v.match(/^(\d{1,2})\s+([ก-๙.]+)\s+(\d{4})(?:\s|$)/);
 return a&&MetaMonths[a[2].replaceAll('.','')]?day(a[3]+'-'+MetaMonths[a[2].replaceAll('.','')]+'-'+a[1]):'';
}

function metaVerticalRows(raw){
 const lines=String(raw??'').replace(/\u00a0/g,' ').split(/\r?\n/).map(x=>x.trim());
 const starts=[];
 for(let i=0;i<lines.length;i++)if(/^#\s*\d{6,25}$/.test(lines[i]))starts.push(i);
 if(!starts.length)return null;
 const rows=[['Order ID','Date','Payment Status','Total']];
 const knownPaid=/^(?:ชำระเงินแล้ว|ชําระเงินแล้ว|ชำระแล้ว|จ่ายแล้ว|ชำระเงินเรียบร้อย|paid|payment completed)$/i;
 const knownPending=/^(?:ยังไม่ได้ชำระเงิน|ยังไม่ชำระเงิน|ยังไม่ชำระ|รอชำระเงิน|รอชำระ|unpaid|pending payment)$/i;
 const knownCancel=/^(?:ยกเลิกแล้ว|ยกเลิก|คืนเงินแล้ว|คืนเงิน|คืนสินค้าแล้ว|ตีกลับ|cancelled|canceled|returned|refunded)$/i;
 let good=0;
 for(let n=0;n<starts.length;n++){
  const i=starts[n], j=starts[n+1]??lines.length;
  const part=lines.slice(i+1,j).filter(Boolean);
  const at=part.findIndex(x=>pastedDay(x));
  if(at<0){rows.push([lines[i].replace(/\D/g,''),'','','']);continue;}
  good++;
  // A display can contain both shipping and payment badges. Only clear payment or
  // cancellation labels count. A repeated badge does not make an extra order.
  const after=part.slice(at+1);
  const amount=after.find(x=>/^(?:฿\s*[\d,]+(?:\.\d{1,2})?|[\d,]+(?:\.\d{1,2})?\s*(?:บาท|THB))$/i.test(x))??'';
  const c=after.some(x=>knownCancel.test(x)), p=after.some(x=>knownPaid.test(x)), u=after.some(x=>knownPending.test(x));
  const status=c?'คืนเงินแล้ว':p===u?'':p?'ชำระเงินแล้ว':'รอชำระเงิน';
  rows.push([lines[i].replace(/\D/g,''),part[at],status,amount]);
 }
 return good?rows:null;
}

function metaPaste(raw,product,allowRows,structured){
 const vertical=metaVerticalRows(raw);if(vertical&&!product.trim())product='ยังไม่ระบุสินค้า (ออเดอร์)';
 let rows=vertical??(structured?.length?structured:readCSV(raw));
 if(rows.every(r=>r.length===1))rows=rows.map(r=>r[0].trim().split(/\s{2,}|\s*\|\s*/));
 if(rows.length>15000)throw Error('กรุณาแบ่งวางครั้งละไม่เกิน 15,000 แถว');
 const Q=v=>'"'+String(v??'').replaceAll('"','""')+'"';
 const headers={
 id:['order id','order number','เลขออเดอร์','รหัสออเดอร์','หมายเลขคำสั่งซื้อ','เลขที่คำสั่งซื้อ','id คำสั่งซื้อ'],
 d:['created time','date','date created','created at','order date','วันที่','วันที่สร้าง','เวลาที่สร้าง','วันเวลาที่สร้าง','วันที่สั่งซื้อ','วัน เวลา ที่สร้าง'],
 p:['product','product name','สินค้า','ชื่อสินค้า'],
 s:['status','payment status','order status','สถานะ','สถานะชำระเงิน','สถานะคำสั่งซื้อ','สถานะการชำระเงิน','สถานะการสั่งซื้อ'],
 a:['total','total amount','order amount','order total','paid amount','amount','ยอดรวม','ยอดออเดอร์','ยอดชำระ','จำนวนเงิน','ยอดเงิน','ยอดรวมคำสั่งซื้อ'],
 q:['quantity','qty','จำนวน','จำนวนสินค้า']
 };
 const exact=(x,opts)=>opts.includes(H(x));
 const hIndex=rows.findIndex(r=>r.filter((x)=>Object.values(headers).some(opts=>exact(x,opts))).length>=2);
 const labels=hIndex>=0?rows[hIndex]:[];
 const i=Object.fromEntries(Object.entries(headers).map(([k,opts])=>[k,labels.findIndex(x=>exact(x,opts))]));
 if(hIndex>=0)rows=rows.slice(hIndex+1);
 const out=[];let skipped=0,missingId=0,missingMoney=0,hasData=0;
 function stateCell(r){
  return r.flatMap(x=>String(x).split(/\n/)).find(x=>/^(?:ชำระเงินแล้ว|ชำระแล้ว|จ่ายแล้ว|ยังไม่ได้ชำระเงิน|ยังไม่ชำระเงิน|รอชำระเงิน|รอชำระ|ยกเลิกแล้ว|ยกเลิก|คืนเงินแล้ว|คืนเงิน|จัดส่งแล้ว|รอจัดส่ง|รอดำเนินการ|ไม่สมบูรณ์|paid|unpaid|cancelled|refunded)$/i.test(x.trim()))??'';
 }
 for(const r of rows){
  if(!r.some(x=>x.trim()))continue;
  const d=(i.d>=0?pastedDay(r[i.d]):'')||r.map(pastedDay).find(Boolean);
  if(!d){skipped++;continue;}
  hasData++;
  const field=(k)=>String(r[i[k]]??'').trim();
  const inlineId=r.map(x=>String(x).match(/(?:หมายเลขคำสั่งซื้อ|เลขออเดอร์|order\s*(?:id|number))\s*[:#]?\s*([a-z0-9-]{3,})/i)?.[1]).find(Boolean);
  let id=field('id').replace(/^#/,'')||inlineId;if(id&&!/^[a-z0-9][a-z0-9_-]{1,119}$/i.test(id))id='';
  if(!id){missingId++;if(!allowRows){skipped++;continue;}id='clipboard-row-'+hasData;}
  const p=field('p')||product.trim();if(!p){skipped++;continue;}
  const rawMoney=field('a')||r.find(x=>/^฿\s*[\d,]+(?:\.\d{1,2})?$/.test(x.trim()))||'';
  const a=rawMoney.replace(/บาท|\bTHB\b/gi,'').trim();
  const money=Number.isFinite(num(a))&&num(a)>=0?a:'';
  if(!money)missingMoney++;
  out.push([id,d,p,field('s')||stateCell(r),money,field('q')].map(Q).join(','));
 }
 if(!out.length){if(missingId&&!allowRows)throw Error('ตารางที่วางไม่มีเลขออเดอร์ ให้ติ๊กยืนยันว่า 1 แถวคือ 1 ออเดอร์ หรือคัดคอลัมน์เลขออเดอร์เพิ่ม');
 if(hasData&&!product.trim()&&i.p<0)throw Error('กรอกชื่อสินค้าของตารางนี้ก่อน');
 throw Error('ยังแยกแถวออเดอร์ไม่ได้ ลองเลือกทั้งตารางรวมหัวคอลัมน์แล้วคัดลอกอีกครั้ง');}
 return {csv:'Order ID,Date,Product,Payment Status,Total,Quantity\n'+out.join('\n')+'\n',rows:out.length,skipped,missingId,missingMoney};
}

function parseOrderTable(raw,fallback=''){
 const rows=readCSV(raw);
 if(!rows.length)throw Error('ไม่พบข้อมูลออเดอร์');
 const headers=rows.shift().map(H);
 const col=(...a)=>headers.findIndex(x=>a.includes(x));
 const idx={id:col('order id','order number','เลขออเดอร์','รหัสออเดอร์','หมายเลขคำสั่งซื้อ','id คำสั่งซื้อ','เลขที่คำสั่งซื้อ'),
  d:col('date','created at','order date','date created','วันที่','วันที่สร้าง','วันที่สั่งซื้อ','เวลาที่สร้าง','วันเวลาที่สร้าง'),
  p:col('product','product name','สินค้า','ชื่อสินค้า'),
  s:col('payment status','order status','status','สถานะชำระเงิน','สถานะการชำระเงิน','สถานะ','สถานะการสั่งซื้อ'),
  state:col('order status','สถานะคำสั่งซื้อ','สถานะการสั่งซื้อ'),
  x:col('order amount','order total','total','total amount','paid amount','ยอดออเดอร์','ยอดรวม','ยอดชำระ','ยอดที่ชำระ','ยอดสั่งซื้อ','ยอดรวมคำสั่งซื้อ'),
  q:col('quantity','qty','จำนวน','จำนวนสินค้า')};
 if([idx.id,idx.d,idx.s,idx.x].some(x=>x<0)||(idx.p<0&&!fallback.trim()))throw Error('ต้องมี เลขออเดอร์, วันที่สร้าง, สถานะชำระเงิน, ยอดออเดอร์ และระบุชื่อสินค้า');
 const byId=new Map(), conflict=new Set();let skipped=0,duplicates=0;
 function classify(value,orderState){
  const cancel=new Set(['cancelled','canceled','refunded','returned','voided','ยกเลิก','ยกเลิกแล้ว','คืนเงิน','คืนเงินแล้ว','ส่งคืนแล้ว','ตีกลับ','คืนสินค้า','คืนสินค้าแล้ว']);
  if(cancel.has(H(value))||cancel.has(H(orderState)))return 'cancel';
  if(['paid','payment completed','ชำระแล้ว','ชำระเงินแล้ว','จ่ายแล้ว','ชำระเงินเรียบร้อย','ชําระเงินแล้ว'].includes(H(value)))return 'paid';
  if(['unpaid','pending payment','payment pending','awaiting payment','ยังไม่ได้ชำระเงิน','ยังไม่ชำระ','ยังไม่ชำระเงิน','รอชำระ','รอชำระเงิน','ยังไม่ได้จ่าย'].includes(H(value)))return 'pending';
  return 'unknown';
 }
 for(const r of rows){
  const id=String(r[idx.id]??'').trim(), d=day(r[idx.d]);
  const label=String(r[idx.p]??'').trim()||fallback.trim(), money=String(r[idx.x]??'').replace(/บาท|\bTHB\b/gi,'').trim(), amount=money?num(money):null;
  const q=idx.q<0||!r[idx.q]?.trim()?null:num(r[idx.q]);
  if(!id||id.length>120||!d||!label||label.length>120||(amount!==null&&(!Number.isFinite(amount)||amount<0))||(q!==null&&(!Number.isInteger(q)||q<1))){skipped++;continue;}
  const key='p:'+H(label), status=classify(r[idx.s]??'',r[idx.state]??'');
  const o={d,label,key,amount,q,status};
  if(byId.has(id)){
   const prev=byId.get(id);
   if(prev.d===d&&prev.key===key&&prev.amount===amount&&prev.q===q&&prev.status===status)duplicates++;
   else conflict.add(id);
  }else byId.set(id,o);
 }
 const data=[...byId].filter(([id])=>!conflict.has(id)).map(([,r])=>r);
 if(!data.length)throw Error('ไม่มีออเดอร์ที่อ่านได้ หรือพบข้อมูลขัดกันทุกแถว');
 return {data,skipped,duplicates,conflicts:conflict.size};
}
function ordersView(rows,adGroups,from,to,vat,selected=''){
 const bins=new Map();
 for(const x of rows??[]){
  if((selected&&selected!==x.key)||(from&&x.d<from)||(to&&x.d>to))continue;
  const p=bins.get(x.key)??{key:x.key,label:x.label,total:0,units:0,missingUnits:0,paid:0,pending:0,cancel:0,unknown:0,revenue:0,unknownPaidTotal:0,days:new Set()};
  bins.set(x.key,p);
  p.total++;p[x.status]++;p.units+=x.q??0;p.missingUnits+=x.q==null;
  if(x.status==='paid'){if(x.amount==null)p.unknownPaidTotal++;else p.revenue+=x.amount;}
  p.days.add(x.d);
 }
 for(const p of bins.values()){
  const a=calc(adGroups.get(p.key)?.ad,null,from,to,vat);
  p.spend=a.ca?a.spent:null;
  const supported=[...p.days].every(d=>Object.hasOwn(adGroups.get(p.key)?.ad??{},d));
  p.cpa=p.spend!==null&&p.paid&&supported?p.spend/p.paid:null;
 }
 return [...bins.values()].sort((a,b)=>a.label.localeCompare(b.label,'th'));
}
function safeOrderCSV(x){x=String(x??'');return '"'+(/^[\s]*[=+\-@]/.test(x)?"'":"")+x.replaceAll('"','""')+'"';}
if(typeof module!=='undefined')module.exports={parseOrderTable,ordersView,safeOrderCSV};

;
'use strict';
(()=>{
 let snapshot=[];
 const headers=['สินค้า','ออเดอร์','ชิ้น','ชำระแล้ว','รอชำระ','ยกเลิก / คืน','ไม่ทราบสถานะ','ยอดออเดอร์ชำระแล้ว','ค่าแอด','ค่าแอดต่อออเดอร์ชำระแล้ว'];
 const template='เลขออเดอร์,วันที่สร้าง,สินค้า,สถานะชำระเงิน,ยอดออเดอร์,จำนวน\n';
 const allCols=r=>[r.label,r.total,r.missingUnits?null:r.units,r.paid,r.pending,r.cancel,r.unknown,r.unknownPaidTotal?null:r.revenue.toFixed(2),r.spend?.toFixed(2),r.cpa?.toFixed(2)];
 const showNum=(x,money)=>x==null?'—':money?cash(Number(x)):qty(Number(x));
 function display(){
  const entry=state.orders,s=entry?.model;
  const {groups}=productView(state.ad,state.sales,state.campaignMap??{});
  snapshot=ordersView(s?.data,groups,$('from').value,$('to').value,$('vat').checked,$('productSelect').value);
  $('orderSummary').replaceChildren(...snapshot.map(r=>{const row=el('tr');row.append(...allCols(r).map((x,i)=>el('td',i===0?x:showNum(x,i>=7))));return row;}));
  $('orderExport').disabled=!snapshot.length;
  $('showImportedOrders').hidden=!s?.data?.length||!!snapshot.length;
  const alert=[entry?.paste?.withoutId?'แถวที่ไม่มีเลขออเดอร์ตรวจซ้ำไม่ได้':'',entry?.paste?.missingMoney?'ยอดจะแสดง — ถ้ามีออเดอร์ชำระแล้วแต่ไม่ทราบจำนวนเงิน':'',entry?.demo?'ข้อมูลตัวอย่าง ไม่ใช่ยอดจริง':'',s&&entry.name,s&&s.data.length+' ออเดอร์ที่อ่านได้',s&&s.skipped?s.skipped+' แถวอ่านไม่ได้':'',s&&s.duplicates?s.duplicates+' แถวซ้ำไม่นับเพิ่ม':'',s&&s.conflicts?s.conflicts+' ออเดอร์ข้อมูลขัดกัน ไม่นับ':'',s&&!snapshot.length?'ไม่พบออเดอร์ในตัวกรองนี้':''].filter(Boolean);
  $('orderStatus').textContent=alert.join(' · ')||'ยังไม่มีไฟล์ออเดอร์';
 }
 window.renderOrderSheet=display;
 $('showImportedOrders').onclick=()=>{
  const dates=state.orders?.model?.data?.map(x=>x.d).sort();if(!dates?.length)return;
  state.product='';$('from').value=dates[0];$('to').value=dates.at(-1);
  state.filters={from:dates[0],to:dates.at(-1),vat:$('vat').checked};
  save();show();
 };
 function put(raw,name,demo=false,paste=null){
   const model=parseOrderTable(raw,$('orderDefault').value);if(state.demo&&!demo){state={};dateReset();}
   if(!demo)state.tierQuantities=rememberTierQuantities(state.tierQuantities,
      [...(state.orders?.demo?[]:state.orders?.model?.data??[]),...model.data]);
   state.orders={model,name,demo,paste};
   // Show all orders in each new import without changing the Meta source dates.
   const dates=model.data.map(x=>x.d).sort();
   if(dates.length){
    $('from').value=dates[0];$('to').value=dates.at(-1);
    state.filters={from:dates[0],to:dates.at(-1),vat:$('vat').checked};
    if(state.product&&!model.data.some(x=>x.key===state.product))state.product='';
   }
   save();show();
 }
 const explain=e=>{$('orderStatus').textContent=e.message+' · ยังไม่เปลี่ยนตารางเดิม';};
 $('orderFile').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>12*1024*1024)throw Error('ไฟล์เกิน 12 MB กรุณาแบ่งช่วงวันที่');let raw=await f.text();if(raw.includes('\uFFFD'))raw=new TextDecoder('windows-874').decode(await f.arrayBuffer());if(state.orders&&!state.orders.demo&&!confirm('แทนตารางออเดอร์เดิมด้วยไฟล์นี้หรือไม่?'))return;put(raw,f.name);}catch(e){explain(e);}finally{$('orderFile').value='';}};

 let clipboardRows=null;
 $('quickOrders').addEventListener('input',()=>{clipboardRows=null;});
 $('quickOrders').addEventListener('paste',e=>{
   const payload=e.clipboardData?.getData('text/html'),plain=e.clipboardData?.getData('text/plain');
   if(!payload||payload.length>3e6)return;
   const template=document.createElement('template');template.innerHTML=payload;
   const tr=[...template.content.querySelectorAll('tr,[role=row]')];
   const rows=tr.map(r=>[...r.querySelectorAll(':scope > td,:scope > th,:scope > [role=cell],:scope > [role=columnheader],:scope > [role=gridcell]')].map(c=>c.textContent.trim())).filter(x=>x.length>=2);
   if(rows.length){e.preventDefault();$('quickOrders').value=plain||rows.map(r=>r.join('\t')).join('\n');clipboardRows=rows;}
 });
 $('quickImport').onclick=()=>{
  try{
   const v=$('quickOrders').value;if(!v.trim()&&!clipboardRows?.length)throw Error('วางตารางออเดอร์ก่อน');
   if(v.length>3e6)throw Error('ตารางใหญ่เกินไป กรุณาวางทีละช่วง');
   const q=metaPaste(v,$('orderDefault').value,$('quickAllowRows').checked,clipboardRows);
   const regular=state.orders&&!state.orders.demo;
   if(regular&&!confirm('ใช้ตารางที่วางแทนชุดออเดอร์เดิมหรือไม่? ค่าแอดจะไม่เปลี่ยน'))return;
   put(q.csv,'วางจาก Business Suite',false,{withoutId:q.missingId,missingMoney:q.missingMoney,skipped:q.skipped});
   $('quickResult').textContent='อ่านได้ '+state.orders.model.data.length+' แถว'+(q.skipped?' · ข้าม '+q.skipped+' แถว':'')+(q.missingMoney?' · '+q.missingMoney+' แถวไม่มียอดเงิน ไม่ใส่เป็นศูนย์':'')+(q.missingId?' · ตรวจเลขซ้ำไม่ได้ในแถวที่ไม่มีเลข':'');
   $('quickOrders').value='';clipboardRows=null;
  }catch(e){$('quickResult').textContent=e.message+' · ยังไม่เปลี่ยนตารางเดิม';}
 };

 $('orderPasteGo').onclick=()=>{
  const raw=$('orderPaste').value;
  try{
   if(raw.length>3e6)throw Error('ตารางใหญ่เกินไป กรุณาวางทีละช่วง');
   const vertical=metaVerticalRows(raw);
   const q=vertical?metaPaste(raw,$('orderDefault').value,false):null;
   if(state.orders&&!state.orders.demo&&!confirm('แทนตารางออเดอร์เดิมหรือไม่? ค่าแอดจะไม่เปลี่ยน'))return;
   if(q)put(q.csv,'วางจาก Business Suite',false,{withoutId:q.missingId,missingMoney:q.missingMoney,skipped:q.skipped});
   else put(raw,'ตารางที่วางจาก Excel');
   $('orderPaste').value='';
  }catch(e){explain(e);}
 };
 $('orderSample').onclick=()=>{if((state.ad||state.sales||state.orders)&&!state.demo&&!(state.orders?.demo&&!state.ad&&!state.sales)&&!confirm('แทนข้อมูลที่เปิดอยู่ด้วยตัวอย่างหรือไม่?'))return;state={};$('sample').click();if(!state.demo)return;try{put(template+'A01,2026-12-01,โมบายหัวใจ,ชำระเงินแล้ว,199,1\nA02,2026-12-02,โมบายหัวใจ,รอชำระเงิน,199,1\nA03,2026-12-03,โคมไฟสวน,ชำระแล้ว,398,2\nA04,2026-12-03,โคมไฟสวน,คืนเงินแล้ว,199,1\n','ตัวอย่างออเดอร์',true);}catch(e){explain(e);}};
 $('orderTemplate').onclick=()=>csv('แม่แบบออเดอร์.csv',template);
 $('orderExport').onclick=()=>csv('สรุปออเดอร์รายสินค้า.csv',headers.map(safeOrderCSV).join(',')+'\r\n'+snapshot.map(r=>allCols(r).map(safeOrderCSV).join(',')).join('\r\n'));
 display();
})();


function combineMetaAccounts(results,since,until){
 const keys=new Set(), lines=[], sourceAccounts=[], campaignAccounts=Object.create(null);
 const q=x=>'"'+String(x).replaceAll('"','""')+'"';
 for(const {account,rows} of results){
  let amount=0;
  for(const r of rows){
   const id=String(r.id??''), d=day(r.date), spend=num(r.spend);
   if(!/^\d+$/.test(id)||!d||d<since||d>until||!Number.isFinite(spend)||spend<0)throw Error('ข้อมูลค่าแอดไม่สมบูรณ์ใน '+account.name);
   const key=d+'|'+id;
   if(keys.has(key))throw Error('พบแคมเปญและวันที่ซ้ำในชุดค่าแอด จึงยังไม่รวมยอด');
   keys.add(key);campaignAccounts[id]=account.name;amount+=spend;lines.push([d,id,q(r.campaign??''),spend].join(','));
  }
  sourceAccounts.push({id:account.id,name:account.name,count:rows.length,amount});
 }
 if(!lines.length)return null;
 const next=importCSV('Date,Campaign ID,Campaign name,Amount spent (THB)\n'+lines.join('\n'),'ad');
 if(next.skipped||next.count!==lines.length)throw Error('ข้อมูลจาก Meta อ่านไม่ครบ');
 return {...next,sourceAccounts,campaignAccounts,sourceRange:{from:since,to:until}};
}

;(()=>{
 let pool=[],busy=false,inputs=[];
 const status=x=>{$('metaStatus').textContent=x;};
 const freeze=v=>{busy=v;for(const id of ['metaOld','metaRead','metaSelectAll','metaFrom','metaTo'])$(id).disabled=v;for(const x of inputs)x.disabled=v;};
 async function read(path,params){
  const r=await fetch('/api/meta-product-report/'+path+(params?'?'+new URLSearchParams(params):''),{cache:'no-store',credentials:'same-origin',headers:{Accept:'application/json'}});
  const j=await r.json();if(!r.ok||!Array.isArray(j.data))throw Error(j.error||'ยังดึงรายงานไม่ได้');
  return j.data;
 }
 const ids=()=>new Set(inputs.filter(x=>x.checked).map(x=>x.value));
 function period(){
  if($('metaFrom').value&&$('metaTo').value)return;
  const v=Object.fromEntries(new Intl.DateTimeFormat('fr-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
  $('metaFrom').value=$('metaTo').value=new Date(Date.parse(v.year+'-'+v.month+'-'+v.day)-86400000).toISOString().slice(0,10);
 }
 function normalizeTimezone(t){try{return t?new Intl.DateTimeFormat('en',{timeZone:t}).resolvedOptions().timeZone:null;}catch{return null;}}
 $('metaSelectAll').onclick=()=>{if(!busy)for(const input of inputs)input.checked=true;};
 $('metaOld').onclick=async()=>{
  if(busy)return;freeze(true);status('กำลังตรวจสิทธิ์จาก Meta…');
  try{
   const rows=await read('accounts'), previous=ids();
   if(!previous.size)for(const x of state.ad?.sourceAccounts??[])previous.add(x.id);
   pool=[...new Map(rows.filter(x=>x.currency==='THB'&&x.id).map(x=>[x.id,x])).values()];$('metaFields').hidden=!pool.length;
   const missing=['BU1-4','BU1-5','BU1-7'].filter(x=>!pool.some(p=>p.name===x));
   inputs=[];$('metaAccount').replaceChildren(...pool.map(x=>{
    const label=el('label');label.className='check';
    const input=el('input');input.type='checkbox';input.value=x.id;input.checked=previous.has(x.id);inputs.push(input);
    label.append(input,el('span',x.name+' · '+x.id.slice(-4)+(x.timezone?' · '+x.timezone:'')));return label;
   }));
   if(inputs.length===1)inputs[0].checked=true;
   if(pool.length)period();
   status('อ่านรายการบัญชีได้ '+pool.length+' บัญชี'+(missing.length?' · ยังไม่พบสิทธิ์หรือบัญชีสกุลบาทสำหรับ '+missing.join(', '):''));
  }catch(e){status(e.message);}finally{freeze(false);}
 };
 $('metaRead').onclick=async()=>{
  if(busy)return;const checked=ids(), accounts=pool.filter(x=>checked.has(x.id)),since=$('metaFrom').value,until=$('metaTo').value;
  if(!accounts.length||!since||!until||since>until||Date.parse(until)-Date.parse(since)>30*86400000){status('เลือกอย่างน้อย 1 บัญชีและช่วงวันที่ไม่เกิน 31 วัน');return;}
  const zones=new Set(accounts.map(x=>normalizeTimezone(x.timezone)));
  if(accounts.length>1&&(zones.size>1||zones.has(null))){status('บัญชีที่จะรวมต้องมีเขตเวลาเดียวกันและระบุเขตเวลาครบ เพื่อไม่ให้ยอดรายวันคลาดเคลื่อน');return;}
  if(state.ad&&!state.demo&&!confirm('แทนชุดค่าแอดเดิมด้วยยอดรวมจากบัญชีที่เลือกและช่วงวันที่นี้หรือไม่? ออเดอร์จะไม่เปลี่ยน'))return;
  freeze(true);status('กำลังดึงค่าแอดจาก '+accounts.length+' บัญชี…');
  try{
   const settled=[];
   // The existing read endpoint allows at most two concurrent requests.
   for(let i=0;i<accounts.length;i+=2){
    settled.push(...await Promise.allSettled(accounts.slice(i,i+2).map(x=>read('insights',{account:x.id,since,until}))));
   }
   const failed=accounts.filter((x,i)=>settled[i].status==='rejected');
   if(failed.length){
    const error=settled.find(x=>x.status==='rejected').reason;
    throw Error('ดึงไม่ครบ: '+failed.map(x=>x.name).join(', ')+' ('+(error?.message||'Meta ไม่ตอบกลับ')+')');
   }
   const next=combineMetaAccounts(accounts.map((account,i)=>({account,rows:settled[i].value})),since,until);
   if(!next){status('Meta ไม่ส่งแถวค่าแอดจากบัญชีที่เลือกในช่วงนี้ ไม่เปลี่ยนรายงานเดิม');return;}
   if(state.demo)state={};
   state.ad={...next,name:'Meta · '+accounts.map(x=>x.name).join(' + ')+' · '+since+' ถึง '+until};
   dateReset();$('from').value=since;$('to').value=until;state.filters={from:since,to:until,vat:$('vat').checked};save();show();
   const spend=calc(next.data,null,since,until,false).spent;
   status('รวม '+accounts.length+' บัญชี · '+cash(spend)+' ก่อน VAT · '+next.sourceAccounts.map(x=>x.name+': '+(x.count?cash(x.amount):'ไม่มีแถวค่าแอด')).join(' / '));
  }catch(e){status(e.message+' · ไม่เปลี่ยนรายงานเดิม');}finally{freeze(false);}
 };
})();

function campaignNameRows(ads,from,to,vat,query='',onlyDuplicates=false){
 const groups=new Map();
 const input=H(String(query??'').normalize('NFKC'));
 for(const b of ads?.buckets??[]){
  const c=b.campaign;if(!c||!c.label)continue;
  const groupKey=H(c.label.normalize('NFKC'));
  const use=calc(b.data,null,from,to,vat);
  if(!use.ca)continue;
  const entry=groups.get(groupKey)??{name:c.label,ids:new Map(),total:0,hasUnknownId:false};
  groups.set(groupKey,entry);
  const key=c.id||'unidentified';
  const item=entry.ids.get(key)??{id:c.id,amount:0,products:new Set()};
  entry.ids.set(key,item);item.amount+=use.spent;entry.total+=use.spent;
  if(b.product)item.products.add(b.product);
  if(!c.id)entry.hasUnknownId=true;
 }
 return [...groups].map(([key,g])=>({...g,matched:key.includes(input)||[...g.ids.values()].some(x=>x.id&&H(x.id).includes(input)),idCount:[...g.ids.values()].filter(x=>x.id).length})).filter(x=>x.matched&&(!onlyDuplicates||x.idCount>1)).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'th'));
}

function campaignKeywordTotal(ads,from,to,vat,query){
 const keyword=String(query??'').normalize('NFKC').trim(), term=H(keyword);
 if(!term)return null;
 const matched=campaignNameRows(ads,from,to,vat).filter(g=>H(g.name.normalize('NFKC')).includes(term));
 if(!matched.length)return null;
 return {keyword,amount:matched.reduce((sum,g)=>sum+g.total,0),groupCount:matched.length};
}

function campaignPickedTotal(ads,from,to,vat,ids){
 const selected=new Map();
 for(const b of ads?.buckets??[]){
  const c=b.campaign,id=c?.id;if(!id||!ids.has(id))continue;
  const item=selected.get(id)??{id,name:c.label,account:ads.campaignAccounts?.[id]??'',amount:0};
  item.amount+=calc(b.data,null,from,to,vat).spent;selected.set(id,item);
 }
 const items=[...selected.values()];
 return {items,amount:items.reduce((sum,x)=>sum+x.amount,0)};
}

;(()=>{
 const root=$('campaignMatches');
 const useKeyword=$('useKeywordTotal'), pickedIds=new Set();
 let previousAd;
 function renderPicked(){
  const p=campaignPickedTotal(state.ad,$('from').value,$('to').value,$('vat').checked,pickedIds);
  $('pickedPanel').hidden=!p.items.length;
  $('pickedInfo').textContent='เลือก '+qty(p.items.length)+' แคมเปญ · รวม '+cash(p.amount);
  $('pickedList').replaceChildren(...p.items.map(it=>{
   const li=el('li');const remove=el('button','เอาออก');remove.type='button';remove.className='secondary';remove.style.padding='2px 7px';
   remove.setAttribute('aria-label','เอา '+it.name+' รหัส '+it.id+' ออก');
   remove.onclick=()=>{pickedIds.delete(it.id);render();};
   li.append(el('span',it.name+' · '+[it.account,it.id,cash(it.amount)].filter(Boolean).join(' · ')+' '),remove);return li;
  }));
  $('applyPicked').onclick=()=>{if(p.items.length)window.usePickedShipping?.(p.items.map(x=>x.id));};
 }
 $('clearPicked').onclick=()=>{pickedIds.clear();render();};
 function render(){
  const ads=state.ad,rows=campaignNameRows(ads,$('from').value,$('to').value,$('vat').checked,$('campaignQuery').value,$('campaignDupes').checked);
  if(ads!==previousAd){pickedIds.clear();previousAd=ads;}
  renderPicked();
  const total=campaignKeywordTotal(ads,$('from').value,$('to').value,$('vat').checked,$('campaignQuery').value);
  $('keywordPanel').hidden=!total;
  useKeyword.disabled=!total;
  useKeyword.onclick=total?()=>window.useKeywordShipping?.(total.keyword):null;
  if(total){
   useKeyword.textContent='ใช้ค่าแอดรวม «'+total.keyword+'» · '+cash(total.amount);
   $('keywordInfo').textContent='รวม '+qty(total.groupCount)+' กลุ่มชื่อที่มีคำนี้ ในชุดบัญชีหรือไฟล์และช่วงวันที่ที่เลือก (ไม่จำกัดเฉพาะชื่อซ้ำ)';
  }else $('keywordInfo').textContent='';
  const weak=rows.some(x=>x.hasUnknownId);
  $('campaignInfo').textContent=!ads?'ดึงค่าแอดจาก Meta หรือเลือก CSV ค่าแอดก่อน':
   !ads.buckets?.some(x=>x.campaign)?'ชุดค่าแอดนี้ไม่มีชื่อแคมเปญ ให้ดึงจาก Meta ใหม่ หรือใช้ CSV ที่มี Campaign name และ Campaign ID':
   !rows.length?'ไม่พบแคมเปญตรงคำค้นในช่วงนี้':rows.length+' กลุ่ม'+(rows.length>80?' · แสดง 80 กลุ่มแรก เพิ่มคำค้นเพื่อเจาะจง':'')+(weak?' · บางแถวไม่มีรหัส จึงแยกชื่อซ้ำไม่ได้ทั้งหมด':'');
  const expanded = new Set([...root.querySelectorAll('details[open]')].map(d=>d.dataset.key));
  root.replaceChildren(...rows.slice(0,80).map(g=>{
   const d=el('details');d.className='panel';d.style.padding='10px 14px';d.dataset.key=g.name;d.open=expanded.has(g.name);
   d.append(el('summary',g.name+' · '+(g.idCount?qty(g.idCount)+' รหัส':'ไม่มีรหัส')+' · '+cash(g.total)));
   const ul=el('ul');
   for(const it of g.ids.values()){
    const assigned=[...it.products];
    const key=it.id?'id:'+it.id:'name:'+H(g.name);
    if(!assigned.length&&Object.hasOwn(state.campaignMap??{},key)&&state.campaignMap[key])assigned.push(state.campaignMap[key]);
    const li=el('li'), account=ads.campaignAccounts?.[it.id];
    const description=(it.id||'ไม่มีรหัสในไฟล์')+' · '+(account?account+' · ':'')+cash(it.amount)+(assigned.length?' · '+assigned.join(', '):'');
    if(it.id){
     const label=el('label');label.className='check';
     const input=el('input');input.type='checkbox';input.dataset.pickId=it.id;input.checked=pickedIds.has(it.id);
     input.onchange=()=>{
      if(input.checked)pickedIds.add(it.id);else pickedIds.delete(it.id);
      for(const peer of root.querySelectorAll('input[data-pick-id]'))if(peer.dataset.pickId===it.id)peer.checked=input.checked;
      renderPicked();
     };
     label.append(input,el('span',description));li.append(label);
    }else li.textContent=description;
    ul.append(li);
   }
   const pick=el('button','ใช้ค่าแอดกลุ่มนี้');pick.type='button';pick.className='secondary';pick.onclick=()=>window.useCampaignShipping?.(g);d.append(ul,pick);return d;
  }));
 }
 window.renderCampaignSearch=render;
 $('campaignQuery').oninput=render;
 $('campaignDupes').onchange=render;
 render();
})();

function parseExtraAds(raw){
 const value=String(raw??'').trim().replace(/^฿\s*/,'');
 if(!value)return {amount:0,entered:false};
 if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value))return {amount:null,entered:true};
 const amount=Number(value.replaceAll(',',''));
 return {amount:Number.isSafeInteger(Math.round(amount*100))?amount:null,entered:true};
}

function buildCostTotals({orders, sales, product, from, to, adDays, adSpend, adsRange, salesVat = false}) {
 const filtered=(orders??[]).filter(r=>(!from||r.d>=from)&&(!to||r.d<=to)&&(!product||r.key===product));
 const days=new Set();let countPaid=null,paid=0,unknownPaidAmount=0;
 if(orders){if(filtered.length)countPaid=0;for(const row of filtered)if(row.status==='paid'){countPaid++;days.add(row.d);if(row.amount==null)unknownPaidAmount++;else paid+=row.amount;}}
 else if(sales){for(const [d,[amount,qty]] of Object.entries(sales)){if((from&&d<from)||(to&&d>to))continue;countPaid=(countPaid??0)+qty;paid+=amount;if(qty>0||amount!==0)days.add(d);}}
 const shipping=countPaid==null?null:countPaid*18;
 const revenue=countPaid==null||unknownPaidAmount?null:paid;
 const outputVat=revenue==null?null:salesVat?Math.round(revenue*700/107)/100:0;
 const netSales=revenue==null?null:Math.round((revenue-outputVat)*100)/100;
 const pre=netSales==null?null:Math.round((netSales-shipping)*100)/100;
 const sufficient=[...days].every(d=>adsRange?adsRange.from<=d&&d<=adsRange.to:adDays.has(d));
 const post=pre==null||adSpend==null||!sufficient?null:Math.round((pre-adSpend)*100)/100;
 return {countPaid,shipping,revenue,outputVat,netSales,pre,post,sufficient,unknownPaidAmount};
}

;(()=>{
 const choice=$('costAdChoice'), salesVat=$('salesVat'), extraAds=$('extraAds');
 let extraScope, extraSource;
 extraAds.oninput=()=>render();
 salesVat.checked=state.salesVat!==false;
 salesVat.onchange=()=>{state.salesVat=salesVat.checked;save();render();};
 const groupID=x=>'name:'+H(x.name.normalize('NFKC'));
 const signature=()=>JSON.stringify([state.ad?.name??null,Object.keys(state.ad?.data??{}).sort(),state.ad?.count??null]);
 let chosen='', origin='', savedKeyword='', activePickIds=new Set(), pickSource;
 const cashx=v=>v==null?'—':cash(v);
 function render(){
  const from=$('from').value,to=$('to').value,vat=$('vat').checked;
  const product=$('productSelect').value,g=productView(state.ad,state.sales,state.campaignMap??{}).groups.get(product);
  const ads=state.ad, currentExtraScope=JSON.stringify([product,from,to]);
  if(currentExtraScope!==extraScope||extraSource!==ads){extraAds.value='';extraScope=currentExtraScope;extraSource=ads;}
  if(pickSource!==ads){activePickIds.clear();if(chosen==='picked')chosen='';pickSource=ads;}
  if(origin!==signature()){chosen='';savedKeyword='';origin=signature();}
  const metaRange=ads?.sourceRange??(/^(Meta · .* · )(\d{4}-\d{2}-\d{2}) ถึง (\d{4}-\d{2}-\d{2})$/.test(ads?.name??'')?{from:ads.name.match(/\d{4}-\d{2}-\d{2} ถึง \d{4}-\d{2}-\d{2}$/)[0].slice(0,10),to:ads.name.slice(-10)}:null);
  const choices=new Map();
  if(g?.ad&&product!=='unassigned'){
   const r=calc(g.ad,null,from,to,vat);
   if(r.ca||metaRange)choices.set('matched',{label:'แอดที่จับคู่กับ '+g.label,amount:r.spent,days:Object.keys(ads?.data??{})});
  }
  if(ads?.data){
   const all=calc(ads.data,null,from,to,vat);
   if(all.ca||metaRange)choices.set('all',{label:'ค่าแอดทั้งหมดในชุดที่โหลด',amount:all.spent,days:Object.keys(ads.data)});
   const keyword=campaignKeywordTotal(ads,from,to,vat,savedKeyword);
   if(keyword)choices.set('keyword',{label:'รวม «'+keyword.keyword+'» ('+qty(keyword.groupCount)+' กลุ่มชื่อ)',amount:keyword.amount,days:Object.keys(ads.data)});
   if(activePickIds.size){
    const pick=campaignPickedTotal(ads,from,to,vat,activePickIds);
    if(pick.items.length)choices.set('picked',{label:'รวม '+qty(pick.items.length)+' แคมเปญที่เลือก',detail:pick.items.map(x=>x.name+(x.account?' ('+x.account+')':'')).join(' + '),amount:pick.amount,days:Object.keys(ads.data)});
   }
   for(const hit of campaignNameRows(ads,from,to,vat,'',false)){
    choices.set(groupID(hit),{label:hit.name,amount:hit.total,days:Object.keys(ads.data)});
   }
  }
  if(!choices.has(chosen))chosen='';
  choice.replaceChildren(new Option('เลือกยอดค่าแอด',''),...[...choices].map(([id,x])=>new Option(x.label+' · '+cashx(x.amount),id)));
  choice.value=chosen;
  const src=choices.get(chosen),orders=state.orders?.model?.data;
  const extra=parseExtraAds(extraAds.value);
  const totalAds=src&&extra.amount!=null?Math.round((src.amount+extra.amount)*100)/100:null;
  extraAds.setAttribute('aria-invalid',String(extra.amount==null));
  $('extraAdsStatus').textContent=extra.amount==null?'กรอกจำนวนเงินไม่ติดลบและทศนิยมไม่เกิน 2 ตำแหน่ง':extra.entered&&!src?'เลือกค่าแอดหลักก่อนจึงจะรวมยอดเพิ่มได้':'';
  const data=buildCostTotals({orders,sales:product?g?.sales:state.sales?.data,product,from,to,adDays:new Set(src?.days??[]),adSpend:totalAds,adsRange:metaRange,salesVat:salesVat.checked});
  const tiers=productTierTotals(orders,state.tierCosts??{},{product,from,to,tierQuantities:state.tierQuantities});
  const margin=data.post!==null&&tiers.total!==null?Math.round((data.post-tiers.total)*100)/100:null;
  window.dailyHistoryAd={product,from,to,vat,chosen,label:src?.label??null,total:totalAds,
   coverage:!!src&&(metaRange?(metaRange.from<=from&&metaRange.to>=to):src.days.includes(from))};
  const vals=[['ออเดอร์ชำระแล้ว',data.countPaid==null?'—':qty(data.countPaid)],['ยอดชำระแล้ว',cashx(data.revenue)],...(salesVat.checked?[['VAT ขาย (ยอดชำระ × 7/107)',cashx(data.outputVat)],['ยอดขายไม่รวม VAT',cashx(data.netSales)]]:[]),['ค่าส่ง (18 บาท/ออเดอร์)',cashx(data.shipping)],['เหลือก่อนหักค่าแอด',cashx(data.pre)],['ค่าแอดที่เลือก',cashx(src?.amount)],['ค่าแอดกรอกเพิ่ม',cashx(extra.amount)],['ค่าแอดรวมหักจากยอดขาย',cashx(totalAds)],['เหลือหลัง VAT ขาย ค่าส่ง และค่าแอด',cashx(data.post)],['ต้นทุนสินค้ารวม',cashx(tiers.total)],['เหลือหลังหักต้นทุนสินค้า',cashx(margin)]];
  $('costCards').replaceChildren(...vals.map(([n,v])=>{const c=el('article');c.className='card';c.append(el('span',n),el('strong',v));return c;}));
  const label=product?$('productSelect').selectedOptions[0]?.textContent:'รวมสินค้าที่แสดง';
  $('costScope').textContent='ออเดอร์: '+label+' · '+(src?'ค่าแอด: '+src.label+(src.detail?' · '+src.detail:'')+(vat?' (รวม VAT ตามที่เลือก)':''):'เลือกยอดค่าแอดที่ตรงกับออเดอร์ก่อน')+((chosen.startsWith('name:')||chosen==='keyword'||chosen==='picked')&&!product?' · กำลังหักค่าแอดที่เลือกจากออเดอร์ทุกสินค้าที่แสดง':'')+(data.unknownPaidAmount?' · ออเดอร์ชำระแล้วบางรายการไม่มียอดเงิน':'')+(src&&!data.sufficient?' · ค่าแอดไม่ครอบคลุมวันของออเดอร์ที่ชำระแล้ว จึงยังไม่สรุปยอดหลังหัก':'')+((chosen==='all'&&product)?' · ระวัง: นี่คือค่าแอดทั้งหมด แต่กำลังดูออเดอร์เฉพาะสินค้า':'');
 }
 window.renderShippingSummary=render;
 function showSelection(){
  render();if(choice.value){$('shippingSummary').scrollIntoView({behavior:'smooth'});choice.focus({preventScroll:true});}
 }
 window.useCampaignShipping=g=>{origin=signature();chosen=groupID(g);showSelection();};
 window.useKeywordShipping=keyword=>{origin=signature();savedKeyword=keyword;chosen='keyword';showSelection();};
 window.usePickedShipping=ids=>{origin=signature();pickSource=state.ad;activePickIds=new Set(ids);chosen='picked';showSelection();};
 choice.onchange=()=>{chosen=choice.value;origin=signature();render();};
 render();
})();

function orderTierKey(key,price){return JSON.stringify([key,Math.round(price*100)/100]);}
function rememberTierQuantities(previous,rows){
 const result={...previous};
 for(const r of rows??[]){
  if(r.status!=='paid'||r.amount==null||!r.key||r.key==='unassigned'||String(r.label??'').startsWith('ยังไม่ระบุสินค้า'))continue;
  if(!Number.isInteger(r.q)||r.q<1||r.q>9999)continue;
  const key=orderTierKey(r.key,r.amount);
  if(!Object.hasOwn(result,key))result[key]=r.q;
  else if(result[key]!==r.q)result[key]=null; // Conflicting quantities cannot be inferred from price.
 }
 return result;
}
function productTierTotals(rows,rules,{product='',from='',to='',tierQuantities={}}={}){
 const known=rememberTierQuantities(tierQuantities,rows);
 const map=new Map();let unknown=0;
 for(const r of rows??[]){
  if(r.status!=='paid'||(product&&r.key!==product)||(from&&r.d<from)||(to&&r.d>to))continue;
  if(r.amount==null){unknown++;continue;}
  const price=Math.round(r.amount*100)/100, key=orderTierKey(r.key,price);
  const item=map.get(key)??{key,product:r.label,price,orders:0,observedUnits:0,missingUnits:0};
  map.set(key,item);item.orders++;if(Number.isInteger(r.q)&&r.q>0)item.observedUnits+=r.q;else item.missingUnits++;
 }
 let amount=0, units=0, incomplete=unknown;
 const items=[...map.values()].sort((a,b)=>a.product.localeCompare(b.product,'th')||a.price-b.price).map(r=>{
  const v=rules[r.key]??{};
  const manualUnits=String(v.units??'').trim();
  const inferredUnits=known[r.key];
  const rawUnits=manualUnits||(inferredUnits!=null?String(inferredUnits):r.price===199&&!Object.hasOwn(known,r.key)?'1':'');
  const unitHint=!manualUnits&&inferredUnits!=null?'จำนวนจากออเดอร์สินค้าและยอดเดียวกัน':!manualUnits&&Object.hasOwn(known,r.key)&&inferredUnits==null?'ยอดนี้เคยมีจำนวนชิ้นต่างกัน กรุณากรอกเอง':'';
  const rawUnitCost=v.cost??'';
  const unitsPerOrder=/^[1-9]\d{0,3}$/.test(String(rawUnits))?Number(rawUnits):null;
  const unitCost=/^\d{1,8}(?:\.\d{1,2})?$/.test(String(rawUnitCost))?Number(rawUnitCost):null;
  const totalUnits=r.missingUnits?(unitsPerOrder===null?null:r.observedUnits+r.missingUnits*unitsPerOrder):r.observedUnits;
  const cost=totalUnits==null||unitCost==null?null:Math.round(totalUnits*unitCost*100)/100;
  if(cost==null)incomplete++;else{amount+=cost;units+=totalUnits;}
  return {...r,rawUnits,rawUnitCost,unitHint,totalUnits,cost};
 });
 return {items,unknown,incomplete,total:items.length&&!incomplete?Math.round(amount*100)/100:null,units:items.length&&!incomplete?units:null};
}

;(()=>{
 function renderTierCosts(){
  const root=$('tierCostRows'), rows=state.orders?.model?.data??[];
  const r=productTierTotals(rows,state.tierCosts??{},{product:$('productSelect').value,from:$('from').value,to:$('to').value,tierQuantities:state.tierQuantities});
  root.replaceChildren(...r.items.map(it=>{
   const row=el('tr');
   const td=(x)=>el('td',x);
   row.append(td(it.product),td(cash(it.price)),td(qty(it.orders)));
   const input=(kind,label,val,disabled)=>{
    const box=td();const f=el('input');f.type='number';f.min=kind==='units'?'1':'0';f.step=kind==='units'?'1':'0.01';f.max=kind==='units'?'9999':'99999999';f.style.width='7rem';f.value=val;f.disabled=disabled;f.setAttribute('aria-label',label+' '+it.product+' '+cash(it.price));f.placeholder='กรอก';if(kind==='units'&&it.unitHint){f.title=it.unitHint;f.setAttribute('aria-description',it.unitHint);}
    f.onchange=()=>{state.tierCosts={...(state.tierCosts??{}),[it.key]:{...(state.tierCosts?.[it.key]??{}),[kind]:f.value}};save();renderTierCosts();window.renderShippingSummary?.();};box.append(f);return box;
   };
   row.append(input('units','ชิ้นต่อออเดอร์',it.rawUnits,!it.missingUnits),input('cost','ต้นทุนต่อชิ้น',it.rawUnitCost,false),td(it.totalUnits==null?'—':qty(it.totalUnits)),td(it.cost==null?'—':cash(it.cost)));return row;
  }));
  $('tierCostStatus').textContent=r.items.length?'ต้นทุนสินค้ารวม: '+(r.total==null?'ยังกรอกไม่ครบ':cash(r.total))+(r.unknown?' · บางออเดอร์ชำระแล้วไม่มีจำนวนเงิน จึงยังไม่ทราบกลุ่มราคา':''):'วางรายการออเดอร์ที่มียอดชำระรายรายการก่อน ไฟล์ยอดรวมรายวันแยกต้นทุนตามราคาไม่ได้';
 }
 window.renderTierCosts=renderTierCosts;renderTierCosts();
})();


const dailyHistoryKey='ohm-meta-sales-history-v1';
function getDailyHistory(){
 const raw=localStorage.getItem(dailyHistoryKey);
 if(!raw)return new Map();
 const rows=JSON.parse(raw);
 if(!Array.isArray(rows))throw Error('เปิดประวัติไม่ได้');
 return new Map(rows.filter(r=>r&&r.day&&r.product&&r.label).map(r=>[JSON.stringify([r.day,r.product]),r]));
}
function dailyReportSnapshot({day,product,orders,ad,salesVat,rules,tierQuantities,demo=false}){
 if(demo)throw Error('ข้อมูลตัวอย่างจะไม่ถูกบันทึก');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('เลือกวันที่เดียวในตัวกรองก่อนบันทึก');
 const rows=(orders??[]).filter(r=>r.d===day&&(!product||r.key===product));
 if(!rows.length)throw Error('ไม่พบออเดอร์ในวันที่และสินค้าที่เลือก');
 const keys=[...new Set(rows.map(r=>r.key))];
 if(keys.length!==1)throw Error('เลือกสินค้าทีละตัวในช่อง “มุมมองสินค้า” ก่อนบันทึก');
 const k=keys[0],label=rows[0].label;
 if(!k||!label||k==='unassigned'||label.startsWith('ยังไม่ระบุสินค้า'))throw Error('ระบุชื่อสินค้าตอนนำเข้าออเดอร์ก่อนบันทึก');
 const adOK=ad&&ad.from===day&&ad.to===day&&ad.product===product&&ad.coverage&&ad.total!=null&&ad.chosen!=='all';
 const a=adOK?ad.total:null;
 const data=buildCostTotals({orders:rows,product:k,from:day,to:day,adDays:new Set(a==null?[]:[day]),adSpend:a,salesVat});
 const tiers=productTierTotals(rows,rules??{},{product:k,from:day,to:day,tierQuantities});
 const round=x=>Math.round(x*100)/100;
 return {day,product:k,label,count:rows.length,paid:data.countPaid,revenue:data.revenue==null?null:round(data.revenue),
  shipping:data.shipping,vat:data.outputVat,ad:a,adLabel:adOK?ad.label:null,
  cost:tiers.total,profit:data.post!=null&&tiers.total!=null?round(data.post-tiers.total):null,
  savedAt:new Date().toISOString()};
}

function summarizeDailyProfit(records){
 let cents=0, complete=0;
 for(const r of records){
  if(!Number.isFinite(r.profit))continue;
  cents+=Math.round(r.profit*100);complete++;
 }
 return {total:complete?cents/100:null,complete,incomplete:records.length-complete};
}

;(()=>{
 const saveBtn=$('saveDailyReport'), target=$('dailyHistoryRows'), msg=$('dailyHistoryStatus');
 const dayFilter=$('dailyHistoryDate'), productFilter=$('dailyHistoryProduct'), hint=$('dailyHistoryHint');
 const profitTotal=$('dailyProfitTotal'), profitNote=$('dailyProfitNote');
 if(!saveBtn||!target||!msg||!dayFilter||!productFilter||!hint)return;
 function render(resetProduct=false){
  const records=[...getDailyHistory().values()];
  if(resetProduct){
   const current=productFilter.value, products=new Map(records.map(x=>[x.product,x.label]));
   productFilter.replaceChildren(new Option('ทุกสินค้า',''),...[...products].sort((a,b)=>a[1].localeCompare(b[1],'th')).map(([k,label])=>new Option(label,k)));
   if(products.has(current))productFilter.value=current;
  }
  const visible=records.filter(r=>(!dayFilter.value||dayFilter.value===r.day)&&(!productFilter.value||productFilter.value===r.product));
  visible.sort((a,b)=>b.day.localeCompare(a.day)||a.label.localeCompare(b.label,'th'));
  const gain=summarizeDailyProfit(visible);
  if(profitTotal&&profitNote){
   profitTotal.textContent=cash(gain.total);
   profitNote.textContent=gain.complete?'รวมจาก '+qty(gain.complete)+' รายการวัน–สินค้า'+(gain.incomplete?' · ยังไม่รวม '+qty(gain.incomplete)+' รายการที่คำนวณไม่ครบ':''):
    (gain.incomplete?'ยังคำนวณกำไรไม่ได้ '+qty(gain.incomplete)+' รายการ':'ยังไม่มีประวัติในตัวกรองนี้');
  }
  target.replaceChildren(...visible.map(r=>{
   const tr=el('tr');
   tr.append(...[r.day,r.label,qty(r.paid),cash(r.revenue),cash(r.vat),cash(r.shipping),cash(r.ad),cash(r.cost),cash(r.profit)].map(x=>el('td',x)));
   return tr;
  }));
  hint.textContent=visible.length?'แสดง '+qty(visible.length)+' รายการ · — คือยังไม่มีข้อมูล ไม่ใช่ 0 บาท':records.length?'ไม่พบรายการตามตัวกรอง':'ยังไม่มีประวัติที่บันทึก';
 }
 function safeRender(reset){try{render(reset);}catch{hint.textContent='อ่านประวัติในเบราว์เซอร์นี้ไม่ได้';if(profitTotal)profitTotal.textContent='—';if(profitNote)profitNote.textContent='';}}
 dayFilter.onchange=()=>safeRender(false);
 productFilter.onchange=()=>safeRender(false);
 saveBtn.onclick=()=>{
  try{
   const from=$('from').value,to=$('to').value;
   const row=dailyReportSnapshot({day:from&&from===to?from:'',product:$('productSelect').value,orders:state.orders?.model?.data,
    ad:window.dailyHistoryAd,salesVat:!!$('salesVat').checked,rules:state.tierCosts,tierQuantities:state.tierQuantities,
    demo:!!(state.demo||state.orders?.demo)});
   const history=getDailyHistory(), key=JSON.stringify([row.day,row.product]), old=history.get(key);
   const omissions=[row.ad==null?'ค่าแอดของสินค้า':null,row.cost==null?'ต้นทุน':null,row.revenue==null?'ยอดชำระ':null].filter(Boolean);
   if(old&&!confirm('แทนประวัติ '+row.label+' วันที่ '+row.day+' ด้วยยอดที่แสดงหรือไม่?'+(omissions.length?' รอบนี้ยังไม่มี '+omissions.join(' และ '):'')))return;
   history.set(key,row);
   try{localStorage.setItem(dailyHistoryKey,JSON.stringify([...history.values()]));}
   catch{throw Error('บันทึกไม่ได้ เบราว์เซอร์ปิดการจัดเก็บหรือพื้นที่เต็ม ประวัติเดิมไม่ถูกเปลี่ยน');}
   dayFilter.value='';productFilter.value='';safeRender(true);
   msg.textContent='บันทึก '+row.label+' วันที่ '+row.day+' แล้ว'+(omissions.length?' · ยังไม่มียอด '+omissions.join(' และ '):'');
  }catch(e){msg.textContent=e.message;}
 };
 safeRender(true);
})();
