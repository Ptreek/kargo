import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../ai-team.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../ai-team.js', import.meta.url), 'utf8');
const block = html.split('id="ai-team-no-gap"')[1].split('</style>')[0];
assert(block, 'no-gap style block exists');
// shell sized by fixed inset box, not dvh
assert(/body>main:has\(\.chat-shell\)\{[^}]*position:fixed;inset:0;height:auto!important/.test(block));
assert(/\.chat-shell\{height:100%!important;min-height:0!important/.test(block));
assert(!/100dvh/.test(block.replace(/\/\*[\s\S]*?\*\//g, '')), 'no dvh sizing left in fix');
// waiting strip overlays, hidden state preserved
assert(/\.waiting-strip\{position:absolute/.test(block));
assert(/\.waiting-strip\[hidden\]\{display:none!important\}/.test(block));
// empty status collapses
assert(/\.chat-status:empty\{display:none!important\}/.test(block));
// notify prefs out of the pane, into side-nav
assert(/\.chat-pane>\.notify-prefs\{display:none!important\}/.test(block));
assert(/\.side-nav \.notify-prefs\{display:flex/.test(block));
assert(js.includes("getElementById('notify-prefs')") && js.includes("querySelector('.side-nav')"));
// viewport-fit + theme colour blend with navy header
assert(html.includes('viewport-fit=cover'));
assert(html.includes('<meta name="theme-color" content="#0B1F3A">'));
// prior features preserved
for (const id of ['ai-team-chat-polish','ai-team-mentions','ai-team-profiles','comic-verse'])
  assert(html.includes(`id="${id}"`), id + ' preserved');
console.log('ai-team no-gap draft: ok');
