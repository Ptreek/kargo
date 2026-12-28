-- Supabase Realtime for live dashboards (applied 2026-12-28 as
-- migration kargo_realtime_live). RLS stays exactly as-is: Realtime
-- only delivers rows the subscriber's SELECT policies already allow
-- (own cafe/merchant rows; admin where policies grant read-all).
-- replica identity full so UPDATE/DELETE events carry the old row
-- for filtering; tables are small operational tables.
do $$
declare t text;
begin
  foreach t in array array[
    'notifications','orders','order_items','cafe_stock','products',
    'support_threads','support_messages']
  loop
    execute format('alter table public.%I replica identity full', t);
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public' and tablename = t) then
      execute format(
        'alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
