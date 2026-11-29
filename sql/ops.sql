-- Casa OS — Operations Center. Paste into Supabase SQL Editor → Run once. Safe to re-run.

-- ---------- bookings: times, source, richer status ----------
alter table bookings add column if not exists check_in_time  text default '15:00';
alter table bookings add column if not exists check_out_time text default '11:00';
alter table bookings add column if not exists source_channel text default 'direct';   -- direct | airbnb | booking_com | agency | referral | returning | other
alter table bookings add column if not exists ops_status text;                          -- inquiry | tentative | confirmed | deposit_paid | preparing | checked_in | checked_out | completed | cancelled
alter table bookings add column if not exists guest_id uuid;
alter table bookings drop constraint if exists bookings_status_check;
alter table bookings add constraint bookings_status_check check (status in ('enquiry','option','confirmed','in_stay','completed','cancelled'));

-- ---------- guests: the person, with preferences that follow them ----------
create table if not exists guests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  email text, phone text,
  vip boolean not null default false,
  preferences jsonb not null default '[]',   -- [{key:'allergy'|'diet'|'children'|'mobility'|'bedroom'|'drinks'|'temperature'|'privacy'|'birthday'|'anniversary'|'other', value:text, severity:'info'|'warning'}]
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists guests_ws_name on guests(workspace_id, lower(name));
alter table bookings drop constraint if exists bookings_guest_fk;
alter table bookings add constraint bookings_guest_fk foreign key (guest_id) references guests(id) on delete set null;

-- ---------- villa default operational tasks ----------
create table if not exists house_default_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  house_id uuid not null references houses(id) on delete cascade,
  phase text not null check (phase in ('checkin','checkout')),
  title text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- ---------- per-stay operational tasks (copied from defaults, editable) ----------
create table if not exists stay_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  booking_id uuid not null references bookings(id) on delete cascade,
  event_id uuid,
  phase text not null check (phase in ('checkin','checkout','event','other')),
  title text not null,
  status text not null default 'pending' check (status in ('pending','in_progress','completed','problem')),
  assignee text,
  due_at timestamptz,
  note text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists stay_tasks_booking on stay_tasks(booking_id, phase);

-- ---------- guest services / extras (not expenses) ----------
create table if not exists guest_services (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  booking_id uuid not null references bookings(id) on delete cascade,
  event_id uuid,
  name text not null,
  date date, time text,
  provider text,
  status text not null default 'requested' check (status in ('requested','booked','confirmed','delivered','cancelled')),
  cost_cents bigint, price_cents bigint,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists guest_services_booking on guest_services(booking_id);

-- ---------- events attached to a stay ----------
create table if not exists stay_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  booking_id uuid not null references bookings(id) on delete cascade,
  name text not null,
  date date, start_time text, end_time text,
  location text, guest_count int,
  notes text,
  status text not null default 'planned' check (status in ('planned','confirmed','done','cancelled')),
  created_at timestamptz not null default now()
);
alter table stay_tasks drop constraint if exists stay_tasks_event_fk;
alter table stay_tasks add constraint stay_tasks_event_fk foreign key (event_id) references stay_events(id) on delete cascade;
alter table guest_services drop constraint if exists guest_services_event_fk;
alter table guest_services add constraint guest_services_event_fk foreign key (event_id) references stay_events(id) on delete set null;

-- ---------- guest requests ----------
create table if not exists guest_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  booking_id uuid not null references bookings(id) on delete cascade,
  text text not null,
  status text not null default 'received' check (status in ('received','assigned','in_progress','completed')),
  assignee text,
  requested_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists guest_requests_booking on guest_requests(booking_id, status);

-- ---------- security + realtime ----------
do $$ declare t text; begin
  foreach t in array array['guests','house_default_tasks','stay_tasks','guest_services','stay_events','guest_requests'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I_select on %I', t, t);
    execute format('create policy %I_select on %I for select using (public.is_member(workspace_id))', t, t);
    execute format('drop policy if exists %I_write on %I', t, t);
    execute format('create policy %I_write on %I for all using (public.can_write(workspace_id)) with check (public.can_write(workspace_id))', t, t);
    execute format('alter table %I replica identity full', t);
    begin execute format('alter publication supabase_realtime add table %I', t); exception when duplicate_object then null; end;
  end loop;
end $$;

-- ---------- seed default tasks for villas that have none ----------
insert into house_default_tasks (workspace_id, house_id, phase, title, sort_order)
select h.workspace_id, h.id, 'checkin', x.title, x.n
from houses h, (values ('Clean house',1),('Prepare beds',2),('Prepare towels',3),('Check pool',4),('Check AC',5),('Check Wi-Fi',6),('Prepare welcome amenities',7),('Final inspection',8)) as x(title,n)
where not exists (select 1 from house_default_tasks d where d.house_id = h.id and d.phase = 'checkin');
insert into house_default_tasks (workspace_id, house_id, phase, title, sort_order)
select h.workspace_id, h.id, 'checkout', x.title, x.n
from houses h, (values ('Guest checked out',1),('Villa inspection',2),('Damage check',3),('Inventory check',4),('Collect laundry',5),('Cleaning',6),('Maintenance check',7)) as x(title,n)
where not exists (select 1 from house_default_tasks d where d.house_id = h.id and d.phase = 'checkout');
