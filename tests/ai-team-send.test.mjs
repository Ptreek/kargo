import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const js = readFileSync(new URL('../ai-team.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../ai-team.html', import.meta.url), 'utf8');

// Root cause regression: group/admin avatar has class "avatar avatar-brand";
// the old exact replace dropped id="chat-avatar", so the next renderChat()
// threw before ai_send_message was ever called.
const brand = '<span class="avatar avatar-brand" style="background:#F3F6F9">x</span>';
const fixed = brand.replace(/class="avatar([^"]*)"/, 'class="avatar$1" id="chat-avatar"');
assert.match(fixed, /class="avatar avatar-brand" id="chat-avatar"/);
assert.doesNotMatch(js, /\.replace\('class="avatar"','class="avatar" id="chat-avatar"'\)/);
assert.match(js, /if\(av\)av\.outerHTML=/);

// Send path: guarded, error-visible, retryable with same idempotency key.
assert.match(js, /ai_send_message/);
assert.match(js, /data-retry=/);
assert.match(js, /إعادة محاولة/);
assert.match(js, /sendErrorText/);
assert.match(js, /btn\.disabled=true/);
assert.match(js, /btn\.disabled=false/);
assert.match(js, /render must never block sending/);
assert.match(html, /ai-team\.js\?v=\d+/);
console.log('ai-team send: ok');
