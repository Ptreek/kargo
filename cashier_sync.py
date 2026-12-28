"""Kargo cashier connector.

Turns cashier sales into product usage using each cafe's recipes, then writes
it through the `apply_consumption` database function, which atomically:
  1. upserts the daily usage into `inventory_logs` (feeds suggestions/forecasts)
  2. deducts only the CHANGE since the last run from `cafe_stock`

Safe to run again for the same day, including after a crash: the log write
and the stock deduction happen in one database transaction.

Usage:
  python cashier_sync.py sales.csv                 # cafe_id from KARGO_CAFE_ID in .env
  python cashier_sync.py <cafe_id> sales.csv       # explicit cafe_id overrides .env
  python cashier_sync.py sales.csv --date 2026-12-13   # for CSVs without a date column
  python cashier_sync.py sales.csv --dry-run       # compute usage, write nothing
  python cashier_sync.py --watch ./exports --every 300  # sync new/changed *.csv in a folder
  python cashier_sync.py --watch                   # folder from KARGO_EXPORT_FOLDER

Exit code is non-zero when nothing was synced (no menu items, no matching
recipes, unreadable CSV, database errors after retries) so schedulers and
watchers can tell failure from success.

Env (.env): SUPABASE_URL, SUPABASE_SERVICE_KEY (server-side secret key - never
put it in the web app), KARGO_CAFE_ID, KARGO_EXPORT_FOLDER, and KARGO_SYNC_KEY
(a local pairing identifier generated in the dashboard - NOT a credential; it
grants no access by itself, the service key is the real secret).

Preferred once the proposed per-cafe token schema is approved and applied
(supabase/proposed_cashier_tokens.sql): set KARGO_SYNC_TOKEN to the cafe's own
token and SUPABASE_ANON_KEY instead of the service key. The token is scoped
to one cafe server-side, so a leaked cashier .env cannot touch other cafes.
"""
import argparse
import csv
import io
import logging
import re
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
MAX_QUANTITY = 1_000_000  # per row; guards against fat-fingered exports
PAGE_SIZE = 1000
ID_CHUNK = 100            # menu ids per recipe query (keeps request URLs short)
RETRIES = 3               # attempts per database call, exponential backoff
WATCH_MAX_FAILURES = 5    # permanent file errors: give up after this many tries


class NothingSynced(RuntimeError):
    """Raised when a sync matched nothing, so callers exit non-zero."""


class PartialSync(RuntimeError):
    """Some items synced but others matched no recipe. Raised after the
    writes so watch mode does not mark the file seen: once the recipe
    is fixed the file is retried (apply_consumption is delta-based,
    so re-running never double-deducts)."""


def sync_token():
    return os.getenv("KARGO_SYNC_TOKEN") or None


def client():
    url = os.getenv("SUPABASE_URL")
    # With a per-cafe token the public anon key is enough (the token is the
    # credential, checked server-side); without it the service key is used.
    key = (os.getenv("SUPABASE_ANON_KEY") or os.getenv("SUPABASE_SERVICE_KEY")
           if sync_token() else os.getenv("SUPABASE_SERVICE_KEY"))
    if not url or not key:
        if sync_token():
            raise SystemExit("Set SUPABASE_URL and SUPABASE_ANON_KEY in .env "
                             "(token mode; see .env.example)")
        raise SystemExit("Set SUPABASE_URL and SUPABASE_SERVICE_KEY in .env (see .env.example)")
    if os.getenv("KARGO_SYNC_KEY"):
        # Presence only: the sync key identifies this machine locally, it is
        # not checked by the server and must never be treated as a credential.
        log.info("Sync key present (local identifier only, not a credential)")
    return create_client(url, key)


def with_retries(fn, what, attempts=RETRIES, base_delay=0.5, sleep=time.sleep):
    """Run a database call, retrying transient network/server failures."""
    for attempt in range(1, attempts + 1):
        try:
            return fn()
        except Exception as exc:
            if attempt == attempts:
                raise
            delay = base_delay * (2 ** (attempt - 1))
            log.warning("%s failed (attempt %d/%d): %s - retrying in %.1fs",
                        what, attempt, attempts, exc, delay)
            sleep(delay)


