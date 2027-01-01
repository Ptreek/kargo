const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const page=read('ai-team.html'),js=read('ai-team.js'),kargo=read('kargo.js'),sql=read('supabase-ai-agents-channel.sql');
assert.match(page,/style="visibility:hidden"/);
assert.match(page,/requireAuth\('admin'\)\.then\(\(\)=>\{[^}]*ai-team\.js/);
assert.doesNotMatch(page,/<script src="ai-team\.js">/);
assert.match(kargo,/if \(!session\) \{ location\.replace\("login\.html"\)/);
assert.match(kargo,/if \(role && profile\.role !== role\) \{ location\.replace\(HOME\[profile\.role\]/);
assert.match(kargo,/HOME = \{ cafe: "caffe\.html", merchant: "merchant\.html", admin: "admin\.html" \}/);
// Live bridge: RPC-only writes, no secrets/person names, honest queue.
assert.match(js,/sb\.rpc\('ai_send_message'/);
assert.match(js,/sb\.rpc\('ai_update_agent'/);
assert.match(js,/sb\.rpc\('ai_add_agent'/);
assert.doesNotMatch(js,/api[_-]?key|service_role|secret/i);
assert.doesNotMatch(js,/Youssef|يوسف/);
assert.match(js,/'الأدمن'/);
assert.match(js,/اتسجلت الرسالة والوكيل صحي/);
assert.match(js,/postgres_changes/);
assert.match(page,/لحظيًا/);assert.match(page,/مفيش رد وهمي/);
assert.match(page,/maxlength="2000"/);assert.match(page,/execute لا تنفذ/);
assert.match(page,/200 رسالة في الساعة/);assert.match(page,/الاحتفاظ 90 يوم/);
assert.match(page,/ai-team\.js\?v=\d+/);
assert.match(page,/data-tab="skills"/);
assert.match(page,/chat-shell/);assert.match(page,/conv-list/);assert.match(page,/composer/);
assert.match(page,/install-skill/);assert.match(page,/github\.com\/owner\/repo/);
assert.match(js,/ai_request_skill_install/);assert.match(js,/GH_RE/);
assert.match(js,/row agent/);assert.match(js,/row me/);
assert.match(sql,/ai_skill_installs/);assert.match(sql,/ai_request_skill_install/);
assert.match(sql,/10 skill installs per day/);assert.match(sql,/github repo url only/);
assert.doesNotMatch(page,/كل 15 دقيقة/);
// Schema: RLS admin-only, no direct-write policies, anti-impersonation, limits, audit.
for(const t of ['ai_agents','ai_messages','ai_message_deliveries','ai_usage_daily','ai_audit_log'])
  assert.match(sql,new RegExp(`alter table public\\.${t} enable row level security`));
assert.match(sql,/using \(public\.is_admin\(\)\)/);
assert.doesNotMatch(sql,/for (insert|update|delete) to authenticated/i);
assert.match(sql,/sender_type='agent'/);
assert.match(sql,/rate limit: 200 messages per hour/);
assert.match(sql,/daily cap reached/);
assert.match(sql,/idempotency_key text not null unique/);
assert.match(sql,/max 3 pinned skills/);
assert.match(sql,/90 days/);
assert.match(sql,/revoke all on function public\.ai_send_message/);
assert.doesNotMatch(sql,/Youssef|يوسف/);
assert.match(read('admin.html'),/href="ai-team\.html"/);
for(const f of ['caffe.html','merchant.html','index.html','preview.html'])assert.doesNotMatch(read(f),/ai-team\.html/,f);
console.log('ai-team bridge: ok');
assert.match(page,/msgs/);assert.match(js,/bubble/);assert.match(js,/setInterval/);

// Replies without manual refresh: realtime socket allowed + authenticated,
// light poll fallback, stale-load guard, scroll preservation.
assert.match(page,/wss:\/\/\*\.supabase\.co/);
assert.match(js,/realtime\.setAuth/);
assert.match(js,/loadAll\(true\)/);
assert.match(js,/now-LAST_FALLBACK>=2500/); // always-on visible light sync, RT or notassert.doesNotMatch(js,/},3000\)/);
assert.match(js,/seq!==LOAD_SEQ/);
assert.match(js,/new-reply-btn/);
assert.match(js,/visibilitychange/);
assert.match(read('sw.js'),/kargo-shell-v\d+/);

// RTL/mobile overlap guard (PR #161 reconciled after #159)
assert.match(page,/grid-template-columns:minmax\(0,clamp\(300px,22vw,360px\)\) minmax\(0,1fr\)/);
assert.match(page,/\.conv-list\{[^}]*min-width:0[^}]*overflow:hidden/);
assert.match(page,/#conv-list\{flex:1 1 auto;min-width:0;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain\}/);
assert.match(page,/\.conv-last\{display:block;max-width:100%[^}]*text-overflow:ellipsis/);
assert.match(page,/\.chat-pane\{[^}]*min-width:0[^}]*overflow:hidden/);
assert.match(page,/\.composer textarea\{flex:1 1 auto;min-width:0/);
assert.match(page,/@media\(max-width:760px\)\{[^@]*\.chat-shell\{grid-template-columns:minmax\(0,1fr\)/);

// Skills policy: internal auto-apply, external inspection + explicit
// per-skill approval from the system UI, audited decisions.
assert.match(page,/السكلز الداخلية المكتوبة من السيستم بتتطبق تلقائيًا من غير مراجعة/);
assert.match(page,/موافقة صريحة على كل سكل لوحدها/);
assert.match(js,/source:'internal'/);assert.match(js,/داخلية، اتطبقت تلقائيًا/);
assert.match(js,/ai_decide_skill_install/);assert.match(js,/data-decide="approve"/);
assert.match(js,/needs_approval'\?/);
assert.match(sql,/ai_decide_skill_install/);assert.match(sql,/'approved'/);
assert.match(sql,/status = 'needs_approval'/);assert.match(sql,/skill-install-decision/);
assert.match(sql,/revoke all on function public\.ai_decide_skill_install\(uuid,text\) from public, anon/);
console.log('ai-team skills policy: ok');

// tomy display name (slug unchanged) + real avatars for tomy and Muse.
assert.match(js,/claude:'venom'/);
assert.match(js,/'claude-2':'tomy'/);
assert.match(js,/avatars\/tomy\.svg/);
assert.match(js,/avatars\/claude.svg\?v=5/);
assert.match(read('avatars/tomy.svg'),/data:image\/webp;base64,/);
assert.match(read('avatars/claude.svg'),/data:image\/webp;base64,/);
console.log('ai-team venom/tomy avatar: ok');

// Admin sender name: sender_admin -> profiles (admin-only page/RLS), past+future,
// display_name preferred, org_name fallback, generic names fall back to «الأدمن».
assert.match(js,/sender_admin/);
assert.match(js,/from\('profiles'\)\.select\('id,org_name,display_name'\)\.eq\('role','admin'\)/);
assert.match(js,/select\('id,org_name'\)/); // pre-migration fallback
assert.doesNotMatch(js,/from\('profiles'\)\.select\('[^']*(email|phone)/);
assert.match(js,/function adminName\(m\)/);
assert.match(js,/cleanAdminName\(p\.display_name\)\|\|cleanAdminName\(p\.org_name\)/);
assert.match(js,/esc\(adminName\(m\)\)/);
assert.match(js,/adminName\(last\)/);
assert.match(read('supabase/proposed_admin_display_name.sql'),/add column if not exists display_name/);
assert.match(read('supabase/proposed_admin_display_name.sql'),/NOT applied/);
console.log('ai-team admin sender name: ok');

// Enlarged chat uses empty space: wider page cap, taller shell, no 920px cap.
assert.match(page,/body>main:has\(#agents\):has\(\.chat-shell\)\{width:100%;max-width:1680px/);
assert.match(page,/height:max\(680px,calc\(100dvh - 168px\)\)/);
assert.doesNotMatch(page,/max-height:920px/);
assert.match(page,/@media\(max-width:760px\)\{body>main:has\(#agents\):has\(\.chat-shell\)\{padding:6px 6px 14px\}/);
assert.match(page,/height:max\(560px,calc\(100dvh - 142px\)\)/);
console.log('ai-team enlarged chat: ok');

// Mobile approvals stay discoverable above the chat.
assert.match(page,/class="ai-toolbar"/);assert.match(page,/id="approval-count-top"/);assert.match(page,/id="approval-banner"/);
assert.match(js,/querySelectorAll\('\[data-tab="approvals"\]'\)/);assert.match(js,/approval-banner-text/);
console.log('ai-team mobile approvals: ok');
// WhatsApp-like layout in Kargo palette: grouped bubbles, ticks, unread divider, in-thread approvals, distinct admin names
assert.match(page,/WhatsApp-like layout, Kargo Nile Signal palette/);
assert.match(page,/\.row\.grouped/);assert.match(page,/\.unread-sep/);assert.match(page,/\.thread-approval/);assert.match(page,/\.ticks\.read/);
assert.match(js,/function adminColor\(m\)/);assert.match(js,/sender_admin\|\|\(m\.local_status\?ME_ID/);
assert.match(js,/function ticks\(m\)/);assert.match(js,/unread-sep/);assert.match(js,/thread-approval/);
assert.match(js,/grouped\?'':`<div class="who" style="color:\$\{adminColor\(m\)\}">/);
assert.doesNotMatch(page,/#25D366|#075E54|#128C7E/i); // no WhatsApp green; Kargo palette only

// WhatsApp structure v2: header icons/online, wallpaper, bubble tails, composer pill mic/send, mobile full screen
assert.match(page,/chat-head-icons/);assert.match(page,/conv-search/);assert.match(page,/composer-pill/);
assert.match(page,/\.row:not\(\.grouped\) \.bubble::before/);assert.match(page,/clip-path:polygon/);
assert.match(page,/height:100dvh/);assert.match(page,/\.ticks\.read\{color:#22B8D8\}/);
assert.match(js,/system-pill/);assert.match(js,/syncSendBtn/);assert.match(js,/emoji-btn/);
assert.match(js,/متصل/);assert.doesNotMatch(page,/#25D366|#128C7E|#075E54/i);

// v3 polish: clean solid background (no doodles), SVG icons, working search, in-thread approval buttons wired
assert.match(page,/v3 — polished WhatsApp structure/);assert.match(page,/\.msgs,\.composer\{background-image:none!important\}/);
assert.match(page,/id="conv-search-input"/);assert.match(page,/class="side-nav"/);assert.doesNotMatch(page,/live-card"><b>الحالة/);
assert.match(js,/conv-search-input'\)\?\.addEventListener\('input',renderChat\)/);
assert.match(js,/getElementById\('msgs'\)\.addEventListener\('click',decideApproval\)/);
assert.doesNotMatch(js,/🎤|➤/);assert.match(page,/data-head="video"/);
console.log('ai-team whatsapp v3 polish: ok');
