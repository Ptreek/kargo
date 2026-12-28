"""kargo operations core (Python mirror of ops.js).

Pure functions over lists of dicts (pandas DataFrames also accepted via
to_dict('records') when available). No credentials are ever hardcoded:
upload_to_r2 reads R2_* values from the environment only.
"""
import os
from collections import defaultdict
from datetime import date, datetime, timezone


def _rows(x):
    if x is None:
        return []
    if hasattr(x, "to_dict"):
        try:
            return x.to_dict("records")
        except Exception:
            pass
    return list(x)


def _num(v):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return 0.0
    return n if n == n and abs(n) != float("inf") else 0.0


def _r2(v):
    return round(_num(v) + 1e-9, 2)


def predict_stockout_days(sales_df, current_stock):
    totals, days = defaultdict(float), defaultdict(set)
    if isinstance(sales_df, dict):
        for k, vals in sales_df.items():
            arr = [_num(v) for v in vals]
            totals[k] = sum(arr)
            days[k] = set(range(len(arr)))
    else:
        for r in _rows(sales_df):
            k = r.get("material") or r.get("name") or r.get("sku") or r.get("item_name")
            if not k:
                continue
            totals[k] += max(0.0, _num(r.get("quantity", r.get("qty", r.get("usage", r.get("quantity_sold"))))))
            d = r.get("date") or r.get("day")
            days[k].add(str(d)[:10] if d else len(days[k]))
    out = {}
    for k, total in totals.items():
        avg = total / len(days[k]) if days[k] else 0.0
        on_hand = _num(current_stock.get(k)) if isinstance(current_stock, dict) else _num(current_stock)
        left = round(on_hand / avg, 2) if avg > 0 else None
        out[k] = {"avg_daily_usage": _r2(avg), "current_stock": on_hand, "days_left": left,
                  "stockout_risk": "unknown" if left is None else
                  "high" if left <= 2 else "medium" if left <= 5 else "low"}
    return out


def calculate_reorder_point(avg_daily_usage, lead_time_days, safety_stock):
    avg, lead, safety = max(0.0, _num(avg_daily_usage)), max(0.0, _num(lead_time_days)), max(0.0, _num(safety_stock))
    safety_units = avg * lead * safety if safety <= 1 else safety
    return {"reorder_point": _r2(avg * lead + safety_units),
            "lead_demand": _r2(avg * lead), "safety_stock_units": _r2(safety_units)}


def generate_purchase_order(cafe_id, sales_df=None, current_stock=None, cover_days=7,
                            lead_time_days=2, safety_pct=20, prices=None):
    prices = prices or {}
    pred = predict_stockout_days(sales_df or [], current_stock or {})
    lines = []
    for name, p in pred.items():
        target = p["avg_daily_usage"] * (cover_days + lead_time_days) * (1 + safety_pct / 100)
        qty = max(0, int(target - p["current_stock"] + 0.999))
        if qty <= 0:
            continue
        rp = calculate_reorder_point(p["avg_daily_usage"], lead_time_days, safety_pct / 100)["reorder_point"]
        lines.append({"material": name, "suggested_qty": qty,
                      "avg_daily_usage": p["avg_daily_usage"], "current_stock": p["current_stock"],
                      "days_left": p["days_left"], "unit_price": _num(prices.get(name)),
                      "line_total": _r2(qty * _num(prices.get(name))),
                      "reorder_point": rp, "needs_reorder": p["current_stock"] <= rp})
    return {"cafe_id": cafe_id, "status": "draft",
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "cover_days": cover_days, "lead_time_days": lead_time_days,
            "lines": lines, "total": _r2(sum(l["line_total"] for l in lines))}


def _sku(r):
    return r.get("sku") or r.get("product_id") or r.get("name") or r.get("material")


def compute_sku_velocity(orders_df, catalog=None):
    cat = {_sku(p): p for p in _rows(catalog)}
    by = {}
    for r in _rows(orders_df):
        for it in (_rows(r.get("items")) or [r]):
            k = _sku(it)
            if not k:
                continue
            v = by.setdefault(k, {"sku": k, "name": it.get("name") or (cat.get(k) or {}).get("name") or k,
                                  "qty": 0.0, "revenue": 0.0, "orders": 0, "last_sold_at": None})
            q = max(0.0, _num(it.get("quantity", it.get("qty"))))
            price = _num(it.get("price", it.get("unit_price", (cat.get(k) or {}).get("price"))))
            v["qty"] += q
            v["revenue"] += q * price
            v["orders"] += 1
            d = r.get("date") or r.get("created_at") or r.get("ordered_at")
            if d and (v["last_sold_at"] is None or str(d) > v["last_sold_at"]):
                v["last_sold_at"] = str(d)
    for k, p in cat.items():
        by.setdefault(k, {"sku": k, "name": p.get("name") or k, "qty": 0.0,
                          "revenue": 0.0, "orders": 0, "last_sold_at": None})
    out = []
    for v in by.values():
        p = cat.get(v["sku"]) or {}
        cost, price = _num(p.get("cost")), _num(p.get("price"))
        out.append({**v, "revenue": _r2(v["revenue"]), "stock": _num(p.get("stock")),
                    "cost": cost, "price": price, "unit_margin": _r2(price - cost),
                    "margin_pct": _r2((price - cost) / price * 100) if price > 0 else None,
                    "velocity": v["qty"]})
    return sorted(out, key=lambda v: (-v["qty"], -v["revenue"]))


