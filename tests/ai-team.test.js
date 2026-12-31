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
assert.match(js,/اتسجلت الرسالة queued/);
assert.match(js,/postgres_changes/);
assert.match(page,/طابور رسايل آمن/);assert.match(page,/مفيش رد وهمي/);
assert.match(page,/maxlength="2000"/);assert.match(page,/execute لا تنفذ/);
assert.match(page,/30 رسالة في الساعة/);assert.match(page,/الاحتفاظ 90 يوم/);
assert.match(page,/ai-team\.js\?v=3/);
for(const t of ['direct','group','skills'])assert.match(page,new RegExp(`data-tab="${t}"`));
// Schema: RLS admin-only, no direct-write policies, anti-impersonation, limits, audit.
for(const t of ['ai_agents','ai_messages','ai_message_deliveries','ai_usage_daily','ai_audit_log'])
  assert.match(sql,new RegExp(`alter table public\\.${t} enable row level security`));
assert.match(sql,/using \(public\.is_admin\(\)\)/);
assert.doesNotMatch(sql,/for (insert|update|delete) to authenticated/i);
assert.match(sql,/sender_type='agent'/);
assert.match(sql,/rate limit: 30 messages per hour/);
assert.match(sql,/daily cap reached/);
assert.match(sql,/idempotency_key text not null unique/);
assert.match(sql,/max 3 pinned skills/);
assert.match(sql,/90 days/);
assert.match(sql,/revoke all on function public\.ai_send_message/);
assert.doesNotMatch(sql,/Youssef|يوسف/);
assert.match(read('admin.html'),/href="ai-team\.html"/);
for(const f of ['caffe.html','merchant.html','index.html','preview.html'])assert.doesNotMatch(read(f),/ai-team\.html/,f);
console.log('ai-team bridge: ok');
