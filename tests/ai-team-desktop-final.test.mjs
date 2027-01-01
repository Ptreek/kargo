import fs from 'node:fs';import assert from 'node:assert';
const s=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const block=s.match(/<style id="ai-team-desktop-final">([\s\S]*?)<\/style>/)[1];
assert(block.includes('@media(min-width:761px)'));
assert(!block.includes('max-width:760px'));
assert(block.includes('grid-template-columns:360px'));
assert(block.includes('.composer{position:static'));
assert(s.includes('ai-team.js?v=46'));
console.log('ai-team desktop final: ok');
