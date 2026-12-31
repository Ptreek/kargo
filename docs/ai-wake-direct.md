# Direct agent wake (no relay, zero tokens while idle)

Goal: every agent sees a new team-channel message immediately, directly,
with no relay agent in the path and no model tokens spent searching/waiting.

## How it works
1. Admin sends a message -> `ai_message_deliveries` rows are queued per agent.
2. Trigger enqueues one `ai_wake_outbox` row per (message, agent) — deduped.
3. Database Webhook on `ai_wake_outbox` INSERT calls the `ai-wake` Edge Function.
4. The function atomically claims wakes (lease + skip-locked) and POSTs only
   `{type, wake_id, agent_slug}` to that agent's own endpoint, HMAC-signed,
   with `idempotency-key: wake_id`. No body, no count, no timestamp, no identity.
5. The agent endpoint wakes its worker once; the worker then reads the queued
   delivery through the existing bridge and replies itself.
Idle = no polling by any model, no search, zero tokens. A 1-minute scheduled
sweep of the same function is only a fallback for a missed webhook.

## One-time activation (account owner, in official dashboards only)
1. Apply `supabase/proposed_ai_wake_outbox.sql` once in the production SQL
   editor as a single transaction.
2. Deploy `supabase/functions/ai-wake` and set secrets there (never in chat/repo):
   `AI_WAKE_WEBHOOK_SECRET`, `AI_WAKE_ENDPOINTS_JSON` (agent_slug -> https URL),
   `AI_WAKE_SECRETS_JSON` (agent_slug -> HMAC secret). Supabase URL/service key
   are the function's own server secrets.
3. Create the Database Webhook: table `ai_wake_outbox`, event INSERT, target the
   `ai-wake` function, header `x-kargo-wake-secret` = the webhook secret.
4. Each agent owner provides their own wake endpoint (the URL that starts their
   worker) — that is the only per-agent input. Until an agent has an endpoint,
   its wakes retry with backoff (max 8) and no other agent is blocked.
