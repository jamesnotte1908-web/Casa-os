-- Read-only checks. Run each one on its own in the Supabase SQL Editor and export the result.
-- They show the security rules that are live now, which is more reliable than any setup script.

-- 1. Which tables are protected, and by which rules
select t.schemaname, t.tablename, t.rowsecurity as rls_on,
       p.policyname, p.cmd, p.qual, p.with_check
from pg_tables t
left join pg_policies p
  on p.schemaname = t.schemaname and p.tablename = t.tablename
where t.schemaname in ('public', 'storage')
order by 1, 2, 4;

-- 2. The two functions every rule depends on
select p.proname, pg_get_functiondef(p.oid)
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('is_member', 'can_write');
