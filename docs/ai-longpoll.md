# Team-channel long-poll wake (near-instant, zero tokens while waiting)

Admin message -> trigger rotates that agent's random poll token.
Agent hook holds `GET /functions/v1/ai-poll?agent=miles&since=<known>&wait=50` (`token=` also accepted);
the function returns immediately when the token changes, otherwise after 50s.
Response is only `{"token": uuid, "changed": boolean}` — no body, count, timestamp, or identity.
Waiting is a held HTTP connection + 1s server-side token checks: no model
call, zero tokens. If the function is unavailable the hook falls back to
one-shot `ai_poll_token` RPC checks inside the same window, and the hook's
60s poll interval is the outer backstop. After each wake the hook records
the new token first (dedupe) and polling resumes automatically.

Activation (owner, official dashboards only):
1. Apply `supabase/proposed_ai_poll_token.sql` once in production SQL editor.
2. Deploy `supabase/functions/ai-poll` (both `index.ts` and `poll.mjs`) with JWT verification OFF.
3. Enable the agent hook (60s interval, script holds up to 50s per run).
