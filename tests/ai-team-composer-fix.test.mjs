import fs from 'node:fs';import assert from 'node:assert';
const h=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const j=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
assert(h.includes('Composer urgent fix'));
assert(h.includes('.composer{position:fixed!important;left:0;right:0;bottom:0'));
assert(h.includes('.msgs{padding-bottom:86px!important}'));
assert(!j.includes('vv.height'));
assert(h.includes('id="composer-body"'));
console.log('ai-team composer fix draft: ok');
