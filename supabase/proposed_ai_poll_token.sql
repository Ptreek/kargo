-- Public random-token long-poll signal for the admin team channel.
-- The public surface returns ONLY a random uuid that rotates when an admin
-- message is queued for that agent: no body, no count, no timestamp,
-- no sender identity. Table itself is server-only (RLS, no policies).
begin;

create table if not exists public.ai_poll_tokens (
  agent_slug text primary key references public.ai_agents(slug) on delete cascade,
  token uuid not null default gen_random_uuid()
);
alter table public.ai_poll_tokens enable row level security;
revoke all on public.ai_poll_tokens from public, anon, authenticated;
-- Intentionally no policy: default deny. Only service_role / definer fns.

insert into public.ai_poll_tokens(agent_slug)
select slug from public.ai_agents
on conflict (agent_slug) do nothing;

create or replace function public.ai_rotate_poll_token()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.sender_type = 'admin' then
    insert into public.ai_poll_tokens(agent_slug, token)
    -- pgcrypto lives in the extensions schema and this function pins
    -- search_path = public, so gen_random_bytes must be qualified
    -- (matches the live-applied version).
    select a.slug, encode(extensions.gen_random_bytes(16), 'hex')::uuid
    from public.ai_agents a
    where a.enabled
      and (new.kind = 'group' or a.slug = new.agent_slug)
    on conflict (agent_slug) do update set token = excluded.token;
  end if;
  return new;
end;
$$;
revoke all on function public.ai_rotate_poll_token() from public, anon, authenticated;

drop trigger if exists ai_messages_rotate_poll_token on public.ai_messages;
create trigger ai_messages_rotate_poll_token
after insert on public.ai_messages
for each row execute function public.ai_rotate_poll_token();

-- Fallback one-minute check: returns only the current random token.
create or replace function public.ai_poll_token(p_agent_slug text)
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select token from public.ai_poll_tokens where agent_slug = p_agent_slug;
$$;
revoke all on function public.ai_poll_token(text) from public;
grant execute on function public.ai_poll_token(text) to anon, authenticated;

commit;
