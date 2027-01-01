-- WhatsApp-style profile fields for the AI team channel.
-- Admins edit only their own row via RPC; agents' current work is admin/service updated.
begin;
alter table public.profiles
  add column if not exists title text,
  add column if not exists status_text text,
  add column if not exists current_task text,
  add column if not exists about text,
  add column if not exists skills jsonb not null default '[]'::jsonb;
alter table public.ai_agents
  add column if not exists current_task text;
create or replace function public.set_my_admin_profile_fields(
  p_title text, p_status_text text, p_current_task text, p_about text, p_skills jsonb)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_skills is not null and (jsonb_typeof(p_skills) <> 'array' or jsonb_array_length(p_skills) > 20) then
    raise exception 'skills must be an array of at most 20 items';
  end if;
  update public.profiles set
    title=left(nullif(trim(p_title),''),80),
    status_text=left(nullif(trim(p_status_text),''),80),
    current_task=left(nullif(trim(p_current_task),''),180),
    about=left(nullif(trim(p_about),''),300),
    skills=coalesce(p_skills,'[]'::jsonb)
  where id=auth.uid();
end $$;
revoke all on function public.set_my_admin_profile_fields(text,text,text,text,jsonb) from public, anon;
grant execute on function public.set_my_admin_profile_fields(text,text,text,text,jsonb) to authenticated;
commit;
