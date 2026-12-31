// Long-poll wake signal: holds the request up to 50s and returns as soon as
// the agent's random poll token changes. Response is ONLY
// {"token": uuid, "changed": boolean}: no message text, no count, no
// timestamp, no identity. No model call, so waiting consumes zero tokens.
// Deploy with JWT verification OFF (the only data exposed is the random
// token, same as the ai_poll_token RPC); the service-role key stays
// server-side in function secrets. Deploy BOTH files: index.ts + poll.mjs.
// No client header or shared secret is required: agent hooks have no safe
// secret injection, and the response carries nothing but the random token.
// A 401 from this endpoint means JWT verification was left ON at deploy
// time; redeploy with it OFF (hooks may also send the public publishable
// key as `apikey`, which is not a secret).
//
// Seeded channel slugs: spidy, miles, claude, claude-2. Poll-only aliases
// venom (= claude) and tomy (= claude-2) have their own token rows once
// the updated SQL is applied; until then they resolve to the seeded slug
// so their hooks work immediately after this function is redeployed.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { pollToken } from './poll.mjs';

const TOKEN_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ALIASES: Record<string, string> = { venom: 'claude', tomy: 'claude-2' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const agent = (url.searchParams.get('agent') || url.searchParams.get('slug') || '')
    .trim().toLowerCase();
  // Clients send the last seen token as `since` (older ones as `token`).
  // Ignoring `since` made every request return immediately instead of
  // holding, so accept both names. A malformed/stale-format known token
  // (quotes, whitespace, old shape) is treated as "no baseline" instead
  // of a 400, so a hook recovers by itself on the next poll.
  const rawKnown = (url.searchParams.get('since') || url.searchParams.get('token') || '')
    .trim().replace(/^["']|["']$/g, '').toLowerCase();
  const known = TOKEN_RE.test(rawKnown) ? rawKnown : '';
  const wait = Math.min(50, Math.max(0, Number(url.searchParams.get('wait') ?? 50) || 0));
  if (!SLUG_RE.test(agent)) {
    return new Response('bad request', { status: 400 });
  }
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
  const lookup = async (slug: string) => {
    const { data, error } = await supabase
      .from('ai_poll_tokens').select('token').eq('agent_slug', slug).maybeSingle();
    if (error) throw error;
    return data ? String(data.token).toLowerCase() : null;
  };
  let failure: Response | null = null;
  const result = await pollToken({
    known,
    waitMs: wait * 1000,
    sleep,
    fetchToken: async () => {
      try {
        const own = await lookup(agent);
        if (own) return own;
        const alias = ALIASES[agent];
        if (alias) {
          const aliased = await lookup(alias);
          if (aliased) return aliased;
        }
      } catch {
        failure = new Response('poll failed', { status: 500 });
        throw failure;
      }
      failure = new Response('unknown agent', { status: 404 });
      throw failure;
    },
  }).catch((e) => { if (e !== failure) throw e; return null; });
  if (!result) return failure!;
  return Response.json(result, { headers: { 'cache-control': 'no-store' } });
});
