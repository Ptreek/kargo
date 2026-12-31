-- Kargo canonical schema (v3). Run in Supabase > SQL Editor.
--
-- This is the ONLY schema file. supabase/schema.sql is a deprecated stub that
-- refuses to run. Safe to re-run on an existing project, with two caveats:
--   * Back up first. Legacy recipe/inventory rows that reference the old
--     raw_materials table (instead of products) are removed when the foreign
--     keys are retargeted below, because they cannot be mapped to a product.
--   * Wallet TABLES are intentionally not dropped here (that would destroy
--     balances). The wallet FUNCTIONS are dropped and table access is revoked;
--     drop the tables manually once you have confirmed nothing needs them.
--
-- Canonical data model: a "material" a cafe consumes IS a supplier product.
-- recipe_ingredients.material_id, inventory_logs.material_id and
-- cafe_stock.product_id all reference products(id). raw_materials is legacy
-- and no longer used by the app.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null check (role in ('cafe','merchant','admin')),
  org_name text not null default '' check (char_length(org_name) <= 100),
  phone text check (phone is null or phone ~ '^\+201[0125][0-9]{8}$'),
  phone_updated_at timestamptz,
  created_at timestamptz default now()
);
-- Safe additive rollout for existing projects. No unique constraint: a team
-- may legitimately share one operations number.
alter table profiles add column if not exists phone text;
alter table profiles add column if not exists phone_updated_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint
                  where conname = 'profiles_phone_egyptian_mobile'
                    and conrelid = 'public.profiles'::regclass) then
    alter table profiles add constraint profiles_phone_egyptian_mobile
      check (phone is null or phone ~ '^\+201[0125][0-9]{8}$');
  end if;
end $$;

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null default auth.uid() references auth.users on delete cascade,
  sku text not null check (sku ~ '^[A-Z0-9_-]{1,20}$'),
  name_ar text not null check (char_length(name_ar) between 1 and 80),
  name_en text not null check (char_length(name_en) between 1 and 80),
  stock integer not null default 0 check (stock >= 0),
  cost  numeric(12,2) not null check (cost >= 0),
  price numeric(12,2) not null check (price >= cost),
  unit text not null default 'piece' check (unit in ('kg','liter','piece','box','pack')),
  created_at timestamptz default now(),
  unique (merchant_id, sku)
);

-- An older prototype had a different `orders` table; keep it renamed, not dropped.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='supplier_id')
     and to_regclass('public.orders_legacy') is null then
    alter table public.orders rename to orders_legacy;
  end if;
end $$;

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  code_no bigint generated always as identity,
  merchant_id uuid not null references auth.users,
  cafe_id uuid not null default auth.uid() references auth.users,
  client_name text not null check (char_length(client_name) <= 100),
  items text not null check (char_length(items) <= 300),
  value numeric(12,2) not null check (value >= 0),
  status text not null default 'New' check (status in ('New','Preparing','Shipped','Delivered','Cancelled')),
  idempotency_key uuid,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  created_at timestamptz default now()
);
alter table orders add column if not exists idempotency_key uuid;
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check
  check (status in ('New','Preparing','Shipped','Delivered','Cancelled'));
create unique index if not exists idx_orders_idempotency
  on orders(cafe_id, merchant_id, idempotency_key) where idempotency_key is not null;

create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders on delete cascade,
  product_id uuid not null references products,
  qty integer not null check (qty > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),  -- price snapshot at order time
  created_at timestamptz default now(),
  unique (order_id, product_id)
);

create table if not exists menu_items (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null default auth.uid() references auth.users on delete cascade,
  item_name varchar not null check (char_length(item_name) between 1 and 80),
  created_at timestamptz default now()
);

create table if not exists recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid not null references menu_items on delete cascade,
  material_id  uuid not null references products on delete cascade,
  quantity numeric not null check (quantity > 0)
);

create table if not exists inventory_logs (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references auth.users on delete cascade,
  material_id uuid not null references products on delete cascade,
  log_date date not null,
  consumed_quantity  numeric not null default 0 check (consumed_quantity >= 0),
  predicted_quantity numeric not null default 0 check (predicted_quantity >= 0),
  applied_delta numeric not null default 0,
  created_at timestamptz default now(),
  unique (cafe_id, material_id, log_date)
);

alter table products add column if not exists unit text not null default 'piece';
do $$ begin
  if not exists (select 1 from pg_constraint where conname='products_unit_check') then
    alter table products add constraint products_unit_check check (unit in ('kg','liter','piece','box','pack'));
  end if;
end $$;
alter table recipe_ingredients add column if not exists unit text not null default 'piece';
do $$ begin
  if not exists (select 1 from pg_constraint where conname='recipe_unit_check') then
    alter table recipe_ingredients add constraint recipe_unit_check check (unit in ('kg','liter','piece','box','pack'));
  end if;
  if not exists (select 1 from pg_constraint where conname='recipe_qty_sane') then
    alter table recipe_ingredients add constraint recipe_qty_sane check (quantity > 0 and quantity <= 100000);
  end if;
end $$;

create table if not exists cafe_stock (
  cafe_id uuid not null references auth.users on delete cascade,
  product_id uuid not null references products on delete cascade,
  on_hand numeric not null default 0 check (on_hand >= 0),
  updated_at timestamptz default now(),
  primary key (cafe_id, product_id)
);

-- Legacy only; the app no longer reads or writes this table.
create table if not exists raw_materials (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid references auth.users on delete set null,
  name varchar not null,
  unit varchar not null check (unit in ('liter','kg','piece','box')),
  price numeric not null,
  created_at timestamptz default now()
);


-- Supplier ordering gate. The flag is seeded false here, before the gated
-- order functions are (re)defined later in this file, so a single run of
-- this schema never leaves a window where ordering is open by default.
-- RLS is on with no authenticated policies: only service-role / SQL-editor
-- access can read or flip the flag, and every flip is audited below.
create table if not exists app_settings (
  key text primary key,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table app_settings enable row level security;
insert into app_settings(key, enabled)
values ('supplier_ordering_enabled', false)
on conflict (key) do nothing;

create table if not exists app_settings_audit (
  id bigint generated always as identity primary key,
  key text not null,
  old_enabled boolean,
  new_enabled boolean not null,
  changed_by text not null,
  changed_at timestamptz not null default now()
);
alter table app_settings_audit enable row level security;

-- Retarget legacy foreign keys that pointed at raw_materials to products.
-- Rows that reference a raw material with no matching product cannot be
-- mapped and are deleted (back up before running on a live project).
do $$
declare r record;
begin
  for r in select * from (values
      ('recipe_ingredients','material_id'),
      ('inventory_logs','material_id')) v(t,c)
  loop
    if exists (select 1 from pg_constraint
               where conrelid = ('public.'||r.t)::regclass and contype = 'f'
                 and confrelid = 'public.raw_materials'::regclass) then
      execute format('delete from public.%I x where not exists (select 1 from public.products p where p.id = x.%I)', r.t, r.c);
      execute format('alter table public.%I drop constraint %I', r.t,
        (select conname from pg_constraint
          where conrelid = ('public.'||r.t)::regclass and contype = 'f'
            and confrelid = 'public.raw_materials'::regclass limit 1));
      execute format('alter table public.%I add constraint %I foreign key (%I) references public.products(id) on delete cascade',
                     r.t, r.t||'_'||r.c||'_fkey', r.c);
    end if;
  end loop;
end $$;

-- One menu item per (cafe, name), case/space-insensitive: the cashier sync
-- matches sales to recipes by name, so duplicates could send consumption to
-- the wrong recipe. Merge existing duplicates first: recipes move to the
-- kept item (the recipe dedupe below then sums any collisions).
do $$ begin
  with dup as (
    select cafe_id, lower(btrim(item_name)) as k,
           min(id::text)::uuid as keep_id
    from menu_items group by cafe_id, lower(btrim(item_name)) having count(*) > 1
  ), moved as (
    update recipe_ingredients ri set menu_item_id = dup.keep_id
    from menu_items m join dup
      on dup.cafe_id = m.cafe_id and dup.k = lower(btrim(m.item_name))
    where ri.menu_item_id = m.id and m.id <> dup.keep_id
    returning ri.id
  )
  delete from menu_items m using dup
   where dup.cafe_id = m.cafe_id and dup.k = lower(btrim(m.item_name))
     and m.id <> dup.keep_id;
end $$;
create unique index if not exists idx_menu_items_name_unique
  on menu_items(cafe_id, lower(btrim(item_name)));

-- One row per (menu item, product); merge duplicates by summing quantities.
do $$ begin
  if not exists (select 1 from pg_indexes where schemaname='public' and indexname='idx_recipe_unique') then
    with dup as (
      select menu_item_id, material_id, sum(quantity) as q, min(id::text)::uuid as keep_id
      from recipe_ingredients group by menu_item_id, material_id having count(*) > 1
    ), upd as (
      update recipe_ingredients ri set quantity = dup.q from dup where ri.id = dup.keep_id returning ri.id
    )
    delete from recipe_ingredients ri using dup
     where ri.menu_item_id = dup.menu_item_id and ri.material_id = dup.material_id and ri.id <> dup.keep_id;
    create unique index idx_recipe_unique on recipe_ingredients(menu_item_id, material_id);
  end if;
end $$;

create index if not exists idx_orders_merchant   on orders(merchant_id);
create index if not exists idx_orders_cafe       on orders(cafe_id);
create index if not exists idx_order_items_order on order_items(order_id);
create index if not exists idx_order_items_prod  on order_items(product_id);
create index if not exists idx_menu_items_cafe   on menu_items(cafe_id);
create index if not exists idx_recipe_menu_item  on recipe_ingredients(menu_item_id);
create index if not exists idx_recipe_material   on recipe_ingredients(material_id);
create index if not exists idx_inv_logs_cafe_day on inventory_logs(cafe_id, log_date);
create index if not exists idx_cafe_stock_cafe   on cafe_stock(cafe_id);

-- ---------------------------------------------------------------- helpers
create or replace function my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where profiles.id = auth.uid();
$$;
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where profiles.id = auth.uid() and role = 'admin');
$$;
revoke all on function my_role(), is_admin() from public, anon;

