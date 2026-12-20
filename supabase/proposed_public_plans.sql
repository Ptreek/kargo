-- PROPOSED, NOT APPLIED. Needs Youssef explicit approval (RLS widening).
-- Lets signed-out landing visitors read active subscription plans so
-- admin plan edits reflect on pricing. Read-only, active rows only.
grant select on subscription_plans to anon;
drop policy if exists plans_select_public on subscription_plans;
create policy plans_select_public on subscription_plans
  for select to anon using (is_active);
-- Rollback:
-- drop policy if exists plans_select_public on subscription_plans;
-- revoke select on subscription_plans from anon;
