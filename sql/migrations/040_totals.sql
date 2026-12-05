-- Casa OS migration 040: every total comes from here. Adds functions only. Changes no table and no row.
-- Safe to re-run. The Accounts screen, the Today screen and the assistant all read get_totals(), so they cannot disagree.
--
-- Definitions (see docs/ASSISTANT-V2.md 2.4):
--   income stays  = not deleted, not friend, status confirmed | in_stay | completed, arrival inside the period
--   booked        = their rent                      commission = their commission_cents
--   extras        = their extras (legacy list + services that are not cancelled): price charged, cost to the owner
--   expenses      = gross of expenses not deleted and dated inside the period
--   net           = booked - commission + extras price - extras cost - expenses      (money received is NOT added)
--   received      = payment lines received inside the period, on stays not deleted and not cancelled
--   owed          = for every income stay, whatever its dates, what should still REACH THE OWNER:
--                   rent - commission_cents (as recorded) + extras price - received lines, never below zero.
--                   An agency or platform collects the guest's money and pays him the rent less its commission, so the
--                   commission it keeps is owed by nobody (James, 5 December 2026). A direct stay has no commission.
--   balance       = the same sum for ONE stay, also when it is still an option or an enquiry (not for a cancelled
--                   or a friends stay). It is what that stay has left to bring him; it is never part of a total.
--
-- TWO THINGS JAMES WILL SEE CHANGE ON THE DAY THIS RUNS (both follow from "one source for every total"):
--   1. Net includes extras: + what guests are charged for extras, - what the extras cost (announced before).
--   2. TODAY's "Income booked" also counts money received that belongs to no stay (the "Money received" rows the old
--      chat files as an income row). Accounts has always counted them; Today did not. On live there were 2 such rows
--      on 29 November 2026, so Today's figure for a month that contains one goes up by its amount.
-- The "Still owed" card on Accounts, the browser sums and the old assistant use this same rule (site/assistant/totals.js,
-- decided by James on 5 December 2026, agency commission left out the same day). See decision 2 in docs/ASSISTANT-V2.md
-- section 7.

-- Money per stay, used by get_totals, get_owed and the assistant's stay search.
create or replace function public.casa_stay_money(p_workspace uuid)
returns table (booking_id uuid, rent_cents bigint, extras_price_cents bigint, extras_cost_cents bigint,
               received_cents bigint, unpaid_lines_cents bigint, owed_cents bigint, balance_cents bigint)
language sql stable security invoker set search_path = public, pg_temp as $$
  select b.id,
         coalesce(b.rent_cents, 0)::bigint,
         coalesce(x.price, 0)::bigint,
         coalesce(x.cost, 0)::bigint,
         coalesce(p.received, 0)::bigint,
         coalesce(p.unpaid, 0)::bigint,
         -- owed: what counts in a TOTAL of money still owed (still to reach the owner: the commission an agency keeps
         -- is owed by nobody). Only stays that count as income.
         (case when b.status in ('confirmed','in_stay','completed') and not coalesce(b.friend, false)
               then greatest(coalesce(b.rent_cents, 0) - coalesce(b.commission_cents, 0) + coalesce(x.price, 0) - coalesce(p.received, 0), 0)
               else 0 end)::bigint,
         -- balance: what THIS stay has left to pay. An option with a rent and no deposit yet has its whole rent left;
         -- showing 0 there would tell the owner "nothing to pay" and flag every first deposit as too much.
         (case when b.status <> 'cancelled' and not coalesce(b.friend, false)
               then greatest(coalesce(b.rent_cents, 0) - coalesce(b.commission_cents, 0) + coalesce(x.price, 0) - coalesce(p.received, 0), 0)
               else 0 end)::bigint
  from bookings b
  left join (select e.booking_id, sum(e.price_cents) as price, sum(e.cost_cents) as cost
             from v_extras e where e.workspace_id = p_workspace group by e.booking_id) x on x.booking_id = b.id
  left join (select y.booking_id,
                    sum(y.amount_cents) filter (where y.received is not null) as received,
                    sum(y.amount_cents) filter (where y.received is null) as unpaid
             from v_payments y where y.workspace_id = p_workspace group by y.booking_id) p on p.booking_id = b.id
  where b.workspace_id = p_workspace and b.deleted_at is null;