def detect_slow_moving_skus(orders_df, days_threshold=30, catalog=None, now=None):
    ref = now or date.today()
    if isinstance(ref, str):
        ref = date.fromisoformat(ref[:10])
    out = []
    for v in compute_sku_velocity(orders_df, catalog):
        idle = None
        if v["last_sold_at"]:
            idle = (ref - date.fromisoformat(str(v["last_sold_at"])[:10])).days
        if v["stock"] > 0 and (idle is None or idle >= days_threshold):
            out.append({**v, "days_idle": idle, "slow": True})
    return sorted(out, key=lambda v: -(v["days_idle"] if v["days_idle"] is not None else 9999))


def suggest_clearance_discount(sku_stock, days_idle, cost, price):
    stock, idle, c, p = max(0.0, _num(sku_stock)), max(0.0, _num(days_idle)), _num(cost), _num(price)
    if p <= 0 or stock <= 0:
        return {"discount_pct": 0, "clearance_price": _r2(p), "reason": "no_stock_or_price"}
    want = 40 if idle >= 90 else 30 if idle >= 60 else 15 if idle >= 30 else 10 if idle >= 14 else 0
    max_by_cost = max(0.0, (p - c) / p * 100) if c > 0 else want
    pct = min(want, int(max_by_cost))
    return {"discount_pct": pct, "clearance_price": _r2(p * (1 - pct / 100)),
            "floor_price": _r2(c), "capped_by_cost": pct < want,
            "reason": "idle_stock_clearance" if pct else "not_idle_enough_or_at_cost"}


def analyze_waste_cost(waste_logs_df, recipe_df=None):
    expected, costs = defaultdict(float), {}
    for r in _rows(recipe_df):
        k = r.get("material") or r.get("name")
        if k:
            expected[k] += _num(r.get("expected_quantity", r.get("expected")))
            if r.get("unit_cost") is not None:
                costs[k] = _num(r["unit_cost"])
    by, recipe_cost, accidental_cost, normal_cost = {}, 0.0, 0.0, 0.0
    for r in _rows(waste_logs_df):
        k = r.get("material") or r.get("name")
        if not k:
            continue
        q = max(0.0, _num(r.get("quantity", r.get("qty"))))
        unit = _num(r.get("unit_cost", costs.get(k)))
        v = by.setdefault(k, {"material": k, "recipe_qty": 0.0, "accidental_qty": 0.0, "normal_qty": 0.0, "unit_cost": unit})
        if r.get("type") == "accidental":
            v["accidental_qty"] += q
            accidental_cost += q * unit
        elif r.get("type") == "normal":
            v["normal_qty"] += q
            normal_cost += q * unit
        else:
            v["recipe_qty"] += q
            recipe_cost += q * unit
    lines = [{**v, "expected_qty": _r2(expected[v["material"]]),
              "variance_qty": _r2(v["recipe_qty"] - expected[v["material"]]),
              "waste_cost": _r2((v["recipe_qty"] + v["accidental_qty"] + v["normal_qty"]) * v["unit_cost"])}
             for v in by.values()]
    return {"lines": lines, "recipe_waste_cost": _r2(recipe_cost),
            "accidental_waste_cost": _r2(accidental_cost),
            "normal_waste_cost": _r2(normal_cost),
            "total_waste_cost": _r2(recipe_cost + accidental_cost + normal_cost)}


def waste_qty_from_pct(base_quantity, waste_pct):
    """Normal in-use waste: quantity wasted = quantity used x waste_pct%."""
    base = max(0.0, _num(base_quantity))
    pct = min(100.0, max(0.0, _num(waste_pct)))
    return round(base * pct / 100, 3)


def calculate_commission_and_settlement(po_total, rate=0):
    total = max(0.0, _num(po_total))
    r = _num(rate)
    if r > 1:
        r /= 100
    r = min(1.0, max(0.0, r))
    commission = _r2(total * r)
    return {"po_total": _r2(total), "commission_rate": r,
            "kargo_commission": commission, "supplier_settlement": _r2(total - commission)}


