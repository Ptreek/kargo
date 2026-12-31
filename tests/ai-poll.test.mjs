import assert from 'node:assert/strict';
import fs from 'node:fs';
const sql = fs.readFileSync(new URL('../supabase/proposed_ai_poll_token.sql', import.meta.url), 'utf8');
const fn = fs.readFileSync(new URL('../supabase/functions/ai-poll/index.ts', import.meta.url), 'utf8');
// Public surface: random token only.
assert.match(sql, /returns uuid/);
assert.doesNotMatch(sql.replace(/^--.*$/gm,''), /body|count|created_at/);
assert.match(sql, /revoke all on public\.ai_poll_tokens from public, anon, authenticated/);
assert.match(sql, /sender_type = 'admin'/);
// pgcrypto is in the extensions schema; with search_path = public an
// unqualified gen_random_bytes would break every ai_messages write.
assert.match(sql, /extensions\.gen_random_bytes\(16\)/);
assert.doesNotMatch(sql.replace(/^\s*--.*$/gm, '').replace(/extensions\.gen_random_bytes/g, ''), /gen_random_bytes/);
assert.match(fn, /Math\.min\(50/);
assert.match(fn, /Response\.json\(\{ token \}/);
assert.doesNotMatch(fn.replace(/^\/\/.*$/gm,''), /body|count|created_at|sender/);
console.log('ai poll: ok');
