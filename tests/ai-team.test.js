const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const page=read('ai-team.html'),js=read('ai-team.js'),kargo=read('kargo.js');
// Hidden until gate resolves; roster loads only after admin verification.
assert.match(page,/style="visibility:hidden"/);
assert.match(page,/requireAuth\('admin'\)\.then\(\(\)=>\{[^}]*ai-team\.js/);
assert.doesNotMatch(page,/<script src="ai-team\.js">/);
// Negative access: guest -> login; cafe/merchant -> their home, never roster.
assert.match(kargo,/if \(!session\) \{ location\.replace\("login\.html"\)/);
assert.match(kargo,/if \(role && profile\.role !== role\) \{ location\.replace\(HOME\[profile\.role\]/);
assert.match(kargo,/HOME = \{ cafe: "caffe\.html", merchant: "merchant\.html", admin: "admin\.html" \}/);
assert.match(kargo,/from\("profiles"\)\.select\("role/);
// No schema/secrets/fake limits in phase 1.
assert.doesNotMatch(js,/sb\.from|api[_-]?key|secret/i);
assert.match(page,/محتاج مفتاح/);assert.match(page,/مش معروض/);
assert.match(page,/var\(--signal/);assert.doesNotMatch(page,/color:var\(--signal\)/);
// Only admin surface links to it.
assert.match(read('admin.html'),/href="ai-team\.html"/);
for(const f of ['caffe.html','merchant.html','index.html','preview.html'])assert.doesNotMatch(read(f),/ai-team\.html/,f);
// Chat access: direct/group/skills, queued honestly, pin max 3.
for(const t of ['direct','group','skills'])assert.match(page,new RegExp(`data-tab="${t}"`));
assert.match(page,/طابور رسايل آمن/);assert.match(page,/مفيش رد وهمي/);
assert.match(js,/status:'queued'/);assert.match(js,/kind==='group'/);
assert.match(js,/filter\(x=>x\.pinned\)\.length>=3/);assert.match(js,/data-pin/);
assert.match(js,/name:'Muse'/);assert.match(js,/permission/);
console.log('ai-team: ok');

assert.match(js,/sender:'الأدمن'/);assert.doesNotMatch(js,/📌|Youssef|يوسف/);assert.match(js,/deliveries/);assert.match(js,/audit\('agent-edit'/);assert.match(page,/maxlength="2000"/);assert.match(page,/execute لا تنفذ/);

// Fix: new network agents merge into a saved older roster; send gives feedback
// and survives localStorage failure via in-memory fallback.
assert.match(js,/name:'Muse 2'/);
assert.match(js,/for\(const d of DEFAULT_AGENTS\)if\(!agents\.some/);
assert.match(js,/memMsgs/);assert.match(js,/اتسجلت الرسالة queued/);
assert.match(page,/id="direct-status"/);assert.match(page,/id="group-status"/);
assert.match(page,/ai-team\.js\?v=2/);
console.log('ai-team fix: ok');
