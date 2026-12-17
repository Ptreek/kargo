// Shared helpers for the dashboards. Load after kargo.js.
const $=id=>document.getElementById(id);
let L='ar';try{L=localStorage.getItem('kargo_lang')||'ar'}catch(e){}
function i18n(D,after){const t=k=>(D[L]&&D[L][k])||k;
 const apply=()=>{document.documentElement.lang=L;document.documentElement.dir=L==='ar'?'rtl':'ltr';
  document.querySelectorAll('[data-i]').forEach(e=>e.textContent=t(e.dataset.i));
  $('langTxt').textContent=L==='ar'?'English':'العربية';after&&after()};
 $('lang').onclick=()=>{L=L==='ar'?'en':'ar';try{localStorage.setItem('kargo_lang',L)}catch(e){}apply()};
 apply();return t}
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
const egp=n=>Number(n||0).toLocaleString(L==='ar'?'ar-EG':'en-EG',{maximumFractionDigits:2});
function toast(m,bad){const e=$('toast');e.textContent=m;e.style.borderColor=bad?'var(--danger)':'var(--accent)';e.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>e.style.display='none',3200)}
const NEXT={New:'Preparing',Preparing:'Shipped',Shipped:'Delivered'};
function row(tb,cells){const tr=el('tr');cells.forEach(c=>{const td=el('td');if(c instanceof Node)td.appendChild(c);else td.textContent=c;tr.appendChild(td)});tb.appendChild(tr);return tr}
const SHELL=(sub)=>`<header class="top"><div style="display:flex;align-items:center"><a href="index.html" class="brand" style="font-size:19px"><span class="logo"><img src="logo.svg" alt=""></span>Kargo</a><span class="who" id="who"></span></div><div class="top-actions"><span data-theme-toggle></span><button class="btn" id="lang" type="button"><i class="fa-solid fa-globe"></i> <span id="langTxt"></span></button></div></header>`;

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
function chart(id,type,labels,data,label,color){
 chartRegistry[id]=[id,type,labels,data,label,color];
 const c=$(id);if(!c||!window.Chart)return;if(c._c)c._c.destroy();
 const tok=n=>window.KARGO_THEME?KARGO_THEME.token(n):'';
 Chart.defaults.color=tok('muted')||'#5C7186';
 Chart.defaults.font.family='"IBM Plex Sans Arabic","Cairo",system-ui,sans-serif';
 const main=chartColor(color);
 c._c=new Chart(c,{type,data:{labels,datasets:[{label,data,borderColor:main,
   backgroundColor:main+'66',borderRadius:6,tension:.35,fill:type==='line'}]},
 options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},
  scales:{x:{grid:{display:false},ticks:{color:tok('muted')}},
          y:{beginAtZero:true,grid:{color:tok('chart-grid')},ticks:{color:tok('muted')}}}}})}
document.addEventListener('kargo-theme-change',()=>{
 Object.values(chartRegistry).forEach(args=>chart(...args))});
const cover=d=>d==null?'—':d<3?'bad':d<7?'warn':'ok';
