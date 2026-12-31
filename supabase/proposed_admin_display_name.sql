-- PROPOSED ONLY — NOT applied. Needs explicit approval (schema change) before running.
-- Purpose: show each admin's real name on their ai-team messages
-- (ai_messages.sender_admin -> profiles.id). profiles has no name column today;
-- org_name holds values like 'Admin' / 'Astro', so a dedicated display_name is cleaner.
-- Privacy: ai-team.html is admin-only and profiles SELECT is already
-- own-row-or-is_admin(), so names are visible to admins only. No RLS change here.

alter table public.profiles
  add column if not exists display_name text
  check (display_name is null or char_length(trim(display_name)) between 1 and 40);

-- Backfill after approval, per admin account (fill in the real names, by email):
-- update public.profiles p set display_name = '<name>'
--   from auth.users u where u.id = p.id and p.role = 'admin' and u.email = '<admin email>';
-- Until display_name is set, the UI falls back to a meaningful org_name,
-- then to «الأدمن». Past messages pick the name up automatically via sender_admin.
