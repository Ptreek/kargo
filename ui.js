// Shared helpers for the dashboards. Load after kargo.js.
const $=id=>document.getElementById(id);
let L='ar';try{const q=typeof location!=='undefined'?new URLSearchParams(location.search).get('lang'):null;L=(q==='ar'||q==='en')?q:(localStorage.getItem('kargo_lang')||'ar');if(L!=='ar'&&L!=='en')L='ar'}catch(e){L='ar'}
function i18n(D,after){const t=k=>(D[L]&&D[L][k])||k;
 const apply=()=>{document.documentElement.lang=L;document.documentElement.dir=L==='ar'?'rtl':'ltr';
  document.querySelectorAll('[data-i]').forEach(e=>{const v=D[L]&&D[L][e.dataset.i];if(v!=null)e.textContent=v});
  $('langTxt').textContent=L==='ar'?'English':'العربية';after&&after()};
 $('lang').onclick=()=>{L=L==='ar'?'en':'ar';try{localStorage.setItem('kargo_lang',L)}catch(e){}apply()};
 apply();return t}
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
const egp=n=>Number(n||0).toLocaleString(L==='ar'?'ar-EG':'en-EG',{maximumFractionDigits:2});
const money=n=>egp(n)+(L==='ar'?' ج.م':' EGP');
function toast(m,bad){const e=$('toast');e.textContent=m;e.setAttribute('role',bad?'alert':'status');e.setAttribute('aria-live',bad?'assertive':'polite');e.style.borderColor=bad?'var(--danger)':'var(--accent)';e.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>e.style.display='none',bad?8000:3200)}
const NEXT={New:'Preparing',Preparing:'Shipped',Shipped:'Delivered'};
function row(tb,cells){const tr=el('tr');cells.forEach(c=>{const td=el('td');if(c instanceof Node)td.appendChild(c);else td.textContent=c;tr.appendChild(td)});tb.appendChild(tr);return tr}
const SHELL=(sub)=>`<header class="top"><div style="display:flex;align-items:center"><a href="index.html" class="brand" style="font-size:19px"><span class="logo"><img src="logo.svg" alt=""></span>Kargo</a><span class="who" id="who"></span></div><div class="top-actions"><span data-theme-toggle></span><button class="btn" id="lang" type="button"><i class="fa-solid fa-globe" aria-hidden="true"></i> <span id="langTxt"></span></button></div></header>`;

// Charts read Nile Signal tokens at draw time and redraw on theme change,
// so bars/lines/grid/labels always match the active light/dark mode.
// `color` is a token name ('accent', 'ok', 'blue', ...); legacy hex
// values from older call sites are mapped to the nearest token.
const CHART_TOKEN={accent:'chart',ok:'ok',blue:'chart-2',warn:'warn',danger:'danger',
 '#38bdf8':'chart','#10b981':'ok','#a78bfa':'chart-2'};
const chartRegistry={};
function chartColor(color){
 const name=CHART_TOKEN[color]||color||'chart';
 const v=window.KARGO_THEME?KARGO_THEME.token(name):'';
 return v||'#0891B2'}
// Shared chart styling (agency data-viz lens): honest zero baseline,
// gradient fill, rounded bars, quiet grid, rich tooltip, RTL-aware,
// reduced-motion respected, empty/thin data stated honestly.
function kargoChartDefaults(){
 const tok=n=>window.KARGO_THEME?KARGO_THEME.token(n):'';
 Chart.defaults.color=tok('muted')||'#5C7186';
 Chart.defaults.font.family='"IBM Plex Sans Arabic","Cairo",system-ui,sans-serif';
 Chart.defaults.font.size=12;
 return tok}
function kargoGradient(ctx,area,color,top,bottom){
 if(!area)return color+top;
 const g=ctx.createLinearGradient(0,area.top,0,area.bottom);
 g.addColorStop(0,color+top);g.addColorStop(1,color+bottom);return g}
function kargoChartOptions(tok,extra){
 const reduced=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
 const surface=tok('surface')||'#fff',text=tok('text')||'#12212F',muted=tok('muted')||'#5C7186';
 const o={responsive:true,maintainAspectRatio:false,
  animation:reduced?false:{duration:650,easing:'easeOutQuart'},
  interaction:{mode:'index',intersect:false},
  plugins:{legend:{display:false},
   tooltip:{rtl:L==='ar',backgroundColor:surface,titleColor:text,bodyColor:text,
    borderColor:tok('border')||'#DCE5EE',borderWidth:1,padding:12,cornerRadius:10,
    titleFont:{weight:'700',size:13},bodyFont:{size:12.5},boxPadding:6,usePointStyle:true,
    callbacks:{label:c=>' '+(c.dataset.label?c.dataset.label+': ':'')+
     Number(c.parsed.y).toLocaleString(L==='ar'?'ar-EG':'en-EG',{maximumFractionDigits:2})}}},
  scales:{x:{grid:{display:false},border:{color:tok('chart-grid')},
    ticks:{color:muted,maxRotation:0,autoSkip:true,maxTicksLimit:window.innerWidth<640?6:12,
     callback:function(v){const l=this.getLabelForValue(v);return String(l).length>14?String(l).slice(0,13)+'…':l}}},
   y:{beginAtZero:true,border:{display:false},
    grid:{color:tok('chart-grid'),lineWidth:1},ticks:{color:muted,maxTicksLimit:6,padding:8,
     callback:v=>Number(v).toLocaleString(L==='ar'?'ar-EG':'en-EG',{notation:'compact',maximumFractionDigits:1})}}}};
 return Object.assign(o,extra||{})}
window.kargoChartOptions=kargoChartOptions;window.kargoGradient=kargoGradient;
window.kargoChartDefaults=kargoChartDefaults;
function chart(id,type,labels,data,label,color){
 chartRegistry[id]=[id,type,labels,data,label,color];
 const c=$(id);if(!c)return;
 const nums=(data||[]).map(Number).filter(isFinite);
 c.setAttribute('role','img');
 c.setAttribute('aria-label',(label||id)+(nums.length?': '+(L==='ar'?'الأخير ':'latest ')+nums[nums.length-1]+(L==='ar'?'، الأعلى ':' , max ')+Math.max(...nums):''));
 const box=c.closest('.chartbox')||c.parentElement;
 const note=(cls,txt)=>{if(!box)return;let n=box.querySelector('.chart-note');
  if(!txt){if(n)n.remove();return}
  if(!n){n=el('div','hint chart-note');box.appendChild(n)}n.textContent=txt};
 if(!nums.length||nums.every(v=>v===0)){
  if(c._c){c._c.destroy();c._c=null}
  note('empty',L==='ar'?'لا توجد بيانات لعرضها بعد — الشارت هيظهر لما تتسجل حركة.':'No data to show yet — the chart appears once activity is recorded.');
  return}
 note('thin',nums.length<3?(L==='ar'?'بيانات قليلة لسه، اقرا الشكل بحذر.':'Still thin data — read the shape with care.'):'');
 if(!window.Chart){
  if(box&&!box.querySelector('.chart-fallback'))box.appendChild(
   el('div','hint chart-fallback',L==='ar'?'تعذر تحميل الرسم البياني، الأرقام في الجداول لسه متاحة.':'Chart could not load; the numbers in the tables are still available.'));
  return}if(c._c)c._c.destroy();
 const tok=kargoChartDefaults();
 const main=chartColor(color);
 const ds={label,data,borderColor:main,borderWidth:type==='line'?2.5:0,
  borderRadius:type==='bar'?{topLeft:8,topRight:8}:0,borderSkipped:false,
  maxBarThickness:44,categoryPercentage:.72,barPercentage:.82,
  tension:.38,fill:type==='line',pointRadius:0,pointHoverRadius:5,
  pointBackgroundColor:main,pointBorderColor:tok('surface')||'#fff',pointBorderWidth:2,
  backgroundColor:cx=>kargoGradient(cx.chart.ctx,cx.chart.chartArea,main,
   type==='line'?'4D':'E6',type==='line'?'05':'59'),
  hoverBackgroundColor:main};
 c._c=new Chart(c,{type,data:{labels,datasets:[ds]},options:kargoChartOptions(tok)})}
