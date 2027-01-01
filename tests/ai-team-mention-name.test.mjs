import fs from 'node:fs';import assert from 'node:assert';
const h=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const j=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
// restore list
assert(h.includes('ai-team-restore-list'));
assert(h.includes('data-conv="group"')&&h.includes('جروب المتخصصين'));
assert(j.includes('FALLBACK_AGENTS'));
// mention by registered name, internal token preserved for email/wake
assert(j.includes('function mentionNameForToken'));
assert(j.includes('function resolveMentionsForSend'));
assert(j.includes('body=resolveMentionsForSend'));
assert(j.includes('data-mention-name'));
assert(j.includes('<b>@${esc(c.name)}</b>'));
assert(!j.includes('<b dir="ltr">@${esc(c.slug)}</b>'));
assert(j.includes("mentionText(last.body)"));
assert(h.includes('ai-team.js?v=45'));
console.log('ai-team mention name + restore list: ok');
