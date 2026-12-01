-- Casa OS migration 007: the security deposit of a stay can be followed from the day it arrives to the day it goes back.
-- Needs nothing from the other migrations: it can be run right after 005, or at any later moment. Safe to run twice.
-- It only ADDS columns to bookings. No existing value is changed, no row is touched, nothing is removed.
--
-- Why (James, 1 December 2026): the first client has three large villas. A security deposit there is 25,000 to
-- 100,000 per stay: money the guests hand over against damage, given back after they leave, less what was broken.
-- Until now a stay only carried the AMOUNT agreed (bookings.deposit_cents). The app could not say whether the money
-- had arrived, whether it had gone back, or how much was kept and why. So the owner could not ask "which deposits am
-- I holding today?".
--
-- What a stay can now say about its security deposit:
--   deposit_cents            the amount agreed                      (was there already)
--   deposit_received_on      the day it arrived; empty = not yet
--   deposit_received_cents   how much arrived (usually the amount agreed)
--   deposit_method           how: transfer, cash, card, card_hold (a block on the guest's card, no money moved)
--   deposit_returned_on      the day it was settled: given back in full, or in part with the rest kept
--   deposit_returned_cents   how much went back
--   deposit_kept_cents       how much was kept
--   deposit_kept_note        why: "broken glass table", "two missing pool towels"
-- A security deposit is never rent. It is not in "Income booked", "Money received" or "Still owed".
-- The site shows these fields as soon as the columns exist (it looks at the columns, not at the schema number).

alter table bookings add column if not exists deposit_received_on date;
alter table bookings add column if not exists deposit_received_cents bigint;
alter table bookings add column if not exists deposit_method text;
alter table bookings add column if not exists deposit_returned_on date;
alter table bookings add column if not exists deposit_returned_cents bigint;
alter table bookings add column if not exists deposit_kept_cents bigint not null default 0;
alter table bookings add column if not exists deposit_kept_note text;

-- The rules the figures must keep, whoever writes them (a form, the assistant, the dashboard).
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_deposit_amounts') then
    alter table bookings add constraint bookings_deposit_amounts check (
      coalesce(deposit_received_cents, 0) >= 0 and coalesce(deposit_returned_cents, 0) >= 0 and deposit_kept_cents >= 0);
  end if;
  -- nothing can go back or be kept that did not arrive
  if not exists (select 1 from pg_constraint where conname = 'bookings_deposit_order') then
    alter table bookings add constraint bookings_deposit_order check (
      (deposit_received_on is not null or (deposit_received_cents is null and deposit_returned_on is null and deposit_returned_cents is null and deposit_kept_cents = 0))
      and (deposit_returned_on is not null or (deposit_returned_cents is null and deposit_kept_cents = 0))
      and coalesce(deposit_returned_cents, 0) + deposit_kept_cents <= coalesce(deposit_received_cents, 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bookings_deposit_method') then
    alter table bookings add constraint bookings_deposit_method check (deposit_method is null or deposit_method in ('transfer', 'cash', 'card', 'card_hold'));
  end if;
end $$;

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
-- (For the deposit fields the site looks at the columns themselves, so this step may also be run after later ones.)
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 7));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
