-- Casa OS migration 020: ONE booking status (fix 13).
--
-- Before: Accounts and Calendar read bookings.status; Chat and Operations wrote bookings.ops_status.
--         A booking cancelled in Operations still counted as income.
-- After:  bookings.status is the only status that counts (enquiry | option | confirmed | cancelled;
--         in_stay and completed stay valid and count as confirmed). Two facts are stored next to it:
--         checked_in_at and checked_out_at. Every label on screen is derived from status, facts, dates
--         and payment lines (site/assistant/stage.js and casa_stay_stage() below give the same answer).
--
-- THIS MIGRATION CHANGES DATA: rows whose ops_status disagrees with status get the status the owner
-- last chose in Operations. Run sql/preview/020_status_preview.sql first: it lists every booking that
-- changes (removed ones too, marked as such) and how the income total moves. Safe to re-run.
-- A CANCELLED stay stays cancelled: the old site hides a cancelled stay from Operations, so a label
-- still sitting on it ("deposit paid") is older than the cancellation and must not bring it back.
-- The old site keeps working: when it writes ops_status, the trigger below mirrors the choice into
-- status and the facts.

alter table bookings add column if not exists checked_in_at timestamptz;
alter table bookings add column if not exists checked_out_at timestamptz;

-- 'HH:MM' text to a time, or the fallback when the text is not a time
create or replace function public.casa_time(t text, fallback time) returns time
language plpgsql immutable as $$
begin
  if t is null or btrim(t) = '' then return fallback; end if;
  return t::time;
exception when others then return fallback;
end $$;

-- The derived label. Keep in step with stayStage() in site/assistant/stage.js (a test compares them).
create or replace function public.casa_stay_stage(
  p_status text, p_arrival date, p_departure date,
  p_checked_in_at timestamptz, p_checked_out_at timestamptz, p_any_received boolean, p_today date
) returns text
language sql immutable parallel safe as $$
  select case
    when p_status = 'cancelled' then 'cancelled'
    when p_status = 'enquiry' then 'inquiry'
    when p_status = 'option' then 'tentative'
    when p_departure < p_today then 'completed'
    when p_checked_out_at is not null then 'checked_out'
    when p_checked_in_at is not null or p_arrival <= p_today then 'checked_in'
    when p_arrival - p_today <= 2 then 'preparing'
    when coalesce(p_any_received, false) then 'deposit_paid'
    else 'confirmed' end;
$$;

-- What an Operations label means in stored terms. Used by the one-off backfill and by the trigger.
create or replace function public.casa_ops_status_apply() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.ops_status is distinct from old.ops_status then
    if new.ops_status is not null then
      case new.ops_status
        when 'inquiry' then new.status := 'enquiry';
        when 'tentative' then new.status := 'option';
        when 'cancelled' then new.status := 'cancelled';
        when 'confirmed', 'deposit_paid', 'preparing' then
          if new.status not in ('confirmed', 'in_stay', 'completed') then new.status := 'confirmed'; end if;
          new.checked_in_at := null; new.checked_out_at := null;
        when 'checked_in' then
          if new.status not in ('confirmed', 'in_stay', 'completed') then new.status := 'confirmed'; end if;
          new.checked_in_at := coalesce(new.checked_in_at, now()); new.checked_out_at := null;
        when 'checked_out', 'completed' then
          if new.status not in ('confirmed', 'in_stay', 'completed') then new.status := 'confirmed'; end if;
          new.checked_in_at := coalesce(new.checked_in_at, now()); new.checked_out_at := coalesce(new.checked_out_at, now());
        else null; -- an unknown label changes nothing
      end case;
    end if;
  elsif new.status is distinct from old.status
     or new.checked_in_at is distinct from old.checked_in_at
     or new.checked_out_at is distinct from old.checked_out_at then
    -- the real status was changed directly (new site, or apply_proposal): the old label is now stale
    new.ops_status := null;
  end if;
  return new;
end $$;

drop trigger if exists casa_ops_status_sync on bookings;

-- One-off backfill: bring status and the facts in line with the label last chosen in Operations.
-- (sql/preview/020_status_preview.sql uses the same conditions; a test checks that the two agree row by row.)
update bookings set status = 'cancelled' where ops_status = 'cancelled' and status <> 'cancelled';
update bookings set status = 'enquiry'   where ops_status = 'inquiry'   and status not in ('enquiry', 'cancelled');
update bookings set status = 'option'    where ops_status = 'tentative' and status not in ('option', 'cancelled');
update bookings set status = 'confirmed'
 where ops_status in ('confirmed', 'deposit_paid', 'preparing', 'checked_in', 'checked_out', 'completed')
   and status not in ('confirmed', 'in_stay', 'completed', 'cancelled');
update bookings
   set checked_in_at = ((arrival + public.casa_time(check_in_time, time '15:00')) at time zone 'Europe/Madrid')
 where ops_status in ('checked_in', 'checked_out', 'completed') and checked_in_at is null and status <> 'cancelled';
update bookings
   set checked_out_at = ((departure + public.casa_time(check_out_time, time '11:00')) at time zone 'Europe/Madrid')
 where ops_status in ('checked_out', 'completed') and checked_out_at is null and status <> 'cancelled';

create trigger casa_ops_status_sync before insert or update on bookings
  for each row execute function public.casa_ops_status_apply();

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 20));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
