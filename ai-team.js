// Admin-only AI team roster. No schema yet: definitions are local to this
// admin device until Youssef explicitly approves ai_agents/ai_tasks tables.
const AI_TEAM_KEY='kargo_ai_team_agents_v1';
const DEFAULT_AGENTS=[
 {name:'spidy',runtime:'Muse',role:'المنسق العام',skills:['تنسيق','تطوير Kargo','ذاكرة وقرارات'],apis:['GitHub','Supabase','Gmail','Facebook'],cap:20,used:0,status:'شغال',tasks:'توزيع الشغل وعرض القرارات'},
 {name:'miles',runtime:'Muse',role:'المراجع',skills:['مراجعة','جاهزية إطلاق','براند'],apis:['Muse relay'],cap:10,used:0,status:'مستني مراجعة',tasks:'مراجعة قبل أي تنفيذ أو نشر'}
];
function loadAgents(){try{const v=JSON.parse(localStorage.getItem(AI_TEAM_KEY));return Array.isArray(v)&&v.length?v:DEFAULT_AGENTS}catch(e){return DEFAULT_AGENTS}}
function saveAgents(a){try{localStorage.setItem(AI_TEAM_KEY,JSON.stringify(a))}catch(e){}}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function renderAgents(){
 const agents=loadAgents();
 document.getElementById('agents').innerHTML=agents.map(a=>{
  const cap=Math.max(0,+a.cap||0),used=Math.min(cap,Math.max(0,+a.used||0)),left=cap-used,pct=cap?Math.round(used/cap*100):0;
  return `<article class="panel"><h3>${esc(a.name)} <span class="pill ${a.status.includes('مستني')?'warn':''}">${esc(a.status)}</span></h3>
  <p><b>${esc(a.role)}</b> · ${esc(a.runtime)}</p>
  <p>السكلز: ${a.skills.map(esc).join('، ')}</p><p>APIs: ${a.apis.map(esc).join('، ')}</p>
  <p>الحد اليومي الداخلي: فاضل ${left} من ${cap}</p>
  <div style="height:8px;background:var(--border,#ddd);border-radius:99px"><div style="height:8px;width:${pct}%;background:var(--accent,#0891B2);border-radius:99px"></div></div>
  <p>${esc(a.tasks)}</p></article>`}).join('')+
  `<article class="panel" style="border-style:dashed"><h3>وكيل Muse جديد</h3><p>اربطه في Muse الأول، وبعدين سجّله هنا بالدور والسكلز والـAPIs والحد.</p></article>`;
}
document.getElementById('add-agent').addEventListener('submit',e=>{
 e.preventDefault();const f=new FormData(e.target),agents=loadAgents();
 agents.push({name:f.get('name'),runtime:'Muse',role:f.get('role'),skills:String(f.get('skills')).split(',').map(s=>s.trim()).filter(Boolean),apis:String(f.get('apis')).split(',').map(s=>s.trim()).filter(Boolean),cap:+f.get('cap')||10,used:0,status:'مستني الإضافة',tasks:f.get('tasks')});
 saveAgents(agents);e.target.reset();renderAgents();
});
renderAgents();
