-- Apply once in production. Allow admin profile avatar SVG only from
-- https://kargo.software/avatars/ (same domain), in addition to the
-- existing https png/jpg/webp URLs. No other SVG host/path is accepted.
-- No anon/public policy or grant is added.

begin;

-- Replace any existing CHECK constraint on profiles.avatar_url.
do $$
declare
  c record;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.profiles'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) like '%avatar_url%'
  loop
    execute format('alter table public.profiles drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.profiles
  add constraint profiles_avatar_url_check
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

commit;
