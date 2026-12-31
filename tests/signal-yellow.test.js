const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const shared = fs.readFileSync(path.join(root, 'shared.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.css'), 'utf8');

assert.match(shared, /--signal:#FFC400;--signal-ink:#0B1F3A/);
assert.match(shared, /\.offline-bar\{[^}]*background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(shared, /\.offline-bar\{[^}]*padding:6px 12px/);

// Signal Yellow is the visible third colour (~10%, 60/30/10):
// badges, steps, checklist, KPI bars, active nav, headings, table rule.
assert.match(shared, /\.badge\{background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(shared, /\.step \.n\{background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(shared, /\.checklist li::before\{background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(app, /\.top\{border-bottom:3px solid var\(--signal\)\}/);
assert.match(app, /h2\{border-inline-start-color:var\(--signal\)\}/);
assert.match(app, /\.kpi::before\{height:6px;background:linear-gradient\(90deg,var\(--signal\) 55%,var\(--accent\)\)\}/);
assert.match(app, /\.sidelink\.active\{background:var\(--signal\);color:var\(--signal-ink\)\}/);
assert.match(app, /table th\{border-bottom:2px solid var\(--signal\)\}/);
assert.match(app, /\.pill\.New,\.pill\.warn\{background:var\(--signal-soft\)\}/);

// Cyan stays the primary CTA; yellow is never small text on light
// and never sits on cyan.
for (const css of [shared, app]) {
  assert.doesNotMatch(css, /\.btn-primary[^{]*\{[^}]*var\(--signal\)/);
  assert.doesNotMatch(css, /(?<![-\w])color:var\(--signal\)/);
}
console.log('signal-yellow: ok');
