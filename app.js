const OCR_PROXY=''; // URL proxy AI Vision (nếu có). KHÔNG đặt API key ở đây.
const $=s=>document.querySelector(s);
const el=(tag,text,props)=>Object.assign(document.createElement(tag),{textContent:text||''},props); // chống XSS
const btn=(text,fn)=>el('button',text,{type:'button',onclick:fn});
let db, rems=[], assets=[], photos=[];

// --- IndexedDB ---
const done=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const store=(n,mode='readonly')=>db.transaction(n,mode).objectStore(n);
const put=(n,o)=>done(store(n,'readwrite').put(o));
const del=(n,id)=>done(store(n,'readwrite').delete(id));
async function load(){rems=await done(store('rem').getAll());assets=await done(store('asset').getAll());render()}
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);

// --- Lịch lặp ---
function nextAfter(r,from){
  const s=new Date(r.date);
  if(r.rule==='once')return s>from?+s:0;
  const d=new Date(Math.max(from,+s));
  d.setHours(s.getHours(),s.getMinutes(),0,0);
  for(let i=0;i<64;i++,d.setDate(d.getDate()+1)){
    const hit=r.rule==='daily'||(r.rule==='weekly'&&r.days.includes(d.getDay()))||(r.rule==='monthly'&&d.getDate()===s.getDate());
    if(hit&&d>from&&d>=s)return +d;
  }
  return 0;
}

