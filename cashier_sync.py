"""Kargo cashier connector.

Turns cashier sales into raw-material usage using each cafe's recipes, then
  1. writes the daily usage to `inventory_logs`  (feeds the suggestions / forecasts)
  2. deducts it from the cafe's `cafe_stock`      (so "days of cover" stays current)

Safe to run again for the same day: only the CHANGE since the last run is deducted.

Usage:
  python cashier_sync.py <cafe_id> sales.csv            # CSV columns: item_name, quantity_sold [, date]
  python cashier_sync.py <cafe_id> sales.csv --date 2026-12-13   # for CSVs without a date column
  python cashier_sync.py <cafe_id> --watch ./exports --every 300  # sync every new/changed *.csv in a folder

Env (.env): SUPABASE_URL, SUPABASE_SERVICE_KEY  (server-side secret key - never put it in the web app)
"""
import argparse, csv, logging, os, sys, time, uuid
from collections import defaultdict
from datetime import date
from pathlib import Path

from dotenv import load_dotenv
from supabase import create_client

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("kargo")


def client():
    url, key = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_SERVICE_KEY")
    if not url or not key:
        raise SystemExit("Set SUPABASE_URL and SUPABASE_SERVICE_KEY in .env (see .env.example)")
    return create_client(url, key)


def read_sales(path, default_date):
    """-> {date: {item_name_lower: quantity}}"""
    p = Path(path)
    if p.suffix.lower() != ".csv" or not p.is_file() or p.stat().st_size > 10_000_000:
        raise ValueError("Sales file must be an existing .csv under 10 MB")
    out = defaultdict(lambda: defaultdict(float))
    with p.open(newline="", encoding="utf-8-sig") as f:
        for n, r in enumerate(csv.DictReader(f), start=2):
            try:
                d = date.fromisoformat((r.get("date") or default_date or "").strip())
                q = float(r["quantity_sold"])
                if q < 0: raise ValueError
                out[d.isoformat()][r["item_name"].strip().lower()] += q
            except Exception:
                log.warning("Skipping invalid row %d", n)
    return out


def sync(db, cafe_id, sales_path, default_date=None):
    uuid.UUID(cafe_id)
    sales = read_sales(sales_path, default_date or date.today().isoformat())
    menu = db.table("menu_items").select("id,item_name").eq("cafe_id", cafe_id).execute().data or []
    by_name = {m["item_name"].strip().lower(): m["id"] for m in menu}
    rec = db.table("recipe_ingredients").select("menu_item_id,material_id,quantity") \
            .in_("menu_item_id", list(by_name.values()) or ["00000000-0000-0000-0000-000000000000"]).execute().data or []
    recipes = defaultdict(list)
    for r in rec:
        recipes[r["menu_item_id"]].append((r["material_id"], float(r["quantity"])))

    for day, items in sorted(sales.items()):
        used = defaultdict(float)
        for name, sold in items.items():
            if name not in by_name:
                log.warning("%s: no recipe for '%s' - skipped", day, name); continue
            for mat, qty in recipes[by_name[name]]:
                used[mat] += qty * sold
        if not used:
            continue
        old = {r["material_id"]: float(r["consumed_quantity"] or 0) for r in
               db.table("inventory_logs").select("material_id,consumed_quantity").eq("cafe_id", cafe_id).eq("log_date", day).execute().data or []}
        db.table("inventory_logs").upsert(
            [{"cafe_id": cafe_id, "material_id": m, "log_date": day, "consumed_quantity": round(q, 3)} for m, q in used.items()],
            on_conflict="cafe_id,material_id,log_date").execute()
        stock = {r["product_id"]: float(r["on_hand"]) for r in
                 db.table("cafe_stock").select("product_id,on_hand").eq("cafe_id", cafe_id).in_("product_id", list(used)).execute().data or []}
        rows = [{"cafe_id": cafe_id, "product_id": m, "on_hand": round(max(0.0, stock.get(m, 0.0) - (q - old.get(m, 0.0))), 3)}
                for m, q in used.items()]
        db.table("cafe_stock").upsert(rows, on_conflict="cafe_id,product_id").execute()
        log.info("%s: synced %d material(s)", day, len(used))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cafe_id"); ap.add_argument("csv", nargs="?")
    ap.add_argument("--date"); ap.add_argument("--watch"); ap.add_argument("--every", type=int, default=300)
    a = ap.parse_args()
    db = client()
    if a.watch:
        seen = {}
        while True:
            for f in Path(a.watch).glob("*.csv"):
                m = f.stat().st_mtime
                if seen.get(f) != m:
                    try: sync(db, a.cafe_id, f, a.date); seen[f] = m
                    except Exception as e: log.error("%s: %s", f.name, e)
            time.sleep(a.every)
    elif a.csv:
        try: sync(db, a.cafe_id, a.csv, a.date)
        except Exception as e: sys.exit(f"Failed: {e}")
    else:
        ap.error("give a CSV file or --watch FOLDER")
