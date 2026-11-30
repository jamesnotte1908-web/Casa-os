-- Casa OS: the LIVE database as it was on 29 November 2026 (Postgres 17.6), written out as SQL.
-- Source: the output of sql/check-all.sql that James ran, kept in sql/observed/check-all-2026-11-29.txt.
-- A test (tests/schema-observed.test.mjs) builds a database from this file, runs the same check on it and compares the
-- result with that output, table by table: columns, types, defaults, constraints, policies and triggers must be identical.
--
-- NEVER RUN THIS ON LIVE. It describes what is already there. It exists so that every migration and every test runs
-- against the real layout. It replaces sql/schema-inferred.sql, which was a reconstruction from the code.
--
-- What the check could not show, and is therefore ASSUMED here: the bodies of touch_updated_at() and
-- match_memories(), and the indexes. The body of my_email() was read on 30 November 2026 (sql/check-2.sql,
-- sql/observed/check-2-2026-11-30.txt) and is the one below. The "vector" extension is installed on live (in the public schema); where it is
-- not available (the local test database) memories.embedding is created as text.

create or replace function public.my_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;   -- as observed on live

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;           -- ASSUMED body

create table workspaces (
  id uuid not null default gen_random_uuid(),
  name text not null,
  owner_id uuid not null,
  created_at timestamptz not null default now(),
  constraint workspaces_pkey primary key (id),
  constraint workspaces_owner_id_fkey foreign key (owner_id) references auth.users(id) on delete cascade
);