# Real cashier exports (e.g. an Arabic Windows POS / Excel) rarely use the
# canonical English headers: they arrive with Arabic column names, a
# semicolon or tab delimiter, cp1256 encoding, Arabic-Indic digits,
# dd/mm/yyyy dates and a totals row. Accept those shapes instead of
# rejecting the whole file at the first pilot step.
HEADER_ALIASES = {
    "item_name": {"item name", "item", "product name", "product", "name",
                  "menu item", "الصنف", "اسم الصنف", "المنتج", "اسم المنتج",
                  "البيان", "اسم البيان"},
    "quantity_sold": {"quantity sold", "quantity", "qty", "sold", "count",
                      "الكمية", "كمية", "الكمية المباعة", "عدد", "العدد",
                      "المباع"},
    "date": {"date", "day", "التاريخ", "تاريخ", "اليوم"},
}
TOTAL_ROW_NAMES = {"total", "grand total", "الإجمالي", "اجمالي", "إجمالي",
                   "المجموع", "مجموع"}
_DIGIT_MAP = {ord(a): str(i) for i, a in enumerate("٠١٢٣٤٥٦٧٨٩")}
_DIGIT_MAP.update({ord(a): str(i) for i, a in enumerate("۰۱۲۳۴۵۶۷۸۹")})


def _norm_header(h):
    return re.sub(r"\s+", " ", (h or "").replace("_", " ").strip().lower())


def _parse_quantity(raw):
    t = str(raw if raw is not None else "").strip().translate(_DIGIT_MAP)
    t = t.replace("٫", ".").replace("٬", "").replace(" ", "")
    if "," in t and "." in t:
        t = t.replace(",", "")            # 1,250.5 thousands separator
    elif re.fullmatch(r"\d{1,3}(,\d{3})+", t):
        t = t.replace(",", "")            # 1,250 thousands separator
    elif "," in t:
        t = t.replace(",", ".")           # 2,5 decimal comma
    return float(t)


def _parse_date(raw):
    t = str(raw or "").strip().translate(_DIGIT_MAP)
    t = re.split(r"[ T]", t)[0]           # drop any time part
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y",
                "%Y/%m/%d", "%m/%d/%Y"):
        try:
            from datetime import datetime
            return datetime.strptime(t, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"unrecognised date {raw!r} (use YYYY-MM-DD or DD/MM/YYYY)")


def _decode_csv(raw):
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("cp1256")       # Arabic Windows cashier export


def _sniff_delimiter(text):
    first = next((ln for ln in text.splitlines() if ln.strip()), "")
    counts = {d: first.count(d) for d in (";", "\t", "|", ",")}
    best = max(counts, key=counts.get)
    return best if counts[best] else ","


