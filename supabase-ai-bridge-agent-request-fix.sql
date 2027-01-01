-- Standalone activation fix for agent-request request_failed (2027-01-01).
-- Run ONCE in Supabase Kargo_db SQL Editor, then redeploy ai-bridge
-- (index.ts + bridge.mjs from main, JWT verification OFF, no new secrets).
-- SELF-CONTAINED: production was missing public.ai_approval_requests (and
-- ai_create_approval_request), so activation died with
-- "relation ... does not exist". This file now creates every missing
-- prerequisite itself, idempotently, before recreating the agent_* RPCs:
-- ai_agents seed rows, ai_poll_tokens + bridge columns, ai_audit_log,
-- ai_approval_requests + indexes/RLS/policy/realtime, and the approval
-- create/decide/consume/status RPCs. Safe to re-run.
begin;
-- Production activation died with: schema "private" does not exist
-- (existing helpers/policies reference it). Create it first, locked down.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;
-- ===== Prerequisites (created if missing) =====
create table if not exists public.ai_agents (
  slug text primary key,
  display_name text not null default '',
  enabled boolean not null default true,
  skills jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.ai_agents add column if not exists display_name text not null default '';
alter table public.ai_agents add column if not exists enabled boolean not null default true;
insert into public.ai_agents(slug,display_name) values
  ('miles','miles'),('claude','venom'),('claude-2','tomy')
on conflict (slug) do nothing;
create table if not exists public.ai_poll_tokens (
  agent_slug text primary key,
  token uuid not null default gen_random_uuid()
);
alter table public.ai_poll_tokens add column if not exists token uuid not null default gen_random_uuid();
alter table public.ai_poll_tokens add column if not exists bridge_hash text;
alter table public.ai_poll_tokens add column if not exists bridge_failures int not null default 0;
alter table public.ai_poll_tokens add column if not exists bridge_locked_until timestamptz;
alter table public.ai_poll_tokens add column if not exists bridge_claimed_at timestamptz;
alter table public.ai_poll_tokens enable row level security;
revoke all on public.ai_poll_tokens from public, anon, authenticated;
grant all on public.ai_poll_tokens to service_role;
insert into public.ai_poll_tokens(agent_slug) values ('miles'),('claude'),('claude-2')
on conflict (agent_slug) do nothing;
create table if not exists public.ai_audit_log (
  id bigint generated always as identity primary key,
  actor_admin uuid,
  agent_slug text,
  action text not null default '',
  entity_id uuid,
  result text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.ai_audit_log add column if not exists actor_admin uuid;
alter table public.ai_audit_log add column if not exists agent_slug text;
alter table public.ai_audit_log add column if not exists action text not null default '';
alter table public.ai_audit_log add column if not exists entity_id uuid;
alter table public.ai_audit_log add column if not exists result text not null default '';
alter table public.ai_audit_log add column if not exists metadata jsonb not null default '{}'::jsonb;
alter table public.ai_audit_log enable row level security;
revoke all on public.ai_audit_log from anon, authenticated;
grant all on public.ai_audit_log to service_role;
-- The missing relation that broke activation. No FKs here so creation can
-- never fail on a missing referenced table; agent existence is checked in
-- ai_create_approval_request and decided_by is written only by the
-- admin-checked ai_decide_approval.
create table if not exists public.ai_approval_requests (
  id uuid primary key default gen_random_uuid(),
  agent_slug text not null,
  kind text not null check (kind in (
    'skill_install','publish','schema','rls','credentials','data_deletion',
    'external_tool','sensitive')),
  title text not null check (char_length(title) between 1 and 160),
  details text not null check (char_length(details) between 1 and 2000),
  risk text not null default '' check (char_length(risk) <= 1000),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','expired','consumed','cancelled')),
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 120),
  requested_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '72 hours',
  decided_by uuid,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  consumed_at timestamptz,
  check (expires_at > requested_at),
  check ((status in ('approved','rejected','consumed') and decided_by is not null and decided_at is not null)
      or (status in ('pending','expired','cancelled')))
);
alter table public.ai_approval_requests add column if not exists risk text not null default '';
alter table public.ai_approval_requests add column if not exists payload jsonb not null default '{}'::jsonb;
alter table public.ai_approval_requests add column if not exists decided_by uuid;
alter table public.ai_approval_requests add column if not exists decided_at timestamptz;
alter table public.ai_approval_requests add column if not exists decision_note text;
alter table public.ai_approval_requests add column if not exists consumed_at timestamptz;
create unique index if not exists ai_approval_idempotency_uniq
  on public.ai_approval_requests(idempotency_key);
create index if not exists ai_approval_pending_idx
  on public.ai_approval_requests(status, requested_at desc);
create index if not exists ai_approval_agent_idx
  on public.ai_approval_requests(agent_slug, status, requested_at desc);
alter table public.ai_approval_requests enable row level security;
revoke all on public.ai_approval_requests from anon, authenticated;
grant select on public.ai_approval_requests to authenticated;
grant all on public.ai_approval_requests to service_role;
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
             where n.nspname='public' and p.proname='is_admin') then
    execute 'drop policy if exists ai_approval_admin_select on public.ai_approval_requests';
    execute 'create policy ai_approval_admin_select on public.ai_approval_requests'
      || ' for select to authenticated using (public.is_admin())';
  end if;
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname='supabase_realtime' and schemaname='public'
                       and tablename='ai_approval_requests') then
    alter publication supabase_realtime add table public.ai_approval_requests;
  end if;
  if to_regclass('public.ai_messages') is not null then
    execute 'alter table public.ai_messages add column if not exists sender_admin_name text';
  end if;
