-- Casa OS: everything the two check files show, as ONE read-only query with ONE result cell.
-- Paste the whole file into the Supabase SQL Editor, press Run, copy the single cell of the result and send it.
-- It changes nothing. It shows table layouts, security rules, functions, triggers and a few counts.
-- It shows no guest names, no amounts and no contact details.
with
tables as (
  select c.oid, c.relname as name, c.relrowsecurity as rls, coalesce(s.n_live_tup, 0) as approx_rows
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
  left join pg_stat_user_tables s on s.relid = c.oid
  where c.relkind = 'r'
),
cols as (
  select a.attrelid as oid,
         string_agg('    ' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
                    || case when a.attnotnull then ' not null' else '' end
                    || coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), ''), E'\n' order by a.attnum) as txt
  from pg_attribute a
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where a.attnum > 0 and not a.attisdropped and a.attrelid in (select oid from tables)
  group by a.attrelid
),
cons as (
  select c.conrelid as oid, string_agg('    constraint ' || c.conname || ': ' || pg_get_constraintdef(c.oid), E'\n' order by c.contype, c.conname) as txt
  from pg_constraint c where c.conrelid in (select oid from tables) group by c.conrelid
),
pols as (
  select (p.schemaname || '.' || p.tablename)::regclass::oid as oid,
         string_agg('    policy ' || p.policyname || ' [' || p.cmd || ', ' || p.permissive || ', to ' || array_to_string(p.roles, ',') || ']'
                    || coalesce(' using (' || p.qual || ')', '') || coalesce(' check (' || p.with_check || ')', ''), E'\n' order by p.policyname) as txt
  from pg_policies p where p.schemaname = 'public' group by 1
),
trigs as (
  select t.tgrelid as oid, string_agg('    trigger ' || pg_get_triggerdef(t.oid), E'\n' order by t.tgname) as txt
  from pg_trigger t where not t.tgisinternal and t.tgrelid in (select oid from tables) group by t.tgrelid
),
table_text as (
  select string_agg('TABLE ' || t.name || '  (row security ' || case when t.rls then 'ON' else 'OFF !!' end || ', about ' || t.approx_rows || ' rows)' || E'\n'
                    || coalesce(c.txt, '') || coalesce(E'\n' || k.txt, '') || coalesce(E'\n' || p.txt, E'\n    NO POLICIES') || coalesce(E'\n' || g.txt, ''),
                    E'\n\n' order by t.name) as txt
  from tables t left join cols c on c.oid = t.oid left join cons k on k.oid = t.oid left join pols p on p.oid = t.oid left join trigs g on g.oid = t.oid
),
views as (
  select coalesce(string_agg('VIEW ' || c.relname || ' options ' || coalesce(array_to_string(c.reloptions, ','), 'none'), E'\n' order by c.relname), 'no views') as txt
  from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public' where c.relkind = 'v'
),
funcs as (
  select coalesce(string_agg('FUNCTION ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') returns ' || pg_get_function_result(p.oid)
                    || case when p.prosecdef then '  [SECURITY DEFINER]' else '' end
                    || case when p.proname in ('is_member', 'can_write') then E'\n' || pg_get_functiondef(p.oid) else '' end, E'\n' order by p.proname), 'no functions') as txt
  from pg_proc p where p.pronamespace = 'public'::regnamespace
),
storage_pols as (
  select coalesce(string_agg('STORAGE policy ' || p.policyname || ' on ' || p.tablename || ' [' || p.cmd || ', to ' || array_to_string(p.roles, ',') || ']'
                    || coalesce(' using (' || p.qual || ')', '') || coalesce(' check (' || p.with_check || ')', ''), E'\n' order by p.tablename, p.policyname), 'no storage policies') as txt
  from pg_policies p where p.schemaname = 'storage'
),
-- a few counts, read with query_to_xml so that a column this database does not have cannot break the whole check
facts as (
  select string_agg(f.label || ': ' || coalesce(
           case when f.ok then (select string_agg(x::text, ', ') from unnest(xpath('/table/row/v/text()', query_to_xml(f.q, false, false, ''))) x) else 'column or table not present' end, 'none'), E'\n' order by f.ord) as txt
  from (values
    (1, 'bookings by status',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'status'),
        $q$ select t.k || '=' || t.n as v from (select coalesce(status::text, '(null)') as k, count(*) as n from public.bookings group by 1) t order by t.k $q$),
    (2, 'bookings by ops_status',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'ops_status'),
        $q$ select t.k || '=' || t.n as v from (select coalesce(ops_status::text, '(null)') as k, count(*) as n from public.bookings group by 1) t order by t.k $q$),
    (3, 'bookings by source',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'source'),
        $q$ select t.k || '=' || t.n as v from (select coalesce(source::text, '(null)') as k, count(*) as n from public.bookings group by 1) t order by t.k $q$),
    (4, 'payment lines (count, received, amounts that are not whole cents, lines without an id)',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'payments'),
        $q$ select count(*) || ' lines, ' || count(*) filter (where coalesce(l ->> 'received', '') <> '') || ' received, '
                   || count(*) filter (where l ->> 'amount' is null or l ->> 'amount' !~ '^-?\d+$') || ' not whole cents, '
                   || count(*) filter (where coalesce(l ->> 'id', '') = '') || ' without id' as v
            from public.bookings b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.payments::jsonb) = 'array' then b.payments::jsonb else '[]'::jsonb end) l $q$),
    (5, 'keys used inside payment lines',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'payments'),
        $q$ select k || '=' || count(*) as v from public.bookings b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.payments::jsonb) = 'array' then b.payments::jsonb else '[]'::jsonb end) l cross join lateral jsonb_object_keys(l) k group by k order by k $q$),
    (6, 'keys used inside extras',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'extras'),
        $q$ select k || '=' || count(*) as v from public.bookings b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.extras::jsonb) = 'array' then b.extras::jsonb else '[]'::jsonb end) l cross join lateral jsonb_object_keys(l) k group by k order by k $q$),
    (7, 'tasks by status',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tasks' and column_name = 'status'),
        $q$ select t.k || '=' || t.n as v from (select coalesce(status::text, '(null)') as k, count(*) as n from public.tasks group by 1) t order by t.k $q$),
    (8, 'members by role',
        exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'members' and column_name = 'role'),
        $q$ select t.k || '=' || t.n as v from (select coalesce(role::text, '(null)') as k, count(*) as n from public.members group by 1) t order by t.k $q$),
    (9, 'workspaces, villas',
        to_regclass('public.workspaces') is not null and to_regclass('public.houses') is not null,
        $q$ select (select count(*) from public.workspaces) || ' workspaces, ' || (select count(*) from public.houses) || ' villas' as v $q$)
  ) as f(ord, label, ok, q)
)
select 'CASA OS DATABASE CHECK ' || to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM-DD HH24:MI') || '  postgres ' || current_setting('server_version') || E'\n\n'
    || (select txt from table_text) || E'\n\n'
    || (select txt from views) || E'\n\n'
    || (select txt from funcs) || E'\n\n'
    || (select txt from storage_pols) || E'\n\n'
    || 'FACTS' || E'\n' || (select txt from facts) as casa_os_check;
