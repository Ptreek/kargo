// Admin-only AI team + live agents channel bridge (Supabase, RLS admin-only).
// Messages queue in ai_messages; agent replies arrive via the bridge worker
// worker and Realtime. No fake replies; sender shown as «الأدمن».
let AGENTS=[],MSGS=[],DELIVERIES=[],USAGE={};
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function setStatus(id,text){const el=document.getElementById(id);if(el)el.textContent=text}
function normSkills(s){return (Array.isArray(s)?s:[]).map(x=>typeof x==='string'?{name:x,pinned:false}:{name:String(x.name||''),pinned:!!x.pinned}).filter(x=>x.name)}
function agentName(slug){const a=AGENTS.find(x=>x.slug===slug);return a?a.display_name:slug}
function skillChips(a){return [...normSkills(a.skills)].sort((x,y)=>y.pinned-x.pinned).map(s=>`<span class="pill ${s.pinned?'signal-chip':''}">${s.pinned?'مثبّتة: ':''}${esc(s.name)}</span>`).join(' ')}
async function loadAll(){
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date());
 const [agents,msgs,deliveries,usage]=await Promise.all([
  sb.from('ai_agents').select('*').eq('enabled',true).order('created_at'),
  sb.from('ai_messages').select('*').order('created_at',{ascending:false}).limit(200),
  sb.from('ai_message_deliveries').select('*'),
  sb.from('ai_usage_daily').select('*').eq('day',today)]);
 if(agents.error)throw agents.error;
 AGENTS=agents.data||[];MSGS=(msgs.data||[]).slice().reverse();DELIVERIES=deliveries.data||[];USAGE={};
 for(const u of usage.data||[])USAGE[u.agent_slug]=u.used;
 renderAgents();
}
function renderAgents(){
 document.getElementById('agents').innerHTML=AGENTS.map(a=>{
  const cap=Math.max(0,+a.daily_cap||0),used=Math.min(cap,USAGE[a.slug]||0),left=cap-used,pct=cap?Math.round(used/cap*100):0;
  return `<article class="panel"><h3>${esc(a.display_name)} <span class="pill ${String(a.status).includes('مستني')?'warn':''}">${esc(a.status)}</span></h3>
  <p><b>${esc(a.role)}</b> · ${esc(a.runtime)} · صلاحية ${esc(a.permission)}</p>
  <p>السكلز: ${skillChips(a)}</p><p>APIs: ${(a.apis||[]).map(esc).join('، ')}</p>
  <p>الحد اليومي الداخلي: فاضل ${left} من ${cap}</p>
  <div style="height:8px;background:var(--border,#ddd);border-radius:99px"><div style="height:8px;width:${pct}%;background:var(--accent,#0891B2);border-radius:99px"></div></div>
  <p>${esc(a.tasks)}</p></article>`}).join('')+
  `<article class="panel" style="border-style:dashed"><h3>وكيل Muse جديد</h3><p>اربطه في Muse الأول، وبعدين سجّله هنا بالدور والسكلز والـAPIs والحد.</p></article>`;
 const opts=AGENTS.map(a=>`<option value="${esc(a.slug)}">${esc(a.display_name)}</option>`).join('');
 for(const id of ['direct-agent','skills-agent']){const el=document.getElementById(id),v=el.value;el.innerHTML=opts;if(v&&AGENTS.some(a=>a.slug===v))el.value=v}
 renderMsgs();renderSkillsEditor();
}
function renderMsgs(){
 const direct=document.getElementById('direct-agent').value;
 document.getElementById('direct-list').innerHTML=AGENTS.map(a=>`<button type="button" data-agent="${esc(a.slug)}" class="${a.slug===direct?'active':''}">${esc(a.display_name)}</button>`).join('');
 const show=(kind,slug)=>MSGS.filter(m=>m.kind===kind&&(kind==='group'||m.agent_slug===slug||m.sender_agent_slug===slug))
  .map(m=>{
   const sender=m.sender_type==='agent'?agentName(m.sender_agent_slug):'الأدمن';
   const dels=DELIVERIES.filter(d=>d.message_id===m.id);
   const time=m.created_at?new Date(m.created_at).toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'}):'';
   const st={queued:'مستنية الرد',delivered:'وصلت للوكيل',answered:'اترد عليها',failed:'فشل التسليم'}[m.status]||m.status;
   const dst=d=>({queued:'مستني',delivered:'وصلته',answered:'رد',failed:'فشل'}[d.status]||d.status);
   return `<div class="bubble ${m.sender_type==='agent'?'agent':'me'}"><div class="bubble-head"><b>${esc(sender)}</b><span>${esc(time)}</span></div><div class="bubble-body">${esc(m.body)}</div><small>${esc(st)}${dels.length?' · '+dels.map(d=>esc(agentName(d.agent_slug))+': '+esc(dst(d))).join('، '):''}</small></div>`;}).join('')||'<p class="hint">مفيش رسايل لسه.</p>';
 document.getElementById('direct-msgs').innerHTML=show('direct',direct);
 document.getElementById('group-msgs').innerHTML=show('group');
 for(const id of ['direct-msgs','group-msgs']){const el=document.getElementById(id);el.scrollTop=el.scrollHeight}
}
async function queue(kind,slug,body){
 body=String(body||'').trim();const statusId=kind==='group'?'group-status':'direct-status';
 if(!body){setStatus(statusId,'اكتب رسالة الأول.');return false}
 if(kind==='direct'&&!slug){setStatus(statusId,'اختار وكيل الأول.');return false}
 setStatus(statusId,'بيتبعت…');
 const key=(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2));
 const {data,error}=await sb.rpc('ai_send_message',{p_kind:kind,p_agent_slug:kind==='direct'?slug:null,p_body:body.slice(0,2000),p_idempotency_key:key});
 if(error){setStatus(statusId,'متبعتتش: '+error.message);return false}
 await loadAll();
 setStatus(statusId,data&&data.status==='queued'?'اتسجلت الرسالة queued ✓ ووصلت الجسر':'الرسالة اتسجلت بس التسليم فشل (الحد اليومي)');
 return true;
}
function renderSkillsEditor(){
 const slug=document.getElementById('skills-agent').value||AGENTS[0]?.slug,a=AGENTS.find(x=>x.slug===slug);if(!a)return;
 document.getElementById('skills-list').innerHTML=normSkills(a.skills).map((s,i)=>`<p>${s.pinned?'مثبّتة':''} ${esc(s.name)} <button type="button" data-pin="${i}">${s.pinned?'فك التثبيت':'ثبّت'}</button> <button type="button" data-del="${i}">حذف</button></p>`).join('')||'<p class="hint">مفيش سكلز.</p>';
 document.getElementById('edit-role').value=a.role;document.getElementById('edit-apis').value=(a.apis||[]).join(', ');
 document.getElementById('edit-permission').value=a.permission;document.getElementById('edit-cap').value=a.daily_cap;
}
async function updateAgent(fn){
 const slug=document.getElementById('skills-agent').value,a=AGENTS.find(x=>x.slug===slug);if(!a)return;
 const copy={...a,skills:normSkills(a.skills),apis:[...(a.apis||[])]};fn(copy);
 if(copy.skills.filter(x=>x.pinned).length>3){alert('أقصى 3 سكلز مثبّتة');return}
 const {error}=await sb.rpc('ai_update_agent',{p_slug:slug,p_role:copy.role,p_skills:copy.skills,p_apis:copy.apis,p_permission:copy.permission,p_daily_cap:+copy.daily_cap||a.daily_cap});
 if(error){alert('محصلش الحفظ: '+error.message);return}
 await loadAll();
}
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{
 document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('btn-primary',x===b));
 for(const t of ['direct','group','skills'])document.getElementById('tab-'+t).hidden=t!==b.dataset.tab;
}));
document.getElementById('direct-agent').addEventListener('change',renderMsgs);
document.getElementById('direct-list').addEventListener('click',e=>{const b=e.target.closest('[data-agent]');if(!b)return;document.getElementById('direct-agent').value=b.dataset.agent;renderMsgs()});
document.getElementById('skills-agent').addEventListener('change',renderSkillsEditor);
document.getElementById('direct-form').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target);if(await queue('direct',document.getElementById('direct-agent').value,String(f.get('body'))))e.target.reset()});
document.getElementById('group-form').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target);if(await queue('group','',String(f.get('body'))))e.target.reset()});
document.getElementById('skills-list').addEventListener('click',e=>{
 const pin=e.target.dataset.pin,del=e.target.dataset.del;
 if(pin!==undefined)updateAgent(a=>{a.skills[+pin].pinned=!a.skills[+pin].pinned});
 if(del!==undefined)updateAgent(a=>a.skills.splice(+del,1));
});
document.getElementById('add-skill').addEventListener('submit',e=>{e.preventDefault();const f=new FormData(e.target);const name=String(f.get('skill')).trim();if(name)updateAgent(a=>a.skills.push({name,pinned:false}));e.target.reset()});
document.getElementById('edit-agent').addEventListener('submit',e=>{e.preventDefault();const f=new FormData(e.target);updateAgent(a=>{a.role=f.get('role');a.apis=String(f.get('apis')).split(',').map(s=>s.trim()).filter(Boolean);a.permission=f.get('permission');a.daily_cap=+f.get('cap')||a.daily_cap})});
document.getElementById('add-agent').addEventListener('submit',async e=>{
 e.preventDefault();const f=new FormData(e.target);
 const skills=String(f.get('skills')).split(',').map(s=>s.trim()).filter(Boolean).map(name=>({name,pinned:false}));
 const {error}=await sb.rpc('ai_add_agent',{p_display_name:String(f.get('name')),p_role:String(f.get('role')),p_skills:skills,p_apis:String(f.get('apis')).split(',').map(s=>s.trim()).filter(Boolean),p_daily_cap:+f.get('cap')||200,p_tasks:String(f.get('tasks')||'')});
 if(error){alert('متضفش: '+error.message);return}
 e.target.reset();await loadAll();
});
loadAll().catch(err=>{setStatus('direct-status','مقدرناش نحمّل القناة: '+(err.message||err))});
sb.channel('ai-agents-channel')
 .on('postgres_changes',{event:'*',schema:'public',table:'ai_messages'},()=>loadAll().catch(()=>{}))
 .on('postgres_changes',{event:'*',schema:'public',table:'ai_message_deliveries'},()=>loadAll().catch(()=>{}))
 .subscribe();

setInterval(()=>loadAll().catch(()=>{}),5000);
