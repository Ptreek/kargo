"""Static contract checks for the PR9 admin control center in schema.sql.

No database is available in CI, so these checks pin the security-relevant
shape of the SQL: admin-only RPCs with explicit is_admin() checks, the
self/last-admin demotion guards, an append-only audit log, audit triggers
for direct admin writes, the central restock trigger (and no manual
restock left in cancel_order to double it), and narrow grants. They are a
regression net for the SQL text, not a substitute for applying the section
to a scratch Supabase project before live.
"""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCHEMA = (ROOT / "schema.sql").read_text(encoding="utf-8")

# The PR9 section is everything after its banner; several invariants
# (no widened policies/grants, ordering) only hold inside it.
PR9 = SCHEMA[SCHEMA.index("PR9 ADDITIVE UPDATE"):]

ADMIN_RPCS = {
    "admin_list_profiles": "admin_list_profiles()",
    "admin_set_profile": "admin_set_profile(p_user uuid, p_role text",
    "admin_update_product": (
        "admin_update_product(p_product uuid,\n"
        "  p_price numeric, p_stock integer, p_min_stock integer, "
        "p_is_active boolean)"),
    "admin_archive_product": "admin_archive_product(p_product uuid)",
    "admin_set_cafe_stock": "admin_set_cafe_stock(p_cafe uuid, p_product uuid,",
    "admin_send_notification": "admin_send_notification(p_audience text,",
}
WRITE_RPCS = [n for n in ADMIN_RPCS if n != "admin_list_profiles"]


def function_bodies(name, text=SCHEMA):
    """All $$-quoted bodies of `create or replace function name(...)`."""
    bodies = []
    for m in re.finditer(
            r"create (?:or replace )?function " + re.escape(name) + r"\b", text):
        start = text.index("$$", m.end())
        end = text.index("$$", start + 2)
        bodies.append(text[start + 2:end])
    return bodies


def function_headers(name, text=SCHEMA):
    """Text between the function name and its body (return type, language,
    security definer, search_path...)."""
    headers = []
    for m in re.finditer(
            r"create (?:or replace )?function " + re.escape(name) + r"\b", text):
        headers.append(text[m.end():text.index("$$", m.end())])
    return headers


class Pr9SectionTest(unittest.TestCase):
    def test_pr9_marked_not_applied_and_needs_approval(self):
        self.assertIn("NOT YET APPLIED", PR9)
        self.assertIn("Youssef's explicit approval", PR9)
        self.assertIn("degrades gracefully", PR9)

    def test_pr8_comment_says_applied(self):
        # The PR8 section was applied live 2026-12-17; its old
        # "NOT YET APPLIED" claim must not survive outside PR9.
        self.assertIn("kargo_pr8_plans_notifications_visibility", SCHEMA)
        self.assertNotIn("NOT YET APPLIED", SCHEMA[:SCHEMA.index("PR9 ADDITIVE")])

    def test_pr9_after_blanket_revoke(self):
        # Grants in PR9 must come after the blanket table revoke, or a
        # whole-file re-run would strip them.
        self.assertLess(
            SCHEMA.index("revoke all on all tables in schema public"),
            SCHEMA.index("PR9 ADDITIVE UPDATE"))

    def test_dollar_quotes_balanced(self):
        self.assertEqual(SCHEMA.count("$$") % 2, 0)


