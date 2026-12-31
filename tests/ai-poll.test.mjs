import assert from 'node:assert/strict';
import fs from 'node:fs';
const sql = fs.readFileSync(new URL('../supabase/proposed_ai_poll_token.sql', import.meta.url), 'utf8');
const fn = fs.readFileSync(new URL('../supabase/functions/ai-poll/index.ts', import.meta.url), 'utf8');
// Public surface: random token only. The message text is read server-side
// ONLY for the spidy-mention check in the trigger; it is never returned.
assert.match(sql, /returns uuid/);
const sqlCode = sql.replace(/^--.*$/gm, '');
assert.doesNotMatch(sqlCode, /count|created_at|sender_admin|sender_agent/);
assert.equal((sqlCode.match(/new\.body/g) || []).length, 2, 'body only in mention check');
assert.match(sql, /revoke all on public\.ai_poll_tokens from public, anon, authenticated/);
assert.match(sql, /sender_type <> 'admin'/);
// Poll-only aliases venom/tomy are seeded and the ai_agents FK is dropped
// so their rows are accepted without becoming channel agents.
assert.match(sql, /drop constraint if exists ai_poll_tokens_agent_slug_fkey/);
assert.match(sql, /array\['venom', 'tomy'\]/);
// Group rotation excludes spidy unless mentioned by name; direct rotates
// the addressed slug plus its alias.
assert.match(sql, /array\['miles', 'claude', 'claude-2', 'venom', 'tomy'\]/);
assert.match(sql, /سبايدي/);
assert.match(sql, /new\.agent_slug = 'claude'[\s\S]*?'venom'/);
assert.match(sql, /new\.agent_slug = 'claude-2'[\s\S]*?'tomy'/);
// Function resolves aliases before their rows are seeded, and a malformed
// known token is a fresh baseline, not a 400.
assert.match(fn, /venom: 'claude', tomy: 'claude-2'/);
assert.match(fn, /TOKEN_RE\.test\(rawKnown\) \? rawKnown : ''/);
// pgcrypto is in the extensions schema; with search_path = public an
// unqualified gen_random_bytes would break every ai_messages write.
assert.match(sql, /extensions\.gen_random_bytes\(16\)/);
assert.doesNotMatch(sql.replace(/^\s*--.*$/gm, '').replace(/extensions\.gen_random_bytes/g, ''), /gen_random_bytes/);
assert.match(fn, /Math\.min\(50/);
assert.match(fn, /searchParams\.get\('since'\)/);
assert.match(fn, /pollToken\(/);
assert.doesNotMatch(fn.replace(/^\/\/.*$/gm,''), /body|count|created_at|sender/);
// No client header/shared secret: hooks cannot inject one safely, and the
// response is only the random token. A header gate breaks every hook.
assert.doesNotMatch(fn.replace(/^\/\/.*$/gm,''), /x-ai-token|AI_POLL_TOKEN(?!S)|unauthorized/i);
console.log('ai poll: ok');

// Timing: the hold must actually hold.
const { pollToken } = await import('../supabase/functions/ai-poll/poll.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

// since == current: waits the full wait, changed=false.
let t0 = Date.now();
let r = await pollToken({ fetchToken: async () => A, known: A, waitMs: 2000, sleep });
let elapsed = Date.now() - t0;
assert.equal(r.changed, false);
assert.ok(elapsed >= 1900, `hold too short: ${elapsed}ms`);
console.log(`hold unchanged: ${elapsed}ms changed=false`);

// since == current as 32-hex (no dashes): still holds, not a false change.
t0 = Date.now();
r = await pollToken({ fetchToken: async () => A, known: A.replace(/-/g, ''), waitMs: 1200, sleep });
elapsed = Date.now() - t0;
assert.equal(r.changed, false);
assert.ok(elapsed >= 1100, `hex hold too short: ${elapsed}ms`);
console.log(`hold hex since: ${elapsed}ms changed=false`);

// Token changes mid-hold: returns promptly with changed=true.
let calls = 0;
t0 = Date.now();
r = await pollToken({ fetchToken: async () => (++calls < 3 ? A : B), known: A, waitMs: 10000, sleep });
elapsed = Date.now() - t0;
assert.equal(r.changed, true);
assert.equal(r.token, B);
assert.ok(elapsed < 4000, `change return too slow: ${elapsed}ms`);
console.log(`change mid-hold: ${elapsed}ms changed=true`);

// Stale since: immediate changed=true.
t0 = Date.now();
r = await pollToken({ fetchToken: async () => B, known: A, waitMs: 10000, sleep });
elapsed = Date.now() - t0;
assert.equal(r.changed, true);
assert.ok(elapsed < 500, `stale return too slow: ${elapsed}ms`);
console.log(`stale since: ${elapsed}ms changed=true`);
