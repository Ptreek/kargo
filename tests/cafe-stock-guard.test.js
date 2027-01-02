// Regression net for two silent cafe-dashboard failures:
// 1. Editing the normal-waste % used to upsert on_hand with the stale
//    render-time value, clobbering fresher stock (cashier sync /
//    another tab). It must update waste_pct only, inserting a row
//    solely when none exists yet.
// 2. Partial load failures (cafe_stock / consumption_daily /
//    notifications) were silent, so a failed fetch read as "empty".
//    They must be marked per section and toasted once per failure set.
// Run: node tests/cafe-stock-guard.test.js
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const caffe = fs.readFileSync(path.join(__dirname, '..', 'caffe.html'), 'utf8');
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok -', name); }

check('waste % edit never writes on_hand to an existing row', () => {
  assert(!caffe.includes('.upsert({cafe_id:uid,product_id:r.product_id,on_hand:r.on_hand,waste_pct:v})'),
    'stale on_hand upsert is gone');
  assert(caffe.includes("sb.from('cafe_stock').update({waste_pct:v})"),
    'waste % updates the column only');
  assert(caffe.includes(".eq('cafe_id',uid).eq('product_id',r.product_id).select('product_id')"),
    'update is scoped to this cafe/product and reports affected rows');
});

check('waste % insert is only the no-row fallback, race-safe', () => {
  assert(caffe.includes('if(!error&&!(data&&data.length))'),
    'insert runs only when the update touched no row');
  assert(caffe.includes("error.code==='23505'"),
    'unique-violation race falls back to a %-only update');
});

check('partial load failures are marked per section', () => {
  for (const frag of ["mark('stock',st)", "mark('daily',dy)",
    "mark('daily60',dy60)", "mark('notif',nt)", "mark('sync',ls)"])
    assert(caffe.includes(frag), 'marked: ' + frag);
  assert(caffe.includes('(secErr.ins||secErr.stock)?t(\'loaderr\')'),
    'inventory empty state names a stock load failure');
});

check('partial failure is toasted once per failure set, bilingually', () => {
  assert(caffe.includes("badKey!==lastLoadErrKey"), 'no toast spam on refresh');
  assert(caffe.includes("toast(t('loaderr')"), 'uses the bilingual load-error copy');
  assert(caffe.includes('حصلت مشكلة في تحميل القسم ده'), 'Arabic copy present');
  assert(caffe.includes('This section failed to load'), 'English copy present');
});

console.log(`cafe-stock-guard: ${passed} passed`);
