const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const caffe = read('caffe.html');
const ops = read('ops-ui.js');
const sidebar = read('sidebar.js');
const sw = read('sw.js');

// Bilingual Coming soon copy + Signal Yellow badge only
assert.match(caffe, /soon:'قريباً'/);
assert.match(caffe, /soon:'Coming soon'/);
assert.match(caffe, /\.soon-badge\{[^}]*background:#FFC400[^}]*color:#0B1F3A/);
assert.match(caffe, /soon_cat_t:'كتالوج الموردين — قريباً'/);
assert.match(caffe, /soon_cat_t:'Supplier catalog — Coming soon'/);

// Every supplier surface in the cafe account is labelled / placeholdered
for (const id of ['catalog', 'ordersec']) {
  assert.match(caffe, new RegExp(`id="${id}"[\\s\\S]{0,300}soon-badge`), id);
}
assert.match(caffe, /id="addall"[^>]*disabled[^>]*data-i="soon"/);
assert.match(caffe, /id="dlord"[^>]*disabled[^>]*data-i="soon"/);
assert.match(caffe, /id="buy"[^>]*disabled[^>]*data-i="soon"/);
assert.match(ops, /soonPanel\(t\('qa'\)\)/);
assert.match(ops, /soonPanel\(t\('wallet'\)\)/);
assert.match(ops, /soonPanel\(t\('reorder'\)\)/);
assert.match(sidebar, /soon-badge/);
// Clip fix: sidebar label ellipsises, badge stays whole, headings wrap
assert.match(caffe, /\.sidelabel\{display:flex;align-items:center;min-width:0\}/);
assert.match(caffe, /\.sidelabel>\[data-i\]\{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap\}/);
assert.match(caffe, /\.sidelabel \.soon-badge\{flex:none\}/);
assert.match(caffe, /h2\.head\{flex-wrap:wrap\}/);
assert.match(caffe, /\.kpi \.soon-badge\{[^}]*align-self:flex-start/);
assert.match(caffe, /\.sidelabel>\[data-i\]\{white-space:normal/);
// No script text leaks after </html>
assert.match(caffe, /\.soon-dim\{pointer-events:none/);
assert.match(caffe, /\.soon-dim>\*:not\(\.soon-badge\)\{opacity:\.5/);
assert.ok((caffe.match(/soon-dim/g)||[]).length>=8);
assert.match(ops, /panel soon-dim/);
// miles: no full-yellow KPI card while Coming soon; English menu titles
assert.match(caffe, /\.kpi:first-child\.soon-dim\{background:var\(--surface\)/);
assert.match(caffe, /ops:'Operations center'/);
assert.match(ops, /data-i="ops"/);
assert.match(sidebar, /sidemenu:'Main menu'/);
assert.match(sidebar, /overview:'Overview'/);
assert.match(sidebar, /ops:'Operations center'/);
assert.ok(caffe.trimEnd().endsWith('</html>'));
assert.match(caffe, /kargo-plan-updated[\s\S]*<\/script><\/body><\/html>/);

// No order can complete from the cafe UI; no supplier data is fetched/shown
assert.match(caffe, /async function placeOrder\(\)\{\s*return;/);
assert.match(caffe, /function renderCatalog\(\)\{\s*\$\('cat'\)\.replaceChildren\(\)/);
assert.match(caffe, /function renderOrders\(\)\{\s*\$\('ord'\)\.replaceChildren\(\);return;/);
assert.match(caffe, /function renderOffers\(\)\{\s*const box=\$\('offers'\);if\(!box\)return;/);
assert.doesNotMatch(caffe, /sb\.from\('orders'\)/);
assert.doesNotMatch(caffe, /sb\.from\('order_items'\)/);
assert.match(caffe, /sb\.from\('catalog'\)\.select\('id,name_ar,name_en,unit'\)/);
assert.doesNotMatch(ops.split('function merchantSection')[0], /from\('wallet_transactions'\)\.select/);
assert.doesNotMatch(caffe, /\['material','supplier'/);
assert.match(caffe, /\$\('k1'\)\.textContent='–'/);

// Internal cafe work stays available
for (const id of ['inventory', 'recipesec', 'syncsetup']) assert.match(caffe, new RegExp(`id="${id}"`));
assert.match(ops, /op_w_add/);
assert.match(ops, /op_sh_calc/);
assert.match(sw, /kargo-shell-v\d+/);
console.log('coming-soon: ok');
