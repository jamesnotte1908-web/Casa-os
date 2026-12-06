-- Casa OS, second look before the first migration. ONE read-only query with ONE result cell.
-- Paste the whole file into the Supabase SQL Editor, press Run, copy the single cell and send it. It changes nothing.
-- It shows no guest names, no amounts and no contact details.
--
-- What it answers (each one came out of the review of 29 November 2026):
--   my_email            the body of the function every access rule rests on. It must read the login's own, verified
--                       email (auth.jwt() ->> 'email' or auth.email()). The first check showed only its name.
--   default_grants      whether Supabase still opens new tables to the app by itself on this project (changelog 45329).
--                       The migrations bring their own grants either way; this only tells which case live is.
--   members_without_at  member rows whose email is not an address. Must be 0.
--   the counts          how much migrations 020, 030 and 040 will touch.
--   villa_close_008     1 once migration 008 has run whole (the column closed_at and its three guards), 0 before.
select jsonb_pretty(jsonb_build_object(
  'checked_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC',
  'my_email', (select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'my_email' limit 1),
  'default_grants', coalesce((select jsonb_agg(jsonb_build_object('made_by', d.defaclrole::regrole::text, 'kind', d.defaclobjtype, 'granted', d.defaclacl::text) order by d.defaclrole::regrole::text, d.defaclobjtype)
                              from pg_default_acl d where d.defaclnamespace = 'public'::regnamespace), '[]'::jsonb),
  'members_without_at', (select count(*) from members where email !~ '@'),
  'members_never_signed_in', (select count(*) from members where user_id is null),
  'bookings_with_operations_label', (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (select status || ' / ' || ops_status || case when deleted_at is not null then ' / removed' else '' end as k, count(*) as n from bookings where ops_status is not null group by 1) x),
  'income_rows_without_a_stay', (select count(*) from bookings where source = 'income' and deleted_at is null),
  'agencies', (select count(*) from agencies),
  'guest_records', (select count(*) from guests),
  'facts_about_people', (select count(*) from facts where active and jsonb_typeof(value) = 'object' and coalesce(value ->> 'people_name', '') <> ''),
  'memories_by_kind', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) as n from memories where active and confirmed group by kind) x),
  'open_jobs_with_a_name', (select count(*) from tasks where deleted_at is null and coalesce(assignee, '') <> ''),
  'schema_version', (select case when to_regprocedure('public.casa_schema_version()') is null then 0 else 1 end),
  'villa_close_008', (select case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'houses' and column_name = 'closed_at')
    and (select count(*) from pg_trigger where not tgisinternal and tgname in ('casa_house_close_guard', 'casa_villa_open_guard', 'casa_house_delete_guard')) = 3 then 1 else 0 end)
)) as casa_os_check_2;
