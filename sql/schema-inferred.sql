-- Casa OS: the core schema as INFERRED from the application code on 2026-11-29.
--
-- THIS IS NOT A DUMP OF THE LIVE DATABASE. The real setup scripts (ALL-IN-ONE.sql, fix-2-chats.sql,
-- fix-3-chats-live.sql) were never seen. Every table and column below was reconstructed from how
-- site/*.js and worker/worker.js read and write it. It exists for two purposes only:
--   1. to build the LOCAL test database (tests/stack) that every migration and test runs against;
--   2. to be compared, line by line, with the output of sql/check-schema.sql and sql/check-security.sql
--      once James has run them. That output goes in sql/schema-observed.sql and replaces this file.
-- NEVER run this file on the live project.
--
-- Confidence per column: [high] written or read by name in several places · [med] one place or by analogy
-- · [low] a guess. The row-level security rules at the end are ASSUMED in the style of sql/ops.sql;
-- the live rules are unknown until check-security.sql has been read.
--
-- Run order for the local database: tests/stack/supabase-shim.sql, this file, sql/ops.sql, sql/migrations/*.

create table if not exists workspaces (
  id uuid primary key default gen_random_uuid(),            -- [high] database-generated (db.js createWorkspace reads it back)
  name text not null,                                       -- [high]
  owner_id uuid not null,                                   -- [high] auth user id
  created_at timestamptz not null default now()             -- [med]
);

create table if not exists members (
  id uuid primary key default gen_random_uuid(),            -- [med]
  workspace_id uuid not null references workspaces(id) on delete cascade,  -- [high]
  email text not null,                                      -- [high] stored lower case by the app
  role text not null default 'viewer' check (role in ('owner','manager','viewer')),  -- [high] values; the check is assumed
  user_id uuid,                                             -- [high] null until the invited person signs in
  created_at timestamptz not null default now()             -- [med] loadAll orders members by created_at
);

create table if not exists houses (
  id uuid primary key default gen_random_uuid(),            -- [high] uuid proven by sql/ops.sql foreign keys
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,                                       -- [high]
  short_name text not null,                                 -- [high]
  description text,                                         -- [high]
  accent text,                                              -- [high] '#RRGGBB'
  sort_order integer not null default 0,                    -- [high]
  photo_path text,                                          -- [high] object path in storage bucket 'files'
  notes text,                                               -- [high]
  created_at timestamptz not null default now()             -- [med]
);

create table if not exists agencies (
  id uuid primary key default gen_random_uuid(),            -- [med]
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,                                       -- [high]
  commission_bps integer,                                   -- [high] basis points, 1500 = 15%
  contact_email text,                                       -- [low] read in assistant-core.js only
  contact_phone text,                                       -- [low]
  created_at timestamptz not null default now()             -- [med]
);

create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),            -- [high] uuid proven by sql/ops.sql foreign keys
  workspace_id uuid not null references workspaces(id) on delete cascade,
  house_id uuid not null references houses(id) on delete cascade,   -- [high]; "delete this villa" removes its bookings
  status text not null default 'option',                    -- [high] the check is replaced by sql/ops.sql
  guest_name text not null,                                 -- [high]
  guest_count integer,                                      -- [high]
  friend boolean not null default false,                    -- [high]
  agency_id uuid references agencies(id) on delete set null,  -- [high]; on-delete behaviour assumed
  arrival date not null,                                    -- [high]
  departure date not null,                                  -- [high]
  rent_cents bigint not null default 0,                     -- [high] integer or bigint unknown
  commission_bps integer,                                   -- [high]
  commission_cents bigint not null default 0,               -- [high]
  deposit_cents bigint not null default 0,                  -- [high]
  notes text,                                               -- [high]
  payments jsonb not null default '[]',                     -- [high] [{id,label,due,amount(cents),received,method}]
  extras jsonb not null default '[]',                       -- [high] [{id,label,vendor,cost(cents),price(cents),status}]
  source text,                                              -- [high] 'manual' | 'chat' | 'income'
  needs_review boolean not null default false,              -- [high]
  created_by uuid,                                          -- [high]
  created_at timestamptz not null default now(),            -- [med]
  deleted_at timestamptz,                                   -- [high] soft delete
  constraint bookings_check check (departure > arrival),    -- [med] the app's error text names bookings_check
  constraint bookings_status_check check (status in ('enquiry','option','confirmed','in_stay','completed','cancelled'))
);

create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),            -- [med]
  workspace_id uuid not null references workspaces(id) on delete cascade,
  house_id uuid references houses(id) on delete cascade,    -- [high] null = shared across villas
  category text not null default 'other',                   -- [high] one of the 29 keys of CATS in lib.js
  vendor text,                                              -- [high]
  description text,                                         -- [high]
  gross_cents bigint not null,                              -- [high] total, IVA included
  net_cents bigint,                                         -- [high]
  vat_cents bigint,                                         -- [high]
  vat_bps integer,                                          -- [high]
  method text,                                              -- [high] cash | transfer | card | direct_debit
  date date not null,                                       -- [high]
  invoice_number text,                                      -- [high]
  receipt_path text,                                        -- [high]
  source text,                                              -- [high] 'manual' | 'photo' | 'chat'
  needs_review boolean not null default false,              -- [high]
  created_by uuid,                                          -- [high]
  created_at timestamptz not null default now(),            -- [med]
  deleted_at timestamptz                                    -- [high] soft delete; the export shows VOID
);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),            -- [med]
  workspace_id uuid not null references workspaces(id) on delete cascade,
  house_id uuid references houses(id) on delete cascade,    -- [high] null = all villas
  title text not null,                                      -- [high]
  category text,                                            -- [high]
  assignee text,                                            -- [high] a name, not an id
  due date,                                                 -- [high]
  priority text not null default 'normal',                  -- [high] 'normal' | 'high'
  status text not null default 'open',                      -- [high] 'open' | 'done'
  completed_at timestamptz,                                 -- [high]
  created_at timestamptz not null default now(),            -- [high] loadAll orders tasks by created_at
  deleted_at timestamptz                                    -- [high]
);

create table if not exists chats (
  id uuid primary key default gen_random_uuid(),            -- [med] generated in the browser with crypto.randomUUID()
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,                                       -- [high]
  created_by uuid,                                          -- [high]
  created_at timestamptz not null default now()             -- [high]
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),            -- [high] generated in the browser
  workspace_id uuid not null references workspaces(id) on delete cascade,
  house_id uuid references houses(id) on delete cascade,    -- [high] null = the All villas view
  user_id uuid,                                             -- [high]
  role text not null,                                       -- [high] 'user' | 'app'
  kind text not null default 'text',                        -- [high] text | question | card | error | photo | saved
  body jsonb not null default '{}',                         -- [high]
  chat_id uuid references chats(id) on delete cascade,      -- [med] null = the General chat
  created_at timestamptz not null default now()             -- [high]
);

create table if not exists facts (
  id uuid primary key default gen_random_uuid(),            -- [med]
  workspace_id uuid not null references workspaces(id) on delete cascade,
  label text not null,                                      -- [high]
  value jsonb,                                              -- [high] {people_name, people_role} | {channel, to} | the proposal fields
  active boolean not null default true,                     -- [high]
  created_at timestamptz not null default now()             -- [med]
);

create table if not exists memories (
  id uuid primary key default gen_random_uuid(),            -- [med]
  workspace_id uuid not null references workspaces(id) on delete cascade,
  kind text,                                                -- [high] fact | preference | relationship | rule | contact | procedure
  subject text,                                             -- [high]
  subject_id text,                                          -- [low]
  predicate text,                                           -- [high]
  value jsonb,                                              -- [med]
  text text not null,                                       -- [high]
  confidence real,                                          -- [med]
  confirmed boolean not null default false,                 -- [high]
  active boolean not null default true,                     -- [high]
  times_used integer not null default 0,                    -- [med]
  source_chat_id text,                                      -- [low]
  source_message_id text,                                   -- [low]
  superseded_by uuid,                                       -- [med]
  -- embedding vector(1024)                                 -- [med] pgvector; left out of the local database
  created_at timestamptz not null default now(),            -- [med]
  updated_at timestamptz not null default now()             -- [high] loadAll orders memories by updated_at
);

create table if not exists memory_suppressions (
  id uuid primary key default gen_random_uuid(),            -- [low]
  workspace_id uuid not null references workspaces(id) on delete cascade,
  subject text,                                             -- [high]
  predicate text,                                           -- [high]
  value_hash text,                                          -- [high]
  created_at timestamptz not null default now()             -- [low]
);

create table if not exists owner_profile (
  workspace_id uuid primary key references workspaces(id) on delete cascade,  -- [med] upserted by workspace
  name text,                                                -- [high]
  language text,                                            -- [low]
  updated_at timestamptz not null default now()             -- [med]
);

create table if not exists chat_digests (
  chat_id text primary key,                                 -- [low] the Worker upserts by chat id ('general' or a uuid)
  workspace_id uuid not null references workspaces(id) on delete cascade,
  digest text,                                              -- [high]
  open_threads jsonb,                                       -- [med]
  covers_count integer,                                     -- [med]
  updated_at timestamptz not null default now()             -- [med]
);

create table if not exists ai_log (
  id uuid primary key default gen_random_uuid(),            -- [low]
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid,                                             -- [high]
  model text,                                               -- [high]
  input_tokens integer,                                     -- [high]
  output_tokens integer,                                    -- [high]
  latency_ms integer,                                       -- [high]
  created_at timestamptz not null default now()             -- [high] loadAll orders ai_log by created_at
);

-- ---------- the two security functions every rule depends on (ASSUMED bodies) ----------
create or replace function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspaces w where w.id = ws and w.owner_id = auth.uid())
      or exists (select 1 from members m where m.workspace_id = ws
                 and (m.user_id = auth.uid() or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))));
$$;

create or replace function public.can_write(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from workspaces w where w.id = ws and w.owner_id = auth.uid())
      or exists (select 1 from members m where m.workspace_id = ws and m.role in ('owner','manager')
                 and (m.user_id = auth.uid() or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))));
$$;

-- ---------- row-level security (ASSUMED, in the style of sql/ops.sql: members read, writers write) ----------
alter table workspaces enable row level security;
drop policy if exists workspaces_select on workspaces;
create policy workspaces_select on workspaces for select using (owner_id = auth.uid() or public.is_member(id));
drop policy if exists workspaces_insert on workspaces;
create policy workspaces_insert on workspaces for insert with check (owner_id = auth.uid());   -- the open path of fix 16
drop policy if exists workspaces_update on workspaces;
create policy workspaces_update on workspaces for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists workspaces_delete on workspaces;
create policy workspaces_delete on workspaces for delete using (owner_id = auth.uid());

alter table members enable row level security;
drop policy if exists members_select on members;
create policy members_select on members for select using (public.is_member(workspace_id) or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists members_insert on members;
create policy members_insert on members for insert with check (public.can_write(workspace_id));
drop policy if exists members_update on members;
create policy members_update on members for update
  using (public.can_write(workspace_id) or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
  with check (public.can_write(workspace_id) or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists members_delete on members;
create policy members_delete on members for delete using (public.can_write(workspace_id));

do $$ declare t text; begin
  foreach t in array array['houses','agencies','bookings','expenses','tasks','chats','messages','facts','memories','memory_suppressions','owner_profile','chat_digests','ai_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I_select on %I', t, t);
    execute format('create policy %I_select on %I for select using (public.is_member(workspace_id))', t, t);
    execute format('drop policy if exists %I_write on %I', t, t);
    execute format('create policy %I_write on %I for all using (public.can_write(workspace_id)) with check (public.can_write(workspace_id))', t, t);
    execute format('alter table %I replica identity full', t);
    begin execute format('alter publication supabase_realtime add table %I', t); exception when duplicate_object then null; when undefined_object then null; end;
  end loop;
end $$;

-- ---------- storage bucket 'files' (ASSUMED): objects live under '<workspace_id>/<folder>/<uuid>.<ext>' ----------
do $$ begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name) values ('files', 'files') on conflict do nothing;
    execute 'drop policy if exists files_select on storage.objects';
    execute $p$create policy files_select on storage.objects for select using (bucket_id = 'files' and public.is_member(((storage.foldername(name))[1])::uuid))$p$;
    execute 'drop policy if exists files_insert on storage.objects';
    execute $p$create policy files_insert on storage.objects for insert with check (bucket_id = 'files' and public.can_write(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

-- ---------- OPEN QUESTIONS FOR THE LIVE DATABASE (most risky first) ----------
--  1. The bodies of is_member() and can_write(), and whether row-level security is ON for every table above
--     and for storage.objects. Until check-security.sql is read, the security review is unfinished.
--  2. Who may insert into workspaces and members (the open "create a workspace" path, fix 16).
--  3. bookings.payments and bookings.extras: jsonb (assumed) or json; null allowed or not.
--  4. Money columns: integer or bigint. The new SQL functions cast to bigint, so either works.
--  5. guests.photo_path: used by site/ops.js but missing from the transcribed sql/ops.sql.
--  6. agencies.contact_email / contact_phone: read by the assistant core, never written by the site.
--  7. chats.id and messages.chat_id: uuid (assumed) or text. chat_digests.chat_id: text (assumed).
--  8. memories.embedding (pgvector) and the rpc match_memories(ws, query, k): assumed to exist on live.
--  9. Any trigger or function on live that this file does not know about (check-schema.sql query 3).
