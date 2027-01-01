// Admin-only AI team chat (individual + group, one chat system) + skills.
// Live bridge (Supabase, RLS admin-only). Each agent replies themselves via
// the bridge; no fake replies; admin sender name shown from their profile (sender_admin -> profiles), fallback «الأدمن». Skill installs are
// requested by GitHub repo URL and carried out by the named agent itself.
let AGENTS=[],MSGS=[],DELIVERIES=[],USAGE={},INSTALLS=[],APPROVALS=[],ADMINS={},ADMIN_LIST=[],DM_MSGS=[],DM_READY=false,ME_ID='',CONV='group',SKILL_AGENT='';
let PROFILE_STATUS='',PROFILE_STATUS_OK=false,PROFILE_DIRTY=false;
let SENDING=false,LOAD_SEQ=0,CHAT_SIG='',FULL_SIG='',FIRST_RENDER=true,LAST_VISIBLE_ID='',RT_CONNECTED=false,LAST_SYNC=0,LAST_FALLBACK=0,PENDING=[],LANG=localStorage.getItem('kargo-ai-lang')||'ar',SEEN=JSON.parse(localStorage.getItem('kargo-ai-seen')||'{}');
const I18N={ar:{adminOnly:'أدمن فقط',title:'فريق الـAI',intro:'شات واحد للفريق: اختار جروب الفريق أو أي وكيل لوحده، وكل وكيل بيرد بنفسه. الرسالة بتصحّي الوكيل عند وصولها، وحالة كل رد باينة تحت رسالتك. مفيش رد وهمي.',conversations:'المحادثات',waiting:'الوكيل بيجهز الرد…',group:'جروب الفريق',groupSub:'كل الوكلاء بيردوا بنفسهم',empty:'مفيش رسايل لسه',emptySub:'ابعت أول رسالة والرد هيظهر هنا لحظيًا.',placeholder:'رسالة',send:'ابعت',live:'متصل لحظيًا ✓ الردود بتظهر لوحدها',fallback:'الاتصال اللحظي بيحاول تاني… فيه تحديث احتياطي'},en:{adminOnly:'Admin only',title:'AI Team',intro:'One team chat: choose the group or a single agent. Each agent replies itself; a new message wakes it and reply state stays visible. No fake replies.',conversations:'Conversations',waiting:'Agent is preparing a reply…',group:'Team group',groupSub:'Every agent replies itself',empty:'No messages yet',emptySub:'Send the first message and the reply will appear here live.',placeholder:'Message',send:'Send',live:'Live ✓ replies appear automatically',fallback:'Reconnecting live… fallback refresh is on'}};
function t(k){return I18N[LANG][k]||k}
function applyLang(){document.documentElement.lang=LANG;document.documentElement.dir=LANG==='ar'?'rtl':'ltr';document.querySelectorAll('[data-i18n]').forEach(e=>e.textContent=t(e.dataset.i18n));const b=document.getElementById('lang-toggle');if(b)b.textContent=LANG==='ar'?'English':'العربية';const ta=document.getElementById('composer-body');if(ta)ta.placeholder=t('placeholder');localStorage.setItem('kargo-ai-lang',LANG)}
const COLORS={spidy:'#0B1F3A',miles:'#164E63',claude:'#0891B2','claude-2':'#0369A1'};
function color(slug){return COLORS[slug]||'#0891B2'}
function imgPath(body){const m=String(body||'').match(/\[img:([A-Za-z0-9_\/-]+\.(?:jpg|png|webp))\]/);return m?m[1]:''}
function bodyHtml(m){const path=imgPath(m.body);const text=String(m.body||'').replace(/\[img:[^\]]+\]/,'').trim();const own=m.sender_type!=='agent'&&m.sender_admin&&m.sender_admin===ME_ID;return (path?`<img class="msg-img" data-img-path="${esc(path)}" alt="صورة في الشات" loading="lazy">${own?`<button type="button" class="img-delete" data-img-delete="${esc(path)}">احذف الصورة</button>`:''}`:'')+(text?mentionHtml(text):'')}
async function fillSignedImages(){for(const el of document.querySelectorAll('img.msg-img[data-img-path]:not([src])')){const{data,error}=await sb.storage.from('ai-team-images').createSignedUrl(el.dataset.imgPath,3600);if(!error&&data)el.src=data.signedUrl;else{el.alt='الصورة مش متاحة — دوس تحاول تاني';el.dataset.imgRetry='1'}}}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function setStatus(id,text){const el=document.getElementById(id);if(el)el.textContent=text}
function normSkills(s){return (Array.isArray(s)?s:[]).map(x=>typeof x==='string'?{name:x,pinned:false,source:'internal',status:'applied'}:{name:String(x.name||''),pinned:!!x.pinned,source:x.source==='external'?'external':'internal',status:String(x.status||'applied')}).filter(x=>x.name)}
const DISPLAY_NAMES={claude:'venom','claude-2':'tomy'}; // display only; slug stays claude-2 for routing
function agentName(slug){if(DISPLAY_NAMES[slug])return DISPLAY_NAMES[slug];const a=AGENTS.find(x=>x.slug===slug);return a?a.display_name:slug}
function cleanAdminName(v){const n=String(v||'').trim();return (!n||/^(admin|00|—|-)$/i.test(n)||/^\d+$/.test(n))?'':n.slice(0,40)}
function adminName(m){const stored=cleanAdminName(m&&m.sender_admin_name);if(stored)return stored;const id=m&&(m.sender_admin||(m.local_status?ME_ID:''));return (id&&ADMINS[id])||(LANG==='ar'?'الأدمن':'Admin')}
const ADMIN_COLORS=['#0891B2','#164E63','#0369A1','#0E7490','#155E75','#1D4ED8'];
function adminColor(m){const id=String((m&&(m.sender_admin||(m.local_status?ME_ID:'')))||'');let h=0;for(const c of id)h=(h*31+c.charCodeAt(0))>>>0;return ADMIN_COLORS[h%ADMIN_COLORS.length]}
function isDmConv(c){return String(c||'').startsWith('admin:')}
function dmPeerId(c){return isDmConv(c)?String(c).slice(6):''}
function adminProfile(id){return ADMIN_LIST.find(p=>p.id===id)||{id}}
function adminDisplayName(id){const p=adminProfile(id);return cleanAdminName(p.display_name)||cleanAdminName(p.org_name)||ADMINS[id]||(LANG==='ar'?'الأدمن':'Admin')}
function adminAvatar(id){const p=adminProfile(id);return avatarHtml('admin',adminDisplayName(id),p.avatar_url)}
function dmMsgs(peer){return DM_MSGS.filter(m=>(m.sender_admin===ME_ID&&m.recipient_admin===peer)||(m.sender_admin===peer&&m.recipient_admin===ME_ID))}
function ticks(m){const st=m.local_status||m.status;if(st==='failed')return '<span class="ticks failed" title="فشل">!</span>';if(st==='sending')return '<span class="ticks" title="بيتبعت">◷</span>';if(st==='answered')return '<span class="ticks read" title="اترد عليها">✓✓</span>';if(st==='delivered')return '<span class="ticks" title="وصلت">✓✓</span>';return '<span class="ticks" title="اتسجلت">✓</span>'}
function initial(name){return esc(String(name||'?').trim().charAt(0).toUpperCase())}
const AVATARS={miles:'avatars/miles.svg?v=88',spidy:'avatars/spidy.svg?v=88',claude:'avatars/claude.svg?v=5','claude-2':'avatars/tomy.svg?v=1',admin:'logo.svg',group:'octopus.svg'};
function safeAvatarUrl(u){u=String(u||'').trim();return /^(avatars\/[a-z0-9._-]+(\?v=[0-9]+)?|octopus\.svg|logo\.svg|data:image\/(png|jpeg|webp);|https:\/\/kargo\.software\/avatars\/[a-z0-9._-]+\.svg(\?v=[0-9]+)?$|https:\/\/[a-z0-9.-]+\/[a-z0-9._~%/-]+\.(png|jpe?g|webp)(\?[a-z0-9=&_-]+)?$)/i.test(u)?u:''}
function avatarHtml(slug,name,url){
 const agent=AGENTS.find(x=>x.slug===slug);
 const src=safeAvatarUrl(url||(agent&&agent.avatar_url))||(slug==='admin'?'':(AVATARS[slug]||''));
 const brand=slug==='group';
 const bg=slug==='admin'?'linear-gradient(135deg,#0B1F3A,#0891B2)':(brand?'#F3F6F9':color(slug));
 return `<span class="avatar${brand?' avatar-brand':''}${slug==='admin'?' avatar-admin':''}" style="background:${bg}" aria-hidden="true"><span class="avatar-fallback">${initial(name)}</span>${src?`<img src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">`:''}</span>`;
}
function skillChips(a){return [...normSkills(a.skills)].sort((x,y)=>y.pinned-x.pinned).map(s=>`<span class="pill">${s.pinned?'مثبّتة: ':''}${esc(s.name)}</span>`).join(' ')}
function convMsgs(conv){return MSGS.filter(m=>conv==='group'?m.kind==='group':conv==='specialists'?m.kind==='specialists':(m.kind==='direct'&&(m.agent_slug===conv||m.sender_agent_slug===conv)))}
function chatSig(){return MSGS.map(m=>m.id+':'+m.status+':'+(m.sender_admin||'')+':'+(m.sender_admin_name||'')).join(',')+'|'+JSON.stringify(ADMINS)+'|'+JSON.stringify(ADMIN_LIST)+'|'+DM_MSGS.map(m=>m.id+':'+(m.read_at||'')).join(',')+'|'+DELIVERIES.map(d=>d.message_id+d.agent_slug+d.status).join(',')}
async function loadAll(light){
 const seq=++LOAD_SEQ;
 const msgsQ=sb.from('ai_messages').select('*').order('created_at',{ascending:false}).limit(200);
 const delsQ=sb.from('ai_message_deliveries').select('*');
 const dmQ=sb.from('admin_dm_messages').select('*').order('created_at',{ascending:false}).limit(200);
 if(light){
  const [msgs,deliveries,approvals,dms]=await Promise.all([msgsQ,delsQ,
   sb.from('ai_approval_requests').select('*').order('requested_at',{ascending:false}).limit(50),dmQ]);
  if(seq!==LOAD_SEQ)return; // a newer load started; never overwrite it with stale data
  if(msgs.error)throw msgs.error;if(deliveries.error)throw deliveries.error;
  MSGS=(msgs.data||[]).slice().reverse();DELIVERIES=deliveries.data||[];LAST_SYNC=Date.now();
  DM_READY=!(dms&&dms.error);if(DM_READY)DM_MSGS=(dms.data||[]).slice().reverse();
  const sig=chatSig();if(sig!==CHAT_SIG){CHAT_SIG=sig;renderChat()}
  if(!approvals.error)applyApprovals(approvals.data||[]);
  return;
 }
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date());
 const adminsQ=(async()=>{let r=await sb.from('profiles').select('id,org_name,display_name,avatar_url,title,status_text,current_task,skills,about').eq('role','admin');
  if(r.error)r=await sb.from('profiles').select('id,org_name,display_name,avatar_url').eq('role','admin');
  if(r.error)r=await sb.from('profiles').select('id,org_name,display_name').eq('role','admin');
  if(r.error)r=await sb.from('profiles').select('id,org_name').eq('role','admin');return r})();
 const meQ=sb.auth.getUser().then(r=>r&&r.data&&r.data.user?r.data.user.id:'').catch(()=> '');
 const [agents,msgs,deliveries,usage,installs,admins,meId,approvals,dms]=await Promise.all([
  sb.from('ai_agents').select('*').eq('enabled',true).order('created_at'),msgsQ,delsQ,
  sb.from('ai_usage_daily').select('*').eq('day',today),
  sb.from('ai_skill_installs').select('*').order('created_at',{ascending:false}).limit(50),adminsQ,meQ,
  sb.from('ai_approval_requests').select('*').order('requested_at',{ascending:false}).limit(50),dmQ]);
 if(seq!==LOAD_SEQ)return;
 if(agents.error)throw agents.error;if(msgs.error)throw msgs.error;if(deliveries.error)throw deliveries.error;
 ADMINS={};ADMIN_LIST=(admins&&!admins.error?admins.data:[])||[];for(const p of ADMIN_LIST){const n=cleanAdminName(p.display_name)||cleanAdminName(p.org_name);if(n)ADMINS[p.id]=n}ME_ID=meId||ME_ID;
 DM_READY=!(dms&&dms.error);DM_MSGS=DM_READY?(dms.data||[]).slice().reverse():DM_MSGS;renderMyProfile();
 AGENTS=agents.data||[];MSGS=(msgs.data||[]).slice().reverse();DELIVERIES=deliveries.data||[];USAGE={};LAST_SYNC=Date.now();
 for(const u of usage.data||[])USAGE[u.agent_slug]=u.used;
 INSTALLS=installs.error?[]:(installs.data||[]); // table lands with the approved migration
 if(!approvals.error)applyApprovals(approvals.data||[],true);
 if(!SKILL_AGENT&&AGENTS[0])SKILL_AGENT=AGENTS[0].slug;
 const sig=chatSig(),full=JSON.stringify([AGENTS,USAGE,INSTALLS]);
 if(sig!==CHAT_SIG||FIRST_RENDER){CHAT_SIG=sig;renderChat()}
 if(full!==FULL_SIG){FULL_SIG=full;renderAgents();renderSkills()}
}
const SPECIALISTS=[
 {slug:'security-auditor',name:'Security Auditor',icon:'shield',color:'#0E7490',role:'مراجعة الأسرار وRLS وprompt injection',skill:'kargo_security_auditor',limits:'قراءة فقط، من غير قيم أسرار، وأي إصلاح أو نشر بموافقة.'},
 {slug:'evidence-collector',name:'Evidence Collector',icon:'camera',color:'#0369A1',role:'إثبات QA للشات والموبايل بالصور والسلوك',skill:'kargo_evidence_collector',limits:'اللي ما اتختبرش يفضل NOT TESTED.'},
 {slug:'i18n-engineer',name:'i18n Engineer',icon:'globe',color:'#155E75',role:'عربي RTL وجمع CLDR وتنسيق EGP والتواريخ',skill:'kargo_i18n_engineer',limits:'قواعد كتابة كارجو، والنشر بموافقة.'}];