-- Reads the ordering flag despite RLS (security definer, pinned
-- search_path). Not executable by authenticated/anon, so it cannot be
-- called directly to probe or flip state; place_order() runs as the
-- function owner and can call it internally. Missing row = disabled.
create or replace function supplier_ordering_enabled() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select enabled from app_settings
      where key = 'supplier_ordering_enabled'),
    false);
$$;
create or replace function assert_supplier_ordering_enabled() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not supplier_ordering_enabled() then
    raise exception 'طلبات الموردين قريبًا / Supplier ordering is coming soon'
      using errcode = 'KARGO';
  end if;
end $$;
revoke all on function supplier_ordering_enabled(),
  assert_supplier_ordering_enabled() from public, anon, authenticated;

create or replace function audit_app_settings_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into app_settings_audit(key, old_enabled, new_enabled, changed_by)
  values (new.key,
          case when tg_op = 'UPDATE' then old.enabled end,
          new.enabled,
          coalesce(auth.uid()::text, current_user));
  new.updated_at := now();
  return new;
end $$;
revoke all on function audit_app_settings_change()
  from public, anon, authenticated;
drop trigger if exists app_settings_audit_trigger on app_settings;
create trigger app_settings_audit_trigger
  before insert or update on app_settings
  for each row execute function audit_app_settings_change();

grant execute on function my_role(), is_admin() to authenticated;

-- ---------------------------------------------------------------- RLS
alter table profiles            enable row level security;
alter table products            enable row level security;
alter table orders              enable row level security;
alter table order_items         enable row level security;
alter table menu_items          enable row level security;
alter table recipe_ingredients  enable row level security;
alter table inventory_logs      enable row level security;
alter table cafe_stock          enable row level security;
alter table raw_materials       enable row level security;

-- Role AND ownership are both checked: a cafe cannot create products,
-- a merchant cannot create menu items / cafe stock.
drop policy if exists own_profile on profiles;
create policy own_profile on profiles for select to authenticated
  using (id = (select auth.uid()) or is_admin());

-- No delete policy on products: deleting a product would cascade into
-- recipes, inventory logs and cafe stock, erasing history. Merchants set
-- stock to 0 to delist instead; hard deletes are a service-role/admin task.
drop policy if exists own_products on products;
drop policy if exists own_products_select on products;
create policy own_products_select on products for select to authenticated
  using (merchant_id = (select auth.uid()) and my_role() = 'merchant');
drop policy if exists own_products_insert on products;
create policy own_products_insert on products for insert to authenticated
  with check (merchant_id = (select auth.uid()) and my_role() = 'merchant');
drop policy if exists own_products_update on products;
create policy own_products_update on products for update to authenticated
  using (merchant_id = (select auth.uid()) and my_role() = 'merchant')
  with check (merchant_id = (select auth.uid()) and my_role() = 'merchant');
drop policy if exists admin_read_products on products;
create policy admin_read_products on products for select to authenticated using (is_admin());

drop policy if exists orders_select on orders;
create policy orders_select on orders for select to authenticated
  using (merchant_id = (select auth.uid()) or cafe_id = (select auth.uid()) or is_admin());
drop policy if exists merchant_update_orders on orders;
create policy merchant_update_orders on orders for update to authenticated
  using ((merchant_id = (select auth.uid()) and my_role() = 'merchant') or is_admin())
  with check ((merchant_id = (select auth.uid()) and my_role() = 'merchant') or is_admin());
-- No insert policy: orders are created only by place_order()/place_orders().
drop policy if exists cafe_insert_orders on orders;
drop policy if exists merchant_orders on orders;
drop policy if exists admin_update_orders on orders;
drop policy if exists admin_read on orders;

drop policy if exists order_items_select on order_items;
create policy order_items_select on order_items for select to authenticated
  using (is_admin() or exists (select 1 from orders o where o.id = order_id
          and (o.merchant_id = (select auth.uid()) or o.cafe_id = (select auth.uid()))));

drop policy if exists own_menu on menu_items;
create policy own_menu on menu_items for all to authenticated
  using (cafe_id = (select auth.uid()) and my_role() = 'cafe')
  with check (cafe_id = (select auth.uid()) and my_role() = 'cafe');

drop policy if exists own_recipes on recipe_ingredients;
create policy own_recipes on recipe_ingredients for all to authenticated
  using (my_role() = 'cafe' and exists (select 1 from menu_items m
          where m.id = menu_item_id and m.cafe_id = (select auth.uid())))
  with check (my_role() = 'cafe' and exists (select 1 from menu_items m
          where m.id = menu_item_id and m.cafe_id = (select auth.uid())));

drop policy if exists own_inventory on inventory_logs;
create policy own_inventory on inventory_logs for select to authenticated
  using (cafe_id = (select auth.uid()) or is_admin());
-- Writes go through apply_consumption() (service role); no client write policy.

drop policy if exists own_cafe_stock on cafe_stock;
create policy own_cafe_stock on cafe_stock for all to authenticated
  using (cafe_id = (select auth.uid()) and my_role() = 'cafe')
  with check (cafe_id = (select auth.uid()) and my_role() = 'cafe');

drop policy if exists read_materials on raw_materials;
drop policy if exists own_materials on raw_materials;
create policy own_materials on raw_materials for all to authenticated
  using (supplier_id = (select auth.uid()) or is_admin())
  with check (supplier_id = (select auth.uid()));

-- Admin read access to the remaining tables.
do $$ declare t text; begin
  foreach t in array array['menu_items','recipe_ingredients','inventory_logs','cafe_stock'] loop
    execute format('drop policy if exists admin_read on %I', t);
    execute format('create policy admin_read on %I for select to authenticated using (is_admin())', t);
  end loop;
end $$;

-- Table privileges (defense in depth on top of RLS).
revoke all on all tables in schema public from anon, authenticated;
grant select on profiles to authenticated;
grant select, insert, update on products to authenticated;  -- no delete: see policy note above
grant select, insert, update, delete on menu_items, recipe_ingredients, cafe_stock, raw_materials to authenticated;
grant select on orders, order_items, inventory_logs to authenticated;
grant update (status) on orders to authenticated;  -- status only; transitions enforced by trigger below
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Wallet: functions dropped, tables locked down but NOT dropped (see header).
drop function if exists wallet_topup(numeric);
drop function if exists wallet_pay_due(numeric);
do $$ begin
  if to_regclass('public.wallets') is not null then
    revoke all on public.wallets from public, anon, authenticated;
  end if;
  if to_regclass('public.wallet_transactions') is not null then
    revoke all on public.wallet_transactions from public, anon, authenticated;
  end if;
end $$;

-- The old prototype's public read policy exposed phone numbers to anonymous visitors.
do $$ begin
  if to_regclass('public.merchants') is not null then
    drop policy if exists "Enable read access for all users" on public.merchants;
    revoke all on public.merchants from anon, authenticated;
  end if;
end $$;

-- ---------------------------------------------------------------- signup
-- Canonical Egyptian mobile normalization, shared by signup and
-- set_my_phone(). Returns null for anything that is not a valid Egyptian
-- mobile (010/011/012/015), so a bad signup value can never break account
-- creation; the completion gate then asks the user for a valid number.
create or replace function normalize_egyptian_phone(p_phone text)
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
revoke all on function normalize_egyptian_phone(text) from public, anon;
grant execute on function normalize_egyptian_phone(text) to authenticated;

-- Own-phone update only. The caller can never choose whose row changes,
-- and this function cannot touch role/org_name or any other profile.
create or replace function set_my_phone(p_phone text)
returns text language plpgsql security definer set search_path = public as $$
declare v text := normalize_egyptian_phone(p_phone);
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  if v is null then raise exception 'invalid Egyptian mobile number'; end if;
  update profiles set phone = v, phone_updated_at = now()
   where id = auth.uid();
  if not found then raise exception 'profile not found'; end if;
  return v;
