import fs from 'node:fs';import assert from 'node:assert';
const js=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const sw=fs.readFileSync(new URL('../sw.js',import.meta.url),'utf8');
for(const s of ['Security Auditor','Evidence Collector','i18n Engineer','kargo_security_auditor','kargo_evidence_collector','kargo_i18n_engineer','مش وكيل مستقل'])assert(js.includes(s),s);
assert(html.match(/ai-team\.js\?v=\d+/));assert(sw.match(/kargo-shell-v\d+/));
console.log('ai-team specialists: ok');
