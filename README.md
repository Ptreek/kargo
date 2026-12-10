# Kargo – B2B supply chain for cafes & suppliers

Static front-end (`index.html`, `caffe.html`, `merchant.html`) + a Python script (`main.py`) that turns daily sales CSVs into raw-material consumption logs in Supabase.

## Run
- Front-end: open `index.html` (or serve with `python -m http.server`).
- Backend script: `pip install -r requirements.txt`, copy `.env.example` to `.env`, then
  `python main.py <cafe_uuid> sales.csv 2026-06-06` (CSV columns: `item_name,quantity_sold`).

## Setup (Supabase)
1. Run `supabase/schema.sql` in Supabase > SQL Editor (tables, Row Level Security, wallet functions).
2. Authentication > Providers > Email: keep enabled. For testing you can turn off "Confirm email".
3. Authentication > URL Configuration: add your site URL.
4. Open `login.html`, create a **Cafe** account and a **Supplier** account. Each is sent to its own dashboard.
5. Optional test data: `update wallets set due = 3800 where owner_id = '<cafe user id>';`

## Security notes
- **Rotate the Supabase key** - the old `db.env` stays in git history.
- Page guards (`requireAuth`) are only for UX. Real protection is Row Level Security: users can read only their own rows, and wallet balances can only change through `wallet_topup` / `wallet_pay_due`.
- `wallet_topup` is **demo only**: before real money, call it from a payment-gateway webhook with the service role and revoke it from `authenticated`.
- Still local demo data: cafe inventory, waste log, shipment QA, supplier dashboard KPIs and analytics. They need their own tables.
