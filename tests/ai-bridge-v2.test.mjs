
import assert from 'node:assert'; import fs from 'node:fs';
import {validateAgentReply,AGENTS} from '../supabase/functions/ai-bridge/bridge.mjs';
assert.deepEqual(AGENTS,['miles','claude','claude-2']); assert.ok(!AGENTS.includes('spidy'));
assert.equal(validateAgentReply({agent:'miles',kind:'group',body:'تمام',idempotency_key:'12345678'}),null);
assert.ok(validateAgentReply({agent:'spidy',kind:'group',body:'x',idempotency_key:'12345678'}));
assert.ok(validateAgentReply({agent:'claude',kind:'group',body:'sk-1234567890abcdef',idempotency_key:'12345678'}));
const sql=fs.readFileSync(new URL('../supabase-ai-bridge-v2.sql',import.meta.url),'utf8');
for(const s of ['ai_bridge_agent_claim','ai_bridge_agent_reply','ai_bridge_agent_request','ai_approval_requests','service_role']) assert.ok(sql.includes(s),s);
assert.ok(!/grant execute[^;]*to (anon|authenticated)/.test(sql));
console.log('ai-bridge v2: ok');
