"""Unit tests for cashier_sync CSV parsing and sync payload.

Supabase/dotenv are stubbed so the tests run with the standard library only:
    python -m unittest discover -s tests
"""
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.modules.setdefault("dotenv", types.SimpleNamespace(load_dotenv=lambda: None))
sys.modules.setdefault("supabase", types.SimpleNamespace(create_client=None))

import cashier_sync  # noqa: E402


def write_csv(text):
    f = tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8")
    f.write(text)
    f.close()
    return f.name


class ReadSalesTest(unittest.TestCase):
    def test_case_insensitive_and_aggregates(self):
        path = write_csv("date,item_name,quantity_sold\n2026-12-12,Latte,10\n2026-12-12, latte ,5\n")
        self.assertEqual(cashier_sync.read_sales(path, None),
                         {"2026-12-12": {"latte": 15.0}})

    def test_missing_column_fails_loudly(self):
        path = write_csv("item_name,qty\nLatte,10\n")
        with self.assertRaises(ValueError):
            cashier_sync.read_sales(path, "2026-12-12")

    def test_nan_inf_and_negative_rows_are_skipped(self):
        path = write_csv(
            "item_name,quantity_sold\nLatte,NaN\nMocha,inf\nTea,-3\nEspresso,4\n")
        self.assertEqual(cashier_sync.read_sales(path, "2026-12-12"),
                         {"2026-12-12": {"espresso": 4.0}})

    def test_headers_with_spaces_and_case(self):
        path = write_csv(" Date , Item_Name , quantity_sold \n2026-12-12,Latte,3\n")
        self.assertEqual(cashier_sync.read_sales(path, None),
                         {"2026-12-12": {"latte": 3.0}})

    def test_future_date_and_huge_quantity_rows_are_skipped(self):
        import datetime
        future = (datetime.date.today() + datetime.timedelta(days=30)).isoformat()
        path = write_csv(
            "date,item_name,quantity_sold\n"
            f"{future},Latte,5\n2026-12-12,Latte,999999999\n2026-12-12,Tea,2\n")
        self.assertEqual(cashier_sync.read_sales(path, None),
                         {"2026-12-12": {"tea": 2.0}})

    def test_no_usable_rows_raises(self):
        path = write_csv("item_name,quantity_sold\nLatte,NaN\n")
        with self.assertRaises(ValueError):
            cashier_sync.read_sales(path, "2026-12-12")


class FakeQuery:
    def __init__(self, rows):
        self.rows = rows

    def select(self, *a):
        return self

    def eq(self, *a):
        return self

    def in_(self, *a):
        return self

    def range(self, start, end):
        self._slice = (start, end + 1)
        return self

    def execute(self):
        start, end = getattr(self, "_slice", (0, len(self.rows)))
        return types.SimpleNamespace(data=self.rows[start:end])


class FakeDB:
    def __init__(self, menu=None, recipes=None, rpc_failures=0):
        self.rpc_calls = []
        self.menu = [{"id": "m1", "item_name": "Latte"}] if menu is None else menu
        self.recipes = ([{"menu_item_id": "m1", "material_id": "p1", "quantity": 0.2}]
                        if recipes is None else recipes)
        self.rpc_failures = rpc_failures

    def table(self, name):
        if name == "menu_items":
            return FakeQuery(self.menu)
        if name == "recipe_ingredients":
            return FakeQuery(self.recipes)
        raise AssertionError(name)

    def rpc(self, name, params):
        def execute():
            if self.rpc_failures > 0:
                self.rpc_failures -= 1
                raise ConnectionError("network down")
            self.rpc_calls.append((name, params))
            return types.SimpleNamespace(data=1)
        return types.SimpleNamespace(execute=execute)


