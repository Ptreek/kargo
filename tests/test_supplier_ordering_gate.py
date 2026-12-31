"""Contract checks for the server-side supplier-ordering gate (X12).

Coming soon must be enforced by the database, not only by UI dimming:
a signed-in cafe calling place_order/place_orders directly must not be
able to complete an order while supplier ordering is disabled.
"""
import pathlib, re, unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


def function_body(schema, name):
    m = re.search(rf"create or replace function {name}\b.*?^end \$\$;",
                  schema, re.S | re.M)
    assert m, name
    return m.group(0)


class SupplierOrderingGateTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.schema = (ROOT / "schema.sql").read_text(encoding="utf-8")
        cls.ui = (ROOT / "ui.js").read_text(encoding="utf-8")

    def test_flag_seeded_disabled_before_gated_functions(self):
        seed = self.schema.index("'supplier_ordering_enabled', false")
        gate_def = self.schema.index("function place_order(p_merchant")
        self.assertLess(seed, gate_def)
        self.assertIn("alter table app_settings enable row level security",
                      self.schema)
        # Missing flag row must default to disabled, never open.
        helper = function_body(self.schema, "supplier_ordering_enabled")
        self.assertIn("coalesce(", helper)
        self.assertIn("false)", helper)
        self.assertIn("security definer set search_path = public", helper)

    def test_helpers_not_callable_by_authenticated(self):
        self.assertIn(
            "revoke all on function supplier_ordering_enabled()",
            self.schema)
        self.assertIn("from public, anon, authenticated", self.schema)

    def test_flag_flips_are_audited(self):
        self.assertIn("create table if not exists app_settings_audit",
                      self.schema)
        self.assertIn("app_settings_audit_trigger", self.schema)
        self.assertIn("changed_by", self.schema)

    def test_stable_error_code_mapped_in_ui(self):
        self.assertIn("using errcode = 'KARGO'", self.schema)
        self.assertIn("code==='KARGO'", self.ui)
        self.assertIn("Supplier ordering is coming soon.", self.ui)

    def test_place_order_gates_after_idempotency_before_insert(self):
        body = function_body(self.schema, "place_order")
        idem = body.index("idempotency_key = p_idempotency_key")
        gate = body.index("perform assert_supplier_ordering_enabled()")
        insert = body.index("insert into orders")
        self.assertLess(idem, gate)
        self.assertLess(gate, insert)

    def test_place_orders_gates_without_idempotency_key(self):
        body = function_body(self.schema, "place_orders")
        self.assertIn("if p_idempotency_key is null then", body)
        self.assertIn("perform assert_supplier_ordering_enabled()", body)
        # With a key it delegates; place_order returns existing orders and
        # gates before creating any new one.
        self.assertIn("place_order(entry.merchant_id::uuid", body)

    def test_single_order_insert_site(self):
        self.assertEqual(
            len(re.findall(r"insert into orders\b", self.schema)), 1)


if __name__ == "__main__":
    unittest.main()
