-- Apply once in production SQL editor as a single transaction (owner action).
-- Direct per-agent wake: no relay agent in the path.
-- Purpose: wake an agent only when a queued delivery is created.
-- The outbox is server-only. No anon/authenticated access, no public counter,
-- and the wake payload forwarded outside Supabase contains no message body,
-- no count, and no activity timestamp.

create table if not exists public.ai_wake_outbox (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null,
  agent_slug text not null,
  unique(message_id, agent_slug),
  foreign key(message_id, agent_slug) references public.ai_message_deliveries(message_id, agent_slug) on delete cascade,
  wake_token uuid not null unique default gen_random_uuid(),
  status text not null default 'pending'
    check (status in ('pending','claimed','done','failed')),
  attempts int not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  lease_expires_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ai_wake_outbox_ready_idx
  on public.ai_wake_outbox (available_at, created_at)
  where status in ('pending','claimed');

alter table public.ai_wake_outbox enable row level security;
revoke all on public.ai_wake_outbox from public, anon, authenticated;
-- Intentionally no RLS policy for anon/authenticated: default deny.
-- Only service_role (server-side Edge Function / bridge) can use it.

create or replace function public.ai_enqueue_wake()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'queued' and exists (
    select 1
    from public.ai_messages m
    where m.id = new.message_id
      and new.agent_slug is distinct from m.sender_agent_slug
  ) then
    insert into public.ai_wake_outbox(message_id, agent_slug)
    values (new.message_id, new.agent_slug)
    on conflict (message_id, agent_slug) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.ai_enqueue_wake() from public, anon, authenticated;

drop trigger if exists ai_message_deliveries_enqueue_wake on public.ai_message_deliveries;
create trigger ai_message_deliveries_enqueue_wake
after insert or update of status on public.ai_message_deliveries
for each row execute function public.ai_enqueue_wake();

-- Claim is atomic: concurrent workers cannot claim the same wake.
-- Expired leases become claimable again, so a crashed bridge does not lose it.
create or replace function public.ai_claim_wakes(p_limit int default 10)
returns table(wake_token uuid, agent_slug text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with picked as (
    select o.id
    from public.ai_wake_outbox o
    where o.available_at <= now()
      and (
        o.status = 'pending'
        or (o.status = 'claimed' and o.lease_expires_at < now())
      )
    order by o.created_at
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 10), 50))
  )
  update public.ai_wake_outbox o
     set status = 'claimed',
         attempts = o.attempts + 1,
         lease_expires_at = now() + interval '60 seconds',
         updated_at = now()
    from picked
   where o.id = picked.id
  returning o.wake_token, o.agent_slug;
end;
$$;

create or replace function public.ai_ack_wake(p_wake_token uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_rows int;
begin
  update public.ai_wake_outbox
     set status = 'done', lease_expires_at = null, updated_at = now()
   where wake_token = p_wake_token and status = 'claimed';
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

create or replace function public.ai_fail_wake(p_wake_token uuid, p_error text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare v_rows int;
begin
  update public.ai_wake_outbox
     set status = case when attempts >= 8 then 'failed' else 'pending' end,
         available_at = now() + make_interval(secs => least(300, power(2, attempts)::int)),
         lease_expires_at = null,
         last_error = left(coalesce(p_error, 'wake failed'), 300),
         updated_at = now()
   where wake_token = p_wake_token and status = 'claimed';
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

revoke all on function public.ai_claim_wakes(int) from public, anon, authenticated;
revoke all on function public.ai_ack_wake(uuid) from public, anon, authenticated;
revoke all on function public.ai_fail_wake(uuid,text) from public, anon, authenticated;
grant execute on function public.ai_claim_wakes(int) to service_role;
grant execute on function public.ai_ack_wake(uuid) to service_role;
grant execute on function public.ai_fail_wake(uuid,text) to service_role;

-- Instant path after separate approval:
-- 1) Deploy supabase/functions/ai-wake with secrets set by the owner.
-- 2) Create a Database Webhook on INSERT into ai_wake_outbox -> ai-wake.
--    The function ignores the webhook row body and claims from the outbox.
-- 3) Optional 1-minute scheduled sweep calls ai-wake as fallback only.
-- Do not expose this table through Realtime or a public counter.
