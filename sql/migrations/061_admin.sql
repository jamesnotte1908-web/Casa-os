-- Casa OS migration 061: the new assistant for every workspace, and the Admin page.
--
-- Before: the new assistant showed only in a workspace where workspace_admin.assistant_v2 had been switched on by hand.
--         Invitations and monthly limits could only be changed in the Supabase dashboard.
-- After:  * every workspace uses the new assistant, and so does every workspace created from now on (James, 13 December
--           2026: "just add the new assistant ... for all accounts", with no switch in the app);
--         * a person listed in app_admins sees an Admin page in Settings: who may set up a workspace (invites), what each
--           workspace spent on the assistant this month, and its monthly limit.
-- Adds one table, one trigger and six functions, changes one column default and switches the existing rows on.
-- Deletes nothing. Safe to re-run: a second run gives a new workspace its row but leaves alone a workspace you put back
-- on the old assistant. Requires 008, 050, 052 and 060.
-- (The SQL editor will ask about a "destructive operation": that is this script removing a trigger of its own that it
-- puts back on the next line. Press Run.)
--
-- Then make yourself admin, with your Google address in lower case:
--   insert into app_admins (email) values ('you@gmail.com') on conflict do nothing;
-- The address is not written here because this repository is public.
--
-- In an emergency, one workspace can go back to the old assistant (it is still in the app):
--   update workspace_admin set assistant_v2 = false where workspace_id = '<the workspace id>';

-- ---------- the new assistant for everyone ----------
-- Every workspace has its row, switched on. The site, the Worker (assistant_preflight, 052) and the Admin page all read
-- a MISSING row as "old assistant", so no workspace may be without one: the trigger gives each new workspace its row,
-- and it is made before the existing workspaces get theirs, so one created while this runs is not missed either.
alter table workspace_admin alter column assistant_v2 set default true;
create or replace function public.casa_workspace_admin_row() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into workspace_admin (workspace_id) values (new.id) on conflict (workspace_id) do nothing;
  return new;
end $$;
drop trigger if exists casa_workspace_admin_row on workspaces;
create trigger casa_workspace_admin_row after insert on workspaces for each row execute function public.casa_workspace_admin_row();
insert into workspace_admin (workspace_id) select w.id from workspaces w on conflict (workspace_id) do nothing;
-- The switch to the new assistant happens on the first run only (before this file the schema number is below 61), so
-- running the file again never undoes an emergency switch back to the old one.
do $$ begin
  if public.casa_schema_version() < 61 then
    update workspace_admin set assistant_v2 = true, updated_at = now() where not assistant_v2;
  end if;
end $$;

-- ---------- who is an admin of the app ----------
-- The app is given NOTHING on this table, as with invites: it asks casa_is_admin(), which answers yes or no.
create table if not exists app_admins (
  email text primary key,                 -- stored lower case
  note text,
  created_at timestamptz not null default now(),
  constraint app_admins_email_plain check (email ~ '^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$')
);
revoke all on public.app_admins from anon, authenticated;
grant all on public.app_admins to service_role;
alter table app_admins enable row level security;

-- Yes when the signed-in login's own address is on the list: the address stored with the login, confirmed, the same as
-- the one in the login token, AND the login is a Google one (Casa OS signs in with Google only). An email-and-password
-- sign-up with an admin's address, if Supabase ever allowed one, is not enough.
create or replace function public.casa_is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (
    select 1 from auth.users u join app_admins a on a.email = lower(u.email)
     where u.id = auth.uid() and u.email_confirmed_at is not null
       and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
       and (coalesce(u.raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'google' or u.raw_app_meta_data ->> 'provider' = 'google'));
$$;

-- ---------- what the Admin page reads ----------
-- Months follow Ibiza time, exactly as the monthly limit does (assistant_preflight in 052).
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $fn$
declare
  v_month timestamptz := (date_trunc('month', now() at time zone 'Europe/Madrid')) at time zone 'Europe/Madrid';
  v_last timestamptz := (date_trunc('month', now() at time zone 'Europe/Madrid') - interval '1 month') at time zone 'Europe/Madrid';
begin
  if not public.casa_is_admin() then raise exception 'Only an admin of Casa OS can see this.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'month', to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM'),
    'spend', jsonb_build_object(
      'month_microusd', (select coalesce(sum(u.cost_microusd), 0) from ai_usage u where u.created_at >= v_month),
      'last_month_microusd', (select coalesce(sum(u.cost_microusd), 0) from ai_usage u where u.created_at >= v_last and u.created_at < v_month),
      'calls', (select count(*) from ai_usage u where u.created_at >= v_month),
      'by_kind', (select coalesce(jsonb_object_agg(k.kind, k.micro), '{}'::jsonb)
                    from (select u.kind, sum(u.cost_microusd) as micro from ai_usage u where u.created_at >= v_month group by u.kind) k)),
    'accounts', (select coalesce(jsonb_agg(to_jsonb(x) order by x.spent_microusd desc, x.created_at), '[]'::jsonb) from (
       select w.id, w.name, w.created_at, lower(u.email) as owner_email, u.last_sign_in_at,
              (select count(*) from houses h where h.workspace_id = w.id and h.closed_at is null) as villas,
              (select count(*) from members m where m.workspace_id = w.id) as people,
              coalesce(a.assistant_v2, false) as new_assistant,   -- read as assistant_preflight reads it
              coalesce(a.ai_monthly_cap_usd_cents, 2000) as cap_cents,
              (select coalesce(sum(g.cost_microusd), 0) from ai_usage g where g.workspace_id = w.id and g.created_at >= v_month) as spent_microusd,
              (select count(*) from assistant_turns t where t.workspace_id = w.id and t.created_at >= v_month) as messages,
              (select count(*) from assistant_turns t where t.workspace_id = w.id and t.created_at >= v_month and t.status = 'error') as failed,
              greatest((select max(g.created_at) from ai_usage g where g.workspace_id = w.id),
                       (select max(b.created_at) from bookings b where b.workspace_id = w.id),
                       (select max(e.created_at) from expenses e where e.workspace_id = w.id)) as last_active
         from workspaces w left join auth.users u on u.id = w.owner_id left join workspace_admin a on a.workspace_id = w.id) x),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('email', i.email, 'note', i.note, 'created_at', i.created_at, 'used_at', i.used_at,
                  'max_workspaces', i.max_workspaces,
                  'workspaces', (select count(*) from workspaces w join auth.users u on u.id = w.owner_id where lower(u.email) = i.email))
                  order by i.created_at desc, i.email), '[]'::jsonb) from invites i),
    'admins', (select coalesce(jsonb_agg(a.email order by a.email), '[]'::jsonb) from app_admins a));
