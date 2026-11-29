-- Casa OS migration 060: invite-only (fix 16, Phase 6).
--
-- Before: any signed-in Google account that nobody had invited was offered "set up a fresh workspace".
-- After:  only an email listed in `invites` can create a workspace. Everyone else sees "ask to be invited".
--         Being added to an existing workspace (Settings, Access) works as before and needs no invite.
-- Adds one table, two functions, one trigger and ONE restrictive rule on workspaces. Deletes nothing.
-- Safe to re-run. Requires nothing but the core schema.
--
-- To invite a client, run in the SQL editor:   insert into invites (email, note) values ('bob@example.com', 'first client');

create table if not exists invites (
  email text primary key,                 -- stored lower case
  note text,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  workspace_id uuid references workspaces(id) on delete set null,
  constraint invites_email_lower check (email = lower(email))
);
-- Grants. Since 30 October 2026 Supabase no longer gives a new table in "public" to the API roles by itself
-- (changelog 45329). Without these lines a signed-in person gets "permission denied for table ..." however the row
-- rule below reads. A grant only opens the table; the row rules still decide which rows. Nothing is granted to "anon".
-- The app only ever reads its own invitation; invitations are added in the Supabase dashboard.
grant select on public.invites to authenticated;
grant all on public.invites to service_role;
alter table invites enable row level security;
drop policy if exists invites_select_own on invites;
create policy invites_select_own on invites for select using (email = lower(coalesce(auth.jwt() ->> 'email', '')));
-- no insert, update or delete policy on purpose: invitations are added in the SQL editor only

-- Is the signed-in person invited to create a workspace?
create or replace function public.casa_invited() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from invites i where i.email = lower(coalesce(auth.jwt() ->> 'email', '')));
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
