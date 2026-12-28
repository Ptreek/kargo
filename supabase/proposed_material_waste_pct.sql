-- Per-material normal waste % auto-deducted with every order's consumption.
-- PROPOSED ONLY: apply live only after Youssef's explicit approval.
alter table public.cafe_stock
  add column if not exists waste_pct numeric not null default 0
  check (waste_pct >= 0 and waste_pct <= 100);
alter table public.waste_logs
  add column if not exists auto_key text unique;

create or replace function public.apply_consumption(p_cafe uuid, p_day date, p_used jsonb)
 returns integer language plpgsql security definer set search_path to 'public'
as $function$
declare
  line record; old_q numeric; old_applied numeric; old_waste numeric;
  pct numeric; waste_qty numeric; desired numeric; delta numeric;
  stock numeric; actual numeric; return_amt numeric; new_applied numeric;
  mat_name text; mat_cost numeric; n integer := 0;
begin
  if not exists (select 1 from profiles where id = p_cafe and role = 'cafe') then
    raise exception 'cafe not found';
  end if;
  if jsonb_typeof(p_used) <> 'array' then raise exception 'invalid usage payload'; end if;
  if exists (select 1 from jsonb_array_elements(p_used) e
             where coalesce(e->>'material_id','') !~ '^[0-9a-fA-F-]{36}$'
                or coalesce(e->>'quantity','') !~ '^[0-9]+(\.[0-9]+)?$') then
    raise exception 'invalid usage payload';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_cafe::text || ':' || p_day::text));
  for line in
    select (e->>'material_id')::uuid as pid, sum((e->>'quantity')::numeric) as qty
    from jsonb_array_elements(p_used) e group by 1 order by 1
  loop
    if line.qty is null or line.qty < 0 then raise exception 'invalid quantity'; end if;
    select coalesce(name_ar, name_en), coalesce(price,0) into mat_name, mat_cost
      from products where id = line.pid;
    if mat_name is null then raise exception 'unknown product %', line.pid; end if;
    insert into cafe_stock(cafe_id, product_id, on_hand, updated_at)
      values (p_cafe, line.pid, 0, clock_timestamp())
    on conflict (cafe_id, product_id) do nothing;
    select on_hand, coalesce(waste_pct,0) into stock, pct from cafe_stock
     where cafe_id = p_cafe and product_id = line.pid for update;
    select consumed_quantity, applied_delta into old_q, old_applied
      from inventory_logs where cafe_id = p_cafe and material_id = line.pid and log_date = p_day
      for update;
    old_q := coalesce(old_q,0); old_applied := coalesce(old_applied,0);
    select coalesce(quantity,0) into old_waste from waste_logs
     where auto_key = p_cafe::text || ':' || p_day::text || ':' || line.pid::text;
    old_waste := coalesce(old_waste,0);
    waste_qty := round(line.qty * pct / 100, 3);
    desired := line.qty + waste_qty;
    delta := desired - (old_q + old_waste);
    if delta > 0 then
      actual := least(delta, stock); stock := stock - actual;
      new_applied := old_applied + actual;
    elsif delta < 0 then
      return_amt := greatest(0, old_applied - desired);
      stock := stock + return_amt; new_applied := old_applied - return_amt;
    else new_applied := old_applied; end if;
    insert into inventory_logs(cafe_id, material_id, log_date, consumed_quantity, predicted_quantity, applied_delta)
      values (p_cafe, line.pid, p_day, round(line.qty,3), round(line.qty*1.15,3), round(new_applied,3))
    on conflict (cafe_id, material_id, log_date) do update
      set consumed_quantity=excluded.consumed_quantity,
          predicted_quantity=excluded.predicted_quantity,
          applied_delta=excluded.applied_delta;
    if waste_qty > 0 then
      insert into waste_logs(cafe_id, material, quantity, unit_cost, waste_type, reason, note,
                             occurred_at, waste_pct, base_quantity, auto_key)
      values (p_cafe, mat_name, waste_qty, mat_cost, 'normal', 'other',
              'هدر عادي تلقائي مع استهلاك الأوردرات', p_day::timestamptz, pct, line.qty,
              p_cafe::text || ':' || p_day::text || ':' || line.pid::text)
      on conflict (auto_key) do update
        set quantity=excluded.quantity, unit_cost=excluded.unit_cost,
            waste_pct=excluded.waste_pct, base_quantity=excluded.base_quantity;
    else
      delete from waste_logs
       where auto_key = p_cafe::text || ':' || p_day::text || ':' || line.pid::text;
    end if;
    update cafe_stock set on_hand=stock,
      updated_at=greatest(clock_timestamp(), updated_at + interval '1 microsecond')
     where cafe_id=p_cafe and product_id=line.pid;
    n := n + 1;
  end loop;
  return n;
end $function$;
revoke all on function public.apply_consumption(uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.apply_consumption(uuid, date, jsonb) to service_role;