// --- .ics (RFC 5545) ---
const esc=s=>String(s).replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
const stamp=s=>s.replace(/[-:]/g,'')+'00';
function fold(line){ // tối đa 75 byte mỗi dòng
  let out='',len=0;
  for(const c of line){const n=new TextEncoder().encode(c).length; if(len+n>74){out+='\r\n ';len=1} out+=c;len+=n}
  return out;
}
function ics(list){
  const now=new Date().toISOString().replace(/[-:]|\.\d{3}/g,'');
  const L=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//NhacBaoHanh//VI','CALSCALE:GREGORIAN'];
  for(const r of list){
    const first=r.rule==='once'?new Date(r.date):new Date(nextAfter(r,new Date(r.date)-1));
    L.push('BEGIN:VEVENT',`UID:${r.id}@nhacbaohanh`,`DTSTAMP:${now}`,`DTSTART:${stamp(local(first))}`,'DURATION:PT15M',`SUMMARY:${esc(r.title)}`);
    if(r.rule==='daily')L.push('RRULE:FREQ=DAILY');
    if(r.rule==='weekly')L.push('RRULE:FREQ=WEEKLY;BYDAY='+r.days.map(d=>['SU','MO','TU','WE','TH','FR','SA'][d]).join(','));
    if(r.rule==='monthly')L.push('RRULE:FREQ=MONTHLY');
    L.push('BEGIN:VALARM','ACTION:DISPLAY',`DESCRIPTION:${esc(r.title)}`,'TRIGGER:PT0M','END:VALARM','END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n')+'\r\n';
}
function download(name,text,type){
  const a=el('a','',{href:URL.createObjectURL(new Blob([text],{type})),download:name});
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
const toCalendar=list=>list.length?download('lich-nhac.ics',ics(list),'text/calendar;charset=utf-8'):alert('Không có lịch nào ở tương lai.');

// --- Giọng nói ---
let rec;
function listen(input){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  const fail=()=>{$('#msg').textContent='Không dùng được micro ở đây. Chạm vào ô chữ rồi bấm micro trên bàn phím iPhone.';input.focus()};
  if(!SR)return fail();
  if(rec){rec.stop();return}
  rec=new SR();rec.lang='vi-VN';rec.interimResults=true;
  rec.onresult=e=>input.value=[...e.results].map(r=>r[0].transcript).join('');
  rec.onerror=fail;
  rec.onend=()=>{rec=null;input.dispatchEvent(new Event('input'))};
  $('#msg').textContent='Đang nghe… bấm lại để dừng.';
  try{rec.start()}catch{rec=null;fail()}
}

// --- Ảnh & OCR ---
async function compress(file){
  const img=new Image(), url=URL.createObjectURL(file);
  img.src=url;await img.decode();
  const k=Math.min(1,1600/Math.max(img.width,img.height));
  const c=el('canvas','',{width:img.width*k,height:img.height*k});
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);
  return new Promise(ok=>c.toBlob(ok,'image/jpeg',0.7));
}
async function ocr(blobs){
  if(OCR_PROXY){
    const f=new FormData();blobs.forEach(b=>f.append('images',b));
    const r=await fetch(OCR_PROXY,{method:'POST',body:f});if(!r.ok)throw Error('proxy');
    return (await r.json()).text;
  }
  if(!window.Tesseract)await new Promise((ok,no)=>document.head.append(el('script','',{src:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',onload:ok,onerror:no})));
  const w=await Tesseract.createWorker('vie+eng');
  try{let t='';for(const b of blobs)t+=(await w.recognize(b)).data.text+'\n';return t}
  finally{await w.terminate()}
}
async function pickImages(e){
  const files=[...e.target.files];e.target.value='';
  if(!files.length)return;
  $('#msg').textContent='Đang đọc ảnh… lần đầu cần mạng và hơi lâu.';
  try{
    for(const f of files)photos.push(await compress(f));
    const text=(await ocr(photos)).trim();
    if(text.length<10)throw Error('blur');
    $('#msg').textContent=`Đã đọc ${photos.length} ảnh. Chọn thêm để gộp, hoặc kiểm tra form.`;
    confirmForm(/bảo hành|serial|s\/n|hóa đơn|model/i.test(text),text);
  }catch{$('#msg').textContent='Không đọc được chữ. Kiểm tra mạng hoặc chụp lại rõ hơn (bấm Xóa ảnh trước).'}
}

// --- Form xác nhận / sửa ---
const F={
  rem:[['title','Nội dung'],['date','Thời gian','datetime-local'],['rule','Lặp lại','select'],['days','Thứ (khi lặp tuần)','days']],
  asset:[['name','Tên khách'],['phone','SĐT','tel'],['product','Thiết bị'],['model','Model'],['serial','Serial'],['purchase','Ngày mua','date'],['expiry','Hết hạn bảo hành','date'],['note','Ghi chú','area']]
};
function confirmForm(warranty,source,old){
  const kind=warranty?'asset':'rem', data=old||(warranty?parseAsset(source):parseReminder(source));
  const form=$('#form'), get={};
  form.replaceChildren(el('h2','Kiểm tra trước khi lưu'),el('p',data.warn,{className:'warn'}));
  for(const [key,label,type] of F[kind]){
    const wrap=el('label',label);let i;
    if(type==='select'){
      i=el('select');[['once','Một lần'],['daily','Mỗi ngày'],['weekly','Mỗi tuần'],['monthly','Mỗi tháng']].forEach(([v,n])=>i.append(el('option',n,{value:v})));
    }else if(type==='days'){
      const boxes=[1,2,3,4,5,6,0].map(d=>{const c=el('input','',{type:'checkbox',value:d,checked:data.days?.includes(d)});const s=el('span',d?'T'+(d+1):'CN');s.prepend(c);wrap.append(s);return c});
      get[key]=()=>boxes.filter(c=>c.checked).map(c=>+c.value);form.append(wrap);continue;
    }else i=el(type==='area'?'textarea':'input','',type&&type!=='area'?{type}:{});
    i.value=data[key]||'';get[key]=()=>i.value.trim();wrap.append(i);form.append(wrap);
  }
  const save=async()=>{
    const o={id:old?.id||uid()};for(const k in get)o[k]=get[k]();
    if(warranty){
      if(!o.name)return alert('Cần tên khách.');
      o.photos=[...(old?.photos||[]),...photos];
      await put('asset',o);
      for(const r of rems.filter(r=>r.assetId===o.id))await del('rem',r.id);
      for(const before of [30,7]){
        if(!o.expiry)break;
        const d=new Date(o.expiry+'T09:00');d.setDate(d.getDate()-before);
        if(d>new Date())await put('rem',{id:`${o.id}-${before}`,assetId:o.id,title:`Còn ${before} ngày hết bảo hành: ${o.name} ${o.phone} - ${o.product}`,date:local(d),rule:'once',days:[],next:+d});
      }
    }else{
      if(!o.title||!o.date)return alert('Cần nội dung và thời gian.');
      if(o.rule==='weekly'&&!o.days.length)o.days=[new Date(o.date).getDay()];
      o.next=nextAfter(o,new Date());
      if(!o.next)return alert('Thời gian phải ở tương lai.');
      o.assetId=old?.assetId;
      await put('rem',o);
    }
    photos=[];$('#text').value='';$('#dlg').close();await load();
  };
  form.append(btn('Lưu',save),btn('Hủy',()=>$('#dlg').close()));
  if(!old)form.append(btn(warranty?'Chuyển sang Nhắc việc':'Chuyển sang Bảo hành',()=>confirmForm(!warranty,source)),el('pre',source));
  if(!$('#dlg').open)$('#dlg').showModal();
}

// --- Danh sách, tra cứu, thông báo ---
const plain=s=>String(s).normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d').toLowerCase();
function render(){
  const R=$('#rems'),A=$('#assets');R.replaceChildren();A.replaceChildren();
  for(const r of rems.filter(r=>r.next).sort((a,b)=>a.next-b.next)){
    const li=el('li'),due=r.next<=Date.now();li.className=due?'due':'';
    li.append(el('b',r.title),el('small',new Date(r.next).toLocaleString('vi-VN')+' • '+{once:'một lần',daily:'mỗi ngày',weekly:'mỗi tuần',monthly:'mỗi tháng'}[r.rule]));
    if(due)li.append(btn('Hoàn thành',async()=>{r.next=nextAfter(r,new Date());r.alerted=0;await put('rem',r);load()}),
      btn('Báo lại 10 phút',async()=>{r.next=Date.now()+6e5;r.alerted=0;await put('rem',r);load()}));
    li.append(btn('Thêm vào Lịch',()=>toCalendar([r])),btn('Sửa',()=>confirmForm(false,'',r)),
      btn('Xóa',async()=>{if(confirm('Xóa lịch này?')){await del('rem',r.id);load()}}));
    R.append(li);
  }
  let q=plain($('#search').value).trim(), list=assets;
  if(/sap het|thang nay/.test(q))list=assets.filter(a=>a.expiry?.startsWith(ymd(new Date()).slice(0,7)));
  else{q=q.replace(/^(tim )?(ho so )?((anh|chi|khach) )?/,'').replace(/[.?!]+$/,'');list=assets.filter(a=>plain([a.name,a.phone,a.product,a.serial].join(' ')).includes(q))}
  for(const a of list){
    const d=el('details');d.append(el('summary',`${a.name} • ${a.product}`));
    for(const [k,label] of F.asset)d.append(el('p',`${label}: ${a[k]||'—'}`));
    for(const b of a.photos||[])d.append(el('img','',{src:URL.createObjectURL(b),onload:e=>URL.revokeObjectURL(e.target.src)}));
    d.append(btn('Nhắc BH vào Lịch',()=>toCalendar(rems.filter(r=>r.assetId===a.id&&r.next))),btn('Sửa',()=>{photos=[];confirmForm(true,'',a)}),
      btn('Xóa',async()=>{if(!confirm('Xóa hồ sơ và lịch nhắc kèm theo?'))return;for(const r of rems.filter(r=>r.assetId===a.id))await del('rem',r.id);await del('asset',a.id);load()}));
    A.append(d);
  }
}
async function tick(){ // chỉ chạy khi app đang mở
  let changed=false;
  for(const r of rems)if(r.next&&r.next<=Date.now()&&r.alerted!==r.next){
    r.alerted=r.next;await put('rem',r);changed=true;
    if(window.Notification?.permission==='granted')(await navigator.serviceWorker.ready).showNotification('Nhắc việc',{body:r.title,tag:r.id});
  }
  if(changed)render();
}

// --- Sao lưu ---
const toURL=b=>new Promise(ok=>{const f=new FileReader();f.onload=()=>ok(f.result);f.readAsDataURL(b)});
async function backup(){
  const a=await Promise.all(assets.map(async x=>({...x,photos:await Promise.all((x.photos||[]).map(toURL))})));
  download(`sao-luu-${ymd(new Date())}.json`,JSON.stringify({rem:rems,asset:a}),'application/json');
}
async function restore(e){
  try{
    const j=JSON.parse(await e.target.files[0].text());
    if(!Array.isArray(j.rem)||!Array.isArray(j.asset))throw 0;
    for(const x of j.asset){x.photos=await Promise.all((x.photos||[]).filter(u=>u.startsWith('data:image/')).map(async u=>(await fetch(u)).blob()));await put('asset',x)}
    for(const r of j.rem)await put('rem',r);
    await load();alert('Đã nhập xong.');
  }catch{alert('File sao lưu không hợp lệ.')}
  e.target.value='';
}

const open_=indexedDB.open('nhacbaohanh',1);
open_.onupgradeneeded=()=>['rem','asset'].forEach(n=>open_.result.createObjectStore(n,{keyPath:'id'}));
done(open_).then(async d=>{db=d;await load();tick();setInterval(tick,15000)}).catch(()=>$('#msg').textContent='Không mở được bộ nhớ. Đừng dùng chế độ duyệt riêng tư.');
navigator.storage?.persist?.();
navigator.serviceWorker?.register('sw.js');
$('#say').onclick=()=>listen($('#text'));
$('#asRem').onclick=()=>$('#text').value&&confirmForm(false,$('#text').value);
$('#asAsset').onclick=()=>$('#text').value&&confirmForm(true,$('#text').value);
$('#img').onchange=pickImages;
$('#clear').onclick=()=>{photos=[];$('#msg').textContent='Đã xóa ảnh đang chờ.'};
$('#search').oninput=render;
$('#ask').onclick=()=>listen($('#search'));
$('#all').onclick=()=>toCalendar(rems.filter(r=>r.next>Date.now()));
$('#notify').onclick=async()=>$('#msg').textContent=window.Notification?'Thông báo: '+await Notification.requestPermission():'Hãy thêm app ra màn hình chính trước.';
$('#export').onclick=backup;
$('#import').onchange=restore;
