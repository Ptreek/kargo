import assert from 'node:assert';import fs from 'node:fs';
const h=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const j=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
for(const x of ['comic-verse','radial-gradient','--yel:#ffc400','border:3px solid var(--ink)','data-theme="dark"','prefers-reduced-motion'])assert(h.includes(x),x);
for(const x of ['composer','attach-btn','ai_send_message'])assert(h.includes(x)||j.includes(x),x);
assert(!/spider-man|miles morales/i.test(h),'no protected characters');
console.log('ai-team comic draft: ok');
