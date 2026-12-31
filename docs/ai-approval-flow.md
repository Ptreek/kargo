# Kargo AI team approvals — LIVE

Status: UI published (PR #187) and migration applied live 2026-12-31 on
Youssef's explicit approval («اعتمدي تطبيق مايجريشن الموافقات وتحديث
الـbridge») after miles delegated PR #174 scope to spidy. Applied in one
transaction from `supabase/proposed_ai_approval_requests.sql`; bridge runbook
updated with the create/status/consume contract below. Negative tests passed
in rolled-back transactions (0 test rows left): secret payload rejected,
pending/rejected/expired/wrong-agent/wrong-kind consume false, approved
consume true exactly once, admin cannot forge an agent request, anon cannot
decide, external skill cannot be applied without approval, internal system
skill applies immediately with audit review:'none' and no approval row.

## Rules

1. **System/internal skills apply without review.** An admin adds one in the
   skills tab; `ai_apply_system_skill` stores it as
   `{source:'internal', status:'applied'}` immediately and audits
   `system-skill-applied` with `review:'none'`. No approval request is made.
2. **External GitHub skills still need inspection + explicit approval.**
   The agent downloads and inspects the repo (SKILL.md required, scripts and
   permissions checked, no repo code auto-executed), sets the install to
   `needs_approval`, then requests approval through the system (below) with
   `kind='skill_install'` and payload `{install_id, skill_name, repo_url,
   commit_sha}`. Approving moves the install to `approved`; only then may
   the agent install and report `installed`. Rejecting marks it `rejected`.
   A database trigger also refuses writing an external skill as `applied`
   unless an approved/consumed `skill_install` approval names it, so the
   agent-edit RPC cannot bypass the flow.
3. **Every approval an agent needs goes through the system.** Publish,
   schema, RLS, credentials, data deletion, external tools and other sensitive
   actions are requested as `ai_approval_requests` rows, never as chat
   side-agreements. The admin sees pending requests in the ai-team page
   (yellow count badge), approves or rejects with an optional note, and the
   decision is audited. The agent sees the status through the bridge.

## Bridge contract (service role only)

- Create: `ai_create_approval_request(agent, kind, title, details, risk,
  payload, idempotency_key, expires_hours)` — idempotent per key, max 10
  pending and 20/day per agent, payload references only (secret-like keys
  are rejected), expiry 1–168 hours (default 72).
- Status: `ai_approval_status(id)` — pending past expiry reads `expired`.
- Execute gate: before any sensitive action the bridge calls
  `ai_consume_approval(id, agent, kind)` and proceeds **only** if it returns
  `true`. It succeeds exactly once, only while `approved` and unexpired, for
  the same agent and kind. Pending, rejected, expired, consumed, wrong-agent
  and wrong-kind all return `false` and the action stays blocked.
- Authenticated and anon roles cannot create, consume or read status; an
  admin session cannot forge an agent request, and no agent can approve
  itself. Admins only read (RLS `is_admin()`) and decide via
  `ai_decide_approval`, which accepts a pending unexpired request once.

## Negative tests (passed live, rolled back, 2026-12-31)

1. Anon and cafe/supplier sessions: SELECT on `ai_approval_requests` denied;
   create/consume/status RPCs denied; decide/apply-system-skill denied.
2. Admin session: direct INSERT/UPDATE/DELETE on the table denied; create
   RPC denied (cannot impersonate an agent); decide works once, second
   decide raises `already decided`; deciding an expired request raises and
   marks it `expired`.
3. Bridge: duplicate idempotency key returns the same row; key reuse for a
   different agent/kind raises; secret-like payload key raises; 11th pending
   and 21st daily request raise.
4. Consume: pending/rejected/expired/wrong-agent/wrong-kind return `false`;
   approved returns `true` once, second call `false`; audit rows exist for
   requested/decided/consumed.
5. Skills: system skill applies immediately with no approval row; URL as a
   system skill name raises; external skill written as `applied` without an
   approval raises; approving a `skill_install` request moves only that
   agent's `needs_approval` install to `approved`, rejecting to `rejected`.
6. UI: pending badge count, Arabic RTL + mobile layout, approve/reject
   confirmations, realtime arrival of a new request without refresh.

## Risks / open points

- The bridge worker/runbook is updated to create requests and call the
  consume gate before sensitive execution; it must keep doing so — the
  database cannot force an agent to ask.
- Approval proves an admin decided; it does not sandbox what an agent then
  does. Keep payloads reference-only and titles/details honest and specific.
- Expired pending rows are marked on decide/status read, not by a cron;
  the UI shows expiry time so stale requests are visible.
