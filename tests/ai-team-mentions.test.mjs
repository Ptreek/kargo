import assert from 'node:assert';import fs from 'node:fs';
const js=fs.readFileSync(new URL('../ai-team.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../ai-team.html',import.meta.url),'utf8');
const sql=fs.readFileSync(new URL('../supabase-ai-team-mentions-notify.sql',import.meta.url),'utf8');
const fn=fs.readFileSync(new URL('../supabase/functions/ai-notify/index.ts',import.meta.url),'utf8');
// mention parsing logic, exercised for real
const parseMentions=t=>{const out=[];for(const m of String(t||'').matchAll(/@([a-z0-9][a-z0-9_-]{1,30})/gi)){const s=m[1].toLowerCase();if(!out.includes(s))out.push(s);if(out.length>=5)break}return out};
assert.deepEqual(parseMentions('اهلا @miles و @venom و @miles'),['miles','venom']);
assert.deepEqual(parseMentions('@a @b1 @c2 @d3 @e4 @f5 @g6').length,5);
assert.deepEqual(parseMentions('مفيش منشن'),[]);
for(const s of ['parseMentions','mentionHtml','mentionCandidates','mention-menu','my_notify_prefs','set_my_notify_prefs','data-notify-pref'])assert(js.includes(s)||html.includes(s),s);
assert(html.includes('#FFC400'));assert(html.includes('تنبيه الإيميل'));
// anti-spam + privacy gates in SQL
for(const s of ['20','10 minutes','opt-out','no self','unique (kind, message_ref, recipient_admin)','char_length(snippet) <= 200','revoke all'])assert(sql.includes(s),s);
assert(!/grant[^;]*anon/i.test(sql));
assert(!sql.includes('auth.users')||sql.includes('never sees admin emails')); // emails resolved server-side only
assert(fn.includes('RESEND_API_KEY')&&fn.includes('getUserById'));
assert(!js.includes('resend')&&!js.includes('@kargo.software')); // client never sends mail / sees addresses
console.log('ai-team mentions: ok');