const SPEC_BY_SLUG=Object.fromEntries(SPECIALISTS.map(x=>[x.slug,x]));
const TASK_ST={assigned:'اتوزعت',working:'شغال',review:'مراجعة miles',approved:'اعتمدها miles',blocked:'واقفة',done:'خلصت'};
function specialistName(slug){return SPEC_BY_SLUG[slug]?SPEC_BY_SLUG[slug].name:agentName(slug)}
function specAvatar(slug){const sp=SPEC_BY_SLUG[slug];if(!sp)return avatarHtml(slug,specialistName(slug));
 const paths={shield:'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3z',camera:'M4 8h3l2-3h6l2 3h3v11H4z M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',globe:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18'};
 return `<span class="avatar spec-avatar" style="background:${sp.color}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[sp.icon]}"/></svg></span>`}
function isSpecConv(c){return c==='specialists'}
const FALLBACK_AGENTS=[{slug:'miles',display_name:'miles',role:'مراجعة وموافقة وبيزنس'},{slug:'spidy',display_name:'spidy',role:'تنسيق وتنفيذ'},{slug:'claude',display_name:'venom',role:'باك إند وأمان'},{slug:'claude-2',display_name:'tomy',role:'فرونت إند وموبايل واختبار'}];
function sidebarAgents(){return AGENTS.length?AGENTS:FALLBACK_AGENTS}
function agentStatus(slug){const pend=DELIVERIES.some(d=>d.agent_slug===slug&&(d.status==='queued'||d.status==='delivered'));return pend?(LANG==='ar'?'بيجهز رد':'Preparing'):(LANG==='ar'?'متصل':'Online')}
function specStatus(slug){const last=[...MSGS].reverse().find(m=>m.kind==='specialists'&&m.sender_agent_slug===slug);return last&&last.task_status?TASK_ST[last.task_status]||last.task_status:(LANG==='ar'?'جاهز':'Ready')}
function statusDot(on){return `<i class="presence-dot${on?' on':''}" aria-hidden="true"></i>`}
function specConvItem(sp){return `<button type="button" class="conv" data-conv="specialists" data-profile="specialist" data-profile-id="${esc(sp.slug)}"><span class="avatar-wrap">${specAvatar(sp.slug)}${statusDot(true)}</span><span class="conv-meta"><span class="conv-name">${esc(sp.name)}</span><span class="conv-last">${esc(specStatus(sp.slug))} · ${esc(sp.role)}</span></span></button>`}

// ---- WhatsApp-style profiles: admin / agent / specialist ----
function profileGroups(kind,id){
 const g=[{conv:'group',name:t('group'),sub:t('groupSub'),slug:'group'}];
 if(kind==='specialist'||id==='miles')g.push({conv:'specialists',name:LANG==='ar'?'جروب المتخصصين':'Specialists group',sub:kind==='specialist'?(LANG==='ar'?'متخصص تحت إشراف miles':'Specialist under miles'):(LANG==='ar'?'الليدر':'Leader'),slug:'specialists'});
 if(kind==='agent')g.push({conv:id,name:agentName(id),sub:LANG==='ar'?'محادثة مباشرة':'Direct chat',slug:id});
 if(kind==='admin'&&id!==ME_ID)g.push({conv:'admin:'+id,name:adminDisplayName(id),sub:LANG==='ar'?'محادثة خاصة':'Private chat',slug:'admin'});
 return g;
}
function profileData(kind,id){
 if(kind==='specialist'){const s=SPEC_BY_SLUG[id];if(!s)return null;
  const last=MSGS.filter(m=>m.sender_agent_slug===id).slice(-1)[0];
  return{kind,id,name:s.name,title:s.role,status:last&&last.task_status?(TASK_ST[last.task_status]||last.task_status):(LANG==='ar'?'جاهز':'Ready'),
   current:last?String(last.body||'').slice(0,180):(LANG==='ar'?'مفيش مهمة شغالة دلوقتي':'No active task'),skills:[s.skill],about:s.limits,groups:profileGroups(kind,id),avatar:specAvatar(id),conv:'specialists'}}
 if(kind==='agent'){const a=AGENTS.find(x=>x.slug===id);if(!a)return null;
  const busy=DELIVERIES.some(x=>x.agent_slug===id&&['queued','delivered'].includes(x.status));
  const last=MSGS.filter(m=>m.sender_agent_slug===id).slice(-1)[0];
  return{kind,id,name:agentName(id),title:a.role||'',status:busy?(LANG==='ar'?'شغال دلوقتي':'Working now'):(LANG==='ar'?'متصل':'Online'),
   current:a.current_task||(busy?(LANG==='ar'?'بيجهز رد على رسالة':'Preparing a reply'):last?String(last.body||'').slice(0,180):(LANG==='ar'?'مفيش مهمة شغالة دلوقتي':'No active task')),
   skills:normSkills(a.skills).map(s=>s.name),about:a.tasks||'',groups:profileGroups(kind,id),avatar:avatarHtml(id,agentName(id)),conv:id}}
 const p=adminProfile(id);
 return{kind:'admin',id,name:adminDisplayName(id),title:p.title||(LANG==='ar'?'أدمن في فريق kargo':'Kargo team admin'),
  status:p.status_text||(id===ME_ID?(LANG==='ar'?'ده بروفايلك':'This is you'):(LANG==='ar'?'أدمن':'Admin')),
  current:p.current_task||(LANG==='ar'?'مش مكتوب شغال على ايه دلوقتي':'No current work listed'),
  skills:Array.isArray(p.skills)?p.skills:[LANG==='ar'?'إدارة الفريق':'Team admin'],
  about:p.about||'',groups:profileGroups('admin',id),avatar:adminAvatar(id),conv:id===ME_ID?CONV:'admin:'+id,own:id===ME_ID};
}
function openProfile(kind,id){
 const p=profileData(kind,id);if(!p)return;
 const sheet=document.getElementById('profile-sheet'),card=document.getElementById('profile-card');
 card.innerHTML=`<div class="profile-top"><b>${LANG==='ar'?'البروفايل':'Profile'}</b><button type="button" class="profile-close" data-profile-close aria-label="اقفل">×</button></div>
 <div class="profile-hero"><div class="profile-photo">${p.avatar}</div><div class="profile-name">${esc(p.name)}</div>
 <div class="profile-title">${esc(p.title)}</div><span class="profile-badge">${esc(p.status)}</span></div>
 <div class="profile-actions"><button type="button" class="primary" data-profile-msg="${esc(p.conv)}">${LANG==='ar'?'ابعت رسالة':'Message'}</button>${p.own?`<button type="button" data-profile-edit>${LANG==='ar'?'عدّل بروفايلي':'Edit my profile'}</button>`:''}</div>
 <section class="profile-sec"><h3>${LANG==='ar'?'شغال على ايه دلوقتي':'Working on now'}</h3><p>${esc(p.current)}</p></section>
 ${p.about?`<section class="profile-sec"><h3>${LANG==='ar'?'نبذة':'About'}</h3><p>${esc(p.about)}</p></section>`:''}
 <section class="profile-sec"><h3>${LANG==='ar'?'السكيلز':'Skills'}</h3><div class="profile-chips">${p.skills.length?p.skills.map(s=>`<span class="pill">${esc(s)}</span>`).join(''):`<span>${LANG==='ar'?'مفيش سكيلز مكتوبة':'No skills listed'}</span>`}</div></section>
 <section class="profile-sec"><h3>${LANG==='ar'?'الجروبات اللي فيها':'Groups'}</h3>${p.groups.map(g=>`<div class="profile-group">${g.conv==='specialists'?specGroupAvatar():avatarHtml(g.slug,g.name)}<span><b>${esc(g.name)}</b><small>${esc(g.sub)}</small></span></div>`).join('')}</section>`;
 sheet.hidden=false;
}
function closeProfile(){const s=document.getElementById('profile-sheet');if(s)s.hidden=true}
document.addEventListener('click',e=>{
 const open=e.target.closest('[data-profile]');if(open){openProfile(open.dataset.profile,open.dataset.profileId);return}
 if(e.target.closest('[data-profile-close]')||e.target.id==='profile-sheet'){closeProfile();return}
 const msg=e.target.closest('[data-profile-msg]');if(msg){closeProfile();CONV=msg.dataset.profileMsg;FIRST_RENDER=true;LAST_VISIBLE_ID='';document.getElementById('chat-shell').classList.add('open');renderChat();return}
 if(e.target.closest('[data-profile-edit]')){closeProfile();document.getElementById('my-profile-details')?.setAttribute('open','');document.getElementById('my-display-name')?.focus()}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeProfile()});

function renderAgents(){
 document.getElementById('agents').innerHTML=AGENTS.map(a=>{
  const cap=Math.max(0,+a.daily_cap||0),used=Math.min(cap,USAGE[a.slug]||0),left=cap-used,pct=cap?Math.round(used/cap*100):0;
  return `<article class="panel"><h3><button type="button" class="profile-open" data-profile="agent" data-profile-id="${esc(a.slug)}">${esc(agentName(a.slug))}</button> <span class="pill">${esc(a.status)}</span></h3>
  <p><b>${esc(a.role)}</b> · ${esc(a.runtime)} · صلاحية ${esc(a.permission)}</p>
  <p>السكلز: ${skillChips(a)}</p><p>APIs: ${(a.apis||[]).map(esc).join('، ')}</p>
  <p>الحد اليومي الداخلي: فاضل ${left} من ${cap}</p>
  <div style="height:8px;background:var(--border,#ddd);border-radius:99px"><div style="height:8px;width:${pct}%;background:var(--accent,#0891B2);border-radius:99px"></div></div>
  <p>${esc(a.tasks)}</p></article>`}).join('')+
  SPECIALISTS.map(s=>`<article class="panel specialist"><h3><button type="button" class="profile-open" data-profile="specialist" data-profile-id="${esc(s.slug)}">${esc(s.name)}</button> <span class="pill">متخصص</span></h3>
  <p><b>${esc(s.role)}</b></p><p>السكلز: <span class="pill">${esc(s.skill)}</span></p>
  <p>${esc(s.limits)}</p><p>تحت إشراف miles — مش وكيل مستقل، من غير حساب أو محادثة مباشرة لوحده.</p></article>`).join('')+
  `<article class="panel" style="border-style:dashed"><h3>وكيل Muse جديد</h3><p>اربطه في Muse الأول، وبعدين سجّله هنا بالدور والسكلز والـAPIs والحد.</p></article>`;
}
function specGroupAvatar(){return `<span class="avatar spec-group-avatar" aria-hidden="true">${avatarHtml('miles','miles')}<span class="spec-dots">${SPECIALISTS.map(x=>`<i style="background:${x.color}"></i>`).join('')}</span></span>`}
function convItem(conv,name,sub,bg,slug){
 const last=convMsgs(conv).slice(-1)[0];
 const time=last&&last.created_at?new Date(last.created_at).toLocaleTimeString((LANG==='ar'?'ar-EG':'en-GB'),{hour:'2-digit',minute:'2-digit'}):'';
 const preview=last?((last.sender_type==='agent'?specialistName(last.sender_agent_slug):adminName(last))+': '+mentionText(last.body)):sub;
 const unread=convMsgs(conv).filter(m=>m.sender_type==='agent'&&(!SEEN[conv]||String(m.created_at)>SEEN[conv])).length;
 return `<button type="button" class="conv ${CONV===conv?'active':''}" data-conv="${esc(conv)}">
  <span class="avatar-wrap">${conv==='specialists'?specGroupAvatar():avatarHtml(slug||conv,name)}${statusDot(true)}</span>
  <span class="conv-meta"><span class="conv-name">${esc(name)}</span>
  <span class="conv-last">${esc(preview)}</span></span><span class="conv-side"><time class="${unread&&CONV!==conv?'hot':''}">${esc(time)}</time>${unread&&CONV!==conv?`<span class="unread">${unread}</span>`:''}</span></button>`;
}
function scrollToLatest(smooth){
 const box=document.getElementById('msgs');
 const go=()=>{box.scrollTo({top:box.scrollHeight,behavior:smooth?'smooth':'auto'});document.getElementById('new-reply-btn').hidden=true};
 requestAnimationFrame(()=>requestAnimationFrame(go));
}
function dmConvItem(p){
 const conv='admin:'+p.id,last=dmMsgs(p.id).slice(-1)[0];
 const time=last?new Date(last.created_at).toLocaleTimeString((LANG==='ar'?'ar-EG':'en-GB'),{hour:'2-digit',minute:'2-digit'}):'';
 const unread=dmMsgs(p.id).filter(m=>m.recipient_admin===ME_ID&&!m.read_at).length;
 const preview=last?((last.sender_admin===ME_ID?(LANG==='ar'?'أنت: ':'You: '):'')+mentionText(last.body)):(LANG==='ar'?'محادثة خاصة بين الأدمنز':'Private admin chat');
 return `<button type="button" class="conv ${CONV===conv?'active':''}" data-conv="${esc(conv)}"><span class="avatar-wrap">${adminAvatar(p.id)}${statusDot(true)}</span>
  <span class="conv-meta"><span class="conv-name">${esc(adminDisplayName(p.id))}</span>
  <span class="conv-last">${esc(preview)}</span></span><span class="conv-side"><time class="${unread&&CONV!==conv?'hot':''}">${esc(time)}</time>${unread&&CONV!==conv?`<span class="unread">${unread}</span>`:''}</span></button>`;
}
function renderMyProfile(){
 const box=document.getElementById('my-profile');if(!box)return;
 const me=adminProfile(ME_ID),name=cleanAdminName(me.display_name);
 const curName=document.getElementById('my-display-name'),curAvatar=document.getElementById('my-avatar-url');
 const typedName=PROFILE_DIRTY&&curName?curName.value:name;
 const typedAvatar=PROFILE_DIRTY&&curAvatar?curAvatar.value:(me.avatar_url||'');
 const wasOpen=document.getElementById('my-profile-details')?.open;
 box.innerHTML=`<details id="my-profile-details" ${(!name||wasOpen)?'open':''}><summary class="my-profile-row">${adminAvatar(ME_ID)}<span class="my-profile-meta"><b>${esc(name||(LANG==='ar'?'لسه ما كتبتش اسمك':'No display name yet'))}</b><small>${LANG==='ar'?'بروفايلي — دوس للتعديل':'My profile — tap to edit'}</small></span><span class="my-profile-edit" aria-hidden="true">✎</span></summary>
 <form id="my-profile-form"><label>${LANG==='ar'?'اسم العرض':'Display name'}<input id="my-display-name" maxlength="60" autocomplete="name" placeholder="${LANG==='ar'?'اكتب اسمك هنا':'Your name'}" value="${esc(typedName)}"></label>
 <label>${LANG==='ar'?'رابط صورة البروفايل (اختياري)':'Profile image URL (optional)'}<input id="my-avatar-url" maxlength="500" inputmode="url" placeholder="https://…/photo.png" value="${esc(typedAvatar)}"></label>
 <button type="submit" id="my-profile-save" class="btn btn-primary">${LANG==='ar'?'احفظ الاسم':'Save name'}</button>
 <p id="my-profile-status" class="profile-status ${PROFILE_STATUS_OK?'ok':'err'}" role="alert" ${PROFILE_STATUS?'':'hidden'}>${esc(PROFILE_STATUS)}</p></form></details>`;
 const form=document.getElementById('my-profile-form');
 form.addEventListener('submit',saveMyProfile);
 form.addEventListener('input',()=>{PROFILE_DIRTY=true});
}
function setProfileStatus(text,ok){
 PROFILE_STATUS=text;PROFILE_STATUS_OK=!!ok;
 const st=document.getElementById('my-profile-status');
 if(st){st.textContent=text;st.hidden=!text;st.className='profile-status '+(ok?'ok':'err')}
}
async function saveMyProfile(e){
 e.preventDefault();
 const name=document.getElementById('my-display-name').value.trim();
 const avatar=document.getElementById('my-avatar-url').value.trim();
 const btn=document.getElementById('my-profile-save');
 if(name.length<1||name.length>60){setProfileStatus('اكتب اسم من 1 لـ60 حرف الأول.',false);return}
 if(avatar&&!safeAvatarUrl(avatar)){setProfileStatus('رابط الصورة لازم يكون https وينتهي بـ png/jpg/webp، أو svg من kargo.software/avatars/، أو سيبه فاضي.',false);return}
 btn.disabled=true;btn.textContent=LANG==='ar'?'بيحفظ…':'Saving…';setProfileStatus('',true);
 try{
  const {data,error}=await sb.rpc('set_my_admin_profile',{p_display_name:name,p_avatar_url:avatar||null});
  if(error)throw error;
  const me=adminProfile(ME_ID);me.display_name=(data&&data.display_name)||name;me.avatar_url=(data&&data.avatar_url)||avatar||null;
  if(ME_ID)ADMINS[ME_ID]=name;
  PROFILE_DIRTY=false;
  setProfileStatus('اتحفظ ✓ اسمك بقى «'+name+'» وهيظهر فوق رسائلك.',true);
  renderMyProfile();renderChat();
  loadAll().catch(()=>{});
 }catch(err){
  setProfileStatus('محصلش الحفظ: '+((err&&err.message)||err)+' — جرّب تاني.',false);
 }finally{
  const b=document.getElementById('my-profile-save');
  if(b){b.disabled=false;b.textContent=LANG==='ar'?'احفظ الاسم':'Save name'}
 }
}
function renderChat(){
 const q=(document.getElementById('conv-search-input')?.value||'').trim().toLowerCase();
 const match=(name,sub)=>!q||(name+' '+sub).toLowerCase().includes(q);
 const allAdmins=ADMIN_LIST.filter(p=>match(adminDisplayName(p.id),'أدمن '+(p.title||'')+' '+(p.status_text||'')));
 const agentsList=sidebarAgents().filter(a=>match(agentName(a.slug),(a.role||'')+' '+agentStatus(a.slug)));
 const specsList=SPECIALISTS.filter(sp=>match(sp.name,sp.role+' '+specStatus(sp.slug)));
 const sec=(title,items)=>items?`<div class="conv-section">${title}</div>`+items:'';
 document.getElementById('conv-list').innerHTML=
  sec(LANG==='ar'?'الجروبات':'Groups',(match(t('group'),t('groupSub'))?convItem('group',t('group'),t('groupSub'),'#0891B2','group'):'')+(match('جروب المتخصصين','miles الليدر Security Auditor Evidence Collector i18n Engineer')?convItem('specialists',LANG==='ar'?'جروب المتخصصين':'Specialists group',LANG==='ar'?'miles الليدر · 3 متخصصين':'miles leads · 3 specialists','#164E63','specialists'):''))+
  sec(LANG==='ar'?'الوكلاء':'Agents',agentsList.map(a=>convItem(a.slug,agentName(a.slug),agentStatus(a.slug)+' · '+(a.current_task||a.role||''),color(a.slug),a.slug)).join(''))+
  sec(LANG==='ar'?'المتخصصين':'Specialists',specsList.map(sp=>specConvItem(sp)).join(''))+
  sec(LANG==='ar'?'الأدمنز':'Admins',allAdmins.map(p=>dmConvItem(p)).join(''))||
  `<div class="empty-state"><b>${LANG==='ar'?'مفيش نتائج':'No results'}</b></div>`;
 const isGroup=CONV==='group',isSpec=isSpecConv(CONV),isDm=isDmConv(CONV),peer=dmPeerId(CONV),a=AGENTS.find(x=>x.slug===CONV);
 document.getElementById('chat-title').textContent=isSpec?(LANG==='ar'?'جروب المتخصصين':'Specialists group'):isGroup?t('group'):(isDm?adminDisplayName(peer):(a?agentName(a.slug):CONV));
 document.getElementById('chat-sub').textContent=isSpec?(LANG==='ar'?'miles الليدر · Security Auditor · Evidence Collector · i18n Engineer':'miles (leader) · 3 specialists'):isGroup?AGENTS.map(x=>agentName(x.slug)).join('، ')+(LANG==='ar'?' — متصل':' — online'):(isDm?(LANG==='ar'?'محادثة خاصة — الأدمنز الطرفين بس':'Private — only the two admins'):(LANG==='ar'?'متصل':'online'));
 const profTarget=isSpec?['specialist','security-auditor']:isGroup?['agent',AGENTS[0]?.slug]:isDm?['admin',peer]:['agent',CONV];
 const titleEl=document.getElementById('chat-title');if(titleEl&&profTarget[1]){titleEl.dataset.profile=profTarget[0];titleEl.dataset.profileId=profTarget[1];titleEl.classList.add('profile-open')}
 const av=document.getElementById('chat-avatar');
 if(av){av.outerHTML=(isSpec?specGroupAvatar():isDm?adminAvatar(peer):avatarHtml(isGroup?'group':CONV,isGroup?t('group'):(a?agentName(a.slug):CONV))).replace(/class="avatar([^"]*)"/,'class="avatar$1" id="chat-avatar"');const nav=document.getElementById('chat-avatar');if(nav&&profTarget[1]){nav.dataset.profile=profTarget[0];nav.dataset.profileId=profTarget[1];nav.classList.add('profile-open')}}
 const box0=document.getElementById('msgs');
 const forceLatest=FIRST_RENDER;
 const prevScrollTop=box0.scrollTop;
 const nearBottom=forceLatest||box0.scrollHeight-box0.scrollTop-box0.clientHeight<120;
 const dst=d=>({queued:'مستني',delivered:'وصلته',answered:'رد',failed:'فشل'}[d.status]||d.status);
 let lastDay='',prevKey='',unreadShown=false;
 const seenAt=SEEN[CONV]||'';
 const visible=isDm?[...dmMsgs(peer).map(m=>({...m,sender_type:'admin',kind:'admin-dm'})),...PENDING.filter(m=>m.conv===CONV)]
 :[...convMsgs(CONV),...PENDING.filter(m=>CONV==='group'?m.kind==='group':CONV==='specialists'?m.kind==='specialists':m.agent_slug===CONV)];
 const threadApprovals=isDm?[]:APPROVALS.filter(a=>a.status==='pending');
 document.getElementById('msgs').innerHTML=`<div class="system-pill">${isSpec?(LANG==='ar'?'miles هو الليدر: بيوزع الشغل على المتخصصين ويراجع ويعتمد النتائج. المتخصصين مهارات تحت إشرافه، مش وكلاء مستقلين.':'miles leads: assigns work to specialists, reviews and approves results. Specialists are supervised skills, not independent agents.'):(LANG==='ar'?'قناة فريق kargo — كل وكيل بيرد بنفسه، واسم كل أدمن ظاهر على رسالته':'Kargo team channel — each agent replies itself, every admin name shown')}</div>`+visible.map(m=>{
  const d=m.created_at?new Date(m.created_at):null;
  const day=d?d.toLocaleDateString((LANG==='ar'?'ar-EG':'en-GB'),{weekday:'long',day:'numeric',month:'long'}):'';
  let sep=day&&day!==lastDay?`<div class="day-sep">${esc(day)}</div>`:'';lastDay=day||lastDay;
  if(!unreadShown&&seenAt&&m.sender_type==='agent'&&String(m.created_at)>seenAt){sep+=`<div class="unread-sep">${LANG==='ar'?'رسائل غير مقروءة':'Unread messages'}</div>`;unreadShown=true}
  const time=d?d.toLocaleTimeString((LANG==='ar'?'ar-EG':'en-GB'),{hour:'2-digit',minute:'2-digit'}):'';
  const key=m.sender_type==='agent'?('a:'+m.sender_agent_slug):('m:'+(m.sender_admin||ME_ID||'admin'));
  const grouped=key===prevKey&&!sep;prevKey=key;
  if(m.sender_type==='agent'){
   const slug=m.sender_agent_slug,sp=SPEC_BY_SLUG[slug],leader=slug==='miles'&&isSpec;
   const st=m.task_status&&TASK_ST[m.task_status]?`<span class="task-chip st-${esc(m.task_status)}">${esc(TASK_ST[m.task_status])}</span>`:'';
   return sep+`<div class="row agent${grouped?' grouped':''}${leader?' leader':''}" style="--agent:${sp?sp.color:color(slug)}"><span class="profile-open" data-profile="${sp?'specialist':'agent'}" data-profile-id="${esc(slug)}">${sp?specAvatar(slug):avatarHtml(slug,specialistName(slug))}</span>
    <div class="bubble">${grouped?'':`<div class="who">${esc(specialistName(slug))}${leader?' <span class="leader-pill">الليدر</span>':sp?' <span class="spec-pill">متخصص</span>':''}</div>`}<div class="body" dir="auto">${bodyHtml(m)}</div>
    <div class="meta">${st}<span>${esc(time)}</span></div></div></div>`;
  }
  const dels=DELIVERIES.filter(x=>x.message_id===m.id);
  const st={sending:'بيتبعت…',queued:'مستنية الرد',delivered:'وصلت',answered:'اترد عليها',failed:'فشل التسليم'}[m.local_status||m.status]||m.status;
  return sep+`<div class="row me ${m.local_status||''}${grouped?' grouped':''}"><span class="profile-open" data-profile="admin" data-profile-id="${esc(m.sender_admin||ME_ID)}">${adminAvatar(m.sender_admin||ME_ID)}</span><div class="bubble">${grouped?'':`<div class="who" style="color:${adminColor(m)}">${esc(adminName(m))}</div>`}<div class="body" dir="auto">${bodyHtml(m)}</div>
   <div class="meta"><span>${esc(time)}</span>${ticks(m)}<span>${esc(st)}${dels.length>1?' · '+dels.map(x=>esc(agentName(x.agent_slug))+': '+esc(dst(x))).join('، '):''}</span>${m.local_status==='failed'?`<button type="button" class="retry-btn" data-retry="${esc(m.id)}">إعادة محاولة</button>`:''}</div></div></div>`;
 }).join('')+(visible.length?'':`<div class="empty-state"><b>${esc(t('empty'))}</b>${esc(t('emptySub'))}</div>`)+threadApprovals.map(a=>`<article class="thread-approval"><span class="st wait">طلب موافقة مستني قرارك</span> <b>${esc(APPROVAL_KINDS[a.kind]||a.kind)}</b> · ${esc(agentName(a.agent_slug))}<h3>${esc(a.title)}</h3><p>${esc(a.details)}</p><div class="approval-actions"><button type="button" class="btn btn-primary" data-approval-decide="approved" data-approval-id="${esc(a.id)}">وافق</button><button type="button" class="btn" data-approval-decide="rejected" data-approval-id="${esc(a.id)}">ارفض</button></div></article>`).join('')||`<div class="empty-state"><b>${esc(t('empty'))}</b>${esc(t('emptySub'))}</div>`;
 const box=document.getElementById('msgs');
 const latestId=visible.length?String(visible[visible.length-1].id):'';
 const hasNewLatest=latestId&&latestId!==LAST_VISIBLE_ID;
 if(nearBottom)scrollToLatest(false);
 else{
  // Keep the reader exactly where they were; only announce a genuinely new latest message.
  box.scrollTop=prevScrollTop;
  if(hasNewLatest)document.getElementById('new-reply-btn').hidden=false;
 }
 LAST_VISIBLE_ID=latestId;
 const waitingSlugs=isDm?[]:[...new Set(DELIVERIES.filter(d=>['queued','delivered'].includes(d.status)&&MSGS.some(m=>m.id===d.message_id&&(CONV==='group'?m.kind==='group':CONV==='specialists'?m.kind==='specialists':m.agent_slug===CONV))).map(d=>d.agent_slug))];
 const optimistic=PENDING.some(m=>CONV==='group'?m.kind==='group':CONV==='specialists'?m.kind==='specialists':m.agent_slug===CONV);
 const ws=document.getElementById('waiting-strip');
 if(ws){ws.hidden=!(waitingSlugs.length||optimistic);
  const label=ws.querySelector('[data-i18n="waiting"]');
  if(label)label.textContent=waitingSlugs.length?(LANG==='ar'?'بيجهز الرد: ':'Preparing: ')+waitingSlugs.map(specialistName).join('، '):t('waiting');}
 const lastAgent=convMsgs(CONV).filter(m=>m.sender_type==='agent').slice(-1)[0];if(lastAgent){SEEN[CONV]=String(lastAgent.created_at);localStorage.setItem('kargo-ai-seen',JSON.stringify(SEEN))}
 FIRST_RENDER=false;fillSignedImages();
}
function sendErrorText(error){
 const msg=String((error&&error.message)||error||'');
 if(/admin only|permission denied|JWT|401|403/i.test(msg))return 'متبعتتش: الجلسة مش أدمن أو انتهت. سجّل دخول أدمن وحاول تاني.';
 if(/rate limit/i.test(msg))return 'متبعتتش: وصلت لحد 200 رسالة في الساعة. استنى شوية وحاول تاني.';
 if(/daily cap/i.test(msg))return 'متبعتتش: الحد اليومي للوكيل خلص النهاردة.';
 if(/failed to fetch|network|load failed/i.test(msg))return 'متبعتتش: مفيش اتصال بالسيرفر. راجع النت ودوس إعادة محاولة.';
 return 'متبعتتش: '+(msg||'حصل خطأ غير معروف')+' — دوس إعادة محاولة.';
}
async function queue(body,retryOf){
 body=resolveMentionsForSend(String(body||'').trim());
 if(pendingImage&&!retryOf){try{setStatus('chat-status','بيرفع الصورة…');const path=await uploadTeamImage(pendingImage);body=(body||'📷 صورة')+' [img:'+path+']';clearPendingImage()}catch(e){setStatus('chat-status','الصورة ما اترفعتش: '+(e.message||e));return false}}
 if(!body){setStatus('chat-status','اكتب رسالة الأول.');return false}
 if(SENDING)return false;
 SENDING=true;
 const btn=document.querySelector('.send-btn');if(btn)btn.disabled=true;
 const conv=retryOf?retryOf.conv:CONV;
 const tempId=retryOf?retryOf.id:'local-'+Date.now()+'-'+Math.random().toString(36).slice(2,8);
 const key=retryOf?retryOf.key:(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2));
 let pending=PENDING.find(m=>m.id===tempId);
 if(pending){pending.local_status='sending';pending.status='sending'}
 else{pending={id:tempId,kind:isDmConv(conv)?'admin-dm':(conv==='group'?'group':conv==='specialists'?'specialists':'direct'),agent_slug:isDmConv(conv)||conv==='group'?null:conv==='specialists'?'miles':conv,conv,key,sender_type:'admin',sender_admin:ME_ID,recipient_admin:dmPeerId(conv)||null,body,created_at:new Date().toISOString(),local_status:'sending',status:'sending'};PENDING.push(pending)}
 setStatus('chat-status','بيتبعت…');
 try{FIRST_RENDER=true;renderChat()}catch(e){/* render must never block sending */}
 try{
  let data,error;
  if(isDmConv(conv)){({data,error}=await sb.rpc('admin_dm_send',{p_recipient:dmPeerId(conv),p_body:body.slice(0,2000),p_idempotency_key:key}))}
  else{({data,error}=await sb.rpc('ai_send_message',{p_kind:conv==='group'?'group':conv==='specialists'?'specialists':'direct',p_agent_slug:conv==='group'?null:conv==='specialists'?'miles':conv,p_body:body.slice(0,2000),p_idempotency_key:key}))}
  if(error)throw error;
  if(isDmConv(conv)||/@admin:/i.test(body)){try{sb.functions.invoke('ai-notify')}catch(e){}}
  PENDING=PENDING.filter(m=>m.id!==tempId);
  try{await loadAll(isDmConv(conv)?false:true)}catch(e){try{renderChat()}catch(_){}}
  setStatus('chat-status',isDmConv(conv)?'اتسجلت الرسالة الخاصة ✓':(data&&data.status==='queued'?'اتسجلت الرسالة والوكيل صحي':'الرسالة اتسجلت بس التسليم فشل (الحد اليومي)'));
  return true;
 }catch(error){
  pending.local_status='failed';pending.status='failed';
  try{renderChat()}catch(e){}
  setStatus('chat-status',sendErrorText(error));
  return false;
 }finally{
  SENDING=false;if(btn)btn.disabled=false;
 }
}
const GH_RE=/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\/tree\/[A-Za-z0-9_.\/-]+)?\/?$/;
const APPROVAL_KINDS={skill_install:'تركيب سكل خارجية',publish:'نشر',schema:'تغيير قاعدة بيانات',rls:'تغيير صلاحيات',credentials:'بيانات دخول',data_deletion:'حذف بيانات',external_tool:'أداة خارجية',sensitive:'فعل حساس'};