end $$;
-- ===== Approval RPCs (bridge-only create/consume/status, admin decide) =====
create or replace function public.ai_create_approval_request(
  p_agent_slug text, p_kind text, p_title text, p_details text,
  p_risk text, p_payload jsonb, p_idempotency_key text,
  p_expires_hours int default 72)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare v_existing public.ai_approval_requests%rowtype; v_row public.ai_approval_requests%rowtype;
begin
  if not exists (select 1 from public.ai_agents where slug = p_agent_slug and enabled) then
    raise exception 'unknown or disabled agent';
  end if;
  if p_kind not in ('skill_install','publish','schema','rls','credentials','data_deletion','external_tool','sensitive') then
    raise exception 'invalid approval kind';
  end if;
  if char_length(btrim(coalesce(p_title,''))) not between 1 and 160
     or char_length(btrim(coalesce(p_details,''))) not between 1 and 2000
     or char_length(coalesce(p_risk,'')) > 1000 then
    raise exception 'invalid approval text';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object'
     or char_length(p_payload::text) > 4000 then
    raise exception 'invalid approval payload';
  end if;
  if exists (select 1 from jsonb_object_keys(p_payload) k
             where k ~* '(secret|password|token|api[_-]?key|credential)') then
    raise exception 'secrets must not be stored in approval payload';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 120 then
    raise exception 'invalid idempotency key';
  end if;
  if coalesce(p_expires_hours,72) not between 1 and 168 then
    raise exception 'expiry must be 1-168 hours';
  end if;
  select * into v_existing from public.ai_approval_requests
   where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.agent_slug <> p_agent_slug or v_existing.kind <> p_kind then
      raise exception 'idempotency key already used for another request';
    end if;
    return jsonb_build_object('id', v_existing.id, 'status', v_existing.status, 'duplicate', true);
  end if;
  if (select count(*) from public.ai_approval_requests
       where agent_slug = p_agent_slug and status = 'pending') >= 10 then
    raise exception 'rate limit: 10 pending approvals per agent';
  end if;
  if (select count(*) from public.ai_approval_requests
       where agent_slug = p_agent_slug and requested_at > now() - interval '1 day') >= 20 then
    raise exception 'rate limit: 20 approval requests per day per agent';
  end if;
  insert into public.ai_approval_requests(
    agent_slug, kind, title, details, risk, payload, idempotency_key, expires_at)
  values (p_agent_slug, p_kind, btrim(p_title), btrim(p_details),
          coalesce(p_risk,''), p_payload, p_idempotency_key,
          now() + make_interval(hours => coalesce(p_expires_hours,72)))
  returning * into v_row;
  insert into public.ai_audit_log(agent_slug, action, entity_id, result, metadata)
  values (p_agent_slug, 'approval-requested', v_row.id, 'pending',
          jsonb_build_object('kind', p_kind));
  return jsonb_build_object('id', v_row.id, 'status', v_row.status, 'duplicate', false);