document.addEventListener('kargo-theme-change',()=>{
 Object.values(chartRegistry).forEach(args=>chart(...args))});
// Day key in Africa/Cairo (business timezone), not UTC: orders at
// 00:30 Cairo belong to that Cairo day, not yesterday UTC.
const _dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',
 year:'numeric',month:'2-digit',day:'2-digit'});
function kargoDayKey(d){const dt=d instanceof Date?d:new Date(d);
 return isNaN(dt)?'':_dayFmt.format(dt)}
window.kargoDayKey=kargoDayKey;
const cover=d=>d==null?'—':d<3?'bad':d<7?'warn':'ok';

// ---- Subscription plan: single source of truth for pricing copy ----
// Landing, login, and dashboards read price/trial/features from here so
// the numbers never drift between pages. Features list only what the
// system actually does today — no invented limits or accuracy claims.
window.KARGO_PLAN={
 name_ar:'',name_en:'',
 price:null,trialPrice:null,currency:'EGP',period:'month',trialDays:null,proDays:null,
 features_ar:[],features_en:[]};


// Live plans: admin edits in subscription_plans must reflect outside
// admin (landing, login, cafe, merchant) for logged-out visitors too.
// Values are variable: whatever the admin saves in admin is what shows.
// No hardcoded price/trial and no localStorage copy — a stale static
// or cached number must never mask a live edit. Every load reads the
// active plans fresh (anon REST, no-store (no cache-bust param: PostgREST rejects unknown query params); signed-in
// pages may use the Supabase client). Until the live rows arrive,
// price/trialDays stay null and pages show neutral placeholders.
// The trial row owns the starter period length AND its price
// (e.g. 90 days for 600 EGP — paid, not free); the pro row owns the
// price/name/features and its own duration (proDays) — pro duration
// must never override the trial length.
window.KARGO_PLANS_LIVE=false;
try{localStorage.removeItem('kargo_plan_live')}catch(e){}
function kargoFeatureEn(x){const m={'كل مزايا خطة البداية':'All starter-plan features','كل مزايا الأساسية':'All core features','المزايا الأساسية':'Core features','أساسية':'Core','توقع طلب ومخزون':'Order and stock forecasting','تقارير وتصدير CSV':'Reports and CSV export','تنبيهات تشغيل':'Operations alerts','لوحة كافيه/موزع كاملة':'Full cafe/supplier dashboard','طلبات ومتابعة مخزون':'Orders and stock tracking','تنبيهات نفاد':'Stockout alerts','لوحة كاملة':'Full dashboard','تقارير وتنبيهات':'Reports and alerts'};return m[x]||(/[\u0600-\u06FF]/.test(x)?'Included in the plan':x)}
function kargoApplyPlans(rows){
 if(!Array.isArray(rows)||!rows.length)return false;
 const pro=rows.find(r=>r.slug==='pro'),trial=rows.find(r=>r.slug==='trial');
 if(!pro&&!trial)return false;
 const P=window.KARGO_PLAN;
 if(trial){
  if(trial.trial_days!=null)P.trialDays=Number(trial.trial_days);
  if(trial.price_egp!=null)P.trialPrice=Number(trial.price_egp);
  if(trial.name_ar)P.trial_name_ar=trial.name_ar;
  if(trial.name_en)P.trial_name_en=trial.name_en;
  let tf=trial.features||[];
  if(typeof tf==='string'){try{tf=JSON.parse(tf)}catch(e){tf=tf.split('\n').filter(Boolean)}}
  if(Array.isArray(tf)&&tf.length){const fix=x=>String(x).replace(/كل مزايا التجريبية/g,'كل مزايا خطة البداية').replace(/التجريبية/g,'خطة البداية');P.trial_features=tf.map(fix);P.trial_features_ar=P.trial_features;P.trial_features_en=P.trial_features.map(x=>kargoFeatureEn(x))}}
 if(pro){
  if(pro.name_ar)P.name_ar=pro.name_ar;
  if(pro.name_en)P.name_en=pro.name_en;
  if(pro.price_egp!=null)P.price=Number(pro.price_egp);
  if(pro.trial_days!=null)P.proDays=Number(pro.trial_days);
  let f=pro.features||[];
  if(typeof f==='string'){try{f=JSON.parse(f)}catch(e){f=f.split('\n').filter(Boolean)}}
  if(Array.isArray(f)&&f.length){
   const comm=f.find(x=>/^commission_pct\s*[:=]/i.test(String(x)));
   if(comm){const m=String(comm).match(/([0-9.]+)/);if(m)P.commission_pct=Number(m[1])}
   const shown=f.filter(x=>!/^commission_pct\s*[:=]/i.test(String(x)));
   if(shown.length){const fixAr=x=>String(x).replace(/كل مزايا التجريبية/g,'كل مزايا خطة البداية').replace(/التجريبية/g,'خطة البداية');
    const enMap={'كل مزايا خطة البداية':'All starter-plan features','توقع طلب ومخزون':'Order and stock forecasting','تقارير وتصدير CSV':'Reports and CSV export','تنبيهات تشغيل':'Operations alerts','لوحة كافيه/موزع كاملة':'Full cafe/supplier dashboard','طلبات ومتابعة مخزون':'Orders and stock tracking','تنبيهات نفاد':'Stockout alerts'};
    P.features_ar=shown.map(fixAr);P.features_en=P.features_ar.map(x=>enMap[x]||kargoFeatureEn(x));P.features=P.features_ar}}}
 window.KARGO_PLANS_LIVE=true;
 document.dispatchEvent(new CustomEvent('kargo-plan-updated',{detail:P}));
 return true}
window.kargoApplyPlans=kargoApplyPlans;
async function kargoLoadPlans(){
 for(let attempt=0;attempt<2;attempt++){
  try{
   const url=(typeof SUPABASE_URL!=='undefined'?SUPABASE_URL:'https://nsvrjmnhbwrnblzwfdlk.supabase.co');
   const key=(typeof SUPABASE_KEY!=='undefined'?SUPABASE_KEY:'sb_publishable_MUzynqnW0_u7sRisuRpolA_XisB0xJM');
   const res=await fetch(url+'/rest/v1/subscription_plans?select=slug,name_ar,name_en,price_egp,trial_days,features,is_active&is_active=eq.true',
    {cache:'no-store',headers:{apikey:key,Authorization:'Bearer '+key,'Cache-Control':'no-cache'}});
   if(res.ok){const rows=await res.json();if(kargoApplyPlans(rows))return true}
  }catch(e){}
  try{
   if(typeof sb!=='undefined'&&sb&&sb.from){
    const r=await sb.from('subscription_plans')
     .select('slug,name_ar,name_en,price_egp,trial_days,features,is_active')
     .eq('is_active',true);
    if(!r.error&&r.data&&r.data.length)return kargoApplyPlans(r.data)}
  }catch(e){}
  if(attempt===0)await new Promise(r=>setTimeout(r,800))}
 try{document.dispatchEvent(new CustomEvent('kargo-plan-failed'))}catch(e){}return false}
