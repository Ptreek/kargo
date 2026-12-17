# Kargo — latest changes

## 2026-12-17 — Sample data + cashier-sync setup from the UI

Problem: a fresh cafe opening the platform saw
«لا توجد بيانات استهلاك بعد — اربط الكاشير بـ cashier_sync.py» and an empty
dashboard, with no in-app way to set the cashier link up.

### Sample (demo) data
- New `demo.js` holds built-in sample data in the exact shape of the
  `cafe_insights()` / `merchant_demand()` RPCs (espresso beans, milk, sugar,
  paper cups, vanilla syrup), plus a demo menu (Latte/Cappuccino recipes).
- Cafe dashboard (`caffe.html`): when there is no real consumption data yet,
  the smart-suggestions table and coverage chart show the sample rows,
  clearly labelled «بيانات تجريبية» in a banner. Demo rows are read-only:
  on-hand editing and add-to-cart are disabled, and "add all suggestions"
  still only uses real rows.
- Supplier dashboard (`merchant.html`): same idea for the demand forecast
  when no cafe has real usage yet.
- Demo data is **client-side only** — it is never written to Supabase, so no
  fake rows pollute live data, and it works before the new `schema.sql` is
  applied. Real data replaces it automatically; it can also be hidden with
  the banner button (choice remembered in `localStorage`).

### Cashier-sync setup in the UI
- New **ربط الكاشير (kargo sync)** section on the cafe dashboard:
  - Connection status (connected / not connected yet) and last sync date
    (latest `inventory_logs.log_date`).
  - Cafe ID shown with a copy button (this is the `<cafe_uuid>` argument
    for `cashier_sync.py`).
  - Cashier/branch name and sales export folder fields, saved locally.
  - Generate a sync key (local pairing identifier — not a Supabase
    credential; it grants no access by itself).
  - One-click downloads: a ready `.env` config (with a placeholder for
    `SUPABASE_SERVICE_KEY`, to be filled in on the sync machine only) and a
    14-day `sample_sales.csv` ending today, so it lands inside the
    insights window when synced for real.
  - The exact commands to run, filled in with the cafe's ID and folder.
  - CSV preview: pick a cashier sales file to validate its columns and see
    per-item totals before connecting (file is not uploaded or saved).
  - "عرض البيانات التجريبية" button to turn the sample data back on.

### Docs
- `README.md`: full local-run instructions — prerequisites (browser,
  Python 3.10+, Git; no Node/build step), serving the front-end with
  `python -m http.server 8000`, installing connector deps
  (`supabase`, `python-dotenv` from `requirements.txt`), `.env` setup,
  sample/continuous sync commands, and how to run the tests.

### Still manual (unchanged)
- Rotate the Supabase service key (exposed in git history on 2026-12-10).
- Back up the live project and apply the root `schema.sql`, then smoke-test
  cafe/supplier accounts — real sync data needs `apply_consumption`,
  `cafe_insights`, `inventory_logs`, etc. from that schema.
- `SUPABASE_SERVICE_KEY` must be pasted into the downloaded `.env` on the
  cashier machine only; it is never entered in the web UI.
