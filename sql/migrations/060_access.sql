-- Casa OS migration 060: invite-only (fix 16, Phase 6).
--
-- Before: any signed-in Google account that nobody had invited was offered "set up a fresh workspace".
-- After:  only an email listed in `invites` can create a workspace. Everyone else sees "ask to be invited".
--         Being added to an existing workspace (Settings, Access) works as before and needs no invite.
-- Adds one table, two functions, one trigger and ONE restrictive rule on workspaces. Deletes nothing of yours.
-- Safe to re-run. Requires nothing but the core schema.
-- (The SQL editor will ask about a "destructive operation": that is this script removing a rule or trigger of its own
-- that it puts back on the next line. Press Run.)
--
-- To invite a client, run in the SQL editor:   insert into invites (email, note) values ('bob@example.com', 'first client');
--   * The address must be a plain lower-case address. A stray space or line break is refused when you type it, because
--     it would otherwise sit in the list and silently never match.
--   * One invitation allows TWO workspaces (max_workspaces): one, and one more if a set-up broke half way. So the
--     monthly cap per workspace is also a cap per invited client. Raise the number for someone who needs more:
--       update invites set max_workspaces = 5 where email = 'bob@example.com';
--   * The note is yours. The invited person cannot read the list, not even his own row.

create table if not exists invites (
  email text primary key,                 -- stored lower case
  note text,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  workspace_id uuid references workspaces(id) on delete set null,
  max_workspaces integer not null default 2,
  constraint invites_email_plain check (email ~ '^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  constraint invites_max_workspaces check (max_workspaces >= 0)
);
-- The app is given NOTHING on this table: no grant and no rule. It asks casa_my_access() and casa_invited(), which
-- answer yes or no. Invitations, and what you note about a client, are read and written in the Supabase dashboard only.
revoke all on public.invites from anon, authenticated;
grant all on public.invites to service_role;
alter table invites enable row level security;
drop policy if exists invites_select_own on invites;

-- May the signed-in person create a workspace? He is on the list, and he owns fewer workspaces than his invitation
-- allows. (Without the second half one invitation was good for any number of workspaces, each with its own monthly cap.)
create or replace function public.casa_invited() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (
    select 1 from invites i
     where i.email = lower(coalesce(auth.jwt() ->> 'email', ''))
       and (select count(*) from workspaces w where w.owner_id = auth.uid()) < i.max_workspaces);
$$;

-- A restrictive rule is ANDed with whatever rules already exist, so it works without knowing their names:
-- a workspace can only be created by an invited email.
drop policy if exists workspaces_invited_only on workspaces;
create policy workspaces_invited_only on workspaces as restrictive for insert to public with check (public.casa_invited());

-- remember which workspace an invitation was used for
create or replace function public.casa_invite_used() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update invites set used_at = coalesce(used_at, now()), workspace_id = coalesce(workspace_id, new.id)
   where email = lower(coalesce(auth.jwt() ->> 'email', ''));
  return new;
end $$;
drop trigger if exists casa_invite_used on workspaces;
create trigger casa_invite_used after insert on workspaces for each row execute function public.casa_invite_used();

-- What the site asks before it shows anything to someone without a workspace.
create or replace function public.casa_my_access() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'invited', public.casa_invited(),
    'workspaces', (select count(*) from members m where m.user_id = auth.uid() or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))));
$$;
grant execute on function public.casa_invited(), public.casa_my_access() to authenticated;

-- OPTIONAL, not switched on by this script. Supabase can refuse the sign-up itself for an email that is neither
-- invited nor a member (Authentication, Hooks, "Before user created", choose this function).
-- Check the current Supabase documentation for that hook before enabling it.
create or replace function public.casa_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_email text := lower(coalesce(event #>> '{user,email}', ''));
begin
  if v_email <> '' and (exists (select 1 from invites i where i.email = v_email) or exists (select 1 from members m where lower(m.email) = v_email)) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Casa OS is invite-only. Ask the owner to invite this address.'));
end $$;
revoke execute on function public.casa_before_user_created(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.casa_before_user_created(jsonb) to supabase_auth_admin;
  end if;
end $$;

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 60));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
