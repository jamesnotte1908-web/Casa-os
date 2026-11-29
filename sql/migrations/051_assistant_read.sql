-- Casa OS migration 051: what the assistant may look up. Adds functions only. Changes no table and no row.
-- Safe to re-run. Requires 010, 020, 030, 040, 050.
-- Every function runs with the caller's rights (security invoker): row-level security decides what is visible.
-- The Worker calls them with the signed-in person's token. Results are JSON, small, and capped.

-- today in Madrid unless a test supplies one
create or replace function public.casa_today(p jsonb) returns date
language sql stable as $$
  select coalesce(public.casa_date(p ->> 'today'), (now() at time zone 'Europe/Madrid')::date);
$$;

create or replace function public.casa_limit(p jsonb, p_default integer) returns integer
language plpgsql immutable as $$
declare n integer;
begin
  begin n := (p ->> 'limit')::integer; exception when others then n := null; end;
  return least(greatest(coalesce(n, p_default), 1), 25);
end $$;

create or replace function public.casa_uuid(t text) returns uuid
language plpgsql immutable as $$
begin
  if t is null or btrim(t) = '' then return null; end if;
  return t::uuid;
exception when others then return null;
end $$;

-- Does a folded name contain every meaningful word of a folded query?
-- Filler words are ignored ("the Smith family" = "smith"); a plural matches its singular ("Riccis" finds "Ricci").
create or replace function public.casa_name_match(p_name text, p_query text) returns boolean
language sql immutable as $$
  select not exists (
    select 1
    from unnest(string_to_array(public.casa_fold(p_query), ' ')) as w
    where w <> ''
      and w not in ('the', 'family', 'familia', 'famille', 'famiglia', 'familie', 'los', 'las', 'les', 'la', 'el', 'le', 'der', 'die',
                    'mr', 'mrs', 'ms', 'sr', 'sra', 'mme', 'herr', 'frau', 'booking', 'bookings', 'stay', 'reserva', 'guest', 'guests', 'and', 'y', 'et')
      and position(w in public.casa_fold(p_name)) = 0
      and not (length(w) > 3 and right(w, 1) = 's' and position(left(w, length(w) - 1) in public.casa_fold(p_name)) > 0)
  );
$$;

-- One stay as the assistant sees it in a list.
create or replace function public.casa_stay_json(b bookings, m_received bigint, m_owed bigint, p_today date) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', b.id,
    'kind', case when b.source = 'income' then 'income' else 'stay' end,
    'guest', b.guest_name,
    'house_id', b.house_id,
    'villa', (select h.name from houses h where h.id = b.house_id),
    'arrival', b.arrival, 'departure', b.departure, 'nights', b.departure - b.arrival,
    'status', b.status,
    'stage', public.casa_stay_stage(b.status, b.arrival, b.departure, b.checked_in_at, b.checked_out_at, m_received > 0, p_today),
    'friend', coalesce(b.friend, false),
    'rent_cents', coalesce(b.rent_cents, 0),
    'paid_cents', coalesce(m_received, 0),
    -- what this one stay has left to pay (casa_stay_money.balance_cents): also for an option, never for a total
    'owed_cents', coalesce(m_owed, 0),
    'agency_id', b.agency_id,
    'agency', (select a.name from agencies a where a.id = b.agency_id));
$$;

-- find_stays: p = { query, house_id, from, to, status, when, owing_only, include_income, limit, today }
create or replace function public.assistant_find_stays(p_workspace uuid, p jsonb default '{}') returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare
  v_today date := public.casa_today(p);
  v_query text := public.casa_fold(p ->> 'query');
  v_house uuid := public.casa_uuid(p ->> 'house_id');
  v_from date := public.casa_date(p ->> 'from');
  v_to date := public.casa_date(p ->> 'to');
  v_status text := lower(coalesce(nullif(btrim(p ->> 'status'), ''), 'default'));
  v_when text := lower(coalesce(nullif(btrim(p ->> 'when'), ''), 'any'));
  v_owing boolean := coalesce(lower(p ->> 'owing_only') in ('true', 'yes', '1'), false);
  v_income boolean := coalesce(lower(p ->> 'include_income') in ('true', 'yes', '1'), false);
  v_limit integer := public.casa_limit(p, 10);
  v_rows jsonb; v_total integer;
