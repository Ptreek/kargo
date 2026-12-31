import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { wakePayload, assertWakePayload } from '../supabase/functions/ai-wake/payload.mjs';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sql = fs.readFileSync(path.join(root,'supabase/proposed_ai_wake_outbox.sql'),'utf8');
const fn = fs.readFileSync(path.join(root,'supabase/functions/ai-wake/index.ts'),'utf8');
// Payload allowlist: no body/count/time/identity leaves Supabase.
const p = wakePayload({wake_token:'00000000-0000-4000-8000-000000000001',agent_slug:'miles',body:'secret',created_at:'x'});
assert.deepEqual(Object.keys(p).sort(), ['agent_slug','type','wake_id']);
assert.equal(assertWakePayload(p), true);
assert.throws(()=>assertWakePayload({...p,count:3}), /forbidden/);
// Direct routing per agent, no single relay bridge.
assert.match(fn, /AI_WAKE_ENDPOINTS_JSON/);
assert.match(fn, /endpoints\[payload\.agent_slug\]/);
assert.match(fn, /secrets\[payload\.agent_slug\]/);
assert.doesNotMatch(fn, /AI_WAKE_BRIDGE_URL/);
assert.match(fn, /idempotency-key/);
assert.match(fn, /x-kargo-signature/);
assert.doesNotMatch(fn, /console\.log/);
// Server-only outbox, dedupe, atomic claim, lease, bounded retry.
assert.match(sql, /enable row level security/);
assert.match(sql, /revoke all on public\.ai_wake_outbox from public, anon, authenticated/);
assert.doesNotMatch(sql, /create policy[^;]*ai_wake_outbox/i);
assert.match(sql, /unique\(message_id, agent_slug\)/);
assert.match(sql, /message_id uuid not null/);
assert.match(sql, /returns table\(wake_token uuid, agent_slug text\)/);
assert.match(sql, /new\.agent_slug is distinct from m\.sender_agent_slug/);
assert.doesNotMatch(sql, /\b(recipient|sender)\b(?!_agent_slug)/);
assert.match(sql, /for update skip locked/);
assert.match(sql, /attempts >= 8/);
assert.doesNotMatch(sql, /grant execute[^;]*to (anon|authenticated)/i);
console.log('ai wake direct: ok');