end $$;
revoke all on function set_my_phone(text) from public, anon;
grant execute on function set_my_phone(text) to authenticated;

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role','cafe');
        v_phone text := normalize_egyptian_phone(new.raw_user_meta_data->>'phone');
begin
  if r not in ('cafe','merchant') then r := 'cafe'; end if;
  insert into profiles(id, role, org_name, phone, phone_updated_at)
    values (new.id, r, left(coalesce(new.raw_user_meta_data->>'org_name',''),100),
            v_phone, case when v_phone is null then null else now() end)
  on conflict do nothing;
  return new;
end $$;
revoke all on function handle_new_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();
insert into profiles(id, role, org_name, phone, phone_updated_at)
  select id,
         case when raw_user_meta_data->>'role' in ('cafe','merchant')
              then raw_user_meta_data->>'role' else 'cafe' end,
         left(coalesce(raw_user_meta_data->>'org_name',''),100),
         normalize_egyptian_phone(raw_user_meta_data->>'phone'),
         case when normalize_egyptian_phone(raw_user_meta_data->>'phone') is null
              then null else now() end
  from auth.users on conflict do nothing;

-- ---------------------------------------------------------------- catalogue
-- Cafes must see every supplier's sellable items, but products RLS is
-- own-merchant-only (and a direct cafe SELECT policy would expose cost).
-- So the safe columns are served by a checked definer function and the
-- view itself is security_invoker: anon has no grant on either, and the
-- function returns rows only to a signed-in cafe/merchant/admin profile.
create or replace function catalog_rows()
returns table(id uuid, merchant_id uuid, sku text, name_ar text, name_en text,
              stock integer, price numeric(12,2), unit text, supplier text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles
                  where profiles.id = auth.uid()
                    and role in ('cafe','merchant','admin')) then
    return;
  end if;
  return query
    select p.id, p.merchant_id, p.sku, p.name_ar, p.name_en, p.stock,
           p.price, p.unit, pr.org_name
      from products p
      join profiles pr on pr.id = p.merchant_id and pr.role = 'merchant'
     where p.stock > 0;
end $$;
revoke all on function catalog_rows() from public, anon;
grant execute on function catalog_rows() to authenticated;
create or replace view catalog with (security_invoker = true) as
  select id, merchant_id, sku, name_ar, name_en, stock,
         price::numeric(12,2) as price, unit, supplier
    from catalog_rows();
revoke all on catalog from public, anon;
grant select on catalog to authenticated;

-- ---------------------------------------------------------------- ordering
-- Status may only move forward (or to Cancelled from New/Preparing).
create or replace function enforce_order_transition() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = old.status then return new; end if;
  if (old.status, new.status) in (('New','Preparing'), ('New','Cancelled'),
                                  ('Preparing','Shipped'), ('Preparing','Cancelled'),
                                  ('Shipped','Delivered')) then
    return new;
  end if;
  raise exception 'invalid order status transition % -> %', old.status, new.status;
end $$;
drop trigger if exists orders_transition on orders;
create trigger orders_transition before update of status on orders
  for each row execute function enforce_order_transition();

