import assert from 'node:assert';import fs from 'node:fs';
const h=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
assert(h.includes('id="ai-team-window-height"'));
assert(h.includes('position:fixed;inset:0;height:100dvh'));
assert(h.includes('.chat-shell{height:100%!important'));
assert(h.includes('.chat-shell{height:100dvh!important'));
assert(h.includes('drawer-btn')&&h.includes('img-lightbox'));
console.log('ai-team window height draft: ok');
