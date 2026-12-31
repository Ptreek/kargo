import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../ai-team.html', import.meta.url), 'utf8');
const sql = readFileSync(new URL('../supabase-ai-admin-names.sql', import.meta.url), 'utf8');

// WhatsApp-like layout with the Kargo palette
assert.match(html, /--chat-bg:#F3F6F9;--chat-me:#0B1F3A/);
assert.match(html, /--chat-name-agent:#0891B2/);
assert.match(html, /\[data-theme="dark"\]\{--chat-bg:#0B1220;--chat-me:#0B1F3A;[^}]*--chat-agent:#111C2E;[^}]*--chat-name-agent:#22B8D8/);
assert.match(html, /\.row\.me \.bubble\{background:var\(--chat-me\);color:var\(--chat-me-text\)/);
assert.match(html, /\.row\.agent \.bubble\{background:var\(--chat-agent\)/);
assert.match(html, /\.send-btn\{[^}]*background:var\(--chat-send\)/);
assert.doesNotMatch(html, /#ece5dd|#d9fdd3|#075e54|#0b141a|#005c4b|#1f2c34|#00a884/i);
assert.match(html, /clip-path:polygon/); // bubble tails
assert.match(html, /radial-gradient/); // calm conversation pattern
assert.match(html, /border-radius:50%/); // round send button / avatars
assert.match(html, /@media\(max-width:760px\)/); // mobile layout retained
assert.match(html, /\.unread\{background:#FFC400/);
// Existing main features retained (no regression from the old draft)
assert.match(html, /ai-team\.js\?v=24/);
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