begin
  if not public.is_member(p_workspace) then raise exception 'not a member of this workspace' using errcode = '42501'; end if;
  with hits as (
    select b, m.received_cents, m.owed_cents, m.balance_cents,
           case when b.departure >= v_today then 0 else 1 end as bucket,
           case when b.departure >= v_today then b.arrival - v_today else v_today - b.departure end as dist
    from bookings b
    join casa_stay_money(p_workspace) m on m.booking_id = b.id
    where b.workspace_id = p_workspace and b.deleted_at is null
      and (v_income or coalesce(b.source, '') <> 'income')
      and (v_house is null or b.house_id = v_house)
      and (v_query = '' or public.casa_name_match(b.guest_name, v_query))
      and (case v_status when 'default' then b.status <> 'cancelled' when 'any' then true
                         when 'confirmed' then b.status in ('confirmed', 'in_stay', 'completed') else b.status = v_status end)
      and (case v_when when 'upcoming' then b.arrival > v_today when 'current' then b.arrival <= v_today and b.departure >= v_today
                       when 'past' then b.departure < v_today else true end)
      and (v_from is null or b.departure >= v_from)
      and (v_to is null or b.arrival <= v_to)
      -- by default: nothing that ended more than 12 months ago (a narrower question lifts this)
      and (v_from is not null or v_to is not null or v_when = 'past' or v_owing or b.departure >= (v_today - interval '12 months')::date)
      and (not v_owing or m.owed_cents > 0)
  )
  select coalesce((select jsonb_agg(public.casa_stay_json(h.b, h.received_cents, h.balance_cents, v_today) order by h.bucket, h.dist, (h.b).arrival, (h.b).id)
                   from (select * from hits order by bucket, dist, (b).arrival, (b).id limit v_limit) h), '[]'::jsonb),
         (select count(*) from hits)
    into v_rows, v_total;
  return jsonb_build_object('rows', v_rows, 'total', v_total, 'more', greatest(v_total - jsonb_array_length(v_rows), 0));
end $fn$;

-- get_stay: one stay in full
create or replace function public.assistant_get_stay(p_workspace uuid, p_id uuid, p_today date default null) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Europe/Madrid')::date);
  b bookings; m record; g guests; v jsonb;
begin
  if not public.is_member(p_workspace) then raise exception 'not a member of this workspace' using errcode = '42501'; end if;
  select * into b from bookings where id = p_id and workspace_id = p_workspace and deleted_at is null;
  if not found then return null; end if;
  select * into m from casa_stay_money(p_workspace) where booking_id = b.id;
  if b.guest_id is not null then select * into g from guests where id = b.guest_id; end if;
  v := public.casa_stay_json(b, m.received_cents, m.balance_cents, v_today) || jsonb_build_object(
    'extras_price_cents', m.extras_price_cents, 'extras_cost_cents', m.extras_cost_cents,
    'commission_bps', b.commission_bps, 'commission_cents', coalesce(b.commission_cents, 0),
    'deposit_cents', coalesce(b.deposit_cents, 0), 'guest_count', b.guest_count, 'notes', b.notes,
    'check_in_time', coalesce(nullif(b.check_in_time, ''), '15:00'), 'check_out_time', coalesce(nullif(b.check_out_time, ''), '11:00'),
    'checked_in_at', b.checked_in_at, 'checked_out_at', b.checked_out_at,
    'source_channel', coalesce(b.source_channel, 'direct'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.payment_id, 'label', p.label, 'amount_cents', p.amount_cents, 'due', p.due, 'received', p.received, 'method', p.method) order by p.position)
                          from v_payments p where p.booking_id = b.id), '[]'::jsonb),
    'extras', coalesce((select jsonb_agg(jsonb_build_object('id', e.item_id, 'source', e.source, 'label', e.label, 'price_cents', e.price_cents, 'cost_cents', e.cost_cents))
                        from v_extras e where e.booking_id = b.id and e.source = 'json'), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'date', s.date, 'time', s.time, 'provider', s.provider, 'status', s.status, 'price_cents', s.price_cents, 'cost_cents', s.cost_cents, 'notes', s.notes) order by s.date nulls last, s.created_at)
                          from guest_services s where s.booking_id = b.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'date', e.date, 'start_time', e.start_time, 'end_time', e.end_time, 'location', e.location, 'guest_count', e.guest_count, 'status', e.status, 'notes', e.notes) order by e.date nulls last, e.created_at)
                        from stay_events e where e.booking_id = b.id), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'text', r.text, 'status', r.status, 'assignee', r.assignee, 'notes', r.notes) order by r.created_at)
                          from guest_requests r where r.booking_id = b.id), '[]'::jsonb),
    'prep_tasks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'phase', t.phase, 'title', t.title, 'status', t.status, 'assignee', t.assignee, 'note', t.note) order by t.phase, t.sort_order)
                            from stay_tasks t where t.booking_id = b.id), '[]'::jsonb),
    'guest_record', case when g.id is null then null else jsonb_build_object('id', g.id, 'name', g.name, 'vip', g.vip) end,
    'preferences', case when g.id is null then '[]'::jsonb else coalesce(g.preferences, '[]'::jsonb) end);
  return v;