window.kargoLoadPlans=kargoLoadPlans;
// Cold load on landing/login: fetch plans before first paint (ui.js is
// a blocking head script) so specific dynamic values render once,
// with no generic-to-numbers swap. Fallback stays async + no-number.
(function(){try{
 const path=location.pathname;
 if(!/(^|\/)(index\.html|login\.html)?$/.test(path))return;
 const url=(typeof SUPABASE_URL!=='undefined'?SUPABASE_URL:'https://nsvrjmnhbwrnblzwfdlk.supabase.co');
 const key=(typeof SUPABASE_KEY!=='undefined'?SUPABASE_KEY:'sb_publishable_MUzynqnW0_u7sRisuRpolA_XisB0xJM');
 const xhr=new XMLHttpRequest();
 xhr.open('GET',url+'/rest/v1/subscription_plans?select=slug,name_ar,name_en,price_egp,trial_days,features,is_active&is_active=eq.true',false);
 xhr.setRequestHeader('apikey',key);xhr.setRequestHeader('Authorization','Bearer '+key);
 xhr.send();
 if(xhr.status>=200&&xhr.status<300)kargoApplyPlans(JSON.parse(xhr.responseText));
}catch(e){}})();
if(!window.KARGO_PLANS_LIVE)kargoLoadPlans();
document.addEventListener('DOMContentLoaded',()=>{if(!window.KARGO_PLANS_LIVE)kargoLoadPlans()});
setTimeout(()=>{if(!window.KARGO_PLANS_LIVE)try{document.dispatchEvent(new CustomEvent('kargo-plan-failed'))}catch(e){}},1500);

// Legal/pricing placeholders: ONE place to edit before launch.
// Entity stays marked until it is approved; contact email approved 2026-12-28.
window.KARGO_LEGAL={
 entity_ar:'[يُحرَّر قبل الإطلاق: اسم الجهة القانونية]',
 entity_en:'[EDIT BEFORE LAUNCH: legal entity name]',
 email:'support@kargo.software',
 pricing_ar:'مدة خطة البداية وسعرها الحاليان معروضان في صفحة الأسعار ويتحدثان من إعدادات الخطط.',
 pricing_en:'The current starter-plan length and price are shown on the pricing page and update from plan settings.'};
document.addEventListener('DOMContentLoaded',function(){
 document.querySelectorAll('[data-legal]').forEach(function(el){
  var k=el.getAttribute('data-legal');
  if(window.KARGO_LEGAL[k]){if(k==='email'){var a=document.createElement('a');a.href='mailto:'+window.KARGO_LEGAL[k];a.textContent=window.KARGO_LEGAL[k];a.dir='ltr';el.replaceChildren(a);}else el.textContent=window.KARGO_LEGAL[k];}});});

