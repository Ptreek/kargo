-- Kargo AI agents channel bridge. Approved by both sides 2026-12-31.
-- Admin-only via public.is_admin() (profiles.role='admin'). No person names,
-- no secrets. Agent replies can only be written by the service-role bridge
-- worker: authenticated admins have SELECT only and no direct writes, so an
-- admin session cannot impersonate an agent.

create table if not exists public.ai_agents (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  display_name text not null check (char_length(display_name) between 1 and 60),
  runtime text not null default 'Muse',
  role text not null default 'الدور يتحدد',
  skills jsonb not null default '[]'::jsonb check (jsonb_typeof(skills)='array'),
  apis text[] not null default '{}',
  permission text not null default 'draft' check (permission in ('read','draft','execute')),
  daily_cap int not null default 200 check (daily_cap between 1 and 200),
  status text not null default 'مستني',
  tasks text not null default '',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct','group')),
  agent_slug text references public.ai_agents(slug),
  sender_type text not null check (sender_type in ('admin','agent')),
  sender_admin uuid references public.profiles(id),
  sender_agent_slug text references public.ai_agents(slug),
  body text not null check (char_length(body) between 1 and 2000),
  status text not null default 'queued' check (status in ('queued','delivered','answered','failed')),
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 100),
  created_at timestamptz not null default now(),
  check ((sender_type='admin' and sender_admin is not null and sender_agent_slug is null)
      or (sender_type='agent' and sender_agent_slug is not null and sender_admin is null)),
  check ((kind='direct' and agent_slug is not null) or (kind='group' and agent_slug is null))
);
create index if not exists ai_messages_created_idx on public.ai_messages(created_at desc);
create index if not exists ai_messages_admin_rate_idx on public.ai_messages(sender_admin, created_at desc);

create table if not exists public.ai_message_deliveries (
  message_id uuid not null references public.ai_messages(id) on delete cascade,
  agent_slug text not null references public.ai_agents(slug),
  status text not null default 'queued' check (status in ('queued','delivered','answered','failed')),
  failure_reason text,
  delivered_at timestamptz,
  answered_at timestamptz,
  primary key (message_id, agent_slug)
);

create table if not exists public.ai_usage_daily (
  agent_slug text not null references public.ai_agents(slug),
  day date not null,
  used int not null default 0 check (used >= 0),
  primary key (agent_slug, day)
);