end $fn$;

-- find_expenses: p = { query, house_id, category, from, to, invoice_number, amount_cents, order, limit }
create or replace function public.assistant_find_expenses(p_workspace uuid, p jsonb default '{}') returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare
  v_query text := public.casa_fold(p ->> 'query');
  v_house uuid := public.casa_uuid(p ->> 'house_id');
  v_cat text := nullif(lower(btrim(p ->> 'category')), '');
  v_from date := public.casa_date(p ->> 'from');
  v_to date := public.casa_date(p ->> 'to');
  v_inv text := public.casa_fold(p ->> 'invoice_number');
  v_amount bigint := case when coalesce(p ->> 'amount_cents', '') = '' then null else public.casa_cents(p ->> 'amount_cents') end;
  v_by_date boolean := lower(coalesce(p ->> 'order', '')) = 'date';
  v_limit integer := public.casa_limit(p, 10);
  v_rows jsonb; v_total integer;
begin
  if not public.is_member(p_workspace) then raise exception 'not a member of this workspace' using errcode = '42501'; end if;
  with hits as (
    select e.* from expenses e
    where e.workspace_id = p_workspace and e.deleted_at is null
      and (v_house is null or e.house_id = v_house)
      and (v_cat is null or e.category = v_cat)
      and (v_from is null or e.date >= v_from) and (v_to is null or e.date <= v_to)
      and (v_inv = '' or public.casa_fold(e.invoice_number) = v_inv)
      and (v_amount is null or e.gross_cents = v_amount)
      and (v_query = '' or not exists (
            select 1 from unnest(string_to_array(v_query, ' ')) w
            where w <> '' and position(w in public.casa_fold(coalesce(e.vendor, '') || ' ' || coalesce(e.description, '') || ' ' || coalesce(e.category, ''))) = 0))
  )
  select coalesce((select jsonb_agg(jsonb_build_object(
            'id', h.id, 'date', h.date, 'vendor', h.vendor, 'category', h.category, 'description', h.description,
            'gross_cents', h.gross_cents, 'net_cents', h.net_cents, 'vat_cents', h.vat_cents, 'method', h.method,
            'invoice_number', h.invoice_number, 'house_id', h.house_id,
            'villa', coalesce((select x.name from houses x where x.id = h.house_id), 'Shared'),
            'has_receipt', h.receipt_path is not null, 'needs_review', coalesce(h.needs_review, false))
            order by case when v_by_date then h.date end desc nulls last, h.created_at desc, h.id)
          from (select * from hits order by case when v_by_date then date end desc nulls last, created_at desc, id limit v_limit) h), '[]'::jsonb),
         (select count(*) from hits)
    into v_rows, v_total;
  return jsonb_build_object('rows', v_rows, 'total', v_total, 'more', greatest(v_total - jsonb_array_length(v_rows), 0));
end $fn$;

-- find_jobs: p = { query, house_id, person, contact_id, status (open|done|all), type (any|job|prep), due_from, due_to, limit }
create or replace function public.assistant_find_jobs(p_workspace uuid, p jsonb default '{}') returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare
  v_query text := public.casa_fold(p ->> 'query');
  v_house uuid := public.casa_uuid(p ->> 'house_id');
  v_person text := public.casa_fold(p ->> 'person');
  v_contact uuid := public.casa_uuid(p ->> 'contact_id');
  v_status text := lower(coalesce(nullif(btrim(p ->> 'status'), ''), 'open'));
  v_type text := lower(coalesce(nullif(btrim(p ->> 'type'), ''), 'any'));
  v_from date := public.casa_date(p ->> 'due_from');
  v_to date := public.casa_date(p ->> 'due_to');
  v_limit integer := public.casa_limit(p, 10);
  v_contact_name text;
  v_rows jsonb; v_total integer;