class SyncTest(unittest.TestCase):
    def test_sync_uses_atomic_rpc_with_product_ids(self):
        path = write_csv("item_name,quantity_sold\nLATTE,10\nUnknown,3\n")
        db = FakeDB()
        cafe = "00000000-0000-0000-0000-000000000001"
        with self.assertRaises(cashier_sync.PartialSync):
            cashier_sync.sync(db, cafe, path, "2026-12-12")
        self.assertEqual(db.rpc_calls, [("apply_consumption", {
            "p_cafe": cafe, "p_day": "2026-12-12",
            "p_used": [{"material_id": "p1", "quantity": 2.0}],
        })])

    def test_nothing_synced_raises_instead_of_silent_success(self):
        cafe = "00000000-0000-0000-0000-000000000001"
        path = write_csv("item_name,quantity_sold\nUnknown,3\n")
        with self.assertRaises(cashier_sync.NothingSynced):
            cashier_sync.sync(FakeDB(), cafe, path, "2026-12-12")
        path = write_csv("item_name,quantity_sold\nLatte,3\n")
        with self.assertRaises(cashier_sync.NothingSynced):  # no menu items
            cashier_sync.sync(FakeDB(menu=[]), cafe, path, "2026-12-12")
        with self.assertRaises(cashier_sync.NothingSynced):  # empty recipe
            cashier_sync.sync(FakeDB(recipes=[]), cafe, path, "2026-12-12")

    def test_dry_run_writes_nothing(self):
        path = write_csv("item_name,quantity_sold\nLatte,10\n")
        db = FakeDB()
        cafe = "00000000-0000-0000-0000-000000000001"
        self.assertEqual(cashier_sync.sync(db, cafe, path, "2026-12-12", dry_run=True), 1)
        self.assertEqual(db.rpc_calls, [])

    def test_rpc_retries_transient_failures(self):
        path = write_csv("item_name,quantity_sold\nLatte,10\n")
        db = FakeDB(rpc_failures=2)
        cafe = "00000000-0000-0000-0000-000000000001"
        orig = cashier_sync.time.sleep
        cashier_sync.time.sleep = lambda *_: None
        try:
            self.assertEqual(cashier_sync.sync(db, cafe, path, "2026-12-12"), 1)
        finally:
            cashier_sync.time.sleep = orig
        self.assertEqual(len(db.rpc_calls), 1)


class WatchAndArgsTest(unittest.TestCase):
    def test_watch_gives_up_on_unchanged_failing_file(self):
        cafe = "00000000-0000-0000-0000-000000000001"
        with tempfile.TemporaryDirectory() as d:
            Path(d, "bad.csv").write_text("item_name,quantity_sold\nUnknown,1\n")
            seen, failures = {}, {}
            for _ in range(4):
                cashier_sync.watch_once(FakeDB(), cafe, d, seen, failures,
                                       "2026-12-12", max_failures=2, settle=0)
            # Capped at max_failures, not retried forever.
            self.assertEqual(list(failures.values()), [2])
            self.assertEqual(seen, {})

    def test_watch_marks_synced_file_seen(self):
        cafe = "00000000-0000-0000-0000-000000000001"
        with tempfile.TemporaryDirectory() as d:
            Path(d, "ok.csv").write_text("item_name,quantity_sold\nLatte,1\n")
            seen, failures = {}, {}
            db = FakeDB()
            cashier_sync.watch_once(db, cafe, d, seen, failures,
                                   "2026-12-12", settle=0)
            cashier_sync.watch_once(db, cafe, d, seen, failures,
                                   "2026-12-12", settle=0)
            self.assertEqual(len(db.rpc_calls), 1)  # second pass skipped it

    def test_cafe_id_from_env_and_csv_only_positional(self):
        env = {"KARGO_CAFE_ID": "cafe-1", "KARGO_EXPORT_FOLDER": "./exp"}
        a = cashier_sync.resolve_args(["sales.csv"], env=env)
        self.assertEqual((a.cafe_id, a.csv), ("cafe-1", "sales.csv"))
        a = cashier_sync.resolve_args(["cafe-2", "sales.csv"], env=env)
        self.assertEqual(a.cafe_id, "cafe-2")  # CLI overrides env
        a = cashier_sync.resolve_args(["--watch"], env=env)
        self.assertEqual((a.cafe_id, a.watch), ("cafe-1", "./exp"))


if __name__ == "__main__":
    unittest.main()
