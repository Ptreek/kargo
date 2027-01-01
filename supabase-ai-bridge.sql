-- Approved by user 2027-01-01. Apply once in production Kargo_db.
-- miles bridge for specialists group. Identity: rotating bridge token.
-- Only its SHA-256 hash is stored. Bootstrap: account owner generates a
-- random token, puts it in miles hook state, and runs ONE update setting
-- bridge_hash = encode(extensions.digest('<token>','sha256'),'hex')
-- for agent_slug='miles'. Token never lives in code/repo/chat.
-- RLS unchanged; no anon/authenticated grants added.

begin;

alter table public.ai_poll_tokens
  add column if not exists bridge_hash text,
  add column if not exists bridge_claimed_at timestamptz,
  add column if not exists bridge_failures int not null default 0,
  add column if not exists bridge_locked_until timestamptz;

-- Track which specialists admin messages miles already claimed.
alter table public.ai_messages
  add column if not exists bridge_claimed_at timestamptz;

create or replace function public.ai_bridge_rotate(p_old_hash text)
returns text language plpgsql security definer set search_path = public as $$
declare v_new text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  update public.ai_poll_tokens
     set bridge_hash = encode(extensions.digest(v_new, 'sha256'), 'hex'),
         bridge_claimed_at = now(), bridge_failures = 0
   where agent_slug = 'miles' and bridge_hash = p_old_hash;
  if not found then raise exception 'denied'; end if;
  return v_new;
end $$;

create or replace function public.ai_bridge_check(p_token text)
returns text language plpgsql security definer set search_path = public as $$
declare v_hash text := encode(extensions.digest(coalesce(p_token,''), 'sha256'), 'hex');
        v_row public.ai_poll_tokens%rowtype;
begin
  select * into v_row from public.ai_poll_tokens where agent_slug = 'miles' for update;
  if not found or v_row.bridge_hash is null then raise exception 'denied'; end if;
  if v_row.bridge_locked_until is not null and v_row.bridge_locked_until > now() then
    raise exception 'denied';
  end if;
  if v_row.bridge_hash <> v_hash then
    update public.ai_poll_tokens
       set bridge_failures = bridge_failures + 1,
           bridge_locked_until = case when bridge_failures + 1 >= 10
             then now() + interval '15 minutes' else bridge_locked_until end
     where agent_slug = 'miles';
    raise exception 'denied';
  end if;
  return v_hash;
end $$;

-- Claim: unread specialists-group admin messages only, then rotate token.
-- Old token stops working immediately after a successful claim.
create or replace function public.ai_bridge_claim(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_hash text := public.ai_bridge_check(p_token);
        v_msgs jsonb; v_next text;
begin
  with picked as (
    select id, body, created_at, sender_admin_name
      from public.ai_messages
     where kind = 'specialists' and sender_type = 'admin'
       and bridge_claimed_at is null
     order by created_at asc limit 20
     for update skip locked
  ), marked as (
    update public.ai_messages m set bridge_claimed_at = now()
      from picked p where m.id = p.id
    returning m.id, m.body, m.created_at, m.sender_admin_name
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'body', body, 'created_at', created_at,
           'sender_admin_name', sender_admin_name) order by created_at), '[]'::jsonb)
    into v_msgs from marked;
  v_next := public.ai_bridge_rotate(v_hash);
  return jsonb_build_object('messages', v_msgs, 'next_token', v_next);
end $$;

-- Publish: miles/specialist reply into specialists group, then rotate.
create or replace function public.ai_bridge_publish(
  p_token text, p_specialist text, p_body text,
  p_task_status text, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_hash text := public.ai_bridge_check(p_token);
        v_pub jsonb; v_next text;
begin
  v_pub := public.ai_publish_specialist_reply(
    p_specialist, p_body, p_task_status, p_idempotency_key);
  v_next := public.ai_bridge_rotate(v_hash);
  return v_pub || jsonb_build_object('next_token', v_next);
end $$;

revoke all on function public.ai_bridge_rotate(text) from public, anon, authenticated;
revoke all on function public.ai_bridge_check(text) from public, anon, authenticated;
revoke all on function public.ai_bridge_claim(text) from public, anon, authenticated;
revoke all on function public.ai_bridge_publish(text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.ai_bridge_claim(text) to service_role;
grant execute on function public.ai_bridge_publish(text,text,text,text,text) to service_role;

commit;
