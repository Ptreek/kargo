// Node tests for the admin-message notification path (ui.js helper +
// cafe/merchant receiving wiring). Regression net for the bug where
// admin messages never reached cafes (page never queried the
// notifications table) and rendered as empty order-status text for
// merchants. Run: node tests/notifications.test.js
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok -', name); }

// --- minimal DOM stub, just enough for ui.js load + kargoNotify ---
class FakeEl {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.className = '';
    this.hidden = false; this._text = ''; this.attrs = {};
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() {
    return this._text + this.children.map(c => c.textContent).join('');
  }
  appendChild(c) { this.children.push(c); return c; }
  prepend(c) { this.children.unshift(c); return c; }
  append(...cs) { cs.forEach(c => this.appendChild(c)); }
  replaceChildren(...cs) { this.children = [...cs]; this._text = ''; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener() {}
  querySelector(sel) {
    const cls = sel.replace('.', '');
    const walk = e => {
      for (const c of e.children) {
        if ((c.className || '').split(' ').includes(cls)) return c;
        const hit = walk(c); if (hit) return hit;
      }
      return null;
    };
    return walk(this);
  }
  contains() { return false; }
}
function loadUi(lang) {
  const bar = new FakeEl('div'); bar.className = 'top-actions';
  const sandbox = {
    console, setTimeout, clearTimeout,
    localStorage: { getItem: () => lang, setItem() {} },
    document: {
      createElement: t => new FakeEl(t),
      getElementById: () => null,
      querySelector: sel => (sel === '.top-actions' ? bar : null),
      addEventListener() {},
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'ui.js'), 'utf8'), sandbox);
  return { sandbox, bar };
}

const ADMIN_ROW = {
  kind: 'admin_message', read_at: null,
  meta: { title: 'test', body: 'hi <b>there</b>', audience: 'cafes' },
};

check('admin message renders verbatim (ar), tagged as from kargo admin', () => {
  const { sandbox } = loadUi('ar');
  const it = sandbox.kargoNotifItem(ADMIN_ROW, s => s);
  assert.strictEqual(it.title, 'من إدارة kargo: test');
  assert.strictEqual(it.body, 'hi <b>there</b>');
  assert.strictEqual(it.level, 'info');
});

check('admin message renders verbatim (en)', () => {
  const { sandbox } = loadUi('en');
  const it = sandbox.kargoNotifItem(ADMIN_ROW, s => s);
  assert.strictEqual(it.title, 'From kargo admin: test');
  assert.strictEqual(it.body, 'hi <b>there</b>');
});

check('order notifications keep their templates', () => {
  const { sandbox } = loadUi('ar');
  const nw = sandbox.kargoNotifItem(
    { kind: 'new_order', meta: { code_no: 7 } }, s => s);
  assert.ok(nw.body.includes('PO-7'));
  const st = sandbox.kargoNotifItem(
    { kind: 'order_status', meta: { code_no: 7, status: 'Shipped' } },
    s => ({ Shipped: 'تم الشحن' }[s] || s));
  assert.ok(st.body.includes('PO-7') && st.body.includes('تم الشحن'));
});

check('bell shows title and body as text (no HTML injection)', () => {
  const { sandbox, bar } = loadUi('ar');
  const it = sandbox.kargoNotifItem(ADMIN_ROW, s => s);
  sandbox.kargoNotify([{ level: it.level, title: it.title, body: it.body }]);
  const count = bar.querySelector('.notify-count');
  assert.strictEqual(count.textContent, '1');
  assert.strictEqual(count.hidden, false);
  const panel = bar.querySelector('.notify-panel');
  assert.ok(panel.textContent.includes('من إدارة kargo: test'));
  assert.ok(panel.textContent.includes('hi <b>there</b>'));
  // body went through textContent: no <b> element was created from it
  const tags = [];
  (function walk(e) { tags.push(e.tagName); e.children.forEach(walk); })(panel);
  assert.strictEqual(tags.filter(t => t === 'b').length, 1); // the title only
});

check('cafe page fetches its notifications and polls the bell', () => {
  const cafe = fs.readFileSync(path.join(ROOT, 'caffe.html'), 'utf8');
  assert.ok(cafe.includes("sb.from('notifications')"),
    'cafe must query the notifications table');
  assert.ok(cafe.includes('kargoNotifItem'), 'cafe must render via helper');
  assert.ok(cafe.includes('setInterval(refreshNotifs'),
    'cafe bell must refresh without reload');
  assert.ok(cafe.includes("markread:'تعليم الكل كمقروء'"));
});

check('merchant renders admin messages via helper, not order template', () => {
  const merchant = fs.readFileSync(path.join(ROOT, 'merchant.html'), 'utf8');
  assert.ok(merchant.includes('kargoNotifItem'));
  assert.ok(!merchant.includes("fmt('n_status'"),
    'admin_message must not fall through to the order-status template');
  assert.ok(merchant.includes('setInterval(refreshNotifs'));
});

console.log(`\n${passed} passed`);
