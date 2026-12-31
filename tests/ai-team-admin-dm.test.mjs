import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const dir = new URL('..', import.meta.url).pathname;
const js = readFileSync(dir + 'ai-team.js', 'utf8');
const html = readFileSync(dir + 'ai-team.html', 'utf8');
const sql = readFileSync(dir + 'supabase-ai-admin-profile-dm.sql', 'utf8');

// Profile: own display name + avatar, saved via RPC
assert.match(js, /set_my_admin_profile/);
assert.match(js, /my-display-name/);
assert.match(js, /adminAvatar\(m\.sender_admin\|\|ME_ID\)/);
assert.match(html, /id="my-profile"/);

// Admins list + private DM separate from group/agents
assert.match(js, /الأدمنز — محادثة خاصة/);
assert.match(js, /isDmConv/);
assert.match(js, /admin_dm_send/);
assert.match(js, /admin_dm_mark_read/);
assert.match(js, /admin_dm_messages/);

// SQL safety: participants-only RLS, no public access, RPC-only writes
assert.match(sql, /auth\.uid\(\) in \(sender_admin, recipient_admin\)/);
assert.match(sql, /revoke all on public\.admin_dm_messages from anon, authenticated/);
assert.match(sql, /grant select on public\.admin_dm_messages to authenticated/);
assert.doesNotMatch(sql, /grant (insert|update|delete|all) on public\.admin_dm_messages/i);
assert.doesNotMatch(sql, /grant[^;]*to (anon|public)\b/i);
assert.match(sql, /recipient is not an admin/);
assert.match(sql, /where id = v_admin/); // profile RPC touches own row only

// Approval banner: not fixed/overlay, dismissible, mobile chat flexes
assert.match(html, /approval-banner\{position:static!important/);
assert.match(html, /approval-banner-close/);
assert.match(html, /\.chat-shell\{flex:1 1 auto;min-height:0;height:auto!important/);
assert.match(js, /kargo-approval-banner-dismissed/);
assert.doesNotMatch(html.split('approval banner fix')[1], /position:fixed/);

console.log('ai-team admin profile + DM + banner draft: ok');