def read_sales(path, default_date, today=None):
    """Parse a sales CSV -> {date_iso: {item_name_lower: quantity}}.

    Canonical columns are item_name, quantity_sold[, date]; common Arabic
    and English aliases (الصنف/الكمية/التاريخ, item/qty/date), semicolon
    or tab delimiters, cp1256 encoding, Arabic-Indic digits and
    DD/MM/YYYY dates are accepted too. Totals rows are skipped. Fails
    loudly when required columns are missing or no row is usable, instead
    of silently syncing nothing; future dates and absurd quantities are
    rejected row by row.
    """
    today = today or date.today()
    p = Path(path)
    if p.suffix.lower() != ".csv" or not p.is_file() or p.stat().st_size > MAX_CSV_BYTES:
        raise ValueError("Sales file must be an existing .csv under 10 MB")
    text = _decode_csv(p.read_bytes())
    reader = csv.DictReader(io.StringIO(text), delimiter=_sniff_delimiter(text))
    raw_headers = reader.fieldnames or []
    canon = {}
    for h in raw_headers:
        n = _norm_header(h)
        for field, aliases in HEADER_ALIASES.items():
            if n == _norm_header(field) or n in aliases:
                canon.setdefault(field, h)
    missing = {"item_name", "quantity_sold"} - set(canon)
    if missing:
        found = ", ".join(h.strip() for h in raw_headers if h and h.strip()) or "(none)"
        raise ValueError(
            f"CSV is missing columns: {', '.join(sorted(missing))}. "
            f"Found headers: {found}. Expected e.g. item_name,quantity_sold "
            "or الصنف,الكمية (with optional date/التاريخ)")
    out = defaultdict(lambda: defaultdict(float))
    skipped = totals = 0
    for n, r in enumerate(reader, start=2):
        name = (r.get(canon["item_name"]) or "").strip()
        if not name:
            continue                      # blank separator row
        if _norm_header(name).strip(":") in TOTAL_ROW_NAMES:
            totals += 1
            continue
        try:
            q = _parse_quantity(r.get(canon["quantity_sold"]))
            if not math.isfinite(q) or q < 0 or q > MAX_QUANTITY:
                raise ValueError(
                    f"quantity_sold must be a finite number between 0 and {MAX_QUANTITY}")
            raw_date = (r.get(canon["date"]) if "date" in canon else None) or default_date
            d = _parse_date(raw_date)
            if d > today:
                raise ValueError(f"date {d} is in the future")
            out[d.isoformat()][name.lower()] += q
        except Exception as exc:
            skipped += 1
            log.warning("Skipping invalid row %d: %s", n, exc)
    if totals:
        log.info("Skipped %d totals row(s) in %s", totals, p.name)
    if skipped:
        log.warning("Skipped %d invalid row(s) in %s", skipped, p.name)
    if not out:
        raise ValueError(f"No usable sales rows in {p.name}")
    return out

def fetch_all(make_query, what="query"):
    """Page through a PostgREST query so the 1000-row default cap cannot
    silently truncate recipes/menu items. make_query() returns a fresh
    query builder each call (also used for retries)."""
    rows, start = [], 0
    while True:
        page = with_retries(
            lambda s=start: make_query().range(s, s + PAGE_SIZE - 1).execute().data or [],
            what)
        rows.extend(page)
        if len(page) < PAGE_SIZE:
            return rows
        start += PAGE_SIZE


