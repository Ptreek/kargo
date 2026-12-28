# Kargo – B2B supply chain for cafes & suppliers

Live at https://kargo.software/

Static front-end (`index.html`, `caffe.html`, `merchant.html`, `admin.html`) +
a Python cashier connector (`cashier_sync.py`) that turns daily sales CSVs
into product consumption logs in Supabase.

A "material" a cafe consumes **is** a supplier product: recipes, inventory
logs and cafe stock all reference `products`. There is no wallet.

## Recipes, analysis, reports & suggested orders

- Cafe dashboard: define menu items and recipes (ingredient + quantity +
  unit), edit/rename/delete them; cashier sales sync turns them into
  consumption logs.
- Analysis window 7/14/30 days with cover days, lead time and safety-stock %;
  suggested order qty = daily average x (cover + lead) x (1 + safety%) -
  on hand, with the reasoning shown per row and one-click add to cart.
- Reports section: daily average, period totals, top consumed, low-stock
  alerts, daily chart, CSV export.
- Merchant dashboard: aggregated anonymous demand forecast over the same
  window, trend, low-stock cafe counts, top demanded products, incoming
  orders. Demo/sample data is client-side only until real data arrives.

## Forecasting, alerts & subscription plan

- `forecast.js` is a dependency-free forecasting engine that runs in the
  browser: moving average, Holt exponential smoothing, linear trend,
  weekday seasonality, and a real MLP neural network (8-12-1, trained
  in-page with Adam on lag + weekday features). A temporal backtest
  (MAE/MAPE) selects the best model per material; output includes an
  ~80% interval, confidence, consumption anomaly detection, stockout
  risk, and a reorder quantity. With under 10 days of data it falls back
  to a plain average and labels itself as such.
- Cafe, supplier, and admin dashboards surface these forecasts with the
  model name and backtest error shown, plus a notification bell and
  "needs your decision" alerts (low cover, anomalies, new orders).
- Pricing is **dynamic**: trial length and plan prices live in the
  admin-editable `subscription_plans` table and are read at render time
  (signed-out visitors can read active plans). Never hardcode a price or
  trial length in a page; if the value cannot be read, show honest
  no-number wording instead of a placeholder. There is no payment
  gateway — InstaPay/wallet settlements are records and references.
- The root `schema.sql` is the single canonical schema (plans,
  subscriptions, notifications, admin control center, cashier-sync
  tokens, vision/shift-count tables), applied to the live database in
  stages at the owner's approval. `supabase/` keeps the applied
  migration records; see `supabase/README.md`. Live schema changes
  always need the owner's explicit approval first.

## Repository map

The site is served straight from this repo (Cloudflare Pages /
GitHub Pages, no build step), so **root HTML/CSS/JS files are the live
pages** — do not move or rename them without updating every relative
link, the service worker (`sw.js`) cache list, and the contract tests.

| Path | What it is |
| --- | --- |
| `index.html`, `login.html`, `trial.html`, `privacy.html`, `terms.html`, `offline.html` | Public pages (landing, auth, legal, offline) |
| `caffe.html`, `merchant.html`, `admin.html` | Cafe, supplier, and admin dashboards |
| `app.css`, `shared.css`, `sidebar.js`, `theme.js`, `ui.js`, `kargo.js` | Shared styles, sidebar, theme, UI helpers, Supabase client |
| `forecast.js`, `demo.js`, `ops.js`, `ops-ui.js` | Forecasting engine, labelled sample data, operations center |
| `cashier_sync.py`, `main.py`, `ops.py`, `sample_sales.csv`, `requirements.txt` | Cashier connector (main.py is a thin wrapper) and ops helpers |
| `schema.sql` | Canonical database schema |
| `supabase/` | Applied migration records (see its README) |
| `docs/` | Applied schema plans and the open-decisions roadmap (see its README) |
| `tests/` | Python contract/unit tests and Node JS tests |
| `CHANGES.md` | Change log, newest first |

## Run locally

### What you need to install
- **A browser** (Chrome/Edge/Firefox) — the front-end is plain HTML/CSS/JS,
  no Node.js and no build step.
- **Python 3.10 or newer** (https://www.python.org/downloads/) — only needed
  to serve the pages locally and to run the cashier connector. Check with
  `python --version` (Windows) or `python3 --version` (macOS/Linux).
- **Git** (https://git-scm.com/) to clone the repo — or just download the ZIP
  from GitHub.
- Python packages for the connector only, from `requirements.txt`:
  `supabase>=2.0,<3` and `python-dotenv>=1.0,<2` (installed below).

### 1) Front-end (the platform UI)
```sh
git clone https://github.com/Ptreek/kargo.git
cd kargo
python -m http.server 8000        # Windows; use python3 on macOS/Linux
```
Then open http://localhost:8000 in the browser (`index.html` is the landing
page, `login.html` signs in, cafes land on `caffe.html`, suppliers on
`merchant.html`). Serving over http is recommended over opening the files
directly, so login redirects and relative links behave like production.
Stop the server with Ctrl+C. Nothing to install for this part.

Every page has a light/dark **Nile Signal** theme toggle in its header.
The choice is saved in the browser (`localStorage`) and the first visit
follows the device's `prefers-color-scheme`.

The UI talks to the live Supabase project using the publishable key in
`kargo.js`. Until real consumption data exists, the cafe and supplier
dashboards show clearly-labelled **sample/demo data** (client-side only,
never written to the database); it disappears automatically once real
cashier data arrives, and can be hidden with the button on the dashboard.

### 2) Cashier connector (real consumption data)
Easiest path: sign in as a cafe, open **ربط الكاشير (kargo sync)** on the
dashboard, fill in the cashier name/export folder, generate a sync key, and
download the ready-made `.env` config plus a 14-day `sample_sales.csv` from
the UI. The dashboard also shows your Cafe ID, connection status, last sync
date, and the exact commands to run. Then, on the cashier machine:

```sh
cd kargo
python -m venv .venv              # optional but recommended
.venv\Scripts\activate            # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
```
Put the downloaded `.env` next to `cashier_sync.py` — it already carries
the per-cafe `KARGO_SYNC_TOKEN` plus the public anon key, so the project
service key never needs to live on the cashier machine; if an old
`SUPABASE_SERVICE_KEY` is still there, remove it after the first successful
sync. Then:
- Try it with sample data: `python cashier_sync.py sample_sales.csv`
  (cafe id comes from `KARGO_CAFE_ID` in `.env`; passing `<cafe_uuid>`
  explicitly still works and overrides it. Add `--dry-run` to preview
  without writing. Exit code is non-zero if nothing matched a recipe.)
  (CSV columns: `item_name,quantity_sold[,date]` — Arabic cashier exports
  work too: `الصنف,الكمية[,التاريخ]` headers, `;`/tab delimiters, cp1256
  encoding, Arabic-Indic digits and `DD/MM/YYYY` dates are accepted, and
  totals rows are skipped; item names must match the menu items/recipes
  defined in the dashboard)
- Continuous sync: `python cashier_sync.py --watch ./exports --every 300`
  (or just `--watch` to use `KARGO_EXPORT_FOLDER` from `.env`)
- `python main.py <cafe_uuid> sales.csv 2026-06-06` still works; it is a
  thin wrapper around the same sync.

### 3) Tests
```sh
python -m unittest discover -s tests -v
node tests/forecast.test.js       # forecasting engine (needs Node.js)
node tests/notifications.test.js
node tests/ops.test.js
node tests/reliability.test.js
```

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
