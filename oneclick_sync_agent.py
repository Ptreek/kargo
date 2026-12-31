"""Kargo OneClick sync agent (DRAFT — do not install without approvals).

Runs on the cafe cashier PC, reads an aggregated daily sales view from the
local OneClick SQL Server database (read-only account, SELECT on one view
only), and posts consumption to kargo every 15 minutes using the cafe's own
sync token. Outbound HTTPS only: no inbound ports, SQL Server is never
exposed, and no server service key ever lives on the cafe machine.

Safety contract:
  * Refuses to run if SUPABASE_SERVICE_KEY is present in the environment.
  * Only aggregated columns leave the machine (date, item code/name,
    category, quantity, unit price, total, discount). No customers, phones,
    payments, cost, or credentials are read or sent.
  * Idempotent: kargo's apply_consumption_token writes absolute daily
    quantities and deducts only the delta, so re-sending a day (retry,
    backfill, late return/correction) never double-deducts.
  * A day is marked synced locally only after kargo confirms; on startup
    the agent backfills the last 7 days so an offline/closed PC catches up.
  * Offline queue backup: before any network call the aggregated sales
    snapshot is written atomically to a local queue file (with a .bak
    mirror) next to the state file. If the PC is offline, kargo is down,
    or the agent crashes mid-pass, the queued days survive beyond the
    7-day read window and replay on the next pass (idempotent absolute
    quantities, fresh reads win for overlapping days). The queue is
    cleared only after kargo confirms every queued day; entries older
    than 30 days are pruned with a loud warning. The queue holds the
    same aggregated item/day quantities only — no token, no customers.
  * Logs carry time, row counts and outcomes only — never sales rows,
    tokens, or connection strings.

Expected view contract (see docs/oneclick-sync-agent.md):
  sale_date (date), item_code, item_name, category,
  quantity_sold, unit_price, total_amount, discount_amount

Usage:
  python oneclick_sync_agent.py --once --dry-run   # read + compute, send nothing
  python oneclick_sync_agent.py --once             # one sync pass
  python oneclick_sync_agent.py --watch            # loop every 900s (15 min)

Env: SUPABASE_URL, SUPABASE_ANON_KEY (publishable), KARGO_SYNC_TOKEN,
KARGO_CAFE_ID, ONECLICK_SQL_SERVER, ONECLICK_SQL_DATABASE (default
Restaurant), ONECLICK_SQL_USER, ONECLICK_SQL_PASSWORD,
ONECLICK_VIEW (default dbo.kargo_daily_sales), ONECLICK_ODBC_DRIVER.
Requires pyodbc + an ODBC driver on the cashier PC (checked at install).
"""
import argparse
import hashlib
import json
import logging
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request
import uuid
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("kargo-oneclick")

DEFAULT_EVERY_SECONDS = 900          # 15 minutes, as approved for the pilot
BACKFILL_DAYS = 7
MAX_QUEUE_AGE_DAYS = 30  # queued offline days kept this long, then pruned loudly
MAX_ROWS = 5000                      # aggregated rows per pass; view is per item/day
MAX_QUANTITY = 1_000_000
HTTP_TIMEOUT = 20
RETRIES = 3
_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$")


class SyncError(RuntimeError):
    pass


def check_env(env=None):
    """Fail closed on unsafe/missing configuration. Returns config dict."""
    env = os.environ if env is None else env
    if env.get("SUPABASE_SERVICE_KEY"):
        raise SyncError(
            "SUPABASE_SERVICE_KEY must never be on a cafe machine; "
            "remove it and use KARGO_SYNC_TOKEN + SUPABASE_ANON_KEY")
    cfg = {
        "supabase_url": (env.get("SUPABASE_URL") or "").rstrip("/"),
        "anon_key": env.get("SUPABASE_ANON_KEY") or "",
        "token": env.get("KARGO_SYNC_TOKEN") or "",
        "cafe_id": env.get("KARGO_CAFE_ID") or "",
        "sql_server": env.get("ONECLICK_SQL_SERVER") or "",
        "sql_database": env.get("ONECLICK_SQL_DATABASE") or "Restaurant",
        "sql_user": env.get("ONECLICK_SQL_USER") or "",
        "sql_password": env.get("ONECLICK_SQL_PASSWORD") or "",
        "view": env.get("ONECLICK_VIEW") or "dbo.kargo_daily_sales",
        "odbc_driver": env.get("ONECLICK_ODBC_DRIVER") or "ODBC Driver 17 for SQL Server",
    }
    missing = [k for k in ("supabase_url", "anon_key", "token", "cafe_id",
                           "sql_server", "sql_user", "sql_password") if not cfg[k]]
    if missing:
        raise SyncError(f"Missing required env: {', '.join(missing)}")
    if not cfg["supabase_url"].startswith("https://"):
        raise SyncError("SUPABASE_URL must be https://")
    uuid.UUID(cfg["cafe_id"])  # raises ValueError on a bad id
    if not _IDENT.match(cfg["view"]):
        raise SyncError(f"ONECLICK_VIEW is not a plain [schema.]name identifier: {cfg['view']!r}")
    if cfg["sql_user"].lower() == "sa":
        raise SyncError("Refusing to run as sa; use the dedicated read-only login")
    return cfg


