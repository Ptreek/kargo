// Node tests for ../offers.js — deterministic candidates/guardrails/validator.
// Run: node tests/offers.test.js
'use strict';
const assert = require('node:assert');
const O = require('../offers.js');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok -', name); };

const catalog = [
  {id: 'p1', price: 100, stock: 50, supplier: 'Sup A', unit: 'kg'},
  {id: 'p2', price: 80, stock: 3, supplier: 'Sup B', unit: 'kg'},
  {id: 'p3', price: 0, stock: 10, supplier: 'Sup A'},
  {id: 'p4', price: 50, stock: 0, supplier: 'Sup A'},
];
const rows = [
  {r: {product_id: 'p1', supplier: 'Sup A', on_hand: 2, unit: 'kg'}, suggested: 20, perDay: 2,
   f: {stockoutRisk: 0.9, confidence: 'high', daysCoverForecast: 1}},
  {r: {product_id: 'p2', supplier: 'Sup B', on_hand: 9, unit: 'kg'}, suggested: 10, perDay: 1,
   f: {stockoutRisk: 0.4, confidence: 'low', daysCoverForecast: 9}},
  {r: {product_id: 'p3', supplier: 'Sup A', on_hand: 0}, suggested: 5, perDay: 1, f: {}},
  {r: {product_id: 'p4', supplier: 'Sup A', on_hand: 0}, suggested: 5, perDay: 1, f: {}},
  {r: {product_id: 'pX', supplier: 'Sup A', on_hand: 0}, suggested: 5, perDay: 1, f: {}},
];

check('guardrails drop no-price/no-stock/not-in-catalog', () => {
  const c = O.buildCandidates(rows, catalog, {coverDays: 7, leadDays: 2});
  assert.deepStrictEqual(c.map(x => x.product_id).sort(), ['p1', 'p2']);
});
check('qty capped by supplier stock and cover cap', () => {
  const c = O.buildCandidates(rows, catalog, {coverDays: 7, leadDays: 2});
  const p1 = c.find(x => x.product_id === 'p1');
  const p2 = c.find(x => x.product_id === 'p2');
  assert.strictEqual(p1.qty, 18); // ceil(2/day * 9 days)
  assert.strictEqual(p2.qty, 3);  // supplier stock
  assert.ok(p2.reasons.includes('SUPPLIER_STOCK_LIMIT'));
});
check('urgent low-cover candidate ranks first with reason codes', () => {
  const c = O.buildCandidates(rows, catalog, {coverDays: 7, leadDays: 2});
  assert.strictEqual(c[0].product_id, 'p1');
  assert.ok(c[0].reasons.includes('COVER_2D'));
  assert.ok(c[0].reasons.includes('STOCKOUT_RISK_HIGH'));
});
check('aggregated payload has no names/prices/ids', () => {
  const payload = O.aggregatedPayload(O.buildCandidates(rows, catalog, {}));
  const text = JSON.stringify(payload);
  assert.ok(!/Sup|p1|100|price|supplier_name/.test(text.replace(/"supplier":"S\d"/g, '')));
  assert.strictEqual(payload[0].id, 'C1');
  assert.ok(/^S\d$/.test(payload[0].supplier));
});
check('validator accepts clean ranking, appends omitted', () => {
  const payload = O.aggregatedPayload(O.buildCandidates(rows, catalog, {}));
  const out = {ranked: [{id: 'C2', explanation_ar: 'مخزون قرب يخلص', explanation_en: 'stock running low'}]};
  const ranked = O.validateRanking(payload, out);
  assert.strictEqual(ranked.length, payload.length);
  assert.strictEqual(ranked[0].id, 'C2');
});
check('validator rejects unknown id and invented numbers', () => {
  const payload = O.aggregatedPayload(O.buildCandidates(rows, catalog, {}));
  assert.strictEqual(O.validateRanking(payload,
    {ranked: [{id: 'C9', explanation_ar: 'x', explanation_en: 'y'}]}), null);
  assert.strictEqual(O.validateRanking(payload,
    {ranked: [{id: 'C1', explanation_ar: 'خصم 50 جنيه', explanation_en: 'save 50'}]}), null);
});
check('deterministic ranking explains from reason codes', () => {
  const c = O.buildCandidates(rows, catalog, {});
  const ranked = O.deterministicRanking(c);
  assert.strictEqual(ranked.length, c.length);
  assert.ok(ranked[0].explanation_ar.length > 0 && ranked[0].explanation_en.length > 0);
});
console.log(passed + ' offers tests passed');
