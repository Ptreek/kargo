-- PROPOSED migration: remove the ambiguous 2-arg place_order wrapper.
-- NOT applied to production. Apply ONLY after explicit approval from
-- Youssef AND miles, as its own transaction (this file), never by
-- re-running all of schema.sql against production.
--
-- Problem: two overloads share the leading parameter names:
--   place_order(p_merchant uuid, p_items jsonb)                        (wrapper)
--   place_order(p_merchant uuid, p_items jsonb,
--               p_idempotency_key uuid default null)                   (gated)
-- A PostgREST named-parameter RPC supplying only {p_merchant, p_items}
-- matches both, so PostgREST cannot choose and returns PGRST203
-- (ambiguous function) instead of calling the gated 3-arg function with
-- its default key. The wrapper adds no behaviour of its own (it forwards
-- with a null key) and no client calls it: checkout uses place_orders,
-- and a repo-wide search finds no 2-arg caller. Removing it makes the
-- 2-parameter named call resolve unambiguously to the gated function,
-- which then raises the Coming soon gate error while ordering is off.
--
-- Safety: revokes EXECUTE from every client role first (so the wrapper
-- is uncallable even if the drop below is skipped), then drops only
-- that one overload. The gated 3-arg place_order and place_orders,
-- their grants, RLS, and all data are untouched. Idempotent: safe to
-- run where the wrapper is already gone.
-- Rollback (only if a real 2-arg caller is discovered): recreate the
-- wrapper exactly as in git history before this change and re-grant
-- execute to authenticated -- accepting the ambiguity returns.

begin;

do $$ begin
  if to_regprocedure('public.place_order(uuid,jsonb)') is not null then
    revoke all on function public.place_order(uuid, jsonb)
      from public, anon, authenticated, service_role;
  end if;
end $$;

drop function if exists public.place_order(uuid, jsonb);

-- Post-conditions, checked inside the same transaction: the wrapper is
-- gone and both gated entry points still exist. Any failure rolls the
-- whole migration back.
do $$ begin
  if to_regprocedure('public.place_order(uuid,jsonb)') is not null then
    raise exception '2-arg place_order wrapper still exists';
  end if;
  if to_regprocedure('public.place_order(uuid,jsonb,uuid)') is null then
    raise exception 'gated 3-arg place_order missing';
  end if;
  if to_regprocedure('public.place_orders(jsonb,uuid)') is null then
    raise exception 'place_orders missing';
  end if;
end $$;

commit;
