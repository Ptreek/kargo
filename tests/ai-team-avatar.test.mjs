import assert from 'node:assert/strict';
import fs from 'node:fs';
const page=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const js=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
// Avatar image beside conversation, header, agent and admin messages.
assert.match(js,/const AVATARS=\{miles:'avatars\/miles\.svg\?v=88',spidy:'avatars\/spidy\.svg\?v=88'/);
assert.match(js,/avatarHtml\(slug\|\|conv,name\)/);
assert.match(js,/avatarHtml\(isGroup\?'group':CONV/);
assert.match(js,/avatarHtml\(slug,specialistName\(slug\)\)/);
assert.match(js,/agentName\(a\.slug\)/);
assert.match(js,/avatarHtml\('admin'/);
// Safe sources only + letter fallback if image fails / is unavailable.
assert.match(js,/function safeAvatarUrl/);
assert.match(js,/onerror="this\.remove\(\)"/);
assert.match(js,/avatar-fallback/);
for(const f of ['claude','claude-2']){
  const svg=fs.readFileSync(new URL(`../avatars/${f}.svg`,import.meta.url),'utf8');
  assert.match(svg,/^<svg /); assert.doesNotMatch(svg,/<script/i);
  assert.doesNotMatch(svg,/href="(?!data:image\/)/i); // embedded image only, no external refs
}
// Sizes: list/header/message, calm yellow untouched.
assert.match(page,/\.avatar\{position:relative;flex:0 0 46px;width:46px;height:46px/);
assert.match(page,/\.row \.avatar\{flex-basis:36px;width:36px;height:36px/);
assert.match(page,/--signal-yellow:#FFC400/);
// Realtime / no-token waiting preserved.
assert.match(js,/postgres_changes/);
console.log('ai-team avatar draft: ok');
// Real avatar files present for miles/spidy (cropped from their actual avatars).
for(const f of ['miles','spidy']){const svg=fs.readFileSync(new URL(`../avatars/${f}.svg`,import.meta.url),'utf8');assert.match(svg,/^<svg /);const m=svg.match(/data:image\/webp;base64,([A-Za-z0-9+/=]+)/);assert.ok(m);const b=Buffer.from(m[1],'base64');assert.ok(b.length>10000);assert.equal(b.subarray(0,4).toString(),'RIFF');assert.doesNotMatch(svg,/<script/i);}

// Group = original octopus, admin = Kargo logo (existing repo-root assets).
assert.match(js,/admin:'logo\.svg',group:'octopus\.svg'/);
assert.match(js,/octopus\\\.svg\|logo\\\.svg/);
assert.match(js,/avatar-brand/);
assert.match(page,/\.avatar-brand img\{object-fit:contain/);
for(const f of ['octopus.svg','logo.svg']){const svg=fs.readFileSync(new URL(`../${f}`,import.meta.url),'utf8');assert.match(svg,/<svg /);assert.doesNotMatch(svg,/<script/i);}