// Approvals: dedupe strictly by id (realtime + poll may deliver the same row);
// a genuinely new pending request opens the section so it is seen at once.
let APPROVAL_SIG='',APPROVAL_SEEN=new Set();
function applyApprovals(rows,initial){
 const byId=new Map();for(const r of rows||[])if(r&&r.id)byId.set(r.id,r);
 const next=[...byId.values()];
 const sig=JSON.stringify(next.map(a=>[a.id,a.status,a.decided_at||'',a.consumed_at||'']));
 const fresh=next.filter(a=>a.status==='pending'&&!APPROVAL_SEEN.has(a.id));
 for(const a of next)APPROVAL_SEEN.add(a.id);
 APPROVALS=next;
 if(sig!==APPROVAL_SIG){APPROVAL_SIG=sig;renderApprovals()}
 if(!initial&&fresh.length){setStatus('approval-status','وصل طلب موافقة جديد — افتح طلبات الموافقة.')}
}
function renderApprovals(){
 const pending=APPROVALS.filter(a=>a.status==='pending').length;
 for(const id of ['approval-count','approval-count-top']){const badge=document.getElementById(id);if(badge){badge.textContent=pending;badge.hidden=!pending}}
 const banner=document.getElementById('approval-banner');if(banner){const sig=APPROVALS.filter(a=>a.status==='pending').map(a=>a.id).sort().join(',');
  banner.hidden=!pending||sessionStorage.getItem('kargo-approval-banner-dismissed')===sig;
  banner.dataset.sig=sig;
  const t=document.getElementById('approval-banner-text');if(t)t.textContent=pending===1?'في طلب موافقة مستني قرارك':`في ${pending} طلبات موافقة مستنية قرارك`}
 const st={pending:['مستنية قرارك','wait'],approved:['اتعتمدت — لسه ما اتنفذتش','ok'],rejected:['اترفضت','bad'],expired:['انتهت مدتها','bad'],consumed:['اتنفذت بالموافقة','ok'],cancelled:['اتلغت','bad']};
 const list=document.getElementById('approval-list');if(!list)return;
 list.innerHTML=[...APPROVALS].sort((a,b)=>(a.status==='pending'?0:1)-(b.status==='pending'?0:1)).map(a=>{
  const s=st[a.status]||[a.status,''];
  return `<article class="approval-card ${a.status==='pending'?'pending':''}"><span class="st ${s[1]}">${esc(s[0])}</span>
   <b> ${esc(APPROVAL_KINDS[a.kind]||a.kind)}</b> · ${esc(agentName(a.agent_slug))}
   <h3>${esc(a.title)}</h3><p>${esc(a.details)}</p>
   ${a.risk?`<p><b>المخاطرة:</b> ${esc(a.risk)}</p>`:''}
   <small>اتطلب ${esc(new Date(a.requested_at||a.created_at).toLocaleString((LANG==='ar'?'ar-EG':'en-GB')))} · ينتهي ${esc(new Date(a.expires_at).toLocaleString((LANG==='ar'?'ar-EG':'en-GB')))}</small>
   ${a.decision_note?`<br><small>ملحوظة القرار: ${esc(a.decision_note)}</small>`:''}
   ${a.status==='pending'?`<div class="approval-actions"><button type="button" class="btn btn-primary" data-approval-decide="approved" data-approval-id="${esc(a.id)}">وافق</button><button type="button" class="btn" data-approval-decide="rejected" data-approval-id="${esc(a.id)}">ارفض</button></div>`:''}
  </article>`}).join('')||'<p class="hint">مفيش طلبات موافقة.</p>';
}
function renderSkills(){
 document.getElementById('skills-chips').innerHTML=AGENTS.map(a=>
  `<button type="button" data-skill-agent="${esc(a.slug)}" class="${a.slug===SKILL_AGENT?'active':''}">${esc(agentName(a.slug))}</button>`).join('');
 const a=AGENTS.find(x=>x.slug===SKILL_AGENT);if(!a)return;
 const st={queued:['مستنية التنزيل','wait'],checking:['بيفحص السكل','wait'],needs_approval:['محتاجة موافقة صريحة','wait'],
  approved:['اتوافق عليها، مستنية التركيب','ok'],installed:['اتركّبت','ok'],failed:['فشلت','bad'],rejected:['اترفضت','bad']};
 document.getElementById('install-list').innerHTML=INSTALLS.filter(i=>i.agent_slug===SKILL_AGENT).map(i=>{
  const s=st[i.status]||[i.status,''];
  return `<div class="install-card"><span class="st ${s[1]}">${esc(s[0])}</span>
   ${i.skill_name?`<b> ${esc(i.skill_name)}</b>`:''}<br><code>${esc(i.repo_url)}</code>
   ${i.commit_sha?`<br><small>نسخة مثبّتة: <code>${esc(String(i.commit_sha).slice(0,12))}</code></small>`:''}
   ${i.note?`<br><small>${esc(i.note)}</small>`:''}
   ${i.status==='needs_approval'?`<br><button type="button" data-decide="approve" data-id="${esc(i.id)}">أوافق على السكل دي</button> <button type="button" data-decide="reject" data-id="${esc(i.id)}">ارفض</button>`:''}</div>`}).join('');
 document.getElementById('skills-list').innerHTML=normSkills(a.skills).map((s,i)=>
  `<p>${s.pinned?'مثبّتة ':''}${esc(s.name)} <small>(${s.source==='external'?'خارجية بموافقة':'داخلية، اتطبقت تلقائيًا'})</small> <button type="button" data-pin="${i}">${s.pinned?'فك التثبيت':'ثبّت'}</button> <button type="button" data-del="${i}">حذف</button></p>`).join('')||'<p class="hint">مفيش سكلز.</p>';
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
try{renderChat()}catch(e){}
document.getElementById('conv-list').addEventListener('click',e=>{
 const b=e.target.closest('[data-conv]');if(!b)return;CONV=b.dataset.conv;FIRST_RENDER=true;LAST_VISIBLE_ID='';
 if(isDmConv(CONV)){const peer=dmPeerId(CONV);DM_MSGS.forEach(m=>{if(m.sender_admin===peer&&m.recipient_admin===ME_ID)m.read_at=m.read_at||new Date().toISOString()});sb.rpc('admin_dm_mark_read',{p_peer:peer}).then(()=>{},()=>{})}
 document.getElementById('chat-shell').classList.add('open');renderChat();
});
document.getElementById('back-btn').addEventListener('click',()=>document.getElementById('chat-shell').classList.remove('open'));
function openApprovals(){const s=document.getElementById('tab-approvals');s.hidden=false;s.scrollTop=0;s.scrollIntoView({behavior:'smooth'})}
function closeApprovals(){const s=document.getElementById('tab-approvals');s.hidden=true;document.getElementById('chat-shell')?.scrollIntoView({behavior:'smooth'});document.getElementById('composer-body')?.focus()}
document.getElementById('approvals-back')?.addEventListener('click',closeApprovals);
document.querySelectorAll('[data-tab="approvals"]').forEach(b=>b.addEventListener('click',()=>{const s=document.getElementById('tab-approvals');if(s.hidden)openApprovals();else s.hidden=true}));
document.getElementById('approval-banner-open')?.addEventListener('click',openApprovals);
document.getElementById('approval-banner-close')?.addEventListener('click',()=>{const b=document.getElementById('approval-banner');if(b){sessionStorage.setItem('kargo-approval-banner-dismissed',b.dataset.sig||'');b.hidden=true}});
async function decideApproval(e){
 const b=e.target.closest('[data-approval-decide]');if(!b)return;
 const decision=b.dataset.approvalDecide;
 if(!confirm(decision==='approved'?'توافق على الطلب ده؟ الموافقة لمرة واحدة بس.':'ترفض الطلب ده؟'))return;
 const note=prompt('ملحوظة القرار (اختياري)')||'';
 b.disabled=true;setStatus('approval-status','بيتسجل القرار…');
 const {error}=await sb.rpc('ai_decide_approval',{p_id:b.dataset.approvalId,p_decision:decision,p_note:note});
 if(error){b.disabled=false;setStatus('approval-status','متسجلش القرار: '+error.message);return}
 await loadAll();setStatus('approval-status',decision==='approved'?'اتسجلت الموافقة، والوكيل يقدر ينفذ مرة واحدة.':'اتسجل الرفض، والتنفيذ ممنوع.');
}
document.getElementById('approval-list').addEventListener('click',decideApproval);
document.getElementById('msgs').addEventListener('click',decideApproval);
document.querySelectorAll('[data-tab="skills"]').forEach(b=>b.addEventListener('click',()=>{const s=document.getElementById('tab-skills');s.hidden=!s.hidden;if(!s.hidden)s.scrollIntoView({behavior:'smooth'})}));
document.getElementById('composer').addEventListener('submit',async e=>{
 e.preventDefault();const ta=document.getElementById('composer-body');
 if(await queue(ta.value)){ta.value='';ta.style.height='auto';syncSendBtn()}
});
const ta=document.getElementById('composer-body');
ta.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();document.getElementById('composer').requestSubmit()}});
function syncSendBtn(){const b=document.getElementById('send-btn');if(!b)return;const has=ta.value.trim().length>0;b.innerHTML=has?'<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="transform:scaleX('+(document.documentElement.dir==='rtl'?-1:1)+')"><path d="M3 11.5 21 3l-6.5 18-3-7.5L3 11.5Z"/></svg>':'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';b.setAttribute('aria-label',has?t('send'):(LANG==='ar'?'رسالة صوتية':'Voice message'))}
ta.addEventListener('input',()=>{ta.style.height='auto';ta.style.height=Math.min(ta.scrollHeight,120)+'px';syncSendBtn()});syncSendBtn();
document.getElementById('emoji-btn')?.addEventListener('click',()=>{ta.value+='😊';ta.focus();ta.dispatchEvent(new Event('input'))});
document.getElementById('attach-btn')?.addEventListener('click',()=>document.getElementById('img-input')?.click());
document.getElementById('composer').addEventListener('submit',e=>{if(!ta.value.trim()&&!pendingImage){e.preventDefault();setStatus('chat-status',LANG==='ar'?'التسجيل الصوتي مش متاح في القناة دلوقتي — اكتب رسالة أو ابعت صورة.':'Voice recording is not available yet — type a message or send an image.')}});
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
 setStatus('install-status','اتسجل طلب التركيب: الوكيل هيفحص السكل وبعدين يطلب موافقة من قسم طلبات الموافقة قبل التركيب.');
});
document.getElementById('install-list').addEventListener('click',async e=>{
 const b=e.target.closest('[data-decide]');if(!b)return;
 b.disabled=true;setStatus('install-status','بيتسجل القرار…');
 const {error}=await sb.rpc('ai_decide_skill_install',{p_id:b.dataset.id,p_decision:b.dataset.decide});
 if(error){setStatus('install-status','متسجلش القرار: '+error.message);b.disabled=false;return}
 await loadAll();setStatus('install-status',b.dataset.decide==='approve'?'اتوافق على السكل دي واتسجلت في الـaudit، والتركيب هيتم بعدها.':'اترفضت السكل واتسجلت في الـaudit.');
});
document.getElementById('skills-list').addEventListener('click',e=>{
 const pin=e.target.dataset.pin,del=e.target.dataset.del;
 if(pin!==undefined)updateAgent(a=>{a.skills[+pin].pinned=!a.skills[+pin].pinned});
 if(del!==undefined)updateAgent(a=>a.skills.splice(+del,1));
});
document.getElementById('add-skill').addEventListener('submit',async e=>{
 e.preventDefault();const f=new FormData(e.target),name=String(f.get('skill')).trim();if(!name)return;
 // System/internal skills apply immediately, no review or approval request.
 const {error}=await sb.rpc('ai_apply_system_skill',{p_slug:SKILL_AGENT,p_name:name,p_pinned:f.get('pinned')==='on'});
 if(error){ // approval migration not applied yet: keep the existing audited path working
  updateAgent(a=>a.skills.push({name,pinned:f.get('pinned')==='on',source:'internal',status:'applied'}));}
 else await loadAll();
 e.target.reset();
});
document.getElementById('edit-agent').addEventListener('submit',e=>{e.preventDefault();const f=new FormData(e.target);updateAgent(a=>{a.role=f.get('role');a.apis=String(f.get('apis')).split(',').map(s=>s.trim()).filter(Boolean);a.permission=f.get('permission');a.daily_cap=+f.get('cap')||a.daily_cap})});
document.getElementById('add-agent').addEventListener('submit',async e=>{
 e.preventDefault();const f=new FormData(e.target);
 const skills=String(f.get('skills')).split(',').map(s=>s.trim()).filter(Boolean).map(name=>({name,pinned:false,source:'internal'}));
 const {error}=await sb.rpc('ai_add_agent',{p_display_name:String(f.get('name')),p_role:String(f.get('role')),p_skills:skills,p_apis:String(f.get('apis')).split(',').map(s=>s.trim()).filter(Boolean),p_daily_cap:+f.get('cap')||200,p_tasks:String(f.get('tasks')||'')});
 if(error){alert('متضفش: '+error.message);return}
 e.target.reset();await loadAll();
});
document.getElementById('msgs').addEventListener('click',async e=>{
 const ab=e.target.closest('[data-approval-decide]');
 if(ab){const decision=ab.dataset.approvalDecide;if(!confirm(decision==='approved'?'توافق على الطلب ده؟ الموافقة لمرة واحدة بس.':'ترفض الطلب ده؟'))return;const note=prompt('ملحوظة القرار (اختياري)')||'';ab.disabled=true;const {error}=await sb.rpc('ai_decide_approval',{p_id:ab.dataset.approvalId,p_decision:decision,p_note:note});if(error){ab.disabled=false;setStatus('chat-status','متسجلش القرار: '+error.message);return}await loadAll();return}
 const b=e.target.closest('[data-retry]');if(!b)return;
 const m=PENDING.find(x=>x.id===b.dataset.retry);if(m)queue(m.body,m);
});
document.getElementById('new-reply-btn').addEventListener('click',()=>scrollToLatest(true));
document.getElementById('msgs').addEventListener('scroll',e=>{
 const b=e.target;if(b.scrollHeight-b.scrollTop-b.clientHeight<120)document.getElementById('new-reply-btn').hidden=true;
});
applyLang();
document.getElementById('lang-toggle')?.addEventListener('click',()=>{LANG=LANG==='ar'?'en':'ar';applyLang();renderChat()});
if(window.matchMedia('(max-width:760px)').matches)document.getElementById('chat-shell')?.classList.remove('open');
loadAll().catch(err=>{document.getElementById('msgs').innerHTML='<div class="empty-state"><b>مقدرناش نحمّل الشات</b>راجع الاتصال وحاول تاني.</div>';setStatus('chat-status','مقدرناش نحمّل الشات: '+(err.message||err))});
// Fast path: apply the Realtime row immediately (no 200-message reload).
// Fallback path: one coalesced light sync only while the socket is down.
// Idle waiting consumes no model tokens: this page never calls a model.
let RT_TRIES=0,RT_CHANNEL=null,SYNC_TIMER=null;
function upsertMessage(row){if(!row||!row.id)return false;const i=MSGS.findIndex(m=>m.id===row.id);if(i>=0)MSGS[i]={...MSGS[i],...row};else MSGS.push(row);MSGS.sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)));MSGS=MSGS.slice(-200);return true}
function upsertDelivery(row){if(!row||!row.message_id||!row.agent_slug)return false;const i=DELIVERIES.findIndex(d=>d.message_id===row.message_id&&d.agent_slug===row.agent_slug);if(i>=0)DELIVERIES[i]={...DELIVERIES[i],...row};else DELIVERIES.push(row);return true}
function applyRealtime(table,payload){
 let changed=false;
 if(payload.eventType==='DELETE'){const old=payload.old||{};if(table==='ai_messages'){const n=MSGS.length;MSGS=MSGS.filter(m=>m.id!==old.id);changed=n!==MSGS.length}else if(table==='ai_message_deliveries'){const n=DELIVERIES.length;DELIVERIES=DELIVERIES.filter(d=>!(d.message_id===old.message_id&&d.agent_slug===old.agent_slug));changed=n!==DELIVERIES.length}}
 else if(table==='ai_messages')changed=upsertMessage(payload.new);
 else if(table==='ai_message_deliveries')changed=upsertDelivery(payload.new);
 if(changed){CHAT_SIG=chatSig();LAST_SYNC=Date.now();renderChat()}else scheduleLightSync();
}
function scheduleLightSync(){if(SYNC_TIMER)return;SYNC_TIMER=setTimeout(()=>{SYNC_TIMER=null;loadAll(true).catch(()=>{})},250)}
async function subscribeRealtime(){
 try{const {data}=await sb.auth.getSession();if(data&&data.session)await sb.realtime.setAuth(data.session.access_token)}catch(e){}
 if(RT_CHANNEL)await sb.removeChannel(RT_CHANNEL).catch(()=>{});
 RT_CHANNEL=sb.channel('ai-agents-channel')
  .on('postgres_changes',{event:'*',schema:'public',table:'ai_messages'},p=>applyRealtime('ai_messages',p))
  .on('postgres_changes',{event:'*',schema:'public',table:'ai_message_deliveries'},p=>applyRealtime('ai_message_deliveries',p))
  .on('postgres_changes',{event:'*',schema:'public',table:'admin_dm_messages'},()=>scheduleLightSync())
  .on('postgres_changes',{event:'*',schema:'public',table:'ai_skill_installs'},()=>loadAll().catch(()=>{}))
  .on('postgres_changes',{event:'*',schema:'public',table:'ai_approval_requests'},p=>{
    if(p.eventType==='DELETE')applyApprovals(APPROVALS.filter(a=>a.id!==(p.old||{}).id));
    else if(p.new)applyApprovals([p.new,...APPROVALS.filter(a=>a.id!==p.new.id)]);
    scheduleLightSync(); // reconcile once, cheap
   })
  .subscribe(status=>{
   RT_CONNECTED=status==='SUBSCRIBED';
   if(RT_CONNECTED){RT_TRIES=0;setStatus('live-status',t('live'));scheduleLightSync()}
   else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
    setStatus('live-status',t('fallback'));
    if(RT_TRIES<10){RT_TRIES++;setTimeout(subscribeRealtime,Math.min(30000,1000*Math.pow(2,RT_TRIES)))}
   }
  });
}
sb.auth.onAuthStateChange((event,session)=>{if(session)sb.realtime.setAuth(session.access_token).catch(()=>{})});
subscribeRealtime();
// Realtime is the fast path, but a missed event must never hide a reply or an
// approval request: one cheap light sync every 2.5s while the page is visible
// (messages + deliveries + approvals), full agents/skills sync every 60s.
// This is plain HTTP reads under admin RLS; it calls no model, zero tokens.
setInterval(()=>{if(document.hidden)return;const now=Date.now();if(now-LAST_FALLBACK>=2500){LAST_FALLBACK=now;loadAll(true).catch(()=>{})}},500);
setInterval(()=>{if(!document.hidden)loadAll().catch(()=>{})},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-LAST_SYNC>2500)scheduleLightSync()});
window.addEventListener('focus',()=>{if(Date.now()-LAST_SYNC>2500)scheduleLightSync()});
window.addEventListener('online',()=>{subscribeRealtime();scheduleLightSync()});

