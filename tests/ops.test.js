const assert = require('assert');
const Ops = require('../ops.js');

const pred = Ops.predict_stockout_days(
  [{ material: 'milk', quantity: 10, date: '2026-12-18' },
   { material: 'milk', quantity: 10, date: '2026-12-19' }], { milk: 25 });
assert.strictEqual(pred.milk.avg_daily_usage, 10);
assert.strictEqual(pred.milk.days_left, 2.5);

assert.strictEqual(Ops.calculate_reorder_point(10, 2, 0.2).reorder_point, 24);
assert.strictEqual(Ops.calculate_reorder_point(10, 2, 5).reorder_point, 25);

const po = Ops.generate_purchase_order('cafe1',
  [{ material: 'milk', quantity: 10, date: '2026-12-19' }], { milk: 25 },
  { cover_days: 7, lead_time_days: 2, safety_pct: 20, prices: { milk: 35 } });
assert.strictEqual(po.status, 'draft');
assert.ok(po.lines[0].suggested_qty > 0 && po.total > 0);

const catalog = [
  { sku: 'A', name: 'Beans', stock: 50, cost: 300, price: 450 },
  { sku: 'B', name: 'Syrup', stock: 80, cost: 90, price: 100 }];
const orders = [{ sku: 'A', quantity: 40, date: new Date().toISOString() }];
const vel = Ops.compute_sku_velocity(orders, catalog);
assert.strictEqual(vel[0].sku, 'A');
assert.strictEqual(vel[0].unit_margin, 150);
const slow = Ops.detect_slow_moving_skus(orders, 30, catalog);
assert.deepStrictEqual(slow.map(x => x.sku), ['B']);

const clear = Ops.suggest_clearance_discount(80, 45, 90, 100);
assert.strictEqual(clear.discount_pct, 10); /* capped by cost, never below cost */
assert.ok(clear.clearance_price >= 90);

const waste = Ops.analyze_waste_cost(
  [{ material: 'milk', quantity: 3, type: 'recipe', unit_cost: 35 },
   { material: 'milk', quantity: 1, type: 'accidental', unit_cost: 35 }],
  [{ material: 'milk', expected_quantity: 2, unit_cost: 35 }]);
assert.strictEqual(waste.total_waste_cost, 140);
assert.strictEqual(waste.lines[0].variance_qty, 1);
assert.strictEqual(Ops.waste_qty_from_pct(200, 2.5), 5);
const waste2 = Ops.analyze_waste_cost(
  [{ material: 'milk', quantity: Ops.waste_qty_from_pct(200, 2.5), type: 'normal', unit_cost: 35, waste_pct: 2.5, base_quantity: 200 }], []);
assert.strictEqual(waste2.normal_waste_cost, 175);
assert.strictEqual(waste2.total_waste_cost, 175);

const settle = Ops.calculate_commission_and_settlement(1000, 5);
assert.strictEqual(settle.kargo_commission, 50);
assert.strictEqual(settle.supplier_settlement, 950);

const rec = Ops.reconcile_wallet_transactions(
  [{ amount: 500, reference: 'IP-1', method: 'InstaPay' }, { amount: 77, reference: 'X' }],
  [{ id: 'INV-1', total: 500, reference: 'IP-1' }]);
assert.strictEqual(rec.invoices[0].status, 'settled');
assert.strictEqual(rec.unmatched.length, 1);
assert.strictEqual(rec.total_open_debt, 0);

assert.ok(Ops.whatsappReorderLink('+20 100 000 0000', po, 'ar').startsWith('https://wa.me/201000000000?text='));
assert.ok(/^\d{6}$/.test(Ops.makeOtp()));
assert.ok(Ops.invoiceText(po).includes('Total:'));

console.log('ops tests passed');

const shift = Ops.shift_variance(20, 10, 12, 16, 35);
assert.strictEqual(shift.expected_closing, 18);
assert.strictEqual(shift.variance_qty, 2);
assert.strictEqual(shift.variance_cost, 70);
assert.strictEqual(shift.status, 'loss');
assert.strictEqual(Ops.reorder_alert(10, 2, 5, 20).should_reorder, true);
assert.strictEqual(Ops.reorder_alert(10, 2, 5, 30).should_reorder, false);
const pdf = Ops.generate_invoice_pdf(po);
assert.strictEqual(new TextDecoder().decode(pdf.slice(0, 4)), '%PDF');
console.log('ops shift/pdf/reorder tests passed');

assert.strictEqual(Ops.resolveCommissionRate({}).commission_pct, 5);
assert.strictEqual(Ops.resolveCommissionRate({}).source, 'default');
assert.strictEqual(Ops.resolveCommissionRate({ plan: 7 }).source, 'plan');
assert.strictEqual(Ops.resolveCommissionRate({ admin: 3, plan: 7 }).commission_pct, 3);
assert.strictEqual(Ops.resolveCommissionRate({ admin: 'x', plan: 150 }).source, 'default');
assert.strictEqual(Ops.commissionFromPlanFeatures(['a', 'commission_pct:7.5']), 7.5);
const wa = Ops.whatsappAlert('201000000000', po, 'en');
assert.strictEqual(wa.sent, false);
assert.strictEqual(wa.requires_user_tap, true);
assert.ok(wa.url.startsWith('https://wa.me/'));
assert.strictEqual(Ops.validateCoordinates(29.9602, 31.2569).ok, true);
assert.strictEqual(Ops.validateCoordinates(91, 31).ok, false);
assert.strictEqual(Ops.validateCoordinates(0, 0).ok, false);
const sc = Ops.shiftCountPayload('cafe-1', 'Milk', 20, 10, 12, 16, 35);
assert.strictEqual(sc.variance, 2);
assert.strictEqual(sc.variance_cost, 70);
console.log('ops remaining-vision tests passed');
