-- Casa OS migration 008: a villa can be closed instead of deleted, so past years keep its stays and its income.
-- Needs nothing from the other migrations: it can be run right after 007, or at any later moment. Safe to run twice.
-- It only ADDS one column to houses and three guards. No existing value is changed, no row is touched, nothing is removed.
-- The access rules (row-level security) are not changed: whoever may edit a villa today may close and reopen it.
--
-- Why (James, 5 December 2026, decision 19 of the 39 faults): deleting a villa deletes its bookings with the payments
-- on them (bookings.house_id is "on delete cascade") and keeps its expenses as shared. So the Net of every past year
-- dropped by that villa's income, while its costs stayed. Now the owner closes a villa instead:
--   houses.closed_at   when it was closed; empty = open.
-- A closed villa keeps everything: its past stays, payments and expenses still count in every total, in Accounts and in
-- the accountant's file for the periods they belong to. It is no longer offered for new stays, expenses or jobs, nor in
-- the chat. It can be reopened at any time (closed_at empty again).
-- The site switches from "Delete this villa" to "Close villa" as soon as the column exists (it looks at the column,
-- not at the schema number).
--
-- The guards, for requests that come through the app (the roles "authenticated" and "anon"; the Supabase dashboard and
-- the SQL editor are not affected), whoever writes (a form, the assistant, another phone):
--   * the day a villa is closed is the database's own clock (now()), never the phone's: the Calendar counts the villa in
--     every month up to that day. Once set it stays: closing it again keeps the first day, and only Reopen clears it;
--   * a villa cannot be closed while a stay that is not cancelled or removed still has nights ahead (it leaves after
--     today): those stays would be left in a villa nobody can pick. The message names them;
--   * nothing can be booked into a closed villa, and no stay can be moved into one. A stay already there can still be
--     changed (a late payment, a note, a past stay's status or dates), removed and put back, as long as the change does
--     not give the closed villa a stay with nights ahead that it did not have: a cancelled stay to come set back to
--     Option or Confirmed (also through the Operations status, which migration 020 turns into the stay's status), a
--     removed stay to come put back, a past stay's dates moved on into the future. Those are refused, with the same
--     message as a new stay;
--   * a villa with a history (any stay, cancelled, removed or money with no stay included; any expense or job, removed
--     ones included; any note) cannot be deleted: it is closed instead, so nothing it had leaves the records. A villa
--     with no record at all (added by mistake) can still be deleted. Deleting a whole workspace is not stopped.

alter table houses add column if not exists closed_at timestamptz;

create or replace function public.casa_house_close_guard() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_left text;
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;   -- the dashboard, the SQL editor, the service key
  -- the closing day comes from the database's clock, never from the phone's; once set it is never moved
  if tg_op = 'INSERT' then
    if new.closed_at is not null then new.closed_at := now(); end if;
    return new;
  end if;
  if new.closed_at is null then return new; end if;                                         -- reopened, or still open
  if old.closed_at is not null then new.closed_at := old.closed_at; return new; end if;   -- closed already: its day stays
  new.closed_at := now();
  select string_agg(coalesce(nullif(btrim(b.guest_name), ''), 'a stay') || ' (' || b.arrival || ' to ' || b.departure || ')', ', ' order by b.arrival)
    into v_left
    from bookings b
   where b.house_id = new.id and b.deleted_at is null and b.status <> 'cancelled' and b.source is distinct from 'income'
     and b.departure > (now() at time zone 'Europe/Madrid')::date;
  if v_left is not null then
    raise exception 'this villa still has stays to come: %. Cancel them or move them to another villa first.', v_left using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists casa_house_close_guard on houses;
create trigger casa_house_close_guard before insert or update of closed_at on houses for each row execute function public.casa_house_close_guard();

create or replace function public.casa_booking_open_villa() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_today date := (now() at time zone 'Europe/Madrid')::date;
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if not exists (select 1 from houses h where h.id = new.house_id and h.closed_at is not null) then return new; end if;   -- an open villa
  if tg_op = 'INSERT' or new.house_id is distinct from old.house_id then   -- a new stay, or a stay moved in
    raise exception 'this villa is closed. Reopen it in Settings, Villas, to book it again.' using errcode = '23514';
  end if;
  -- a stay already there: any change, unless it gives the villa a stay to come it did not have (the rule of the close
  -- guard above: not removed, not cancelled, not money with no stay, leaving after today)
  if coalesce(new.deleted_at is null and new.status <> 'cancelled' and new.source is distinct from 'income' and new.departure > v_today, false)
     and not coalesce(old.deleted_at is null and old.status <> 'cancelled' and old.source is distinct from 'income' and old.departure > v_today, false) then
    raise exception 'this villa is closed, so it takes no stay to come. Reopen it in Settings, Villas, to book it again.' using errcode = '23514';
  end if;
  return new;
end $$;

-- The stay guard also looks at a change of the Operations status (ops_status): from migration 020 on, its trigger
-- casa_ops_status_sync turns that label into the stay's status ("Confirmed" picked on a cancelled stay makes it
-- confirmed). Triggers of the same kind run in the order of their names, so this one is called casa_villa_open_guard: it
-- runs after casa_ops_status_sync and sees the status that will be saved. (Its first name, casa_booking_open_villa, ran
-- before it and saw the old status: a cancelled stay to come of a closed villa could be made confirmed through the label.)
drop trigger if exists casa_booking_open_villa on bookings;
drop trigger if exists casa_villa_open_guard on bookings;
create trigger casa_villa_open_guard before insert or update of house_id, status, deleted_at, arrival, departure, source, ops_status on bookings
  for each row execute function public.casa_booking_open_villa();

create or replace function public.casa_house_delete_guard() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_has boolean;
begin
  if current_user not in ('authenticated', 'anon') then return old; end if;
  if pg_trigger_depth() > 1 then return old; end if;   -- the whole workspace is deleted (a cascade), not one villa
  v_has := exists (select 1 from bookings b where b.house_id = old.id) or exists (select 1 from expenses e where e.house_id = old.id)
        or exists (select 1 from tasks t where t.house_id = old.id);
  if not v_has and to_regclass('public.notes') is not null then   -- notes come with migration 030
    execute 'select exists (select 1 from public.notes n where n.house_id = $1)' into v_has using old.id;
  end if;
  if v_has then
    raise exception 'this villa has a history (stays, expenses, jobs or notes), so it is closed instead of deleted: its past stays in your totals.' using errcode = '23514';
  end if;
  return old;
end $$;

drop trigger if exists casa_house_delete_guard on houses;
create trigger casa_house_delete_guard before delete on houses for each row execute function public.casa_house_delete_guard();

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
-- (For closing a villa the site looks at the column itself, so this step may also be run after later ones.)
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 8));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
