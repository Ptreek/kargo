-- Public random-token long-poll signal for the admin team channel.
-- The public surface returns ONLY a random uuid that rotates when an admin
-- message is queued for that agent: no message text, no count, no
-- timestamp, no sender identity. Table itself is server-only (RLS, no
-- policies).
--
-- Seeded channel agents (supabase-ai-agents-channel.sql): spidy, miles,
-- claude, claude-2. Two poll-only aliases also get tokens so their hooks
-- can poll under their own names without a secret and without becoming
-- extra channel agents: venom (alias of claude) and tomy (alias of
-- claude-2). That is why agent_slug has no FK to ai_agents.
--
-- Rotation rules (admin messages only):
--   direct -> the addressed slug, plus its poll alias if it has one
--             (claude -> venom, claude-2 -> tomy, spidy -> spidy only).
--   group  -> miles, claude, claude-2, venom, tomy. spidy is NOT rotated
--             for a general group message; spidy rotates only when the
--             message is addressed to spidy directly, or a group message
--             mentions spidy / سبايدي by name. The mention check reads the
--             text server-side only; nothing about it is exposed.
begin;

create table if not exists public.ai_poll_tokens (
  agent_slug text primary key,
  token uuid not null default gen_random_uuid()
);
-- Existing installs created the table with an FK to ai_agents, which
-- rejects the poll-only alias slugs. Drop it (idempotent).
alter table public.ai_poll_tokens
  drop constraint if exists ai_poll_tokens_agent_slug_fkey;
alter table public.ai_poll_tokens enable row level security;
revoke all on public.ai_poll_tokens from public, anon, authenticated;
-- Intentionally no policy: default deny. Only service_role / definer fns.

insert into public.ai_poll_tokens(agent_slug)
select slug from public.ai_agents
union
select unnest(array['venom', 'tomy'])
on conflict (agent_slug) do nothing;

create or replace function public.ai_rotate_poll_token()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slugs text[];
begin
  if new.sender_type <> 'admin' then
    return new;
  end if;
  if new.kind = 'direct' then
    v_slugs := array[new.agent_slug];
    if new.agent_slug = 'claude' then
      v_slugs := array_append(v_slugs, 'venom');
    elsif new.agent_slug = 'claude-2' then
      v_slugs := array_append(v_slugs, 'tomy');
    end if;
  else
    -- Group: everyone except spidy, unless spidy is mentioned by name.
    v_slugs := array['miles', 'claude', 'claude-2', 'venom', 'tomy'];
    if new.body ~* '(^|[^a-z0-9_])spidy([^a-z0-9_]|$)' or new.body like '%سبايدي%' then
      v_slugs := array_append(v_slugs, 'spidy');
    end if;
  end if;
  insert into public.ai_poll_tokens(agent_slug, token)
  -- pgcrypto lives in the extensions schema and this function pins
  -- search_path = public, so gen_random_bytes must be qualified
  -- (matches the live-applied version).
  select s, encode(extensions.gen_random_bytes(16), 'hex')::uuid
  from unnest(v_slugs) as s
  on conflict (agent_slug) do update set token = excluded.token;
  return new;
end;
$$;
revoke all on function public.ai_rotate_poll_token() from public, anon, authenticated;

drop trigger if exists ai_messages_rotate_poll_token on public.ai_messages;
create trigger ai_messages_rotate_poll_token
after insert on public.ai_messages
for each row execute function public.ai_rotate_poll_token();

-- Fallback one-minute check: returns only the current random token.
-- Aliases resolve even before their own row is seeded.
create or replace function public.ai_poll_token(p_agent_slug text)
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select token from public.ai_poll_tokens
  where agent_slug = case p_agent_slug
    when 'venom' then 'claude'
    when 'tomy' then 'claude-2'
    else p_agent_slug
  end
  or agent_slug = p_agent_slug
  order by (agent_slug = p_agent_slug) desc
  limit 1;
$$;
revoke all on function public.ai_poll_token(text) from public;
grant execute on function public.ai_poll_token(text) to anon, authenticated;

commit;
