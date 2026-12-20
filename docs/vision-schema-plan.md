# Vision schema plan — awaiting Youssef approval (NOT applied)

Client/Python/local parts shipped in ops.js, ops.py, ops-ui.js. The items
below need live Supabase schema changes, so they are prepared here only.
Apply each as its own migration with rollback tests, RLS on every table,
no RLS widening, no data deletion.

## 1. Waste log
```sql
create table public.waste_logs (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.profiles(id),
  material text not null, quantity numeric not null check (quantity > 0),
  unit_cost numeric not null default 0 check (unit_cost >= 0),
  waste_type text not null check (waste_type in ('recipe','accidental')),
  created_at timestamptz not null default now());
alter table public.waste_logs enable row level security;
-- policy: cafe reads/writes own rows; admin reads all.
```

## 2. Incoming QA + OTP delivery handshake
```sql
create table public.delivery_handshakes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  otp_hash text not null,               -- hash only, never the raw code
  qa_quantity boolean, qa_quality boolean, qa_packaging boolean,
  confirmed_at timestamptz, created_at timestamptz not null default now());
alter table public.delivery_handshakes enable row level security;
-- RPC confirm_delivery(order_id, otp): verifies hash server-side,
-- sets confirmed_at once, rejects reuse; cafe owner or admin only.
```

## 3. Kargo Wallet ledger (references only, no gateway)
```sql
create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.profiles(id),
  amount numeric not null, method text not null
    check (method in ('instapay','mobile_wallet','cash')),
  reference text, invoice_ref text,
  created_at timestamptz not null default now());
alter table public.wallet_transactions enable row level security;
-- policy: owner reads/writes own rows; admin reads all.
-- Commission rate stays in subscription_plans/admin settings, not hardcoded.
```

## 4. Merchant geo + clearance
```sql
alter table public.profiles add column if not exists lat double precision;
alter table public.profiles add column if not exists lng double precision;
alter table public.products add column if not exists clearance_discount_pct numeric
  check (clearance_discount_pct is null or clearance_discount_pct between 0 and 90);
-- Clearance price must stay >= cost: enforce in RPC/trigger, not only UI.
```

## Approval needed
Say "apply vision schema" and each block ships as a separate migration
with before/after row counts and rollback functional tests, like the
security fixes. Until then the UI keeps these records locally per account
and says so honestly.