// Escape text for safe interpolation into HTML strings.
function kargoEsc(s){return String(s==null?'':s)
 .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
 .replace(/"/g,'&quot;').replace(/'/g,'&#39;')}

// kargoCsv(name, rows): download rows (array of arrays) as a CSV file.
// UTF-8 BOM so Excel reads Arabic correctly; RFC-4180 quoting; string
// cells starting with = + - @ are prefixed with ' so spreadsheets do
// not execute them as formulas. Returns true when the download starts.
function kargoCsv(name,rows){
 const cell=v=>{
  if(v==null)return '';
  if(typeof v==='number')return String(v);
  let s=String(v);
  if(/^[=+\-@\t\r]/.test(s))s="'"+s;
  return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
 const body=(Array.isArray(rows)?rows:[])
  .map(r=>(Array.isArray(r)?r:[r]).map(cell).join(',')).join('\r\n');
 const blob=new Blob(['\uFEFF'+body],{type:'text/csv;charset=utf-8'});
 const file=String(name||'kargo-export').replace(/[\\/:*?"<>|]/g,'-')
  .replace(/\.csv$/i,'')+'.csv';
 const a=document.createElement('a');
 a.href=URL.createObjectURL(blob);a.download=file;
 document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(a.href),4000);
 return true}

// kargoPrint(title, lines): open a clean printable invoice/order sheet.
// lines items are strings (paragraphs) or [label, value] pairs (rows);
// {label, value} objects are accepted too. Everything is HTML-escaped.
// If the popup is blocked, falls back to printing from a hidden iframe.
// Returns true when a print dialog was triggered.
function kargoPrint(title,lines){
 const ar=L==='ar';
 const rows=(Array.isArray(lines)?lines:[]).map(line=>{
  if(Array.isArray(line))
   return '<tr><th>'+kargoEsc(line[0])+'</th><td>'+kargoEsc(line[1])+'</td></tr>';
  if(line&&typeof line==='object')
   return '<tr><th>'+kargoEsc(line.label)+'</th><td>'+kargoEsc(line.value)+'</td></tr>';
  return '<tr><td colspan="2" class="note">'+kargoEsc(line)+'</td></tr>'}).join('');
 const date=new Date().toLocaleString(ar?'ar-EG':'en-EG',
  {dateStyle:'medium',timeStyle:'short'});
 const doc='<!DOCTYPE html><html lang="'+(ar?'ar':'en')+'" dir="'+(ar?'rtl':'ltr')+'"><head>'
  +'<meta charset="UTF-8"><title>'+kargoEsc(title)+'</title><style>'
  +'*{box-sizing:border-box}body{font-family:"IBM Plex Sans Arabic",Cairo,system-ui,sans-serif;'
  +'color:#12212F;margin:32px;line-height:1.7}'
  +'.brand{font-weight:800;font-size:22px;color:#0E7490}'
  +'h1{font-size:20px;margin:6px 0 2px}.date{color:#5C7186;font-size:13px;margin-bottom:20px}'
  +'table{width:100%;border-collapse:collapse;font-size:15px}'
  +'th,td{text-align:start;padding:9px 10px;border-bottom:1px solid #DCE5EE;vertical-align:top}'
  +'th{color:#5C7186;font-weight:600;width:38%}td{font-variant-numeric:tabular-nums}'
  +'.note{color:#12212F}.foot{margin-top:26px;color:#5C7186;font-size:12.5px}'
  +'@media print{body{margin:12mm}}'
  +'</style></head><body>'
  +'<div class="brand">Kargo</div><h1>'+kargoEsc(title)+'</h1>'
  +'<div class="date">'+kargoEsc(date)+'</div>'
  +'<table>'+rows+'</table>'
  +'<div class="foot">Kargo</div></body></html>';
 const w=window.open('','_blank');
 if(w&&w.document){
  w.document.open();w.document.write(doc);w.document.close();
  w.focus();setTimeout(()=>{try{w.print()}catch(e){}},300);
  return true}
 // Popup blocked: print the same sheet from a hidden iframe instead.
 try{
  const f=document.createElement('iframe');
  f.setAttribute('aria-hidden','true');
  f.style.cssText='position:fixed;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const d=f.contentWindow.document;
  d.open();d.write(doc);d.close();
  setTimeout(()=>{try{f.contentWindow.focus();f.contentWindow.print()}catch(e){}
   setTimeout(()=>f.remove(),60000)},300);
  return true}catch(e){
  if($('toast'))toast(ar?'المتصفح منع نافذة الطباعة، اسمح بالنوافذ المنبثقة وحاول تاني'
   :'The browser blocked the print window; allow popups and try again',true);
  return false}}

// kargoNotifItem(n, statusLabel): one notifications-table row ->
// {level,title,body} for the bell and alerts panels. admin_message
// rows carry the admin's exact title/body in meta and must render
// verbatim (tagged as from Kargo admin), never as an order template.
// statusLabel maps an order status code to the page's wording.
function kargoNotifItem(n,statusLabel){
 const m=(n&&n.meta)||{},ar=L==='ar';
 if(n&&n.kind==='admin_message')
  return{level:'info',
   title:(ar?'من إدارة Kargo':'From Kargo admin')+(m.title?': '+m.title:''),
   body:String(m.body==null?'':m.body)};
 if(n&&n.kind==='new_order')
  return{level:'warn',title:ar?'طلب جديد':'New order',
   body:(ar?'طلب جديد PO-':'New order PO-')+(m.code_no==null?'':m.code_no)};
 return{level:m.status==='Delivered'?'ok':'warn',
  title:ar?'تحديث طلب':'Order update',
  body:(ar?'طلب PO-':'Order PO-')+(m.code_no==null?'':m.code_no)+
   (m.status?' '+(ar?'بقى: ':'is now: ')+
    (statusLabel?statusLabel(m.status):m.status):'')}}
window.kargoNotifItem=kargoNotifItem;

// kargoNotify(items): bell button + dropdown in .top-actions.
// items = [{level:'bad'|'warn'|'ok'|'info', text, href?}]. Text is set
// via textContent (XSS-safe); href is only honoured for same-site
// relative links. Call again with fresh items to update count and list
// in place (open/closed state is preserved). Closes on Esc or outside
// click. Returns the wrapper element, or null if there is no
// .top-actions on the page. Wording follows the current language (L),
// so re-call it after a language switch.
const NOTIFY_ICON={bad:'fa-circle-exclamation',warn:'fa-triangle-exclamation',
 ok:'fa-circle-check',info:'fa-circle-info'};
function kargoNotify(items){
 const bar=document.querySelector('.top-actions');if(!bar)return null;
 const list=Array.isArray(items)?items:[];
 let wrap=bar.querySelector('.notify-wrap');
 if(!wrap){
  wrap=el('span','notify-wrap');
  const btn=el('button','btn notify-btn');btn.type='button';
  btn.setAttribute('aria-haspopup','true');btn.setAttribute('aria-expanded','false');
  const icon=el('i','fa-solid fa-bell');icon.setAttribute('aria-hidden','true');
  btn.append(icon,el('span','notify-count'));
  const panel=el('div','notify-panel');panel.hidden=true;
  panel.setAttribute('role','menu');
  wrap.append(btn,panel);
  bar.prepend(wrap);
  const close=()=>{panel.hidden=true;btn.setAttribute('aria-expanded','false')};
  btn.onclick=e=>{e.stopPropagation();
   panel.hidden=!panel.hidden;
   btn.setAttribute('aria-expanded',String(!panel.hidden))};
  document.addEventListener('click',e=>{if(!wrap.contains(e.target))close()});
  wrap.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&!panel.hidden){close();btn.focus()}});
 }
 const ar=L==='ar';
 const btn=wrap.querySelector('.notify-btn');
 const panel=wrap.querySelector('.notify-panel');
 const count=wrap.querySelector('.notify-count');
 btn.setAttribute('aria-label',ar?'التنبيهات':'Notifications');
 btn.title=ar?'التنبيهات':'Notifications';
 count.textContent=list.length>99?'99+':String(list.length);
 count.hidden=list.length===0;
 count.className='notify-count'+(list.some(i=>i&&i.level==='bad')?' is-bad'
  :list.some(i=>i&&i.level==='warn')?' is-warn':'');
 panel.replaceChildren(el('div','notify-head',ar?'التنبيهات':'Notifications'));
 if(!list.length){
  panel.appendChild(el('div','notify-empty',
   ar?'لا توجد تنبيهات حاليًا':'No notifications right now'));
 }else{
  const ul=el('div','notify-list');
  list.forEach(item=>{
   if(!item)return;
   const level=NOTIFY_ICON[item.level]?item.level:'info';
   const href=typeof item.href==='string'&&/^[\w\-./#?=&%]+$/.test(item.href)
    &&!item.href.startsWith('//')?item.href:null;
   const node=el(href?'a':'div','notify-item is-'+level);
   if(href){node.href=href;node.setAttribute('role','menuitem')}
   const icon=el('i','fa-solid '+NOTIFY_ICON[level]);
   icon.setAttribute('aria-hidden','true');
   const tx=el('span','notify-text');
   if(item.title){
    tx.appendChild(el('b','',String(item.title)));
    const body=item.body==null?item.text:item.body;
    if(body!=null&&String(body)!=='')
     tx.appendChild(el('span','notify-body',String(body)));
   }else tx.textContent=String(item.text==null?'':item.text);
   node.append(icon,tx);
   ul.appendChild(node)});
  panel.appendChild(ul);
 }
 return wrap}
// kargoMySub(sb): the signed-in business's own subscription row
// (RLS: org_id = auth.uid()), or null when none/unavailable.
// Returns {status, ends_at, plan:{slug,name_ar,name_en}}.
async function kargoMySub(sb){
 try{
  const{data:{session}}=await sb.auth.getSession();
  if(!session)return null;
  const{data,error}=await sb.from('subscriptions')
   .select('status,starts_at,ends_at,subscription_plans(slug,name_ar,name_en)')
   .eq('org_id',session.user.id).maybeSingle();
  if(error||!data)return null;
  return{status:data.status,starts_at:data.starts_at,ends_at:data.ends_at,
   plan:data.subscription_plans||null};
 }catch(e){return null}}
window.kargoMySub=kargoMySub;
// kargoSubLabel(sub): bilingual one-line status for plan boxes.
function kargoSubLabel(sub){
 const ar=L==='ar';
 if(!sub)return ar?'لسه مفيش اشتراك مربوط بحسابك — كلّم إدارة Kargo للتفعيل.'
                  :'No subscription linked to your account yet — contact Kargo admin to activate.';
 const name=sub.plan?(ar?sub.plan.name_ar:sub.plan.name_en):'';
 const ended=sub.ends_at&&new Date(sub.ends_at)<new Date()&&['trial','active'].includes(sub.status);
 const st=ended?(ar?'انتهى — كلّم إدارة Kargo للتجديد':'Ended — contact Kargo admin to renew'):({trial:ar?'فترة بداية':'Starter period',active:ar?'ساري':'Active',
  past_due:ar?'مستحق الدفع':'Past due',expired:ar?'منتهي':'Expired',
  cancelled:ar?'ملغي':'Cancelled'}[sub.status]||sub.status);
 let s=(ar?'اشتراكك: ':'Your subscription: ')+(name?name+' · ':'')+st;
 if(sub.ends_at)s+=(ar?' · ينتهي ':' · ends ')+
  new Date(sub.ends_at).toLocaleDateString(ar?'ar-EG':'en-GB');
 return s}
window.kargoSubLabel=kargoSubLabel;
window.kargoCsv=kargoCsv;window.kargoPrint=kargoPrint;
window.kargoNotify=kargoNotify;window.kargoEsc=kargoEsc;

// Installable PWA: register the app-shell service worker (same-origin
// static assets only; API/auth traffic is never cached — see sw.js).
if (typeof navigator!=='undefined' && 'serviceWorker' in navigator && typeof location!=='undefined' && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

// ---- Reliability helpers ----
// kargoErr(error): friendly bilingual message; never leak raw
// English/Postgres text to Arabic users. Known cases get specific
// guidance, everything else a clear retry message.
function kargoErr(error){
 const ar=L==='ar';
 const msg=String((error&&error.message)||error||'');
 const code=String((error&&error.code)||'');
 if(!navigator.onLine||/failed to fetch|network|load failed/i.test(msg))
  return ar?'مفيش اتصال بالإنترنت. راجع النت وحاول تاني.':'No internet connection. Check your connection and try again.';
 if(code==='PGRST301'||/jwt|token.*expired|session/i.test(msg))
  return ar?'جلستك انتهت. سجّل دخولك تاني عشان تكمل.':'Your session expired. Sign in again to continue.';
 if(code==='23505'||/duplicate|unique/i.test(msg))
  return ar?'العنصر ده موجود بالفعل، جرّب اسم أو قيمة مختلفة.':'This already exists — try a different name or value.';
 if(code==='23503'||/foreign key/i.test(msg))
  return ar?'مش قادرين نكمل لأن العنصر مرتبط ببيانات تانية.':'Cannot complete: this item is linked to other data.';
 if(/permission|rls|policy|not allowed|42501/i.test(msg+code))
  return ar?'مش مسموح لحسابك يعمل الإجراء ده.':'Your account is not allowed to do this.';
 if(/invalid login|invalid credentials/i.test(msg))
  return ar?'الإيميل أو كلمة المرور غلط.':'Email or password is incorrect.';
 return ar?'حصلت مشكلة غير متوقعة. حاول تاني، ولو استمرت كلّم إدارة Kargo.'
          :'Something went wrong. Try again; if it persists, contact Kargo admin.'}
window.kargoErr=kargoErr;

// kargoBusy(btn, fn): double-submit guard with busy state.
async function kargoBusy(btn,fn){
 if(!btn||btn.disabled&&btn.getAttribute('aria-busy')==='true')return;
 const was=btn.disabled;btn.disabled=true;btn.setAttribute('aria-busy','true');
 try{return await fn()}finally{btn.disabled=was;btn.removeAttribute('aria-busy')}}
window.kargoBusy=kargoBusy;

// kargoTyping(): true while the user is editing a field. Background
// refreshes must not re-render then — rebuilding the tables would wipe
// the unsaved value and steal focus (admin already guarded this way).
function kargoTyping(){
 const a=typeof document!=='undefined'&&document.activeElement;
 return !!(a&&(/INPUT|TEXTAREA|SELECT/.test(a.tagName)||a.isContentEditable))}
window.kargoTyping=kargoTyping;

// kargoOnReturn(fn): run fn when the user comes back to this dashboard —
// tab visible again, connection back, or page restored from the
// back/forward cache (common on phones). The 60s poll alone leaves a
// returning merchant staring at stale orders/stock; browsers throttle
// or pause timers in hidden tabs, so the wait can be much longer.
// Duplicate events (visible + online together) coalesce within 5s.
function kargoOnReturn(fn){
 if(typeof window==='undefined'||!window.addEventListener||typeof document==='undefined')return;
 let last=0;
 const fire=()=>{if(document.hidden)return;const now=Date.now();
  if(now-last<5000)return;last=now;try{fn()}catch(e){}};
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)fire()});
 window.addEventListener('online',fire);
 window.addEventListener('pageshow',e=>{if(e.persisted)fire()})}
