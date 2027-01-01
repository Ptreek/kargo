
-- Bridge v2: direct read/reply for every agent (miles, claude=venom, claude-2=tomy).
-- spidy excluded: no bridge row is created for spidy; it wakes only when addressed directly.
-- Identity: per-agent rotating token, SHA-256 hash only. Bootstrap per agent:
-- owner generates token locally (600 file), inserts only its hash for that slug.
-- Approvals/requests go to ai_approval_requests on the system, never WhatsApp.
begin;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;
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
-- Claim queued admin messages delivered to this agent (group + direct), with text.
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
-- Publish reply as this agent into group/direct; marks its deliveries answered.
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
-- Approval/request on the system channel (ai_approval_requests), not WhatsApp.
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
-- PostgREST must see the (re)created agent_* RPCs immediately; a stale
-- schema cache makes agent_claim return denied and agent_request 500.
notify pgrst, 'reload schema';