def sync(db, cafe_id, sales_path, default_date=None, dry_run=False):
    """Sync one sales CSV. Returns the number of product-day rows written
    (or that would be written, with dry_run). Raises NothingSynced when no
    sale matched a recipe, so a silent no-op cannot look like success."""
    uuid.UUID(cafe_id)  # raises ValueError on a bad id
    sales = read_sales(sales_path, default_date or date.today().isoformat())

    token = sync_token()
    token_recipes = None
    if token:
        # One RPC returns this cafe's menu + recipes; the token decides the
        # cafe server-side, so cafe_id here is only a cross-check.
        data = with_retries(
            lambda: db.rpc("sync_menu", {"p_token": token}).execute().data,
            "sync_menu rpc") or {}
        if data.get("cafe_id") and str(data["cafe_id"]) != str(cafe_id):
            raise NothingSynced("KARGO_SYNC_TOKEN belongs to a different cafe than KARGO_CAFE_ID")
        menu = data.get("menu") or []
        token_recipes = {m["id"]: [(i["material_id"], float(i["quantity"]))
                                    for i in m.get("ingredients") or []
                                    if math.isfinite(float(i["quantity"])) and float(i["quantity"]) > 0]
                         for m in menu}
    else:
        # Deterministic order: paging without ORDER BY can repeat/skip rows
        # between pages when the table changes mid-scan.
        menu = fetch_all(lambda: db.table("menu_items").select("id,item_name")
                         .eq("cafe_id", cafe_id).order("id"),
                         "menu_items query")
    by_name = {}
    for m in menu:
        key = m["item_name"].strip().lower()
        if key in by_name:
            log.warning("Duplicate menu item name '%s' - using the first", key)
            continue
        by_name[key] = m["id"]
    if not by_name:
        raise NothingSynced(
            f"No menu items for cafe {cafe_id} - define menu items and recipes "
            "in the dashboard first; nothing synced")

    if token_recipes is not None:
        recipes = defaultdict(list, token_recipes)
    else:
        menu_ids = list(by_name.values())
        rec = []
        for i in range(0, len(menu_ids), ID_CHUNK):
            chunk = menu_ids[i:i + ID_CHUNK]
            rec.extend(fetch_all(
                lambda chunk=chunk: db.table("recipe_ingredients")
                .select("menu_item_id,material_id,quantity")
                .in_("menu_item_id", chunk)
                .order("menu_item_id").order("material_id"),
                "recipe_ingredients query"))
        recipes = defaultdict(list)
        for r in rec:
            qty = float(r["quantity"])
            if math.isfinite(qty) and qty > 0:
                recipes[r["menu_item_id"]].append((r["material_id"], qty))

    synced = 0
    unmatched = []
    for day, items in sorted(sales.items()):
        used = defaultdict(float)
        for name, sold in items.items():
            if name not in by_name:
                log.warning("%s: no recipe for '%s' - skipped", day, name)
                unmatched.append(name)
                continue
            if not recipes[by_name[name]]:
                log.warning("%s: '%s' has an empty recipe - skipped", day, name)
                unmatched.append(name)
                continue
            for material_id, qty in recipes[by_name[name]]:
                used[material_id] += qty * sold
        if not used:
            continue
        payload = [{"material_id": m, "quantity": round(q, 3)} for m, q in used.items()]
        if dry_run:
            log.info("%s: [dry-run] would sync %d product(s): %s",
                     day, len(payload), payload)
        else:
            if token:
                with_retries(
                    lambda day=day, payload=payload: db.rpc(
                        "apply_consumption_token",
                        {"p_token": token, "p_day": day, "p_used": payload}).execute(),
                    f"apply_consumption_token {day}")
            else:
                with_retries(
                    lambda day=day, payload=payload: db.rpc(
                        "apply_consumption",
                        {"p_cafe": cafe_id, "p_day": day, "p_used": payload}).execute(),
                    f"apply_consumption {day}")
            log.info("%s: synced %d product(s)", day, len(payload))
        synced += len(payload)
    if unmatched and synced:
        raise PartialSync(
            f"Synced {synced} product-day row(s) but {len(unmatched)} item(s) "
            f"matched no recipe ({', '.join(sorted(set(unmatched))[:5])}); "
            "fix the menu/recipes and re-run - re-running is safe")
    if synced == 0:
        raise NothingSynced(
            "No sales matched a menu recipe - check that CSV item names match "
            "the dashboard menu exactly; nothing synced")
    return synced


def watch_once(db, cafe_id, folder, seen, failures, default_date=None,
               dry_run=False, max_failures=WATCH_MAX_FAILURES, settle=1):
    """One pass over the watch folder. `seen` maps file -> synced mtime,
    `failures` maps (file, mtime) -> consecutive failure count. Permanent
    file errors (bad CSV, nothing matched) are given up on after
    max_failures tries until the file changes. Transient failures —
    PartialSync (recipe fixed later in the dashboard), network/database
    outages, a rotated token — are retried forever with capped cycle
    backoff, because the fix happens outside the file."""
    # Oldest first, newest last: when an old export and a newer correction
    # for the same day sit in the folder, the correction must win (sync
    # writes absolute daily quantities). Name order cannot guarantee that.
    files = []
    for f in Path(folder).glob("*.csv"):
        try:
            files.append((f.stat().st_mtime, f))
        except OSError:
            continue
    for mtime, f in sorted(files):
        if seen.get(f) == mtime:
            continue
        # A never-synced file older than everything already synced is most
        # likely a stale copy dropped in late; applying it would overwrite
        # a newer correction. Skip it loudly (touch the file to force it).
        if seen and f not in seen and mtime < max(seen.values()):
            log.warning("%s is older than the last synced file - skipping so "
                        "it cannot overwrite a newer correction (touch it to force)",
                        f.name)
            seen[f] = mtime
            continue
        if failures.get((f, mtime), 0) >= max_failures and \
                not failures.get((f, mtime, "transient")):
            continue
        skip = failures.get((f, mtime, "skip"), 0)
        if skip > 0:
            failures[(f, mtime, "skip")] = skip - 1
            continue
        # Let the cashier finish writing before reading the file.
        if settle:
            time.sleep(settle)
        try:
            if f.stat().st_mtime != mtime:
                continue
            sync(db, cafe_id, f, default_date, dry_run=dry_run)
            seen[f] = mtime
            for k in [(f, mtime), (f, mtime, "skip"), (f, mtime, "transient")]:
                failures.pop(k, None)
        except Exception as e:
            failures[(f, mtime)] = failures.get((f, mtime), 0) + 1
            n = failures[(f, mtime)]
            if isinstance(e, (ValueError, NothingSynced)):
                if n >= max_failures:
                    log.error("%s: %s (giving up after %d attempts; "
                              "fix the file and it will be retried when it changes)",
                              f.name, e, max_failures)
                else:
                    log.error("%s: %s (attempt %d/%d)", f.name, e, n, max_failures)
            else:
                # Fixable outside the file: never give up, just back off.
                failures[(f, mtime, "transient")] = True
                failures[(f, mtime, "skip")] = min(2 ** (n - 1), 16)
                log.error("%s: %s (attempt %d; will keep retrying with backoff)",
                          f.name, e, n)


