-- Show each admin's display name above their messages inside the
-- admin-only Kargo team channel. Names stay internal: ai_messages RLS
-- remains admin-only SELECT; no anon/public policy or grant is added.
-- Hardened: the name is always written server-side from the sender's own
-- profile/account metadata (client-supplied values are overwritten), and
-- the trigger function is not executable by anon/authenticated.

begin;

alter table public.profiles
  add column if not exists display_name text
  check (display_name is null or char_length(btrim(display_name)) between 1 and 60);

alter table public.ai_messages
  add column if not exists sender_admin_name text
  check (sender_admin_name is null or char_length(btrim(sender_admin_name)) between 1 and 60);

create or replace function public.ai_fill_sender_admin_name()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.sender_type = 'admin' then
    select left(btrim(coalesce(
             nullif(btrim(p.display_name), ''),
             nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
             nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
             nullif(btrim(u.raw_user_meta_data ->> 'display_name'), '')
           )), 60)
      into new.sender_admin_name
      from public.profiles p
      left join auth.users u on u.id = p.id
     where p.id = new.sender_admin;
  else
    new.sender_admin_name := null;
  end if;
  return new;
end;
$$;

revoke all on function public.ai_fill_sender_admin_name() from public, anon, authenticated;

drop trigger if exists ai_messages_fill_sender_admin_name on public.ai_messages;
create trigger ai_messages_fill_sender_admin_name
before insert on public.ai_messages
for each row execute function public.ai_fill_sender_admin_name();

-- One-time backfill for existing admin messages (internal channel only).
update public.ai_messages m
   set sender_admin_name = left(btrim(coalesce(
         nullif(btrim(p.display_name), ''),
         nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
         nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
         nullif(btrim(u.raw_user_meta_data ->> 'display_name'), '')
       )), 60)
  from public.profiles p
  left join auth.users u on u.id = p.id
 where m.sender_type = 'admin'
   and m.sender_admin = p.id
   and m.sender_admin_name is null;

commit;
