-- Kargo schema. Run once in Supabase > SQL Editor. Safe to re-run.
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null check (role in ('cafe','merchant')),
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

-- Row Level Security: every user sees only their own rows
alter table profiles enable row level security;
alter table wallets enable row level security;
alter table wallet_transactions enable row level security;
alter table products enable row level security;
alter table orders enable row level security;

drop policy if exists own_profile on profiles;
create policy own_profile on profiles for select to authenticated using (id = auth.uid());
drop policy if exists own_wallet on wallets;
create policy own_wallet on wallets for select to authenticated using (owner_id = auth.uid());   -- no write policy: balances change only via the functions below
drop policy if exists own_trx on wallet_transactions;
create policy own_trx on wallet_transactions for select to authenticated using (owner_id = auth.uid());
drop policy if exists own_products on products;
create policy own_products on products for all to authenticated using (merchant_id = auth.uid()) with check (merchant_id = auth.uid());
drop policy if exists merchant_orders on orders;
create policy merchant_orders on orders for select to authenticated using (merchant_id = auth.uid() or cafe_id = auth.uid());
drop policy if exists merchant_update_orders on orders;
create policy merchant_update_orders on orders for update to authenticated using (merchant_id = auth.uid()) with check (merchant_id = auth.uid());
drop policy if exists cafe_insert_orders on orders;
create policy cafe_insert_orders on orders for insert to authenticated with check (cafe_id = auth.uid());

-- New user -> profile + wallet. Role is limited to cafe/merchant (never admin).
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role','cafe');
begin
  if r not in ('cafe','merchant') then r := 'cafe'; end if;
  insert into profiles(id, role, org_name) values (new.id, r, left(coalesce(new.raw_user_meta_data->>'org_name',''),100));
  insert into wallets(owner_id) values (new.id);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Atomic money operations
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
