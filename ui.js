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
const SHELL=(sub)=>`<header class="top"><div style="display:flex;align-items:center"><a href="index.html" class="brand" style="font-size:19px"><i class="fa-solid fa-cube"></i>Kargo</a><span class="who" id="who"></span></div><div class="top-actions"><button class="btn" id="lang" type="button"><i class="fa-solid fa-globe"></i> <span id="langTxt"></span></button></div></header>`;

function chart(id,type,labels,data,label,color){const c=$(id);if(!c||!window.Chart)return;if(c._c)c._c.destroy();
 Chart.defaults.color='#9fb0c8';Chart.defaults.font.family='Cairo,system-ui,sans-serif';
 c._c=new Chart(c,{type,data:{labels,datasets:[{label,data,borderColor:color||'#38bdf8',backgroundColor:(color||'#38bdf8')+'66',borderRadius:6,tension:.35,fill:type==='line'}]},
 options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{x:{grid:{display:false}},y:{beginAtZero:true,grid:{color:'#22304a'}}}}})}
const cover=d=>d==null?'—':d<3?'bad':d<7?'warn':'ok';