$$;

create or replace function public.get_totals(
  p_workspace uuid, p_from date, p_to date, p_house uuid default null, p_group text default 'none'
) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare
  v_group text := lower(coalesce(nullif(btrim(p_group), ''), 'none'));
  v_totals jsonb;
  v_groups jsonb;
  v_owed bigint;
  v_unpaid bigint;
begin
  if p_workspace is null or p_from is null or p_to is null then
    raise exception 'get_totals needs a workspace, a from date and a to date' using errcode = '22023';
  end if;
  if p_to < p_from then
    raise exception 'get_totals: "to" is before "from"' using errcode = '22023';
  end if;
  if v_group not in ('none', 'villa', 'month', 'category', 'agency') then
    raise exception 'get_totals: unknown group "%"', p_group using errcode = '22023';
  end if;
  if not public.is_member(p_workspace) then
    raise exception 'not a member of this workspace' using errcode = '42501';
  end if;

  with stays as (
    select b.id, b.house_id, b.agency_id, b.status, coalesce(b.friend, false) as friend, b.arrival,
           coalesce(b.rent_cents, 0)::bigint as rent, coalesce(b.commission_cents, 0)::bigint as commission
    from bookings b
    where b.workspace_id = p_workspace and b.deleted_at is null and (p_house is null or b.house_id = p_house)
  ),
  ex as (
    select e.booking_id, sum(e.price_cents)::bigint as price, sum(e.cost_cents)::bigint as cost
    from v_extras e where e.workspace_id = p_workspace group by e.booking_id
  ),
  income as (
    select s.*, coalesce(ex.price, 0) as ex_price, coalesce(ex.cost, 0) as ex_cost
    from stays s left join ex on ex.booking_id = s.id
    where s.status in ('confirmed', 'in_stay', 'completed') and not s.friend and s.arrival between p_from and p_to
  ),
  rec as (
    select s.house_id, p.received, p.amount_cents
    from v_payments p join stays s on s.id = p.booking_id
    where s.status <> 'cancelled' and p.received between p_from and p_to
  ),
  exp as (
    select e.house_id, coalesce(nullif(e.category, ''), 'other') as category, e.date, coalesce(e.gross_cents, 0)::bigint as gross
    from expenses e
    where e.workspace_id = p_workspace and e.deleted_at is null and e.date between p_from and p_to
      and (p_house is null or e.house_id = p_house)
  ),
  facts as materialized (
    select case v_group when 'villa' then coalesce(i.house_id::text, 'shared')
                        when 'month' then to_char(i.arrival, 'YYYY-MM')
                        when 'agency' then coalesce(i.agency_id::text, 'direct') end as k,
           i.rent as booked, i.commission, i.ex_price, i.ex_cost, 0::bigint as expenses, 0::bigint as received, 1 as stays
    from income i
    union all
    select case v_group when 'villa' then coalesce(x.house_id::text, 'shared')
                        when 'month' then to_char(x.date, 'YYYY-MM')
                        when 'category' then x.category end,
           0, 0, 0, 0, x.gross, 0, 0
    from exp x
    union all
    select case v_group when 'villa' then coalesce(r.house_id::text, 'shared')
                        when 'month' then to_char(r.received, 'YYYY-MM') end,
           0, 0, 0, 0, 0, r.amount_cents, 0
    from rec r
  ),
  grouped as (
    select f.k, sum(f.booked)::bigint as booked, sum(f.commission)::bigint as commission, sum(f.ex_price)::bigint as ex_price,
           sum(f.ex_cost)::bigint as ex_cost, sum(f.expenses)::bigint as expenses, sum(f.received)::bigint as received, sum(f.stays)::int as stays
    from facts f where f.k is not null group by f.k
  )
  select
    (select jsonb_build_object(
        'booked_cents', coalesce(sum(f.booked), 0)::bigint,
        'commission_cents', coalesce(sum(f.commission), 0)::bigint,
        'extras_price_cents', coalesce(sum(f.ex_price), 0)::bigint,
        'extras_cost_cents', coalesce(sum(f.ex_cost), 0)::bigint,
        'expenses_cents', coalesce(sum(f.expenses), 0)::bigint,
        'net_cents', coalesce(sum(f.booked - f.commission + f.ex_price - f.ex_cost - f.expenses), 0)::bigint,
        'received_cents', coalesce(sum(f.received), 0)::bigint,
        'stays', coalesce(sum(f.stays), 0)::int)
     from facts f),
    (select coalesce(jsonb_agg(jsonb_build_object(
        'key', g.k,
        'label', case v_group
                   when 'villa' then coalesce((select h.name from houses h where h.id::text = g.k), 'Shared')
                   when 'agency' then coalesce((select a.name from agencies a where a.id::text = g.k), 'Direct')
                   else g.k end,
        'booked_cents', g.booked, 'commission_cents', g.commission,
        'extras_price_cents', g.ex_price, 'extras_cost_cents', g.ex_cost,
        'expenses_cents', g.expenses,
        'net_cents', g.booked - g.commission + g.ex_price - g.ex_cost - g.expenses,
        'received_cents', g.received, 'stays', g.stays) order by g.k), '[]'::jsonb)
     from grouped g)
  into v_totals, v_groups;

  select coalesce(sum(m.owed_cents), 0)::bigint,
         coalesce(sum(m.unpaid_lines_cents) filter (where b.status <> 'cancelled'), 0)::bigint
    into v_owed, v_unpaid
  from casa_stay_money(p_workspace) m join bookings b on b.id = m.booking_id
  where p_house is null or b.house_id = p_house;

  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'house_id', p_house, 'group', v_group,
    'totals', v_totals || jsonb_build_object('owed_cents', v_owed, 'unpaid_lines_cents', v_unpaid),
    'groups', v_groups);