class AdminRpcTest(unittest.TestCase):
    def test_signatures_present(self):
        for name, signature in ADMIN_RPCS.items():
            self.assertIn("function " + signature, SCHEMA, name)

    def test_return_types(self):
        self.assertIn(
            "returns table(id uuid, email text, role text, org_name text,",
            SCHEMA)
        self.assertIn("returns integer", function_headers(
            "admin_send_notification")[0])
        for name in ("admin_set_profile", "admin_update_product",
                     "admin_archive_product"):
            self.assertIn("returns void", function_headers(name)[0], name)
        self.assertIn("returns timestamptz",
                      function_headers("admin_set_cafe_stock")[0])

    def test_every_rpc_admin_only_definer_fixed_search_path(self):
        for name in ADMIN_RPCS:
            for header in function_headers(name):
                self.assertIn("security definer", header, name)
                self.assertIn("set search_path = public", header, name)
            for body in function_bodies(name):
                self.assertIn("if not is_admin() then", body, name)
                self.assertIn("raise exception 'admins only'", body, name)

    def test_every_write_rpc_audits(self):
        for name in WRITE_RPCS:
            for body in function_bodies(name):
                self.assertIn("write_audit(", body, name)

    def test_list_profiles_joins_auth_users(self):
        body = function_bodies("admin_list_profiles")[0]
        self.assertIn("from profiles p join auth.users u on u.id = p.id", body)
        self.assertIn("u.email::text", body)

    def test_set_profile_guards(self):
        body = function_bodies("admin_set_profile")[0]
        self.assertIn("p_role not in ('cafe','merchant','admin')", body)
        # Cannot demote yourself; cannot demote the last admin; role
        # changes serialized so two admins cannot demote each other.
        self.assertIn("p_user = auth.uid() and p_role <> 'admin'", body)
        self.assertIn("cannot demote the last admin", body)
        self.assertIn("count(*) into admin_count from profiles "
                      "where role = 'admin'", body)
        self.assertIn("pg_advisory_xact_lock", body)
        # profiles (authoritative) and auth metadata kept in sync.
        self.assertIn("update profiles set role = p_role", body)
        self.assertIn("update auth.users", body)
        self.assertIn("raw_user_meta_data", body)
        self.assertIn("jsonb_build_object('role', p_role, 'org_name', org)",
                      body)

    def test_update_product_validation(self):
        body = function_bodies("admin_update_product")[0]
        self.assertIn("p_price < prev.cost", body)          # price >= cost
        self.assertIn("p_stock < 0 or p_min_stock < 0", body)
        self.assertIn("'NaN'::numeric", body)
        self.assertIn("for update", body)                   # locks the row

    def test_archive_is_soft_delete_only(self):
        body = function_bodies("admin_archive_product")[0]
        self.assertIn("set is_active = false", body)
        self.assertNotIn("delete from products", SCHEMA.lower())

    def test_set_cafe_stock_validation_and_upsert(self):
        body = function_bodies("admin_set_cafe_stock")[0]
        self.assertIn("role = 'cafe'", body)
        self.assertIn("p_on_hand < 0", body)
        self.assertIn("'NaN'::numeric", body)
        self.assertIn("on conflict (cafe_id, product_id) do update", body)

    def test_send_notification_contract(self):
        body = function_bodies("admin_send_notification")[0]
        self.assertIn(
            "p_audience not in ('user','cafes','merchants','businesses')",
            body)
        self.assertIn("pr.role in ('cafe','merchant')", body)  # businesses
        self.assertIn("'admin_message'", body)
        self.assertIn("jsonb_build_object('title', title_t, 'body', body_t,",
                      body)
        self.assertIn("'audience', p_audience", body)
        self.assertIn("char_length(title_t) not between 1 and 120", body)
        self.assertIn("char_length(body_t) not between 1 and 1000", body)
        self.assertIn("get diagnostics n = row_count", body)
        self.assertIn("return n", body)

    def test_rpc_grants_narrow(self):
        # Revoked from public/anon, executable by authenticated only; the
        # is_admin() check inside each RPC is what actually gates access.
        for sig in ("admin_list_profiles()",
                    "admin_set_profile(uuid, text, text)",
                    "admin_update_product(uuid, numeric, integer, integer, boolean)",
                    "admin_archive_product(uuid)",
                    "admin_set_cafe_stock(uuid, uuid, numeric, timestamptz)",
                    "admin_send_notification(text, uuid, text, text)"):
            self.assertIn(sig, PR9)
        self.assertRegex(
            PR9, r"(?s)revoke all on function admin_list_profiles\(\),.*?"
                 r"from public, anon;")
        self.assertRegex(
            PR9, r"(?s)grant execute on function admin_list_profiles\(\),.*?"
                 r"to authenticated;")
        self.assertNotRegex(PR9, r"grant execute on function admin_\w+\([^)]*\)[^;]*\bto (anon|public)\b")


