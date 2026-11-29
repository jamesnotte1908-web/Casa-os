-- Casa OS migration 005: an invited person can link his login to his member row, and change nothing else.
-- Run this one FIRST. It needs nothing from the other migrations. Safe to run twice.
--
-- What is wrong on live today (seen in the database check of 29 November 2026):
--   The rule "members_claim" exists so that a person who was invited by email can attach his Google login to his
--   member row the first time he signs in. But a row rule cannot limit WHICH columns change. As written, anyone can
--   change every column of a member row that carries his own email:
--     * a person invited as "can only look" can set his own role to owner, and then change everything;
--     * he can also move his row to another workspace (workspace_id), and so get into a workspace he was never invited
--       to, if he knows its id.
--   Nothing suggests this was ever used. It is closed here before the app is shown to anyone else.
--
-- What this adds: one trigger on members. For requests that come through the app (the roles "authenticated" and
-- "anon"; the Supabase dashboard and the SQL editor are not affected):
--   * a member row can never be moved to another workspace;
--   * someone who may already edit that workspace (owner or manager) changes roles and emails as before;
--   * anyone else may make exactly one change to a row with his own email: set user_id to his own login.
-- The app keeps working unchanged: it only ever sets user_id when it claims an invite.

create or replace function public.casa_members_guard() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;   -- the dashboard, the SQL editor, the service key
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'a member cannot be moved to another workspace' using errcode = '42501';
  end if;
  if public.can_write(old.workspace_id) then return new; end if;              -- owners and managers manage access, as before
  -- Without a login nothing may change. (auth.uid() is then null, and a comparison with null is neither true nor false:
  -- written carelessly, the test below would simply not fire.)
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if new.email is distinct from old.email or new.role is distinct from old.role or new.id is distinct from old.id
     or new.created_at is distinct from old.created_at
     or not (new.user_id is not distinct from old.user_id or (old.user_id is null and coalesce(new.user_id = auth.uid(), false))) then
    raise exception 'you can only link your own login to your invitation' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists casa_members_guard on members;
create trigger casa_members_guard before update on members for each row execute function public.casa_members_guard();

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 5));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
