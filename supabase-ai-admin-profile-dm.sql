-- Apply once in production. Admin profile (display name + avatar) and
-- private admin-to-admin DM inside the Kargo team channel.
-- Reviewed against current schema: public.ai_messages (admin-only SELECT via
-- public.is_admin(), writes only through RPCs), public.profiles
-- (display_name added 2027-01-01; sender_admin_name snapshot on ai_messages).
-- Safety: no anon/public policy or grant anywhere below. DM rows are visible
-- ONLY to the two participant admins. All writes go through admin-checked
-- SECURITY DEFINER RPCs; clients get SELECT only, so nobody can forge a
-- sender, read another pair's DM, or message a non-admin.

begin;

-- 1) Profile avatar (display_name already exists).
alter table public.profiles
  add column if not exists avatar_url text
  check (avatar_url is null or (
    char_length(avatar_url) <= 500
    and avatar_url ~ '^(https://kargo\.software/avatars/[A-Za-z0-9._-]+\.svg(\?v=[0-9]+)?|https://[A-Za-z0-9.-]+/[A-Za-z0-9._~%/-]+\.(png|jpe?g|webp)(\?[A-Za-z0-9=&_-]+)?)$'
  ));

-- Each admin sets ONLY their own display name / avatar.
create or replace function public.set_my_admin_profile(p_display_name text, p_avatar_url text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid := auth.uid();
  v_name text := btrim(coalesce(p_display_name,''));
  v_avatar text := nullif(btrim(coalesce(p_avatar_url,'')),'');
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  if char_length(v_name) < 1 or char_length(v_name) > 60 then
    raise exception 'display name must be 1-60 chars';
  end if;
  if v_avatar is not null and (
       char_length(v_avatar) > 500
       or v_avatar !~ '^(https://kargo\.software/avatars/[A-Za-z0-9._-]+\.svg(\?v=[0-9]+)?|https://[A-Za-z0-9.-]+/[A-Za-z0-9._~%/-]+\.(png|jpe?g|webp)(\?[A-Za-z0-9=&_-]+)?)$') then
    raise exception 'avatar must be an https png/jpg/webp URL, or an svg from kargo.software/avatars/';
  end if;
  update public.profiles
     set display_name = v_name, avatar_url = v_avatar
   where id = v_admin;
  if not found then raise exception 'profile not found'; end if;
  return jsonb_build_object('display_name', v_name, 'avatar_url', v_avatar);
end;
$$;
revoke all on function public.set_my_admin_profile(text,text) from public, anon;
grant execute on function public.set_my_admin_profile(text,text) to authenticated;

-- 2) Private admin-to-admin messages, separate from ai_messages (group/agents).
create table if not exists public.admin_dm_messages (
  id uuid primary key default gen_random_uuid(),
  sender_admin uuid not null references public.profiles(id),
  recipient_admin uuid not null references public.profiles(id),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 100),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (sender_admin <> recipient_admin)
);
create index if not exists admin_dm_pair_idx
  on public.admin_dm_messages(sender_admin, recipient_admin, created_at desc);
create index if not exists admin_dm_recipient_idx
  on public.admin_dm_messages(recipient_admin, created_at desc);

alter table public.admin_dm_messages enable row level security;
revoke all on public.admin_dm_messages from anon, authenticated;
grant select on public.admin_dm_messages to authenticated;

-- Participants only, and only while both sides are still admins.
drop policy if exists admin_dm_participants_select on public.admin_dm_messages;
create policy admin_dm_participants_select on public.admin_dm_messages
  for select to authenticated
  using (
    public.is_admin()
    and auth.uid() in (sender_admin, recipient_admin)
  );
-- Deliberately no INSERT/UPDATE/DELETE policy: writes via RPCs below only.

create or replace function public.admin_dm_send(p_recipient uuid, p_body text, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid := auth.uid();
  v_body text := btrim(coalesce(p_body,''));
  v_existing public.admin_dm_messages%rowtype;
  v_msg public.admin_dm_messages%rowtype;
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  if p_recipient is null or p_recipient = v_admin then raise exception 'invalid recipient'; end if;
  if not exists (select 1 from public.profiles where id = p_recipient and role = 'admin') then
    raise exception 'recipient is not an admin';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then
    raise exception 'message must be 1-2000 chars';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then
    raise exception 'invalid idempotency key';
  end if;

  select * into v_existing from public.admin_dm_messages
   where idempotency_key = p_idempotency_key and sender_admin = v_admin;
  if found then
    return jsonb_build_object('id', v_existing.id, 'duplicate', true);
  end if;

  -- Same ceiling as the team channel: 200 admin messages per hour.
  if (select count(*) from public.admin_dm_messages
       where sender_admin = v_admin and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'rate limit: 200 messages per hour';
  end if;

  insert into public.admin_dm_messages(sender_admin, recipient_admin, body, idempotency_key)
  values (v_admin, p_recipient, v_body, p_idempotency_key)
  returning * into v_msg;
  return jsonb_build_object('id', v_msg.id, 'duplicate', false);
end;
$$;
revoke all on function public.admin_dm_send(uuid,text,text) from public, anon;
grant execute on function public.admin_dm_send(uuid,text,text) to authenticated;

create or replace function public.admin_dm_mark_read(p_peer uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid := auth.uid();
  v_count int;
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  update public.admin_dm_messages
     set read_at = now()
   where sender_admin = p_peer and recipient_admin = v_admin and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.admin_dm_mark_read(uuid) from public, anon;
grant execute on function public.admin_dm_mark_read(uuid) to authenticated;

-- Realtime for DM (RLS still applies to subscribers).
do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname='supabase_realtime' and schemaname='public'
                    and tablename='admin_dm_messages') then
    alter publication supabase_realtime add table public.admin_dm_messages;
  end if;
end $$;

commit;

-- Negative tests to run AFTER apply (expect denials):
-- 1. anon select on admin_dm_messages            -> permission denied / 401
-- 2. cafe/supplier select                         -> 0 rows
-- 3. admin C (not a participant) select DM A<->B  -> 0 rows
-- 4. admin direct insert into admin_dm_messages   -> permission denied
-- 5. admin_dm_send to a non-admin / to self       -> exception
-- 6. set_my_admin_profile as cafe/guest           -> 'admin only'
-- 7. set_my_admin_profile cannot touch another profile (auth.uid() only)