-- Orders are created ONLY here: merchant role, prices and stock are checked in
-- the database, never trusted from the browser. Quantities are whole units.
-- p_idempotency_key makes retries safe: the same key returns the same order.
create or replace function place_order(p_merchant uuid, p_items jsonb,
                                       p_idempotency_key uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  cafe text; oid uuid; total numeric := 0; txt text := '';
  line record; prod record;
begin
  select org_name into cafe from profiles where profiles.id = auth.uid() and role = 'cafe';
  if not found then raise exception 'only cafes can place orders'; end if;
  if not exists (select 1 from profiles where id = p_merchant and role = 'merchant') then
    raise exception 'merchant not found';
  end if;
  if p_idempotency_key is not null then
    select id into oid from orders
     where cafe_id = auth.uid() and merchant_id = p_merchant
       and idempotency_key = p_idempotency_key;
    if found then return oid; end if;
  end if;
  -- Supplier ordering gate: after the idempotency lookup so a retry of an
  -- order placed before the gate returns the existing order, but before
  -- any validation/insert so no new order can be created while disabled.
  perform assert_supplier_ordering_enabled();
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'invalid items';
  end if;

  if exists (select 1 from jsonb_array_elements(p_items) e
             where e->>'id' !~ '^[0-9a-fA-F-]{36}$' or e->>'qty' !~ '^[0-9]+$') then
    raise exception 'invalid items';
  end if;

  -- Aggregate duplicate product lines, validate, and lock in id order.
  for line in
    select (e->>'id')::uuid as pid, sum((e->>'qty')::int) as qty
    from jsonb_array_elements(p_items) e
    where e->>'id' ~ '^[0-9a-fA-F-]{36}$' and e->>'qty' ~ '^[0-9]+$'
    group by 1 order by 1
  loop
    if line.qty < 1 or line.qty > 1000 then raise exception 'invalid quantity'; end if;
    select id, name_en, price, stock into prod from products
     where id = line.pid and merchant_id = p_merchant for update;
    if not found or prod.stock < line.qty then
      raise exception 'item unavailable or not enough stock';
    end if;
    total := total + prod.price * line.qty;
    txt := txt || prod.name_en || ' x' || line.qty || ', ';
  end loop;
  if txt = '' then raise exception 'invalid items'; end if;

  begin
    insert into orders(merchant_id, cafe_id, client_name, items, value, idempotency_key)
      values (p_merchant, auth.uid(), coalesce(nullif(cafe,''),'Cafe'),
              left(rtrim(txt, ', '), 300), total, p_idempotency_key)
      returning id into oid;
  exception when unique_violation then
    -- Concurrent retry with the same key: return the original order.
    select id into oid from orders
     where cafe_id = auth.uid() and merchant_id = p_merchant
       and idempotency_key = p_idempotency_key;
    return oid;
  end;

  for line in
    select (e->>'id')::uuid as pid, sum((e->>'qty')::int) as qty
    from jsonb_array_elements(p_items) e
    where e->>'id' ~ '^[0-9a-fA-F-]{36}$' and e->>'qty' ~ '^[0-9]+$'
    group by 1 order by 1
  loop
    update products set stock = stock - line.qty where id = line.pid;
    insert into order_items(order_id, product_id, qty, unit_price)
      select oid, line.pid, line.qty, price from products where id = line.pid;
  end loop;
  return oid;
end $$;

-- Whole-cart checkout: one transaction across merchants, so a failure on the
-- second merchant cannot leave the first order committed (and duplicated on
-- retry). p_cart = [{"merchant_id": uuid, "items": [{"id": uuid, "qty": int}]}]
create or replace function place_orders(p_cart jsonb, p_idempotency_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare entry record; ids jsonb := '[]'::jsonb;
begin
  if p_idempotency_key is null then
    perform assert_supplier_ordering_enabled();
  end if;
  if jsonb_typeof(p_cart) <> 'array' or jsonb_array_length(p_cart) not between 1 and 20 then
    raise exception 'invalid cart';
  end if;
  -- Merge entries for the same merchant before ordering. Previously each
  -- entry reused the same idempotency key, so a second entry for one
  -- merchant returned the first order and silently dropped its items.
  for entry in
    select e->>'merchant_id' as merchant_id,
           jsonb_agg(item) as items
    from jsonb_array_elements(p_cart) e
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(e->'items') = 'array' then e->'items'
           else '[]'::jsonb end) item
    group by e->>'merchant_id'
  loop
    ids := ids || to_jsonb(place_order(entry.merchant_id::uuid,
                                       entry.items, p_idempotency_key));
  end loop;
  if jsonb_array_length(ids) = 0 then raise exception 'invalid cart'; end if;
  return ids;
end $$;

-- Cancel (cafe, merchant, or admin), only before shipping. Restock is NOT
-- done here: the orders_restock_on_cancel trigger below is the single
-- restock path, so a direct status update to 'Cancelled' (allowed for the
-- merchant/admin by policy + column grant) restocks exactly like this RPC,
-- and the two can never double-restock. This definition and the trigger
-- are repeated in the PR9 section at the end of the file so that section
-- can be applied on its own; keep both copies identical.
create or replace function cancel_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if not (o.cafe_id = auth.uid() or o.merchant_id = auth.uid() or is_admin()) then
    raise exception 'not your order';
  end if;
  if o.status not in ('New','Preparing') then
    raise exception 'order can no longer be cancelled';
  end if;
  update orders set status = 'Cancelled' where id = p_order;
end $$;

-- Central restock: fires once on the New/Preparing -> Cancelled transition,
-- whichever path performed it (cancel_order RPC or a direct status update).
-- The transition trigger above forbids leaving 'Cancelled', so this can
-- never fire twice for one order. Products are locked in id order, the
-- same order place_order() locks them, to avoid deadlocks with checkout.
create or replace function restock_on_cancel() returns trigger
language plpgsql security definer set search_path = public as $$
declare line record;
begin
  for line in
    select product_id, qty from order_items
     where order_id = new.id order by product_id
  loop
    update products set stock = stock + line.qty where id = line.product_id;
  end loop;
  return new;
end $$;
revoke all on function restock_on_cancel() from public, anon, authenticated;
drop trigger if exists orders_restock_on_cancel on orders;
create trigger orders_restock_on_cancel after update of status on orders
  for each row
  when (old.status in ('New','Preparing') and new.status = 'Cancelled')
  execute function restock_on_cancel();

create or replace function add_stock(p_product uuid, p_qty integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_qty is null or p_qty <= 0 then raise exception 'invalid quantity'; end if;
  update products set stock = stock + p_qty
   where id = p_product and merchant_id = auth.uid() and my_role() = 'merchant';
  if not found then raise exception 'product not found'; end if;
end $$;

revoke all on function place_order(uuid, jsonb, uuid), place_orders(jsonb, uuid),
  cancel_order(uuid), add_stock(uuid, integer) from public, anon;
grant execute on function place_order(uuid, jsonb, uuid), place_orders(jsonb, uuid),
  cancel_order(uuid), add_stock(uuid, integer) to authenticated;
-- The old 2-arg place_order(uuid, jsonb) wrapper is REMOVED, not kept:
-- its parameter names (p_merchant, p_items) are a prefix of the 3-arg
-- function's, so a PostgREST named-parameter call supplying only
-- p_merchant/p_items matches BOTH overloads and fails as ambiguous
-- (PGRST203) instead of resolving to the gated 3-arg function with its
-- default idempotency key. No client calls the 2-arg form (checkout uses
-- place_orders; see docs/place-order-valid-cart-negative-proof.md).
-- Revoke first so no role can execute it even if the drop is skipped,
-- then drop it so re-running this file never recreates the ambiguity.
-- Proposed standalone migration for live projects:
-- supabase/proposed_place_order_wrapper_removal.sql (NOT applied live
-- until Youssef + miles explicitly approve).
do $$ begin
  if to_regprocedure('public.place_order(uuid,jsonb)') is not null then
    revoke all on function place_order(uuid, jsonb)
      from public, anon, authenticated, service_role;
  end if;
end $$;
drop function if exists place_order(uuid, jsonb);

-- ---------------------------------------------------------------- insights
-- Analysis + reports + suggested orders, all from the same consumption logs
-- (cashier sales x recipes). Windows/lead/safety are parameters, clamped.
drop function if exists cafe_insights();
drop function if exists merchant_demand();
create or replace function cafe_insights(p_days integer default 14,
  p_cover_days integer default 7, p_lead_days integer default 2,
  p_safety_pct numeric default 20)
returns table(product_id uuid, name_ar text, name_en text, supplier text,
              supplier_stock integer, on_hand numeric, avg_daily numeric,
              trend_pct numeric, days_cover numeric, suggested_qty integer,
              unit text, total_used numeric, low_stock boolean)
language sql stable security definer set search_path = public as $$
  with cfg as (select greatest(1,least(coalesce(p_days,14),90)) d,
                      greatest(0,least(coalesce(p_cover_days,7),60)) cover,
                      greatest(0,least(coalesce(p_lead_days,2),30)) lead,
                      greatest(0,least(coalesce(p_safety_pct,20),200)) safety),
  usage as (
    select material_id, sum(consumed_quantity) as total,
      sum(consumed_quantity) filter (where log_date > current_date - greatest(1,(select d/2 from cfg))) as recent,
      sum(consumed_quantity) filter (where log_date <= current_date - greatest(1,(select d/2 from cfg))) as prior
    from inventory_logs, cfg
    where cafe_id = auth.uid() and log_date > current_date - cfg.d
    group by material_id)
  select p.id, p.name_ar, p.name_en, pr.org_name, p.stock,
         coalesce(cs.on_hand,0), round(u.total/cfg.d,2),
         case when coalesce(u.prior,0)>0 then round((coalesce(u.recent,0)-u.prior)/u.prior*100,1) end,
         case when u.total>0 then round(coalesce(cs.on_hand,0)/(u.total/cfg.d),1) end,
         greatest(0, ceil(u.total/cfg.d*(cfg.cover+cfg.lead)*(1+cfg.safety/100.0)-coalesce(cs.on_hand,0)))::int,
         p.unit, round(u.total,2),
         (u.total>0 and coalesce(cs.on_hand,0)/(u.total/cfg.d) < cfg.lead+1)
  from usage u cross join cfg
  join products p on p.id=u.material_id
  join profiles pr on pr.id=p.merchant_id
  left join cafe_stock cs on cs.cafe_id=auth.uid() and cs.product_id=p.id
  where u.total>0 and my_role()='cafe'
  order by 9 nulls first;
$$;

-- Daily consumption series for reports/charts/CSV export (own cafe only).
create or replace function consumption_daily(p_days integer default 14)
returns table(log_date date, product_id uuid, name_ar text, name_en text,
              unit text, consumed numeric)
language sql stable security definer set search_path = public as $$
  select il.log_date, p.id, p.name_ar, p.name_en, p.unit,
         round(sum(il.consumed_quantity),3)
  from inventory_logs il join products p on p.id=il.material_id
  where il.cafe_id=auth.uid() and my_role()='cafe'
    and il.log_date > current_date - greatest(1,least(coalesce(p_days,14),90))
  group by il.log_date, p.id, p.name_ar, p.name_en, p.unit
  order by il.log_date, p.name_en;
$$;

-- Aggregated, anonymised demand for the signed-in merchant's own products.
-- Cafes are never identified; low_stock_cafes is a count only.
create or replace function merchant_demand(p_days integer default 14)
returns table(product_id uuid, name_ar text, name_en text, stock integer,
              cafes bigint, cafe_daily numeric, days_left numeric,
              ordered_30d bigint, restock_qty integer, unit text,
              trend_pct numeric, low_stock_cafes bigint)
language sql stable security definer set search_path = public as $$
  with cfg as (select greatest(1,least(coalesce(p_days,14),90)) d),
  per_cafe as (
    select il.material_id, il.cafe_id, sum(il.consumed_quantity)/cfg.d as daily
    from inventory_logs il cross join cfg
    where il.log_date > current_date - cfg.d
    group by il.material_id, il.cafe_id, cfg.d),
  usage as (
    select il.material_id, count(distinct il.cafe_id) as cafes,
      sum(il.consumed_quantity)/cfg.d as daily,
      sum(il.consumed_quantity) filter (where il.log_date > current_date-greatest(1,cfg.d/2)) as recent,
      sum(il.consumed_quantity) filter (where il.log_date <= current_date-greatest(1,cfg.d/2)) as prior
    from inventory_logs il cross join cfg
    where il.log_date > current_date - cfg.d
    group by il.material_id, cfg.d),
  low as (
    select pc.material_id, count(*) as n from per_cafe pc
    left join cafe_stock cs on cs.cafe_id=pc.cafe_id and cs.product_id=pc.material_id
    where pc.daily>0 and coalesce(cs.on_hand,0)/pc.daily < 3
    group by pc.material_id),
  ordered as (
    select oi.product_id, sum(oi.qty) as qty
    from order_items oi join orders o on o.id=oi.order_id
    where o.merchant_id=auth.uid() and o.created_at > now()-interval '30 days'
      and o.status<>'Cancelled' group by oi.product_id)
  select p.id,p.name_ar,p.name_en,p.stock,coalesce(u.cafes,0),
    round(coalesce(u.daily,0),2),
    case when coalesce(u.daily,0)>0 then round(p.stock/u.daily,1) end,
    coalesce(o.qty,0), greatest(0,ceil(coalesce(u.daily,0)*14-p.stock))::int,
    p.unit,
    case when coalesce(u.prior,0)>0 then round((coalesce(u.recent,0)-u.prior)/u.prior*100,1) end,
    coalesce(l.n,0)
  from products p
  left join usage u on u.material_id=p.id
  left join ordered o on o.product_id=p.id
  left join low l on l.material_id=p.id
  where p.merchant_id=auth.uid() and my_role()='merchant'
  order by 7 nulls last;
$$;

-- Cafes at risk of running out (< 3 days of cover). Admin only.
create or replace function admin_risk()
returns table(cafe text, product text, supplier text, on_hand numeric,
              avg_daily numeric, days_cover numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'admins only'; end if;
  return query
  with usage as (
    select cafe_id, material_id, sum(consumed_quantity)/14.0 as daily
    from inventory_logs where log_date > current_date-14
    group by cafe_id, material_id)
  select cp.org_name,p.name_en,mp.org_name,coalesce(cs.on_hand,0),
         round(u.daily,2),round(coalesce(cs.on_hand,0)/u.daily,1)
  from usage u join products p on p.id=u.material_id
  join profiles cp on cp.id=u.cafe_id
  join profiles mp on mp.id=p.merchant_id
  left join cafe_stock cs on cs.cafe_id=u.cafe_id and cs.product_id=p.id
  where u.daily>0 and coalesce(cs.on_hand,0)/u.daily<3 order by 6;
end $$;

revoke all on function cafe_insights(integer,integer,integer,numeric),
  consumption_daily(integer), merchant_demand(integer), admin_risk() from public, anon;
grant execute on function cafe_insights(integer,integer,integer,numeric),
  consumption_daily(integer), merchant_demand(integer), admin_risk() to authenticated;

-- ---------------------------------------------------------------- cashier sync
-- Atomic consumption write for cashier_sync.py (service role only): upserts the
-- day's inventory log and deducts only the delta from cafe_stock, in one
-- transaction, so a crash/retry cannot double-deduct or lose a deduction.
create or replace function public.apply_consumption(p_cafe uuid, p_day date, p_used jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  line record; old_q numeric; old_applied numeric; delta numeric;
  stock numeric; actual numeric; return_amt numeric; new_applied numeric;
  n integer := 0;
begin
  if not exists (select 1 from profiles where id = p_cafe and role = 'cafe') then
    raise exception 'cafe not found';
  end if;
  if jsonb_typeof(p_used) <> 'array' then raise exception 'invalid usage payload'; end if;
  if exists (select 1 from jsonb_array_elements(p_used) e
             where coalesce(e->>'material_id','') !~ '^[0-9a-fA-F-]{36}$'
                or coalesce(e->>'quantity','') !~ '^[0-9]+(\.[0-9]+)?$') then
    raise exception 'invalid usage payload';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_cafe::text || ':' || p_day::text));
  for line in
    select (e->>'material_id')::uuid as pid,
           sum((e->>'quantity')::numeric) as qty
    from jsonb_array_elements(p_used) e
    group by 1 order by 1
  loop
    if line.qty is null or line.qty < 0 or line.qty = 'NaN'::numeric then
      raise exception 'invalid quantity';
    end if;
    if not exists (select 1 from products where id = line.pid) then
      raise exception 'unknown product %', line.pid;
    end if;
    select consumed_quantity, applied_delta into old_q, old_applied
      from inventory_logs
     where cafe_id = p_cafe and material_id = line.pid and log_date = p_day
     for update;
    old_q := coalesce(old_q, 0);
    old_applied := coalesce(old_applied, 0);
    delta := line.qty - old_q;
    insert into cafe_stock(cafe_id, product_id, on_hand, updated_at)
      values (p_cafe, line.pid, 0, clock_timestamp())
    on conflict (cafe_id, product_id) do nothing;
    select on_hand into stock from cafe_stock
     where cafe_id = p_cafe and product_id = line.pid for update;
    if delta > 0 then
      actual := least(delta, stock);
      stock := stock - actual;
      new_applied := old_applied + actual;
    elsif delta < 0 then
      return_amt := greatest(0, old_applied - line.qty);
      stock := stock + return_amt;
      new_applied := old_applied - return_amt;
    else
      new_applied := old_applied;
    end if;
    insert into inventory_logs(cafe_id, material_id, log_date, consumed_quantity, predicted_quantity, applied_delta)
      values (p_cafe, line.pid, p_day, round(line.qty,3), round(line.qty * 1.15, 3), round(new_applied,3))
    on conflict (cafe_id, material_id, log_date) do update
      set consumed_quantity = excluded.consumed_quantity,
          predicted_quantity = excluded.predicted_quantity,
          applied_delta = excluded.applied_delta;
    update cafe_stock set on_hand = stock, updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
     where cafe_id = p_cafe and product_id = line.pid;
    n := n + 1;
  end loop;
  return n;
end $function$;

revoke all on function public.apply_consumption(uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.apply_consumption(uuid, date, jsonb) to service_role;

-- =====================================================================
-- ADDITIVE UPDATE (merchant/admin dashboards): product visibility +
-- alert threshold, subscription plans, notifications.
--
-- APPLIED to the live Supabase project on 2026-12-17 at Youssef's explicit
-- approval, as migration kargo_pr8_plans_notifications_visibility
-- (additive section only). It stays in the file so a fresh project or a
-- whole-file re-run reaches the same state; re-running it is a no-op for
-- existing data (seed inserts use on conflict do nothing). Applying any
-- FUTURE section to live still needs Youssef's explicit approval first.
-- The merchant/admin UIs probe for these columns/tables and degrade
-- gracefully if they are missing (local thresholds, stock-zero delisting,
-- localStorage plan settings).
--
-- Backward-compatible only: add column / create table if not exists,
-- new narrow RLS policies on the NEW tables, no existing policy is
-- changed and nothing is dropped. Re-running the whole file is safe:
-- the grants below re-apply after the blanket revoke earlier in the file.
-- =====================================================================

-- Per-product low-stock alert threshold + catalog visibility. Deleting a
-- product stays blocked (see products policies above); is_active=false is
-- the supported way to delist without erasing recipe/consumption history.
alter table products add column if not exists min_stock integer not null default 10;
alter table products add column if not exists is_active boolean not null default true;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='products_min_stock_check') then
    alter table products add constraint products_min_stock_check check (min_stock >= 0);
  end if;
end $$;

-- Hidden products leave the cafe catalog (same columns as before).
-- Redefine the checked function with the visibility filter; the view
-- stays security_invoker over it (see catalogue section above).
create or replace function catalog_rows()
returns table(id uuid, merchant_id uuid, sku text, name_ar text, name_en text,
              stock integer, price numeric(12,2), unit text, supplier text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles
                  where profiles.id = auth.uid()
                    and role in ('cafe','merchant','admin')) then
    return;
  end if;
  return query
    select p.id, p.merchant_id, p.sku, p.name_ar, p.name_en, p.stock,
           p.price, p.unit, pr.org_name
      from products p
      join profiles pr on pr.id = p.merchant_id and pr.role = 'merchant'
     where p.stock > 0 and p.is_active;
end $$;
revoke all on function catalog_rows() from public, anon;
grant execute on function catalog_rows() to authenticated;
create or replace view catalog with (security_invoker = true) as
  select id, merchant_id, sku, name_ar, name_en, stock,
         price::numeric(12,2) as price, unit, supplier
    from catalog_rows();
revoke all on catalog from public, anon;
grant select on catalog to authenticated;

-- ...and cannot be ordered directly by id either. Additive trigger: raising
-- here rolls back the whole place_order() transaction (stock included).
create or replace function reject_inactive_product() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce((select is_active from products where id = new.product_id), false) then
    raise exception 'product is not available';
  end if;
  return new;
end $$;
revoke all on function reject_inactive_product() from public, anon, authenticated;
drop trigger if exists order_items_active_product on order_items;
create trigger order_items_active_product before insert on order_items
  for each row execute function reject_inactive_product();

-- ---------------------------------------------------------------- plans
-- Subscription plans are data, not a payment system: no gateway, no
-- charging. Admin edits plans and links businesses manually.
create table if not exists subscription_plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9_-]{1,40}$'),
  name_ar text not null check (char_length(name_ar) between 1 and 80),
  name_en text not null check (char_length(name_en) between 1 and 80),
  price_egp numeric(12,2) not null default 0 check (price_egp >= 0),
  billing_period text not null default 'month' check (billing_period in ('month','year')),
  trial_days integer not null default 0 check (trial_days between 0 and 365),
  features jsonb not null default '[]'::jsonb check (jsonb_typeof(features) = 'array'),
  is_active boolean not null default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- One current subscription per business (unique org_id lets the admin UI
-- upsert); history, if ever needed, belongs in a separate ledger table.
create table if not exists subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null unique references profiles(id) on delete cascade,
  plan_id uuid not null references subscription_plans(id),
  status text not null default 'trial'
    check (status in ('trial','active','past_due','cancelled','expired')),
  starts_at timestamptz default now(),
  ends_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);
