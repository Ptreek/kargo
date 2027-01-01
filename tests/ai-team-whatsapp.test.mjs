import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../ai-team.html', import.meta.url), 'utf8');
const sql = readFileSync(new URL('../supabase-ai-admin-names.sql', import.meta.url), 'utf8');

// WhatsApp-like layout with the Kargo palette
assert.match(html, /\.msgs,\.composer\{background-image:none!important\}/); // clean background, no doodles
assert.match(html, /\.send-btn\{[^}]*background:#0891B2/);
assert.match(html, /:root\[data-theme="dark"\] \.composer-pill\{background:#16283F\}/);
assert.match(html, /\.composer-pill\{flex:1/);
assert.match(html, /\.chat-head-icons/);
assert.match(html, /\.send-btn\{width:48px;min-width:48px;height:48px;border-radius:50%/);
assert.doesNotMatch(html, /#ece5dd|#d9fdd3|#075e54|#0b141a|#005c4b|#1f2c34|#00a884/i);
assert.match(html, /clip-path:polygon/); // bubble tails
assert.match(html, /\.msgs,\.composer\{background-image:none!important\}/);
assert.match(html, /border-radius:50%/); // round send button / avatars
assert.match(html, /@media\(max-width:760px\)/); // mobile layout retained
assert.match(html, /\.unread\{background:#FFC400/);
// Existing main features retained (no regression from the old draft)
assert.match(html, /ai-team\.js\?v=\d+/);
assert.match(html, /tab-approvals/);
assert.match(html, /body>main:has\(#agents\)/);

// Admin-names SQL is internal-only and does not widen access
assert.match(sql, /add column if not exists sender_admin_name/);
assert.match(sql, /add column if not exists display_name/);
assert.match(sql, /ai_fill_sender_admin_name/);
assert.match(sql, /revoke all on function public\.ai_fill_sender_admin_name\(\) from public, anon, authenticated/);
assert.doesNotMatch(sql, /create policy/i);
assert.doesNotMatch(sql, /grant .* to anon/i);

console.log('ai-team whatsapp: ok');
