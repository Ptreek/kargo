const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const page=read('ai-team.html'),js=read('ai-team.js');
const sql=read('supabase/proposed_ai_approval_requests.sql');
const doc=read('docs/ai-approval-flow.md');

// Migration applied live 2026-12-31 on explicit approval; source file kept.
assert.match(sql,/DRAFT ONLY: do not apply live without explicit approval/);
assert.match(doc,/migration applied live/i);
assert.match(doc,/consume true exactly once/i);

// UI: approvals section, pending badge, decide RPC, realtime, escaped fields.
assert.match(page,/data-tab="approvals"/);
assert.match(page,/id="approval-list"/);
assert.match(page,/طلبات الموافقة/);
assert.match(js,/ai_approval_requests/);
assert.match(js,/sb\.rpc\('ai_decide_approval'/);
assert.match(js,/data-approval-decide/);
assert.match(js,/table:'ai_approval_requests'/);
assert.match(js,/esc\(a\.title\)/);assert.match(js,/esc\(a\.details\)/);
assert.doesNotMatch(js,/from\('ai_approval_requests'\)\.(insert|update|delete)/);

// System skills apply immediately; external GitHub skills keep the gate.
assert.match(page,/سكل داخلية من السيستم — تتطبق فورًا من غير مراجعة/);
assert.match(js,/sb\.rpc\('ai_apply_system_skill'/);
assert.match(sql,/system-skill-applied/);
assert.match(sql,/'source', 'internal', 'status', 'applied'/);
assert.match(sql,/external skill requires approved approval request/);
assert.match(sql,/ai_guard_external_skills/);
assert.match(js,/يطلب موافقة من قسم طلبات الموافقة قبل التركيب/);

// Backend: admin-only read, no direct writes, bridge-only create/consume.
assert.match(sql,/alter table public\.ai_approval_requests enable row level security/);
assert.match(sql,/using \(public\.is_admin\(\)\)/);
assert.doesNotMatch(sql,/for (insert|update|delete) to authenticated/i);
assert.match(sql,/revoke all on function public\.ai_create_approval_request\(text,text,text,text,text,jsonb,text,int\)\s+from public, anon, authenticated/);
assert.match(sql,/revoke all on function public\.ai_consume_approval\(uuid,text,text\)\s+from public, anon, authenticated/);
assert.match(sql,/grant execute on function public\.ai_create_approval_request\(text,text,text,text,text,jsonb,text,int\)\s+to service_role/);
assert.match(sql,/grant execute on function public\.ai_decide_approval\(uuid,text,text\) to authenticated/);

// Decision + execution semantics: pending once, expiry, single-use consume.
assert.match(sql,/approval already decided/);
assert.match(sql,/approval request expired/);
assert.match(sql,/status = 'approved' and expires_at > now\(\)/);
assert.match(sql,/status = 'consumed'/);
assert.match(sql,/idempotency_key text not null unique/);
assert.match(sql,/10 pending approvals per agent/);
assert.match(sql,/secrets must not be stored in approval payload/);
assert.match(sql,/'approval-requested'/);
assert.match(sql,/'approval-decide'/);
assert.match(sql,/'approval-consumed'/);
assert.doesNotMatch(sql,/Youssef|يوسف/);
assert.doesNotMatch(js,/api[_-]?key|service_role|secret/i);

// Negative-test design is documented for staging.
assert.match(doc,/Negative tests \(passed live, rolled back/);
assert.match(doc,/ai_consume_approval/);
console.log('ai-approvals: ok');
// Instant appearance (2026-12-31): approvals ride the 2.5s light sync too,
// realtime upserts directly (no full-load race), dedupe strictly by id.
assert.match(js,/now-LAST_FALLBACK>=2500/);
assert.match(js,/function applyApprovals\(rows,initial\)/);
assert.match(js,/byId\.set\(r\.id,r\)/);
assert.match(js,/order\('requested_at'/);
assert.doesNotMatch(js,/ai_approval_requests'\)\.select\('\*'\)\.order\('created_at'/);
assert.match(page,/ai-team\.js\?v=\d+/);
console.log('ai-approvals instant: ok');

assert.match(page,/id="approval-banner"/);assert.match(js,/banner\.hidden=!pending/);
console.log('ai-approvals mobile banner: ok');