create index if not exists idx_subscriptions_plan on subscriptions(plan_id);

alter table subscription_plans enable row level security;
alter table subscriptions      enable row level security;

-- Plans: any signed-in user may read active plans; only admin writes.
drop policy if exists plans_select on subscription_plans;
create policy plans_select on subscription_plans for select to authenticated
  using (is_active or is_admin());
drop policy if exists plans_admin_write on subscription_plans;
create policy plans_admin_write on subscription_plans for all to authenticated
  using (is_admin()) with check (is_admin());

-- Subscriptions: a business reads its own; only admin writes/links.
drop policy if exists subs_select on subscriptions;
create policy subs_select on subscriptions for select to authenticated
  using (org_id = (select auth.uid()) or is_admin());
drop policy if exists subs_admin_write on subscriptions;
create policy subs_admin_write on subscriptions for all to authenticated
  using (is_admin()) with check (is_admin());

revoke all on subscription_plans, subscriptions from public, anon;
grant select, insert, update, delete on subscription_plans, subscriptions to authenticated;
grant select, insert, update, delete on subscription_plans, subscriptions to service_role;

-- Seed the two plans the dashboards show (trial + 1000 EGP/month core).
-- on conflict do nothing: re-running never overwrites admin edits.
insert into subscription_plans(slug, name_ar, name_en, price_egp, trial_days, features)
values
  ('trial', 'تجريبية', 'Trial', 0, 14,
   '["لوحة كافيه/موزع كاملة", "طلبات ومتابعة مخزون", "تنبيهات نفاد"]'::jsonb),
  ('pro', 'Kargo الأساسية', 'Kargo Core', 1000, 0,
   '["كل مزايا التجريبية", "توقع طلب ومخزون", "تقارير وتصدير CSV", "تنبيهات تشغيل"]'::jsonb)
