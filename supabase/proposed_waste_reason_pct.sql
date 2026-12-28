-- Waste reason / timing / normal in-use waste % (approved by Youssef 2026-12-28,
-- applied live as migration kargo_waste_reason_pct). Additive only; RLS unchanged.
alter table public.waste_logs
  add column if not exists reason text
    check (reason in ('dropped','broken','spilled','expired','damaged','other')),
  add column if not exists note text,
  add column if not exists occurred_at timestamptz,
  add column if not exists waste_pct numeric
    check (waste_pct >= 0 and waste_pct <= 100),
  add column if not exists base_quantity numeric
    check (base_quantity > 0);
alter table public.waste_logs drop constraint if exists waste_logs_waste_type_check;
alter table public.waste_logs add constraint waste_logs_waste_type_check
  check (waste_type in ('recipe','accidental','normal'));