class AuditLogTest(unittest.TestCase):
    def test_table_shape(self):
        self.assertIn("create table if not exists audit_log (", PR9)
        for column in ("id uuid primary key",
                       "actor_id uuid references auth.users on delete set null",
                       "action text not null",
                       "entity_type text not null",
                       "entity_id text not null",
                       "details jsonb not null",
                       "created_at timestamptz"):
            self.assertIn(column, PR9, column)

    def test_rls_admin_select_only(self):
        self.assertIn("alter table audit_log enable row level security", PR9)
        self.assertIn(
            "create policy audit_select_admin on audit_log for select "
            "to authenticated\n  using (is_admin())", PR9)
        # No client write path: no insert/update/delete policy, and the
        # only authenticated grant is select.
        self.assertNotRegex(
            PR9, r"create policy \w+ on audit_log for (insert|update|delete|all)")
        self.assertIn("revoke all on audit_log from public, anon, authenticated",
                      PR9)
        self.assertIn("grant select on audit_log to authenticated", PR9)
        self.assertNotRegex(
            PR9, r"grant [^;]*\b(insert|update|delete)\b[^;]*on audit_log "
                 r"to authenticated")

    def test_write_audit_not_client_executable(self):
        self.assertIn(
            "revoke all on function write_audit(text, text, text, jsonb)\n"
            "  from public, anon, authenticated", PR9)
        body = function_bodies("write_audit")[0]
        self.assertIn("insert into audit_log", body)
        self.assertIn("auth.uid()", body)  # actor recorded

    def test_direct_write_audit_triggers(self):
        for trigger, table in (
                ("orders_audit_admin", "orders"),
                ("subscription_plans_audit_admin", "subscription_plans"),
                ("subscriptions_audit_admin", "subscriptions")):
            self.assertIn(f"create trigger {trigger}", PR9, trigger)
            self.assertIn(f"on {table}", PR9, table)
        self.assertIn("after insert or update or delete on subscription_plans",
                      PR9)
        self.assertIn("after insert or update or delete on subscriptions", PR9)
        self.assertIn("after update of status on orders", PR9)

    def test_audit_trigger_admin_only_with_old_new(self):
        body = function_bodies("audit_admin_direct_change")[0]
        self.assertIn("if is_admin() then", body)
        self.assertIn("to_jsonb(old)", body)
        self.assertIn("to_jsonb(new)", body)
        self.assertIn("'old_status', old.status", body)
        self.assertIn("'new_status', new.status", body)
        # RPC-written tables get no audit trigger (would double-log).
        for table in ("profiles", "products", "cafe_stock", "notifications"):
            self.assertNotRegex(
                PR9, r"create trigger \w+[^;]*on " + table + r"\b", table)


class RestockTest(unittest.TestCase):
    def test_trigger_transition_and_ordered_locking(self):
        self.assertEqual(
            SCHEMA.count("create trigger orders_restock_on_cancel"), 2,
            "trigger defined in ordering section and repeated in PR9")
        self.assertIn(
            "when (old.status in ('New','Preparing') "
            "and new.status = 'Cancelled')", SCHEMA)
        for body in function_bodies("restock_on_cancel"):
            self.assertIn("order by product_id", body)
            self.assertIn("stock = stock + line.qty", body)

    def test_cancel_order_has_no_manual_restock(self):
        bodies = function_bodies("cancel_order")
        self.assertEqual(len(bodies), 2,
                         "ordering section + PR9 copy, kept identical")
        self.assertEqual(bodies[0], bodies[1])
        for body in bodies:
            self.assertNotIn("update products", body)
            self.assertIn("update orders set status = 'Cancelled'", body)
            # Authorization and pre-shipping checks survive the rewrite.
            self.assertIn("o.cafe_id = auth.uid()", body)
            self.assertIn("o.status not in ('New','Preparing')", body)

    def test_pr9_redefines_cancel_before_creating_trigger(self):
        # Fail-safe ordering for a non-transactional partial application:
        # no-restock window, never double-restock.
        self.assertLess(
            PR9.index("create or replace function cancel_order"),
            PR9.index("create trigger orders_restock_on_cancel"))


class NoWideningTest(unittest.TestCase):
    def test_notifications_kind_allows_admin_message(self):
        self.assertIn(
            "check (kind in ('new_order','order_status','admin_message'))",
            SCHEMA)  # fresh-project create table
        self.assertIn(
            "alter table notifications drop constraint if exists "
            "notifications_kind_check", PR9)
        self.assertIn(
            "add constraint notifications_kind_check\n"
            "  check (kind in ('new_order','order_status','admin_message'))",
            PR9)  # existing live table

    def test_only_new_policy_is_audit_select(self):
        policies = re.findall(r"create policy (\w+) on (\w+)", PR9)
        # PR9 audit policy plus the narrow owner/admin vision policies
        # applied live 2026-12-20 (waste/wallet/handshake).
        self.assertEqual(policies, [("audit_select_admin", "audit_log"),
            ("waste_own", "public"), ("waste_admin_read", "public"),
            ("handshake_read", "public"), ("wallet_own", "public"),
            ("wallet_admin_read", "public")])

    def test_no_new_direct_write_grants(self):
        # Admin writes go through RPCs; PR9 must not grant clients direct
        # writes on the business tables (notifications included).
        for table in ("profiles", "products", "cafe_stock", "notifications",
                      "orders"):
            self.assertNotRegex(
                PR9,
                r"grant [^;]*\b(insert|update|delete)\b[^;]*on [^;]*\b"
                + table + r"\b[^;]*to authenticated",
                table)

    def test_no_hard_deletes_in_pr9(self):
        # Sole approved exception (2026-12-24): admin_delete_account
        # deletes the auth user after its self/last-admin/records guards.
        body = PR9.lower().replace("delete from auth.users", "")
        self.assertNotRegex(body, r"delete from \w+")
        self.assertNotRegex(PR9.lower(), r"drop table")


if __name__ == "__main__":
    unittest.main()
