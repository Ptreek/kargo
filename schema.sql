-- Kargo schema. Run once in Supabase > SQL Editor. Safe to re-run (idempotent).
-- Covers BOTH halves of the project:
--   * web app  (login.html / caffe.html / merchant.html): profiles, wallets, products, orders
--   * main.py  (consumption calculator): raw_materials, menu_items, recipe_ingredients, inventory_logs

-- ---------------------------------------------------------------- web app tables
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null check (role in ('cafe','merchant','admin')),
  org_name text not null default '' check (char_length(org_name) <= 100),
  created_at timestamptz default now()
);
create table if not exists wallets (
  owner_id uuid primary key references auth.users on delete cascade,
  balance numeric(12,2) not null default 0 check (balance >= 0),
  due     numeric(12,2) not null default 0 check (due >= 0)
);
create table if not exists wallet_transactions (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users on delete cascade,
  type text not null check (type in ('topup','due_payment')),
  amount numeric(12,2) not null check (amount > 0),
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
  created_at timestamptz default now(),
  unique (merchant_id, sku)
);

-- An older prototype had a different `orders` table (supplier_id/PENDING/...). Keep it, renamed, instead of dropping it.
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
  status text not null default 'New' check (status in ('New','Preparing','Shipped','Delivered')),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  created_at timestamptz default now()
);

-- ---------------------------------------------------------------- main.py tables
create table if not exists raw_materials (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid references auth.users on delete set null,
  name varchar not null,
  unit varchar not null check (unit in ('liter','kg','piece','box')),
  price numeric not null,
  created_at timestamptz default now()
);
create table if not exists menu_items (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid references auth.users on delete cascade,
  item_name varchar not null,
  created_at timestamptz default now()
);
create table if not exists recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid references menu_items on delete cascade,
  material_id  uuid references raw_materials on delete cascade,
  quantity numeric not null
);
create table if not exists inventory_logs (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid references auth.users on delete cascade,
  material_id uuid references raw_materials on delete cascade,
  log_date date not null,
  consumed_quantity  numeric default 0,
  predicted_quantity numeric default 0,
  created_at timestamptz default now(),
  unique (cafe_id, material_id, log_date)      -- required by main.py's upsert
);

-- Older prototype pointed these at a standalone `merchants` table; point them at auth.users like the rest of the app.
do $$
declare r record;
begin
  for r in select * from (values
      ('menu_items','cafe_id','menu_items_cafe_id_fkey','cascade'),
      ('inventory_logs','cafe_id','inventory_logs_cafe_id_fkey','cascade'),
      ('raw_materials','supplier_id','raw_materials_supplier_id_fkey','set null')) v(t,c,n,act)
  loop
    if exists (select 1 from pg_constraint where conname = r.n and conrelid = ('public.'||r.t)::regclass
               and confrelid <> 'auth.users'::regclass) then
      execute format('alter table public.%I drop constraint %I', r.t, r.n);
      execute format('alter table public.%I add constraint %I foreign key (%I) references auth.users(id) on delete %s',
                     r.t, r.n, r.c, r.act);
    end if;
  end loop;
end $$;

-- indexes on foreign keys / filters
create index if not exists idx_orders_merchant      on orders(merchant_id);
create index if not exists idx_orders_cafe          on orders(cafe_id);
create index if not exists idx_wallet_trx_owner     on wallet_transactions(owner_id);
create index if not exists idx_menu_items_cafe      on menu_items(cafe_id);
create index if not exists idx_raw_materials_sup    on raw_materials(supplier_id);
create index if not exists idx_recipe_menu_item     on recipe_ingredients(menu_item_id);
create index if not exists idx_recipe_material      on recipe_ingredients(material_id);
create index if not exists idx_inv_logs_material    on inventory_logs(material_id);

-- ---------------------------------------------------------------- Row Level Security
alter table profiles            enable row level security;
alter table wallets             enable row level security;
alter table wallet_transactions enable row level security;
alter table products            enable row level security;
alter table orders              enable row level security;
alter table raw_materials       enable row level security;
alter table menu_items          enable row level security;
alter table recipe_ingredients  enable row level security;
alter table inventory_logs      enable row level security;

drop policy if exists own_profile on profiles;
create policy own_profile on profiles for select to authenticated using (id = (select auth.uid()));
drop policy if exists own_wallet on wallets;
create policy own_wallet on wallets for select to authenticated using (owner_id = (select auth.uid()));   -- no write policy: balances change only via the functions below
drop policy if exists own_trx on wallet_transactions;
create policy own_trx on wallet_transactions for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists own_products on products;
create policy own_products on products for all to authenticated using (merchant_id = (select auth.uid())) with check (merchant_id = (select auth.uid()));

