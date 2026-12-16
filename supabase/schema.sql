-- DEPRECATED: do not run this file.
--
-- This used to be a second, contradictory schema (wallet_topup granted to any
-- signed-in user, permissive order inserts). The single canonical schema is
-- /schema.sql in the repository root.
do $$ begin
  raise exception 'supabase/schema.sql is deprecated - run the root schema.sql instead';
end $$;
