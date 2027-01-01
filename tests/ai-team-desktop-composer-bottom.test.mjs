import assert from 'node:assert';import fs from 'node:fs';
const h=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const m=h.match(/<style id="ai-team-desktop-composer-bottom">([\s\S]*?)<\/style>/);
assert(m,'block exists');const css=m[1];
assert(css.includes('@media(min-width:761px)'),'desktop only');
// pixel measurement: gap below composer = composer padding-bottom + margin-bottom + pane padding-bottom
const num=(re)=>{const x=css.match(re);assert(x,re);return parseFloat(x[1])};
const gap=num(/\.composer\{[^}]*padding-bottom:([\d.]+)px/)+num(/\.chat-pane\{[^}]*padding-bottom:([\d.]+)px/);
assert.strictEqual(gap,0,`gap below composer must be 0px, got ${gap}px`);
assert(!css.includes('max-width:760px'),'mobile untouched');
console.log(`ai-team desktop composer bottom: ok (gap=${gap}px)`);