window.kargoOnReturn=kargoOnReturn;

// kargoRealtime(sb, tables, onChange): live postgres_changes for the
// signed-in dashboard. RLS decides which rows each account receives
// (own cafe/merchant rows, admin read-all where policies allow); no
// client filter widens that. Events coalesce, and callers pass their
// typing-guarded refresh so unsaved edits are never wiped. A
// 'kargo-realtime' window event lets the help chat react to support
// messages without a second channel.
function kargoRealtime(sb,tables,onChange){
 if(!sb||typeof sb.channel!=='function'||!Array.isArray(tables)||!tables.length)return null;
 let timer=null;
 const fire=payload=>{
  try{window.dispatchEvent(new CustomEvent('kargo-realtime',{detail:payload}))}catch(e){}
  if(timer)return;
  timer=setTimeout(()=>{timer=null;try{onChange&&onChange(payload)}catch(e){}},400)};
 let ch=sb.channel('kargo-live-'+Math.random().toString(36).slice(2,10));
 tables.forEach(table=>{
  ch=ch.on('postgres_changes',{event:'*',schema:'public',table},fire)});
 ch.subscribe();
 return ch}
window.kargoRealtime=kargoRealtime;

// Offline banner: clear, bilingual, auto-hides when back online.
(function(){
 if(typeof window==='undefined'||!window.addEventListener||typeof document==='undefined')return;
 let bar=null;
 function show(){
  if(bar)return;bar=document.createElement('div');bar.className='offline-bar';
  bar.setAttribute('role','alert');
  bar.textContent=L==='ar'?'انت أوفلاين دلوقتي — التغييرات مش هتتحفظ لحد ما النت يرجع.'
                          :'You are offline — changes will not save until connection returns.';
  document.body.prepend(bar);
  document.documentElement.style.setProperty('--offline-h',bar.offsetHeight+'px')}
 function hide(){if(bar){bar.remove();bar=null;
   document.documentElement.style.removeProperty('--offline-h');
  if(typeof toast==='function'&&document.getElementById('toast'))
   toast(L==='ar'?'النت رجع، تقدر تكمل.':'Back online — you can continue.')}}
 window.addEventListener('offline',show);
 window.addEventListener('online',hide);
 if(typeof navigator!=='undefined'&&!navigator.onLine)
  document.addEventListener('DOMContentLoaded',show);
})();

// Press "/" anywhere (outside a field) to jump to the page search.
document.addEventListener('keydown',e=>{
 if(e.key!=='/'||e.metaKey||e.ctrlKey||e.altKey)return;
 const a=document.activeElement;
 if(a&&/INPUT|TEXTAREA|SELECT/.test(a.tagName))return;
 const q=document.querySelector('input[type="search"]');
 if(q){e.preventDefault();q.focus();q.select()}});

// Privacy-safe funnel: local counters only, never sent anywhere.
window.kargoFunnel=function(step){try{const k='kargo_funnel_local';const o=JSON.parse(localStorage.getItem(k)||'{}');o[step]=(o[step]||0)+1;localStorage.setItem(k,JSON.stringify(o))}catch(e){}};

