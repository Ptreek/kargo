import assert from 'node:assert';import fs from 'node:fs';
const h=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
assert(h.includes('position:fixed;inset:0;height:100dvh;max-width:none;padding:0'));
assert(h.includes('.chat-shell{height:100dvh!important;min-height:100dvh!important;border-radius:0!important'));
assert(!h.includes('padding:12px;box-sizing:border-box;overflow:hidden}\n.chat-shell{height:100%'));
console.log('ai-team desktop height fix: ok');
