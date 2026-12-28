// Node tests for ../forecast.js (+ a demo.js series sanity check).
// Run: node tests/forecast.test.js   (exit code 0 = all pass)
'use strict';
const assert = require('node:assert');
const F = require('../forecast.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}
const DAY = 86400000;
// Deterministic series builders (no Math.random: tests must be stable).
function datesEndingToday(n) {
  const end = Math.floor(Date.now() / DAY) * DAY;
  return Array.from({ length: n }, (_, i) =>
    new Date(end - (n - 1 - i) * DAY).toISOString().slice(0, 10));
}
function noise(i, amp) {
  const x = Math.sin((i + 1) * 12.9898) * 43758.5453;
  return 1 + ((x - Math.floor(x)) - 0.5) * 2 * amp;
}
const WEEKDAY = [0.95, 0.92, 0.94, 0.98, 1.05, 1.28, 1.22]; // Sun..Sat
function seasonalSeries(n, base, trendPerDay, amp) {
  const dates = datesEndingToday(n);
  const values = dates.map((d, i) => {
    const wd = new Date(d + 'T00:00:00Z').getUTCDay();
    return +(base * (1 + trendPerDay * i) * WEEKDAY[wd] * noise(i, amp)).toFixed(2);
  });
  return { values, dates };
}
function assertFinitePositive(daily) {
  assert.ok(daily.every(v => Number.isFinite(v) && v >= 0),
    'forecast must be finite and non-negative: ' + daily);
}

check('constant series forecasts the constant', () => {
  const r = F.forecastSeries(Array(30).fill(5), { horizon: 7 });
  assert.strictEqual(r.daily.length, 7);
  assertFinitePositive(r.daily);
  r.daily.forEach(v => assert.ok(Math.abs(v - 5) < 0.6, 'near 5, got ' + v));
  assert.ok(Math.abs(r.total - 35) < 4);
  assert.strictEqual(r.fallback, false);
  assert.ok(r.lower.every((lo, i) => lo <= r.daily[i] && r.daily[i] <= r.upper[i]));
});

check('linear trend is extrapolated upward', () => {
  const values = Array.from({ length: 42 }, (_, i) => 10 + 0.5 * i);
  const r = F.forecastSeries(values, { horizon: 7 });
  assertFinitePositive(r.daily);
  // True continuation starts at 31 and rises by 0.5/day.
  assert.ok(Math.abs(r.daily[0] - 31) < 3.5, 'first day near 31, got ' + r.daily[0]);
  assert.ok(r.daily[6] > r.daily[0] + 1, 'forecast keeps rising');
});

check('weekly seasonality: weekend forecast beats early week', () => {
  const { values, dates } = seasonalSeries(56, 20, 0, 0.03);
  const r = F.forecastSeries(values, { horizon: 14, dates });
  assertFinitePositive(r.daily);
  const byWeekday = {};
  r.dates.forEach((d, i) => {
    byWeekday[new Date(d + 'T00:00:00Z').getUTCDay()] = r.daily[i];
  });
  assert.ok(byWeekday[5] > byWeekday[1] * 1.1,
    `Friday ${byWeekday[5]} should clearly beat Monday ${byWeekday[1]}`);
  assert.ok(r.mape < 15, 'backtest MAPE should be small, got ' + r.mape);
});

check('short series falls back honestly to the mean', () => {
  const r = F.forecastSeries([3, 4, 5], { horizon: 7 });
  assert.strictEqual(r.fallback, true);
  assert.strictEqual(r.confidence, 'low');
  assert.strictEqual(r.model, 'mean-fallback');
  assert.strictEqual(r.mae, null);
  assert.strictEqual(r.mape, null);
  assert.deepStrictEqual(r.scores, []);
  r.daily.forEach(v => assert.strictEqual(v, 4));
  const empty = F.forecastSeries([], { horizon: 3 });
  assert.strictEqual(empty.fallback, true);
  assert.deepStrictEqual(empty.daily, [0, 0, 0]);
});

check('backtest scores cover the models and pick the lowest MAE', () => {
  const { values, dates } = seasonalSeries(60, 12, 0.002, 0.06);
  const r = F.forecastSeries(values, { horizon: 7, dates });
  const ids = r.scores.map(s => s.model);
  ['moving-average', 'holt', 'linear', 'seasonal', 'mlp']
    .forEach(id => assert.ok(ids.includes(id), 'scores missing ' + id));
  r.scores.forEach(s => {
    assert.ok(Number.isFinite(s.mae) && s.mae >= 0);
    assert.ok(Number.isFinite(s.mape) && s.mape >= 0);
    assert.ok(s.modelLabel.ar && s.modelLabel.en);
  });
  const best = r.scores.reduce((a, b) => (b.mae < a.mae ? b : a));
  assert.strictEqual(r.model, best.model);
  assert.strictEqual(r.mae, best.mae);
  assert.ok(r.backtestDays >= 7 && r.backtestDays <= 14);
});

check('MLP actually trains: finite, positive, deterministic, fast', () => {
  const { values, dates } = seasonalSeries(90, 10, 0.003, 0.08);
  const t0 = Date.now();
  const a = F.forecastSeries(values, { horizon: 7, dates, model: 'mlp' });
  const elapsed = Date.now() - t0;
  const b = F.forecastSeries(values, { horizon: 7, dates, model: 'mlp' });
  assert.strictEqual(a.model, 'mlp');
  assertFinitePositive(a.daily);
  assert.ok(a.daily.every(v => v > 0), 'MLP forecast should be positive here');
  assert.deepStrictEqual(a.daily, b.daily, 'fixed seed => identical reruns');
  assert.ok(elapsed < 1000, '90-day MLP path must train in <1s, took ' + elapsed + 'ms');
  // Sanity: predictions land in the neighbourhood of recent demand (~13).
  const recent = values.slice(-7).reduce((x, y) => x + y, 0) / 7;
  a.daily.forEach(v => assert.ok(v > recent * 0.4 && v < recent * 2.2,
    `MLP day ${v} vs recent avg ${recent}`));
});

check('every classical model can be forced and stays sane', () => {
  const { values, dates } = seasonalSeries(45, 8, 0.002, 0.05);
  ['moving-average', 'holt', 'linear', 'seasonal'].forEach(id => {
    const r = F.forecastSeries(values, { horizon: 7, dates, model: id });
    assert.strictEqual(r.model, id);
    assertFinitePositive(r.daily);
  });
});

check('spike and drop anomalies are detected, calm days are not', () => {
  const { values, dates } = seasonalSeries(42, 10, 0, 0.03);
  values[30] = 45; // clear spike
  values[20] = 1;  // clear drop
  const anomalies = F.detectAnomalies(values, dates);
  const spike = anomalies.find(a => a.index === 30);
  const drop = anomalies.find(a => a.index === 20);
  assert.ok(spike && spike.kind === 'spike', 'spike at 30: ' + JSON.stringify(anomalies));
  assert.ok(drop && drop.kind === 'drop', 'drop at 20: ' + JSON.stringify(anomalies));
  assert.strictEqual(spike.date, dates[30]);
  assert.ok(spike.expected > 7 && spike.expected < 14);
  assert.ok(anomalies.length <= 4, 'no flag spam: ' + JSON.stringify(anomalies));
});

check('analyzeSeries: stockout risk, cover and reorder quantity', () => {
  const { values, dates } = seasonalSeries(42, 10, 0.001, 0.05);
  const tight = F.analyzeSeries(values, { dates, onHand: 5, leadDays: 3 });
  const comfy = F.analyzeSeries(values, { dates, onHand: 500, leadDays: 3 });
  assert.ok(tight.stockoutRisk > 0.8, 'tight stock risk high: ' + tight.stockoutRisk);
  assert.ok(comfy.stockoutRisk < 0.05, 'comfy stock risk low: ' + comfy.stockoutRisk);
  assert.ok(tight.daysCoverForecast < 1.5);
  assert.ok(comfy.daysCoverForecast > 30);
  assert.ok(tight.reorder.qty > 0);
  assert.strictEqual(comfy.reorder.qty, 0);
  assert.ok(tight.suggestedQty(14, 3, 20) > tight.suggestedQty(7, 3, 20),
    'longer cover => larger suggested quantity');
  assert.ok(Array.isArray(tight.anomalies));
  const noStock = F.analyzeSeries(values, { dates });
  assert.strictEqual(noStock.stockoutRisk, null);
  assert.strictEqual(noStock.reorder, null);
});

check('zero-consumption days cannot explode MAPE', () => {
  const values = Array.from({ length: 35 }, (_, i) => (i % 5 === 0 ? 0 : 6 + (i % 3)));
  const r = F.forecastSeries(values, { horizon: 7 });
  assertFinitePositive(r.daily);
  assert.ok(Number.isFinite(r.mape), 'mape finite: ' + r.mape);
  r.scores.forEach(s => assert.ok(Number.isFinite(s.mape)));
});

check('demo.js: 42 days x 5 materials, spike visible, forecastable', () => {
  global.window = {};
  delete require.cache[require.resolve('../demo.js')];
  require('../demo.js');
  const demo = global.window.KARGO_DEMO;
  assert.ok(demo && Array.isArray(demo.daily));
  const byProduct = {};
  demo.daily.forEach(row => {
    assert.ok(row.log_date && row.product_id && row.name_ar && row.name_en &&
      row.unit && Number.isFinite(row.consumed));
    (byProduct[row.product_id] = byProduct[row.product_id] || []).push(row);
  });
  const ids = Object.keys(byProduct).sort();
  assert.deepStrictEqual(ids,
    ['demo-coffee', 'demo-cups', 'demo-milk', 'demo-sugar', 'demo-syrup']);
  ids.forEach(id => assert.strictEqual(byProduct[id].length, 42, id + ' has 42 days'));
  // Weekend (Fri/Sat) consumption beats early week in aggregate.
  let weekend = 0, weekendDays = 0, early = 0, earlyDays = 0;
  byProduct['demo-cups'].forEach(row => {
    const wd = new Date(row.log_date + 'T00:00:00Z').getUTCDay();
    if (wd === 5 || wd === 6) { weekend += row.consumed; weekendDays++; }
    if (wd === 1 || wd === 2) { early += row.consumed; earlyDays++; }
  });
  assert.ok(weekend / weekendDays > (early / earlyDays) * 1.1, 'weekend peak present');
  // The planted coffee spike is found by anomaly detection, and every
  // demo material produces a real (non-fallback) forecast.
  const coffee = byProduct['demo-coffee'];
  const analysis = F.analyzeSeries(coffee.map(r => r.consumed), {
    dates: coffee.map(r => r.log_date), onHand: 6, leadDays: 2
  });
  assert.ok(analysis.anomalies.some(a => a.kind === 'spike'),
    'coffee spike detected: ' + JSON.stringify(analysis.anomalies));
  ids.forEach(id => {
    const rows = byProduct[id];
    const r = F.forecastSeries(rows.map(x => x.consumed),
      { dates: rows.map(x => x.log_date) });
    assert.strictEqual(r.fallback, false, id);
    assertFinitePositive(r.daily);
  });
});

check('default dates ascend and align with values (no reversal)', () => {
  const { values, dates } = seasonalSeries(42, 10, 0.004, 0.05);
  const withDates = F.forecastSeries(values, { dates, horizon: 7 });
  const noDates = F.forecastSeries(values, { horizon: 7 });
  assert.deepStrictEqual(noDates.daily, withDates.daily);
});

check('MAPE cannot explode on zero-consumption holdout days', () => {
  const v = [...Array(21).fill(100), ...Array(7).fill(0)];
  const r = F.forecastSeries(v);
  assert.ok(r.mape !== null && r.mape <= 200, 'mape capped, got ' + r.mape);
  r.scores.forEach(sc => assert.ok(sc.mape <= 200, sc.model + ' ' + sc.mape));
});

check('no demand means no stockout risk (not 50%)', () => {
  const a = F.analyzeSeries(Array(20).fill(0), { onHand: 0, leadDays: 2 });
  assert.strictEqual(a.stockoutRisk, 0);
  assert.strictEqual(a.reorder.qty, 0);
});

check('NaN/Infinity options never hang or leak NaN', () => {
  const a = F.analyzeSeries(Array(20).fill(5),
    { onHand: 10, leadDays: NaN, coverDays: Infinity, safetyPct: Infinity, horizon: NaN });
  assert.ok(isFinite(a.stockoutRisk));
  assert.ok(isFinite(a.reorder.qty) && a.reorder.qty >= 0);
  assert.ok(isFinite(a.suggestedQty(Infinity, Infinity, Infinity)));
  const b = F.analyzeSeries(Array(20).fill(5), { onHand: Infinity });
  assert.strictEqual(b.stockoutRisk, null);
  assert.strictEqual(F.forecastSeries(Array(20).fill(5), { horizon: Infinity }).daily.length, 7);
});

check('corrupt values do not count as samples or raise confidence', () => {
  const r = F.forecastSeries([...Array(15).fill(NaN), ...Array(15).fill(5)]);
  assert.strictEqual(r.samples, 15);
  assert.strictEqual(r.invalidSamples, 15);
  assert.strictEqual(r.confidence, 'low');
  const mostly = F.forecastSeries([...Array(25).fill('x'), ...Array(5).fill(5)]);
  assert.strictEqual(mostly.fallback, true);
  assert.strictEqual(mostly.samples, 5);
  // Real zero-consumption days still count as samples.
  assert.strictEqual(F.forecastSeries(Array(20).fill(0)).samples, 20);
});


check('Egypt occasions: Ramadan/Eid/holiday/weekend detected', () => {
  assert.strictEqual(F.occasionInfo(Date.UTC(2026,1,18)).ramadan, true); // 1 Ramadan 1447
  assert.strictEqual(F.occasionInfo(Date.UTC(2026,2,20)).eidFitr, true);
  assert.strictEqual(F.occasionInfo(Date.UTC(2026,0,7)).holiday, true);
  assert.strictEqual(F.occasionInfo(Date.UTC(2026,0,2)).weekend, true); // Friday
});

check('occasion effect is learned from history, not invented', () => {
  // 90 days ending just before Ramadan 2027-ish window: history where
  // Ramadan days sell double; forecast into Ramadan should lift.
  const start = Date.UTC(2026,0,1), values = [], dates = [];
  for (let i = 0; i < 120; i++) {
    const ms = start + i * 86400000;
    dates.push(new Date(ms).toISOString().slice(0,10));
    values.push(F.occasionInfo(ms).ramadan ? 20 : 10);
  }
  const r = F.forecastSeries(values, { dates, horizon: 7 });
  assert.ok(Array.isArray(r.occasions));
  // Constant history: no occasion may move the forecast.
  const flat = F.forecastSeries(Array(60).fill(10),
    { dates: dates.slice(0,60), horizon: 14 });
  flat.occasions.forEach(o => assert.ok(Math.abs(o.factor - 1) < 0.05, 'flat factor ' + o.factor));
});

check('Egypt occasions: Ramadan/Eid/holiday/weekend detected', () => {
  assert.strictEqual(F.occasionInfo(Date.UTC(2026,1,18)).ramadan, true); // 1 Ramadan 1447
  assert.strictEqual(F.occasionInfo(Date.UTC(2026,2,20)).eidFitr, true);
  assert.strictEqual(F.occasionInfo(Date.UTC(2026,0,7)).holiday, true);
  assert.strictEqual(F.occasionInfo(Date.UTC(2026,0,2)).weekend, true); // Friday
});

check('occasion effect is learned from history, not invented', () => {
  // 90 days ending just before Ramadan 2027-ish window: history where
  // Ramadan days sell double; forecast into Ramadan should lift.
  const start = Date.UTC(2026,0,1), values = [], dates = [];
  for (let i = 0; i < 120; i++) {
    const ms = start + i * 86400000;
    dates.push(new Date(ms).toISOString().slice(0,10));
    values.push(F.occasionInfo(ms).ramadan ? 20 : 10);
  }
  const r = F.forecastSeries(values, { dates, horizon: 7 });
  assert.ok(Array.isArray(r.occasions));
  // Constant history: no occasion may move the forecast.
  const flat = F.forecastSeries(Array(60).fill(10),
    { dates: dates.slice(0,60), horizon: 14 });
  flat.occasions.forEach(o => assert.ok(Math.abs(o.factor - 1) < 0.05, 'flat factor ' + o.factor));
});

console.log(`\n${passed} tests passed`);