def reconcile_wallet_transactions(ledger_df, invoices=None):
    open_inv = [{"id": i.get("id"), "total": _r2(i.get("total", i.get("amount"))),
                 "reference": i.get("reference"), "paid": 0.0} for i in _rows(invoices)]
    matched, unmatched = [], []
    for tx in _rows(ledger_df):
        amt = _r2(tx.get("amount"))
        inv = next((i for i in open_inv if i["reference"] and tx.get("reference") == i["reference"]
                    and i["paid"] < i["total"]), None) \
            or next((i for i in open_inv if tx.get("invoice_id") and i["id"] == tx["invoice_id"]
                     and i["paid"] < i["total"]), None) \
            or next((i for i in open_inv if i["paid"] < i["total"]
                     and _r2(i["total"] - i["paid"]) == amt), None)
        if inv:
            inv["paid"] = _r2(inv["paid"] + amt)
            matched.append({**tx, "invoice_id": inv["id"]})
        else:
            unmatched.append(tx)
    balances = [{**i, "remaining": _r2(i["total"] - i["paid"]),
                 "status": "settled" if i["paid"] >= i["total"] else "partial" if i["paid"] > 0 else "open"}
                for i in open_inv]
    return {"matched": matched, "unmatched": unmatched, "invoices": balances,
            "total_open_debt": _r2(sum(i["remaining"] for i in balances))}


R2_ENV_VARS = ("R2_ENDPOINT_URL", "R2_ACCESS_KEY_ID",
               "R2_SECRET_ACCESS_KEY", "R2_BUCKET")


def r2_config_status(env=None):
    """Report which R2 env vars are present (names only, never values)."""
    import os as _os
    e = _os.environ if env is None else env
    present = [k for k in R2_ENV_VARS if e.get(k)]
    missing = [k for k in R2_ENV_VARS if not e.get(k)]
    return {"configured": not missing, "present": present, "missing": missing}


def upload_to_r2(file_path, bucket=None, key=None):
    """Upload to Cloudflare R2 via boto3 S3 API. Credentials/endpoint come
    from environment only: R2_ENDPOINT_URL, R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY, optional R2_BUCKET. Never hardcode secrets."""
    bucket = bucket or os.environ.get("R2_BUCKET")
    endpoint = os.environ.get("R2_ENDPOINT_URL")
    access = os.environ.get("R2_ACCESS_KEY_ID")
    secret = os.environ.get("R2_SECRET_ACCESS_KEY")
    if not (bucket and endpoint and access and secret):
        raise RuntimeError("R2 not configured: set R2_ENDPOINT_URL, R2_ACCESS_KEY_ID, "
                           "R2_SECRET_ACCESS_KEY and R2_BUCKET (or pass bucket) in the environment")
    import boto3  # imported lazily; only needed when actually uploading
    client = boto3.client("s3", endpoint_url=endpoint,
                          aws_access_key_id=access, aws_secret_access_key=secret,
                          region_name="auto")
    key = key or os.path.basename(file_path)
    client.upload_file(file_path, bucket, key)
    return {"bucket": bucket, "key": key}


def _pdf_escape(s):
    return str(s).replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def generate_invoice_pdf(po_data, out_path=None):
    """Minimal dependency-free PDF invoice (Latin text; Arabic names are
    transliterated by the caller or shown in the WhatsApp text version)."""
    lines = ["kargo invoice", f"PO: {po_data.get('id', 'draft')}",
             f"Cafe: {po_data.get('cafe_id', '')}",
             f"Date: {date.today().isoformat()}", ""]
    for l in _rows(po_data.get("lines")):
        qty = l.get("suggested_qty", l.get("quantity", l.get("qty", "")))
        lines.append(f"{l.get('material') or l.get('name', '')}  x{qty}  "
                     f"@ {l.get('unit_price', l.get('price', ''))}  = {l.get('line_total', '')}")
    lines += ["", f"Total: {po_data.get('total', 0)} EGP"]
    content = "BT /F1 12 Tf 50 800 Td 16 TL " + " ".join(
        f"({_pdf_escape(l)}) Tj T*" for l in lines) + " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        "/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(content.encode())} >>\nstream\n{content}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf += f"{i} 0 obj\n{body}\nendobj\n".encode()
    xref = len(pdf)
    pdf += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    for off in offsets:
        pdf += f"{off:010d} 00000 n \n".encode()
    pdf += (f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
            f"startxref\n{xref}\n%%EOF").encode()
    if out_path:
        with open(out_path, "wb") as f:
            f.write(pdf)
        return out_path
    return bytes(pdf)


def shift_variance(opening, received, expected_usage, closing_count, unit_cost=0):
    expected = _r2(_num(opening) + _num(received) - _num(expected_usage))
    variance = _r2(expected - _num(closing_count))
    return {"expected_closing": expected, "closing_count": _r2(_num(closing_count)),
            "variance_qty": variance, "variance_cost": _r2(variance * _num(unit_cost)),
            "status": "loss" if variance > 0 else "surplus" if variance < 0 else "balanced"}


def reorder_alert(avg_daily_usage, lead_time_days, safety_stock, on_hand):
    rp = calculate_reorder_point(avg_daily_usage, lead_time_days, safety_stock)
    stock = _num(on_hand)
    return {**rp, "on_hand": stock, "should_reorder": stock <= rp["reorder_point"],
            "days_left": _r2(stock / _num(avg_daily_usage)) if _num(avg_daily_usage) > 0 else None}
