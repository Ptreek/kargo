# Public plan reading — APPLIED LIVE 2026-12-20

Problem: admin edits `subscription_plans`, but landing/pricing for
signed-out visitors cannot read them: RLS policy `plans_select` is
`to authenticated` and anon grants were revoked. Authenticated pages
(cafe/merchant/admin/login session) now read live plans via
`kargoLoadPlans()` in ui.js; public pages attempt anon read and fall
back to the static KARGO_PLAN now that this is applied.

Migration `kargo_public_plans_read` (20261220010851), applied at
Youssef explicit approval:
- `grant select on subscription_plans to anon;`
- policy `plans_select_public` for select to anon using (is_active);
- No insert/update/delete for anon; subscriptions stay private.
- Rollback: drop policy + revoke select from anon.
- Verify: anon REST select returns trial/pro only, anon update fails,
  row counts unchanged, security advisors reviewed.
SQL prepared in `supabase/proposed_public_plans.sql`.
