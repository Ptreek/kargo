-- APPLIED TO LIVE 2026-12-20 (migration kargo_shift_counts_central, version 20261220003111)
-- at Youssef's explicit approval. Central shift-inventory counts;
-- UI is central-first with per-account localStorage fallback.

create table if not exists public.shift_counts (
  id uuid primary key default gen_random_uuid(),
  cafe_id uuid not null references public.profiles(id) on delete cascade,
  material text not null check (length(trim(material)) > 0),
  opening numeric not null default 0 check (opening >= 0),
  received numeric not null default 0 check (received >= 0),
  expected_usage numeric not null default 0 check (expected_usage >= 0),
  closing numeric not null default 0 check (closing >= 0),
  expected_closing numeric generated always as
    (opening + received - expected_usage) stored,
  variance numeric generated always as
    (opening + received - expected_usage - closing) stored,
  unit_cost numeric not null default 0 check (unit_cost >= 0),
  created_at timestamptz not null default now()
);
create index if not exists shift_counts_cafe_created_idx
  on public.shift_counts (cafe_id, created_at desc);

alter table public.shift_counts enable row level security;
revoke all on public.shift_counts from public, anon;
grant select, insert on public.shift_counts to authenticated;
grant select, insert, update, delete on public.shift_counts to service_role;

drop policy if exists shift_counts_cafe_own on public.shift_counts;
create policy shift_counts_cafe_own on public.shift_counts
  for select to authenticated
  using (cafe_id = auth.uid() or public.is_admin());

drop policy if exists shift_counts_cafe_insert on public.shift_counts;
create policy shift_counts_cafe_insert on public.shift_counts
  for insert to authenticated
  with check (cafe_id = auth.uid());
-- No update/delete for authenticated: shift counts are an audit record.