on conflict (slug) do nothing;

-- ---------------------------------------------------------- notifications
-- Written ONLY by the order triggers below and, since PR9, by the
-- admin_send_notification() RPC (all security definer); clients can read
-- their own and mark them read, never insert. kind+meta keep rendering
-- bilingual. The PR9 section re-asserts this kind constraint on projects
-- where the table already exists with the older two-kind check.
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('new_order','order_status','admin_message')),
  order_id uuid references orders(id) on delete set null,
  meta jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists idx_notifications_user
  on notifications(user_id, created_at desc);

alter table notifications enable row level security;
drop policy if exists notif_select on notifications;
create policy notif_select on notifications for select to authenticated
  using (user_id = (select auth.uid()) or is_admin());
drop policy if exists notif_mark_read on notifications;
create policy notif_mark_read on notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
-- No insert/delete policy: inserts come from triggers, deletes are admin/
-- service-role housekeeping.

revoke all on notifications from public, anon;
grant select on notifications to authenticated;
grant update (read_at) on notifications to authenticated;  -- mark-read only
grant select, insert, update, delete on notifications to service_role;

-- Notify the merchant on a new order; notify the cafe on status changes
-- (and the merchant too when an order is cancelled). Notification failure
-- must never break ordering, hence the exception guard.
create or replace function notify_order_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into notifications(user_id, kind, order_id, meta)
    values (new.merchant_id, 'new_order', new.id,
            jsonb_build_object('code_no', new.code_no, 'status', new.status));
  exception when others then null;
  end;
  return new;
end $$;
revoke all on function notify_order_created() from public, anon, authenticated;
drop trigger if exists orders_notify_created on orders;
create trigger orders_notify_created after insert on orders
  for each row execute function notify_order_created();

create or replace function notify_order_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    begin
      insert into notifications(user_id, kind, order_id, meta)
      values (new.cafe_id, 'order_status', new.id,
              jsonb_build_object('code_no', new.code_no, 'status', new.status));
      if new.status = 'Cancelled' then
        insert into notifications(user_id, kind, order_id, meta)
        values (new.merchant_id, 'order_status', new.id,
                jsonb_build_object('code_no', new.code_no, 'status', new.status));
      end if;
    exception when others then null;
    end;
  end if;
  return new;
end $$;
revoke all on function notify_order_status() from public, anon, authenticated;
drop trigger if exists orders_notify_status on orders;
create trigger orders_notify_status after update of status on orders
  for each row execute function notify_order_status();

-- =====================================================================
-- PR9 ADDITIVE UPDATE (admin control center): audit log, admin-only
-- write RPCs for profiles / products / cafe stock / notifications,
-- audit triggers for direct admin writes, and the central restock
-- trigger that closes the direct-cancel restock bypass.
--
-- NOT YET APPLIED to the live Supabase project. Applying this section
-- (or the whole file) to live needs Youssef's explicit approval first,
-- as a separate step. The admin UI probes for these RPCs/table and
-- degrades gracefully until then (new controls hidden/disabled with an
-- explanatory note; everything that worked before keeps working).
--
-- Prerequisite: the PR8 section above (products.min_stock/is_active,
-- subscription_plans, subscriptions, notifications) -- already applied
-- live on 2026-12-17. On a fresh project, run the whole file.
--
-- This section is self-contained and safe to apply on its own as ONE
-- migration/transaction, and safe to re-run (create-or-replace /
-- if-not-exists / drop-policy-if-exists throughout; nothing is dropped
-- except this section's own triggers/policies/constraint, which are
-- immediately recreated). Do NOT apply it piecemeal: the restock trigger
-- without the cancel_order redefinition below would double-restock, and
-- the cancel_order redefinition without the trigger would not restock.
-- cancel_order is therefore redefined BEFORE the trigger is created, so
-- even a non-transactional partial run fails safe (stock understated,
-- admin-correctable) instead of inventing phantom stock.
--
-- Security shape: NO existing policy or table grant is widened. Admin
-- writes to profiles/products/cafe_stock/notifications happen only
-- through the security-definer RPCs below, each with an explicit
-- is_admin() check; clients still cannot insert notifications or write
-- profiles/products of others directly, and hard deletes stay blocked
-- (archive = is_active=false). All grants below sit after the blanket
-- revoke earlier in the file, so a whole-file re-run ends in this state.
-- =====================================================================

-- ------------------------------------------------------------ audit log
-- Append-only record of admin actions. Clients (including admins) can
-- only SELECT it, and only admins pass RLS; there is deliberately no
-- insert/update/delete policy or grant for authenticated, so rows can be
-- written only by the security-definer RPCs/triggers below (via
-- write_audit, which clients cannot execute) or by service_role.
-- actor_id is set-null on user deletion so history survives account
-- removal; it is null for service-role/SQL-editor writes.
create table if not exists audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users on delete set null,
  action text not null check (char_length(action) between 1 and 80),
  entity_type text not null check (char_length(entity_type) between 1 and 80),
  entity_id text not null default '' check (char_length(entity_id) <= 200),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz default now()
);
create index if not exists idx_audit_log_created
  on audit_log(created_at desc);
create index if not exists idx_audit_log_entity
  on audit_log(entity_type, entity_id, created_at desc);
create index if not exists idx_audit_log_actor
  on audit_log(actor_id, created_at desc);

alter table audit_log enable row level security;
drop policy if exists audit_select_admin on audit_log;
create policy audit_select_admin on audit_log for select to authenticated
  using (is_admin());
-- No insert/update/delete policy: see table comment above.

revoke all on audit_log from public, anon, authenticated;
grant select on audit_log to authenticated;  -- RLS narrows this to admins
grant select, insert, update, delete on audit_log to service_role;

-- Single audit writer. Not executable by clients, so audit rows cannot be
-- forged from the browser; security-definer RPCs/triggers call it as the
-- function owner while auth.uid() still identifies the acting admin.
create or replace function write_audit(p_action text, p_entity_type text,
                                       p_entity_id text, p_details jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), p_action, p_entity_type,
          coalesce(p_entity_id, ''), coalesce(p_details, '{}'::jsonb));
end $$;
revoke all on function write_audit(text, text, text, jsonb)
  from public, anon, authenticated;

-- ------------------------------------------- notifications: admin_message
-- Widen the kind check on projects where the table already exists with
-- the PR8 two-kind constraint (fresh projects get all three kinds from
-- the create-table above; dropping and re-adding is then a no-op change).
alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('new_order','order_status','admin_message'));

-- ------------------------------------------------- central restock (PR9)
-- Same definitions as in the ordering section above, repeated so this
-- section can be applied alone. cancel_order first, trigger second (see
-- the fail-safe ordering note in the PR9 header). Keep both copies equal.
create or replace function cancel_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if not (o.cafe_id = auth.uid() or o.merchant_id = auth.uid() or is_admin()) then
    raise exception 'not your order';
  end if;
  if o.status not in ('New','Preparing') then
    raise exception 'order can no longer be cancelled';
  end if;
  update orders set status = 'Cancelled' where id = p_order;
end $$;

create or replace function restock_on_cancel() returns trigger
language plpgsql security definer set search_path = public as $$
declare line record;
begin
  for line in
    select product_id, qty from order_items
     where order_id = new.id order by product_id
  loop
    update products set stock = stock + line.qty where id = line.product_id;
  end loop;
  return new;
end $$;
revoke all on function restock_on_cancel() from public, anon, authenticated;
drop trigger if exists orders_restock_on_cancel on orders;
create trigger orders_restock_on_cancel after update of status on orders
  for each row
  when (old.status in ('New','Preparing') and new.status = 'Cancelled')
  execute function restock_on_cancel();

-- ------------------------------------------------------- admin RPCs
-- Every RPC: security definer + fixed search_path + explicit is_admin()
-- check (granting execute to authenticated is safe because of that check,
-- the same pattern as admin_risk) + an audit row for every write.

