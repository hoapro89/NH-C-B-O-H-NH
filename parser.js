'use strict';
// Phân tích câu tiếng Việt bằng luật (chạy offline)
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const local=d=>`${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const word=s=>new RegExp(`(?<![\\p{L}\\d])(?:${s})(?![\\p{L}\\d])`,'iu');
const norm=t=>t.normalize('NFC').replace(/(?:ngày\s+)?(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})/giu,'$1/$2/$3');
const TIME=/(?<![\d/])(?:lúc\s+)?(\d{1,2})(?:\s*(?:giờ|g(?!\p{L})|h(?!\p{L})|:)\s*(rưỡi|\d{1,2}(?!\d))?|\s+(rưỡi))(?:\s*phút)?/iu;
const DOW={'2':1,hai:1,'3':2,ba:2,'4':3,'tư':3,'5':4,'năm':4,'6':5,'sáu':5,'7':6,'bảy':6};

function parseReminder(raw){
  const t=norm(raw), now=new Date(), warn=[], g=t.match(TIME);
  let h=8, m=0;
  if(g){
    h=+g[1]; const x=(g[2]||g[3]||'0').toLowerCase(); m=x==='rưỡi'?30:+x;
    if(word('chiều|tối').test(t)&&h<12)h+=12;
    else if(word('trưa').test(t)&&h<5)h+=12;
    else if(word('đêm').test(t)){ if(h===12)h=0; else if(h>=9&&h<12)h+=12; }
    if(h>23||m>59){h=8;m=0;warn.push('Giờ không hợp lệ.')}
  } else warn.push('Chưa rõ giờ, tạm đặt 08:00.');
  const days=[...t.matchAll(/thứ\s+(hai|ba|tư|năm|sáu|bảy|[2-7])/giu)].map(x=>DOW[x[1].toLowerCase()]);
  if(/chủ nhật/iu.test(t))days.push(0);
  const rule=word('(mỗi|hằng|hàng) tháng').test(t)?'monthly':
    word('(mỗi|hằng|hàng) (tuần|thứ|chủ nhật)').test(t)?'weekly':
    word('(mỗi|hằng|hàng) (ngày|sáng|trưa|chiều|tối|đêm)').test(t)?'daily':'once';
  const d=new Date(); let explicit=true;
  const dm=t.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/);
  if(dm)d.setFullYear(+dm[3]||now.getFullYear(),dm[2]-1,+dm[1]);
  else if(word('ngày kia').test(t))d.setDate(d.getDate()+2);
  else if(word('(ngày|sáng|trưa|chiều|tối) mai').test(t))d.setDate(d.getDate()+1);
  else if(!word('hôm nay|(sáng|trưa|chiều|tối) nay').test(t)){
    explicit=false;
    if(days.length)d.setDate(d.getDate()+(days[0]-d.getDay()+7)%7);
  }
  d.setHours(h,m,0,0);
  if(d<now&&rule==='once'){
    if(explicit)warn.push('Thời gian đã qua, hãy sửa lại.');
    else d.setDate(d.getDate()+(days.length?7:1));
  }
  let title=t;
  for(const p of [TIME.source,'nhắc (tôi|mình|anh)','(mỗi|hằng|hàng) (ngày|tuần|tháng|sáng|trưa|chiều|tối|đêm)',
    '(mỗi )?(thứ (hai|ba|tư|năm|sáu|bảy|[2-7])|chủ nhật)','hôm nay|ngày mai|ngày kia|(sáng|trưa|chiều|tối) (nay|mai)',
    '(ngày )?\\d{1,2}/\\d{1,2}(/\\d{4})?','(buổi )?(sáng|trưa|chiều|đêm)','mỗi'])
    title=title.replace(new RegExp(`(?<![\\p{L}\\d])(?:${p})(?![\\p{L}\\d])`,'giu'),' ');
  return {title:title.replace(/\s+/g,' ').trim(), date:local(d), rule,
    days:rule==='weekly'?(days.length?days:[d.getDay()]):[], warn:warn.join(' ')};
}

function parseAsset(raw){
  const t=norm(raw), pick=r=>(t.match(r)||[])[1]?.trim()||'';
  const toDate=(d,m,y)=>`${y}-${pad(+m)}-${pad(+d)}`;
  const after=l=>{const x=t.match(new RegExp(`(?:${l})[^0-9\\n]{0,20}(\\d{1,2})[/.\\-](\\d{1,2})[/.\\-](\\d{4})`,'iu'));return x?toDate(x[1],x[2],x[3]):''};
  const a={
    name:pick(/(?<!\p{L})(?:[Kk]hách hàng|[Kk]hách|[Aa]nh|[Cc]hị|[Cc]ô|[Cc]hú)\s*:?\s+((?:\p{Lu}\p{L}*[ \t]*){1,5})/u),
    phone:((t.match(/(?:\+84|(?<!\d)0)(?:[ .\-]?\d){9}(?!\d)/)||[''])[0]).replace(/[ .\-]/g,''),
    product:pick(/((?:camera|máy tính|laptop|router|modem|bộ phát wi-?fi|switch|đầu ghi|máy in)(?:[ \t]+(?!ngày|bảo|giá|serial|model|số)[A-Za-z0-9\-]+){0,3})/iu),
    model:pick(/model\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-\/]{2,})/iu),
    serial:pick(/(?:serial|s\/n|số seri|seri)\s*[:\-]?\s*([A-Z0-9\-]{5,})/iu),
    purchase:after('mua|ngày bán'), expiry:after('hết hạn|bảo hành đến|đến ngày'), note:raw };
  const w=t.match(/bảo hành\s*:?\s*(\d{1,2})\s*(năm|tháng)/iu);
  if(!a.expiry&&a.purchase&&w){
    const [y,m,d]=a.purchase.split('-').map(Number), months=+w[1]*(w[2].toLowerCase()==='năm'?12:1);
    const e=new Date(y,m-1+months,d); if(e.getDate()!==d)e.setDate(0);
    a.expiry=ymd(e);
  }
  return a;
}