end $fn$;

-- The stays behind "still owed", biggest first, each with its unpaid payment lines.
create or replace function public.get_owed(p_workspace uuid, p_house uuid default null) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare v jsonb;
begin
  if not public.is_member(p_workspace) then
    raise exception 'not a member of this workspace' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'booking_id', b.id, 'guest', b.guest_name, 'house_id', b.house_id,
           'villa', (select h.name from houses h where h.id = b.house_id),
           'arrival', b.arrival, 'departure', b.departure, 'status', b.status,
           'rent_cents', m.rent_cents, 'commission_cents', coalesce(b.commission_cents, 0)::bigint, 'extras_price_cents', m.extras_price_cents,
           'received_cents', m.received_cents, 'owed_cents', m.owed_cents,
           'lines', coalesce((select jsonb_agg(jsonb_build_object('id', p.payment_id, 'label', p.label, 'amount_cents', p.amount_cents, 'due', p.due) order by p.due nulls last, p.position)
                              from v_payments p where p.booking_id = b.id and p.received is null), '[]'::jsonb)
         ) order by m.owed_cents desc, b.arrival), '[]'::jsonb)
    into v
  from casa_stay_money(p_workspace) m join bookings b on b.id = m.booking_id
  where m.owed_cents > 0 and (p_house is null or b.house_id = p_house);
  return jsonb_build_object('house_id', p_house, 'total_cents', (select coalesce(sum((x ->> 'owed_cents')::bigint), 0) from jsonb_array_elements(v) x), 'stays', v);
end $fn$;

grant execute on function public.casa_stay_money(uuid), public.get_totals(uuid, date, date, uuid, text), public.get_owed(uuid, uuid) to authenticated;

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 40));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
