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
        path = write_csv("item_name,price\nLatte,10\n")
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

    def test_arabic_semicolon_cp1256_export(self):
        # Shape of a real Arabic Windows cashier/Excel export: Arabic
        # headers, semicolon delimiter, cp1256 bytes, dd/mm/yyyy dates,
        # Arabic-Indic digits and a totals row that must not double-count.
        text = ("التاريخ;الصنف;الكمية;السعر\n"
                "12/12/2026;لاتيه;48;60\n"
                "12/12/2026;كابتشينو;31;55\n"
                ";الإجمالي;79;\n")
        f = tempfile.NamedTemporaryFile("wb", suffix=".csv", delete=False)
        f.write(text.encode("cp1256")); f.close()
        self.assertEqual(cashier_sync.read_sales(f.name, None),
                         {"2026-12-12": {"لاتيه": 48.0, "كابتشينو": 31.0}})
        # UTF-8 variant with Arabic-Indic digits parses the same way.
        path = write_csv("التاريخ;الصنف;الكمية\n12/12/2026;لاتيه;٤٨\n")
        self.assertEqual(cashier_sync.read_sales(path, None),
                         {"2026-12-12": {"لاتيه": 48.0}})

    def test_english_aliases_and_number_formats(self):
        path = write_csv('item,qty\nLatte,"1,250"\nMocha,"2,5"\nTea,3\n')
        self.assertEqual(cashier_sync.read_sales(path, "2026-12-12"),
                         {"2026-12-12": {"latte": 1250.0, "mocha": 2.5, "tea": 3.0}})

    def test_missing_column_error_lists_found_headers(self):
        path = write_csv("الصنف,السعر\nلاتيه,60\n")
        with self.assertRaisesRegex(ValueError, "الصنف"):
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

    def order(self, *a):
        self.orders = getattr(self, "orders", []) + list(a)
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

    def test_watch_retries_transient_failures_forever(self):
        # PartialSync = recipe fixed later in the dashboard; the file
        # itself never changes, so giving up would strand it forever.
        cafe = "00000000-0000-0000-0000-000000000001"
        with tempfile.TemporaryDirectory() as d:
            Path(d, "mix.csv").write_text(
                "item_name,quantity_sold\nLatte,1\nUnknown,1\n")
            seen, failures = {}, {}
            for _ in range(30):
                cashier_sync.watch_once(FakeDB(), cafe, d, seen, failures,
                                       "2026-12-12", max_failures=2, settle=0)
            counts = [v for k, v in failures.items()
                      if isinstance(v, int) and len(k) == 2]
            self.assertTrue(counts and counts[0] > 2)  # kept retrying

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


class CashierAuditFixes(unittest.TestCase):
    CAFE = "00000000-0000-0000-0000-000000000001"

    def test_pagination_queries_have_deterministic_order(self):
        src = Path(cashier_sync.__file__).read_text(encoding="utf-8")
        self.assertIn('.eq("cafe_id", cafe_id).order("id")', src)
        self.assertIn('.order("menu_item_id").order("material_id")', src)

    def test_watch_newest_correction_wins_and_stale_file_skipped(self):
        import os, time
        with tempfile.TemporaryDirectory() as d:
            old = Path(d, "a_old.csv"); new = Path(d, "z_new.csv")
            old.write_text("item_name,quantity_sold\nLatte,1\n")
            new.write_text("item_name,quantity_sold\nLatte,9\n")
            now = time.time()
            os.utime(old, (now - 100, now - 100))
            os.utime(new, (now, now))
            db, seen, failures = FakeDB(), {}, {}
            cashier_sync.watch_once(db, self.CAFE, d, seen, failures,
                                   "2026-12-12", settle=0)
            qtys = [c[1]["p_used"][0]["quantity"] for c in db.rpc_calls]
            self.assertEqual(qtys, [0.2, 1.8])  # oldest first, correction last
            # A stale copy dropped in later must not overwrite the correction.
            stale = Path(d, "stale.csv")
            stale.write_text("item_name,quantity_sold\nLatte,1\n")
            os.utime(stale, (now - 50, now - 50))
            cashier_sync.watch_once(db, self.CAFE, d, seen, failures,
                                   "2026-12-12", settle=0)
            self.assertEqual(len(db.rpc_calls), 2)

    def test_token_mode_uses_scoped_rpcs(self):
        path = write_csv("item_name,quantity_sold\nLatte,10\n")
        db = FakeDB()
        orig_rpc = db.rpc
        def rpc(name, params):
            if name == "sync_menu":
                return types.SimpleNamespace(execute=lambda: types.SimpleNamespace(data={
                    "cafe_id": self.CAFE,
                    "menu": [{"id": "m1", "item_name": "Latte",
                              "ingredients": [{"material_id": "p1", "quantity": 0.2}]}]}))
            return orig_rpc(name, params)
        db.rpc = rpc
        os.environ["KARGO_SYNC_TOKEN"] = "kargo_sync_test"
        try:
            self.assertEqual(cashier_sync.sync(db, self.CAFE, path, "2026-12-12"), 1)
        finally:
            del os.environ["KARGO_SYNC_TOKEN"]
        self.assertEqual(db.rpc_calls[0][0], "apply_consumption_token")
        self.assertEqual(db.rpc_calls[0][1]["p_token"], "kargo_sync_test")
        self.assertNotIn("p_cafe", db.rpc_calls[0][1])

    def test_token_mode_missing_anon_key_error_is_honest(self):
        # In token mode the fix is the anon/publishable key, never the
        # project service key on a cashier machine.
        saved = {k: os.environ.pop(k, None) for k in
                 ("SUPABASE_ANON_KEY", "SUPABASE_SERVICE_KEY")}
        os.environ["SUPABASE_URL"] = "https://example.supabase.co"
        os.environ["KARGO_SYNC_TOKEN"] = "kargo_sync_test"
        try:
            with self.assertRaises(SystemExit) as cm:
                cashier_sync.client()
            self.assertIn("SUPABASE_ANON_KEY", str(cm.exception))
        finally:
            del os.environ["KARGO_SYNC_TOKEN"]
            for k, v in saved.items():
                if v is not None:
                    os.environ[k] = v

    def test_token_schema_is_marked_applied_and_qualified(self):
        sql = (Path(cashier_sync.__file__).parent
               / "supabase" / "proposed_cashier_tokens.sql").read_text(encoding="utf-8")
        self.assertIn("APPLIED TO LIVE", sql)
        self.assertIn("extensions.digest", sql)
        self.assertIn("extensions.gen_random_bytes", sql)
        self.assertIn("cafe_sync_tokens", sql)
        self.assertIn("apply_consumption_token", sql)
        # schema.sql stays the base schema; tokens live in this file.
        live = (Path(cashier_sync.__file__).parent / "schema.sql").read_text(encoding="utf-8")
        self.assertNotIn("cafe_sync_tokens", live)

if __name__ == "__main__":
    unittest.main()