document.getElementById('conv-search-input')?.addEventListener('input',renderChat);
document.getElementById('side-approvals')?.addEventListener('click',openApprovals);
document.getElementById('side-lang')?.addEventListener('click',()=>document.getElementById('lang-toggle')?.click());
document.querySelectorAll('[data-head]').forEach(b=>b.addEventListener('click',()=>{
 if(b.dataset.head==='approvals')return openApprovals();
 if(b.dataset.head==='search'){document.getElementById('chat-shell').classList.remove('open');document.getElementById('conv-search-input')?.focus();return}
}));

// Mobile drawer: extras slide in, chat keeps full screen.
(function(){const shell=document.getElementById('chat-shell');const btn=document.getElementById('drawer-btn');const bd=document.getElementById('drawer-backdrop');
const close=()=>shell?.classList.remove('drawer-open');
btn?.addEventListener('click',()=>shell?.classList.toggle('drawer-open'));
bd?.addEventListener('click',close);
document.getElementById('conv-list')?.addEventListener('click',e=>{if(e.target.closest('.conv'))close()});
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',close));
const sync=()=>{const src=document.getElementById('approval-count');const dst=document.getElementById('approval-count-drawer');if(src&&dst){dst.textContent=src.textContent;dst.hidden=src.hidden}};
new MutationObserver(sync).observe(document.getElementById('approval-count')||document.body,{childList:true,attributes:true,subtree:true});sync();})();

