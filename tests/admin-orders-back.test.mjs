import assert from 'node:assert';
import fs from 'node:fs';
const s=fs.readFileSync(new URL('../admin.html',import.meta.url),'utf8');
assert.match(s,/href="index\.html" data-i="back_home"/);
assert.match(s,/data-i="orders_soon"/);
assert.match(s,/back_home:'رجوع للرئيسية'/);
assert.match(s,/back_home:'Back to home'/);
assert.match(s,/orders_soon:'Supplier ordering is coming soon/);
console.log('admin-orders-back ok');