// ---- Help chat: live support via Supabase Edge Function ----
// Signed-in users send to support_threads/support_messages and get
// a server-side reply. No AI/service key ever reaches the browser.
function kargoHelpAnswer(q){
 const ar=(typeof document!=='undefined'?(document.documentElement.lang||L):L)==='ar',s=String(q||'').toLowerCase();
 const has=(...ws)=>ws.some(w=>s.includes(w));
 if(has('سعر','أسعار','اسعار','اشتراك','باقة','price','plan','subscription')){const P=window.KARGO_PLAN||{};
  if(window.KARGO_PLANS_LIVE&&P.trialPrice!=null&&P.trialDays!=null&&P.price!=null)
   return ar?`خطة البداية ${P.trialDays} يوم بـ${P.trialPrice} جنيه، وبعدها ${P.price} جنيه في الشهر. التحصيل خارجي باتفاق مباشر — مفيش بوابة دفع داخل السيستم.`:`Starter is ${P.trialDays} days for ${P.trialPrice} EGP, then ${P.price} EGP/month. Collection is off-system by direct agreement; there is no in-system payment gateway.`;
  return ar?'الأسعار الحالية بتظهر في صفحة الأسعار من خطط الأدمن مباشرة، والتحصيل خارجي باتفاق مباشر — مفيش بوابة دفع داخل السيستم.':'Current prices are shown on the pricing page directly from admin plans. Collection is off-system by direct agreement; there is no in-system payment gateway.'}
 if(has('هدر','waste'))
  return ar?'من داشبورد الكافيه، سجل الهدر: اختار المادة والكمية والسبب ووقت الحدوث. وللهدر العادي، حط نسبة لكل مادة خام في المخزون وهتتخصم تلقائيًا مع كل أوردر.':'In the cafe dashboard waste log, pick material, quantity, reason and time. For normal waste, set a % per raw material in stock and it deducts automatically with each order.';
 if(has('طلب','أوردر','اوردر','order'))
  return ar?'راجع الطلب المقترح من الاستهلاك، عدّل الكميات، وبعدين ابعته للمورّد. حالة الطلب بتتحدث عندك مع كل تغيير من المورّد.':'Review the suggested order from consumption, adjust quantities, then send it to the supplier. Order status updates here as the supplier changes it.';
 if(has('مخزون','stock','inventory'))
  return ar?'المخزون بيقل مع استهلاك الكاشير والوصفات، والتنبيه بيظهر لما المادة تقرب تخلص. راجع أيام التغطية في لوحة الكافيه.':'Stock drops with cashier consumption and recipes, and alerts appear before a material runs out. Check days of cover in the cafe dashboard.';
 if(has('كاشير','cashier','csv','excel'))
  return ar?'اربط الكاشير من إعدادات الكافيه، أو جرّب تصدير تقرير Excel/CSV من الكاشير واستيراده. التوكن بيظهر مرة واحدة، احفظه في مكان آمن.':'Connect the cashier from cafe settings, or export an Excel/CSV report from the cashier and import it. The token is shown once; keep it safe.';
 if(has('دخول','login','كلمة','password'))
  return ar?'لو نسيت كلمة المرور، استخدم «نسيت كلمة المرور» في صفحة الدخول. لو الحساب لسه مش متفعل، كلّم إدارة Kargo.':'Use “Forgot password” on the login page. If your account is not activated yet, contact Kargo admin.';
 return null}
window.kargoHelpAnswer=kargoHelpAnswer;
// Price answers must state live admin-plan values even when the initial
// plan load failed/was slow (guest cold load): retry the load at ask time
// before falling back to no-number wording. Never hardcode numbers.
async function kargoHelpAnswerAsync(q){
 const s=String(q||'').toLowerCase();
 if(/سعر|أسعار|اسعار|اشتراك|باقة|price|plan|subscription/.test(s)&&!window.KARGO_PLANS_LIVE){
  try{await window.kargoLoadPlans()}catch(e){}}
 return kargoHelpAnswer(q)}
window.kargoHelpAnswerAsync=kargoHelpAnswerAsync;
// Chat-history helpers (pure, unit-tested): dates in Cairo time,
// thread rows -> list items. RLS already limits support_threads to
// the signed-in user's own rows, so no user filter is trusted here.
function kargoChatDate(iso,lang){const d=new Date(iso);if(isNaN(d))return'';
 try{return new Intl.DateTimeFormat(lang==='ar'?'ar-EG':'en-GB',{timeZone:'Africa/Cairo',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}).format(d)}catch(e){return d.toISOString().slice(0,16).replace('T',' ')}}
function kargoChatListItem(t,preview,lang){const ar=lang==='ar';
 return{id:t.id,ticket:t.ticket_seq||null,status:t.status||'open',
  date:kargoChatDate(t.updated_at||t.created_at,lang),
  title:(ar?'تيكت #':'Ticket #')+(t.ticket_seq||'—'),
  state:t.status==='closed'?(ar?'مقفول':'Closed'):(ar?'مفتوح':'Open'),
  preview:String(preview||'').slice(0,90)}}