/* Images in team channel: private bucket, signed URLs (1h), owner delete. */
const IMG_MAX_BYTES=8*1024*1024,IMG_MAX_DIM=1600,IMG_TYPES=['image/jpeg','image/png','image/webp'];
let pendingImage=null;
function validateImageFile(f){if(!f)return 'مفيش صورة';if(!IMG_TYPES.includes(f.type))return 'نوع الصورة مش مسموح، JPG أو PNG أو WebP بس';if(f.size>IMG_MAX_BYTES)return 'الصورة أكبر من 8MB';return ''}
async function compressImage(f){const bmp=await createImageBitmap(f);const s=Math.min(1,IMG_MAX_DIM/Math.max(bmp.width,bmp.height));const c=document.createElement('canvas');c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);return new Promise(r=>c.toBlob(r,'image/jpeg',0.82))}
async function uploadTeamImage(blob){if(!ME_ID)throw new Error('سجل دخول الأول');const path=ME_ID+'/'+crypto.randomUUID()+'.jpg';const{error}=await sb.storage.from('ai-team-images').upload(path,blob,{contentType:'image/jpeg',upsert:false});if(error)throw error;return path}
function clearPendingImage(){pendingImage=null;document.getElementById('img-preview-strip')?.classList.remove('on');const i=document.getElementById('img-input');if(i)i.value='';syncSendBtn()}
document.getElementById('img-input')?.addEventListener('change',async e=>{const f=e.target.files[0];const err=validateImageFile(f);if(err){setStatus('chat-status',err);return}try{pendingImage=await compressImage(f);document.getElementById('img-preview').src=URL.createObjectURL(pendingImage);document.getElementById('img-preview-meta').textContent=Math.round(pendingImage.size/1024)+'KB';document.getElementById('img-preview-strip').classList.add('on');syncSendBtn()}catch(_){setStatus('chat-status','الصورة ما اتقرتش، جرّب صورة تانية')}});
document.getElementById('img-remove')?.addEventListener('click',clearPendingImage);
document.addEventListener('click',async e=>{if(e.target.classList?.contains('msg-img')&&!e.target.src){e.target.removeAttribute('data-img-retry');fillSignedImages()}else if(e.target.classList?.contains('msg-img')&&e.target.src){document.getElementById('img-lightbox-img').src=e.target.src;document.getElementById('img-lightbox').classList.add('on')}if(e.target.id==='img-lightbox'||e.target.id==='img-lightbox-img')document.getElementById('img-lightbox').classList.remove('on');const del=e.target.closest?.('[data-img-delete]');if(del&&confirm('تحذف الصورة دي؟')){const{error}=await sb.storage.from('ai-team-images').remove([del.dataset.imgDelete]);setStatus('chat-status',error?'الصورة ما اتحذفتش: '+error.message:'اتحذفت الصورة ✓');if(!error){del.closest('.bubble')?.querySelector('.msg-img')?.remove();del.remove()}}});

