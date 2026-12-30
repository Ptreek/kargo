-- PROPOSED migration: required user phone, admin-visible only.
-- NOT applied to production. Apply only after explicit owner approval,
-- before publishing the matching frontend/support-chat changes.
-- Safe to re-run. No unique constraint: a team may share an operations number.

alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists phone_updated_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint
                  where conname = 'profiles_phone_egyptian_mobile'
                    and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_phone_egyptian_mobile
      check (phone is null or phone ~ '^\+201[0125][0-9]{8}$');
  end if;
end $$;

create or replace function public.normalize_egyptian_phone(p_phone text)
returns text language plpgsql immutable set search_path = public as $$
declare v text;
begin
  v := regexp_replace(coalesce(p_phone, ''), '[\s().-]', '', 'g');
  v := translate(v, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  if v like '0020%' then v := '+20' || substr(v, 5);
  elsif v ~ '^01[0125][0-9]{8}$' then v := '+20' || substr(v, 2);
  elsif v ~ '^201[0125][0-9]{8}$' then v := '+' || v;
  end if;
  return case when v ~ '^\+201[0125][0-9]{8}$' then v else null end;
end $$;
revoke all on function public.normalize_egyptian_phone(text) from public, anon;
grant execute on function public.normalize_egyptian_phone(text) to authenticated;

create or replace function public.set_my_phone(p_phone text)
returns text language plpgsql security definer set search_path = public as $$
declare v text := public.normalize_egyptian_phone(p_phone);
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  if v is null then raise exception 'invalid Egyptian mobile number'; end if;
  update public.profiles set phone = v, phone_updated_at = now()
   where id = auth.uid();
  if not found then raise exception 'profile not found'; end if;
  return v;
end $$;
revoke all on function public.set_my_phone(text) from public, anon;
grant execute on function public.set_my_phone(text) to authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role','cafe');
        v_phone text := public.normalize_egyptian_phone(new.raw_user_meta_data->>'phone');
begin
  if r not in ('cafe','merchant') then r := 'cafe'; end if;
  insert into public.profiles(id, role, org_name, phone, phone_updated_at)
    values (new.id, r, left(coalesce(new.raw_user_meta_data->>'org_name',''),100),
            v_phone, case when v_phone is null then null else now() end)
  on conflict do nothing;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Return type changes, so replace is not enough.
drop function if exists public.admin_list_profiles();
create function public.admin_list_profiles()
returns table(id uuid, email text, role text, org_name text,
              phone text, phone_updated_at timestamptz,
              created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  return query
    select p.id, u.email::text, p.role, p.org_name, p.phone,
           p.phone_updated_at, p.created_at
      from public.profiles p join auth.users u on u.id = p.id
     order by p.created_at nulls last, p.id;
end $$;
revoke all on function public.admin_list_profiles() from public, anon;
grant execute on function public.admin_list_profiles() to authenticated;

-- Privacy invariant (unchanged): profiles SELECT is own-row-or-admin.
-- Do not add phone to any public/catalog/cafe/supplier view or query.
