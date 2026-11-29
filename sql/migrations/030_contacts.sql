-- Casa OS migration 030: ONE place for contacts, and a table for notes and standing rules (fix 24).
--
-- Before: phone numbers, emails and "who is who" were spread over facts, guests, agencies and memories.
-- After:  contacts holds every person and company. notes holds villa notes and the owner's standing rules.
--         tasks.contact_id links a job to the person who does it.
-- Adds two tables and one column, then FILLS the new tables from what is already there. It changes and
-- deletes nothing in the old tables. Safe to re-run (a contact or note that already exists is skipped).
-- Requires 010_helpers.sql (casa_fold).

create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  kind text not null default 'other' check (kind in ('guest', 'staff', 'vendor', 'agency', 'owner', 'other')),
  role text,                    -- free text: gardener, cleaner, plumber
  phone text,
  email text,
  notes text,
  guest_id uuid references guests(id) on delete set null,
  agency_id uuid references agencies(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists contacts_ws_name on contacts (workspace_id, public.casa_fold(name));

create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  house_id uuid references houses(id) on delete cascade,   -- null = all villas
  kind text not null default 'note' check (kind in ('note', 'rule')),
  body text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists notes_ws on notes (workspace_id, kind);

alter table tasks add column if not exists contact_id uuid references contacts(id) on delete set null;

-- security + realtime, same pattern as ops.sql: members read, writers write
do $$ declare t text; begin
  foreach t in array array['contacts', 'notes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I_select on %I', t, t);
    execute format('create policy %I_select on %I for select using (public.is_member(workspace_id))', t, t);
    execute format('drop policy if exists %I_write on %I', t, t);
    execute format('create policy %I_write on %I for all using (public.can_write(workspace_id)) with check (public.can_write(workspace_id))', t, t);
    execute format('alter table %I replica identity full', t);
    begin execute format('alter publication supabase_realtime add table %I', t); exception when duplicate_object then null; when undefined_object then null; end;
  end loop;
end $$;

-- ---------- fill contacts ----------
-- Candidates from every old place, best source first. One contact per workspace and folded name;
-- phone, email, role and links are taken from the best source that has them.
with cand as (
  -- 1. agencies (to_jsonb: contact_email / contact_phone may or may not exist on the live table)
  select a.workspace_id, a.name, 'agency'::text as kind, null::text as role,
         nullif(to_jsonb(a) ->> 'contact_phone', '') as phone, nullif(to_jsonb(a) ->> 'contact_email', '') as email,
         null::uuid as guest_id, a.id as agency_id, 1 as prio
  from agencies a
  union all
  -- 2. guests
  select g.workspace_id, g.name, 'guest', null, nullif(g.phone, ''), nullif(g.email, ''), g.id, null, 2
  from guests g
  union all
  -- 3. people the assistant was told about: facts with value.people_name
  select f.workspace_id, f.value ->> 'people_name',
         case when f.value ->> 'people_role' ilike 'vendor:%' then 'vendor'
              when f.value ->> 'people_role' ilike 'guest%' then 'guest'
              else 'other' end,
         nullif(regexp_replace(replace(coalesce(f.value ->> 'people_role', ''), '_', ' '), '^vendor:', ''), ''),
         nullif(f.value ->> 'phone', ''), nullif(f.value ->> 'email', ''), null, null, 3
  from facts f
  where f.active and jsonb_typeof(f.value) = 'object' and coalesce(f.value ->> 'people_name', '') <> ''
  union all
  -- 4. addresses kept after "send a message": facts with value {channel, to}, label "<name> WhatsApp: <to>" / "<name> email: <to>"
  select f.workspace_id, btrim(regexp_replace(f.label, '\s+(WhatsApp|email):.*$', '', 'i')), 'other', null,
         case when f.value ->> 'channel' = 'whatsapp' then nullif(f.value ->> 'to', '') end,
         case when f.value ->> 'channel' = 'email' then nullif(f.value ->> 'to', '') end, null, null, 4
  from facts f
  where f.active and jsonb_typeof(f.value) = 'object' and f.value ? 'to' and f.value ? 'channel'
    and coalesce(f.value ->> 'people_name', '') = '' and f.label ~* '\s(WhatsApp|email):'
  union all
  -- 5. contact memories the owner confirmed
  select m.workspace_id, m.subject, 'other', null,
         case when m.predicate = 'phone' then nullif(m.value #>> '{}', '') end,
         case when m.predicate = 'email' then nullif(m.value #>> '{}', '') end, null, null, 5
  from memories m
  where m.active and m.confirmed and m.kind = 'contact' and m.predicate in ('phone', 'email') and coalesce(m.subject, '') <> ''
),
merged as (
  select c.workspace_id, public.casa_fold(c.name) as fold,
         (array_agg(c.name order by c.prio))[1] as name,
         (array_agg(c.kind order by c.prio))[1] as kind,
         (array_agg(c.role order by c.prio) filter (where c.role is not null))[1] as role,
         (array_agg(c.phone order by c.prio) filter (where c.phone is not null))[1] as phone,
         (array_agg(c.email order by c.prio) filter (where c.email is not null))[1] as email,
         (array_agg(c.guest_id order by c.prio) filter (where c.guest_id is not null))[1] as guest_id,
         (array_agg(c.agency_id order by c.prio) filter (where c.agency_id is not null))[1] as agency_id
  from cand c
  where public.casa_fold(c.name) <> ''
  group by c.workspace_id, public.casa_fold(c.name)
)
insert into contacts (workspace_id, name, kind, role, phone, email, guest_id, agency_id)
select m.workspace_id, m.name, m.kind, m.role, m.phone, m.email, m.guest_id, m.agency_id
from merged m
where not exists (select 1 from contacts x where x.workspace_id = m.workspace_id and public.casa_fold(x.name) = m.fold);

-- link a job to its person where the name matches exactly one contact
update tasks t set contact_id = c.id
from contacts c
where t.contact_id is null and coalesce(t.assignee, '') <> '' and c.workspace_id = t.workspace_id and c.deleted_at is null
  and public.casa_fold(c.name) = public.casa_fold(t.assignee)
  and (select count(*) from contacts c2 where c2.workspace_id = t.workspace_id and c2.deleted_at is null
        and public.casa_fold(c2.name) = public.casa_fold(t.assignee)) = 1;

-- ---------- fill notes ----------
-- What the old assistant was told to remember and that is not about a person becomes a standing rule.
insert into notes (workspace_id, kind, body)
select f.workspace_id, 'rule', f.label
from facts f
where f.active and coalesce(btrim(f.label), '') <> ''
  -- coalesce: a fact with no value at all (typed into Settings by hand) must not fall through SQL's NULL logic
  and not coalesce(jsonb_typeof(f.value) = 'object' and (coalesce(f.value ->> 'people_name', '') <> '' or (f.value ? 'to' and f.value ? 'channel')), false)
  and not exists (select 1 from notes n where n.workspace_id = f.workspace_id and n.body = f.label);

insert into notes (workspace_id, kind, body)
select m.workspace_id, 'rule', m.text
from memories m
where m.active and m.confirmed and m.kind in ('rule', 'procedure') and coalesce(btrim(m.text), '') <> ''
  and not exists (select 1 from notes n where n.workspace_id = m.workspace_id and n.body = m.text);

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 30));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
