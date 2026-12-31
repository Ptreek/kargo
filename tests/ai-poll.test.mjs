import assert from 'node:assert/strict';
import fs from 'node:fs';
const sql = fs.readFileSync(new URL('../supabase/proposed_ai_poll_token.sql', import.meta.url), 'utf8');
const fn = fs.readFileSync(new URL('../supabase/functions/ai-poll/index.ts', import.meta.url), 'utf8');
// Public surface: random token only.
assert.match(sql, /returns uuid/);
assert.doesNotMatch(sql.replace(/^--.*$/gm,''), /body|count|created_at/);
assert.match(sql, /revoke all on public\.ai_poll_tokens from public, anon, authenticated/);
assert.match(sql, /sender_type = 'admin'/);
assert.match(fn, /Math\.min\(50/);
assert.match(fn, /Response\.json\(\{ token \}/);
assert.doesNotMatch(fn.replace(/^\/\/.*$/gm,''), /body|count|created_at|sender/);
console.log('ai poll: ok');
