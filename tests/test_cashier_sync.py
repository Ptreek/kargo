"""Unit tests for cashier_sync CSV parsing and sync payload.

Supabase/dotenv are stubbed so the tests run with the standard library only:
    python -m unittest discover -s tests
"""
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
    def __init__(self):
        self.rpc_calls = []

    def table(self, name):
        if name == "menu_items":
            return FakeQuery([{"id": "m1", "item_name": "Latte"}])
        if name == "recipe_ingredients":
            return FakeQuery([{"menu_item_id": "m1", "material_id": "p1", "quantity": 0.2}])
        raise AssertionError(name)

    def rpc(self, name, params):
        self.rpc_calls.append((name, params))
        return types.SimpleNamespace(execute=lambda: types.SimpleNamespace(data=1))


class SyncTest(unittest.TestCase):
    def test_sync_uses_atomic_rpc_with_product_ids(self):
        path = write_csv("item_name,quantity_sold\nLATTE,10\nUnknown,3\n")
        db = FakeDB()
        cafe = "00000000-0000-0000-0000-000000000001"
        synced = cashier_sync.sync(db, cafe, path, "2026-12-12")
        self.assertEqual(synced, 1)
        self.assertEqual(db.rpc_calls, [("apply_consumption", {
            "p_cafe": cafe, "p_day": "2026-12-12",
            "p_used": [{"material_id": "p1", "quantity": 2.0}],
        })])


if __name__ == "__main__":
    unittest.main()
