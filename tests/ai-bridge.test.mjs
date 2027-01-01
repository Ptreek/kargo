import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { validatePublish, tokenShapeOk } from '../supabase/functions/ai-bridge/bridge.mjs';

// negative: wrong slug
assert.equal(validatePublish({specialist:'spidy',body:'hi',idempotency_key:'12345678'}),'specialist not allowed');
// negative: secret-shaped content
for (const s of ['key sk-1234567890abcdef1234','ghp_1234567890abcdef1234','service_role xyz','-----BEGIN RSA PRIVATE KEY-----'])
  assert.equal(validatePublish({specialist:'miles',body:s,idempotency_key:'12345678'}),'secret-shaped content blocked', s);
// negative: bad status / short idempotency
assert.ok(validatePublish({specialist:'miles',body:'hi',task_status:'x',idempotency_key:'12345678'}));
assert.ok(validatePublish({specialist:'miles',body:'hi',idempotency_key:'short'}));
// token shape: wrong/old poll uuid (36 chars with dashes) rejected by shape
assert.equal(tokenShapeOk('123e4567-e89b-12d3-a456-426614174000'), false);
assert.equal(tokenShapeOk(''), false);
assert.equal(tokenShapeOk('a'.repeat(64)), true);
// ok case
assert.equal(validatePublish({specialist:'security-auditor',body:'تمام',task_status:'review',idempotency_key:'spec-0001'}), null);

// SQL static safety
const sql = readFileSync(new URL('../supabase-ai-bridge.sql', import.meta.url), 'utf8');
assert.ok(sql.includes("kind = 'specialists'"), 'claim scoped to specialists');
assert.ok(!/grant execute[^;]*to (anon|authenticated)/i.test(sql), 'no anon/authenticated grant');
assert.ok(sql.includes('bridge_locked_until'), 'lockout present');
assert.ok(sql.includes('ai_bridge_rotate'), 'rotation present');
assert.ok(!/create policy/i.test(sql), 'no new RLS policy');
console.log('ai-bridge draft: ok');
