// Long-poll wake signal: holds the request up to 50s and returns as soon as
// the agent's random poll token changes. Response is ONLY
// {"token": uuid, "changed": boolean}: no message body, no count, no
// timestamp, no identity. No model call, so waiting consumes zero tokens.
// Deploy with JWT verification OFF (the only data exposed is the random
// token, same as the ai_poll_token RPC); the service-role key stays
// server-side in function secrets. Deploy BOTH files: index.ts + poll.mjs.
// No client header or shared secret is required: agent hooks have no safe
// secret injection, and the response carries nothing but the random token.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { pollToken } from './poll.mjs';

const TOKEN_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const agent = url.searchParams.get('agent') || url.searchParams.get('slug') || '';
  // Clients send the last seen token as `since` (older ones as `token`).
  // Ignoring `since` made every request return immediately instead of
  // holding, so accept both names.
  const known = (url.searchParams.get('since') || url.searchParams.get('token') || '').toLowerCase();
  const wait = Math.min(50, Math.max(0, Number(url.searchParams.get('wait') ?? 50) || 0));
  if (!SLUG_RE.test(agent) || (known && !TOKEN_RE.test(known))) {
    return new Response('bad request', { status: 400 });
  }
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
  let failure: Response | null = null;
  const result = await pollToken({
    known,
    waitMs: wait * 1000,
    sleep,
    fetchToken: async () => {
      const { data, error } = await supabase
        .from('ai_poll_tokens').select('token').eq('agent_slug', agent).maybeSingle();
      if (error) { failure = new Response('poll failed', { status: 500 }); throw failure; }
      if (!data) { failure = new Response('unknown agent', { status: 404 }); throw failure; }
      return String(data.token).toLowerCase();
    },
  }).catch((e) => { if (e !== failure) throw e; return null; });
  if (!result) return failure!;
  return Response.json(result, { headers: { 'cache-control': 'no-store' } });
});
