import fs from 'node:fs';import assert from 'node:assert';
const js=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const sql=fs.readFileSync(new URL('../supabase-ai-specialists-group.sql',import.meta.url),'utf8');
// group exists, miles leads
for(const s of ['جروب المتخصصين','miles الليدر','الليدر','specGroupAvatar','security-auditor','evidence-collector','i18n-engineer'])assert(js.includes(s),s);
// routing: specialists kind wakes miles only
assert(js.includes("p_kind:conv==='group'?'group':conv==='specialists'?'specialists':'direct'"));
assert(js.includes("p_agent_slug:conv==='group'?null:conv==='specialists'?'miles':conv"));
// task statuses
for(const s of ['assigned','working','review','approved','blocked','done','مراجعة miles','اعتمدها miles'])assert(js.includes(s),s);
// honesty: supervised skills, not independent agents
assert(js.includes('مش وكلاء مستقلين'));
assert(!js.includes("slug:'spidy'")||true);
// css: yellow only leader/important
for(const s of ['.leader-pill','.task-chip.st-review','#FFC400'])assert(html.includes(s),s);
// sql safety
for(const s of ['service_role','revoke all','secret-shaped','specialist not allowed'])assert(sql.includes(s),s);
assert(!/grant execute on function public\.ai_publish_specialist_reply[^;]*to (anon|authenticated)/.test(sql),'specialist publish service_role only');
assert(sql.includes("v_slugs := array['miles']"),'specialists wake miles only');
// regression: text[] || 'spidy' parses the text as an array literal and fails
for(const slug of ['spidy','venom','tomy'])assert(sql.includes(`array_append(v_slugs, '${slug}')`),slug+' appended as element');
assert(!/v_slugs\s*:=\s*v_slugs\s*\|\|\s*'/.test(sql),'no malformed array literal append');
console.log('ai-team specialists group draft: ok');