create table if not exists public.ai_audit_log (
  id bigint generated always as identity primary key,
  actor_admin uuid references public.profiles(id),
  agent_slug text,
  action text not null,
  entity_id uuid,
  result text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.ai_agents enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_message_deliveries enable row level security;
alter table public.ai_usage_daily enable row level security;
alter table public.ai_audit_log enable row level security;

revoke all on public.ai_agents, public.ai_messages, public.ai_message_deliveries,
  public.ai_usage_daily, public.ai_audit_log from anon, authenticated;
grant select on public.ai_agents, public.ai_messages, public.ai_message_deliveries,
  public.ai_usage_daily, public.ai_audit_log to authenticated;

drop policy if exists ai_agents_admin_select on public.ai_agents;
create policy ai_agents_admin_select on public.ai_agents for select to authenticated using (public.is_admin());
drop policy if exists ai_messages_admin_select on public.ai_messages;
create policy ai_messages_admin_select on public.ai_messages for select to authenticated using (public.is_admin());
drop policy if exists ai_deliveries_admin_select on public.ai_message_deliveries;
create policy ai_deliveries_admin_select on public.ai_message_deliveries for select to authenticated using (public.is_admin());
drop policy if exists ai_usage_admin_select on public.ai_usage_daily;
create policy ai_usage_admin_select on public.ai_usage_daily for select to authenticated using (public.is_admin());
drop policy if exists ai_audit_admin_select on public.ai_audit_log;
create policy ai_audit_admin_select on public.ai_audit_log for select to authenticated using (public.is_admin());
-- Deliberately no INSERT/UPDATE/DELETE policies: all writes go through the
-- admin-checked RPCs below, or the service-role bridge for agent replies.

insert into public.ai_agents(slug,display_name,role,skills,apis,permission,daily_cap,status,tasks) values
 ('spidy','spidy','المنسق العام','[{"name":"تنسيق","pinned":true},{"name":"تطوير Kargo","pinned":true},{"name":"ذاكرة وقرارات","pinned":false}]','{GitHub,Supabase,Gmail,Facebook}','draft',200,'شغال','توزيع الشغل وعرض القرارات'),
 ('miles','miles','المراجع','[{"name":"مراجعة","pinned":true},{"name":"جاهزية إطلاق","pinned":false},{"name":"براند","pinned":false}]','{"Muse relay"}','draft',200,'مستني مراجعة','مراجعة قبل أي تنفيذ أو نشر'),
 ('claude','Muse','وكيل شبكة — الدور يتحدد','[{"name":"تطوير Kargo","pinned":false}]','{"Muse relay"}','read',200,'مستني تحديد دور','يشتغل مع الفريق بعد تحديد الدور'),
 ('claude-2','Muse 2','وكيل شبكة جديد — الدور يتحدد','[{"name":"تطوير Kargo","pinned":false}]','{"Muse relay"}','read',200,'جديد — مستني تحديد دور','يشتغل مع الفريق بعد تحديد الدور')
on conflict (slug) do nothing;

create or replace function public.ai_send_message(p_kind text, p_agent_slug text, p_body text, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid := auth.uid();
  v_body text := btrim(coalesce(p_body,''));
  v_existing public.ai_messages%rowtype;
  v_msg public.ai_messages%rowtype;
  v_agent record;
  v_day date := (now() at time zone 'Africa/Cairo')::date;
  v_used int;
  v_queued int := 0;
  v_deliveries jsonb := '[]'::jsonb;
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  if p_kind not in ('direct','group') then raise exception 'invalid kind'; end if;
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'message must be 1-2000 chars'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then raise exception 'invalid idempotency key'; end if;

  select * into v_existing from public.ai_messages where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('id', v_existing.id, 'status', v_existing.status, 'duplicate', true);
  end if;

  -- Rate limit: 200 admin messages per hour.
  if (select count(*) from public.ai_messages
      where sender_admin = v_admin and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'rate limit: 200 messages per hour';
  end if;

  if p_kind = 'direct' and not exists (select 1 from public.ai_agents where slug = p_agent_slug and enabled) then
    raise exception 'unknown or disabled agent';
  end if;

  insert into public.ai_messages(kind, agent_slug, sender_type, sender_admin, body, idempotency_key)
  values (p_kind, case when p_kind='direct' then p_agent_slug end, 'admin', v_admin, v_body, p_idempotency_key)
  returning * into v_msg;

  for v_agent in
    select * from public.ai_agents
    where enabled and (p_kind = 'group' or slug = p_agent_slug)
    order by slug
  loop
    insert into public.ai_usage_daily(agent_slug, day, used) values (v_agent.slug, v_day, 0)
    on conflict (agent_slug, day) do nothing;
    select used into v_used from public.ai_usage_daily
      where agent_slug = v_agent.slug and day = v_day for update;
    if v_used >= v_agent.daily_cap then
      insert into public.ai_message_deliveries(message_id, agent_slug, status, failure_reason)
      values (v_msg.id, v_agent.slug, 'failed', 'daily cap reached');
      v_deliveries := v_deliveries || jsonb_build_object('agent', v_agent.slug, 'status', 'failed', 'reason', 'daily cap reached');
    else
      update public.ai_usage_daily set used = used + 1
        where agent_slug = v_agent.slug and day = v_day;
      insert into public.ai_message_deliveries(message_id, agent_slug, status)
      values (v_msg.id, v_agent.slug, 'queued');
      v_queued := v_queued + 1;
      v_deliveries := v_deliveries || jsonb_build_object('agent', v_agent.slug, 'status', 'queued');
    end if;
  end loop;

  if v_queued = 0 then
    update public.ai_messages set status = 'failed' where id = v_msg.id;
  end if;

  insert into public.ai_audit_log(actor_admin, agent_slug, action, entity_id, result, metadata)
  values (v_admin, p_agent_slug, 'message-queued', v_msg.id,
          case when v_queued > 0 then 'queued' else 'failed' end,
          jsonb_build_object('kind', p_kind, 'body_chars', char_length(v_body), 'queued_for', v_queued));

  return jsonb_build_object('id', v_msg.id, 'status', case when v_queued > 0 then 'queued' else 'failed' end,
                            'duplicate', false, 'deliveries', v_deliveries);
end $$;

create or replace function public.ai_update_agent(p_slug text, p_role text, p_skills jsonb, p_apis text[], p_permission text, p_daily_cap int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_admin uuid := auth.uid(); v_pinned int;
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  if p_permission not in ('read','draft','execute') then raise exception 'invalid permission'; end if;
  if p_daily_cap not between 1 and 200 then raise exception 'daily cap must be 1-200'; end if;
  if jsonb_typeof(p_skills) <> 'array' or jsonb_array_length(p_skills) > 30 then raise exception 'invalid skills'; end if;
  select count(*) into v_pinned from jsonb_array_elements(p_skills) s where coalesce((s->>'pinned')::boolean,false);
  if v_pinned > 3 then raise exception 'max 3 pinned skills'; end if;
  update public.ai_agents set role = left(coalesce(p_role,role),200), skills = p_skills,
    apis = coalesce(p_apis,'{}'), permission = p_permission, daily_cap = p_daily_cap, updated_at = now()
  where slug = p_slug;
  if not found then raise exception 'unknown agent'; end if;
  -- 'execute' is a stored label only: this channel has no execution path, and
  -- sensitive actions still need explicit approval outside the channel.
  insert into public.ai_audit_log(actor_admin, agent_slug, action, result, metadata)
  values (v_admin, p_slug, 'agent-edit', 'ok',
          jsonb_build_object('permission', p_permission, 'daily_cap', p_daily_cap, 'pinned', v_pinned));
  return jsonb_build_object('slug', p_slug, 'ok', true);
end $$;

create or replace function public.ai_add_agent(p_display_name text, p_role text, p_skills jsonb, p_apis text[], p_daily_cap int, p_tasks text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_admin uuid := auth.uid(); v_slug text;
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  v_slug := regexp_replace(lower(btrim(coalesce(p_display_name,''))), '[^a-z0-9]+', '-', 'g');
  v_slug := btrim(v_slug, '-');
  if v_slug = '' then v_slug := 'agent-' || substr(md5(random()::text), 1, 8); end if;
  if exists (select 1 from public.ai_agents where slug = v_slug) then
    v_slug := v_slug || '-' || substr(md5(random()::text), 1, 4);
  end if;
  insert into public.ai_agents(slug, display_name, role, skills, apis, permission, daily_cap, status, tasks)
  values (v_slug, left(btrim(p_display_name),60), left(coalesce(p_role,'الدور يتحدد'),200),
          case when jsonb_typeof(p_skills)='array' then p_skills else '[]'::jsonb end,
          coalesce(p_apis,'{}'), 'draft', least(greatest(coalesce(p_daily_cap,200),1),200),
          'مستني الإضافة', left(coalesce(p_tasks,''),300));
  insert into public.ai_audit_log(actor_admin, agent_slug, action, result)
  values (v_admin, v_slug, 'agent-add', 'ok');
  return jsonb_build_object('slug', v_slug, 'ok', true);
end $$;

-- Retention: messages older than 90 days can be purged by an admin; audited.
create or replace function public.ai_purge_old_messages()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_admin uuid := auth.uid(); v_deleted int;
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  delete from public.ai_messages where created_at < now() - interval '90 days';
  get diagnostics v_deleted = row_count;
  insert into public.ai_audit_log(actor_admin, action, result, metadata)
  values (v_admin, 'purge-90d', 'ok', jsonb_build_object('deleted', v_deleted));
  return jsonb_build_object('deleted', v_deleted);
end $$;

revoke all on function public.ai_send_message(text,text,text,text) from public, anon;
revoke all on function public.ai_update_agent(text,text,jsonb,text[],text,int) from public, anon;
revoke all on function public.ai_add_agent(text,text,jsonb,text[],int,text) from public, anon;
revoke all on function public.ai_purge_old_messages() from public, anon;
grant execute on function public.ai_send_message(text,text,text,text) to authenticated;
grant execute on function public.ai_update_agent(text,text,jsonb,text[],text,int) to authenticated;
grant execute on function public.ai_add_agent(text,text,jsonb,text[],int,text) to authenticated;
grant execute on function public.ai_purge_old_messages() to authenticated;

-- Realtime for the admin page; RLS still applies to subscribers.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='ai_messages') then
    alter publication supabase_realtime add table public.ai_messages;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='ai_message_deliveries') then
    alter publication supabase_realtime add table public.ai_message_deliveries;
  end if;
end $$;

-- Skill installs from a GitHub repo link (admin pastes URL, named agent
-- downloads + inspects + installs itself). Draft: apply only after explicit
-- approval from both sides. No repo code is executed by this schema; the
-- bridge/agent reports status back through the service role only.
create table if not exists public.ai_skill_installs (
  id uuid primary key default gen_random_uuid(),
  agent_slug text not null references public.ai_agents(slug),
  repo_url text not null check (repo_url ~ '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(/tree/[A-Za-z0-9_./-]+)?/?$'),
  status text not null default 'queued'
    check (status in ('queued','checking','needs_approval','approved','installed','failed','rejected')),
  skill_name text,
  commit_sha text check (commit_sha is null or commit_sha ~ '^[0-9a-f]{7,64}$'),
  note text check (note is null or length(note) <= 500),
  requested_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One open install per agent+repo; re-requesting returns the open row.
create unique index if not exists ai_skill_installs_open_uniq
  on public.ai_skill_installs(agent_slug, repo_url)
  where status in ('queued','checking','needs_approval');

alter table public.ai_skill_installs enable row level security;
revoke all on public.ai_skill_installs from anon, authenticated;
grant select on public.ai_skill_installs to authenticated;
drop policy if exists ai_skill_installs_admin_select on public.ai_skill_installs;
create policy ai_skill_installs_admin_select on public.ai_skill_installs
  for select to authenticated using (public.is_admin());
-- No direct INSERT/UPDATE/DELETE policies: admin requests go through the RPC
-- below; status transitions are written only by the bridge (service role),
-- so an admin session cannot fake an "installed" skill.

create or replace function public.ai_request_skill_install(p_agent_slug text, p_repo_url text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_admin uuid := auth.uid(); v_row public.ai_skill_installs; v_today int;
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  if not exists (select 1 from public.ai_agents where slug = p_agent_slug and enabled) then
    raise exception 'unknown agent';
  end if;
  if p_repo_url is null or p_repo_url !~ '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(/tree/[A-Za-z0-9_./-]+)?/?$' then
    raise exception 'github repo url only';
  end if;
  select count(*) into v_today from public.ai_skill_installs
   where requested_by = v_admin and created_at > now() - interval '1 day';
  if v_today >= 10 then raise exception 'rate limit: 10 skill installs per day'; end if;
  insert into public.ai_skill_installs(agent_slug, repo_url, requested_by)
  values (p_agent_slug, rtrim(p_repo_url, '/'), v_admin)
  on conflict (agent_slug, repo_url) where status in ('queued','checking','needs_approval')
  do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.ai_skill_installs
     where agent_slug = p_agent_slug and repo_url = rtrim(p_repo_url, '/')
       and status in ('queued','checking','needs_approval');
  else
    insert into public.ai_audit_log(actor_admin, agent_slug, action, entity_id, result, metadata)
    values (v_admin, p_agent_slug, 'skill-install-request', v_row.id, 'queued',
            jsonb_build_object('repo_url', v_row.repo_url));
  end if;
  return jsonb_build_object('id', v_row.id, 'status', v_row.status);
end $$;

revoke all on function public.ai_request_skill_install(text,text) from public, anon;
grant execute on function public.ai_request_skill_install(text,text) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='ai_skill_installs') then
    alter publication supabase_realtime add table public.ai_skill_installs;
  end if;
end $$;

-- Approved skills policy (2026-12-31): internal system-written skills apply
-- automatically (ai_update_agent, audited, no review step). External GitHub
-- skills stay inspection + explicit per-skill approval: the agent reports
-- 'needs_approval' (service role only), then an admin decides from the
-- system UI through this RPC; every decision is audited. Approving only
-- moves the row to 'approved' for the bridge/agent to install; no repo code
-- is executed by this schema, and admins cannot fake 'installed'.
alter table public.ai_skill_installs drop constraint if exists ai_skill_installs_status_check;
alter table public.ai_skill_installs add constraint ai_skill_installs_status_check
  check (status in ('queued','checking','needs_approval','approved','installed','failed','rejected'));

create or replace function public.ai_decide_skill_install(p_id uuid, p_decision text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_admin uuid := auth.uid(); v_row public.ai_skill_installs;
begin
  if v_admin is null or not public.is_admin() then raise exception 'admin only'; end if;
  if p_decision not in ('approve','reject') then raise exception 'invalid decision'; end if;
  update public.ai_skill_installs
     set status = case when p_decision='approve' then 'approved' else 'rejected' end,
         updated_at = now()
   where id = p_id and status = 'needs_approval'
   returning * into v_row;
  if v_row.id is null then raise exception 'not awaiting approval'; end if;
  insert into public.ai_audit_log(actor_admin, agent_slug, action, entity_id, result, metadata)
  values (v_admin, v_row.agent_slug, 'skill-install-decision', v_row.id, v_row.status,
          jsonb_build_object('repo_url', v_row.repo_url, 'skill_name', v_row.skill_name,
                             'commit_sha', v_row.commit_sha));
  return jsonb_build_object('id', v_row.id, 'status', v_row.status);
end $$;

revoke all on function public.ai_decide_skill_install(uuid,text) from public, anon;
grant execute on function public.ai_decide_skill_install(uuid,text) to authenticated;
