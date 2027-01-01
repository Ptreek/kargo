
import assert from 'node:assert'; import fs from 'node:fs';
import {validateAgentReply,AGENTS} from '../supabase/functions/ai-bridge/bridge.mjs';
assert.deepEqual(AGENTS,['miles','claude','claude-2']); assert.ok(!AGENTS.includes('spidy'));
assert.equal(validateAgentReply({agent:'miles',kind:'group',body:'تمام',idempotency_key:'12345678'}),null);
assert.ok(validateAgentReply({agent:'spidy',kind:'group',body:'x',idempotency_key:'12345678'}));
assert.ok(validateAgentReply({agent:'claude',kind:'group',body:'sk-1234567890abcdef',idempotency_key:'12345678'}));
const sql=fs.readFileSync(new URL('../supabase-ai-bridge-v2.sql',import.meta.url),'utf8');
for(const s of ['ai_bridge_agent_claim','ai_bridge_agent_reply','ai_bridge_agent_request','ai_approval_requests','service_role']) assert.ok(sql.includes(s),s);
assert.ok(!/grant execute[^;]*to (anon|authenticated)/.test(sql));
for(const s of ["'sensitive'","idempotency_key","'bridge-'||gen_random_uuid()","left(btrim(p_title),160)","approval-requested"]) assert.ok(sql.includes(s),s);
assert.ok(!sql.includes("coalesce(nullif(p_kind,''),'request')"));
const page=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const js=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
assert.ok(page.includes('id="approvals-back"')&&page.includes('رجوع لقناة التيم'));
assert.ok(js.includes('function closeApprovals()'));
assert.ok(!js.includes("ADMIN_LIST.find(x=>x.id===ME_ID)||ADMIN_LIST[0]"));
console.log('ai-bridge v2: ok');