begin
  if not public.is_member(p_workspace) then raise exception 'not a member of this workspace' using errcode = '42501'; end if;
  if v_contact is not null then select public.casa_fold(c.name) into v_contact_name from contacts c where c.id = v_contact and c.workspace_id = p_workspace; end if;
  with jobs as (
    select t.id, 'job'::text as type, t.title, t.house_id, t.assignee as person, t.contact_id, t.due,
           case when t.status = 'done' then 'done' else 'open' end as state, t.status, t.category, t.priority,
           null::uuid as booking_id, t.created_at
    from tasks t
    where t.workspace_id = p_workspace and t.deleted_at is null and v_type in ('any', 'job')
    union all
    select s.id, 'prep', s.title, b.house_id, s.assignee, null::uuid, (s.due_at at time zone 'Europe/Madrid')::date,
           case when s.status = 'completed' then 'done' else 'open' end, s.status, s.phase, null,
           s.booking_id, s.created_at
    from stay_tasks s join bookings b on b.id = s.booking_id
    where s.workspace_id = p_workspace and b.deleted_at is null and b.status <> 'cancelled' and v_type in ('any', 'prep')
  ),
  hits as (
    select j.* from jobs j
    where (v_status = 'all' or j.state = v_status)
      and (v_house is null or j.house_id = v_house)
      and (v_from is null or j.due >= v_from) and (v_to is null or j.due <= v_to)
      and (v_query = '' or not exists (select 1 from unnest(string_to_array(v_query, ' ')) w where w <> '' and position(w in public.casa_fold(j.title)) = 0))
      and (v_person = '' or public.casa_name_match(coalesce(j.person, ''), v_person))
      and (v_contact is null or j.contact_id = v_contact or (v_contact_name is not null and public.casa_fold(coalesce(j.person, '')) = v_contact_name))
  )
  select coalesce((select jsonb_agg(jsonb_build_object(
            'id', h.id, 'type', h.type, 'title', h.title, 'house_id', h.house_id,
            'villa', coalesce((select x.name from houses x where x.id = h.house_id), 'All villas'),
            'person', h.person, 'contact_id', h.contact_id, 'due', h.due, 'status', h.status, 'done', h.state = 'done',
            'category', h.category, 'priority', h.priority,
            'stay', case when h.booking_id is null then null else (select jsonb_build_object('id', b.id, 'guest', b.guest_name, 'arrival', b.arrival) from bookings b where b.id = h.booking_id) end)
            order by h.due nulls last, h.created_at, h.id)
          from (select * from hits order by due nulls last, created_at, id limit v_limit) h), '[]'::jsonb),
         (select count(*) from hits)
    into v_rows, v_total;
  return jsonb_build_object('rows', v_rows, 'total', v_total, 'more', greatest(v_total - jsonb_array_length(v_rows), 0));
end $fn$;

-- find_contacts: p = { query, kind, limit }. The query matches the name, or the role ("gardener").
create or replace function public.assistant_find_contacts(p_workspace uuid, p jsonb default '{}') returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare
  v_query text := public.casa_fold(p ->> 'query');
  v_kind text := lower(coalesce(nullif(btrim(p ->> 'kind'), ''), 'any'));
  v_limit integer := public.casa_limit(p, 10);
  v_rows jsonb; v_total integer;
begin
  if not public.is_member(p_workspace) then raise exception 'not a member of this workspace' using errcode = '42501'; end if;
  with hits as (
    select c.*, (public.casa_fold(c.name) = v_query) as exact
    from contacts c
    where c.workspace_id = p_workspace and c.deleted_at is null
      and (v_kind = 'any' or c.kind = v_kind)
      and (v_query = '' or public.casa_name_match(c.name, v_query)
           or (coalesce(c.role, '') <> '' and public.casa_name_match(c.role, v_query)))
  )
  select coalesce((select jsonb_agg(jsonb_build_object(
            'id', h.id, 'name', h.name, 'kind', h.kind, 'role', h.role, 'phone', h.phone, 'email', h.email, 'notes', h.notes,
            'agency_id', h.agency_id, 'guest_id', h.guest_id,
            'commission_pct', (select (a.commission_bps / 100.0)::float8 from agencies a where a.id = h.agency_id))
            order by h.exact desc, h.name, h.id)
          from (select * from hits order by exact desc, name, id limit v_limit) h), '[]'::jsonb),
         (select count(*) from hits)
    into v_rows, v_total;
  return jsonb_build_object('rows', v_rows, 'total', v_total, 'more', greatest(v_total - jsonb_array_length(v_rows), 0));