drop policy if exists merchant_orders on orders;
create policy merchant_orders on orders for select to authenticated using (merchant_id = (select auth.uid()) or cafe_id = (select auth.uid()));
drop policy if exists merchant_update_orders on orders;
create policy merchant_update_orders on orders for update to authenticated using (merchant_id = (select auth.uid())) with check (merchant_id = (select auth.uid()));
drop policy if exists cafe_insert_orders on orders;
create policy cafe_insert_orders on orders for insert to authenticated with check (cafe_id = (select auth.uid()));

drop policy if exists read_materials on raw_materials;
create policy read_materials on raw_materials for select to authenticated using (true);                    -- supplier catalogue is visible to signed-in users
drop policy if exists own_materials on raw_materials;
create policy own_materials on raw_materials for all to authenticated using (supplier_id = (select auth.uid())) with check (supplier_id = (select auth.uid()));
drop policy if exists own_menu on menu_items;
create policy own_menu on menu_items for all to authenticated using (cafe_id = (select auth.uid())) with check (cafe_id = (select auth.uid()));
drop policy if exists own_recipes on recipe_ingredients;
create policy own_recipes on recipe_ingredients for all to authenticated
  using      (exists (select 1 from menu_items m where m.id = menu_item_id and m.cafe_id = (select auth.uid())))
  with check (exists (select 1 from menu_items m where m.id = menu_item_id and m.cafe_id = (select auth.uid())));
drop policy if exists own_inventory on inventory_logs;
create policy own_inventory on inventory_logs for all to authenticated using (cafe_id = (select auth.uid())) with check (cafe_id = (select auth.uid()));

-- Defense in depth: table privileges, on top of RLS.
revoke all on profiles, wallets, wallet_transactions, products, orders, raw_materials, menu_items, recipe_ingredients, inventory_logs from anon;
revoke insert, update, delete on profiles, wallets, wallet_transactions from authenticated;   -- read-only from the browser
revoke update on orders from authenticated;
grant  update (status) on orders to authenticated;                                            -- a supplier may only change an order's status, never its value/items

-- The old prototype's public read policy exposed supplier/cafe phone numbers to anonymous visitors.
do $$ begin
  if to_regclass('public.merchants') is not null then
    drop policy if exists "Enable read access for all users" on public.merchants;
    revoke all on public.merchants from anon;
  end if;
end $$;

