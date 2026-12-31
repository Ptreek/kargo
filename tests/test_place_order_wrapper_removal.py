"""Static tests: ambiguous 2-arg place_order wrapper removal (draft only).

No database, no network: these pin the proposed migration, the canonical
schema, and the PostgREST resolution contract so the ambiguity cannot
creep back. Live application still needs Youssef + miles approval.
"""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCHEMA = (ROOT / "schema.sql").read_text(encoding="utf-8")
MIGRATION = (ROOT / "supabase/proposed_place_order_wrapper_removal.sql").read_text(encoding="utf-8")
PLAN = (ROOT / "docs/place-order-valid-cart-negative-proof.md").read_text(encoding="utf-8")
MIGRATION_SQL = re.sub(r"^--.*$", "", MIGRATION, flags=re.M)


class WrapperRemoval(unittest.TestCase):
    def test_migration_is_proposed_not_applied(self):
        self.assertIn("PROPOSED migration", MIGRATION)
        self.assertIn("NOT applied to production", MIGRATION)
        self.assertIn("Youssef AND miles", MIGRATION)

    def test_revoke_before_drop_and_idempotent(self):
        revoke = MIGRATION_SQL.index("revoke all on function public.place_order(uuid, jsonb)")
        drop = MIGRATION_SQL.index("drop function if exists public.place_order(uuid, jsonb)")
        self.assertLess(revoke, drop)
        self.assertIn("to_regprocedure('public.place_order(uuid,jsonb)')", MIGRATION_SQL)
        for role in ("public", "anon", "authenticated", "service_role"):
            self.assertIn(role, MIGRATION_SQL[revoke:drop])

    def test_only_the_wrapper_is_dropped(self):
        drops = re.findall(r"drop function[^;]*;", MIGRATION_SQL, flags=re.I)
        self.assertEqual(len(drops), 1)
        self.assertIn("place_order(uuid, jsonb)", drops[0])
        for forbidden in (r"drop table", r"delete from", r"truncate",
                          r"create policy", r"alter policy", r"grant "):
            self.assertIsNone(re.search(forbidden, MIGRATION_SQL, flags=re.I), forbidden)

    def test_postconditions_keep_gated_entry_points(self):
        self.assertIn("to_regprocedure('public.place_order(uuid,jsonb,uuid)')", MIGRATION_SQL)
        self.assertIn("to_regprocedure('public.place_orders(jsonb,uuid)')", MIGRATION_SQL)
        self.assertIn("begin;", MIGRATION_SQL)
        self.assertIn("commit;", MIGRATION_SQL)

    def test_schema_never_recreates_wrapper(self):
        self.assertNotIn(
            "create or replace function place_order(p_merchant uuid, p_items jsonb) returns uuid",
            SCHEMA)
        self.assertNotIn("grant execute on function place_order(uuid, jsonb) to authenticated", SCHEMA)
        self.assertIn("drop function if exists place_order(uuid, jsonb);", SCHEMA)

    def test_gated_functions_and_grants_intact_in_schema(self):
        self.assertIn("create or replace function place_order(p_merchant uuid, p_items jsonb,", SCHEMA)
        self.assertIn("p_idempotency_key uuid default null)", SCHEMA)
        self.assertIn("create or replace function place_orders(p_cart jsonb, p_idempotency_key uuid default null)", SCHEMA)
        self.assertIn("grant execute on function place_order(uuid, jsonb, uuid), place_orders(jsonb, uuid),", SCHEMA)
        self.assertIn("assert_supplier_ordering_enabled()", SCHEMA)

    def test_postgrest_resolution_contract_documented(self):
        # Named {p_merchant, p_items}: ambiguous before, gate error after.
        self.assertIn("PGRST203", PLAN)
        self.assertIn("p_merchant", PLAN)
        self.assertIn("place_orders", PLAN)

    def test_valid_cart_proof_covers_zero_delta(self):
        for token in ("valid cart", "order_items", "stock", "notifications",
                      "wallet", "commission", "zero", "staging"):
            self.assertIn(token, PLAN.lower() if token.islower() else PLAN)
        self.assertIn("not run, nothing applied live", PLAN)


if __name__ == "__main__":
    unittest.main()
