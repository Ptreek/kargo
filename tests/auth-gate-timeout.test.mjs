import assert from 'node:assert';
import fs from 'node:fs';
const k=fs.readFileSync(new URL('../kargo.js',import.meta.url),'utf8');
const h=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const sw=fs.readFileSync(new URL('../sw.js',import.meta.url),'utf8');
const login=fs.readFileSync(new URL('../login.html',import.meta.url),'utf8');
assert.match(k,/authTimeout\(sb\.auth\.getSession\(\)\)/);
assert.match(k,/authTimeout\(sb\.from\("profiles"\)/);
assert.match(k,/dialog must be visible/);
assert.match(h,/gateRetry/); assert.match(h,/\.catch\(gateRetry\)/); assert.match(h,/ai-team\.js\?v=49/);
assert.match(sw,/kargo-shell-v132/);
// Refresh must not log the user out: same pinned supabase-js everywhere,
// session re-checked before redirect, missing profile never signOuts.
assert.match(h,/supabase-js@2\.45\.4\/dist\/umd\/supabase\.js/);
assert.doesNotMatch(h,/supabase-js@2"/);
assert.match(k,/Re-check once before kicking the user out/);
assert.match(k,/Never signOut here/);
assert.doesNotMatch(k,/if \(!profile\) \{ try \{ await authTimeout\(sb\.auth\.signOut/);
assert.doesNotMatch(login,/else\{await sb\.auth\.signOut\(\)\.catch/);
assert.match(k,/token rotation in another tab/);
console.log('auth gate timeout: ok');