end $fn$;

-- ---------- what the Admin page may change ----------
-- Invite someone, or change what you noted or how many workspaces they may set up. An empty note or allowance keeps
-- what is there. The address is cleaned of spaces and capitals first; anything that is still not a plain address is
-- refused by the table (invites_email_plain).
create or replace function public.admin_set_invite(p_email text, p_note text default null, p_max integer default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
declare v text := lower(regexp_replace(coalesce(p_email, ''), '\s', '', 'g')); v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.casa_is_admin() then raise exception 'Only an admin of Casa OS can do this.' using errcode = '42501'; end if;
  if p_max is not null and (p_max < 0 or p_max > 20) then raise exception 'Workspaces allowed must be between 0 and 20.' using errcode = '22023'; end if;
  insert into invites (email, note, max_workspaces) values (v, left(v_note, 500), coalesce(p_max, 2))
  on conflict (email) do update set note = coalesce(left(v_note, 500), invites.note), max_workspaces = coalesce(p_max, invites.max_workspaces);
  return (select to_jsonb(i) from invites i where i.email = v);
end $fn$;

-- Take an invitation away. Someone who already set up a workspace keeps it; they can only not set up another.
create or replace function public.admin_remove_invite(p_email text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if not public.casa_is_admin() then raise exception 'Only an admin of Casa OS can do this.' using errcode = '42501'; end if;
  delete from invites where email = lower(regexp_replace(coalesce(p_email, ''), '\s', '', 'g'));
  return found;
end $fn$;

-- The monthly limit of one workspace, in US cents (2000 = $20). At the limit the assistant stops until next month.
create or replace function public.admin_set_cap(p_workspace uuid, p_cap_cents integer) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if not public.casa_is_admin() then raise exception 'Only an admin of Casa OS can do this.' using errcode = '42501'; end if;
  if p_cap_cents is null or p_cap_cents < 0 or p_cap_cents > 100000 then raise exception 'The monthly limit must be between $0 and $1000.' using errcode = '22023'; end if;
  if not exists (select 1 from workspaces w where w.id = p_workspace) then raise exception 'There is no such workspace.' using errcode = 'P0002'; end if;
  insert into workspace_admin (workspace_id, ai_monthly_cap_usd_cents) values (p_workspace, p_cap_cents)
  on conflict (workspace_id) do update set ai_monthly_cap_usd_cents = excluded.ai_monthly_cap_usd_cents, updated_at = now();
  return (select to_jsonb(a) from workspace_admin a where a.workspace_id = p_workspace);
end $fn$;

-- A visitor without a login gets none of these. A signed-in person may call them, and every one of them refuses anyone
-- who is not on app_admins (casa_is_admin answers no, which is all the app learns).
revoke all on function public.casa_is_admin(), public.admin_overview(), public.admin_set_invite(text, text, integer),
  public.admin_remove_invite(text), public.admin_set_cap(uuid, integer) from public, anon;
grant execute on function public.casa_is_admin(), public.admin_overview(), public.admin_set_invite(text, text, integer),
  public.admin_remove_invite(text), public.admin_set_cap(uuid, integer) to authenticated;

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 61));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
