"""Kargo - daily consumption calculator (compatibility wrapper).

Historically this was a second, divergent copy of the cashier sync (pandas,
case-sensitive item matching, log-only writes). It now delegates to
cashier_sync.sync so there is exactly one implementation: same CSV parsing,
same case-insensitive matching, same atomic log + stock deduction.

Usage:  python main.py <cafe_id> <sales.csv> <YYYY-MM-DD>
"""
import logging
import sys
from datetime import date

from cashier_sync import client, sync

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("kargo")


def calculate_daily_consumption(cafe_id: str, sales_csv_path: str, log_date: str) -> int:
    date.fromisoformat(log_date)  # raises ValueError on a bad date
    return sync(client(), cafe_id, sales_csv_path, log_date)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    try:
        calculate_daily_consumption(*sys.argv[1:])
    except Exception as exc:
        log.error("Failed: %s", exc)
        sys.exit(1)