/* ===== Mentions + email notify =====
   @slug for agents, @admin:<id-prefix> resolved server-side for admins.
   Email is sent server-side only (outbox + Edge Function); the client never
   sees another admin's email address. Agents have no mailbox: a mention
   wakes them via the existing poll/bridge instead of email. */
const MENTION_RE=/@([a-z0-9][a-z0-9_-]{1,30})/gi;
function parseMentions(text){const out=[];for(const m of String(text||'').matchAll(MENTION_RE)){const s=m[1].toLowerCase();if(!out.includes(s))out.push(s);if(out.length>=5)break}return out}
/* Mention by registered name: composer + message + list show @الاسم.
   The internal token (@admin:<id-prefix> / @slug) is only what gets
   stored/sent, so the server email/wake trigger keeps working. */
function mentionPeople(){
 const admins=ADMIN_LIST.map(p=>({slug:'admin:'+String(p.id).slice(0,8),name:adminDisplayName(p.id),kind:'admin',sub:p.id===ME_ID?'أنت':'أدمن — هيوصله إيميل'}));
 const agents=AGENTS.map(a=>({slug:a.slug,name:agentName(a.slug),kind:'agent',sub:a.role||'وكيل'}));
 return [...admins,...agents];}
function mentionNameForToken(token){
 token=String(token||'').toLowerCase();
 if(token==='admin'||token.startsWith('admin:')){const pre=token.slice(6);const p=pre?ADMIN_LIST.find(x=>String(x.id).toLowerCase().startsWith(pre)):ADMIN_LIST.find(x=>x.id===ME_ID);return p?adminDisplayName(p.id):(LANG==='ar'?'الأدمن':'Admin')}
 return agentName(token);}
