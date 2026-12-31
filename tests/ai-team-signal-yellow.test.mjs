import fs from 'node:fs';
import assert from 'node:assert';

const html = fs.readFileSync(new URL('../ai-team.html', import.meta.url), 'utf8');
const css = html.slice(html.indexOf('/* Signal Yellow draft'));

// Yellow ONLY on important things: unread/approval badges, help, send, new-reply.
for (const needle of [
  '--signal-yellow:#FFC400',
  '.unread,.approval-count{background:var(--signal-yellow)!important',
  '.kargo-help-btn{background:var(--signal-yellow)!important',
  '.send-btn{background:var(--signal-yellow)!important;color:var(--signal-ink)!important',
  '.new-reply{background:var(--signal-yellow)',
  '.chat-top{min-height:60px',
  '.composer{min-height:68px',
  '.msgs{padding-bottom:78px}',
  'bottom:calc(80px + env(safe-area-inset-bottom))',
]) assert(css.includes(needle), needle);

// Header and composer surround are NOT yellow anymore.
assert(css.includes('.chat-top{background:#0B1F3A!important;color:#fff!important'));
assert(css.includes('.composer{background:transparent!important'));
assert(!/\.chat-top[^{]*\{[^}]*signal-yellow/.test(css), 'header must not be yellow');
assert(!/\.conv-head[^{]*\{[^}]*signal-yellow/.test(css), 'conv head must not be yellow');
assert(!/\.composer\{[^}]*signal-yellow/.test(css), 'composer surround must not be yellow');
assert(!/\.drawer-btn\{[^}]*signal-yellow/.test(css), 'drawer button must not be yellow');
assert(!/\.signal-strip\{[^}]*signal-yellow/.test(css), 'signal strip must not be yellow');
// Bubbles/messages stay neutral.
assert(!/\.row\.(me|agent) \.bubble\{[^}]*signal-yellow/.test(css));
assert(!/\.msgs\{[^}]*signal-yellow/.test(css));
// Mobile drawer/full-height behaviour from the base draft is preserved.
for (const needle of ['height:100dvh', 'translateX(105%)', '.chat-shell.drawer-open .conv-list'])
  assert(html.includes(needle), needle);

console.log('ai-team signal yellow draft: ok');
