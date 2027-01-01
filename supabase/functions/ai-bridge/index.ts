// ai-bridge: miles-only bridge for the specialists group.
// Identity = rotating bridge token (hash stored server-side, never in code).
// The public ai-poll token is only a wake signal and is NOT accepted here,
// because ai-poll returns it to anyone holding the publishable key.
// Deploy with JWT verification OFF; auth is the bridge token checked in SQL.
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY come from Edge Function secrets.
import { validatePublish, validateAgentReply, AGENTS, tokenShapeOk } from './bridge.mjs';

const url = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

async function rpc(name: string, args: Record<string, unknown>) {
  const r = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  const data = await r.json().catch(() => null);
  return { ok: r.ok, data };
}
const deny = () => new Response(JSON.stringify({ error: 'denied' }), { status: 401, headers: { 'content-type': 'application/json' } });
// Safe diagnostic only: Postgres/PostgREST error code, never message/details.
const rpcFail = (data: any, label: string) => /^denied(_[a-z]+)*$/.test(data?.message ?? '')
  ? new Response(JSON.stringify({ error: 'denied', code: data.message }), { status: 401, headers: { 'content-type': 'application/json' } })
  : new Response(JSON.stringify({ error: label, code: typeof data?.code === 'string' ? data.code : null }), { status: 500, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return deny();
  let body: any;
  try { body = await req.json(); } catch { return deny(); }
  if (!tokenShapeOk(body?.token)) return deny();

  if (body.action === 'claim') {
    // Returns unread specialists-group admin messages + next token; rotates.
    const { ok, data } = await rpc('ai_bridge_claim', { p_token: body.token });
    if (!ok || !data) return deny();
    return Response.json(data);
  }
  if (body.action === 'publish') {
    const err = validatePublish(body);
    if (err) return new Response(JSON.stringify({ error: err }), { status: 400, headers: { 'content-type': 'application/json' } });
    const { ok, data } = await rpc('ai_bridge_publish', {
      p_token: body.token, p_specialist: body.specialist, p_body: body.body,
      p_task_status: body.task_status ?? null, p_idempotency_key: body.idempotency_key,
    });
    if (!ok || !data) return deny();
    return Response.json(data);
  }
  if (body.action === 'agent_claim' && AGENTS.includes(body.agent)) {
    const { ok, data } = await rpc('ai_bridge_agent_claim', { p_agent: body.agent, p_token: body.token });
    if (!ok || !data) return rpcFail(data, 'claim_failed');
    return Response.json(data);
  }
  if (body.action === 'agent_reply') {
    const err = validateAgentReply(body);
    if (err) return new Response(JSON.stringify({ error: err }), { status: 400, headers: { 'content-type': 'application/json' } });
    const { ok, data } = await rpc('ai_bridge_agent_reply', { p_agent: body.agent, p_token: body.token, p_kind: body.kind, p_body: body.body, p_idempotency_key: body.idempotency_key });
    if (!ok || !data) return rpcFail(data, 'reply_failed');
    return Response.json(data);
  }
  if (body.action === 'agent_request' && AGENTS.includes(body.agent)) {
    const { ok, data } = await rpc('ai_bridge_agent_request', { p_agent: body.agent, p_token: body.token, p_kind: body.kind ?? 'sensitive', p_title: String(body.title ?? '').slice(0,160), p_details: String(body.details ?? '').slice(0,2000) });
    if (!ok || !data) return rpcFail(data, 'request_failed');
    return Response.json(data);
  }
  return deny();
});