-- Account list for the admin control center. profiles has no email, so
-- join auth.users; inner join means an auth user without a profile row
-- (should not exist -- handle_new_user creates one) is not listed and
-- cannot be edited until a profile exists.
drop function if exists admin_list_profiles();
create function admin_list_profiles()
returns table(id uuid, email text, role text, org_name text,
              phone text, phone_updated_at timestamptz,
              created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'admins only'; end if;
  return query
    select p.id, u.email::text, p.role, p.org_name, p.phone,
           p.phone_updated_at, p.created_at
      from profiles p join auth.users u on u.id = p.id
     order by p.created_at nulls last, p.id;
end $$;

-- Change a user's role / organisation name. profiles is the authoritative
-- role source (is_admin/my_role read it, so the change takes effect
-- immediately); auth.users raw_user_meta_data is kept in sync because the
-- UI also reads role/org_name from the session metadata. Note the limits
-- of that sync: metadata is user-editable via the Auth API (harmless --
-- nothing authorizes from it, and handle_new_user caps signup roles), and
-- already-issued JWTs keep the old metadata until token refresh, so a
-- demoted/promoted user may see stale labels until they re-login even
-- though their actual permissions changed at once.
-- Guards: an admin cannot demote themselves, and the last remaining admin
-- cannot be demoted. Role changes are serialized with an advisory lock so
-- two admins cannot demote each other concurrently and leave zero admins
-- (each would otherwise pass the count check before the other commits).
create or replace function admin_set_profile(p_user uuid, p_role text,
                                             p_org_name text)
returns void language plpgsql security definer set search_path = public as $$
declare prev record; org text := btrim(coalesce(p_org_name, ''));
        admin_count integer;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  if p_role not in ('cafe','merchant','admin') then
    raise exception 'invalid role';
  end if;
  if char_length(org) not between 1 and 100 then
    raise exception 'invalid org name';
  end if;
  perform pg_advisory_xact_lock(hashtext('kargo:admin_set_profile'));
  select * into prev from profiles where id = p_user for update;
  if not found then raise exception 'profile not found'; end if;
  if p_user = auth.uid() and p_role <> 'admin' then
    raise exception 'you cannot demote yourself';
  end if;
  if prev.role = 'admin' and p_role <> 'admin' then
    select count(*) into admin_count from profiles where role = 'admin';
    if admin_count <= 1 then
      raise exception 'cannot demote the last admin';
    end if;
  end if;
  update profiles set role = p_role, org_name = org where id = p_user;
  update auth.users
     set raw_user_meta_data =
           coalesce(raw_user_meta_data, '{}'::jsonb)
           || jsonb_build_object('role', p_role, 'org_name', org),
         updated_at = now()
   where id = p_user;
  perform write_audit('profile_set', 'profile', p_user::text,
    jsonb_build_object('old_role', prev.role, 'new_role', p_role,
                       'old_org_name', prev.org_name, 'new_org_name', org));
end $$;

-- Edit any merchant's product pricing/stock/visibility. All fields are
-- required (this is a set, not a patch); the row lock serializes against
-- place_order()'s product locks so stock cannot change mid-checkout.
create or replace function admin_update_product(p_product uuid,
  p_price numeric, p_stock integer, p_min_stock integer, p_is_active boolean)
returns void language plpgsql security definer set search_path = public as $$
declare prev record;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  if p_product is null or p_price is null or p_stock is null
     or p_min_stock is null or p_is_active is null then
    raise exception 'missing product fields';
  end if;
  if p_price = 'NaN'::numeric or p_price < 0
     or p_stock < 0 or p_min_stock < 0 then
    raise exception 'invalid price or stock';
  end if;
  select * into prev from products where id = p_product for update;
  if not found then raise exception 'product not found'; end if;
  if p_price < prev.cost then
    raise exception 'price cannot be below cost';
  end if;
  update products
     set price = p_price, stock = p_stock,
         min_stock = p_min_stock, is_active = p_is_active
   where id = p_product;
  perform write_audit('product_update', 'product', p_product::text,
    jsonb_build_object(
      'old', jsonb_build_object('price', prev.price, 'stock', prev.stock,
                                'min_stock', prev.min_stock,
                                'is_active', prev.is_active),
      'new', jsonb_build_object('price', p_price, 'stock', p_stock,
                                'min_stock', p_min_stock,
                                'is_active', p_is_active),
      'sku', prev.sku, 'merchant_id', prev.merchant_id));
end $$;

-- Delist a product without deleting it (history in recipes/logs/orders
-- must survive; hard delete stays impossible for clients).
create or replace function admin_archive_product(p_product uuid)
returns void language plpgsql security definer set search_path = public as $$
declare prev record;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  select * into prev from products where id = p_product for update;
  if not found then raise exception 'product not found'; end if;
  update products set is_active = false where id = p_product;
  perform write_audit('product_archive', 'product', p_product::text,
    jsonb_build_object('was_active', prev.is_active, 'sku', prev.sku,
                       'merchant_id', prev.merchant_id));
end $$;

-- Set a cafe's on-hand quantity (optimistic locking on updated_at).
drop function if exists admin_set_cafe_stock(uuid, uuid, numeric);
drop function if exists admin_set_cafe_stock(uuid, uuid, numeric, timestamptz);
create function admin_set_cafe_stock(p_cafe uuid, p_product uuid,
  p_on_hand numeric, p_expected_updated_at timestamptz default null)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare prev_on_hand numeric; prev_updated timestamptz; had_prev boolean; new_updated timestamptz;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  if p_on_hand is null or p_on_hand = 'NaN'::numeric or p_on_hand < 0 then
    raise exception 'invalid on-hand quantity';
  end if;
  if not exists (select 1 from profiles where id = p_cafe and role = 'cafe') then
    raise exception 'cafe not found';
  end if;
  if not exists (select 1 from products where id = p_product) then
    raise exception 'product not found';
  end if;
  select on_hand, updated_at into prev_on_hand, prev_updated from cafe_stock
   where cafe_id = p_cafe and product_id = p_product for update;
  had_prev := found;
  new_updated := greatest(clock_timestamp(), coalesce(prev_updated + interval '1 microsecond', clock_timestamp()));
  if had_prev and (p_expected_updated_at is null or prev_updated is distinct from p_expected_updated_at) then
    raise exception 'stale stock: refresh and retry';
  end if;
  if not had_prev and p_expected_updated_at is not null then
    raise exception 'stale stock: refresh and retry';
  end if;
  insert into cafe_stock(cafe_id, product_id, on_hand, updated_at)
  values (p_cafe, p_product, p_on_hand, new_updated)
  on conflict (cafe_id, product_id) do update
    set on_hand = excluded.on_hand, updated_at = excluded.updated_at;
  perform write_audit('cafe_stock_set', 'cafe_stock',
    p_cafe::text || ':' || p_product::text,
    jsonb_build_object('cafe_id', p_cafe, 'product_id', p_product,
                       'old_on_hand',
                         case when had_prev then prev_on_hand end,
                       'new_on_hand', p_on_hand));
  return new_updated;
end $$;

revoke all on function admin_set_cafe_stock(uuid, uuid, numeric, timestamptz) from public, anon;
grant execute on function admin_set_cafe_stock(uuid, uuid, numeric, timestamptz) to authenticated;

-- Send an admin message as in-app notifications. audience: one user, all
-- cafes, all merchants, or all businesses (cafes + merchants, never other
-- admins). Returns the recipient count (0 is possible for an empty
-- audience and is still audited). Title/body are length-capped and stored
-- in meta for bilingual rendering, like the order notifications.
create or replace function admin_send_notification(p_audience text,
  p_user uuid, p_title text, p_body text)
returns integer language plpgsql security definer set search_path = public as $$
declare title_t text := btrim(coalesce(p_title, ''));
        body_t  text := btrim(coalesce(p_body, ''));
        n integer;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  if p_audience not in ('user','cafes','merchants','businesses') then
    raise exception 'invalid audience';
  end if;
  if char_length(title_t) not between 1 and 120
     or char_length(body_t) not between 1 and 1000 then
    raise exception 'invalid title or body length';
  end if;
  if p_audience = 'user' then
    if p_user is null
       or not exists (select 1 from profiles where id = p_user) then
      raise exception 'recipient not found';
    end if;
  end if;
  insert into notifications(user_id, kind, order_id, meta)
  select pr.id, 'admin_message', null,
         jsonb_build_object('title', title_t, 'body', body_t,
                            'audience', p_audience)
    from profiles pr
   where (p_audience = 'user'       and pr.id = p_user)
      or (p_audience = 'cafes'      and pr.role = 'cafe')
      or (p_audience = 'merchants'  and pr.role = 'merchant')
      or (p_audience = 'businesses' and pr.role in ('cafe','merchant'));
  get diagnostics n = row_count;
  perform write_audit('notification_send', 'notification',
    case when p_audience = 'user' then p_user::text else p_audience end,
    jsonb_build_object('audience', p_audience, 'target_user', p_user,
                       'title', title_t, 'body', body_t,
                       'recipients', n));
  return n;
end $$;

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


revoke all on function admin_list_profiles(),
  admin_set_profile(uuid, text, text),
  admin_update_product(uuid, numeric, integer, integer, boolean),
  admin_archive_product(uuid),
  admin_set_cafe_stock(uuid, uuid, numeric, timestamptz),
  admin_send_notification(text, uuid, text, text),
  admin_delete_account(uuid)
  from public, anon;
grant execute on function admin_list_profiles(),
  admin_set_profile(uuid, text, text),
  admin_update_product(uuid, numeric, integer, integer, boolean),
  admin_archive_product(uuid),
  admin_set_cafe_stock(uuid, uuid, numeric, timestamptz),
  admin_send_notification(text, uuid, text, text),
  admin_delete_account(uuid)
  to authenticated;
-- Re-assert cancel_order's privileges for section-only application
-- (create-or-replace already preserves them; this keeps the section
-- self-describing and repairs any earlier manual revoke).
revoke all on function cancel_order(uuid) from public, anon;
grant execute on function cancel_order(uuid) to authenticated;

-- ------------------------------------- audit: direct admin table writes
-- Orders / plans / subscriptions are the tables an admin writes directly
-- through PostgREST under existing RLS (order status, plan CRUD,
-- subscription assignment), so triggers are their audit path. The RPCs
-- above write profiles/products/cafe_stock/notifications, which have no
-- audit triggers, so nothing is logged twice; an admin cancelling via
-- cancel_order() is logged once here, as an order status change.
-- Only admin-actor changes are logged: merchant/cafe order updates and
-- service-role/SQL-editor writes (auth.uid() null, is_admin() false --
-- including the PR8 plan seed on re-run) leave no audit row.
-- Order details are deliberately minimal (status transition only, no
-- client_name/items copy); plan/subscription rows carry no personal data,
-- so their full old/new rows are recorded.
create or replace function audit_admin_direct_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare entity text; act text; eid text; details jsonb;
begin
  if is_admin() then
    entity := case tg_table_name
                when 'orders' then 'order'
                when 'subscription_plans' then 'subscription_plan'
                else 'subscription' end;
    if tg_op = 'INSERT' then
      eid := new.id::text;
      act := entity || '_insert';
      details := jsonb_build_object('new', to_jsonb(new));
    elsif tg_op = 'UPDATE' then
      eid := new.id::text;
      if tg_table_name = 'orders' then
        act := 'order_status_update';
        details := jsonb_build_object('code_no', new.code_no,
                                      'old_status', old.status,
                                      'new_status', new.status);
      else
        act := entity || '_update';
        details := jsonb_build_object('old', to_jsonb(old),
                                      'new', to_jsonb(new));
      end if;
    else  -- DELETE
      eid := old.id::text;
      act := entity || '_delete';
      details := jsonb_build_object('old', to_jsonb(old));
    end if;
    perform write_audit(act, entity, eid, details);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function audit_admin_direct_change()
  from public, anon, authenticated;

drop trigger if exists orders_audit_admin on orders;
create trigger orders_audit_admin after update of status on orders
  for each row when (old.status is distinct from new.status)
  execute function audit_admin_direct_change();

drop trigger if exists subscription_plans_audit_admin on subscription_plans;
create trigger subscription_plans_audit_admin
  after insert or update or delete on subscription_plans
  for each row execute function audit_admin_direct_change();

drop trigger if exists subscriptions_audit_admin on subscriptions;
create trigger subscriptions_audit_admin
  after insert or update or delete on subscriptions
  for each row execute function audit_admin_direct_change();

-- Vision schema applied live 2026-12-20 (4 migrations)
create table public.waste_logs (
 id uuid primary key default gen_random_uuid(),
 cafe_id uuid not null references public.profiles(id),
 material text not null check (length(trim(material))>0),
 quantity numeric not null check (quantity>0),
 unit_cost numeric not null default 0 check (unit_cost>=0),
 waste_type text not null check (waste_type in ('recipe','accidental','normal')),
 reason text check (reason in ('dropped','broken','spilled','expired','damaged','other')),
 note text,
 occurred_at timestamptz,
 waste_pct numeric check (waste_pct>=0 and waste_pct<=100),
 base_quantity numeric check (base_quantity>0),
 created_at timestamptz not null default now());
alter table public.waste_logs enable row level security;
create policy waste_own on public.waste_logs for all to authenticated
 using (cafe_id=(select auth.uid()) and my_role()='cafe')
 with check (cafe_id=(select auth.uid()) and my_role()='cafe');
create policy waste_admin_read on public.waste_logs for select to authenticated using (is_admin());
revoke all on public.waste_logs from anon, authenticated;
grant select, insert, update on public.waste_logs to authenticated;
create table public.delivery_handshakes (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references public.orders(id),
 otp_hash text not null,
 qa_quantity boolean, qa_quality boolean, qa_packaging boolean,
 confirmed_at timestamptz, created_at timestamptz not null default now());
alter table public.delivery_handshakes enable row level security;
create policy handshake_read on public.delivery_handshakes for select to authenticated
 using (is_admin() or exists(select 1 from public.orders o where o.id=order_id and (o.cafe_id=(select auth.uid()) or o.merchant_id=(select auth.uid()))));
revoke all on public.delivery_handshakes from anon, authenticated;
grant select on public.delivery_handshakes to authenticated;
create or replace function public.create_delivery_handshake(p_order_id uuid,p_otp text,p_qa_quantity boolean default null,p_qa_quality boolean default null,p_qa_packaging boolean default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid;
begin
 if p_otp is null or length(p_otp)<4 then raise exception 'otp too short'; end if;
 if not exists(select 1 from orders where id=p_order_id and (cafe_id=auth.uid() or is_admin())) then raise exception 'not your order'; end if;
 insert into delivery_handshakes(order_id,otp_hash,qa_quantity,qa_quality,qa_packaging)
 values(p_order_id,encode(extensions.digest(p_otp,'sha256'),'hex'),p_qa_quantity,p_qa_quality,p_qa_packaging)
 on conflict(order_id) do update set otp_hash=excluded.otp_hash,qa_quantity=excluded.qa_quantity,qa_quality=excluded.qa_quality,qa_packaging=excluded.qa_packaging
   where delivery_handshakes.confirmed_at is null
 returning id into v_id;
 if v_id is null then raise exception 'already confirmed'; end if;
 return v_id;
end $$;
create or replace function public.confirm_delivery(p_order_id uuid,p_otp text)
returns boolean language plpgsql security definer set search_path=public as $$
declare n int;
begin
 if not exists(select 1 from orders where id=p_order_id and (cafe_id=auth.uid() or is_admin())) then raise exception 'not your order'; end if;
 update delivery_handshakes set confirmed_at=now()
  where order_id=p_order_id and confirmed_at is null
    and otp_hash=encode(extensions.digest(coalesce(p_otp,''),'sha256'),'hex');
 get diagnostics n=row_count;
 return n=1;
end $$;
revoke all on function public.create_delivery_handshake(uuid,text,boolean,boolean,boolean),public.confirm_delivery(uuid,text) from public,anon;
grant execute on function public.create_delivery_handshake(uuid,text,boolean,boolean,boolean),public.confirm_delivery(uuid,text) to authenticated;
create table public.wallet_transactions (
 id uuid primary key default gen_random_uuid(),
 establishment_id uuid not null references public.profiles(id),
 amount numeric not null check (amount<>0),
 method text not null check (method in ('instapay','mobile_wallet','cash')),
 reference text, invoice_ref text,
 created_at timestamptz not null default now());
alter table public.wallet_transactions enable row level security;
create policy wallet_own on public.wallet_transactions for all to authenticated
 using (establishment_id=(select auth.uid()))
 with check (establishment_id=(select auth.uid()));
create policy wallet_admin_read on public.wallet_transactions for select to authenticated using (is_admin());
revoke all on public.wallet_transactions from anon, authenticated;
grant select, insert, update on public.wallet_transactions to authenticated;
alter table public.profiles add column if not exists lat double precision check (lat is null or lat between -90 and 90);
alter table public.profiles add column if not exists lng double precision check (lng is null or lng between -180 and 180);
alter table public.products add column if not exists clearance_discount_pct numeric
 check (clearance_discount_pct is null or clearance_discount_pct between 0 and 90);
create or replace function public.enforce_clearance_floor() returns trigger
language plpgsql set search_path=public as $$
begin
 if new.clearance_discount_pct is not null and new.price*(1-new.clearance_discount_pct/100) < coalesce(new.cost,0) then
   raise exception 'clearance price below cost';
 end if;
 return new;
end $$;
drop trigger if exists products_clearance_floor on public.products;
create trigger products_clearance_floor before insert or update on public.products
 for each row execute function public.enforce_clearance_floor();
-- Supabase Realtime for live dashboards (applied 2026-12-28 as
-- migration kargo_realtime_live). RLS stays exactly as-is: Realtime
-- only delivers rows the subscriber's SELECT policies already allow
-- (own cafe/merchant rows; admin where policies grant read-all).
-- replica identity full so UPDATE/DELETE events carry the old row
-- for filtering; tables are small operational tables.
do $$
declare t text;
begin
  foreach t in array array[
    'notifications','orders','order_items','cafe_stock','products',
    'support_threads','support_messages']
  loop
    execute format('alter table public.%I replica identity full', t);
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public' and tablename = t) then
      execute format(
        'alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Catalog security-definer view fix (approved by Youssef 2026-12-29,
-- applied live as migration kargo_catalog_security_invoker): the catalog
-- view is security_invoker over catalog_rows() above; no policy widened,
-- cost never leaves products, anon keeps no grant on view or function.
