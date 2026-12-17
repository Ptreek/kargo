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
  created_at timestamptz default now()
);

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
  select role from profiles where id = auth.uid();
$$;
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;
revoke all on function my_role(), is_admin() from public, anon;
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
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role','cafe');
begin
  if r not in ('cafe','merchant') then r := 'cafe'; end if;
  insert into profiles(id, role, org_name)
    values (new.id, r, left(coalesce(new.raw_user_meta_data->>'org_name',''),100))
  on conflict do nothing;
  return new;
end $$;
revoke all on function handle_new_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();
insert into profiles(id, role, org_name)
  select id,
         case when raw_user_meta_data->>'role' in ('cafe','merchant')
              then raw_user_meta_data->>'role' else 'cafe' end,
         left(coalesce(raw_user_meta_data->>'org_name',''),100)
  from auth.users on conflict do nothing;

-- ---------------------------------------------------------------- catalogue
create or replace view catalog with (security_invoker = false) as
  select p.id, p.merchant_id, p.sku, p.name_ar, p.name_en, p.stock, p.price, p.unit,
         pr.org_name as supplier
  from products p join profiles pr on pr.id = p.merchant_id and pr.role = 'merchant'
  where p.stock > 0;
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
  select org_name into cafe from profiles where id = auth.uid() and role = 'cafe';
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

-- Cancel (cafe, merchant, or admin) with restock, only before shipping.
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
  update products p set stock = p.stock + oi.qty
    from order_items oi where oi.order_id = p_order and p.id = oi.product_id;
  update orders set status = 'Cancelled' where id = p_order;
end $$;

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
-- Keep the old 2-arg signature callable during rollout.
create or replace function place_order(p_merchant uuid, p_items jsonb) returns uuid
language sql security definer set search_path = public as $$
  select place_order(p_merchant, p_items, null::uuid);
$$;
revoke all on function place_order(uuid, jsonb) from public, anon;
grant execute on function place_order(uuid, jsonb) to authenticated;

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
create or replace function apply_consumption(p_cafe uuid, p_day date, p_used jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare line record; old_q numeric; delta numeric; n integer := 0;
begin
  if not exists (select 1 from profiles where id = p_cafe and role = 'cafe') then
    raise exception 'cafe not found';
  end if;
  if jsonb_typeof(p_used) <> 'array' then raise exception 'invalid usage payload'; end if;
  -- Validate every raw line first, so a negative quantity cannot hide inside
  -- the aggregation below.
  if exists (select 1 from jsonb_array_elements(p_used) e
             where coalesce(e->>'material_id','') !~ '^[0-9a-fA-F-]{36}$'
                or coalesce(e->>'quantity','') !~ '^[0-9]+(\.[0-9]+)?$') then
    raise exception 'invalid usage payload';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_cafe::text || ':' || p_day::text));
  -- Aggregate duplicate materials: previously a second line for the same
  -- product overwrote the first, under-logging and under-deducting.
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
    select consumed_quantity into old_q from inventory_logs
     where cafe_id = p_cafe and material_id = line.pid and log_date = p_day
     for update;
    delta := line.qty - coalesce(old_q, 0);
    insert into inventory_logs(cafe_id, material_id, log_date, consumed_quantity, predicted_quantity)
      values (p_cafe, line.pid, p_day, round(line.qty,3), round(line.qty * 1.15, 3))
    on conflict (cafe_id, material_id, log_date) do update
      set consumed_quantity = excluded.consumed_quantity,
          predicted_quantity = excluded.predicted_quantity;
    insert into cafe_stock(cafe_id, product_id, on_hand, updated_at)
      values (p_cafe, line.pid, greatest(0, -delta), now())
    on conflict (cafe_id, product_id) do update
      set on_hand = greatest(0, cafe_stock.on_hand - delta), updated_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function apply_consumption(uuid, date, jsonb) from public, anon, authenticated;
grant execute on function apply_consumption(uuid, date, jsonb) to service_role;

-- =====================================================================
-- ADDITIVE UPDATE (merchant/admin dashboards): product visibility +
-- alert threshold, subscription plans, notifications.
--
-- NOT YET APPLIED to the live Supabase project. Applying this section
-- (or the whole file) to live needs Youssef's explicit approval first.
-- The merchant/admin UIs probe for these columns/tables and degrade
-- gracefully until then (local thresholds, stock-zero delisting,
-- localStorage plan settings), so nothing breaks before application.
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
create or replace view catalog with (security_invoker = false) as
  select p.id, p.merchant_id, p.sku, p.name_ar, p.name_en, p.stock, p.price, p.unit,
         pr.org_name as supplier
  from products p join profiles pr on pr.id = p.merchant_id and pr.role = 'merchant'
  where p.stock > 0 and p.is_active;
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
-- Written ONLY by the order triggers below (security definer); clients can
-- read their own and mark them read. kind+meta keep rendering bilingual.
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('new_order','order_status')),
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
