# OneClick sync agent — DRAFT, do not install yet

Status: draft for review. **No install, no publish, no cafe-database change
without explicit approval from Youssef and miles, plus the cafe owner /
OneClick technician for anything on the cashier PC.** Sync interval approved
by Youssef on 2026-12-31: **every 15 minutes**.

## What it does

`oneclick_sync_agent.py` runs on the cashier PC, reads an aggregated daily
sales view from the local OneClick SQL Server database (`Restaurant`), and
posts consumption to kargo with the cafe's own sync token
(`sync_menu` + `apply_consumption_token`). Nobody downloads or sends a file
by hand. Outbound HTTPS only — no inbound ports, SQL Server never exposed.

- Every 15 minutes it re-reads the last 7 days of daily aggregates, so a
  closed/offline PC catches up and late returns/corrections replace the
  day's absolute quantities (kargo deducts only the delta; re-sending never
  double-deducts).
- Unchanged data is skipped by local fingerprint; a day counts as synced
  only after kargo confirms.
- Offline queue backup: before any network call, the aggregated sales
  snapshot is saved atomically to `.oneclick_sync_queue.json` beside the
  state file, with a `.bak` mirror (corrupt main file recovers from the
  mirror). If the PC/kargo is offline or the agent crashes mid-pass, queued
  days survive beyond the 7-day read window and replay next pass — fresh
  reads win for overlapping days, re-posting is idempotent, and the queue
  (plus mirror) is cleared only after kargo confirms. Queued days older
  than 30 days are pruned with a loud log warning. The queue holds item/day
  quantities only — no token or credentials. `--queue` overrides the path;
  `--dry-run` never writes it. Unmatched items (no recipe) also keep the
  queue so they retry after recipes are fixed instead of being dropped.
- Only aggregated columns leave the machine: date, item code/name, category,
  quantity, unit price, total, discount. No customers, phones, payments,
  cost, or credentials. Logs hold time/counts/outcomes only.
- The agent refuses to start if `SUPABASE_SERVICE_KEY` is present or the SQL
  login is `sa`. The cafe token is scoped to one cafe and revocable.

## View contract (technician creates this, we never write to the cafe DB)

One read-only view, e.g. `dbo.kargo_daily_sales`, with columns:
`sale_date, item_code, item_name, category, quantity_sold, unit_price,
total_amount, discount_amount` — one row per item per day, returns netted
or signed consistently, matching the «تجميع بالأصناف» report totals.
Template with placeholders: `docs/oneclick-readonly-view.sql`. The kargo SQL
login gets `SELECT` on this view only — not `db_datareader`, never `sa`.

## Install checklist (only after all approvals)

1. Cafe owner + OneClick technician agree; note Windows version, SQL
   instance/version, admin rights, day-close time, internet stability.
2. Technician creates the view + read-only login; verify one full day
   against the «تجميع بالأصناف» report (quantity, total, discount).
3. Issue the cafe sync token in the kargo dashboard (shown once); store env
   on the PC encrypted for the Windows account (DPAPI), never in the repo.
4. Install Python + pyodbc + ODBC driver compatible with that Windows.
5. `python oneclick_sync_agent.py --once --dry-run` first; check counts.
6. Scheduled task every 15 minutes running `--once` (simpler to remove than
   a service), e.g. `schtasks /Create /SC MINUTE /MO 15 /TN "kargo-oneclick-sync" /TR "...python.exe ...oneclick_sync_agent.py --once"`.
   `--watch` (900s loop) is the fallback if scheduling is unavailable.
7. Shadow-run 3–7 days comparing against OneClick reports before trusting
   the numbers for ordering decisions.
8. Rollback: delete the scheduled task, revoke the cafe token, remove the
   local state/queue files, drop the
   read-only login/view. Nothing on the PC or in kargo is left half-open.

## Open items before install

- Real table/view mapping from a read-only schema exploration (names only).
- Item-code → kargo menu/recipe mapping confirmation with the cafe.
- «Last sync» visibility/alert in kargo when the agent goes silent.
- Miles review + explicit publish approval; Youssef approval to install.