end $fn$;

-- search_history: p = { query, limit }. Older turns of this chat, villa notes, notes and standing rules.
create or replace function public.assistant_search_history(p_workspace uuid, p_chat text, p jsonb default '{}') returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare
  v_query text := public.casa_fold(p ->> 'query');
  v_limit integer := public.casa_limit(p, 8);
  v_rows jsonb;
begin
  if not public.is_member(p_workspace) then raise exception 'not a member of this workspace' using errcode = '42501'; end if;
  if v_query = '' then return jsonb_build_object('rows', '[]'::jsonb, 'total', 0, 'more', 0); end if;
  with src as (
    select 'turn'::text as kind, t.id::text as id, t.created_at as at,
           left('Owner: ' || coalesce(t.user_text, '') || coalesce(' / Assistant: ' || t.reply, ''), 500) as text,
           coalesce(t.user_text, '') || ' ' || coalesce(t.reply, '') || ' ' || coalesce(t.attachment_text, '') as hay, 2 as prio
    from assistant_turns t
    where t.workspace_id = p_workspace and t.chat_id = p_chat and t.status = 'done'
    union all
    select n.kind, n.id::text, n.created_at,
           left(n.body, 500) || coalesce(' (villa: ' || (select h.name from houses h where h.id = n.house_id) || ')', ''), n.body, 0
    from notes n where n.workspace_id = p_workspace and n.deleted_at is null
    union all
    select 'villa_notes', h.id::text, null::timestamptz, left('Notes for ' || h.name || ': ' || h.notes, 700), h.notes, 1
    from houses h where h.workspace_id = p_workspace and coalesce(btrim(h.notes), '') <> ''
  ),
  hits as (
    select s.* from src s
    where not exists (select 1 from unnest(string_to_array(v_query, ' ')) w where length(w) > 1 and position(w in public.casa_fold(s.hay)) = 0)
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', h.kind, 'id', h.id, 'at', h.at, 'text', h.text) order by h.prio, h.at desc nulls last), '[]'::jsonb)
    into v_rows
  from (select * from hits order by prio, at desc nulls last limit v_limit) h;
  return jsonb_build_object('rows', v_rows, 'total', jsonb_array_length(v_rows), 'more', 0);
end $fn$;

-- One row of a table the assistant may write, as JSON. Null when it is not visible to the caller.
create or replace function public.assistant_row(p_table text, p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare v jsonb;
begin
  if p_id is null then return null; end if;
  if p_table not in ('bookings', 'expenses', 'tasks', 'stay_tasks', 'guest_services', 'stay_events', 'guest_requests', 'guests', 'contacts', 'notes', 'agencies', 'houses') then
    raise exception 'assistant_row: table % is not allowed', p_table using errcode = '22023';
  end if;
  execute format('select to_jsonb(t) from %I t where t.id = $1', p_table) into v using p_id;
  return v;
end $fn$;

-- The open jobs of one person, for "send Bob his to-do list". Read from the database, never typed by the model.
create or replace function public.assistant_open_jobs_for(p_workspace uuid, p_contact uuid) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(public.assistant_find_jobs(p_workspace, jsonb_build_object('contact_id', p_contact, 'status', 'open', 'limit', 25)) -> 'rows', '[]'::jsonb);
$$;

grant execute on function public.assistant_find_stays(uuid, jsonb), public.assistant_get_stay(uuid, uuid, date),
  public.assistant_find_expenses(uuid, jsonb), public.assistant_find_jobs(uuid, jsonb), public.assistant_find_contacts(uuid, jsonb),
  public.assistant_search_history(uuid, text, jsonb), public.assistant_row(text, uuid), public.assistant_open_jobs_for(uuid, uuid) to authenticated;

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 51));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
