-- Apply once in production Kargo_db. Specialists group: miles is the leader.
-- Specialists are supervised skills, NOT independent agents: no ai_agents
-- row, no login, no wake token. Admin messages in kind='specialists' wake
-- ONLY miles. miles publishes specialist results via service_role only.
-- No anon/public policy or grant is added; RLS stays admin-only.

begin;

alter table public.ai_messages
  add column if not exists task_status text
  check (task_status is null or task_status in
    ('assigned','working','review','approved','blocked','done'));

-- Replace kind checks to allow 'specialists' (agent_slug='miles').
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid='public.ai_messages'::regclass and contype='c'
       and pg_get_constraintdef(oid) like '%kind%'
  loop
    execute format('alter table public.ai_messages drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.ai_messages
  add constraint ai_messages_kind_check
  check (kind in ('direct','group','specialists'));
alter table public.ai_messages
  add constraint ai_messages_kind_agent_check
  check ((kind='direct' and agent_slug is not null)
      or (kind='group' and agent_slug is null)
      or (kind='specialists' and agent_slug='miles'));

-- Specialist slugs are not ai_agents rows, so sender_agent_slug cannot keep
-- its FK. Keep a strict slug pattern; writes stay RPC/service_role only.
alter table public.ai_messages
  drop constraint if exists ai_messages_sender_agent_slug_fkey;
alter table public.ai_messages
  add constraint ai_messages_sender_agent_slug_check
  check (sender_agent_slug is null
      or sender_agent_slug ~ '^[a-z0-9][a-z0-9-]{0,39}$');

-- Specialist replies: bridge-only (service_role), slug allowlist, no secrets.
create or replace function public.ai_publish_specialist_reply(
  p_specialist text, p_body text, p_task_status text, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_specialist not in ('security-auditor','evidence-collector','i18n-engineer','miles') then
    raise exception 'specialist not allowed';
  end if;
  if p_task_status is not null and p_task_status not in
     ('assigned','working','review','approved','blocked','done') then
    raise exception 'bad task status';
  end if;
  if char_length(btrim(coalesce(p_body,''))) < 1 or char_length(p_body) > 2000 then
    raise exception 'body must be 1-2000 chars';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then
    raise exception 'invalid idempotency key';
  end if;
  if p_body ~* '(sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{16,}|service_role|BEGIN [A-Z ]*PRIVATE KEY)' then
    raise exception 'secret-shaped content blocked';
  end if;
  insert into public.ai_messages
    (kind, agent_slug, sender_type, sender_agent_slug, body, task_status, idempotency_key, status)
  values ('specialists','miles','agent',p_specialist,btrim(p_body),p_task_status,
          p_idempotency_key,'answered')
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'duplicate', v_id is null);
end;
$$;
revoke all on function public.ai_publish_specialist_reply(text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.ai_publish_specialist_reply(text,text,text,text)
  to service_role;

-- ai_send_message: accept kind='specialists', delivery to miles ONLY.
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
  if p_kind not in ('direct','group','specialists') then raise exception 'invalid kind'; end if;
  if p_kind = 'specialists' then p_agent_slug := 'miles'; end if;
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'message must be 1-2000 chars'; end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then raise exception 'invalid idempotency key'; end if;
  select * into v_existing from public.ai_messages where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('id', v_existing.id, 'status', v_existing.status, 'duplicate', true);
  end if;
  if (select count(*) from public.ai_messages
      where sender_admin = v_admin and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'rate limit: 200 messages per hour';
  end if;
  if p_kind in ('direct','specialists') and not exists (select 1 from public.ai_agents where slug = p_agent_slug and enabled) then
    raise exception 'unknown or disabled agent';
  end if;
  insert into public.ai_messages(kind, agent_slug, sender_type, sender_admin, body, idempotency_key)
  values (p_kind, case when p_kind='group' then null else p_agent_slug end, 'admin', v_admin, v_body, p_idempotency_key)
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
revoke all on function public.ai_send_message(text,text,text,text) from public, anon;
grant execute on function public.ai_send_message(text,text,text,text) to authenticated;

-- Poll rotation: specialists messages wake miles ONLY, never spidy/others.
create or replace function public.ai_rotate_poll_token()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_slugs text[];
begin
  if new.sender_type <> 'admin' then return new; end if;
  if new.kind = 'specialists' then
    v_slugs := array['miles'];
  elsif new.kind = 'direct' then
    v_slugs := array[new.agent_slug];
    if new.agent_slug = 'claude' then v_slugs := array_append(v_slugs, 'venom');
    elsif new.agent_slug = 'claude-2' then v_slugs := array_append(v_slugs, 'tomy'); end if;
  else
    v_slugs := array['miles', 'claude', 'claude-2', 'venom', 'tomy'];
    if new.body ~* '(^|[^a-z0-9_])spidy([^a-z0-9_]|$)' or new.body like '%سبايدي%' then
      v_slugs := array_append(v_slugs, 'spidy');
    end if;
  end if;
  insert into public.ai_poll_tokens(agent_slug, token)
  select s, encode(extensions.gen_random_bytes(16), 'hex')::uuid
  from unnest(v_slugs) as s
  on conflict (agent_slug) do update set token = excluded.token;
  return new;
end;
$$;
revoke all on function public.ai_rotate_poll_token() from public, anon, authenticated;

commit;
