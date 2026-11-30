-- Casa OS migration 010: helpers. Adds functions and two views. Changes no table and no row.
-- Safe to re-run. The old site is not affected.

-- Safe casts: one malformed value inside a JSON list must never break a total.
create or replace function public.casa_date(t text) returns date
language plpgsql immutable as $$
begin
  if t is null or btrim(t) = '' then return null; end if;
  return t::date;
exception when others then return null;
end $$;

create or replace function public.casa_cents(t text) returns bigint
language plpgsql immutable as $$
begin
  if t is null or btrim(t) = '' then return 0; end if;
  return round(t::numeric)::bigint;
exception when others then return 0;
end $$;

-- Lower case, accents removed, every run of other characters becomes one space. "Müller" = "muller" = "MULLER ".
create or replace function public.casa_fold(t text) returns text
language sql immutable parallel safe as $$
  select btrim(regexp_replace(
    translate(lower(coalesce(t, '')),
      'áàâäãåā' || 'çčć' || 'éèêëēėę' || 'íìîïīį' || 'ñń' || 'óòôöõøō' || 'úùûüū' || 'ýÿ' || 'žźż' || 'šśß',
      'aaaaaaa' || 'ccc' || 'eeeeeee' || 'iiiiii' || 'nn' || 'ooooooo' || 'uuuuu' || 'yy' || 'zzz' || 'sss'),
    '[^a-z0-9]+', ' ', 'g'));
$$;

-- Commission from basis points, rounded like applyBps() in the site: round(cents * bps / 10000).
create or replace function public.casa_bps(cents bigint, bps integer) returns bigint
language sql immutable parallel safe as $$
  select case when cents is null or bps is null then 0 else round(cents::numeric * bps / 10000)::bigint end;
$$;

-- One row per payment line. Payments live in a JSON list inside each booking; everything that reads
-- payments reads this view, so a later move to a payments table only has to replace the view.
-- security_invoker: the caller's row-level security on bookings applies.
create or replace view public.v_payments with (security_invoker = true) as
select b.id as booking_id, b.workspace_id, b.house_id,
       p.item ->> 'id' as payment_id,
       coalesce(nullif(p.item ->> 'label', ''), 'Payment') as label,
       public.casa_cents(p.item ->> 'amount') as amount_cents,
       public.casa_date(p.item ->> 'due') as due,
       public.casa_date(p.item ->> 'received') as received,
       nullif(p.item ->> 'method', '') as method,
       p.pos::integer as position
from public.bookings b
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(to_jsonb(b.payments)) = 'array' then to_jsonb(b.payments) else '[]'::jsonb end
) with ordinality as p(item, pos)
where b.deleted_at is null;

-- One row per extra: the legacy list inside the booking, plus every service on the stay that is not cancelled.
create or replace view public.v_extras with (security_invoker = true) as
select b.id as booking_id, b.workspace_id, b.house_id, 'json'::text as source,
       x.item ->> 'id' as item_id,
       coalesce(nullif(x.item ->> 'label', ''), 'Extra') as label,
       public.casa_cents(x.item ->> 'price') as price_cents,
       public.casa_cents(x.item ->> 'cost') as cost_cents
from public.bookings b
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(to_jsonb(b.extras)) = 'array' then to_jsonb(b.extras) else '[]'::jsonb end
) as x(item)
where b.deleted_at is null
union all
select s.booking_id, s.workspace_id, b.house_id, 'service'::text, s.id::text, s.name,
       coalesce(s.price_cents, 0)::bigint, coalesce(s.cost_cents, 0)::bigint
from public.guest_services s
join public.bookings b on b.id = s.booking_id
where b.deleted_at is null and s.status <> 'cancelled';

-- (first take away whatever the project gives a new view by itself, then grant what is meant: see 030)
revoke all on public.v_payments, public.v_extras from anon, authenticated;
grant select on public.v_payments, public.v_extras to authenticated;

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 10));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
