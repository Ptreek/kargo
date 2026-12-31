import fs from 'node:fs';import assert from 'node:assert';
const h=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const j=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
for(const x of ['drawer-btn','drawer-backdrop','height:100dvh','translateX(105%)','.chat-shell.drawer-open .conv-list','.msgs{flex:1 1 auto','approval-count-drawer'])assert(h.includes(x),x);
assert(h.includes('.team-hero,.ai-toolbar,.approval-banner{display:none!important}'));
for(const x of ['drawer-open','approval-count-drawer','MutationObserver'])assert(j.includes(x),x);
console.log('ai-team mobile drawer draft: ok');
