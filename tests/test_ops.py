import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import ops


class OpsTest(unittest.TestCase):
    def test_stockout_and_reorder(self):
        pred = ops.predict_stockout_days(
            [{"material": "milk", "quantity": 10, "date": "2026-12-18"},
             {"material": "milk", "quantity": 10, "date": "2026-12-19"}], {"milk": 25})
        self.assertEqual(pred["milk"]["days_left"], 2.5)
        self.assertEqual(ops.calculate_reorder_point(10, 2, 0.2)["reorder_point"], 24)

    def test_po_and_analytics(self):
        po = ops.generate_purchase_order(
            "cafe1", [{"material": "milk", "quantity": 10, "date": "2026-12-19"}],
            {"milk": 25}, prices={"milk": 35})
        self.assertEqual(po["status"], "draft")
        self.assertGreater(po["total"], 0)
        catalog = [{"sku": "A", "name": "Beans", "stock": 50, "cost": 300, "price": 450},
                   {"sku": "B", "name": "Syrup", "stock": 80, "cost": 90, "price": 100}]
        orders = [{"sku": "A", "quantity": 40, "date": "2026-12-19"}]
        self.assertEqual(ops.compute_sku_velocity(orders, catalog)[0]["unit_margin"], 150)
        slow = ops.detect_slow_moving_skus(orders, 30, catalog, now="2026-12-20")
        self.assertEqual([x["sku"] for x in slow], ["B"])
        clear = ops.suggest_clearance_discount(80, 45, 90, 100)
        self.assertEqual(clear["discount_pct"], 10)
        self.assertGreaterEqual(clear["clearance_price"], 90)

    def test_waste_settlement_reconcile(self):
        waste = ops.analyze_waste_cost(
            [{"material": "milk", "quantity": 3, "type": "recipe", "unit_cost": 35},
             {"material": "milk", "quantity": 1, "type": "accidental", "unit_cost": 35}],
            [{"material": "milk", "expected_quantity": 2, "unit_cost": 35}])
        self.assertEqual(waste["total_waste_cost"], 140)
        self.assertEqual(ops.waste_qty_from_pct(200, 2.5), 5)
        normal = ops.analyze_waste_cost(
            [{"material": "milk", "quantity": ops.waste_qty_from_pct(200, 2.5),
              "type": "normal", "unit_cost": 35, "waste_pct": 2.5, "base_quantity": 200}])
        self.assertEqual(normal["normal_waste_cost"], 175)
        self.assertEqual(normal["total_waste_cost"], 175)
        settle = ops.calculate_commission_and_settlement(1000, 5)
        self.assertEqual((settle["kargo_commission"], settle["supplier_settlement"]), (50, 950))
        rec = ops.reconcile_wallet_transactions(
            [{"amount": 500, "reference": "IP-1"}],
            [{"id": "INV-1", "total": 500, "reference": "IP-1"}])
        self.assertEqual(rec["invoices"][0]["status"], "settled")

    def test_invoice_pdf_and_r2_guard(self):
        pdf = ops.generate_invoice_pdf({"id": "PO-1", "cafe_id": "c1", "total": 350,
                                        "lines": [{"material": "Milk", "suggested_qty": 10,
                                                   "unit_price": 35, "line_total": 350}]})
        self.assertTrue(pdf.startswith(b"%PDF"))
        for k in list(os.environ):
            if k.startswith("R2_"):
                del os.environ[k]
        with self.assertRaises(RuntimeError):
            ops.upload_to_r2("invoice.pdf")


    def test_shift_and_reorder(self):
        r = ops.shift_variance(20, 10, 12, 16, 35)
        self.assertEqual((r["variance_qty"], r["variance_cost"], r["status"]), (2, 70, "loss"))
        self.assertTrue(ops.reorder_alert(10, 2, 5, 20)["should_reorder"])
        self.assertFalse(ops.reorder_alert(10, 2, 5, 30)["should_reorder"])


    def test_r2_config_status_names_only(self):
        st = ops.r2_config_status({"R2_BUCKET": "b"})
        self.assertFalse(st["configured"])
        self.assertEqual(st["present"], ["R2_BUCKET"])
        self.assertNotIn("b", str(st["missing"]))


if __name__ == "__main__":
    unittest.main()