def build_query(view):
    """Aggregated read only; dates are bound parameters, never interpolated."""
    if not _IDENT.match(view):
        raise SyncError(f"Unsafe view name: {view!r}")
    return (
        "SELECT sale_date, item_code, item_name, category, quantity_sold, "
        "unit_price, total_amount, discount_amount "
        f"FROM {view} WHERE sale_date >= ? AND sale_date <= ? "
        "ORDER BY sale_date, item_code"
    )


def read_sales(cfg, start, end, connect=None):
    """Read aggregated rows for [start, end] from the local view.

    connect is injectable for tests; production uses pyodbc lazily so this
    module imports (and its tests run) without the driver installed.
    """
    if connect is None:
        try:
            import pyodbc
        except ImportError as exc:
            raise SyncError("pyodbc is not installed on this machine") from exc
        conn_str = (
            f"DRIVER={{{cfg['odbc_driver']}}};SERVER={cfg['sql_server']};"
            f"DATABASE={cfg['sql_database']};UID={cfg['sql_user']};"
            f"PWD={cfg['sql_password']};ApplicationIntent=ReadOnly;Connection Timeout=10"
        )
        connect = lambda: pyodbc.connect(conn_str, timeout=10)  # noqa: E731
    rows = []
    with connect() as conn:
        cur = conn.cursor()
        cur.execute(build_query(cfg["view"]), start, end)
        cols = [c[0].lower() for c in cur.description]
        for raw in cur.fetchmany(MAX_ROWS + 1):
            rows.append(dict(zip(cols, raw)))
    if len(rows) > MAX_ROWS:
        raise SyncError(f"View returned more than {MAX_ROWS} rows; refusing to sync")
    return rows


def normalise(rows, today=None):
    """Validate view rows -> {date_iso: {item_name_lower: quantity}}.

    Negative quantities (net returns) are kept as-is for the day aggregate;
    kargo stores absolute daily quantities, so a corrected day replaces the
    old one. Rows with no name or a non-finite/absurd quantity fail loudly
    instead of silently syncing a partial day.
    """
    today = today or date.today()
    out = defaultdict(lambda: defaultdict(float))
    for i, r in enumerate(rows):
        name = str(r.get("item_name") or "").strip()
        if not name:
            raise SyncError(f"Row {i}: empty item_name")
        d = r.get("sale_date")
        if hasattr(d, "date"):
            d = d.date()
        if isinstance(d, str):
            d = date.fromisoformat(d[:10])
        if not isinstance(d, date) or d > today:
            raise SyncError(f"Row {i}: bad/future sale_date {r.get('sale_date')!r}")
        q = float(r.get("quantity_sold"))
        if not math.isfinite(q) or abs(q) > MAX_QUANTITY:
            raise SyncError(f"Row {i}: bad quantity_sold {r.get('quantity_sold')!r}")
        out[d.isoformat()][name.lower()] += q
    return {d: dict(items) for d, items in sorted(out.items())}


