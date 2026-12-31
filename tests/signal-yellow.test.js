const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const shared = fs.readFileSync(path.join(root, 'shared.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.css'), 'utf8');

assert.match(shared, /--signal:#FFC400;--signal-ink:#0B1F3A/);
assert.match(shared, /\.offline-bar\{[^}]*background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(shared, /\.offline-bar\{[^}]*padding:6px 12px/);

// Strong yellow only, grouped in 2-3 places per screen: hero badge,
// highlighted plan band, final panel, chart series 2 (shared);
// first KPI card + cart summary (dashboard). No pale-yellow washes
// and no sprinkles (header strip, KPI dots/bars, heading bars,
// table rules, price underlines, checklist/step/icon yellows).
assert.match(shared, /--chart-2:#FFC400/);
assert.match(shared, /\.badge\{background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(shared, /\.plan-pro::before\{[^}]*height:14px;background:var\(--signal\)/);
assert.match(shared, /\.final\{background:var\(--signal\);color:var\(--signal-ink\)\}/);
assert.match(app, /\.kpis \.kpi:first-child\{background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(app, /\.cart\{background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(app, /\.kpi::before\{display:none\}/);
// Active navigation is navy, not another yellow repeat.
assert.match(app, /\.sidelink\.active\{background:var\(--sidebar\);color:var\(--sidebar-text\)\}/);
assert.match(app, /\.secnav a\.active[^{]*\{background:var\(--sidebar\)/);

for (const css of [shared, app]) {
  // No pale-yellow wash anywhere outside the token definitions.
  const withoutTokens = css.replace(/--signal-soft:#[0-9A-Fa-f]+;/g, '');
  assert.doesNotMatch(withoutTokens, /signal-soft/);
  // Cyan stays the primary CTA; yellow is never small text.
  assert.doesNotMatch(css, /\.btn-primary[^{]*\{[^}]*var\(--signal\)/);
  assert.doesNotMatch(css, /(?<![-\w])color:var\(--signal\)/);
  // Sprinkles stay removed.
  assert.doesNotMatch(css, /\.top\{border-bottom:[^}]*var\(--signal\)/);
  assert.doesNotMatch(css, /h2\{border-inline-start-color:var\(--signal\)\}/);
  assert.doesNotMatch(css, /\.kpi small::before/);
  assert.doesNotMatch(css, /table th\{border-bottom:[^}]*var\(--signal\)/);
  assert.doesNotMatch(css, /\.checklist li::before\{background:var\(--signal\)/);
  assert.doesNotMatch(css, /\.step \.n\{background:var\(--signal\)/);
}
console.log('signal-yellow: ok');

// Homepage first screen + help button: the brand card is navy
// throughout (one background only, no yellow band inside it);
// yellow lives in the pilot pill, price note, system route icon,
// route dots and help button.
assert.match(shared, /\.hero \.pilot\{[^}]*background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(shared, /\.hero \.trial-note\{[^}]*background:var\(--signal\);color:var\(--signal-ink\)/);
assert.match(shared, /\.brand-strip\{position:relative;overflow:hidden;background:#0B1F3A/);
assert.doesNotMatch(shared, /\.brand-strip::before\{[^}]*background:var\(--signal\)/);
assert.match(shared, /\.brand-strip \.route-stop\.is-system i\{background:var\(--signal\);/);
assert.match(shared, /\.brand-strip \.route-dots\{\s*background:radial-gradient\(circle,var\(--signal\)/);
assert.match(shared, /\.kargo-help-btn\{background:var\(--signal\);color:var\(--signal-ink\)/);

// Yellow on every page: login band, legal/offline/AI-team band,
// preview role+first card, and the help button everywhere.
assert.match(shared, /body:has\(>\.side\) \.box::before\{[^}]*height:88px;[^}]*background:var\(--signal\)/);
assert.match(shared, /body>main\[style\]::before,body>main:has\(#agents\)::before\{[^}]*height:76px;[^}]*background:var\(--signal\)/);
assert.match(shared, /\.rolebox button\[aria-selected="true"\]\{background:var\(--signal\)/);
assert.match(shared, /\.grid \.card:first-child::after\{[^}]*height:54px;background:var\(--signal\)/);
for (const page of ['index.html','login.html','caffe.html','merchant.html','admin.html','ai-team.html','preview.html','privacy.html','terms.html','offline.html']) {
  const html = fs.readFileSync(path.join(root, page), 'utf8');
  assert.match(html, page === 'index.html' ? /shared\.css\?v=33/ : /shared\.css\?v=32/, page + ' loads current shared.css');
  assert.ok(html.includes('ui.js?v=32') || html.includes('kargo-help-btn'), page + ' has the yellow help button');
}
console.log('signal-yellow all-pages: ok');