// Search (no status filter): match ticket, date, state, preview and
// message text. Arabic-friendly: diacritics/tatweel stripped, hamza
// and ة/ى variants folded, so «إيه» finds «ايه».
function kargoChatNorm(s){return String(s||'').toLowerCase()
 .replace(/[ً-ٰٟـ]/g,'').replace(/[إأآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/\s+/g,' ').trim()}
function kargoChatMatches(item,query,extra){const q=kargoChatNorm(query);if(!q)return true;
 const hay=kargoChatNorm([item.title,item.ticket,item.date,item.state,item.preview,extra].join(' '));
 return q.split(' ').every(w=>hay.includes(w))}
if(typeof module!=='undefined'&&module.exports)module.exports={kargoChatDate,kargoChatListItem,kargoChatNorm,kargoChatMatches};
window.kargoChatDate=kargoChatDate;window.kargoChatListItem=kargoChatListItem;
window.kargoChatNorm=kargoChatNorm;window.kargoChatMatches=kargoChatMatches;
(function(){
 if(typeof document==='undefined'||typeof window==='undefined')return;
 const start=()=>{
  if(!document.body||document.getElementById('kargoHelpBtn'))return;
  const ar=()=>(document.documentElement.lang||L)==='ar';
  const btn=document.createElement('button');btn.id='kargoHelpBtn';btn.type='button';
  btn.className='kargo-help-btn';btn.setAttribute('aria-haspopup','dialog');
  const panel=document.createElement('section');panel.id='kargoHelpPanel';
  panel.className='kargo-help-panel';panel.hidden=true;
  panel.setAttribute('role','dialog');panel.setAttribute('aria-label',ar()?'مساعدة Kargo':'Kargo help');
  const paintBtn=()=>{btn.textContent=ar()?'؟ مساعدة':'? Help';panel.setAttribute('aria-label',ar()?'مساعدة Kargo':'Kargo help')};paintBtn();
  new MutationObserver(()=>{paintBtn();if(!panel.hidden)paint()}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  panel.innerHTML='<div class="kargo-help-head"><span class="hd"><img class="octopus" src="octopus.svg" alt="" width="32" height="32"><span><strong></strong><span class="kargo-help-status"></span></span></span><span class="kargo-help-tools"><button type="button" class="kargo-help-history-btn"></button><button type="button" class="kargo-help-new-btn"></button><button type="button" class="kargo-help-close" aria-label="Close">×</button></span></div><div class="kargo-help-history" hidden></div><div class="kargo-help-log" aria-live="polite"></div><form class="kargo-help-form"><textarea rows="1" autocomplete="off"></textarea><button type="submit"></button></form><p class="kargo-help-note"></p>';
  const scrim=document.createElement('div');scrim.className='kargo-help-scrim';scrim.hidden=true;scrim.setAttribute('aria-hidden','true');
  document.body.append(btn,scrim,panel);
  const log=panel.querySelector('.kargo-help-log'),input=panel.querySelector('textarea'),sendBtn=panel.querySelector('[type=submit]');
  const say=(who,text)=>{if(who==='me'){const e=log.querySelector('.kargo-help-empty');if(e)e.remove()}const d=document.createElement('div');
   d.className='kargo-help-msg is-'+who;
   if(who==='bot'){const av=document.createElement('img');av.className='kargo-help-avatar octopus';av.src='octopus.svg';av.alt='';av.width=28;av.height=28;
    const b=document.createElement('span');b.className='kargo-help-bubble';b.textContent=text;d.append(av,b)}
   else d.textContent=text;
   log.appendChild(d);log.scrollTop=log.scrollHeight;return d};
  const greetText=()=>ar()?'أهلًا، أنا spidy من دعم Kargo. اسألني عن استخدام Kargo: الأسعار، الطلبات، المخزون، الهدر، أو تسجيل الدخول.':'Hi, I\'m spidy from Kargo support. Ask me about using Kargo: pricing, orders, stock, waste, or signing in.';
  const PRESETS={ar:['إيه أسعار الاشتراك؟','إزاي أسجل الهدر؟','إزاي أعمل طلب من مورد؟','إزاي أتابع المخزون؟'],en:['What are the subscription prices?','How do I log waste?','How do I order from a supplier?','How do I track stock?']};
  const presetIdx=q=>{let i=PRESETS.ar.indexOf(q);return i>=0?i:PRESETS.en.indexOf(q)};
  const fillEmpty=emp=>{emp.innerHTML='';const t=document.createElement('p');
   t.textContent=ar()?'جرّب واحد من دول، أو اكتب سؤالك تحت:':'Try one of these, or type your question below:';
   const grid=document.createElement('div');grid.className='kargo-help-prompts';
   (ar()?PRESETS.ar:PRESETS.en)
    .forEach(q=>{const b=document.createElement('button');b.type='button';b.textContent=q;b.onclick=()=>ask(q);grid.appendChild(b)});
   emp.append(t,grid)};
  const paint=()=>{const g=log.querySelector('[data-greeting] .kargo-help-bubble');if(g)g.textContent=greetText();const emp=log.querySelector('.kargo-help-empty');if(emp)fillEmpty(emp);panel.querySelector('strong').textContent=ar()?'مساعدة Kargo':'Kargo help';panel.querySelector('.kargo-help-status').textContent=ticketSeq?(ar()?'تيكت #':'Ticket #')+ticketSeq:(ar()?'متاح دلوقتي':'Available now');
   log.querySelectorAll('[data-preset-me]').forEach(e=>{e.textContent=PRESETS[ar()?'ar':'en'][+e.dataset.presetMe]});
   log.querySelectorAll('[data-preset-bot] .kargo-help-bubble').forEach(b=>{const q=PRESETS[ar()?'ar':'en'][+b.parentElement.dataset.presetBot],lang=ar()?'ar':'en';kargoHelpAnswerAsync(q).then(a=>{if(a&&(ar()?'ar':'en')===lang)b.textContent=a})});
   panel.querySelector('.kargo-help-history-btn').textContent=ar()?'شاتاتي القديمة':'My old chats';
   panel.querySelector('.kargo-help-new-btn').textContent=ar()?'شات جديد':'New chat';
   input.placeholder=ar()?'اسأل عن Kargo… أسعار، طلبات، مخزون، هدر':'Ask about Kargo… pricing, orders, stock, waste';
   panel.querySelector('[type=submit]').textContent=ar()?'ابعت':'Send';
   panel.querySelector('.kargo-help-note').innerHTML=ar()?'لازم تكون مسجل دخول عشان تبعت. <a href="login.html">سجل دخولك</a>':'Sign in to send a message. <a href="login.html">Log in</a>';
   };
  let greeted=false,threadId=null,ticketSeq=null;
  try{threadId=localStorage.getItem('kargo_support_thread')}catch(e){}
  let busy=false;
  // Public pages load no supabase-js (CSP), so preset prompts used to be
  // answered locally and never created a ticket/admin email. Send directly
  // to the Edge Function with the stored session token when present.
  const sendDirect=async q=>{let tok=null;try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.startsWith('sb-')&&k.endsWith('-auth-token')){const v=JSON.parse(localStorage.getItem(k));tok=v&&(v.access_token||(v.currentSession&&v.currentSession.access_token));if(tok)break}}}catch(e){}
   if(!tok)return null;
   const r=await fetch('https://nsvrjmnhbwrnblzwfdlk.supabase.co/functions/v1/support-chat',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+tok,apikey:'sb_publishable_MUzynqnW0_u7sRisuRpolA_XisB0xJM'},body:JSON.stringify({message:q,lang:L,thread_id:threadId})});
   if(!r.ok)throw new Error('support-chat '+r.status);return r.json()};
  const ask=async q=>{q=String(q||'').trim();if(!q||busy)return;const pi=presetIdx(q),meEl=say('me',q);if(pi>=0)meEl.dataset.presetMe=pi;
   busy=true;sendBtn.disabled=true;
   const botEl=say('bot','');if(pi>=0)botEl.dataset.presetBot=pi;const wait=botEl.querySelector('.kargo-help-bubble');wait.innerHTML='<span class="kargo-help-typing"><i></i><i></i><i></i></span>';
   try{let data;
    if(typeof sb!=='undefined'&&sb.functions){const r=await sb.functions.invoke('support-chat',{body:{message:q,lang:L,thread_id:threadId}});if(r.error)throw r.error;data=r.data}
    else{data=await sendDirect(q);if(!data){const a=await kargoHelpAnswerAsync(q);wait.textContent=a||(ar()?'سجل دخولك عشان تبعت لدعم Kargo.':'Sign in to message Kargo support.');return}}
    threadId=data.thread_id;try{localStorage.setItem('kargo_support_thread',threadId)}catch(e){}
    if(data.ticket_seq){ticketSeq=data.ticket_seq;panel.querySelector('.kargo-help-status').textContent=(ar()?'تيكت #':'Ticket #')+ticketSeq}wait.textContent=data.reply||await kargoHelpAnswerAsync(q)||(ar()?'وصلت رسالتك.':'Message received.')}
   catch(e){const a=await kargoHelpAnswerAsync(q);wait.textContent=a||(ar()?'لازم تسجل دخولك عشان تبعت لدعم Kargo، أو حصلت مشكلة مؤقتة.':'Sign in to message Kargo support, or try again shortly.');
    if(!a){const r=document.createElement('button');r.type='button';r.textContent=ar()?'حاول تاني':'Retry';r.onclick=()=>{r.remove();ask(q)};wait.append(' ',r)}}
   finally{busy=false;sendBtn.disabled=!input.value.trim();log.scrollTop=log.scrollHeight}};

  // ---- My old chats: list this user's threads, open one ----
  const histBox=panel.querySelector('.kargo-help-history');
  const authToken=()=>{try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.startsWith('sb-')&&k.endsWith('-auth-token')){const v=JSON.parse(localStorage.getItem(k));const t=v&&(v.access_token||(v.currentSession&&v.currentSession.access_token));if(t)return t}}}catch(e){}return null};
  const rest=async path=>{const tok=authToken();if(!tok)return null;
   const r=await fetch('https://nsvrjmnhbwrnblzwfdlk.supabase.co/rest/v1/'+path,{headers:{Authorization:'Bearer '+tok,apikey:'sb_publishable_MUzynqnW0_u7sRisuRpolA_XisB0xJM'}});
   if(!r.ok)throw new Error('rest '+r.status);return r.json()};
  const showChat=()=>{histBox.hidden=true;log.hidden=false;panel.querySelector('.kargo-help-form').hidden=false};
  const openThread=async t=>{try{
    const msgs=await rest('support_messages?select=sender,body,created_at&thread_id=eq.'+encodeURIComponent(t.id)+'&order=created_at.asc&limit=200');
    if(!msgs)throw new Error('guest');
    threadId=t.id;ticketSeq=t.ticket_seq||null;greeted=true;
    try{localStorage.setItem('kargo_support_thread',threadId)}catch(e){}
    log.innerHTML='';msgs.forEach(m=>say(m.sender==='user'?'me':'bot',m.body));
    if(!msgs.length)say('bot',greetText());
    showChat();paint();input.focus();
   }catch(e){histBox.querySelector('.kargo-help-history-note').textContent=ar()?'معرفناش نفتح الشات ده، حاول تاني.':'Could not open that chat, try again.'}};
  const showHistory=async()=>{histBox.hidden=false;log.hidden=true;panel.querySelector('.kargo-help-form').hidden=true;
   histBox.innerHTML='<p class="kargo-help-history-note"></p>';
   const note=histBox.querySelector('.kargo-help-history-note');
   if(!authToken()){note.textContent=ar()?'سجل دخولك عشان تشوف شاتاتك القديمة.':'Sign in to see your old chats.';return}
   note.textContent=ar()?'بنجيب شاتاتك…':'Loading your chats…';
   try{
    const threads=await rest('support_threads?select=id,ticket_seq,status,created_at,updated_at&order=updated_at.desc&limit=50');
    if(!threads||!threads.length){note.textContent=ar()?'لسه معندكش شاتات قديمة.':'No old chats yet.';return}
    const ids=threads.map(t=>t.id).join(',');
    const msgs=await rest('support_messages?select=thread_id,sender,body,created_at&thread_id=in.('+ids+')&order=created_at.asc&limit=1000').catch(()=>[]);
    const preview={},searchText={};
    (msgs||[]).forEach(m=>{if(m.sender==='user'&&!preview[m.thread_id])preview[m.thread_id]=m.body;
     searchText[m.thread_id]=(searchText[m.thread_id]||'')+' '+m.body});
    histBox.innerHTML='';
    const search=document.createElement('input');search.type='search';
    search.className='kargo-help-history-search';
    search.placeholder=ar()?'ابحث في شاتاتك القديمة…':'Search your old chats…';
    search.setAttribute('aria-label',search.placeholder);
    const list=document.createElement('div');list.className='kargo-help-history-list';
    histBox.append(search,list);
    const render=()=>{list.innerHTML='';let shown=0;
     threads.forEach(t=>{const item=kargoChatListItem(t,preview[t.id],ar()?'ar':'en');
      if(!kargoChatMatches(item,search.value,searchText[t.id]))return;shown++;
      const b=document.createElement('button');b.type='button';b.className='kargo-help-history-item'+(t.id===threadId?' is-current':'');
      const top=document.createElement('span');top.className='kargo-help-history-top';
      const ttl=document.createElement('strong');ttl.textContent=item.title;
      const meta=document.createElement('span');meta.textContent=item.date+' · '+item.state;
      top.append(ttl,meta);b.appendChild(top);
      if(item.preview){const pv=document.createElement('span');pv.className='kargo-help-history-preview';pv.textContent=item.preview;b.appendChild(pv)}
      b.onclick=()=>openThread(t);list.appendChild(b)});
     if(!shown){const p=document.createElement('p');p.className='kargo-help-history-note';
      p.textContent=ar()?'مفيش شات مطابق لبحثك.':'No chat matches your search.';list.appendChild(p)}};
    search.addEventListener('input',render);render();search.focus();
   }catch(e){note.textContent=ar()?'حصلت مشكلة مؤقتة، حاول تاني.':'Temporary problem, try again.'}};
  panel.querySelector('.kargo-help-history-btn').onclick=()=>{histBox.hidden?showHistory():showChat()};
  panel.querySelector('.kargo-help-new-btn').onclick=()=>{threadId=null;ticketSeq=null;greeted=true;
   try{localStorage.removeItem('kargo_support_thread')}catch(e){}
   log.innerHTML='';say('bot',greetText());log.lastChild.dataset.greeting='1';
   const emp=document.createElement('div');emp.className='kargo-help-empty';fillEmpty(emp);log.appendChild(emp);
   showChat();paint();input.focus()};
  btn.onclick=()=>{panel.hidden=!panel.hidden;btn.hidden=!panel.hidden;scrim.hidden=panel.hidden;paint();
   if(!panel.hidden&&!greeted){greeted=true;
    say('bot',greetText());log.lastChild.dataset.greeting='1';const emp=document.createElement('div');emp.className='kargo-help-empty';fillEmpty(emp);log.appendChild(emp)}
   if(!panel.hidden)input.focus()};
  const closePanel=()=>{panel.hidden=true;scrim.hidden=true;btn.hidden=false};
  panel.querySelector('.kargo-help-close').onclick=()=>{closePanel();btn.focus()};
  scrim.onclick=()=>{closePanel();btn.focus()};
  sendBtn.disabled=true;const grow=()=>{input.style.height='auto';input.style.height=Math.min(input.scrollHeight,120)+'px';sendBtn.disabled=!input.value.trim()||busy};input.addEventListener('input',grow);input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();panel.querySelector('form').requestSubmit()}});panel.querySelector('form').onsubmit=e=>{e.preventDefault();const v=input.value;input.value='';grow();ask(v)};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){closePanel()}});
  // Realtime: support replies inserted server-side appear live in the
  // open chat (RLS already limits rows to this user's own thread).
  const seenRt=new Set();
  window.addEventListener('kargo-realtime',e=>{const pl=e.detail||{};
   if(pl.table!=='support_messages'||pl.eventType!=='INSERT')return;
   const m=pl.new||{};if(m.sender!=='support'||!m.body)return;
   if(threadId&&m.thread_id&&m.thread_id!==threadId)return;
   if(m.id&&seenRt.has(m.id))return;if(m.id)seenRt.add(m.id);
   if(busy)return; // function reply already rendering this answer
   say('bot',m.body)})};
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();if(window.addEventListener)window.addEventListener('load',start)})();
