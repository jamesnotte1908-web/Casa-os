-- tests/stack/supabase-shim.sql
--
-- Makes a blank PostgreSQL database look like a Supabase project to SQL scripts: the API roles, the
-- auth / storage / extensions schemas, the realtime publication and Supabase's default grants.
-- Applied by tests/stack/pg.mjs to every test database before any project SQL runs.
--
-- It is safe to run more than once in one database, and safe to run in many databases of the
-- same cluster (roles are cluster-wide, everything else here is per database). pg.mjs holds a
-- cluster-wide lock while this file runs, so two test files preparing their databases at the same
-- moment cannot trip over each other while creating the shared roles.
--
-- Run as a superuser. Whoever runs it becomes the "postgres" of the fake project: its tables get
-- the default grants below, and its SECURITY DEFINER functions bypass row-level security, exactly
-- like functions created in the Supabase SQL editor.

-- ---------------------------------------------------------------------------------------------
-- Roles. Same attributes as Supabase: the API roles cannot log in and do not inherit; PostgREST
-- (here: tests/stack/gateway.mjs) logs in as authenticator and switches role per request.
-- ---------------------------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('anon',          'nologin noinherit'),
      ('authenticated', 'nologin noinherit'),
      ('service_role',  'nologin noinherit bypassrls'),
      ('authenticator', 'login noinherit')
    ) as v(name, attrs)
  loop
    if not exists (select 1 from pg_roles where rolname = r.name) then
      begin
        execute format('create role %I %s', r.name, r.attrs);
      exception when duplicate_object or unique_violation then
        null; -- another session created it between the check and the create
      end;
    end if;
  end loop;

  for r in select unnest(array['anon', 'authenticated', 'service_role']) as name loop
    if not exists (
      select 1 from pg_auth_members m
      where m.roleid = r.name::regrole and m.member = 'authenticator'::regrole
    ) then
      execute format('grant %I to authenticator', r.name);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- extensions schema. Supabase installs pgcrypto and uuid-ossp there and keeps the schema on the
-- search path, so gen_random_bytes(), crypt(), digest() and uuid_generate_v4() work unqualified.
-- ---------------------------------------------------------------------------------------------
create schema if not exists extensions;
grant usage on schema extensions to public;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

-- The search path of the SQL editor role in Supabase is "$user", public, extensions. A database
-- setting gives the same path to every new session in this database, whichever role logs in.
do $$
begin
  execute format('alter database %I set search_path = "$user", public, extensions', current_database());
end $$;
set search_path = "$user", public, extensions;

-- ---------------------------------------------------------------------------------------------
-- auth schema: the users table (the columns project SQL usually touches) and the request helpers.
-- The helpers are copied from Supabase: they read the claims PostgREST puts in request.jwt.claims
-- (and the legacy request.jwt.claim.<name> settings) for the current transaction.
-- ---------------------------------------------------------------------------------------------
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb not null default '{}',
  created_at timestamptz default now(),
  -- extra GoTrue columns that triggers and views in project SQL sometimes read
  raw_app_meta_data jsonb not null default '{}',
  aud text default 'authenticated',
  role text default 'authenticated',
  email_confirmed_at timestamptz default now(),
  last_sign_in_at timestamptz,
  updated_at timestamptz default now()
);
-- As in Supabase, the API roles get no privileges on auth.users: a policy that reads it directly
-- fails with "permission denied for table users".
revoke all on auth.users from anon, authenticated;

create or replace function auth.uid() returns uuid
language sql stable
as $$
  select
  coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create or replace function auth.role() returns text
language sql stable
as $$
  select
  coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$$;

create or replace function auth.email() returns text
language sql stable
as $$
  select
  coalesce(
    nullif(current_setting('request.jwt.claim.email', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email')
  )::text
$$;

create or replace function auth.jwt() returns jsonb
language sql stable
as $$
  select
    coalesce(
        nullif(current_setting('request.jwt.claim', true), ''),
        nullif(current_setting('request.jwt.claims', true), '')
    )::jsonb
$$;

-- ---------------------------------------------------------------------------------------------
-- storage schema: bucket and object metadata with row-level security on, as Supabase ships it.
-- The gateway inserts and reads storage.objects as the caller, so storage policies written for
-- the real project decide who may upload, read and sign.
-- ---------------------------------------------------------------------------------------------
create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  public boolean default false,
  avif_autodetection boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  owner_id text
);
create unique index if not exists bname on storage.buckets (name);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  metadata jsonb,
  path_tokens text[] generated always as (string_to_array(name, '/')) stored,
  version text,
  owner_id text,
  user_metadata jsonb
);
create unique index if not exists bucketid_objname on storage.objects (bucket_id, name);
create index if not exists name_prefix_search on storage.objects (name text_pattern_ops);

alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;

create or replace function storage.foldername(name text) returns text[]
language plpgsql immutable
as $$
declare
  _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end
$$;

create or replace function storage.filename(name text) returns text
language plpgsql immutable
as $$
declare
  _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[array_length(_parts, 1)];
end
$$;

create or replace function storage.extension(name text) returns text
language plpgsql immutable
as $$
declare
  _parts text[];
  _filename text;
begin
  select string_to_array(name, '/') into _parts;
  select _parts[array_length(_parts, 1)] into _filename;
  return reverse(split_part(reverse(_filename), '.', 1));
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Realtime: an empty publication, so "alter publication supabase_realtime add table ..." works.
-- ---------------------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Supabase's default grants on schema public. Every table, sequence and function created from
-- now on is granted to the API roles, so row-level security is the only thing protecting data,
-- which is exactly the situation in production.
-- ---------------------------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant all on all functions in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Schema change counter for the gateway. Supabase reloads the PostgREST schema cache after every
-- DDL command (an event trigger sends NOTIFY pgrst). The gateway gets the same "always fresh"
-- behaviour without a race: each DDL command adds a row here inside its own transaction, and the
-- gateway compares the row count before every request.
-- ---------------------------------------------------------------------------------------------
create schema if not exists _stack;
grant usage on schema _stack to public;

create table if not exists _stack.schema_changes (
  id bigint generated always as identity primary key,
  tag text,
  at timestamptz not null default now()
);

create or replace function _stack.note_schema_change() returns event_trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into _stack.schema_changes (tag) values (tg_tag);
exception when others then
  null; -- bookkeeping must never make a DDL command fail
end
$$;

create or replace function _stack.schema_version() returns bigint
language sql stable security definer set search_path = ''
as $$ select count(*) from _stack.schema_changes $$;

do $$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'stack_ddl_watch') then
    create event trigger stack_ddl_watch on ddl_command_end
      execute function _stack.note_schema_change();
  end if;
  if not exists (select 1 from pg_event_trigger where evtname = 'stack_drop_watch') then
    create event trigger stack_drop_watch on sql_drop
      execute function _stack.note_schema_change();
  end if;
end $$;