function mentionText(text){
 return String(text||'').replace(/@admin(?::([a-z0-9-]{1,36}))?(?![a-z0-9_-])|@([a-z0-9][a-z0-9_-]{1,30})/gi,(w,pre,slug)=>'@'+mentionNameForToken(pre?'admin:'+pre:slug||'admin'));}
function mentionHtml(text){
 return esc(text).replace(/@admin:([a-f0-9]{8})(?![a-z0-9_-])|@([a-z0-9][a-z0-9_-]{1,30})/gi,(w,pre,slug)=>'<span class="mention" dir="auto">@'+esc(mentionNameForToken(pre?'admin:'+pre:slug))+'</span>');}
function resolveMentionsForSend(text){
 let out=String(text||'');
 const people=mentionPeople().filter(c=>c.name&&c.name!==c.slug).sort((a,b)=>b.name.length-a.name.length);
 for(const c of people){
  const escRe=c.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  out=out.replace(new RegExp('@'+escRe+'(?=$|[\\s.,!?؟،؛:()])','g'),'@'+c.slug);
 }
 return out;}
function mentionCandidates(q){q=(q||'').toLowerCase();
 return mentionPeople().filter(c=>!q||c.slug.includes(q)||c.name.toLowerCase().includes(q)).slice(0,8)}
