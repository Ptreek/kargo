
import assert from 'node:assert'; import fs from 'node:fs';
import {validateAgentReply,AGENTS} from '../supabase/functions/ai-bridge/bridge.mjs';
assert.deepEqual(AGENTS,['miles','claude','claude-2']); assert.ok(!AGENTS.includes('spidy'));
assert.equal(validateAgentReply({agent:'miles',kind:'group',body:'تمام',idempotency_key:'12345678'}),null);
assert.ok(validateAgentReply({agent:'spidy',kind:'group',body:'x',idempotency_key:'12345678'}));
assert.ok(validateAgentReply({agent:'claude',kind:'group',body:'sk-1234567890abcdef',idempotency_key:'12345678'}));
const sql=fs.readFileSync(new URL('../supabase-ai-bridge-v2.sql',import.meta.url),'utf8');
for(const s of ['ai_bridge_agent_claim','ai_bridge_agent_reply','ai_bridge_agent_request','ai_approval_requests','service_role']) assert.ok(sql.includes(s),s);
assert.ok(!/grant execute[^;]*to (anon|authenticated)/.test(sql));
for(const s of ["'sensitive'","ai_create_approval_request","'bridge-'||gen_random_uuid()","left(btrim(p_title),160)","notify pgrst, 'reload schema'"]) assert.ok(sql.includes(s),s);
assert.ok(!sql.includes('insert into public.ai_approval_requests'));
const fix=fs.readFileSync(new URL('../supabase-ai-bridge-agent-request-fix.sql',import.meta.url),'utf8');
for(const s of ['ai_bridge_agent_check','ai_bridge_agent_claim','ai_bridge_agent_reply','ai_bridge_agent_request','ai_create_approval_request',"notify pgrst, 'reload schema'"]) assert.ok(fix.includes(s),s);
assert.ok(!/grant execute on function public\.(ai_bridge_|ai_create_approval|ai_consume_approval|ai_approval_status)[^;]*to (anon|authenticated)/.test(fix));
assert.ok(fix.includes('grant execute on function public.ai_decide_approval(uuid,text,text) to authenticated'));
// Self-contained activation: creates missing prerequisites itself.
for(const s of ['create table if not exists public.ai_approval_requests','create table if not exists public.ai_poll_tokens','create table if not exists public.ai_audit_log','create or replace function public.ai_create_approval_request','create or replace function public.ai_decide_approval','bridge_hash','ai_approval_admin_select']) assert.ok(fix.includes(s),s);
assert.ok(fix.indexOf('create table if not exists public.ai_approval_requests')<fix.indexOf('create or replace function public.ai_bridge_agent_request'));
assert.ok(fix.includes('create schema if not exists private;'));
assert.ok(fix.indexOf('create schema if not exists private;')<fix.indexOf('create table if not exists public.ai_agents'));
assert.ok(sql.includes('create schema if not exists private;'));
const edge=fs.readFileSync(new URL('../supabase/functions/ai-bridge/index.ts',import.meta.url),'utf8');
assert.ok(edge.includes("rpcFail(data, 'request_failed')"));
assert.ok(edge.includes("rpcFail(data, 'claim_failed')"));
assert.ok(edge.includes("rpcFail(data, 'reply_failed')"));
// v3: column alignment, stale-overload drop, audit can never break request.
for(const s of ['add column if not exists delivered_at','add column if not exists answered_at','drop function ','exception when others then null',"to_jsonb(m)->>'sender_admin_name'"]) assert.ok(fix.includes(s),s);
assert.ok(!sql.includes("coalesce(nullif(p_kind,''),'request')"));
const page=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const js=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
assert.ok(page.includes('id="approvals-back"')&&page.includes('رجوع لقناة التيم'));
assert.ok(js.includes('function closeApprovals()'));
assert.ok(!js.includes("ADMIN_LIST.find(x=>x.id===ME_ID)||ADMIN_LIST[0]"));
console.log('ai-bridge v2: ok');
// v4: atomic claim rotate, dedupe, stage-coded denials.
for(const s of ['denied_claim_hash','denied_rotate','ai_poll_tokens_agent_slug_uniq','delete from public.ai_poll_tokens']) assert.ok(fix.includes(s),s);
assert.ok(edge.includes("code: data.message"));
