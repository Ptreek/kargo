-- PROPOSED ONLY — do not apply without Youssef explicit approval.
-- Live Help chat: user sends, kargo support/spidy replies.
-- A live AI reply additionally needs a server-side function with
-- its own key; never put an AI/service key in the browser.
create table if not exists support_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id),
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists support_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references support_threads(id) on delete cascade,
  sender text not null check (sender in ('user','support')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table support_threads enable row level security;
alter table support_messages enable row level security;
-- Policies to finalize with is_admin(): users own threads/messages,
-- admins read/reply all, rate-limit user inserts server-side.
