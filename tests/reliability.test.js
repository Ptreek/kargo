// Reliability helpers: friendly errors, offline, busy guard presence.
const fs=require('fs'),assert=require('assert');
const sharedCss=fs.readFileSync('shared.css','utf8'),ui=fs.readFileSync('ui.js','utf8'),kargo=fs.readFileSync('kargo.js','utf8');
assert(ui.includes('function kargoErr'),'kargoErr exists');
assert(ui.includes('offline-bar'),'offline banner');
assert(ui.includes('kargoBusy'),'busy guard');
assert(kargo.includes('SIGNED_OUT'),'session expiry handler');
// Evaluate kargoErr in isolation
global.L='ar';Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
const src=ui.slice(ui.indexOf('function kargoErr'),ui.indexOf('window.kargoErr'));
eval(src);
assert(kargoErr({message:'Failed to fetch'}).includes('الإنترنت'));
assert(kargoErr({code:'23505',message:'duplicate key'}).includes('موجود'));
assert(kargoErr({message:'some raw postgres blah'}).includes('حصلت مشكلة'));
assert(!kargoErr({message:'raw'}).includes('raw'),'no raw leak');
// No raw error.message toasts remain in pages
for(const p of ['caffe.html','merchant.html','admin.html']){
 const s=fs.readFileSync(p,'utf8');
 assert(!s.includes('toast(error.message'),p+' raw toast');
 assert(!s.includes('error.message:String'),p+' raw settled toast');
}
console.log('reliability tests passed');
const kargo2=fs.readFileSync('kargo.js','utf8');
assert(kargo2.includes('supabase-js failed to load'),'CDN guard');
const caffe=fs.readFileSync('caffe.html','utf8'),merch=fs.readFileSync('merchant.html','utf8');
assert(caffe.includes('orderInFlight'),'checkout in-flight guard');
assert(merch.includes(".eq('status',o.status)"),'merchant status predicate');
console.log('p1 guards ok');

// Ops center: every mutating button is double-submit guarded, invalid
// input speaks up (ar/en), and a verified OTP is consumed.
const opsUi=fs.readFileSync('ops-ui.js','utf8');
for(const id of ['op_w_add','op_otp_gen','op_otp_verify','op_tx_add',
  'op_inv_add','op_loc_save','op_sh_calc','op_sku_add','op_loc_add']){
  assert(opsUi.includes("querySelector('#"+id+"').onclick = e => guard(e.currentTarget"),
    id+' double-submit guard');
}
assert(opsUi.includes("data-clear]'); if (!b || b.disabled) return"),'clearance guard');
assert(opsUi.includes("set('otp', null)"),'OTP consumed after verify');
for(const k of ['bad_waste','bad_amt','bad_shift','bad_sku','bad_otp']){
  assert(opsUi.split(k+':').length>=3,k+' defined ar+en');
  assert(opsUi.includes("say(t('"+k+"'), true)"),k+' shown to user');
}
assert(opsUi.includes('op_w_reason') && opsUi.includes('op_w_pct') && opsUi.includes('occurred_at'),'waste reason/pct/time fields');
assert(opsUi.includes("clearFields(['op_tx_amt', 'op_tx_ref'])"),'wallet fields cleared');
// Silent data loss guard: supabase-js returns {error} instead of throwing,
// so waste/shift/location saves must check it, tag local-only waste entries
// _unsynced, warn bilingually, and centralLoad must merge (never wipe) them.
assert(opsUi.split('save_local_only:').length>=3,'save_local_only defined ar+en');
assert(opsUi.includes("say(t('save_local_only'), true)"),'local-only save warned');
assert(opsUi.includes("const { error } = await c.from('waste_logs').insert"),'waste insert checks error');
assert(opsUi.includes("const { error } = await c.from('shift_counts').insert"),'shift insert checks error');
assert(opsUi.includes("const { error } = await c.from('profiles').update"),'location update checks error');
assert(opsUi.includes('entry._unsynced = true'),'failed waste entry tagged');
assert(opsUi.includes("l._unsynced && !seen.has(keyOf(l))"),'centralLoad preserves unsynced');
assert(!opsUi.includes("set('waste', w.data.map"),'centralLoad no longer overwrites local log');
console.log('ops double-submit guards ok');

