import { readFileSync } from 'node:fs';
import assert from 'node:assert';
const html = readFileSync(new URL('../ai-team.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../ai-team.js', import.meta.url), 'utf8');
const block = html.split('id="ai-team-chat-polish"')[1] || '';
assert(block, 'polish style block exists');
// dead call icons removed, working ones kept
assert(!html.includes('data-head="video"'), 'no video icon');
assert(!html.includes('data-head="phone"'), 'no phone icon');
assert(html.includes('data-head="search"'), 'search kept');
assert(html.includes('data-head="approvals"'), 'approvals kept');
assert(!js.includes('المكالمات مش متاحة'), 'dead call handler text removed');
// date separator in-flow, never sticky over text (polish block wins: it is last)
assert(block.includes('.day-sep{position:static!important'), 'day-sep static');
assert(html.lastIndexOf('ai-team-chat-polish') > html.lastIndexOf('position:sticky;top:4px'), 'polish after sticky rule');
// help relocated to header, fallback away from composer
assert(js.includes("querySelector('.kargo-help-btn')"), 'help move code');
assert(js.includes("querySelector('.chat-head-icons')"), 'help slot');
assert(block.includes('.chat-top .kargo-help-btn{position:static!important'), 'help static in header');
assert(block.includes('top:calc(62px'), 'help fallback at top, not composer');
// narrower bubbles
assert(block.includes('.row{max-width:min(58%,640px)}'), 'desktop bubbles narrower');
assert(block.includes('.row{max-width:78%}'), 'mobile bubbles narrower');
// no empty bands top/bottom
assert(block.includes('body:has(.chat-shell)>header'), 'site header hidden');
assert(block.includes('.team-hero,.ai-toolbar{display:none!important}'), 'hero/toolbar hidden');
assert(block.includes('height:100dvh!important'), 'shell full height');
assert(block.includes('.composer{min-height:0!important'), 'composer no extra height');
console.log('ai-team chat polish draft: ok');
