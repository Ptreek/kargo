-- DRAFT ONLY: do not apply live without explicit approval from both decision-makers.
-- Kargo AI team approvals, requested through the system itself.
--
-- Rules encoded here:
-- 1) System/internal skills apply immediately (ai_apply_system_skill, admin
--    RPC, audited, no review and no approval request).
-- 2) External GitHub skills still need inspection first, then an approval
--    request in this table, approved by an admin, before install.
-- 3) Any approval an agent needs is requested here. Only the bridge
--    (service role) can create/consume requests, so an admin session cannot
--    forge an agent request and an agent cannot approve itself.
-- 4) Sensitive execution stays blocked until an admin approves, and approval
--    is single-use: the bridge must call ai_consume_approval and proceed
--    only when it returns true.

alter table public.ai_skill_installs
  drop constraint if exists ai_skill_installs_status_check;
alter table public.ai_skill_installs
  add constraint ai_skill_installs_status_check
  check (status in ('queued','checking','needs_approval','approved','installed','failed','rejected'));

create table if not exists public.ai_approval_requests (
  id uuid primary key default gen_random_uuid(),
  agent_slug text not null references public.ai_agents(slug),
  kind text not null check (kind in (
    'skill_install','publish','schema','rls','credentials','data_deletion',
    'external_tool','sensitive')),
  title text not null check (char_length(title) between 1 and 160),
  details text not null check (char_length(details) between 1 and 2000),
  risk text not null default '' check (char_length(risk) <= 1000),
  -- References only (PR number, install id, file paths). Never credentials,
  -- passwords, tokens or personal data: payload is admin-visible.
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','expired','consumed','cancelled')),
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 120),
  requested_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '72 hours',
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  consumed_at timestamptz,
  check (expires_at > requested_at),
  check ((status in ('approved','rejected','consumed') and decided_by is not null and decided_at is not null)
      or (status in ('pending','expired','cancelled')))
);
create index if not exists ai_approval_pending_idx
  on public.ai_approval_requests(status, requested_at desc);
create index if not exists ai_approval_agent_idx
  on public.ai_approval_requests(agent_slug, status, requested_at desc);

alter table public.ai_approval_requests enable row level security;
revoke all on public.ai_approval_requests from anon, authenticated;
grant select on public.ai_approval_requests to authenticated;
drop policy if exists ai_approval_admin_select on public.ai_approval_requests;
create policy ai_approval_admin_select on public.ai_approval_requests
  for select to authenticated using (public.is_admin());
-- Deliberately no INSERT/UPDATE/DELETE policies: creation/consumption are
-- bridge-only (service role), decisions go through ai_decide_approval.

-- Agent side, via the bridge worker only. Authenticated/anon cannot call it.
create or replace function public.ai_create_approval_request(
  p_agent_slug text, p_kind text, p_title text, p_details text,
  p_risk text, p_payload jsonb, p_idempotency_key text,
  p_expires_hours int default 72)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

