# Public plan reading — approval needed (NOT applied)

Problem: admin edits `subscription_plans`, but landing/pricing for
signed-out visitors cannot read them: RLS policy `plans_select` is
`to authenticated` and anon grants were revoked. Authenticated pages
(cafe/merchant/admin/login session) now read live plans via
`kargoLoadPlans()` in ui.js; public pages attempt anon read and fall
back to the static KARGO_PLAN until this is approved.

Proposed migration `kargo_public_plans_read` (separate explicit
approval from Youssef required — RLS widening):
- `grant select on subscription_plans to anon;`
- policy `plans_select_public` for select to anon using (is_active);
- No insert/update/delete for anon; subscriptions stay private.
- Rollback: drop policy + revoke select from anon.
- Verify: anon REST select returns trial/pro only, anon update fails,
  row counts unchanged, security advisors reviewed.
SQL prepared in `supabase/proposed_public_plans.sql`.
