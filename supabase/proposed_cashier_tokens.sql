-- =====================================================================
-- APPLIED TO LIVE 2026-12-17 (migration kargo_cashier_sync_tokens)
-- after Youssef's explicit approval. Kept as the canonical record;
-- pgcrypto lives in the extensions schema on Supabase, so its calls
-- are schema-qualified (the functions pin search_path = public).
-- =====================================================================
-- Problem: cashier_sync.py currently needs the Supabase service_role key
-- on the cashier machine. That key bypasses RLS for the WHOLE project, so
-- a leaked cashier .env compromises every cafe/merchant, not just one.
--
-- Design: a per-cafe sync token.
--   * The cafe (or admin) rotates a token from the dashboard; the plain
--     token is shown ONCE and only its SHA-256 hash is stored.
--   * The cashier machine then uses the public anon key + its cafe token.
--   * Two SECURITY DEFINER RPCs validate the token server-side and scope
--     everything to that one cafe: sync_menu (read own menu+recipes) and
--     apply_consumption_token (write own consumption via the existing
--     apply_consumption, which stays service_role-only for direct calls).
--   * Revoking/rotating a token cuts off that machine instantly without
--     touching any other cafe or the project keys.
--
-- cashier_sync.py supports this opt-in via KARGO_SYNC_TOKEN +
-- SUPABASE_ANON_KEY; cashiers without a token keep using the
-- service-key path until they are migrated.
--
-- Rollback: drop the two RPCs and the table; cashiers fall back to the
-- service key. No existing table/policy/function is changed.
-- =====================================================================

create extension if not exists pgcrypto;

create table if not exists public.cafe_sync_tokens (
  cafe_id      uuid primary key references public.profiles(id) on delete cascade,
  token_hash   text not null,               -- sha256 hex of the plain token
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz,
  sync_calls integer not null default 0,
  sync_window_start timestamptz
);
alter table public.cafe_sync_tokens enable row level security;
-- No policies on purpose: nobody reads/writes this table directly.
revoke all on public.cafe_sync_tokens from public, anon, authenticated;

-- Rotate (or create) the caller's own cafe token. Admins may rotate any
-- cafe's token by passing p_cafe. Returns the plain token ONCE.
create or replace function public.rotate_sync_token(p_cafe uuid default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  target uuid := coalesce(p_cafe, auth.uid());
  plain  text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if target <> auth.uid() and not public.is_admin() then
    raise exception 'admins only';
  end if;
  if not exists (select 1 from profiles where id = target and role = 'cafe') then
    raise exception 'cafe not found';
  end if;
  plain := 'kargo_sync_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into cafe_sync_tokens(cafe_id, token_hash, created_at, last_used_at, revoked_at)
  values (target, encode(extensions.digest(plain, 'sha256'), 'hex'), now(), null, null)
  on conflict (cafe_id) do update
    set token_hash = excluded.token_hash, created_at = now(),
        last_used_at = null, revoked_at = null;
  return plain;
end $$;
revoke all on function public.rotate_sync_token(uuid) from public, anon;
grant execute on function public.rotate_sync_token(uuid) to authenticated;

-- Revoke the caller's own token (admins: any cafe). Immediate cut-off.
create or replace function public.revoke_sync_token(p_cafe uuid default null)
returns void
language plpgsql security definer set search_path = public as $$
declare target uuid := coalesce(p_cafe, auth.uid());
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if target <> auth.uid() and not public.is_admin() then
    raise exception 'admins only';
  end if;
  update cafe_sync_tokens set revoked_at = now() where cafe_id = target;
end $$;
revoke all on function public.revoke_sync_token(uuid) from public, anon;
grant execute on function public.revoke_sync_token(uuid) to authenticated;

-- Shared validation: resolve a plain token to its cafe or raise.
-- (Not granted to anyone; only the two RPCs below call it internally.)
create or replace function public.cafe_for_sync_token(p_token text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if p_token is null or length(p_token) < 20 then
    raise exception 'invalid sync token';
  end if;
  select cafe_id into cid from cafe_sync_tokens
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and revoked_at is null;
  if cid is null then raise exception 'invalid sync token'; end if;
  update cafe_sync_tokens set last_used_at = now() where cafe_id = cid;
  return cid;
end $$;
revoke all on function public.cafe_for_sync_token(text)
  from public, anon, authenticated;

-- Cashier read path: own menu + recipes only.
create or replace function public.sync_menu(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare cid uuid := public.cafe_for_sync_token(p_token);
begin
  return jsonb_build_object(
    'cafe_id', cid,
    'menu', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'item_name', m.item_name,
               'ingredients', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'material_id', ri.material_id,
                          'quantity', ri.quantity))
                   from recipe_ingredients ri where ri.menu_item_id = m.id),
                 '[]'::jsonb)))
        from menu_items m where m.cafe_id = cid), '[]'::jsonb));