// Remaining dashboard mutations (2026-12-21): admin plan/subscription/
// commission saves and cafe menu/recipe/mark-read are double-submit
// guarded; commission validation speaks instead of silently returning.
const admin=fs.readFileSync('admin.html','utf8');
assert(admin.includes("$('plsave').onclick=e=>busy(e.currentTarget"),'plan save guard');
assert(admin.includes("$('subsave').onclick=e=>busy(e.currentTarget"),'subscription save guard');
assert(admin.includes("btn.getAttribute('aria-busy')==='true'"),'admin busy re-entry guard');
assert(admin.includes('Check the commission'),'commission validation en');
assert(admin.includes('راجع نسبة العمولة'),'commission validation ar');
assert(!admin.includes('if(!isFinite(v)||v<0||v>100)return;'),'no silent commission return');
for(const frag of ['kargoBusy(b,async()=>{let q=sb.from(\'notifications\')',
  'kargoBusy(save,async()','kargoBusy(del,async()',
  'kargoBusy(sv,async()','kargoBusy(x,async()']){
  assert(caffe.includes(frag),'cafe guard: '+frag);
}
assert(fs.readFileSync('sw.js','utf8').match(/kargo-shell-v\d+/),'shell cache bumped');
const caffeHtml=fs.readFileSync('caffe.html','utf8');
assert(caffeHtml.includes('wastepct')&&caffe.includes('waste_pct:v'),'per-material waste % setting');
const wasteSql=fs.readFileSync('supabase/proposed_material_waste_pct.sql','utf8');
assert(wasteSql.includes('cafe_stock')&&wasteSql.includes('auto_key')&&wasteSql.includes("'normal'"),'auto waste deduction proposal');
console.log('dashboard mutation guards ok');
// Cashier CSV preview must accept the Arabic-export shapes cashier_sync.py
// accepts (aliases, cp1256, totals rows), or the pilot check lies.
for(const frag of ["'الصنف'","'الكمية'","windows-1256","'الإجمالي'"])
  assert(caffe.includes(frag),'csv preview alias: '+frag);

// Logout must clear the local session even if server sign-out fails,
// and login must not auto-redirect after explicit logout.
const kargoJs=fs.readFileSync('kargo.js','utf8');
const loginHtml=fs.readFileSync('login.html','utf8');
assert(kargoJs.includes('signOut({ scope: "local" })'),'local sign-out fallback');
assert(kargoJs.includes('login.html?logged_out=1'),'logout flag redirect');
assert(loginHtml.includes("has('logged_out')"),'login honors logout flag');
assert(admin.includes("sb.rpc('admin_delete_account'"),'admin delete RPC call');
assert(admin.includes('del_acc_q'),'delete confirm copy');
const schema=fs.readFileSync('schema.sql','utf8');
assert(schema.includes('cannot delete the last admin'),'last admin delete guard');
assert(schema.includes('you cannot delete your own account'),'self delete guard');
console.log('logout + admin delete guards ok');

assert(admin.includes('del_acc_orders'),'delete orders reason');
assert(admin.includes('del_acc_records'),'delete records reason');
console.log('delete reason ok');

// Background notification refresh must not wipe unsaved typing, and a
// stale load must never overwrite a newer one (cafe + merchant).
assert(ui.includes('function kargoTyping'),'typing helper');
for(const [name,src] of [['cafe',caffe],['merchant',merch]]){
  assert(src.includes('pendingLoad=true'),name+' defers load while typing');
  assert(src.includes('if(seq!==loadSeq)return'),name+' stale load guard');
  assert(src.includes('kargoTyping()'),name+' typing check wired');
}
console.log('background refresh guards ok');

// Returning to the dashboard (tab visible / back online / bfcache
// restore) refreshes immediately instead of waiting for the 60s poll,
// coalescing duplicate events and never firing while hidden.
assert(ui.includes('function kargoOnReturn'),'return-refresh helper');
for(const [name,src] of [['cafe',caffe],['merchant',merch]]){
  assert(src.includes('kargoOnReturn(refreshOnReturn)'),name+' return refresh wired');
  assert(src.includes('function refreshOnReturn'),name+' return handler');
}
assert(admin.includes('kargoOnReturn(refreshAdmin)'),'admin return refresh wired');
assert(admin.includes('kargoTyping()'),'admin typing guard wired');
{
  const listeners={};
  global.window={addEventListener:(t,f)=>{(listeners[t]=listeners[t]||[]).push(f)}};
  global.document={hidden:false,addEventListener:(t,f)=>{(listeners[t]=listeners[t]||[]).push(f)}};
  const fnSrc=ui.slice(ui.indexOf('function kargoOnReturn'),ui.indexOf('window.kargoOnReturn'));
  eval(fnSrc);
  let calls=0;kargoOnReturn(()=>calls++);
  const emit=(t,e)=> (listeners[t]||[]).forEach(f=>f(e||{}));
  emit('visibilitychange');assert.strictEqual(calls,1,'visible refreshes');
  emit('online');assert.strictEqual(calls,1,'duplicate events coalesce');
  emit('pageshow',{persisted:true});assert.strictEqual(calls,1,'bfcache within window coalesces');
  global.document.hidden=true;emit('online');assert.strictEqual(calls,1,'hidden never refreshes');
  delete global.window;delete global.document;
}
console.log('return refresh ok');