-- ---------------------------------------------------------------- signup trigger
-- New user -> profile + wallet. Role is limited to cafe/merchant (never admin).
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role','cafe');
begin
  if r not in ('cafe','merchant') then r := 'cafe'; end if;
  insert into profiles(id, role, org_name) values (new.id, r, left(coalesce(new.raw_user_meta_data->>'org_name',''),100)) on conflict do nothing;
  insert into wallets(owner_id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Users created before the trigger existed get their profile + wallet now.
insert into profiles(id, role, org_name)
  select id, case when raw_user_meta_data->>'role' in ('cafe','merchant') then raw_user_meta_data->>'role' else 'cafe' end,
         left(coalesce(raw_user_meta_data->>'org_name',''),100) from auth.users on conflict do nothing;
insert into wallets(owner_id) select id from auth.users on conflict do nothing;

-- ---------------------------------------------------------------- atomic money / stock operations
-- DEMO ONLY: in production wallet_topup must be called by a payment-gateway webhook (service role), not by the user.
create or replace function wallet_topup(p_amount numeric) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_amount is null or p_amount < 100 or p_amount > 100000 then raise exception 'invalid amount'; end if;
  update wallets set balance = balance + p_amount where owner_id = auth.uid();
  if not found then raise exception 'wallet not found'; end if;
  insert into wallet_transactions(owner_id, type, amount) values (auth.uid(), 'topup', p_amount);
end $$;

create or replace function wallet_pay_due(p_amount numeric) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_amount is null or p_amount <= 0 then raise exception 'invalid amount'; end if;
  update wallets set balance = balance - p_amount, due = due - p_amount
   where owner_id = auth.uid() and balance >= p_amount and due >= p_amount;
  if not found then raise exception 'insufficient balance or amount exceeds due'; end if;
  insert into wallet_transactions(owner_id, type, amount) values (auth.uid(), 'due_payment', p_amount);
end $$;

create or replace function add_stock(p_product uuid, p_qty integer) returns void language sql set search_path = public as $$
  update products set stock = stock + p_qty where id = p_product and merchant_id = auth.uid() and p_qty > 0;
$$;

revoke all on function wallet_topup(numeric), wallet_pay_due(numeric), add_stock(uuid, integer) from public, anon;
grant execute on function wallet_topup(numeric), wallet_pay_due(numeric), add_stock(uuid, integer) to authenticated;
-- handle_new_user() only runs as a trigger; nobody should call it through the API.
revoke all on function handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------- roles: cafe / merchant / admin
-- Older projects were created with a CHECK that only allowed cafe/merchant; widen it to include admin.
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check check (role in ('cafe','merchant','admin'));

-- True when the signed-in user is an admin. SECURITY DEFINER so it can read profiles without recursing into RLS.
create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;
revoke all on function is_admin() from public, anon;
grant execute on function is_admin() to authenticated;

-- Admins can read everything and move orders along. Nobody can become admin through the API:
-- signup clamps the role to cafe/merchant (handle_new_user) and profiles has no write grant for authenticated.
-- To promote someone (run in the SQL Editor):  update profiles set role = 'admin' where id = '<user uuid>';
do $$ declare t text; begin
  foreach t in array array['profiles','wallets','wallet_transactions','products','orders',
                           'raw_materials','menu_items','recipe_ingredients','inventory_logs'] loop
    execute format('drop policy if exists admin_read on %I', t);
    execute format('create policy admin_read on %I for select to authenticated using (is_admin())', t);
  end loop;
end $$;
drop policy if exists admin_update_orders on orders;
create policy admin_update_orders on orders for update to authenticated using (is_admin()) with check (is_admin());

-- ---------------------------------------------------------------- API role privileges
-- Newer Supabase projects do NOT auto-grant table access to the API roles. Without these grants every request
-- fails with 403 (permission denied) even though the RLS policies are correct. RLS then limits rows per user.
revoke all on all tables in schema public from anon, authenticated;
grant select on profiles, wallets, wallet_transactions to authenticated;                       -- read-only from the browser
grant select, insert, update, delete on products, raw_materials, menu_items, recipe_ingredients, inventory_logs to authenticated;
grant select, insert on orders to authenticated;
grant update (status) on orders to authenticated;                                              -- only the status may change
grant select, insert, update, delete on all tables in schema public to service_role;           -- main.py (server-side key)
grant usage, select on all sequences in schema public to service_role;

-- ---------------------------------------------------------------- v2: wallet removed, catalogue + server-side ordering
drop function if exists wallet_topup(numeric);
drop function if exists wallet_pay_due(numeric);
drop table if exists wallet_transactions;
drop table if exists wallets;

create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role','cafe');
begin
  if r not in ('cafe','merchant') then r := 'cafe'; end if;
  insert into profiles(id, role, org_name) values (new.id, r, left(coalesce(new.raw_user_meta_data->>'org_name',''),100)) on conflict do nothing;
  return new;
end $$;
revoke all on function handle_new_user() from public, anon, authenticated;

-- Supplier catalogue for cafes: no cost column, only in-stock items, includes the supplier's name.
create or replace view catalog with (security_invoker = false) as
  select p.id, p.merchant_id, p.sku, p.name_ar, p.name_en, p.stock, p.price, pr.org_name as supplier
  from products p join profiles pr on pr.id = p.merchant_id
  where p.stock > 0;
revoke all on catalog from public, anon;
grant select on catalog to authenticated;

-- Orders are created ONLY here: price and stock are checked in the database, never trusted from the browser.
create or replace function place_order(p_merchant uuid, p_items jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare it jsonb; q int; r record; total numeric := 0; txt text := ''; cafe text; oid uuid;
begin
  select org_name into cafe from profiles where id = auth.uid() and role = 'cafe';
  if not found then raise exception 'only cafes can place orders'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'invalid items'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    q := (it->>'qty')::int;
    if q is null or q < 1 or q > 1000 then raise exception 'invalid quantity'; end if;
    update products set stock = stock - q
      where id = (it->>'id')::uuid and merchant_id = p_merchant and stock >= q
      returning name_en, price into r;
    if not found then raise exception 'item unavailable or not enough stock'; end if;
    total := total + r.price * q;
    txt := txt || r.name_en || ' x' || q || ', ';
  end loop;
  insert into orders(merchant_id, cafe_id, client_name, items, value)
    values (p_merchant, auth.uid(), coalesce(nullif(cafe,''),'Cafe'), left(rtrim(txt, ', '), 300), total)
    returning id into oid;
  return oid;
end $$;
revoke all on function place_order(uuid, jsonb) from public, anon;
grant execute on function place_order(uuid, jsonb) to authenticated;
drop policy if exists cafe_insert_orders on orders;
revoke insert on orders from authenticated;
