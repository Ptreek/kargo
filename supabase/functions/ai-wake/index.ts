// Direct per-agent wake. No relay agent: each agent_slug routes to its own endpoint.
// Triggered by a Database Webhook on ai_wake_outbox INSERT, plus an optional
// scheduled sweep. The webhook body is ignored: this function claims work
// atomically from the outbox, then sends only {type,wake_id,agent_slug} to
// the agent bridge. While idle it makes no model call and consumes no tokens.
//
// Required server-side secrets (owner sets them; never in repo/chat):
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, AI_WAKE_WEBHOOK_SECRET,
// AI_WAKE_ENDPOINTS_JSON  {"miles":"https://...","spidy":"https://...",...}
// AI_WAKE_SECRETS_JSON    {"miles":"...","spidy":"...",...}  (per-agent HMAC)
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { wakePayload } from './payload.mjs';

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret: string, body: string) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  const expected = Deno.env.get('AI_WAKE_WEBHOOK_SECRET') || '';
  const given = req.headers.get('x-kargo-wake-secret') || '';
  if (!expected || !timingSafeEqual(given, expected)) {
    return new Response('unauthorized', { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
  let endpoints: Record<string,string> = {}, secrets: Record<string,string> = {};
  try {
    endpoints = JSON.parse(Deno.env.get('AI_WAKE_ENDPOINTS_JSON') || '{}');
    secrets = JSON.parse(Deno.env.get('AI_WAKE_SECRETS_JSON') || '{}');
  } catch { return new Response('wake routing not configured', { status: 503 }); }
  if (!Object.keys(endpoints).length) return new Response('wake routing not configured', { status: 503 });

  const { data: wakes, error } = await supabase.rpc('ai_claim_wakes', { p_limit: 10 });
  if (error) return new Response('claim failed', { status: 500 });

  let sent = 0;
  for (const row of wakes || []) {
    const payload = wakePayload(row);
    const body = JSON.stringify(payload);
    const bridgeUrl = endpoints[payload.agent_slug] || '';
    const bridgeSecret = secrets[payload.agent_slug] || '';
    try {
      if (!bridgeUrl.startsWith('https://') || !bridgeSecret) throw new Error('agent endpoint not configured');
      const res = await fetch(bridgeUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-kargo-signature': await hmacHex(bridgeSecret, body),
          // Bridge must dedupe on this key; retries reuse the same wake_id.
          'idempotency-key': payload.wake_id,
        },
        body,
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`bridge ${res.status}`);
      await supabase.rpc('ai_ack_wake', { p_wake_token: row.wake_token });
      sent++;
    } catch (e) {
      await supabase.rpc('ai_fail_wake', {
        p_wake_token: row.wake_token,
        p_error: String((e as Error).message || e).slice(0, 200),
      });
    }
  }
  return Response.json({ ok: true, sent });
});
