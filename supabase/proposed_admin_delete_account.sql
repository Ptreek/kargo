-- PROPOSED, NOT APPLIED LIVE. Apply only with Youssef's explicit approval.
-- Admin account deletion with self/last-admin protection and audit.
-- Accounts with order history are refused (orders FK has no cascade),
-- so business records are never silently destroyed.
create or replace function public.admin_delete_account(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare prev record; admin_count integer; order_count integer;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  if p_user is null then raise exception 'missing user'; end if;
  if p_user = auth.uid() then
    raise exception 'you cannot delete your own account';
  end if;
  perform pg_advisory_xact_lock(hashtext('kargo:admin_delete_account'));
  select p.role, p.org_name, u.email into prev
    from profiles p join auth.users u on u.id = p.id
   where p.id = p_user for update of p;
  if not found then raise exception 'profile not found'; end if;
  if prev.role = 'admin' then
    select count(*) into admin_count from profiles where role = 'admin';
    if admin_count <= 1 then
      raise exception 'cannot delete the last admin';
    end if;
  end if;
  select count(*) into order_count from orders
   where cafe_id = p_user or merchant_id = p_user;
  if order_count > 0 then
    raise exception 'account has % order(s); deletion refused to protect records', order_count;
  end if;
  if exists (select 1 from waste_logs where cafe_id = p_user) then
    raise exception 'account has waste_logs records; deletion refused';
  end if;
  if exists (select 1 from wallet_transactions where establishment_id = p_user) then
    raise exception 'account has wallet_transactions records; deletion refused';
  end if;
  perform write_audit('account_delete', 'profile', p_user::text,
    jsonb_build_object('role', prev.role, 'org_name', prev.org_name,
                       'email', prev.email));
  delete from auth.users where id = p_user;
end $$;

revoke all on function public.admin_delete_account(uuid) from public, anon;
grant execute on function public.admin_delete_account(uuid) to authenticated;
