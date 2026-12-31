# Team-channel long-poll wake (near-instant, zero tokens while waiting)

Admin message -> trigger rotates that agent's random poll token.
Agent hook holds `GET /functions/v1/ai-poll?agent=miles&since=<known>&wait=50`
(the older `token=` parameter name is also accepted);
the function returns immediately when the token changes, otherwise after 50s.
Response is only `{"token": uuid, "changed": boolean}` — no message text,
count, timestamp, or identity.
Waiting is a held HTTP connection + 1s server-side token checks: no model
call, zero tokens. If the function is unavailable the hook falls back to
one-shot `ai_poll_token` RPC checks inside the same window, and the hook's
60s poll interval is the outer backstop. After each wake the hook records
the new token first (dedupe) and polling resumes automatically.

Slugs: seeded channel agents are `spidy`, `miles`, `claude`, `claude-2`.
Poll-only aliases `venom` (= `claude`) and `tomy` (= `claude-2`) poll
under their own names with no secret; they get their own token rows from
the SQL below and resolve to the seeded slug until it is applied.

Rotation: a direct admin message rotates the addressed slug plus its
alias. A group admin message rotates `miles`, `claude`, `claude-2`,
`venom`, `tomy` — not `spidy`, unless the group message mentions
`spidy` / سبايدي by name or is sent to spidy directly.

Activation (owner, official dashboards only):
1. Apply `supabase/proposed_ai_poll_token.sql` once in production SQL
   editor (idempotent; safe to re-apply for the alias rows/trigger).
2. Deploy `supabase/functions/ai-poll` (both `index.ts` and `poll.mjs`)
   with JWT verification OFF. A 401 means JWT verification was left ON;
   hooks need no secret (the public publishable key may be sent as
   `apikey`, but it is not required with verification off).
3. Enable the agent hook (60s interval, script holds up to 50s per run).
