import assert from 'node:assert';import fs from 'node:fs';
const js=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
for(const x of ['FALLBACK_AGENTS','sidebarAgents','presence-dot','specConvItem','الوكلاء','المتخصصين','الأدمنز','الجروبات','try{renderChat()}catch'])assert(js.includes(x)||html.includes(x),x);
assert(!js.includes("otherAdmins.length"),'old admins-only-others list removed');
console.log('ai-team sidebar people draft: ok');
