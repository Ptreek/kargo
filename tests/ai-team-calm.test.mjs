import assert from 'node:assert/strict';
import fs from 'node:fs';
const page=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const js=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
// Yellow stays on attention touches (unread/approval badges) via the token.
assert.match(page,/--signal-yellow:#FFC400/);
assert.match(page,/\.unread,\.approval-count\{background:var\(--signal-yellow\)/);
assert.doesNotMatch(page,/\.signal-strip\{[^}]*#FFC400|\.conv-head\{background:#FFC400|\.live-card\{background:#FFC400|\.lang-toggle\{background:#FFC400|\.waiting-strip\{[^}]*#FFC400/);
// Help button de-emphasised on this page.
assert.match(page,/\.kargo-help-btn\{background:var\(--surface/);
// Night/Light + RTL/LTR hooks preserved.
assert.match(page,/data-theme-toggle/); assert.match(page,/data-theme="dark"/);
assert.match(page,/dir="rtl"/);
// Speed / no-token-waiting / dedupe preserved in JS (unchanged logic).
assert.match(js,/postgres_changes/);
console.log('ai-team calm draft: ok');
