-- Casa OS migration 030: ONE place for contacts, and a table for notes and standing rules (fix 24).
--
-- Before: phone numbers, emails and "who is who" were spread over facts, guests, agencies and memories.
-- After:  contacts holds every person and company. notes holds villa notes and the owner's standing rules.
--         tasks.contact_id links a job to the person who does it.
-- Adds two tables and one column, then FILLS the new tables from what is already there. It changes and
-- deletes nothing in the old tables. Requires 010_helpers.sql (casa_fold).
--
-- Safe to re-run, also later: every filled row remembers where it came from (source_ref), so a second run
-- adds only what is new since the first (something the old assistant was told in between) and never brings
-- back a contact that was renamed or removed in Settings.
--
-- How people are carried over (each rule exists because the review of 29 November 2026 found the opposite):
--   * every agency and every guest record becomes its own contact; two guests called Smith stay two contacts;
--   * a person from the old assistant's facts or memories ("Maria is the cleaner", "Ophelia is my mum", a
--     WhatsApp number) is merged INTO a guest or agency of the same name only when nothing says they are
--     someone else: the person has no role, or the role is "guest", and exactly one such record exists.
--     "Maria the cleaner" and the guest Maria stay two contacts, so the assistant asks which one;
--   * what the owner told the old assistant to remember and that is not about a person becomes a note.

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
-- Where a filled row came from ('agency:<id>', 'guest:<id>', 'person:<name>', 'fact:<id>', 'memory:<id>'). Empty for
-- rows made in the app. It is what makes a second run of this file add nothing twice.
alter table contacts add column if not exists source_ref text;
alter table notes add column if not exists source_ref text;
create index if not exists contacts_source on contacts (workspace_id, source_ref) where source_ref is not null;

-- Grants. A Supabase project either gives a new table in "public" to everyone with every privilege (the old default,
-- still in force on live on 30 November 2026: sql/observed/check-2-2026-11-30.txt), or to nobody (the default since
-- changelog 45329). This file relies on neither: it first takes away whatever the project gave by itself, then grants
-- exactly what is meant. A grant only opens the table; the row rules still decide which rows. Nothing goes to "anon".
revoke all on public.contacts, public.notes from anon, authenticated;
grant select, insert, update, delete on public.contacts, public.notes to authenticated, service_role;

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
-- 1. Every agency is a contact (to_jsonb: contact_email / contact_phone may or may not exist on the live table).
insert into contacts (workspace_id, name, kind, phone, email, agency_id, source_ref)
select a.workspace_id, a.name, 'agency',
       nullif(btrim(coalesce(to_jsonb(a) ->> 'contact_phone', '')), ''), nullif(btrim(coalesce(to_jsonb(a) ->> 'contact_email', '')), ''),
       a.id, 'agency:' || a.id
from agencies a
where public.casa_fold(a.name) <> ''
  and not exists (select 1 from contacts c where c.agency_id = a.id or c.source_ref = 'agency:' || a.id);

-- 2. Every guest record is a contact. Two guests with the same name are two people.
insert into contacts (workspace_id, name, kind, phone, email, guest_id, source_ref)
select g.workspace_id, g.name, 'guest', nullif(btrim(coalesce(g.phone, '')), ''), nullif(btrim(coalesce(g.email, '')), ''), g.id, 'guest:' || g.id
from guests g
where public.casa_fold(g.name) <> ''
  and not exists (select 1 from contacts c where c.guest_id = g.id or c.source_ref = 'guest:' || g.id);

