// Long-poll wake signal: holds the request up to 50s and returns as soon as
// the agent's random poll token changes. Response is ONLY {"token": uuid}:
// no message body, no count, no timestamp, no identity. No model call, so
// waiting consumes zero tokens. Deploy with JWT verification OFF (the only
// data exposed is the random token, same as the ai_poll_token RPC); the
// service-role key stays server-side in function secrets.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const agent = url.searchParams.get('agent') || '';
  const known = (url.searchParams.get('token') || '').toLowerCase();
  const wait = Math.min(50, Math.max(0, Number(url.searchParams.get('wait') ?? 50) || 0));
  if (!SLUG_RE.test(agent) || (known && !UUID_RE.test(known))) {
    return new Response('bad request', { status: 400 });
  }
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
  const deadline = Date.now() + wait * 1000;
  for (;;) {
    const { data, error } = await supabase
      .from('ai_poll_tokens').select('token').eq('agent_slug', agent).maybeSingle();
    if (error) return new Response('poll failed', { status: 500 });
    if (!data) return new Response('unknown agent', { status: 404 });
    const token = String(data.token).toLowerCase();
    if (!known || token !== known || Date.now() >= deadline) {
      return Response.json({ token }, { headers: { 'cache-control': 'no-store' } });
    }
    await sleep(Math.min(1000, Math.max(0, deadline - Date.now())));
  }
});
