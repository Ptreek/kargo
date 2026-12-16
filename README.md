# Kargo – B2B supply chain for cafes & suppliers

Static front-end (`index.html`, `caffe.html`, `merchant.html`, `admin.html`) +
a Python cashier connector (`cashier_sync.py`) that turns daily sales CSVs
into product consumption logs in Supabase.

A "material" a cafe consumes **is** a supplier product: recipes, inventory
logs and cafe stock all reference `products`. There is no wallet.

## Run
- Front-end: open `index.html` (or serve with `python -m http.server`).
- Cashier connector: `pip install -r requirements.txt`, copy `.env.example`
  to `.env`, then:
  - `python cashier_sync.py <cafe_uuid> sales.csv` (CSV columns:
    `item_name,quantity_sold[,date]`)
  - `python cashier_sync.py <cafe_uuid> --watch ./exports --every 300`
  - `python main.py <cafe_uuid> sales.csv 2026-06-06` still works; it is a
    thin wrapper around the same sync.

Re-running a sync for the same day is safe: only the change since the last
run is deducted from cafe stock, atomically, via the `apply_consumption`
database function.

## Setup (Supabase)
1. Back up the project, then run the **root** `schema.sql` in
   Supabase > SQL Editor. (`supabase/schema.sql` is deprecated and refuses
   to run.) Legacy recipe/inventory rows pointing at the old `raw_materials`
   table are removed by the migration; wallet tables are locked down but not
   dropped — drop them manually once you confirm nothing needs them.
2. Authentication > Providers > Email: keep enabled. For testing you can turn
   off "Confirm email".
3. Authentication > URL Configuration: add your site URL.
4. Open `login.html`, create a **Cafe** account and a **Supplier** account.
   Each is sent to its own dashboard.
5. To promote an admin (SQL Editor):
   `update profiles set role = 'admin' where id = '<user uuid>';`

## Security notes
- **Rotate the Supabase service key.** Env files (`db.env`, `.env`,
  `kargo.env`) were committed on 2026-12-10 and later deleted, but they remain
  in git history. Treat that key as compromised: rotate it in
  Supabase > Project Settings > API Keys, and purge the files from history
  (e.g. `git filter-repo`) or recreate the repository.
- Only the publishable key lives in the web app (`kargo.js`); security comes
  from Row Level Security plus role checks. Orders are created only through
  `place_order` / `place_orders`, which verify the merchant, price and stock
  in the database. Checkout is atomic across merchants and idempotent.
- Page guards (`requireAuth`) are only for UX; RLS is the real protection.
- The service key in `.env` bypasses RLS. Keep it server-side only, never in
  the web app or in git (`.gitignore` covers `*.env` except `.env.example`).