-- 3. People the old assistant was told about, one per workspace and name, from its facts and its memories.
do $fill$
declare p record; v_hosts integer; v_host uuid; v_plain boolean;
begin
  for p in
    with cand as (
      -- facts with value.people_name ("Bob is the gardener")
      select f.workspace_id, f.value ->> 'people_name' as name,
             case when f.value ->> 'people_role' ilike 'vendor:%' then 'vendor' when f.value ->> 'people_role' ilike 'guest%' then 'guest' else 'other' end as kind,
             nullif(btrim(regexp_replace(replace(coalesce(f.value ->> 'people_role', ''), '_', ' '), '^vendor:', '')), '') as role,
             nullif(f.value ->> 'phone', '') as phone, nullif(f.value ->> 'email', '') as email, 1 as prio
      from facts f
      where f.active and jsonb_typeof(f.value) = 'object' and coalesce(f.value ->> 'people_name', '') <> ''
      union all
      -- memories of kind relationship ("Ophelia is my mum", "Carlos is my plumber"): what the live Worker writes today
      select m.workspace_id, m.subject, 'other',
             nullif(btrim(case when m.predicate = 'role' then coalesce(case when jsonb_typeof(m.value) = 'object' then m.value ->> 'people_role' else m.value #>> '{}' end, '')
                               else replace(m.predicate, '_', ' ') end), ''),
             null, null, 2
      from memories m
      where m.active and m.confirmed and m.kind = 'relationship' and coalesce(m.subject, '') <> ''
      union all
      -- addresses kept after "send a message": facts with value {channel, to}, label "<name> WhatsApp: <to>" / "<name> email: <to>"
      select f.workspace_id, btrim(regexp_replace(f.label, '\s+(WhatsApp|email):.*$', '', 'i')), 'other', null,
             case when f.value ->> 'channel' = 'whatsapp' then nullif(f.value ->> 'to', '') end,
             case when f.value ->> 'channel' = 'email' then nullif(f.value ->> 'to', '') end, 3
      from facts f
      where f.active and jsonb_typeof(f.value) = 'object' and f.value ? 'to' and f.value ? 'channel'
        and coalesce(f.value ->> 'people_name', '') = '' and f.label ~* '\s(WhatsApp|email):'
      union all
      -- contact memories the owner confirmed (a phone number, an email address)
      select m.workspace_id, m.subject, 'other', null,
             case when m.predicate = 'phone' then nullif(m.value #>> '{}', '') end,
             case when m.predicate = 'email' then nullif(m.value #>> '{}', '') end, 4
      from memories m
      where m.active and m.confirmed and m.kind = 'contact' and m.predicate in ('phone', 'email') and coalesce(m.subject, '') <> ''
    )
    select c.workspace_id, public.casa_fold(c.name) as fold,
           (array_agg(c.name order by c.prio))[1] as name,
           (array_agg(c.kind order by (c.kind = 'other'), c.prio))[1] as kind,
           (array_agg(c.role order by c.prio) filter (where c.role is not null))[1] as role,
           (array_agg(c.phone order by c.prio) filter (where c.phone is not null))[1] as phone,
           (array_agg(c.email order by c.prio) filter (where c.email is not null))[1] as email
    from cand c
    where public.casa_fold(c.name) <> ''
    group by c.workspace_id, public.casa_fold(c.name)
  loop
    -- carried on an earlier run (and since renamed or removed, perhaps): never again
    if exists (select 1 from contacts c where c.workspace_id = p.workspace_id and c.source_ref = 'person:' || p.fold) then continue; end if;
    -- "plain": nothing says this person is someone other than the guest or agency of the same name
    v_plain := p.role is null or p.role ~* '^guests?$';
    select count(*), (array_agg(c.id))[1] into v_hosts, v_host
      from contacts c
     where c.workspace_id = p.workspace_id and c.deleted_at is null and public.casa_fold(c.name) = p.fold
       and (c.guest_id is not null or c.agency_id is not null);
    if v_plain and v_hosts = 1 then
      -- the same person: the guest or agency contact gets what it lacks, and is not overwritten
      update contacts set phone = coalesce(phone, p.phone), email = coalesce(email, p.email), updated_at = now()
       where id = v_host and ((phone is null and p.phone is not null) or (email is null and p.email is not null));
      continue;
    end if;
    -- a person of that name who is not a guest or agency record is already there
    if exists (select 1 from contacts c where c.workspace_id = p.workspace_id and c.deleted_at is null
                and public.casa_fold(c.name) = p.fold and c.guest_id is null and c.agency_id is null) then continue; end if;
    insert into contacts (workspace_id, name, kind, role, phone, email, source_ref)
    values (p.workspace_id, p.name, p.kind, case when p.role ~* '^guests?$' then null else p.role end, p.phone, p.email, 'person:' || p.fold);
  end loop;
end $fill$;

-- Keep contacts in step with the forms from now on: an agency or a guest added in a form is a contact the assistant
-- can find. Runs with the rights of the person who made the change (row-level security still applies).
create or replace function public.casa_contact_sync() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_n integer; v_id uuid;
begin
  if current_setting('casa.no_contact_sync', true) = '1' then
    if tg_op = 'DELETE' then return old; end if; return new;
  end if;
  if tg_table_name = 'agencies' then
    if tg_op = 'INSERT' then
      if exists (select 1 from contacts c where c.agency_id = new.id) then return new; end if;
      -- A contact of that name that is nobody else yet (no role, not a guest, not another agency) IS this agency:
      -- it is adopted, so the assistant does not find two "Blue Door" afterwards. Only when exactly one fits.
      select count(*), (array_agg(c.id))[1] into v_n, v_id from contacts c
       where c.workspace_id = new.workspace_id and c.deleted_at is null and c.agency_id is null and c.guest_id is null
         and public.casa_fold(c.name) = public.casa_fold(new.name) and (c.kind = 'agency' or (c.kind = 'other' and coalesce(btrim(c.role), '') = ''));
      if v_n = 1 then
        update contacts set agency_id = new.id, kind = 'agency', updated_at = now(),
               phone = coalesce(nullif(btrim(coalesce(to_jsonb(new) ->> 'contact_phone', '')), ''), phone),
               email = coalesce(nullif(btrim(coalesce(to_jsonb(new) ->> 'contact_email', '')), ''), email)
         where id = v_id;
      else
        insert into contacts (workspace_id, name, kind, phone, email, agency_id)
        values (new.workspace_id, new.name, 'agency', nullif(btrim(coalesce(to_jsonb(new) ->> 'contact_phone', '')), ''), nullif(btrim(coalesce(to_jsonb(new) ->> 'contact_email', '')), ''), new.id);
      end if;
    elsif tg_op = 'UPDATE' then
      if new.name is distinct from old.name then
        update contacts set name = new.name, updated_at = now() where agency_id = new.id and name = old.name;
      end if;
      -- the Agencies form holds a phone and an email for the agency: the contact follows when they are filled in or changed
      if to_jsonb(new) -> 'contact_phone' is distinct from to_jsonb(old) -> 'contact_phone' or to_jsonb(new) -> 'contact_email' is distinct from to_jsonb(old) -> 'contact_email' then
        update contacts set phone = coalesce(nullif(btrim(coalesce(to_jsonb(new) ->> 'contact_phone', '')), ''), phone),
                            email = coalesce(nullif(btrim(coalesce(to_jsonb(new) ->> 'contact_email', '')), ''), email), updated_at = now()
         where agency_id = new.id;
      end if;
    else
      update contacts set deleted_at = coalesce(deleted_at, now()), updated_at = now() where agency_id = old.id;
      return old;
    end if;
  elsif tg_table_name = 'guests' then
    if tg_op = 'INSERT' then
      if coalesce(btrim(new.name), '') = '' or exists (select 1 from contacts c where c.guest_id = new.id) then return new; end if;
      -- The old assistant left "Dupont, guest" behind for every booking it made. When that guest gets a real guest
      -- record, the contact is adopted. Never a contact with a role ("Maria, cleaner") or one that is an agency.
      select count(*), (array_agg(c.id))[1] into v_n, v_id from contacts c
       where c.workspace_id = new.workspace_id and c.deleted_at is null and c.agency_id is null and c.guest_id is null
         and public.casa_fold(c.name) = public.casa_fold(new.name) and (c.kind = 'guest' or (c.kind = 'other' and coalesce(btrim(c.role), '') = ''));
      if v_n = 1 then
        update contacts set guest_id = new.id, kind = 'guest', updated_at = now(),
               phone = coalesce(nullif(btrim(coalesce(new.phone, '')), ''), phone),
               email = coalesce(nullif(btrim(coalesce(new.email, '')), ''), email)
         where id = v_id;
      else
        insert into contacts (workspace_id, name, kind, phone, email, guest_id)
        values (new.workspace_id, new.name, 'guest', nullif(btrim(coalesce(new.phone, '')), ''), nullif(btrim(coalesce(new.email, '')), ''), new.id);
      end if;
    elsif tg_op = 'UPDATE' then
      if new.name is distinct from old.name or new.phone is distinct from old.phone or new.email is distinct from old.email then
        update contacts set name = new.name,
               phone = coalesce(nullif(btrim(coalesce(new.phone, '')), ''), phone),
               email = coalesce(nullif(btrim(coalesce(new.email, '')), ''), email), updated_at = now()
         where guest_id = new.id;
      end if;
    else
      update contacts set deleted_at = coalesce(deleted_at, now()), updated_at = now() where guest_id = old.id;
      return old;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists casa_contact_sync on agencies;
create trigger casa_contact_sync after insert or update on agencies for each row execute function public.casa_contact_sync();
drop trigger if exists casa_contact_gone on agencies;
create trigger casa_contact_gone before delete on agencies for each row execute function public.casa_contact_sync();
do $$ begin
  if to_regclass('public.guests') is not null then
    execute 'drop trigger if exists casa_contact_sync on guests';
    execute 'create trigger casa_contact_sync after insert or update on guests for each row execute function public.casa_contact_sync()';
    execute 'drop trigger if exists casa_contact_gone on guests';
    execute 'create trigger casa_contact_gone before delete on guests for each row execute function public.casa_contact_sync()';
  end if;
end $$;

-- A job's link to a contact follows the name on the job. The To-do form writes only the name ("assignee"); when it
-- gives the job to someone else, or to nobody, the link must not keep pointing at the first person (his WhatsApp
-- to-do list would still show a job that is no longer his). A write that sets the link itself is left alone.
create or replace function public.casa_task_contact() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_n integer; v_id uuid;
begin
  if tg_op = 'UPDATE' and (new.assignee is not distinct from old.assignee or new.contact_id is distinct from old.contact_id) then return new; end if;
  if tg_op = 'INSERT' and new.contact_id is not null then return new; end if;
  if coalesce(btrim(new.assignee), '') = '' then new.contact_id := null; return new; end if;
  select count(*), (array_agg(c.id))[1] into v_n, v_id from contacts c
   where c.workspace_id = new.workspace_id and c.deleted_at is null and public.casa_fold(c.name) = public.casa_fold(new.assignee);
  new.contact_id := case when v_n = 1 then v_id else null end;
  return new;
end $$;
drop trigger if exists casa_task_contact on tasks;
create trigger casa_task_contact before insert or update on tasks for each row execute function public.casa_task_contact();

-- link a job to its person where the name matches exactly one contact
update tasks t set contact_id = c.id
from contacts c
where t.contact_id is null and coalesce(t.assignee, '') <> '' and c.workspace_id = t.workspace_id and c.deleted_at is null
  and public.casa_fold(c.name) = public.casa_fold(t.assignee)
  and (select count(*) from contacts c2 where c2.workspace_id = t.workspace_id and c2.deleted_at is null
        and public.casa_fold(c2.name) = public.casa_fold(t.assignee)) = 1;

-- ---------- fill notes ----------
-- What the old assistant was told to remember and that is not about a person. A standing rule ("White Angel is
-- always 15%") becomes a rule; anything else it was told to keep ("the gate code at Sol is 4321") becomes a note.
insert into notes (workspace_id, kind, body, source_ref)
select f.workspace_id, 'rule', f.label, 'fact:' || f.id
from facts f
where f.active and coalesce(btrim(f.label), '') <> ''
  -- coalesce: a fact with no value at all (typed into Settings by hand) must not fall through SQL's NULL logic
  and not coalesce(jsonb_typeof(f.value) = 'object' and (coalesce(f.value ->> 'people_name', '') <> '' or (f.value ? 'to' and f.value ? 'channel')), false)
  and not exists (select 1 from notes n where n.workspace_id = f.workspace_id and (n.source_ref = 'fact:' || f.id or n.body = f.label));

insert into notes (workspace_id, kind, body, source_ref)
select m.workspace_id, case when m.kind in ('rule', 'procedure') then 'rule' else 'note' end, m.text, 'memory:' || m.id
from memories m
where m.active and m.confirmed and m.kind not in ('contact', 'relationship') and coalesce(btrim(m.text), '') <> ''
  and not exists (select 1 from notes n where n.workspace_id = m.workspace_id and (n.source_ref = 'memory:' || m.id or n.body = m.text));

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 30));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