def fingerprint(sales_by_day):
    """Stable hash of the aggregate payload, for local change detection."""
    blob = json.dumps(sales_by_day, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def rpc(cfg, name, payload, opener=None):
    """POST one Supabase RPC with the publishable key; token is in payload."""
    url = f"{cfg['supabase_url']}/rest/v1/rpc/{name}"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "apikey": cfg["anon_key"],
            "Authorization": f"Bearer {cfg['anon_key']}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    open_fn = opener or urllib.request.urlopen
    last = None
    for attempt in range(1, RETRIES + 1):
        try:
            with open_fn(req, timeout=HTTP_TIMEOUT) as resp:
                body = resp.read().decode("utf-8")
                return json.loads(body) if body else None
        except urllib.error.HTTPError as exc:
            if 400 <= exc.code < 500:
                raise SyncError(f"{name} rejected (HTTP {exc.code}); not retrying") from exc
            last = exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last = exc
        if attempt < RETRIES:
            time.sleep(2 ** (attempt - 1))
    raise SyncError(f"{name} failed after {RETRIES} attempts: {last}")


def compute_usage(menu, items):
    """Map sold items through recipes -> (payload, unmatched_names)."""
    by_name, recipes = {}, {}
    for m in menu or []:
        key = str(m.get("item_name") or "").strip().lower()
        if not key or key in by_name:
            continue
        by_name[key] = m["id"]
        recipes[m["id"]] = [
            (i["material_id"], float(i["quantity"]))
            for i in m.get("ingredients") or []
            if math.isfinite(float(i["quantity"])) and float(i["quantity"]) > 0
        ]
    used, unmatched = defaultdict(float), []
    for name, sold in items.items():
        mid = by_name.get(name)
        if mid is None or not recipes.get(mid):
            unmatched.append(name)
            continue
        for material_id, qty in recipes[mid]:
            used[material_id] += qty * sold
    payload = [{"material_id": m, "quantity": round(q, 3)}
               for m, q in sorted(used.items()) if round(q, 3) != 0]
    return payload, unmatched


def load_state(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_state(path, state):
    """Atomic local state: last confirmed fingerprint + sync time only."""
    p = Path(path)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(state), encoding="utf-8")
    tmp.replace(p)


def queue_path_for(state_path):
    return Path(state_path).with_name(".oneclick_sync_queue.json")


def _valid_queue(data):
    """Sanitise a loaded queue -> {day_iso: {item_name: quantity}} or None."""
    if not isinstance(data, dict) or not isinstance(data.get("days"), dict):
        return None
    out = {}
    for day, items in data["days"].items():
        try:
            date.fromisoformat(str(day)[:10])
        except ValueError:
            return None
        if not isinstance(items, dict):
            return None
        clean = {}
        for name, qty in items.items():
            q = float(qty)
            if not str(name).strip() or not math.isfinite(q) or abs(q) > MAX_QUANTITY:
                return None
            clean[str(name)] = q
        if clean:
            out[str(day)[:10]] = clean
    return out


def load_queue(path):
    """Load queued sales; fall back to the .bak mirror if main is corrupt."""
    p = Path(path)
    for candidate in (p, p.with_suffix(p.suffix + ".bak")):
        try:
            days = _valid_queue(json.loads(candidate.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            days = None
        if days is not None:
            if candidate != p:
                log.warning("Offline queue file unreadable; recovered %d day(s) from backup", len(days))
            return days
    if p.exists():
        log.warning("Offline queue and its backup are both unreadable; starting with an empty queue")
    return {}


def save_queue(path, sales_by_day):
    """Atomically persist the queue plus a .bak mirror of the same snapshot."""
    p = Path(path)
    blob = json.dumps({"days": sales_by_day,
                       "queued_at": time.strftime("%Y-%m-%dT%H:%M:%S%z")},
                      ensure_ascii=False, sort_keys=True)
    for target in (p, p.with_suffix(p.suffix + ".bak")):
        tmp = target.with_suffix(target.suffix + ".tmp")
        tmp.write_text(blob, encoding="utf-8")
        tmp.replace(target)


def clear_queue(path):
    p = Path(path)
    for target in (p, p.with_suffix(p.suffix + ".bak")):
        try:
            target.unlink()
        except OSError:
            pass


def merge_queue(queued, fresh, today):
    """Queued offline days + fresh read (fresh wins a day); prune stale.

    Returns (sales_by_day, pruned_days). A fresh aggregate for a day is the
    complete current truth for that day, so it replaces the queued copy.
    """
    cutoff = today - timedelta(days=MAX_QUEUE_AGE_DAYS)
    merged, pruned = {}, []
    for day, items in sorted({**queued, **fresh}.items()):
        d = date.fromisoformat(day)
        if d < cutoff or d > today:
            pruned.append(day)
        else:
            merged[day] = items
    return merged, pruned


def sync_once(cfg, state_path, dry_run=False, today=None, connect=None, opener=None, queue_path=None):
    """One pass: backfill window -> aggregate -> post each changed day.

    Returns number of product-day rows posted (or that would post). Raises
    SyncError when nothing matched, so a silent no-op never reads as success.
    """
    today = today or date.today()
    start = today - timedelta(days=BACKFILL_DAYS - 1)
    rows = read_sales(cfg, start, today, connect=connect)
    fresh = normalise(rows, today=today)
    qpath = Path(queue_path) if queue_path else queue_path_for(state_path)
    queued = load_queue(qpath)
    sales, pruned = merge_queue(queued, fresh, today)
    if pruned:
        log.warning("Pruned %d queued day(s) older than %d days (never confirmed): %s",
                    len(pruned), MAX_QUEUE_AGE_DAYS, ", ".join(pruned))
    if not sales:
        if queued and not dry_run:
            clear_queue(qpath)
        log.info("No sales rows in the last %d days and queue is empty; nothing to sync",
                 BACKFILL_DAYS)
        return 0
    if queued:
        log.info("Replaying offline queue: %d queued day(s), %d day(s) total",
                 len(queued), len(sales))
    fp = fingerprint(sales)
    state = load_state(state_path)
    if not dry_run and state.get("fingerprint") == fp:
        # Already confirmed (e.g. crash after confirm, before queue clear).
        clear_queue(qpath)
        log.info("No change since last confirmed sync (%d day(s)); skipping", len(sales))
        return 0
    if not dry_run:
        # Backup BEFORE any network call: offline/crash from here on loses
        # nothing, even if these days fall out of the 7-day read window.
        save_queue(qpath, sales)

    data = rpc(cfg, "sync_menu", {"p_token": cfg["token"]}, opener=opener) or {}
    if data.get("cafe_id") and str(data["cafe_id"]) != str(cfg["cafe_id"]):
        raise SyncError("KARGO_SYNC_TOKEN belongs to a different cafe than KARGO_CAFE_ID")
    menu = data.get("menu") or []
    if not menu:
        raise SyncError("No menu items/recipes in kargo for this cafe; nothing synced")

    posted, unmatched_all = 0, []
    for day, items in sales.items():
        payload, unmatched = compute_usage(menu, items)
        unmatched_all.extend(unmatched)
        if not payload:
            continue
        if dry_run:
            log.info("%s: [dry-run] would sync %d product(s)", day, len(payload))
        else:
            rpc(cfg, "apply_consumption_token",
                {"p_token": cfg["token"], "p_day": day, "p_used": payload},
                opener=opener)
            log.info("%s: synced %d product(s)", day, len(payload))
        posted += len(payload)
    if unmatched_all:
        log.warning("%d item(s) matched no recipe (first: %s); fix menu/recipes in kargo",
                    len(set(unmatched_all)), sorted(set(unmatched_all))[0])
    if posted == 0:
        raise SyncError("No sales matched a menu recipe; nothing synced (kept in offline queue)")
    if not dry_run and unmatched_all:
        # Matched days are confirmed, but unmatched items would be lost if we
        # cleared the queue / marked the fingerprint. Keep both so the next
        # pass retries after recipes are fixed; re-posting is idempotent.
        log.warning("Keeping offline queue: %d unmatched item(s) still need a recipe",
                    len(set(unmatched_all)))
    elif not dry_run:
        # Only after every day above was confirmed by kargo.
        save_state(state_path, {"fingerprint": fp,
                                "last_sync_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
                                "days": sorted(sales)})
        clear_queue(qpath)
    return posted


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--once", action="store_true", help="one sync pass (default)")
    ap.add_argument("--watch", action="store_true", help="loop forever")
    ap.add_argument("--every", type=int, default=DEFAULT_EVERY_SECONDS,
                    help="seconds between passes in --watch (default 900 = 15 min)")
    ap.add_argument("--dry-run", action="store_true", help="read + compute, send nothing")
    ap.add_argument("--state", default=str(Path(__file__).with_name(".oneclick_sync_state.json")))
    ap.add_argument("--queue", default=None,
                    help="offline queue file (default: .oneclick_sync_queue.json beside --state)")
    a = ap.parse_args(argv)
    if a.every < 60:
        ap.error("--every must be at least 60 seconds")
    try:
        cfg = check_env()
    except (SyncError, ValueError) as exc:
        sys.exit(f"Refusing to start: {exc}")
    if not a.watch:
        try:
            n = sync_once(cfg, a.state, dry_run=a.dry_run, queue_path=a.queue)
        except SyncError as exc:
            sys.exit(f"Failed: {exc}")
        log.info("%s %d product-day row(s)", "Would sync" if a.dry_run else "Synced", n)
        return
    log.info("Watching every %ds (Ctrl+C to stop)", a.every)
    while True:
        try:
            sync_once(cfg, a.state, dry_run=a.dry_run, queue_path=a.queue)
        except SyncError as exc:
            log.error("Sync pass failed (will retry next cycle): %s", exc)
        except Exception as exc:  # keep the loop alive on a cashier PC
            log.error("Unexpected sync error (will retry next cycle): %s", exc)
        time.sleep(a.every)


if __name__ == "__main__":
    main()
