import assert from 'node:assert';import fs from 'node:fs';
const js=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
assert.equal((js.match(/class="body" dir="auto"/g)||[]).length,2);
assert.match(html,/<textarea dir="auto" id="composer-body"/);
assert.match(html,/unicode-bidi:plaintext/);
assert.match(js,/function mentionHtml[\s\S]*?replace\(\/@admin:/);
// single-pass: mentionHtml must contain exactly one .replace(
const mh=js.slice(js.indexOf('function mentionHtml'),js.indexOf('function resolveMentionsForSend'));
assert.equal((mh.match(/\.replace\(/g)||[]).length,1);
console.log('bidi-mention ok');
