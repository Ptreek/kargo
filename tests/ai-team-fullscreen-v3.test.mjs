import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../ai-team.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../ai-team.js', import.meta.url), 'utf8');
const block = html.split('id="ai-team-fullscreen-v3"')[1].split('</style>')[0];
assert(block, 'fullscreen v3 block exists');
// shell itself fixed to viewport, not relying on main
assert(/\.chat-shell\{position:fixed!important;inset:0!important/.test(block));
assert(/overflow:hidden!important/.test(block));
// below-chat sections hidden in flow, shown only in drawer
assert(/main>details,main>p\.hint/.test(block) && /display:none!important/.test(block));
assert(/\.drawer-extras>details/.test(block));
assert(js.includes("box.className='drawer-extras'") && js.includes("querySelector('.conv-list')"));
assert(js.includes('main>details'));
// Preparing small centred pill below header
assert(/\.waiting-strip\{[^}]*left:50%[^}]*transform:translateX\(-50%\)[^}]*width:max-content/.test(block));
assert(/\.waiting-strip\{[^}]*top:60px/.test(block));
assert(/pointer-events:none/.test(block));
// prior features preserved
for (const id of ['ai-team-no-gap','ai-team-chat-polish','ai-team-mentions','ai-team-profiles'])
  assert(html.includes(`id="${id}"`), id + ' preserved');
console.log('ai-team fullscreen v3 draft: ok');