create table houses (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  name text not null,
  short_name text not null,
  description text,
  photo_path text,
  accent text not null default '#2F5D74',
  notes text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint houses_pkey primary key (id),
  constraint houses_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table agencies (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  name text not null,
  commission_bps integer,
  created_at timestamptz not null default now(),
  contact_email text,
  contact_phone text,
  constraint agencies_pkey primary key (id),
  constraint agencies_workspace_id_name_key unique (workspace_id, name),
  constraint agencies_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table guests (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  name text not null,
  email text,
  phone text,
  vip boolean not null default false,
  preferences jsonb not null default '[]'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  photo_path text,
  constraint guests_pkey primary key (id),
  constraint guests_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table bookings (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  house_id uuid not null,
  status text not null default 'option',
  guest_name text not null default 'No name yet',
  guest_count integer,
  friend boolean not null default false,
  agency_id uuid,
  arrival date not null,
  departure date not null,
  rent_cents bigint not null default 0,
  commission_bps integer,
  commission_cents bigint not null default 0,
  deposit_cents bigint not null default 0,
  notes text,
  extras jsonb not null default '[]'::jsonb,
  payments jsonb not null default '[]'::jsonb,
  source text not null default 'manual',
  needs_review boolean not null default false,
  deleted_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check_in_time text default '15:00',
  check_out_time text default '11:00',
  source_channel text default 'direct',
  ops_status text,
  guest_id uuid,
  constraint bookings_pkey primary key (id),
  constraint bookings_check check (departure > arrival),
  constraint bookings_status_check check (status = any (array['enquiry', 'option', 'confirmed', 'in_stay', 'completed', 'cancelled'])),
  constraint bookings_agency_id_fkey foreign key (agency_id) references agencies(id) on delete set null,
  constraint bookings_created_by_fkey foreign key (created_by) references auth.users(id),
  constraint bookings_guest_fk foreign key (guest_id) references guests(id) on delete set null,
  constraint bookings_house_id_fkey foreign key (house_id) references houses(id) on delete cascade,
  constraint bookings_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);
create trigger bookings_touch before update on bookings for each row execute function touch_updated_at();

create table stay_events (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  booking_id uuid not null,
  name text not null,
  date date,
  start_time text,
  end_time text,
  location text,
  guest_count integer,
  notes text,
  status text not null default 'planned',
  created_at timestamptz not null default now(),
  constraint stay_events_pkey primary key (id),
  constraint stay_events_status_check check (status = any (array['planned', 'confirmed', 'done', 'cancelled'])),
  constraint stay_events_booking_id_fkey foreign key (booking_id) references bookings(id) on delete cascade,
  constraint stay_events_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table guest_services (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  booking_id uuid not null,
  event_id uuid,
  name text not null,
  date date,
  time text,
  provider text,
  status text not null default 'requested',
  cost_cents bigint,
  price_cents bigint,
  notes text,
  created_at timestamptz not null default now(),
  constraint guest_services_pkey primary key (id),
  constraint guest_services_status_check check (status = any (array['requested', 'booked', 'confirmed', 'delivered', 'cancelled'])),
  constraint guest_services_booking_id_fkey foreign key (booking_id) references bookings(id) on delete cascade,
  constraint guest_services_event_fk foreign key (event_id) references stay_events(id) on delete set null,
  constraint guest_services_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table stay_tasks (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  booking_id uuid not null,
  event_id uuid,
  phase text not null,
  title text not null,
  status text not null default 'pending',
  assignee text,
  due_at timestamptz,
  note text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint stay_tasks_pkey primary key (id),
  constraint stay_tasks_phase_check check (phase = any (array['checkin', 'checkout', 'event', 'other'])),
  constraint stay_tasks_status_check check (status = any (array['pending', 'in_progress', 'completed', 'problem'])),
  constraint stay_tasks_booking_id_fkey foreign key (booking_id) references bookings(id) on delete cascade,
  constraint stay_tasks_event_fk foreign key (event_id) references stay_events(id) on delete cascade,
  constraint stay_tasks_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table guest_requests (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  booking_id uuid not null,
  text text not null,
  status text not null default 'received',
  assignee text,
  requested_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now(),
  constraint guest_requests_pkey primary key (id),
  constraint guest_requests_status_check check (status = any (array['received', 'assigned', 'in_progress', 'completed'])),
  constraint guest_requests_booking_id_fkey foreign key (booking_id) references bookings(id) on delete cascade,
  constraint guest_requests_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table expenses (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  house_id uuid,
  category text not null default 'other',
  vendor text,
  description text not null default '',
  gross_cents bigint not null,
  net_cents bigint,
  vat_cents bigint,
  vat_bps integer,
  method text,
  date date not null,
  invoice_number text,
  receipt_path text,
  source text not null default 'manual',
  needs_review boolean not null default false,
  deleted_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expenses_pkey primary key (id),
  constraint expenses_created_by_fkey foreign key (created_by) references auth.users(id),
  constraint expenses_house_id_fkey foreign key (house_id) references houses(id) on delete set null,
  constraint expenses_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);
create trigger expenses_touch before update on expenses for each row execute function touch_updated_at();

create table tasks (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  house_id uuid,
  title text not null,
  category text,
  assignee text,
  due date,
  priority text not null default 'normal',
  status text not null default 'open',
  completed_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint tasks_pkey primary key (id),
  constraint tasks_status_check check (status = any (array['open', 'done'])),
  constraint tasks_house_id_fkey foreign key (house_id) references houses(id) on delete set null,
  constraint tasks_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table chats (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  name text not null default 'General',
  created_by uuid,
  created_at timestamptz not null default now(),
  state jsonb,
  constraint chats_pkey primary key (id),
  constraint chats_created_by_fkey foreign key (created_by) references auth.users(id),
  constraint chats_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table messages (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  house_id uuid,
  user_id uuid,
  role text not null,
  kind text not null default 'text',
  body jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  chat_id uuid,
  constraint messages_pkey primary key (id),
  constraint messages_role_check check (role = any (array['user', 'app'])),
  constraint messages_chat_id_fkey foreign key (chat_id) references chats(id) on delete cascade,
  constraint messages_house_id_fkey foreign key (house_id) references houses(id) on delete set null,
  constraint messages_user_id_fkey foreign key (user_id) references auth.users(id),
  constraint messages_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table facts (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  label text not null,
  scope text,
  scope_id text,
  key text,
  value jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  corrections integer not null default 0,
  constraint facts_pkey primary key (id),
  constraint facts_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

-- memories.embedding is vector(1024) on live. Without the extension (local tests) it is text; nothing in the new code reads it.
do $$
declare v_type text := case when exists (select 1 from pg_type where typname = 'vector') then 'vector(1024)' else 'text' end;
begin
  execute format($t$
    create table memories (
      id uuid not null default gen_random_uuid(),
      workspace_id uuid not null,
      kind text not null,
      subject text not null,
      subject_id uuid,
      predicate text not null,
      value jsonb,
      text text not null,
      embedding %s,
      confidence real not null default 1,
      confirmed boolean not null default true,
      source_chat_id uuid,
      source_message_id uuid,
      times_used integer not null default 0,
      times_corrected integer not null default 0,
      active boolean not null default true,
      superseded_by uuid,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint memories_pkey primary key (id),
      constraint memories_kind_check check (kind = any (array['fact', 'preference', 'relationship', 'rule', 'contact', 'procedure'])),
      constraint memories_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
    )$t$, v_type);
end $$;

create table memory_suppressions (
  workspace_id uuid not null,
  subject text not null,
  predicate text not null,
  value_hash text not null,
  created_at timestamptz not null default now(),
  constraint memory_suppressions_pkey primary key (workspace_id, subject, predicate, value_hash),
  constraint memory_suppressions_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table owner_profile (
  workspace_id uuid not null,
  name text,
  language text default 'English',
  timezone text default 'Europe/Madrid',
  style_notes text default '',
  updated_at timestamptz not null default now(),
  constraint owner_profile_pkey primary key (workspace_id),
  constraint owner_profile_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table chat_digests (
  chat_id text not null,
  workspace_id uuid not null,
  digest text not null default '',
  open_threads jsonb not null default '[]'::jsonb,
  covers_count integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint chat_digests_pkey primary key (chat_id),
  constraint chat_digests_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table ai_log (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid,
  model text,
  input_tokens integer,
  output_tokens integer,
  latency_ms integer,
  created_at timestamptz not null default now(),
  constraint ai_log_pkey primary key (id),
  constraint ai_log_user_id_fkey foreign key (user_id) references auth.users(id),
  constraint ai_log_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table members (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  email text not null,
  role text not null,
  user_id uuid,
  created_at timestamptz not null default now(),
  constraint members_pkey primary key (id),
  constraint members_workspace_id_email_key unique (workspace_id, email),
  constraint members_role_check check (role = any (array['owner', 'manager', 'viewer'])),
  constraint members_user_id_fkey foreign key (user_id) references auth.users(id) on delete set null,
  constraint members_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

create table house_default_tasks (
  id uuid not null default gen_random_uuid(),
  workspace_id uuid not null,
  house_id uuid not null,
  phase text not null,
  title text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint house_default_tasks_pkey primary key (id),
  constraint house_default_tasks_phase_check check (phase = any (array['checkin', 'checkout'])),
  constraint house_default_tasks_house_id_fkey foreign key (house_id) references houses(id) on delete cascade,
  constraint house_default_tasks_workspace_id_fkey foreign key (workspace_id) references workspaces(id) on delete cascade
);

-- ---------- the two functions every rule depends on: bodies exactly as live returned them ----------
create or replace function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select exists (select 1 from workspaces w where w.id = ws and w.owner_id = auth.uid())
  or exists (
    select 1 from members m where m.workspace_id = ws
      and (m.user_id = auth.uid() or lower(m.email) = public.my_email())
  );
$function$;

create or replace function public.can_write(ws uuid) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select exists (select 1 from workspaces w where w.id = ws and w.owner_id = auth.uid())
  or exists (
    select 1 from members m where m.workspace_id = ws and m.role in ('owner','manager')
      and (m.user_id = auth.uid() or lower(m.email) = public.my_email())
  );
$function$;

-- ---------- row-level security: on for every table; members read, writers write ----------
do $$ declare t text; begin
  foreach t in array array['agencies', 'ai_log', 'bookings', 'chat_digests', 'chats', 'expenses', 'facts', 'guest_requests', 'guest_services', 'guests',
                           'house_default_tasks', 'houses', 'members', 'memories', 'memory_suppressions', 'messages', 'owner_profile', 'stay_events', 'stay_tasks', 'tasks'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (public.is_member(workspace_id))', t || '_select', t);
    execute format('create policy %I on %I for all using (public.can_write(workspace_id)) with check (public.can_write(workspace_id))', t || '_write', t);
  end loop;
end $$;
-- an invited person links his login to his member row. As written on live this policy lets him change ANY column
-- of that row, role and workspace included: see sql/migrations/005_members_guard.sql.
create policy members_claim on members for update using (lower(email) = public.my_email()) with check (lower(email) = public.my_email());

alter table workspaces enable row level security;
create policy ws_insert on workspaces for insert with check (owner_id = auth.uid());
create policy ws_select on workspaces for select using (owner_id = auth.uid() or public.is_member(id));
create policy ws_update on workspaces for update using (owner_id = auth.uid());

-- ---------- storage: the bucket "files", path <workspace id>/<folder>/<file> ----------
do $$ begin
  if to_regclass('storage.objects') is not null then
    execute 'alter table storage.objects enable row level security';
    execute $p$create policy files_delete on storage.objects for delete using (bucket_id = 'files' and public.can_write(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy files_read on storage.objects for select using (bucket_id = 'files' and public.is_member(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy files_update on storage.objects for update using (bucket_id = 'files' and public.can_write(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy files_write on storage.objects for insert with check (bucket_id = 'files' and public.can_write(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;
