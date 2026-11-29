-- Read-only checks. Run each one on its own in the Supabase SQL Editor and export the result.
-- They show the table layout that is live now. Nothing here changes any data.

-- 1. Every column of every table
select table_name, ordinal_position as pos, column_name, data_type,
       is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
order by table_name, ordinal_position;

-- 2. Keys, links between tables and value checks
select c.conrelid::regclass as table_name, c.conname, c.contype,
       pg_get_constraintdef(c.oid) as definition
from pg_constraint c
where c.connamespace = 'public'::regnamespace
order by 1, 3, 2;

-- 3. Functions and triggers defined in the project
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as runs_as_owner
from pg_proc p
where p.pronamespace = 'public'::regnamespace
order by 1;

-- 4. How many rows each table holds (approximate)
select relname as table_name, n_live_tup as rows
from pg_stat_user_tables
where schemaname = 'public'
order by 1;
