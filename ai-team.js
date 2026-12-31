// Admin-only AI team + chat queue. No schema yet: definitions/messages are
// local to this admin device until explicit schema approval. Messages are
// queued honestly; no fake live reply from Muse agents.
const AI_AUDIT_KEY='kargo_ai_team_audit_v1';
function audit(action,agent){try{const v=JSON.parse(localStorage.getItem(AI_AUDIT_KEY))||[];v.push({action,agent,at:new Date().toISOString()});localStorage.setItem(AI_AUDIT_KEY,JSON.stringify(v.slice(-200)))}catch(e){}}
const AI_TEAM_KEY='kargo_ai_team_agents_v1',AI_CHAT_KEY='kargo_ai_team_messages_v1';
const DEFAULT_AGENTS=[
 {name:'spidy',runtime:'Muse',role:'المنسق العام',skills:[{name:'تنسيق',pinned:true},{name:'تطوير Kargo',pinned:true},{name:'ذاكرة وقرارات',pinned:false}],apis:['GitHub','Supabase','Gmail','Facebook'],permission:'draft',cap:20,used:0,status:'شغال',tasks:'توزيع الشغل وعرض القرارات'},
 {name:'miles',runtime:'Muse',role:'المراجع',skills:[{name:'مراجعة',pinned:true},{name:'جاهزية إطلاق',pinned:false},{name:'براند',pinned:false}],apis:['Muse relay'],permission:'draft',cap:10,used:0,status:'مستني مراجعة',tasks:'مراجعة قبل أي تنفيذ أو نشر'},
 {name:'Muse',runtime:'Muse',role:'وكيل شبكة — الدور يتحدد',skills:[{name:'تطوير Kargo',pinned:false}],apis:['Muse relay'],permission:'read',cap:10,used:0,status:'مستني تحديد دور',tasks:'يشتغل مع الفريق بعد تحديد الدور'},
 {name:'Muse 2',runtime:'Muse',role:'وكيل شبكة جديد — الدور يتحدد',skills:[{name:'تطوير Kargo',pinned:false}],apis:['Muse relay'],permission:'read',cap:10,used:0,status:'جديد — مستني تحديد دور',tasks:'يشتغل مع الفريق بعد تحديد الدور'}
];
function normSkills(s){return (Array.isArray(s)?s:[]).map(x=>typeof x==='string'?{name:x,pinned:false}:{name:String(x.name||''),pinned:!!x.pinned}).filter(x=>x.name)}
let memAgents=null,memMsgs=null;
function normAgent(x){return {...x,name:String(x.name||'وكيل'),runtime:x.runtime||'Muse',role:x.role||'الدور يتحدد',skills:normSkills(x.skills),apis:Array.isArray(x.apis)?x.apis:[],permission:x.permission||'draft',cap:+x.cap||10,used:+x.used||0,status:String(x.status||'مستني'),tasks:x.tasks||''}}
function loadAgents(){
 let stored=null;try{stored=JSON.parse(localStorage.getItem(AI_TEAM_KEY))}catch(e){}
 const base=Array.isArray(memAgents)&&memAgents.length?memAgents:(Array.isArray(stored)&&stored.length?stored:[]);
 const agents=base.map(normAgent);
 // New network agents must appear even when an older roster is saved locally.
 for(const d of DEFAULT_AGENTS)if(!agents.some(a=>a.name===d.name))agents.push(normAgent(d));
 return agents;
}
function saveAgents(a){memAgents=a;try{localStorage.setItem(AI_TEAM_KEY,JSON.stringify(a))}catch(e){}}
function loadMsgs(){if(Array.isArray(memMsgs))return memMsgs;try{const v=JSON.parse(localStorage.getItem(AI_CHAT_KEY));return Array.isArray(v)?v:[]}catch(e){return[]}}
function saveMsgs(m){memMsgs=m;try{localStorage.setItem(AI_CHAT_KEY,JSON.stringify(m));return true}catch(e){return false}}
function setStatus(id,text){const el=document.getElementById(id);if(el)el.textContent=text}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function skillChips(a){return [...a.skills].sort((x,y)=>y.pinned-x.pinned).map(s=>`<span class="pill ${s.pinned?'signal-chip':''}">${s.pinned?'مثبّتة: ':''}${esc(s.name)}</span>`).join(' ')}
function renderAgents(){
 const agents=loadAgents();
 document.getElementById('agents').innerHTML=agents.map(a=>{
  const cap=Math.max(0,+a.cap||0),used=Math.min(cap,Math.max(0,+a.used||0)),left=cap-used,pct=cap?Math.round(used/cap*100):0;
  return `<article class="panel"><h3>${esc(a.name)} <span class="pill ${a.status.includes('مستني')?'warn':''}">${esc(a.status)}</span></h3>
  <p><b>${esc(a.role)}</b> · ${esc(a.runtime)} · صلاحية ${esc(a.permission)}</p>
  <p>السكلز: ${skillChips(a)}</p><p>APIs: ${a.apis.map(esc).join('، ')}</p>
  <p>الحد اليومي الداخلي: فاضل ${left} من ${cap}</p>
  <div style="height:8px;background:var(--border,#ddd);border-radius:99px"><div style="height:8px;width:${pct}%;background:var(--accent,#0891B2);border-radius:99px"></div></div>
  <p>${esc(a.tasks)}</p></article>`}).join('')+
  `<article class="panel" style="border-style:dashed"><h3>وكيل Muse جديد</h3><p>اربطه في Muse الأول، وبعدين سجّله هنا بالدور والسكلز والـAPIs والحد.</p></article>`;
 const opts=agents.map(a=>`<option value="${esc(a.name)}">${esc(a.name)}</option>`).join('');
 for(const id of ['direct-agent','skills-agent']){const el=document.getElementById(id),v=el.value;el.innerHTML=opts;if(v)el.value=v}
 renderMsgs();renderSkillsEditor();
}
function renderMsgs(){
 const msgs=loadMsgs(),direct=document.getElementById('direct-agent').value;
 const show=(kind,agent)=>msgs.filter(m=>m.kind===kind&&(kind==='group'||m.agent===agent)).map(m=>`<p><b>${esc(m.sender)}</b> · ${esc(m.status)}<br>${esc(m.body)}${m.deliveries?'<br><span class=hint>التسليم: '+m.deliveries.map(d=>esc(d.agent)+': '+esc(d.status)).join('، ')+'</span>':''}</p>`).join('')||'<p class="hint">مفيش رسايل لسه.</p>';
 document.getElementById('direct-msgs').innerHTML=show('direct',direct);
 document.getElementById('group-msgs').innerHTML=show('group');
}
function queue(kind,agent,body){
 body=String(body||'').trim();const statusId=kind==='group'?'group-status':'direct-status';
 if(!body){setStatus(statusId,'اكتب رسالة الأول.');return false}
 if(kind==='direct'&&!agent){setStatus(statusId,'اختار وكيل الأول.');return false}
 const msgs=loadMsgs();msgs.push({id:Date.now()+'-'+Math.random().toString(36).slice(2),kind,agent:agent||'',sender:'الأدمن',body:body.slice(0,2000),status:'queued',deliveries:(kind==='group'?loadAgents().map(a=>({agent:a.name,status:'queued'})):[{agent,status:'queued'}]),created_at:new Date().toISOString()});
 const saved=saveMsgs(msgs.slice(-200));audit('message-queued',agent||'group');renderMsgs();
 setStatus(statusId,saved?'اتسجلت الرسالة queued ✓':'اتسجلت الرسالة queued في الجلسة دي ✓ (التخزين المحلي مش متاح)');
 return true;
}
function renderSkillsEditor(){
 const agents=loadAgents(),name=document.getElementById('skills-agent').value||agents[0]?.name,a=agents.find(x=>x.name===name);if(!a)return;
 document.getElementById('skills-list').innerHTML=a.skills.map((s,i)=>`<p>${s.pinned?'مثبّتة':''} ${esc(s.name)} <button type="button" data-pin="${i}">${s.pinned?'فك التثبيت':'ثبّت'}</button> <button type="button" data-del="${i}">حذف</button></p>`).join('')||'<p class="hint">مفيش سكلز.</p>';
 document.getElementById('edit-role').value=a.role;document.getElementById('edit-apis').value=a.apis.join(', ');
 document.getElementById('edit-permission').value=a.permission;document.getElementById('edit-cap').value=a.cap;
}
function updateAgent(fn){audit('agent-edit',document.getElementById('skills-agent').value);const agents=loadAgents(),name=document.getElementById('skills-agent').value,a=agents.find(x=>x.name===name);if(!a)return;fn(a);saveAgents(agents);renderAgents()}
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{
 document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('btn-primary',x===b));
 for(const t of ['direct','group','skills'])document.getElementById('tab-'+t).hidden=t!==b.dataset.tab;
}));
document.getElementById('direct-agent').addEventListener('change',renderMsgs);
document.getElementById('skills-agent').addEventListener('change',renderSkillsEditor);
document.getElementById('direct-form').addEventListener('submit',e=>{e.preventDefault();const f=new FormData(e.target);if(queue('direct',document.getElementById('direct-agent').value,String(f.get('body'))))e.target.reset()});
document.getElementById('group-form').addEventListener('submit',e=>{e.preventDefault();const f=new FormData(e.target);if(queue('group','',String(f.get('body'))))e.target.reset()});
document.getElementById('skills-list').addEventListener('click',e=>{
 const pin=e.target.dataset.pin,del=e.target.dataset.del;
 if(pin!==undefined)updateAgent(a=>{const s=a.skills[+pin];if(!s.pinned&&a.skills.filter(x=>x.pinned).length>=3){alert('أقصى 3 سكلز مثبّتة');return}s.pinned=!s.pinned});
 if(del!==undefined)updateAgent(a=>a.skills.splice(+del,1));
});
document.getElementById('add-skill').addEventListener('submit',e=>{e.preventDefault();const f=new FormData(e.target);updateAgent(a=>a.skills.push({name:String(f.get('skill')).trim(),pinned:false}));e.target.reset()});
document.getElementById('edit-agent').addEventListener('submit',e=>{e.preventDefault();const f=new FormData(e.target);updateAgent(a=>{a.role=f.get('role');a.apis=String(f.get('apis')).split(',').map(s=>s.trim()).filter(Boolean);a.permission=f.get('permission');a.cap=+f.get('cap')||a.cap})});
document.getElementById('add-agent').addEventListener('submit',e=>{
 e.preventDefault();const f=new FormData(e.target),agents=loadAgents();
 agents.push({name:f.get('name'),runtime:'Muse',role:f.get('role'),skills:normSkills(String(f.get('skills')).split(',').map(s=>s.trim()).filter(Boolean)),apis:String(f.get('apis')).split(',').map(s=>s.trim()).filter(Boolean),permission:'draft',cap:+f.get('cap')||10,used:0,status:'مستني الإضافة',tasks:f.get('tasks')});
 saveAgents(agents);e.target.reset();renderAgents();
});
renderAgents();
