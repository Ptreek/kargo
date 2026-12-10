# Kargo – B2B supply chain for cafes & suppliers

Static front-end (`index.html`, `caffe.html`, `merchant.html`) + a Python script (`main.py`) that turns daily sales CSVs into raw-material consumption logs in Supabase.

## Run
- Front-end: open `index.html` (or serve with `python -m http.server`).
- Backend script: `pip install -r requirements.txt`, copy `.env.example` to `.env`, then
  `python main.py <cafe_uuid> sales.csv 2026-06-06` (CSV columns: `item_name,quantity_sold`).

## Security checklist (required before going live)
1. **Rotate the Supabase key** – the old `db.env` was committed to git history. Removing the file is not enough.
2. **Enable Row Level Security** on `merchants`, `inventory_logs`, `recipe_ingredients`, etc. Example:
   ```sql
   alter table merchants enable row level security;
   create policy "public read" on merchants for select using (true);
   -- writes only for authenticated owners:
   create policy "owner write" on merchants for insert to authenticated with check (auth.uid() = owner_id);
   ```
3. `inventory_logs` needs a unique constraint for upserts: `alter table inventory_logs add unique (cafe_id, material_id, log_date);`
4. Wallet, orders and stock in the dashboards are **demo state in the browser**. Real payments/balances must be done server-side (Supabase RPC/Edge Functions + Auth), never trusted from client JS.
