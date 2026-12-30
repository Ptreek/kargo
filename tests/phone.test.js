// Required user phone: normalization, privacy contract, admin email content.
const fs = require('fs'), assert = require('assert');
const read = p => fs.readFileSync(p, 'utf8');
const kargo = read('kargo.js'), login = read('login.html'), admin = read('admin.html');
const schema = read('schema.sql'), migration = read('supabase/proposed_user_phone.sql');
const support = read('supabase/functions/support-chat/index.ts');
const emailSrc = read('supabase/functions/_shared/support-email.ts');

// Evaluate the real browser normalizer in isolation.
global.window = {};
const fnSrc = kargo.slice(kargo.indexOf('function normalizeEgyptianPhone'),
                          kargo.indexOf('window.normalizeEgyptianPhone'));
eval(fnSrc);
const valid = {
  '01012345678': '+201012345678',
  '0111 234 5678': '+201112345678',
  '+201212345678': '+201212345678',
  '00201512345678': '+201512345678',
  '٠١٠١٢٣٤٥٦٧٨': '+201012345678',
  '201012345678': '+201012345678',
};
for (const [input, expected] of Object.entries(valid))
  assert.strictEqual(normalizeEgyptianPhone(input), expected, input);
for (const bad of ['', null, '01312345678', '0101234567', '010123456789',
                   '+441234567890', '02 12345678', 'abcdefghijk'])
  assert.strictEqual(normalizeEgyptianPhone(bad), null, String(bad));
console.log('phone normalization ok');

// Signup requires it; existing users are gated; own edit goes through RPC.
assert(login.includes('id="phone"') && login.includes('bad_phone'));
assert(login.includes('phone}'), 'signup metadata carries normalized phone');
assert(login.includes('بيظهر للإدارة بس'), 'Arabic privacy note');
assert(login.includes('Visible to admins only'), 'English privacy note');
assert(kargo.includes('phoneDialog(profile, true)'), 'completion gate');
assert(kargo.includes('sb.rpc("set_my_phone"'), 'own-phone RPC');
assert(kargo.includes('phoneMigrationPending'), 'pre-migration rollout fallback');

// DB contract: canonical format, no unique, own-row RPC, admin-only list.
for (const sql of [schema, migration]) {
  assert(sql.includes('phone_updated_at'));
  assert(sql.includes("phone ~ '^\\+201[0125][0-9]{8}$'"), 'canonical check');
  assert(!/create unique index[^;]*\(phone\)|add constraint[^;]*unique\s*\(phone\)/i.test(sql), 'phone is not unique');
  assert(sql.includes('function set_my_phone') || sql.includes('function public.set_my_phone'));
  assert(sql.includes('where id = auth.uid()'), 'set_my_phone is own-row only');
  assert(sql.includes('admin_list_profiles'));
  assert(sql.includes("raise exception 'admins only'"), 'admin list guard');
  assert(sql.includes('normalize_egyptian_phone'), 'DB normalization');
}
assert(schema.includes('id = (select auth.uid()) or is_admin()'),
       'profiles read stays own-row-or-admin');

// Phone must not leak into cafe/supplier surfaces or the accounts CSV export.
for (const page of ['caffe.html', 'merchant.html']) {
  const s = read(page);
  assert(!s.includes('u.phone') && !s.includes("select('phone')") &&
         !s.includes('admin_list_profiles'), page + ' has no phone access');
}
const csv = admin.slice(admin.indexOf("$('acsv').onclick"), admin.indexOf("$('rcsv').onclick"));
assert(!csv.includes('phone'), 'accounts CSV deliberately excludes phone');
assert(admin.includes("wa.me/") && admin.includes("'tel:'+u.phone"), 'admin call/WhatsApp links');
assert(admin.includes('phone_missing'), 'missing phone is explicit in admin list');
console.log('phone privacy contract ok');

// Admin chat email: three cases, phone only in the admin email builder.
const emailFn = emailSrc.replace('export function adminChatEmailText',
                                 'function adminChatEmailText');
eval(emailFn);
const withPhone = adminChatEmailText({ticketSeq: 7, userEmail: 'a@example.com',
  phone: '+201012345678', isGuest: false, firstMsg: 'hello'});
assert(withPhone.includes('Phone: +201012345678'));
assert(withPhone.includes('tel:+201012345678'));
assert(withPhone.includes('https://wa.me/201012345678'));
const noPhone = adminChatEmailText({ticketSeq: 8, userEmail: 'a@example.com',
  phone: null, isGuest: false, firstMsg: 'hello'});
assert(noPhone.includes('registered user — phone number not registered'));
const guest = adminChatEmailText({ticketSeq: 9, userEmail: null,
  phone: null, isGuest: true, firstMsg: 'hello'});
assert(guest.includes('guest — no phone number'));
assert(support.includes('from("profiles").select("phone").eq("id",user.id)'),
       'support-chat fetches phone server-side by authenticated id');
assert(!support.includes('reply,phone') && !support.includes('phone,reply'),
       'phone is not returned in the chat response');
console.log('admin chat email phone ok');
