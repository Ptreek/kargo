"""Kargo - daily raw-material consumption calculator.

Reads a sales CSV (columns: item_name, quantity_sold), multiplies by the recipes
stored in Supabase and upserts the result into `inventory_logs`.

Usage:  python main.py <cafe_id> <sales.csv> <YYYY-MM-DD>
"""
import logging
import os
import sys
import uuid
from datetime import date
from pathlib import Path

import pandas as pd
from dotenv import load_dotenv
from supabase import create_client

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("kargo")

BUFFER = 1.15  # 15% safety buffer for the predicted quantity
MAX_CSV_BYTES = 5 * 1024 * 1024


def get_client():
    """This script runs server-side, so it uses the service-role key (bypasses RLS).
    With only the publishable key, Row Level Security hides every row and nothing is read or written."""
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_KEY") or os.getenv("SUPABASE_KEY")
    if not url or not key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set (see .env.example)")
    if not os.getenv("SUPABASE_SERVICE_KEY"):
        log.warning("SUPABASE_SERVICE_KEY not set - using SUPABASE_KEY; Row Level Security will likely block access.")
    return create_client(url, key)


def load_sales(path: str) -> pd.DataFrame:
    p = Path(path).resolve()
    if p.suffix.lower() != ".csv" or not p.is_file():
        raise ValueError("Sales file must be an existing .csv file")
    if p.stat().st_size > MAX_CSV_BYTES:
        raise ValueError("Sales file is too large (max 5 MB)")
    df = pd.read_csv(p)
    missing = {"item_name", "quantity_sold"} - set(df.columns)
    if missing:
        raise ValueError(f"CSV is missing columns: {', '.join(sorted(missing))}")
    df["item_name"] = df["item_name"].astype(str).str.strip()
    df["quantity_sold"] = pd.to_numeric(df["quantity_sold"], errors="coerce")
    bad = df["quantity_sold"].isna() | (df["quantity_sold"] < 0)
    if bad.any():
        log.warning("Skipping %d invalid row(s): %s", bad.sum(), (df.index[bad] + 2).tolist())
    # merge duplicate items
    return df[~bad].groupby("item_name", as_index=False)["quantity_sold"].sum()


def calculate_daily_consumption(cafe_id: str, sales_csv_path: str, log_date: str) -> int:
    uuid.UUID(cafe_id)                 # raises ValueError on bad id
    date.fromisoformat(log_date)       # raises ValueError on bad date
    sales = load_sales(sales_csv_path)
    db = get_client()

    recipes = (db.table("recipe_ingredients")
                 .select("quantity, menu_items!inner(item_name, cafe_id), raw_materials(id, name)")
                 .eq("menu_items.cafe_id", cafe_id)   # only THIS cafe's menu, not every cafe's
                 .execute().data or [])
    if not recipes:
        log.warning("No recipes found for cafe %s.", cafe_id)
        return 0

    by_item: dict[str, list] = {}
    for r in recipes:
        if r.get("menu_items") and r.get("raw_materials"):
            by_item.setdefault(r["menu_items"]["item_name"], []).append(r)

    consumption: dict[str, float] = {}
    for item, sold in zip(sales["item_name"], sales["quantity_sold"]):
        if item not in by_item:
            log.warning("No recipe for '%s' - skipped", item)
            continue
        for r in by_item[item]:
            mid = r["raw_materials"]["id"]
            consumption[mid] = consumption.get(mid, 0) + float(r["quantity"]) * float(sold)

    rows = [{"cafe_id": cafe_id, "material_id": m, "log_date": log_date,
             "consumed_quantity": round(q, 3), "predicted_quantity": round(q * BUFFER, 3)}
            for m, q in consumption.items()]
    if rows:  # single batched upsert instead of one request per material
        db.table("inventory_logs").upsert(rows, on_conflict="cafe_id,material_id,log_date").execute()
    log.info("Logged consumption for %d material(s).", len(rows))
    return len(rows)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    try:
        calculate_daily_consumption(*sys.argv[1:])
    except Exception as exc:
        log.error("Failed: %s", exc)
        sys.exit(1)
