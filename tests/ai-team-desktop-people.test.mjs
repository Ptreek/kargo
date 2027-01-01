import assert from 'node:assert';import fs from 'node:fs';
const h=fs.readFileSync('ai-team.html','utf8'),j=fs.readFileSync('ai-team.js','utf8'),w=fs.readFileSync('sw.js','utf8');
assert(h.includes('@media(min-width:761px)')&&h.includes('#conv-list{order:4;flex:1 1 45%!important;min-height:300px'));
assert(h.includes('.drawer-extras{order:6')&&h.includes('max-height:22%'));
assert(h.includes('.bubble{min-width:240px'));assert(h.includes('.composer{margin-top:auto!important;padding-bottom:8px'));
assert(j.includes("token==='admin'")&&j.includes('@admin(?::'));
assert(h.includes('ai-team.js?v=47')&&w.includes('kargo-shell-v129'));
// functional: bare @admin -> registered name
const ADMIN_LIST=[{id:'6ed9bc7e-1111'}],ME_ID='6ed9bc7e-1111',LANG='ar';
const adminDisplayName=()=>'Youßef';
const fn=j.slice(j.indexOf('function mentionNameForToken'),j.indexOf('function mentionText'));
const mentionNameForToken=eval(fn+';mentionNameForToken');
assert.equal(mentionNameForToken('admin'),'Youßef');
assert.equal(mentionNameForToken('admin:6ed9bc7e'),'Youßef');
console.log('ai-team desktop people: ok');
