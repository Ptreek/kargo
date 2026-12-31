import io
import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import oneclick_sync_agent as agent

CFG = {
    "supabase_url": "https://example.supabase.co", "anon_key": "anon",
    "token": "cafe-token", "cafe_id": "11111111-1111-1111-1111-111111111111",
    "sql_server": r".\SQLEXPRESS", "sql_database": "Restaurant",
    "sql_user": "kargo_readonly", "sql_password": "x",
    "view": "dbo.kargo_daily_sales", "odbc_driver": "ODBC Driver 17 for SQL Server",
}
ENV = {
    "SUPABASE_URL": CFG["supabase_url"], "SUPABASE_ANON_KEY": "anon",
    "KARGO_SYNC_TOKEN": "cafe-token", "KARGO_CAFE_ID": CFG["cafe_id"],
    "ONECLICK_SQL_SERVER": CFG["sql_server"], "ONECLICK_SQL_USER": "kargo_readonly",
    "ONECLICK_SQL_PASSWORD": "x",
}
MENU = [{"id": "m1", "item_name": "قهوه ابو عوف",
         "ingredients": [{"material_id": "coffee", "quantity": 0.02}]},
        {"id": "m2", "item_name": "شاي فتله",
         "ingredients": [{"material_id": "tea", "quantity": 1}]}]
ROWS = [
    {"sale_date": date(2026, 12, 31), "item_code": 136, "item_name": "قهوه ابو عوف",
     "category": "القهوه", "quantity_sold": 36, "unit_price": 30,
     "total_amount": 1090, "discount_amount": 0},
    {"sale_date": date(2026, 12, 31), "item_code": 151, "item_name": "شاي فتله",
     "category": "الشاي", "quantity_sold": 20, "unit_price": 20,
     "total_amount": 400, "discount_amount": 0},
]


class FakeCursor:
    description = [(k,) for k in ROWS[0]]

    def execute(self, query, start, end):
        self.query, self.params = query, (start, end)

    def fetchmany(self, n):
        return [tuple(r.values()) for r in ROWS]


class FakeConn:
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def cursor(self):
        return FakeCursor()


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def fake_opener(calls):
    def open_fn(req, timeout=None):
        payload = json.loads(req.data.decode())
        calls.append((req.full_url, payload))
        if req.full_url.endswith("/sync_menu"):
            body = {"cafe_id": CFG["cafe_id"], "menu": MENU}
        else:
            body = {"ok": True}
        return FakeResp(json.dumps(body).encode())
    return open_fn


class EnvSafety(unittest.TestCase):
    def test_service_key_refused(self):
        with self.assertRaises(agent.SyncError):
            agent.check_env({**ENV, "SUPABASE_SERVICE_KEY": "secret"})

    def test_sa_refused(self):
        with self.assertRaises(agent.SyncError):
            agent.check_env({**ENV, "ONECLICK_SQL_USER": "sa"})

    def test_unsafe_view_refused(self):
        with self.assertRaises(agent.SyncError):
            agent.check_env({**ENV, "ONECLICK_VIEW": "x; DROP TABLE y"})
        with self.assertRaises(agent.SyncError):
            agent.build_query("x; DROP TABLE y")

    def test_missing_env_refused(self):
        with self.assertRaises(agent.SyncError):
            agent.check_env({})


class Normalise(unittest.TestCase):
    def test_aggregates_by_day_and_name(self):
        out = agent.normalise(ROWS, today=date(2026, 12, 31))
        self.assertEqual(out["2026-12-31"]["قهوه ابو عوف"], 36)

    def test_future_and_bad_rows_fail_loudly(self):
        bad = [{**ROWS[0], "sale_date": date(2027, 1, 1)}]
        with self.assertRaises(agent.SyncError):
            agent.normalise(bad, today=date(2026, 12, 31))
        with self.assertRaises(agent.SyncError):
            agent.normalise([{**ROWS[0], "quantity_sold": float("nan")}],
                            today=date(2026, 12, 31))


class SyncOnce(unittest.TestCase):
    def test_posts_token_rpc_and_marks_state_only_after_confirm(self):
        calls = []
        with tempfile.TemporaryDirectory() as td:
            state = str(Path(td) / "state.json")
            n = agent.sync_once(CFG, state, today=date(2026, 12, 31),
                                connect=lambda: FakeConn(), opener=fake_opener(calls))
            self.assertEqual(n, 2)
            urls = [u for u, _ in calls]
            self.assertTrue(urls[0].endswith("/sync_menu"))
            self.assertTrue(urls[1].endswith("/apply_consumption_token"))
            payload = calls[1][1]
            self.assertEqual(payload["p_day"], "2026-12-31")
            self.assertIn({"material_id": "coffee", "quantity": 0.72}, payload["p_used"])
            self.assertTrue(Path(state).exists())
            # Same data again: fingerprint skip, no extra posts.
            calls.clear()
            n2 = agent.sync_once(CFG, state, today=date(2026, 12, 31),
                                 connect=lambda: FakeConn(), opener=fake_opener(calls))
            self.assertEqual((n2, calls), (0, []))

    def test_dry_run_posts_nothing_and_writes_no_state(self):
        calls = []
        with tempfile.TemporaryDirectory() as td:
            state = str(Path(td) / "state.json")
            # dry-run still needs menu: only sync_menu may be called
            n = agent.sync_once(CFG, state, dry_run=True, today=date(2026, 12, 31),
                                connect=lambda: FakeConn(), opener=fake_opener(calls))
            self.assertEqual(n, 2)
            self.assertEqual([u.rsplit("/", 1)[-1] for u, _ in calls], ["sync_menu"])
            self.assertFalse(Path(state).exists())

    def test_default_interval_is_15_minutes(self):
        self.assertEqual(agent.DEFAULT_EVERY_SECONDS, 900)
        self.assertEqual(agent.BACKFILL_DAYS, 7)


if __name__ == "__main__":
    unittest.main()