-- Admin decision. Only a pending, unexpired request can be decided, once.
create or replace function public.ai_decide_approval(
  p_id uuid, p_decision text, p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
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

  -- External skill installs move only with the decision.
  if v_row.kind = 'skill_install' and (v_row.payload ->> 'install_id') is not null then
    update public.ai_skill_installs
       set status = case when p_decision = 'approved' then 'approved' else 'rejected' end,
           updated_at = now()
     where id = (v_row.payload ->> 'install_id')::uuid
       and agent_slug = v_row.agent_slug
       and status = 'needs_approval';
  end if;

  insert into public.ai_audit_log(actor_admin, agent_slug, action, entity_id, result, metadata)
  values (v_admin, v_row.agent_slug, 'approval-decide', p_id, p_decision,
          jsonb_build_object('kind', v_row.kind));
  return jsonb_build_object('id', v_row.id, 'status', v_row.status);
end $$;

-- Single-use gate for sensitive execution, bridge only. Returns true exactly
-- once, for the same agent+kind, while approved and unexpired.
create or replace function public.ai_consume_approval(
  p_id uuid, p_agent_slug text, p_kind text)
returns boolean language plpgsql security definer set search_path = public as $$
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
end $$;

-- Status the requesting agent can see through the bridge.
create or replace function public.ai_approval_status(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_row public.ai_approval_requests%rowtype;
begin
  select * into v_row from public.ai_approval_requests where id = p_id;
  if not found then return jsonb_build_object('found', false); end if;
  return jsonb_build_object('found', true, 'id', v_row.id,
    'agent_slug', v_row.agent_slug, 'kind', v_row.kind,
    'status', case when v_row.status = 'pending' and v_row.expires_at <= now()
                   then 'expired' else v_row.status end,
    'expires_at', v_row.expires_at, 'decision_note', v_row.decision_note);
end $$;

-- System/internal skill: applies immediately, no review, no approval row.
-- External skills are refused here; they must use the GitHub install flow.
create or replace function public.ai_apply_system_skill(
  p_slug text, p_name text, p_pinned boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid := auth.uid();
  v_name text := btrim(coalesce(p_name,''));
  v_skills jsonb; v_pinned int;
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  if char_length(v_name) not between 1 and 80 or v_name ~* '^https?://' then
    raise exception 'system skill name must be 1-80 chars, not a URL';
  end if;
  select skills into v_skills from public.ai_agents
   where slug = p_slug and enabled for update;
  if not found then raise exception 'unknown or disabled agent'; end if;

  select coalesce(jsonb_agg(s), '[]'::jsonb) into v_skills
    from jsonb_array_elements(v_skills) s
   where lower(coalesce(s ->> 'name','')) <> lower(v_name);
  v_skills := v_skills || jsonb_build_array(jsonb_build_object(
    'name', v_name, 'pinned', coalesce(p_pinned,false),
    'source', 'internal', 'status', 'applied'));
  if jsonb_array_length(v_skills) > 30 then raise exception 'max 30 skills'; end if;
  select count(*) into v_pinned from jsonb_array_elements(v_skills) s
   where coalesce((s ->> 'pinned')::boolean,false);
  if v_pinned > 3 then raise exception 'max 3 pinned skills'; end if;

  update public.ai_agents set skills = v_skills, updated_at = now() where slug = p_slug;
  insert into public.ai_audit_log(actor_admin, agent_slug, action, result, metadata)
  values (v_admin, p_slug, 'system-skill-applied', 'applied',
          jsonb_build_object('skill', v_name, 'review', 'none', 'source', 'internal'));
  return jsonb_build_object('slug', p_slug, 'skill', v_name, 'status', 'applied');
end $$;

-- Guard: an external skill can never be written as applied unless an
-- approved/consumed skill_install approval names it for that agent. This
-- closes the ai_update_agent bypass; system/legacy skills pass unchanged.
create or replace function public.ai_guard_external_skills()
returns trigger language plpgsql security definer set search_path = public as $$
declare s jsonb;
begin
  for s in select * from jsonb_array_elements(coalesce(new.skills,'[]'::jsonb)) loop
    if coalesce(s ->> 'source','system') = 'external'
       and coalesce(s ->> 'status','') = 'applied'
       and not exists (
         select 1 from public.ai_approval_requests a
          where a.agent_slug = new.slug and a.kind = 'skill_install'
            and a.status in ('approved','consumed')
            and a.payload ->> 'skill_name' = s ->> 'name') then
      raise exception 'external skill requires approved approval request';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists ai_agents_guard_external_skills on public.ai_agents;
create trigger ai_agents_guard_external_skills
  before insert or update of skills on public.ai_agents
  for each row execute function public.ai_guard_external_skills();

revoke all on function public.ai_create_approval_request(text,text,text,text,text,jsonb,text,int)
  from public, anon, authenticated;
revoke all on function public.ai_consume_approval(uuid,text,text)
  from public, anon, authenticated;
revoke all on function public.ai_approval_status(uuid)
  from public, anon, authenticated;
revoke all on function public.ai_decide_approval(uuid,text,text) from public, anon;
revoke all on function public.ai_apply_system_skill(text,text,boolean) from public, anon;
grant execute on function public.ai_create_approval_request(text,text,text,text,text,jsonb,text,int)
  to service_role;
grant execute on function public.ai_consume_approval(uuid,text,text) to service_role;
grant execute on function public.ai_approval_status(uuid) to service_role;
grant execute on function public.ai_decide_approval(uuid,text,text) to authenticated;
grant execute on function public.ai_apply_system_skill(text,text,boolean) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname='supabase_realtime' and schemaname='public'
                   and tablename='ai_approval_requests') then
    alter publication supabase_realtime add table public.ai_approval_requests;
  end if;
end $$;