// Supabase Realtime: dashboards subscribe to live tables; RLS scopes
// delivery, refresh stays typing-guarded, poll remains as fallback.
assert(ui.includes('function kargoRealtime'),'realtime helper');
assert(ui.includes("'postgres_changes'"),'postgres_changes subscription');
for(const [name,src,tables] of [
 ['cafe',caffe,['notifications','orders','cafe_stock','support_messages']],
 ['merchant',merch,['notifications','orders','products','support_messages']],
 ['admin',admin,['notifications','orders','cafe_stock','products','support_messages']]]){
  assert(src.includes('kargoRealtime(sb,'),name+' realtime wired');
  tables.forEach(t=>assert(src.includes("'"+t+"'"),name+' realtime '+t));
}
console.log('realtime ok');
// Admin chat history: all users' threads/messages, admin RLS already
// grants read; help chat appends live support replies via realtime.
assert(admin.includes('id="chatlist"')&&admin.includes('renderChats'),'admin chat history section');
assert(admin.includes("from('support_threads')")&&admin.includes("from('support_messages')"),'admin chat queries');
assert(admin.includes('showChat'),'admin chat detail');
assert(ui.includes("addEventListener('kargo-realtime'"),'help chat realtime listener');
console.log('admin chat history ok');
assert(!/\.kpi::before\{[^}]*radial-gradient\(circle/.test(fs.readFileSync('app.css','utf8')),'no decorative circles on KPI cards');
console.log('kpi circles removed ok');
assert(fs.readFileSync('shared.css','utf8').includes('.kargo-help-panel{position:fixed;inset-inline-end:12px;top:auto;bottom:12px'),'chat panel compacts to content, no empty gaps');
console.log('chat panel compact ok');

assert(fs.readFileSync('ui.js','utf8').includes('كل مزايا خطة البداية'),'starter feature wording fixed');
assert(fs.readFileSync('ui.js','utf8').includes('All starter-plan features'),'plan features localized');
assert(fs.readFileSync('index.html','utf8').includes('[dir="ltr"] .fa-arrow-left'),'LTR arrows flipped');
assert(fs.readFileSync('index.html','utf8').includes('margin:40px 0 16px'),'preview bar labels clear card');

assert(fs.readFileSync('ui.js','utf8').indexOf("const panel=document.createElement('section')") < fs.readFileSync('ui.js','utf8').indexOf('paintBtn();'),'help panel exists before paintBtn');
assert(ui.includes('data-greeting')&&ui.includes("Hi, I\\'m spidy from Kargo"),'english chat greeting retranslates');
assert(ui.includes('Kargo help')&&!ui.includes('kargo help — spidy'),'help branding');
assert(fs.readFileSync('terms.html','utf8').includes('ui.js?v=32'),'terms help button script');
assert(loginHtml.includes("invalid('email','req_email')"),'required email message');
console.log('miles defects ok');

assert(!ui.includes('kargo-help-quick')&&ui.includes('kargo-help-prompts'),'one prompt set only, no duplicate chips');
assert(sharedCss.includes('min-width:36px;min-height:36px'),'help close target 36px');
assert(ui.includes('kargo-help-empty'),'help empty-state prompts');
assert(sharedCss.includes('.kargo-help-panel{position:fixed;inset-inline-end:12px;top:auto;bottom:12px'),'help panel compacts to content, no void above chips');
assert(ui.includes("(^|\\/)(index\\.html|login\\.html)?$"),'cold plan fetch also on subpath roots (staging)');
assert(!loginHtml.includes('.brand .logo{') && !loginHtml.includes('brightness(0) invert(1)'),'login logo has no frame/tile or recolor filter');
assert(sharedCss.includes('.brand .logo{display:inline-flex;align-items:center;flex:none;background:transparent;border:0;outline:0;box-shadow:none}'),'logo alone transparent, no frame');
assert(ui.includes('Kargo support. Ask me about using Kargo')&&!ui.includes('Ask me anything'),'chat greeting scoped to Kargo support');

const preview=fs.readFileSync('preview.html','utf8');
assert(preview.includes('data-role="cafe"')&&preview.includes('data-role="supplier"')&&!preview.includes('data-role="admin"')&&!preview.includes('admin/'),'demo roles cafe+supplier only, no admin');
assert(preview.includes('font-awesome')&&/shared\.css\?v=\d+/.test(preview)&&preview.includes('var(--sidebar-text)')&&preview.includes('var(--on-accent)'),'demo theme toggle icon + aligned tokens');
assert(preview.includes('id="nav"')&&preview.includes('data-section')&&preview.includes('@media(max-width:820px)'),'demo sidebar journeys mobile');
assert(preview.includes('Sample data')&&preview.includes('بيانات تجريبية')&&preview.includes('data-theme-toggle'),'demo bilingual sample theme');
console.log('demo dashboard ok');
assert(preview.includes('approve'),'demo approve journey');
