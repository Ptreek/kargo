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
// Only the admin sidebar links to it: admin.html declares the link for
// the shared sidebar builder, which must not hardcode the destination,
// so cafe/merchant/guest surfaces never render it.
const admin=read('admin.html'),sidebar=read('sidebar.js');
assert.match(admin,/<a hidden data-sidebar-link[^>]*href="ai-team\.html"/);
assert.doesNotMatch(admin,/class="btn sm" href="ai-team\.html"/);
assert.match(sidebar,/data-sidebar-link/);
assert.doesNotMatch(sidebar,/ai-team\.html/);
for(const f of ['caffe.html','merchant.html','index.html','preview.html','login.html']){
  assert.doesNotMatch(read(f),/ai-team\.html/,f);
  assert.doesNotMatch(read(f),/data-sidebar-link/,f);
}
console.log('ai-team: ok');