end $fn$;
create or replace function public.ai_decide_approval(
  p_id uuid, p_decision text, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare v_admin uuid := auth.uid(); v_row public.ai_approval_requests%rowtype;
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'invalid decision'; end if;
  if char_length(coalesce(p_note,'')) > 500 then raise exception 'decision note too long'; end if;
  select * into v_row from public.ai_approval_requests where id = p_id for update;
  if not found then raise exception 'unknown approval request'; end if;
  if v_row.status <> 'pending' then
    raise exception 'approval already decided: %', v_row.status;
  end if;
  if v_row.expires_at <= now() then
    update public.ai_approval_requests set status = 'expired' where id = p_id;
    insert into public.ai_audit_log(actor_admin, agent_slug, action, entity_id, result)
    values (v_admin, v_row.agent_slug, 'approval-decide', p_id, 'expired');
    raise exception 'approval request expired';
  end if;
  update public.ai_approval_requests
     set status = p_decision, decided_by = v_admin, decided_at = now(),
         decision_note = nullif(btrim(coalesce(p_note,'')),'')
   where id = p_id returning * into v_row;
  if v_row.kind = 'skill_install' and (v_row.payload ->> 'install_id') is not null
     and to_regclass('public.ai_skill_installs') is not null then
    execute 'update public.ai_skill_installs'
      || ' set status = case when $1 = ''approved'' then ''approved'' else ''rejected'' end,'
      || ' updated_at = now() where id = $2::uuid and agent_slug = $3'
      || ' and status = ''needs_approval'''
      using p_decision, v_row.payload ->> 'install_id', v_row.agent_slug;
  end if;
  insert into public.ai_audit_log(actor_admin, agent_slug, action, entity_id, result, metadata)
  values (v_admin, v_row.agent_slug, 'approval-decide', p_id, p_decision,
          jsonb_build_object('kind', v_row.kind));
  return jsonb_build_object('id', v_row.id, 'status', v_row.status);
end $fn$;
create or replace function public.ai_consume_approval(
  p_id uuid, p_agent_slug text, p_kind text)
returns boolean language plpgsql security definer set search_path = public as $fn$
declare v_id uuid;
begin
  update public.ai_approval_requests
     set status = 'consumed', consumed_at = now()
   where id = p_id and agent_slug = p_agent_slug and kind = p_kind
     and status = 'approved' and expires_at > now()
  returning id into v_id;
  if v_id is null then return false; end if;
  insert into public.ai_audit_log(agent_slug, action, entity_id, result, metadata)
  values (p_agent_slug, 'approval-consumed', p_id, 'consumed',
          jsonb_build_object('kind', p_kind));
  return true;
end $fn$;
create or replace function public.ai_approval_status(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare v_row public.ai_approval_requests%rowtype;
begin
  select * into v_row from public.ai_approval_requests where id = p_id;
  if not found then return jsonb_build_object('found', false); end if;
  return jsonb_build_object('found', true, 'id', v_row.id,
    'agent_slug', v_row.agent_slug, 'kind', v_row.kind,
    'status', case when v_row.status = 'pending' and v_row.expires_at <= now()
                   then 'expired' else v_row.status end,
    'expires_at', v_row.expires_at, 'decision_note', v_row.decision_note);
end $fn$;
revoke all on function public.ai_create_approval_request(text,text,text,text,text,jsonb,text,int)
  from public, anon, authenticated;
revoke all on function public.ai_consume_approval(uuid,text,text)
  from public, anon, authenticated;
revoke all on function public.ai_approval_status(uuid)
  from public, anon, authenticated;
revoke all on function public.ai_decide_approval(uuid,text,text) from public, anon;
grant execute on function public.ai_create_approval_request(text,text,text,text,text,jsonb,text,int)
  to service_role;
grant execute on function public.ai_consume_approval(uuid,text,text) to service_role;
grant execute on function public.ai_approval_status(uuid) to service_role;
grant execute on function public.ai_decide_approval(uuid,text,text) to authenticated;
-- ===== Bridge agent_* RPCs =====
create or replace function public.ai_bridge_agent_check(p_agent text, p_token text)
returns text language plpgsql security definer set search_path=public as $$
declare v_hash text:=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex');
 v_row public.ai_poll_tokens%rowtype;
begin
 if p_agent not in ('miles','claude','claude-2') then raise exception 'denied'; end if;
 select * into v_row from public.ai_poll_tokens where agent_slug=p_agent for update;
 if not found or v_row.bridge_hash is null then raise exception 'denied'; end if;
 if v_row.bridge_locked_until is not null and v_row.bridge_locked_until>now() then raise exception 'denied'; end if;
 if v_row.bridge_hash<>v_hash then
  update public.ai_poll_tokens set bridge_failures=bridge_failures+1,
   bridge_locked_until=case when bridge_failures+1>=10 then now()+interval '15 minutes' else bridge_locked_until end
  where agent_slug=p_agent;
  raise exception 'denied';
 end if;
 return v_hash;
end $$;
create or replace function public.ai_bridge_agent_rotate(p_agent text, p_old_hash text)
returns text language plpgsql security definer set search_path=public as $$
declare v_new text:=encode(extensions.gen_random_bytes(32),'hex');
begin
 update public.ai_poll_tokens set bridge_hash=encode(extensions.digest(v_new,'sha256'),'hex'),
  bridge_claimed_at=now(), bridge_failures=0
 where agent_slug=p_agent and bridge_hash=p_old_hash;
 if not found then raise exception 'denied'; end if;
 return v_new;
end $$;
create or replace function public.ai_bridge_agent_claim(p_agent text, p_token text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_hash text:=public.ai_bridge_agent_check(p_agent,p_token); v_msgs jsonb; v_next text;
begin
 with picked as (
  select m.id,m.kind,m.body,m.created_at,m.sender_admin_name
  from public.ai_messages m
  join public.ai_message_deliveries d on d.message_id=m.id and d.agent_slug=p_agent
  where m.sender_type='admin' and d.status='queued'
  order by m.created_at asc limit 20 for update of d skip locked
 ), marked as (
  update public.ai_message_deliveries d set status='delivered', delivered_at=now()
  from picked p where d.message_id=p.id and d.agent_slug=p_agent
  returning p.id,p.kind,p.body,p.created_at,p.sender_admin_name
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'body',body,
  'created_at',created_at,'sender_admin_name',sender_admin_name) order by created_at),'[]'::jsonb)
 into v_msgs from marked;
 v_next:=public.ai_bridge_agent_rotate(p_agent,v_hash);
 return jsonb_build_object('messages',v_msgs,'next_token',v_next);
end $$;
create or replace function public.ai_bridge_agent_reply(p_agent text,p_token text,p_kind text,p_body text,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_hash text:=public.ai_bridge_agent_check(p_agent,p_token); v_id uuid; v_next text; v_dup boolean:=false;
begin
 if p_kind not in ('group','direct') then raise exception 'invalid kind'; end if;
 if char_length(trim(p_body))<1 or char_length(p_body)>2000 then raise exception 'invalid body'; end if;
 insert into public.ai_messages(kind,agent_slug,sender_type,sender_agent_slug,body,status,idempotency_key)
 values(p_kind,case when p_kind='direct' then p_agent end,'agent',p_agent,trim(p_body),'answered',p_idempotency_key)
 on conflict(idempotency_key) do nothing returning id into v_id;
 if v_id is null then v_dup:=true; select id into v_id from public.ai_messages where idempotency_key=p_idempotency_key; end if;
 update public.ai_message_deliveries set status='answered',answered_at=now()
 where agent_slug=p_agent and status in ('queued','delivered');
 v_next:=public.ai_bridge_agent_rotate(p_agent,v_hash);
 return jsonb_build_object('id',v_id,'duplicate',v_dup,'next_token',v_next);
end $$;
create or replace function public.ai_bridge_agent_request(p_agent text,p_token text,p_kind text,p_title text,p_details text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_hash text:=public.ai_bridge_agent_check(p_agent,p_token); v_next text; v_kind text; v_req jsonb;
begin
 -- Go through ai_create_approval_request, the proven create contract
 -- (closed kind list, idempotency key, limits, audit). A direct insert
 -- here kept failing in production (request_failed) even after the
 -- kind/idempotency fix, so do not duplicate that insert again.
 v_kind:=case when p_kind in ('skill_install','publish','schema','rls','credentials','data_deletion','external_tool','sensitive') then p_kind else 'sensitive' end;
 if char_length(btrim(coalesce(p_title,'')))<1 or char_length(btrim(coalesce(p_details,'')))<1 then raise exception 'invalid approval text'; end if;
 v_req:=public.ai_create_approval_request(p_agent,v_kind,left(btrim(p_title),160),
  left(btrim(p_details),2000),'',jsonb_build_object('via','bridge-v2'),
  'bridge-'||gen_random_uuid()::text,72);
 v_next:=public.ai_bridge_agent_rotate(p_agent,v_hash);
 return jsonb_build_object('id',v_req->'id','status',coalesce(v_req->>'status','pending'),'kind',v_kind,'next_token',v_next);
end $$;
revoke all on function public.ai_bridge_agent_check(text,text) from public,anon,authenticated;
revoke all on function public.ai_bridge_agent_rotate(text,text) from public,anon,authenticated;
revoke all on function public.ai_bridge_agent_claim(text,text) from public,anon,authenticated;
revoke all on function public.ai_bridge_agent_reply(text,text,text,text,text) from public,anon,authenticated;
revoke all on function public.ai_bridge_agent_request(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.ai_bridge_agent_claim(text,text) to service_role;
grant execute on function public.ai_bridge_agent_reply(text,text,text,text,text) to service_role;
grant execute on function public.ai_bridge_agent_request(text,text,text,text,text) to service_role;
commit;
notify pgrst, 'reload schema';