end $$;
revoke all on function public.sync_menu(text) from public;
grant execute on function public.sync_menu(text) to anon, authenticated;

-- Cashier write path with caps (31-day window, 500 lines, 10000/material/day, 120 calls/hour/cafe).
alter table public.cafe_sync_tokens
  add column if not exists sync_calls integer not null default 0,
  add column if not exists sync_window_start timestamptz;

create or replace function public.apply_consumption_token(p_token text, p_day date, p_used jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  cid uuid := public.cafe_for_sync_token(p_token);
  tok record;
  line record;
begin
  if p_day is null or p_day > current_date or p_day < current_date - 31 then
    raise exception 'date outside allowed window';
  end if;
  if jsonb_typeof(p_used) <> 'array' or jsonb_array_length(p_used) > 500 then
    raise exception 'invalid usage payload';
  end if;
  if exists (select 1 from jsonb_array_elements(p_used) e
             where coalesce(e->>'material_id','') !~ '^[0-9a-fA-F-]{36}$'
                or coalesce(e->>'quantity','') !~ '^[0-9]+(\.[0-9]+)?$') then
    raise exception 'invalid usage payload';
  end if;
  for line in
    select (e->>'material_id')::uuid as pid,
           sum((e->>'quantity')::numeric) as qty
    from jsonb_array_elements(p_used) e
    group by 1
  loop
    if line.qty > 10000 then
      raise exception 'quantity exceeds daily cap';
    end if;
  end loop;
  select * into tok from cafe_sync_tokens where cafe_id = cid for update;
  if tok.sync_window_start is null or tok.sync_window_start < now() - interval '1 hour' then
    update cafe_sync_tokens
       set sync_calls = 1, sync_window_start = now()
     where cafe_id = cid;
  elsif tok.sync_calls >= 120 then
    raise exception 'sync rate limit exceeded';
  else
    update cafe_sync_tokens set sync_calls = sync_calls + 1 where cafe_id = cid;
  end if;
  return public.apply_consumption(cid, p_day, p_used);
end $function$;

revoke all on function public.apply_consumption_token(text, date, jsonb) from public;
grant execute on function public.apply_consumption_token(text, date, jsonb) to anon, authenticated;

-- Notes:
--  * The token travels in the RPC body over TLS and is hashed at rest;
--    treat the cashier .env as a secret anyway (it is one cafe's secret,
--    not the whole project's).
--  * apply_consumption_token is rate-limited in-database (120/hour/cafe);
--    consider edge limits for sync_menu if token guessing ever becomes a concern (192-bit tokens make
--    guessing infeasible; this is about abuse noise, not secrecy).
--  * After applying: rotate a token per cafe, set KARGO_SYNC_TOKEN +
--    SUPABASE_ANON_KEY on each cashier, verify a sync, then remove
--    SUPABASE_SERVICE_KEY from cashier machines entirely.