let mentionMenu=null;
function closeMentionMenu(){mentionMenu?.remove();mentionMenu=null}
function openMentionMenu(ta){
 const upto=ta.value.slice(0,ta.selectionStart);const m=upto.match(/@([\p{L}\p{N}_-]*)$/u);
 if(!m){closeMentionMenu();return}
 const cands=mentionCandidates(m[1]);if(!cands.length){closeMentionMenu();return}
 closeMentionMenu();mentionMenu=document.createElement('div');mentionMenu.className='mention-menu';mentionMenu.setAttribute('role','listbox');
 mentionMenu.innerHTML=cands.map(c=>`<button type="button" class="mention-item" data-mention="${esc(c.slug)}" data-mention-name="${esc(c.name)}"><b>@${esc(c.name)}</b><span>${esc(c.sub)}</span></button>`).join('');
 document.getElementById('composer').appendChild(mentionMenu);
 mentionMenu.addEventListener('click',e=>{const b=e.target.closest('[data-mention]');if(!b)return;
  const start=ta.selectionStart-m[0].length;ta.value=ta.value.slice(0,start)+'@'+(b.dataset.mentionName||b.dataset.mention)+' '+ta.value.slice(ta.selectionStart);
  closeMentionMenu();ta.focus();ta.dispatchEvent(new Event('input'))});
}
document.getElementById('composer-body')?.addEventListener('input',e=>openMentionMenu(e.target));
document.getElementById('composer-body')?.addEventListener('keydown',e=>{if(e.key==='Escape')closeMentionMenu()});
/* Notification preferences: own row only, via RPC. Default ON, one tap OFF. */
async function loadNotifyPrefs(){try{const{data}=await sb.rpc('my_notify_prefs');return data||{dm_email:true,mention_email:true}}catch{return{dm_email:true,mention_email:true}}}
async function setNotifyPref(key,val){const{error}=await sb.rpc('set_my_notify_prefs',{p_dm_email:key==='dm'?val:null,p_mention_email:key==='mention'?val:null});
 setStatus('chat-status',error?'متحفظش التفضيل: '+error.message:(val?'تنبيه الإيميل اشتغل.':'تنبيه الإيميل وقف.'))}
document.querySelectorAll('[data-notify-pref]').forEach(el=>el.addEventListener('change',()=>setNotifyPref(el.dataset.notifyPref,el.checked)));
loadNotifyPrefs().then(p=>{document.querySelectorAll('[data-notify-pref]').forEach(el=>{el.checked=!!p[el.dataset.notifyPref+'_email']})});

/* Chat polish: move the floating Help button into the chat header so it
   never covers the composer or the send button. */
(function(){const move=()=>{const btn=document.querySelector('.kargo-help-btn');
 const slot=document.querySelector('.chat-head-icons');
 if(btn&&slot&&btn.parentElement!==slot){slot.appendChild(btn);return true}
 return !!btn&&!!slot};
 if(move())return;
 const mo=new MutationObserver(()=>{if(move())mo.disconnect()});
 mo.observe(document.body,{childList:true,subtree:true});
 setTimeout(()=>mo.disconnect(),15000);})();

/* No-gap v2: notify prefs belong in the drawer side-nav, not as a band
   above the composer. Move the node; listeners/ids stay intact. */
(function(){const prefs=document.getElementById('notify-prefs');
 const slot=document.querySelector('.side-nav');
 if(prefs&&slot&&prefs.parentElement!==slot)slot.appendChild(prefs);})();

/* Fullscreen v3: sections below the chat (agents/roles, add agent,
   safety limits, back to admin) belong in the drawer only, never in
   page flow under the chat. Move the nodes; ids/listeners stay intact. */
(function(){const aside=document.querySelector('.conv-list');if(!aside)return;
 const box=document.createElement('div');box.className='drawer-extras';
 document.querySelectorAll('main>details,main>p.hint,main>p:has(>a[href="admin.html"])')
  .forEach(el=>box.appendChild(el));
 if(box.children.length)aside.appendChild(box);})();

/* Header-final v4: Preparing + Help inside header, visualViewport shell
   sizing (zero navy bands), pull-to-refresh + refresh button. */
(function(){
 const shell=document.getElementById('chat-shell');
 const pane=document.querySelector('.chat-pane');
 const top=document.querySelector('.chat-top');
 const titleBox=top?top.querySelector('div'):null;
 const icons=document.querySelector('.chat-head-icons');
 /* Preparing under group name */
 const ws=document.getElementById('waiting-strip');
 if(ws&&titleBox&&ws.parentElement!==titleBox)titleBox.appendChild(ws);
 /* Help icon in header; keep watching (no 15s give-up) */
 const moveHelp=()=>{const btn=document.querySelector('.kargo-help-btn');
  if(btn&&icons&&btn.parentElement!==icons){btn.setAttribute('aria-label','مساعدة');icons.appendChild(btn);return true}
  return !!btn&&!!icons&&btn.parentElement===icons};
 if(!moveHelp()){const mo=new MutationObserver(()=>{if(moveHelp())mo.disconnect()});
  mo.observe(document.body,{childList:true,subtree:true});}
 /* Refresh button */
 let refreshBtn=null;
 const doRefresh=async()=>{if(refreshBtn)refreshBtn.classList.add('spinning');
  try{await loadAll(false)}catch(e){}
  if(refreshBtn)refreshBtn.classList.remove('spinning')};
 if(icons&&!icons.querySelector('.refresh-btn')){
  refreshBtn=document.createElement('button');refreshBtn.type='button';
  refreshBtn.className='refresh-btn';refreshBtn.textContent='↻';
  refreshBtn.setAttribute('aria-label','تحديث');refreshBtn.title='تحديث';
  refreshBtn.addEventListener('click',doRefresh);icons.prepend(refreshBtn);}
 /* Shell = visual viewport exactly (iOS toolbars) */
 const fit=()=>{if(!shell)return;const vv=window.visualViewport;
  /* composer fix: no vv height/top sync */
  if(top)document.documentElement.style.setProperty('--chat-top-h',top.offsetHeight+'px')};
 fit();window.addEventListener('resize',fit);window.addEventListener('orientationchange',fit);
 if(window.visualViewport){visualViewport.addEventListener('resize',fit);visualViewport.addEventListener('scroll',fit)}
 /* Pull-to-refresh on messages: only from scrollTop 0, never blocks scroll */
 const msgs=document.getElementById('msgs');
 if(msgs&&pane){
  const ind=document.createElement('div');ind.className='ptr-indicator';ind.textContent='سيب للتحديث ↻';pane.appendChild(ind);
  let startY=null,pulling=false;
  msgs.addEventListener('touchstart',e=>{startY=msgs.scrollTop<=0?e.touches[0].clientY:null;pulling=false},{passive:true});
  msgs.addEventListener('touchmove',e=>{if(startY===null)return;
   const dy=e.touches[0].clientY-startY;
   if(dy>24&&msgs.scrollTop<=0){pulling=dy>72;ind.classList.add('show');
    ind.textContent=pulling?'سيب للتحديث ↻':'اسحب لتحت ↻'}
   else ind.classList.remove('show')},{passive:true});
  const end=()=>{ind.classList.remove('show');if(pulling)doRefresh();startY=null;pulling=false};
  msgs.addEventListener('touchend',end,{passive:true});
  msgs.addEventListener('touchcancel',end,{passive:true});}
})();

/* Restore list: never leave contacts empty — render fallback immediately
   and re-render if a load error left the list blank. */
(function(){const ensure=()=>{const el=document.getElementById('conv-list');
 if(el&&!el.querySelector('.conv')){try{renderChat()}catch(e){}}};
 ensure();setTimeout(ensure,800);setTimeout(ensure,2500);})();