def watch(db, cafe_id, folder, every, default_date=None, dry_run=False):
    folder = Path(folder)
    if not folder.is_dir():
        raise SystemExit(f"Watch folder does not exist: {folder}")
    if every < 10:
        raise SystemExit("--every must be at least 10 seconds")
    seen, failures = {}, {}
    log.info("Watching %s every %ds (Ctrl+C to stop)", folder, every)
    try:
        while True:
            watch_once(db, cafe_id, folder, seen, failures, default_date,
                       dry_run=dry_run)
            time.sleep(every)
    except KeyboardInterrupt:
        log.info("Watch stopped")


def resolve_args(argv=None, env=None):
    """Parse CLI args, falling back to KARGO_CAFE_ID / KARGO_EXPORT_FOLDER.

    Accepts both `cashier_sync.py <cafe_id> sales.csv` and, when the cafe id
    is in .env, just `cashier_sync.py sales.csv`."""
    env = os.environ if env is None else env
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cafe_id", nargs="?",
                    help="cafe uuid (default: KARGO_CAFE_ID from .env)")
    ap.add_argument("csv", nargs="?")
    ap.add_argument("--date")
    ap.add_argument("--watch", nargs="?", const="",
                    help="watch a folder (default: KARGO_EXPORT_FOLDER or ./exports)")
    ap.add_argument("--every", type=int, default=300)
    ap.add_argument("--dry-run", action="store_true",
                    help="compute usage and print it, write nothing")
    a = ap.parse_args(argv)
    # Single positional that is a CSV path -> cafe id comes from the env.
    if a.cafe_id and not a.csv and a.cafe_id.lower().endswith(".csv"):
        a.csv, a.cafe_id = a.cafe_id, None
    a.cafe_id = a.cafe_id or env.get("KARGO_CAFE_ID") or None
    if a.watch == "":
        a.watch = env.get("KARGO_EXPORT_FOLDER") or "./exports"
    if not a.cafe_id:
        ap.error("give a cafe_id or set KARGO_CAFE_ID in .env")
    if not a.watch and not a.csv:
        ap.error("give a CSV file or --watch FOLDER")
    return a


if __name__ == "__main__":
    a = resolve_args()
    db = client()
    try:
        if a.watch:
            watch(db, a.cafe_id, a.watch, a.every, a.date, dry_run=a.dry_run)
        else:
            n = sync(db, a.cafe_id, a.csv, a.date, dry_run=a.dry_run)
            log.info("%s %d product-day row(s)", "Would sync" if a.dry_run else "Synced", n)
    except KeyboardInterrupt:
        log.info("Stopped")
    except Exception as e:
        sys.exit(f"Failed: {e}")
