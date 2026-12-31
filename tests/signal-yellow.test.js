const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const shared = fs.readFileSync(path.join(root, 'shared.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.css'), 'utf8');

assert.match(shared, /--signal:#FFC400;--signal-ink:#0B1F3A/);
assert.match(shared, /\.notify-count\.is-warn\{background:var\(--signal\);color:var\(--signal-ink\)\}/);
assert.match(shared, /\.offline-bar\{[^}]*background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(app, /\.pill\.warn\{[^}]*border-color:var\(--signal\)/);
assert.match(app, /\.risk-warn,\.badge-warn\{[^}]*border-color:var\(--signal\)/);

// Signal Yellow is attention-only: never KPI, navigation, or primary CTA.
for (const css of [shared, app]) {
  assert.doesNotMatch(css, /\.(?:kpi|sidenav|secnav|btn-primary)[^{]*\{[^}]*var\(--signal\)/);
  assert.doesNotMatch(css, /(?<![-\w])color:var\(--signal\)/);
}
// Yellow must stay well under 10% of any screen: no pale-yellow fills on
// repeated badges (dot + border only), and the offline bar stays slim.
assert.doesNotMatch(app, /background:var\(--signal-soft\)/);
assert.match(shared, /\.offline-bar\{[^}]*padding:6px 12px/);
console.log('signal-yellow: ok');
