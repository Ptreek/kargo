-- @mentions + email notification for the AI team channel.
-- Email ONLY to admins (agents have no mailbox; a mention wakes the agent via
-- the existing poll/bridge). Client never sees admin emails: recipient address
-- is resolved server-side from auth.users at send time by ai-notify.
-- Anti-spam: max 5 mentions/message, no self-notify, 10-minute cooldown per
-- (sender, recipient, kind), max 20 emails/day/recipient, opt-out prefs per
-- admin (default on), snippet capped at 200 chars, one email per event.
begin;

create table if not exists public.admin_notify_prefs (
  admin_id uuid primary key references public.profiles(id) on delete cascade,
  dm_email boolean not null default true,
  mention_email boolean not null default true
);
alter table public.admin_notify_prefs enable row level security;

create table if not exists public.ai_notify_outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('dm','mention')),
  sender_admin uuid,
  recipient_admin uuid not null,
  message_ref text not null,
  snippet text not null check (char_length(snippet) <= 200),
  status text not null default 'pending' check (status in ('pending','sent','skipped','failed')),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (kind, message_ref, recipient_admin)
);
alter table public.ai_notify_outbox enable row level security;

create or replace function public.my_notify_prefs()
returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  return coalesce((select jsonb_build_object('dm_email',dm_email,'mention_email',mention_email)
                   from public.admin_notify_prefs where admin_id=auth.uid()),
                  '{"dm_email":true,"mention_email":true}'::jsonb);
end $$;

create or replace function public.set_my_notify_prefs(p_dm_email boolean, p_mention_email boolean)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  insert into public.admin_notify_prefs(admin_id,dm_email,mention_email)
  values (auth.uid(), coalesce(p_dm_email,true), coalesce(p_mention_email,true))
  on conflict (admin_id) do update set
    dm_email=coalesce(p_dm_email, public.admin_notify_prefs.dm_email),
    mention_email=coalesce(p_mention_email, public.admin_notify_prefs.mention_email);
end $$;

create or replace function public.ai_notify_enqueue(
  p_kind text, p_sender uuid, p_recipient uuid, p_ref text, p_body text)
returns void language plpgsql security definer set search_path=public as $$
declare v_pref boolean; v_today int; v_recent int;
begin
  if p_recipient is null or p_recipient = p_sender then return; end if;
  if not exists (select 1 from public.profiles where id=p_recipient and role='admin') then return; end if;
  select case when p_kind='dm' then dm_email else mention_email end into v_pref
    from public.admin_notify_prefs where admin_id=p_recipient;
  if v_pref is false then return; end if;
  select count(*) into v_today from public.ai_notify_outbox
   where recipient_admin=p_recipient and created_at > now() - interval '24 hours'
     and status in ('pending','sent');
  if v_today >= 20 then return; end if;
  select count(*) into v_recent from public.ai_notify_outbox
   where recipient_admin=p_recipient and sender_admin is not distinct from p_sender
     and kind=p_kind and created_at > now() - interval '10 minutes';
  if v_recent > 0 then return; end if;
  insert into public.ai_notify_outbox(kind,sender_admin,recipient_admin,message_ref,snippet)
  values (p_kind,p_sender,p_recipient,p_ref,left(coalesce(p_body,''),200))
  on conflict (kind,message_ref,recipient_admin) do nothing;
end $$;

-- Private admin DM -> email the recipient admin.
create or replace function public.ai_notify_dm_trigger()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  perform public.ai_notify_enqueue('dm', new.sender_admin, new.recipient_admin, new.id::text, new.body);
  return new;
end $$;
drop trigger if exists admin_dm_notify on public.admin_dm_messages;
create trigger admin_dm_notify after insert on public.admin_dm_messages
  for each row execute function public.ai_notify_dm_trigger();

-- @admin:<8-hex-prefix> mention in a team message -> email that admin (max 5).
-- @agent-slug mentions keep the existing wake rotation only, never email.
create or replace function public.ai_notify_mention_trigger()
returns trigger language plpgsql security definer set search_path=public as $$
declare m text; v_recipient uuid; v_count int := 0;
begin
  if new.sender_type <> 'admin' or new.sender_admin is null then return new; end if;
  for m in select distinct lower(x[1]) from regexp_matches(new.body, '@admin:([0-9a-fA-F]{8})', 'g') as x loop
    v_count := v_count + 1;
    if v_count > 5 then exit; end if;
    select id into v_recipient from public.profiles
     where role='admin' and left(id::text,8) = m limit 1;
    if v_recipient is not null then
      perform public.ai_notify_enqueue('mention', new.sender_admin, v_recipient, new.id::text, new.body);
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists ai_messages_mention_notify on public.ai_messages;
create trigger ai_messages_mention_notify after insert on public.ai_messages
  for each row execute function public.ai_notify_mention_trigger();

revoke all on function public.my_notify_prefs() from public, anon;
revoke all on function public.set_my_notify_prefs(boolean,boolean) from public, anon;
revoke all on function public.ai_notify_enqueue(text,uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.ai_notify_dm_trigger() from public, anon, authenticated;
revoke all on function public.ai_notify_mention_trigger() from public, anon, authenticated;
grant execute on function public.my_notify_prefs() to authenticated;
grant execute on function public.set_my_notify_prefs(boolean,boolean) to authenticated;
commit;
