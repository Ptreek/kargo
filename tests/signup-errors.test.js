// Signup error messages: every Auth error code maps to a clear ar/en
// message, diagnostics carry code/status only, and the neutral
// already-registered case never notifies admins as a new signup.
const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync(__dirname + '/../login.html', 'utf8');

const start = html.indexOf('function signupErrorKey(error){');
const end = html.indexOf("let _msgKey=''", start);
assert(start > -1 && end > start, 'signupErrorKey function present');
const m = [html.slice(start, end)];
const warnings = [];
const consoleStub = { warn: (...a) => warnings.push(a) };
const signupErrorKey = new Function('console', m[0] + ';return signupErrorKey;')(consoleStub);

const cases = {
  weak_password: 'signup_weak_password',
  email_address_not_authorized: 'signup_email_not_authorized',
  email_address_invalid: 'signup_email_invalid',
  user_already_exists: 'signup_maybe_exists',
  email_exists: 'signup_maybe_exists',
  signup_disabled: 'signup_disabled',
  captcha_failed: 'signup_captcha',
  over_email_send_rate_limit: 'signup_email_rate',
  unexpected_failure: 'signup_unexpected',
};
for (const [code, key] of Object.entries(cases)) {
  assert.strictEqual(signupErrorKey({ code, status: 422 }), key, code);
  // Both languages carry the message.
  assert.strictEqual((html.match(new RegExp(key + ':"', 'g')) || []).length, 2, key + ' ar+en');
}
assert.strictEqual(signupErrorKey({ status: 429 }), 'wait');
assert.strictEqual(signupErrorKey({ code: 'something_new', status: 500 }), 'bad_signup');
assert.strictEqual(signupErrorKey(null), 'bad_signup');

// Diagnostics: code/status only, no email/password/token fields.
for (const w of warnings) {
  const payload = w[1];
  assert.deepStrictEqual(Object.keys(payload).sort(), ['code', 'status']);
}
assert(!/console\.warn\([^)]*(email|password|token)/.test(html), 'no sensitive logging');

// Wiring: signup + resend use the mapper; identities=[] is neutral and
// returns before the admin-notify call.
assert(html.includes('if(error){say(signupErrorKey(error));return}'), 'signup uses mapper');
assert(html.includes('if(error)say(signupErrorKey(error));'), 'resend uses mapper');
const idIdx = html.indexOf('data.user.identities.length===0');
const notifyIdx = html.indexOf("sb.functions.invoke('admin-notify'");
assert(idIdx > -1 && notifyIdx > idIdx, 'already-registered returns before admin-notify');
assert(html.includes("say('signup_maybe_exists');return"), 'neutral message shown');

console.log('signup errors: ok');
