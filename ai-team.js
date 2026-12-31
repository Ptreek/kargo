// Admin-only AI team chat (individual + group, one chat system) + skills.
// Live bridge (Supabase, RLS admin-only). Each agent replies themselves via
// the bridge; no fake replies; sender shown as «الأدمن». Skill installs are
// requested by GitHub repo URL and carried out by the named agent itself.
let AGENTS=[],MSGS=[],DELIVERIES=[],USAGE={},INSTALLS=[],CONV='group',SKILL_AGENT='';
let LOAD_SEQ=0,CHAT_SIG='',FULL_SIG='',FIRST_RENDER=true;
const COLORS={spidy:'#0B1F3A',miles:'#164E63',claude:'#0891B2','claude-2':'#0369A1'};
function color(slug){return COLORS[slug]||'#0891B2'}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function setStatus(id,text){const el=document.getElementById(id);if(el)el.textContent=text}
function normSkills(s){return (Array.isArray(s)?s:[]).map(x=>typeof x==='string'?{name:x,pinned:false}:{name:String(x.name||''),pinned:!!x.pinned}).filter(x=>x.name)}
function agentName(slug){const a=AGENTS.find(x=>x.slug===slug);return a?a.display_name:slug}
function initial(name){return esc(String(name||'?').trim().charAt(0).toUpperCase())}
function skillChips(a){return [...normSkills(a.skills)].sort((x,y)=>y.pinned-x.pinned).map(s=>`<span class="pill">${s.pinned?'مثبّتة: ':''}${esc(s.name)}</span>`).join(' ')}
function convMsgs(conv){return MSGS.filter(m=>conv==='group'?m.kind==='group':(m.kind==='direct'&&(m.agent_slug===conv||m.sender_agent_slug===conv)))}
function chatSig(){return MSGS.map(m=>m.id+':'+m.status).join(',')+'|'+DELIVERIES.map(d=>d.message_id+d.agent_slug+d.status).join(',')}
async function loadAll(light){
 const seq=++LOAD_SEQ;
 const msgsQ=sb.from('ai_messages').select('*').order('created_at',{ascending:false}).limit(200);
 const delsQ=sb.from('ai_message_deliveries').select('*');
 if(light){
  const [msgs,deliveries]=await Promise.all([msgsQ,delsQ]);
  if(seq!==LOAD_SEQ)return; // a newer load started; never overwrite it with stale data
  if(msgs.error)throw msgs.error;if(deliveries.error)throw deliveries.error;
  MSGS=(msgs.data||[]).slice().reverse();DELIVERIES=deliveries.data||[];
  const sig=chatSig();if(sig!==CHAT_SIG){CHAT_SIG=sig;renderChat()}
  return;
 }
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date());
 const [agents,msgs,deliveries,usage,installs]=await Promise.all([
  sb.from('ai_agents').select('*').eq('enabled',true).order('created_at'),msgsQ,delsQ,
  sb.from('ai_usage_daily').select('*').eq('day',today),
  sb.from('ai_skill_installs').select('*').order('created_at',{ascending:false}).limit(50)]);
 if(seq!==LOAD_SEQ)return;
 if(agents.error)throw agents.error;if(msgs.error)throw msgs.error;if(deliveries.error)throw deliveries.error;
 AGENTS=agents.data||[];MSGS=(msgs.data||[]).slice().reverse();DELIVERIES=deliveries.data||[];USAGE={};
 for(const u of usage.data||[])USAGE[u.agent_slug]=u.used;
 INSTALLS=installs.error?[]:(installs.data||[]); // table lands with the approved migration
 if(!SKILL_AGENT&&AGENTS[0])SKILL_AGENT=AGENTS[0].slug;
 const sig=chatSig(),full=JSON.stringify([AGENTS,USAGE,INSTALLS]);
 if(sig!==CHAT_SIG||FIRST_RENDER){CHAT_SIG=sig;renderChat()}
 if(full!==FULL_SIG){FULL_SIG=full;renderAgents();renderSkills()}
}
function renderAgents(){
 document.getElementById('agents').innerHTML=AGENTS.map(a=>{
  const cap=Math.max(0,+a.daily_cap||0),used=Math.min(cap,USAGE[a.slug]||0),left=cap-used,pct=cap?Math.round(used/cap*100):0;
  return `<article class="panel"><h3>${esc(a.display_name)} <span class="pill">${esc(a.status)}</span></h3>
  <p><b>${esc(a.role)}</b> · ${esc(a.runtime)} · صلاحية ${esc(a.permission)}</p>
  <p>السكلز: ${skillChips(a)}</p><p>APIs: ${(a.apis||[]).map(esc).join('، ')}</p>
  <p>الحد اليومي الداخلي: فاضل ${left} من ${cap}</p>
  <div style="height:8px;background:var(--border,#ddd);border-radius:99px"><div style="height:8px;width:${pct}%;background:var(--accent,#0891B2);border-radius:99px"></div></div>
  <p>${esc(a.tasks)}</p></article>`}).join('')+
  `<article class="panel" style="border-style:dashed"><h3>وكيل Muse جديد</h3><p>اربطه في Muse الأول، وبعدين سجّله هنا بالدور والسكلز والـAPIs والحد.</p></article>`;
}
function convItem(conv,name,sub,bg){
 const last=convMsgs(conv).slice(-1)[0];
 const time=last&&last.created_at?new Date(last.created_at).toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'}):'';
 const preview=last?((last.sender_type==='agent'?agentName(last.sender_agent_slug):'الأدمن')+': '+last.body):sub;
 return `<button type="button" class="conv ${CONV===conv?'active':''}" data-conv="${esc(conv)}">
  <span class="avatar" style="background:${bg}">${initial(name)}</span>
  <span class="conv-meta"><span class="conv-name">${esc(name)}<time>${esc(time)}</time></span>
  <span class="conv-last">${esc(preview)}</span></span><span class="dot" aria-hidden="true"></span></button>`;
}
function renderChat(){
 document.getElementById('conv-list').innerHTML=
  convItem('group','جروب الفريق','كل الوكلاء في شات واحد','#0891B2')+
  AGENTS.map(a=>convItem(a.slug,a.display_name,a.role,color(a.slug))).join('');
 const isGroup=CONV==='group',a=AGENTS.find(x=>x.slug===CONV);
 document.getElementById('chat-title').textContent=isGroup?'جروب الفريق':(a?a.display_name:CONV);
 document.getElementById('chat-sub').textContent=isGroup?'كل الوكلاء بيردوا بنفسهم':(a?a.role+' · بيرد بنفسه':'');
 const av=document.getElementById('chat-avatar');
 av.textContent=isGroup?'ف':(a?a.display_name.trim().charAt(0).toUpperCase():'?');
 av.style.background=isGroup?'#0891B2':color(CONV);
 const box0=document.getElementById('msgs');
 const nearBottom=FIRST_RENDER||box0.scrollHeight-box0.scrollTop-box0.clientHeight<120;
 const dst=d=>({queued:'مستني',delivered:'وصلته',answered:'رد',failed:'فشل'}[d.status]||d.status);
 let lastDay='';
 document.getElementById('msgs').innerHTML=convMsgs(CONV).map(m=>{
  const d=m.created_at?new Date(m.created_at):null;
  const day=d?d.toLocaleDateString('ar-EG',{weekday:'long',day:'numeric',month:'long'}):'';
  const sep=day&&day!==lastDay?`<div class="day-sep">${esc(day)}</div>`:'';lastDay=day||lastDay;
  const time=d?d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'}):'';
  if(m.sender_type==='agent'){
   const slug=m.sender_agent_slug;
   return sep+`<div class="row agent" style="--agent:${color(slug)}"><span class="avatar" style="background:${color(slug)}">${initial(agentName(slug))}</span>
    <div class="bubble"><div class="who">${esc(agentName(slug))}</div><div class="body">${esc(m.body)}</div>
    <div class="meta"><span>${esc(time)}</span></div></div></div>`;
  }
  const dels=DELIVERIES.filter(x=>x.message_id===m.id);
  const st={queued:'مستنية الرد',delivered:'وصلت',answered:'اترد عليها',failed:'فشل التسليم'}[m.status]||m.status;
  return sep+`<div class="row me"><div class="bubble"><div class="body">${esc(m.body)}</div>
   <div class="meta"><span>${esc(time)}</span><span>${esc(st)}${dels.length>1?' · '+dels.map(x=>esc(agentName(x.agent_slug))+': '+esc(dst(x))).join('، '):''}</span></div></div></div>`;
 }).join('')||'<p class="hint" style="text-align:center">مفيش رسايل لسه. ابعت أول رسالة.</p>';
 const box=document.getElementById('msgs');
 if(nearBottom){box.scrollTop=box.scrollHeight;document.getElementById('new-reply-btn').hidden=true}
 else document.getElementById('new-reply-btn').hidden=false;
 FIRST_RENDER=false;
}
async function queue(body){
 body=String(body||'').trim();
 if(!body){setStatus('chat-status','اكتب رسالة الأول.');return false}
 setStatus('chat-status','بيتبعت…');
 const key=(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2));
 const {data,error}=await sb.rpc('ai_send_message',{p_kind:CONV==='group'?'group':'direct',p_agent_slug:CONV==='group'?null:CONV,p_body:body.slice(0,2000),p_idempotency_key:key});
 if(error){setStatus('chat-status','متبعتتش: '+error.message);return false}
 await loadAll();
 setStatus('chat-status',data&&data.status==='queued'?'اتسجلت الرسالة queued والوكيل صحي':'الرسالة اتسجلت بس التسليم فشل (الحد اليومي)');
 return true;
}
const GH_RE=/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\/tree\/[A-Za-z0-9_.\/-]+)?\/?$/;
function renderSkills(){
 document.getElementById('skills-chips').innerHTML=AGENTS.map(a=>
  `<button type="button" data-skill-agent="${esc(a.slug)}" class="${a.slug===SKILL_AGENT?'active':''}">${esc(a.display_name)}</button>`).join('');
 const a=AGENTS.find(x=>x.slug===SKILL_AGENT);if(!a)return;
 const st={queued:['مستنية التنزيل','wait'],checking:['بيفحص السكل','wait'],needs_approval:['محتاجة موافقة صريحة','wait'],
  installed:['اتركّبت','ok'],failed:['فشلت','bad'],rejected:['اترفضت','bad']};
 document.getElementById('install-list').innerHTML=INSTALLS.filter(i=>i.agent_slug===SKILL_AGENT).map(i=>{
  const s=st[i.status]||[i.status,''];
  return `<div class="install-card"><span class="st ${s[1]}">${esc(s[0])}</span>
   ${i.skill_name?`<b> ${esc(i.skill_name)}</b>`:''}<br><code>${esc(i.repo_url)}</code>
   ${i.commit_sha?`<br><small>نسخة مثبّتة: <code>${esc(String(i.commit_sha).slice(0,12))}</code></small>`:''}
   ${i.note?`<br><small>${esc(i.note)}</small>`:''}</div>`}).join('');
 document.getElementById('skills-list').innerHTML=normSkills(a.skills).map((s,i)=>
  `<p>${s.pinned?'مثبّتة ':''}${esc(s.name)} <button type="button" data-pin="${i}">${s.pinned?'فك التثبيت':'ثبّت'}</button> <button type="button" data-del="${i}">حذف</button></p>`).join('')||'<p class="hint">مفيش سكلز.</p>';
 document.getElementById('edit-role').value=a.role;document.getElementById('edit-apis').value=(a.apis||[]).join(', ');
 document.getElementById('edit-permission').value=a.permission;document.getElementById('edit-cap').value=a.daily_cap;
}
async function updateAgent(fn){
 const a=AGENTS.find(x=>x.slug===SKILL_AGENT);if(!a)return;
 const copy={...a,skills:normSkills(a.skills),apis:[...(a.apis||[])]};fn(copy);
 if(copy.skills.filter(x=>x.pinned).length>3){alert('أقصى 3 سكلز مثبّتة');return}
 const {error}=await sb.rpc('ai_update_agent',{p_slug:SKILL_AGENT,p_role:copy.role,p_skills:copy.skills,p_apis:copy.apis,p_permission:copy.permission,p_daily_cap:+copy.daily_cap||a.daily_cap});
 if(error){alert('محصلش الحفظ: '+error.message);return}
 await loadAll();
}
document.getElementById('conv-list').addEventListener('click',e=>{
 const b=e.target.closest('[data-conv]');if(!b)return;CONV=b.dataset.conv;FIRST_RENDER=true;
 document.getElementById('chat-shell').classList.add('open');renderChat();
});
document.getElementById('back-btn').addEventListener('click',()=>document.getElementById('chat-shell').classList.remove('open'));
document.querySelector('[data-tab="skills"]').addEventListener('click',()=>{
 const s=document.getElementById('tab-skills');s.hidden=!s.hidden;if(!s.hidden)s.scrollIntoView({behavior:'smooth'});
});
document.getElementById('composer').addEventListener('submit',async e=>{
 e.preventDefault();const ta=document.getElementById('composer-body');
 if(await queue(ta.value)){ta.value='';ta.style.height='auto'}
});
const ta=document.getElementById('composer-body');
ta.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();document.getElementById('composer').requestSubmit()}});
ta.addEventListener('input',()=>{ta.style.height='auto';ta.style.height=Math.min(ta.scrollHeight,120)+'px'});
document.getElementById('skills-chips').addEventListener('click',e=>{
 const b=e.target.closest('[data-skill-agent]');if(!b)return;SKILL_AGENT=b.dataset.skillAgent;renderSkills();
});
document.getElementById('install-skill').addEventListener('submit',async e=>{
 e.preventDefault();const f=new FormData(e.target),url=String(f.get('repo')||'').trim();
 if(!GH_RE.test(url)){setStatus('install-status','اللينك لازم يكون ريبو GitHub: https://github.com/owner/repo');return}
 setStatus('install-status','بيتسجل طلب التركيب…');
 const {error}=await sb.rpc('ai_request_skill_install',{p_agent_slug:SKILL_AGENT,p_repo_url:url});
 if(error){setStatus('install-status','متسجلش: '+error.message);return}
 e.target.reset();await loadAll();
 setStatus('install-status','اتسجل طلب التركيب الوكيل هينزّل السكل ويفحصها ويعرض النتيجة، والتركيب الفعلي بعد موافقة صريحة على السكل دي.');
});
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
document.getElementById('new-reply-btn').addEventListener('click',()=>{
 const box=document.getElementById('msgs');box.scrollTop=box.scrollHeight;
 document.getElementById('new-reply-btn').hidden=true;
});
document.getElementById('msgs').addEventListener('scroll',e=>{
 const b=e.target;if(b.scrollHeight-b.scrollTop-b.clientHeight<120)document.getElementById('new-reply-btn').hidden=true;
});
loadAll().catch(err=>setStatus('chat-status','مقدرناش نحمّل الشات: '+(err.message||err)));
// Replies appear without manual refresh: Realtime push (authenticated, so RLS
// lets admin rows through) + a light 3s poll of messages/deliveries as
// fallback if the socket drops. Full reload every 30s for agents/skills.
let RT_TRIES=0;
async function subscribeRealtime(){
 try{
  const {data}=await sb.auth.getSession();
  if(data&&data.session)await sb.realtime.setAuth(data.session.access_token);
 }catch(e){}
 sb.channel('ai-agents-channel')
  .on('postgres_changes',{event:'*',schema:'public',table:'ai_messages'},()=>loadAll(true).catch(()=>{}))
  .on('postgres_changes',{event:'*',schema:'public',table:'ai_message_deliveries'},()=>loadAll(true).catch(()=>{}))
  .on('postgres_changes',{event:'*',schema:'public',table:'ai_skill_installs'},()=>loadAll().catch(()=>{}))
  .subscribe(status=>{
   if(status==='SUBSCRIBED'){RT_TRIES=0;setStatus('live-status','متصل لحظيًا ✓ الردود بتظهر لوحدها')}
   else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
    setStatus('live-status','الاتصال اللحظي بيحاول تاني… الردود بتتحدث كل 3 ثواني');
    if(RT_TRIES<10){RT_TRIES++;setTimeout(()=>{sb.removeAllChannels().then(subscribeRealtime).catch(()=>{})},Math.min(30000,2000*RT_TRIES))}
   }
  });
}
sb.auth.onAuthStateChange((event,session)=>{if(session)sb.realtime.setAuth(session.access_token).catch(()=>{})});
subscribeRealtime();
setInterval(()=>{if(!document.hidden)loadAll(true).catch(()=>{})},3000);
setInterval(()=>{if(!document.hidden)loadAll().catch(()=>{})},30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadAll(true).catch(()=>{})});
window.addEventListener('focus',()=>loadAll(true).catch(()=>{}));
window.addEventListener('online',()=>loadAll(true).catch(()=>{}));
