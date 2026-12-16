"""Kargo cashier connector.

Turns cashier sales into product usage using each cafe's recipes, then writes
it through the `apply_consumption` database function, which atomically:
  1. upserts the daily usage into `inventory_logs` (feeds suggestions/forecasts)
  2. deducts only the CHANGE since the last run from `cafe_stock`

Safe to run again for the same day, including after a crash: the log write
and the stock deduction happen in one database transaction.

Usage:
  python cashier_sync.py <cafe_id> sales.csv            # CSV columns: item_name, quantity_sold [, date]
  python cashier_sync.py <cafe_id> sales.csv --date 2026-12-13   # for CSVs without a date column
  python cashier_sync.py <cafe_id> --watch ./exports --every 300  # sync every new/changed *.csv in a folder

Env (.env): SUPABASE_URL, SUPABASE_SERVICE_KEY  (server-side secret key - never put it in the web app)
"""
import argparse
import csv
import logging
import math
import os
import sys
import time
import uuid
from collections import defaultdict
from datetime import date
from pathlib import Path

from dotenv import load_dotenv
from supabase import create_client

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("kargo")

MAX_CSV_BYTES = 10_000_000
PAGE_SIZE = 1000


def client():
    url, key = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_SERVICE_KEY")
    if not url or not key:
        raise SystemExit("Set SUPABASE_URL and SUPABASE_SERVICE_KEY in .env (see .env.example)")
    return create_client(url, key)


def read_sales(path, default_date):
    """Parse a sales CSV -> {date_iso: {item_name_lower: quantity}}.

    Fails loudly when required columns are missing or no row is usable,
    instead of silently syncing nothing.
    """
    p = Path(path)
    if p.suffix.lower() != ".csv" or not p.is_file() or p.stat().st_size > MAX_CSV_BYTES:
        raise ValueError("Sales file must be an existing .csv under 10 MB")
    out = defaultdict(lambda: defaultdict(float))
    skipped = 0
    with p.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        fields = {c.strip() for c in (reader.fieldnames or [])}
        missing = {"item_name", "quantity_sold"} - fields
        if missing:
            raise ValueError(f"CSV is missing columns: {', '.join(sorted(missing))}")
        for n, r in enumerate(reader, start=2):
            try:
                name = (r.get("item_name") or "").strip().lower()
                if not name:
                    raise ValueError("empty item_name")
                q = float(r["quantity_sold"])
                if not math.isfinite(q) or q < 0:
                    raise ValueError("quantity_sold must be a finite number >= 0")
                d = date.fromisoformat(((r.get("date") or default_date or "")).strip())
                out[d.isoformat()][name] += q
            except Exception as exc:
                skipped += 1
                log.warning("Skipping invalid row %d: %s", n, exc)
    if skipped:
        log.warning("Skipped %d invalid row(s) in %s", skipped, p.name)
    if not out:
        raise ValueError(f"No usable sales rows in {p.name}")
    return out


def fetch_all(make_query):
    """Page through a PostgREST query so the 1000-row default cap cannot
    silently truncate recipes/menu items. make_query() returns a fresh
    query builder each call."""
    rows, start = [], 0
    while True:
        page = make_query().range(start, start + PAGE_SIZE - 1).execute().data or []
        rows.extend(page)
        if len(page) < PAGE_SIZE:
            return rows
        start += PAGE_SIZE


def sync(db, cafe_id, sales_path, default_date=None):
    uuid.UUID(cafe_id)  # raises ValueError on a bad id
    sales = read_sales(sales_path, default_date or date.today().isoformat())

    menu = fetch_all(lambda: db.table("menu_items").select("id,item_name").eq("cafe_id", cafe_id))
    by_name = {}
    for m in menu:
        key = m["item_name"].strip().lower()
        if key in by_name:
            log.warning("Duplicate menu item name '%s' - using the first", key)
            continue
        by_name[key] = m["id"]
    if not by_name:
        log.warning("No menu items for cafe %s - nothing to sync", cafe_id)
        return 0

    menu_ids = list(by_name.values())
    rec = fetch_all(lambda: db.table("recipe_ingredients")
                    .select("menu_item_id,material_id,quantity")
                    .in_("menu_item_id", menu_ids))
    recipes = defaultdict(list)
    for r in rec:
        qty = float(r["quantity"])
        if math.isfinite(qty) and qty > 0:
            recipes[r["menu_item_id"]].append((r["material_id"], qty))

    synced = 0
    for day, items in sorted(sales.items()):
        used = defaultdict(float)
        for name, sold in items.items():
            if name not in by_name:
                log.warning("%s: no recipe for '%s' - skipped", day, name)
                continue
            for material_id, qty in recipes[by_name[name]]:
                used[material_id] += qty * sold
        if not used:
            continue
        payload = [{"material_id": m, "quantity": round(q, 3)} for m, q in used.items()]
        db.rpc("apply_consumption",
               {"p_cafe": cafe_id, "p_day": day, "p_used": payload}).execute()
        synced += len(payload)
        log.info("%s: synced %d product(s)", day, len(payload))
    return synced


def watch(db, cafe_id, folder, every, default_date=None):
    folder = Path(folder)
    if not folder.is_dir():
        raise SystemExit(f"Watch folder does not exist: {folder}")
    if every < 10:
        raise SystemExit("--every must be at least 10 seconds")
    seen = {}
    while True:
        for f in sorted(folder.glob("*.csv")):
            try:
                mtime = f.stat().st_mtime
            except OSError:
                continue
            if seen.get(f) == mtime:
                continue
            # Let the cashier finish writing before reading the file.
            time.sleep(1)
            try:
                if f.stat().st_mtime != mtime:
                    continue
                sync(db, cafe_id, f, default_date)
                seen[f] = mtime
            except Exception as e:
                log.error("%s: %s", f.name, e)
        time.sleep(every)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cafe_id")
    ap.add_argument("csv", nargs="?")
    ap.add_argument("--date")
    ap.add_argument("--watch")
    ap.add_argument("--every", type=int, default=300)
    a = ap.parse_args()
    db = client()
    if a.watch:
        watch(db, a.cafe_id, a.watch, a.every, a.date)
    elif a.csv:
        try:
            sync(db, a.cafe_id, a.csv, a.date)
        except Exception as e:
            sys.exit(f"Failed: {e}")
    else:
        ap.error("give a CSV file or --watch FOLDER")
