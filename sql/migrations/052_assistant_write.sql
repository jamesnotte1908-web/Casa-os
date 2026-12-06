-- Casa OS migration 052: turns, proposals, and the ONLY code that writes records for the assistant.
-- Adds functions only. Safe to re-run. Requires 010 to 051.
--
-- The model proposes. Code decides. The owner confirms.
--   assistant_propose()  stores a card (called by the Worker with the owner's token). Writes no record.
--   apply_proposal()     called by the site when the owner taps Confirm. One transaction, runs once.
--   undo_proposal()      reverses what apply wrote, from the stored "before" and "result".
--   dismiss_proposal()   the owner threw the card away.
-- Every function runs with the caller's rights: row-level security still decides what he may touch.

-- ---------- generic, column-whitelisted insert and update from JSON ----------
create or replace function public.casa_insert(p_table text, p_row jsonb, p_cols text[]) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $fn$
declare v_cols text; v jsonb;
begin
  -- A value that is JSON null means "not given": leave the column out so its default applies. Live has columns that
  -- are NOT NULL with a default (expenses.description, bookings.commission_cents); an explicit null there is an error.
  -- Only the top level is cleaned: nulls inside a JSON value (a payment line's "due") are data and stay.
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into p_row from jsonb_each(p_row) e where e.value <> 'null'::jsonb;
  select string_agg(format('%I', c), ', ' order by c) into v_cols from unnest(p_cols) c where p_row ? c;
  if v_cols is null then raise exception 'nothing to insert into %', p_table; end if;
  execute format('insert into %I (%s) select %s from jsonb_populate_record(null::%I, $1) returning to_jsonb(%I.*)',
                 p_table, v_cols, v_cols, p_table, p_table) into v using p_row;
  return v;
end $fn$;

create or replace function public.casa_update(p_table text, p_id uuid, p_patch jsonb, p_cols text[]) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $fn$
declare v_cols text; v jsonb;
begin
  select string_agg(format('%I', c), ', ' order by c) into v_cols from unnest(p_cols) c where p_patch ? c;
  if v_cols is null then
    execute format('select to_jsonb(t) from %I t where t.id = $1', p_table) into v using p_id;
  else
    execute format('update %I t set (%s) = (select %s from jsonb_populate_record(null::%I, $1)) where t.id = $2 returning to_jsonb(t.*)',
                   p_table, v_cols, v_cols, p_table) into v using p_patch, p_id;
  end if;
  if v is null then raise exception 'the record was not found, or you may not change it' using errcode = '42501'; end if;
  return v;
end $fn$;

create or replace function public.casa_cols(p_table text) returns text[]
language sql immutable as $$
  select case p_table
    when 'bookings' then array['workspace_id','house_id','guest_name','arrival','departure','rent_cents','friend','agency_id','commission_bps','commission_cents','status','guest_count','deposit_cents','notes','check_in_time','check_out_time','source_channel','needs_review','checked_in_at','checked_out_at','payments','source','created_by','guest_id','deleted_at']
    when 'expenses' then array['workspace_id','house_id','category','vendor','description','gross_cents','net_cents','vat_cents','vat_bps','method','date','invoice_number','receipt_path','source','needs_review','created_by','deleted_at']
    when 'tasks' then array['workspace_id','house_id','title','category','assignee','contact_id','due','priority','status','completed_at','deleted_at']
    when 'stay_tasks' then array['id','workspace_id','booking_id','event_id','phase','title','assignee','due_at','note','status','sort_order','created_at']
    when 'guest_services' then array['id','workspace_id','booking_id','event_id','name','date','time','provider','status','price_cents','cost_cents','notes','created_at']
    when 'stay_events' then array['id','workspace_id','booking_id','name','date','start_time','end_time','location','guest_count','notes','status','created_at']
    when 'guest_requests' then array['id','workspace_id','booking_id','text','status','assignee','notes','requested_at','created_at']
    when 'contacts' then array['workspace_id','name','kind','role','phone','email','notes','guest_id','agency_id','deleted_at','updated_at']
    when 'notes' then array['workspace_id','house_id','kind','body','created_by','deleted_at','updated_at']
    else array[]::text[] end;
$$;

-- ---------- preflight: one call tells the Worker who this is, what he may do, and the small map ----------
create or replace function public.assistant_preflight(p_workspace uuid, p_chat text, p_today date default null) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Europe/Madrid')::date);
  v_month_start timestamptz := (date_trunc('month', now() at time zone 'Europe/Madrid')) at time zone 'Europe/Madrid';
  v_ws workspaces; v_role text; v_enabled boolean; v_cap integer; v_used_micro bigint; v_chat jsonb; v_turns jsonb;
begin
  if p_workspace is null or not public.is_member(p_workspace) then return jsonb_build_object('member', false); end if;
  select * into v_ws from workspaces where id = p_workspace;
  if not found then return jsonb_build_object('member', false); end if;
  v_role := case when v_ws.owner_id = auth.uid() then 'owner' else coalesce((
    select m.role from members m
    where m.workspace_id = p_workspace and (m.user_id = auth.uid() or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
    order by case m.role when 'owner' then 0 when 'manager' then 1 else 2 end limit 1), 'viewer') end;
  select coalesce(a.assistant_v2, false), coalesce(a.ai_monthly_cap_usd_cents, 2000) into v_enabled, v_cap
    from (select 1) one left join workspace_admin a on a.workspace_id = p_workspace;
  select coalesce(sum(u.cost_microusd), 0) into v_used_micro from ai_usage u where u.workspace_id = p_workspace and u.created_at >= v_month_start;

  if p_chat is distinct from 'all' and not exists (select 1 from houses h where h.workspace_id = p_workspace and h.id::text = p_chat) then
    return jsonb_build_object('member', true, 'role', v_role, 'error', 'unknown_chat');
  end if;

  select coalesce(jsonb_agg(x.turn order by x.created_at), '[]'::jsonb) into v_turns
  from (
    select t.created_at, jsonb_build_object(
             'id', t.id, 'at', t.created_at, 'user', t.user_text, 'attachment', t.attachment_text, 'attachment_path', t.attachment_path, 'reading', t.attachment_reading, 'reply', t.reply, 'question', t.question,
             'cards', coalesce((select jsonb_agg(jsonb_build_object('summary', p.summary, 'status', p.status, 'tool', p.tool, 'action', p.action) order by p.created_at)
                                from assistant_proposals p where p.turn_id = t.id), '[]'::jsonb)) as turn
    from assistant_turns t
    where t.workspace_id = p_workspace and t.chat_id = p_chat and t.status = 'done'
    order by t.created_at desc limit 12
  ) x;
  select jsonb_build_object('summary', c.summary, 'summarized_through', c.summarized_through) into v_chat
    from assistant_chats c where c.workspace_id = p_workspace and c.chat_id = p_chat;

  return jsonb_build_object(
    'member', true, 'role', v_role, 'can_write', v_role in ('owner', 'manager'), 'enabled', v_enabled, 'today', v_today,
    'cap', jsonb_build_object('limit_cents', v_cap, 'used_cents', ceil(v_used_micro / 10000.0)::bigint, 'over', v_used_micro >= v_cap::bigint * 10000),
    'workspace', jsonb_build_object('id', v_ws.id, 'name', v_ws.name),
    -- closed: the villa was closed (migration 008, read from the row so this works before 008 runs too). The Worker keeps
    -- it for names, look-ups and totals, and offers it for nothing new.
    'villas', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'short_name', h.short_name, 'closed', coalesce(to_jsonb(h) ->> 'closed_at', '') <> '') order by h.sort_order, h.name)
                        from houses h where h.workspace_id = p_workspace), '[]'::jsonb),
    'agencies', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'commission_pct', (a.commission_bps / 100.0)::float8) order by a.name)
                          from agencies a where a.workspace_id = p_workspace), '[]'::jsonb),
    -- Guests the records know as friends or family: every stay under that name was one that nobody paid for. The assistant
    -- is told their names, so it never asks them who pays or who brought them. (Added 30 November 2026: it asked.)
    'friends', coalesce((select jsonb_agg(f.name order by f.last_stay desc)
                         from (select min(btrim(b.guest_name)) as name, max(b.arrival) as last_stay from bookings b
                               where b.workspace_id = p_workspace and b.deleted_at is null and b.source is distinct from 'income' and coalesce(btrim(b.guest_name), '') <> ''
                               group by public.casa_fold(b.guest_name) having bool_and(coalesce(b.friend, false))
                               order by max(b.arrival) desc limit 40) f), '[]'::jsonb),
    -- People with a role written on their contact card ("friend", "mum", "my brother"). The Worker reads the role.
    'people', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'role', c.role) order by c.name)
                        from (select c.name, c.role from contacts c
                              where c.workspace_id = p_workspace and c.deleted_at is null and c.kind in ('guest', 'other', 'owner') and coalesce(btrim(c.role), '') <> ''
                              order by c.created_at desc limit 60) c), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(r.body order by r.created_at desc)
                       from (select n.body, n.created_at from notes n where n.workspace_id = p_workspace and n.kind = 'rule' and n.deleted_at is null
                             order by n.created_at desc limit 30) r), '[]'::jsonb),
    'chat', jsonb_build_object('id', p_chat, 'summary', v_chat ->> 'summary', 'summarized_through', v_chat ->> 'summarized_through',
                               'turn_count', (select count(*) from assistant_turns t where t.workspace_id = p_workspace and t.chat_id = p_chat and t.status = 'done'),
                               'turns', v_turns));
end $fn$;

-- The short version of the preflight, for the voice endpoint and the old assistant: may this person use the assistant
-- here, and is there budget left this month? One call, no map.
create or replace function public.casa_ai_allowed(p_workspace uuid) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare v_cap integer; v_used bigint;
  v_month_start timestamptz := date_trunc('month', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';
begin
  if p_workspace is null or not public.is_member(p_workspace) then return jsonb_build_object('member', false); end if;
  select coalesce(a.ai_monthly_cap_usd_cents, 2000) into v_cap from (select 1) one left join workspace_admin a on a.workspace_id = p_workspace;
  select coalesce(sum(u.cost_microusd), 0) into v_used from ai_usage u where u.workspace_id = p_workspace and u.created_at >= v_month_start;
  return jsonb_build_object('member', true, 'can_write', public.can_write(p_workspace), 'over', v_used >= v_cap::bigint * 10000);
end $fn$;

-- ---------- turns ----------
-- what a repeated request gets back: the turn as it stands, with its cards
create or replace function public.casa_turn_echo(t assistant_turns) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $fn$
  select jsonb_build_object('existing', jsonb_build_object(
    'turn_id', t.id, 'status', t.status, 'reply', t.reply, 'question', t.question,
    'proposals', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at) from assistant_proposals p where p.turn_id = t.id), '[]'::jsonb)));
$fn$;

create or replace function public.assistant_begin_turn(p_workspace uuid, p_chat text, p_client_turn_id uuid, p_text text, p_attachment_path text default null) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $fn$
declare t assistant_turns;
begin
  if not public.is_member(p_workspace) then raise exception 'not a member of this workspace' using errcode = '42501'; end if;
  if p_client_turn_id is not null then
    select * into t from assistant_turns where workspace_id = p_workspace and user_id = auth.uid() and client_turn_id = p_client_turn_id for update;
    if found then
      -- a turn that failed, or one that has been "running" for longer than any request can last, is run again on a retry
      if t.status = 'error' or (t.status = 'running' and t.created_at < now() - interval '3 minutes') then
        update assistant_turns set status = 'running', error = null, reply = null, question = null, api_messages = null, created_at = now(), finished_at = null,
               user_text = coalesce(p_text, ''), attachment_path = p_attachment_path where id = t.id;
        return jsonb_build_object('turn_id', t.id, 'retry', true);
      end if;
      return public.casa_turn_echo(t);
    end if;
  end if;
  begin
    insert into assistant_turns (workspace_id, chat_id, user_id, client_turn_id, user_text, attachment_path, status)
    values (p_workspace, p_chat, auth.uid(), p_client_turn_id, coalesce(p_text, ''), p_attachment_path, 'running')
    returning * into t;
  exception when unique_violation then -- the same message arrived twice in the same instant
    select * into t from assistant_turns where workspace_id = p_workspace and user_id = auth.uid() and client_turn_id = p_client_turn_id;
    return public.casa_turn_echo(t);
  end;
  return jsonb_build_object('turn_id', t.id);
end $fn$;

create or replace function public.assistant_finish_turn(p_turn uuid, p jsonb) returns void
language plpgsql security invoker set search_path = public, pg_temp as $fn$
begin
  update assistant_turns set
    reply = p ->> 'reply', question = nullif(p -> 'question', 'null'::jsonb), api_messages = p -> 'api_messages',
    rounds = (p ->> 'rounds')::integer, model = p ->> 'model', attachment_text = coalesce(p ->> 'attachment_text', attachment_text),
    attachment_reading = coalesce(nullif(p -> 'attachment_reading', 'null'::jsonb), attachment_reading),
    status = coalesce(nullif(p ->> 'status', ''), 'done'), error = p ->> 'error', finished_at = now()
  where id = p_turn and user_id = auth.uid();
end $fn$;

create or replace function public.assistant_log_usage(p jsonb) returns void
language plpgsql security invoker set search_path = public, pg_temp as $fn$
begin
  insert into ai_usage (workspace_id, user_id, turn_id, kind, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_microusd)
  values ((p ->> 'workspace_id')::uuid, auth.uid(), public.casa_uuid(p ->> 'turn_id'), coalesce(p ->> 'kind', 'chat'), p ->> 'model',
          coalesce((p ->> 'input_tokens')::integer, 0), coalesce((p ->> 'output_tokens')::integer, 0),
          coalesce((p ->> 'cache_read_tokens')::integer, 0), coalesce((p ->> 'cache_write_tokens')::integer, 0),
          coalesce((p ->> 'cost_microusd')::bigint, 0));
end $fn$;

create or replace function public.assistant_set_summary(p_workspace uuid, p_chat text, p_summary text, p_through timestamptz) returns void
language plpgsql security invoker set search_path = public, pg_temp as $fn$
begin
  insert into assistant_chats (workspace_id, chat_id, summary, summarized_through, updated_at)
  values (p_workspace, p_chat, p_summary, p_through, now())
  on conflict (workspace_id, chat_id) do update set summary = excluded.summary, summarized_through = excluded.summarized_through, updated_at = now();
end $fn$;

-- Turns that are older than the replayed window and not yet summarised (input for the running summary).
create or replace function public.assistant_turns_to_summarise(p_workspace uuid, p_chat text, p_keep integer default 12) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', x.created_at, 'user', x.user_text, 'attachment', x.attachment_text, 'reply', x.reply,
           'cards', coalesce((select jsonb_agg(jsonb_build_object('summary', p.summary, 'status', p.status) order by p.created_at) from assistant_proposals p where p.turn_id = x.id), '[]'::jsonb))
           order by x.created_at), '[]'::jsonb)
  from (
    select t.* from assistant_turns t
    where t.workspace_id = p_workspace and t.chat_id = p_chat and t.status = 'done'
      and t.created_at > coalesce((select c.summarized_through from assistant_chats c where c.workspace_id = p_workspace and c.chat_id = p_chat), '-infinity'::timestamptz)
      and t.created_at < coalesce((select min(k.created_at) from (select created_at from assistant_turns
                                    where workspace_id = p_workspace and chat_id = p_chat and status = 'done' order by created_at desc limit p_keep) k), 'infinity'::timestamptz)
    order by t.created_at limit 60
  ) x;
$$;

-- ---------- proposals ----------
-- "Did this record change?" compares whole rows, without two columns that say nothing about its content:
-- updated_at (it moves on every write, also one that changes nothing) and guest_id (linking a stay to a guest record,
-- which a preference card does, is not a change to the stay). Without this, confirming "he is vegan" made the
-- payment card of the same message stale. (Review, 29 November 2026.)
create or replace function public.casa_cmp(j jsonb) returns jsonb
language sql immutable as $$ select case when j is null or jsonb_typeof(j) <> 'object' then j else j - 'updated_at' - 'guest_id' end $$;

-- A villa's default checklist is copied onto a stay ONCE, here, under a lock on the stay. The site used to do the copy
-- itself from what it had on screen, so a stay made by a card (which copies the list in the same write) got the list
-- a second time on every device that had Operations open, and one prep task added by chat stopped the list from ever
-- arriving. From schema 52 the site calls this function instead. Returns the ids it inserted (none on a second call).
create or replace function public.casa_ensure_stay_tasks(p_booking uuid) returns uuid[]
language plpgsql security invoker set search_path = public, pg_temp as $fn$
declare b bookings; v_ids uuid[];
begin
  select * into b from bookings where id = p_booking for update;
  if not found then return array[]::uuid[]; end if;
  if exists (select 1 from stay_tasks t where t.booking_id = p_booking) then return array[]::uuid[]; end if;
  with ins as (
    insert into stay_tasks (workspace_id, booking_id, phase, title, sort_order)
    select b.workspace_id, b.id, d.phase, d.title, d.sort_order from house_default_tasks d where d.house_id = b.house_id order by d.sort_order
    returning id)
  select array_agg(id) into v_ids from ins;
  return coalesce(v_ids, array[]::uuid[]);
end $fn$;

create or replace function public.assistant_propose(p jsonb) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $fn$
declare
  v_ws uuid := (p ->> 'workspace_id')::uuid;
  v_table text := nullif(p ->> 'target_table', '');
  v_target uuid := public.casa_uuid(p ->> 'target_id');
  v_before jsonb := nullif(p -> 'before', 'null'::jsonb);
  v_now jsonb; r assistant_proposals;
begin
  if not public.can_write(v_ws) then raise exception 'you may look but not change things in this workspace' using errcode = '42501'; end if;
  if v_target is not null then
    v_now := public.assistant_row(v_table, v_target);
    if v_now is null then raise exception 'the record this card is about was not found' using errcode = 'CASA2'; end if;
    if v_now ->> 'workspace_id' is distinct from v_ws::text then raise exception 'that record belongs to another workspace' using errcode = '42501'; end if;
    if v_before is null or public.casa_cmp(v_now) is distinct from public.casa_cmp(v_before) then raise exception 'the record changed while the card was being prepared' using errcode = 'CASA3', hint = 'Look the record up again and propose again.'; end if;
  end if;
  insert into assistant_proposals (workspace_id, chat_id, turn_id, tool, action, target_table, target_id, before, patch, summary, card, warnings, created_by)
  values (v_ws, p ->> 'chat_id', public.casa_uuid(p ->> 'turn_id'), p ->> 'tool', p ->> 'action', v_table, v_target, v_before,
          coalesce(p -> 'patch', '{}'::jsonb), coalesce(p ->> 'summary', ''), coalesce(p -> 'card', '{}'::jsonb), coalesce(p -> 'warnings', '[]'::jsonb), auth.uid())
  returning * into r;
  return to_jsonb(r);
end $fn$;

-- payment lines of one booking as a JSON array (never null)
create or replace function public.casa_payments_of(p_row jsonb) returns jsonb
language sql immutable as $$
  select case when jsonb_typeof(p_row -> 'payments') = 'array' then p_row -> 'payments' else '[]'::jsonb end;
$$;

-- The dispatcher: what Confirm writes, per tool and action. Returns { table, id, after, ... } for undo.
create or replace function public.casa_apply(pr assistant_proposals) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $fn$
declare
  p jsonb := pr.patch; ws uuid := pr.workspace_id; v jsonb; v_row jsonb; v_id uuid; v_ids uuid[];
  v_pay jsonb; v_line jsonb; v_pid text; v_agency uuid; v_bps integer; v_rent bigint; v_guest uuid; v_created boolean := false; v_linked boolean := false;
  v_prev jsonb; v_set jsonb;
begin
  -- ===== stays =====
  if pr.tool = 'propose_stay' then
    if pr.action = 'create' then
      v_agency := public.casa_uuid(p ->> 'agency_id');
      if p ? 'new_agency' and v_agency is null then
        select a.id into v_agency from agencies a where a.workspace_id = ws and public.casa_fold(a.name) = public.casa_fold(p #>> '{new_agency,name}') limit 1;
        if v_agency is null then
          insert into agencies (workspace_id, name, commission_bps) values (ws, p #>> '{new_agency,name}', nullif(p #>> '{new_agency,commission_bps}', '')::integer) returning id into v_agency;
          v_created := true;
        end if;
      end if;
      v_rent := case when coalesce((p ->> 'friend')::boolean, false) then 0 else coalesce((p ->> 'rent_cents')::bigint, 0) end;
      v_bps := case when coalesce((p ->> 'friend')::boolean, false) then null else nullif(p ->> 'commission_bps', '')::integer end;
      v_row := (p - 'new_agency') || jsonb_build_object(
        'workspace_id', ws, 'agency_id', v_agency, 'rent_cents', v_rent, 'commission_bps', v_bps, 'commission_cents', public.casa_bps(v_rent, v_bps),
        'status', coalesce(nullif(p ->> 'status', ''), 'option'), 'source', 'chat', 'created_by', auth.uid());
      v := public.casa_insert('bookings', v_row, public.casa_cols('bookings'));
      v_id := (v ->> 'id')::uuid;
      v_ids := public.casa_ensure_stay_tasks(v_id);
      return jsonb_build_object('table', 'bookings', 'id', v_id, 'after', v, 'created_agency_id', case when v_created then v_agency end, 'prep_task_ids', coalesce(to_jsonb(v_ids), '[]'::jsonb));
    elsif pr.action = 'update' then
      v_row := p;
      if p ? 'rent_cents' or p ? 'commission_bps' or p ? 'friend' then
        if coalesce((coalesce(p -> 'friend', pr.before -> 'friend'))::boolean, false) then
          -- What the card shows is what is written. A card that sets a rent or a commission on a friends-or-family
          -- stay without also making it a paying stay is refused; it is never "saved" with 0 in place of the rent.
          if coalesce((p ->> 'rent_cents')::bigint, 0) > 0 or coalesce(nullif(p ->> 'commission_bps', '')::integer, 0) > 0 then
            raise exception 'a friends-or-family stay has no rent or commission; say that it is a paying stay now' using errcode = '23514';
          end if;
          v_row := v_row || jsonb_build_object('rent_cents', 0, 'commission_bps', null, 'commission_cents', 0);
        else
          v_rent := coalesce((p ->> 'rent_cents')::bigint, (pr.before ->> 'rent_cents')::bigint, 0);
          v_bps := case when p ? 'commission_bps' then nullif(p ->> 'commission_bps', '')::integer else nullif(pr.before ->> 'commission_bps', '')::integer end;
          v_row := v_row || jsonb_build_object('commission_cents', public.casa_bps(v_rent, v_bps));
        end if;
      end if;
      v := public.casa_update('bookings', pr.target_id, v_row, public.casa_cols('bookings'));
      return jsonb_build_object('table', 'bookings', 'id', pr.target_id, 'after', v, 'changed', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(v_row) k));
    elsif pr.action = 'cancel' then
      v := public.casa_update('bookings', pr.target_id, jsonb_build_object('status', 'cancelled'), public.casa_cols('bookings'));
      return jsonb_build_object('table', 'bookings', 'id', pr.target_id, 'after', v, 'changed', '["status"]'::jsonb);
    elsif pr.action = 'delete' then
      v := public.casa_update('bookings', pr.target_id, jsonb_build_object('deleted_at', now()), public.casa_cols('bookings'));
      return jsonb_build_object('table', 'bookings', 'id', pr.target_id, 'after', v, 'changed', '["deleted_at"]'::jsonb);
    end if;

  -- ===== payments (lines inside the booking, changed atomically under the row lock) =====
  elsif pr.tool = 'propose_payment' then
    if pr.action = 'record' and p ->> 'mode' = 'income' then
      v_pid := gen_random_uuid()::text;
      v_line := jsonb_build_object('id', v_pid, 'label', coalesce(p ->> 'label', 'Payment'), 'due', p ->> 'received', 'amount', (p ->> 'amount_cents')::bigint, 'received', p ->> 'received', 'method', p ->> 'method');
      v := public.casa_insert('bookings', jsonb_build_object(
        'workspace_id', ws, 'house_id', p ->> 'house_id', 'status', 'completed', 'guest_name', coalesce(nullif(p ->> 'payer', ''), 'Payment received'), 'friend', false,
        'arrival', p ->> 'received', 'departure', ((p ->> 'received')::date + 1), 'rent_cents', (p ->> 'amount_cents')::bigint, 'commission_cents', 0, 'deposit_cents', 0,
        'notes', 'Money received: ' || coalesce(p ->> 'label', 'payment') || coalesce(' — ' || nullif(p ->> 'description', ''), ''),
        'payments', jsonb_build_array(v_line), 'source', 'income', 'needs_review', false, 'created_by', auth.uid()), public.casa_cols('bookings'));
      return jsonb_build_object('table', 'bookings', 'id', (v ->> 'id')::uuid, 'after', v, 'payment_id', v_pid, 'income', true);
    end if;
    perform 1 from bookings where id = pr.target_id for update;
    v_pay := public.casa_payments_of(pr.before);
    v_pid := p ->> 'payment_id';
    if pr.action = 'record' and p ->> 'mode' = 'mark' then
      if not exists (select 1 from jsonb_array_elements(v_pay) e where e ->> 'id' = v_pid and coalesce(e ->> 'received', '') = '') then
        raise exception 'that payment line is no longer waiting to be received';
      end if;
      select jsonb_agg(case when e ->> 'id' = v_pid then e || jsonb_build_object('received', p ->> 'received', 'method', coalesce(p ->> 'method', e ->> 'method')) else e end order by ord)
        into v_pay from jsonb_array_elements(v_pay) with ordinality t(e, ord);
    elsif pr.action = 'record' then
      v_pid := gen_random_uuid()::text;
      v_pay := v_pay || jsonb_build_array(jsonb_build_object('id', v_pid, 'label', coalesce(p ->> 'label', 'Payment'), 'due', p ->> 'received', 'amount', (p ->> 'amount_cents')::bigint, 'received', p ->> 'received', 'method', p ->> 'method'));
    elsif pr.action = 'update' then
      if not exists (select 1 from jsonb_array_elements(v_pay) e where e ->> 'id' = v_pid) then raise exception 'that payment line no longer exists'; end if;
      v_set := coalesce(p -> 'set', '{}'::jsonb);
      if v_set ? 'amount_cents' then v_set := (v_set - 'amount_cents') || jsonb_build_object('amount', (v_set ->> 'amount_cents')::bigint); end if;
      select jsonb_agg(case when e ->> 'id' = v_pid then e || v_set else e end order by ord) into v_pay from jsonb_array_elements(v_pay) with ordinality t(e, ord);
    elsif pr.action = 'delete' then
      if not exists (select 1 from jsonb_array_elements(v_pay) e where e ->> 'id' = v_pid) then raise exception 'that payment line no longer exists'; end if;
      select coalesce(jsonb_agg(e order by ord), '[]'::jsonb) into v_pay from jsonb_array_elements(v_pay) with ordinality t(e, ord) where e ->> 'id' is distinct from v_pid;
    end if;
    v := public.casa_update('bookings', pr.target_id, jsonb_build_object('payments', v_pay), public.casa_cols('bookings'));
    return jsonb_build_object('table', 'bookings', 'id', pr.target_id, 'after', v, 'payment_id', v_pid, 'changed', '["payments"]'::jsonb);

  -- ===== expenses =====
  elsif pr.tool = 'propose_expense' then
    if pr.action = 'create' then
      if coalesce(p ->> 'invoice_number', '') <> '' and coalesce(p ->> 'vendor', '') <> '' and exists (
           select 1 from expenses e where e.workspace_id = ws and e.deleted_at is null
             and public.casa_fold(e.invoice_number) = public.casa_fold(p ->> 'invoice_number') and public.casa_fold(e.vendor) = public.casa_fold(p ->> 'vendor')) then
        raise exception 'this invoice is already entered' using errcode = 'CASA4';
      end if;
      v := public.casa_insert('expenses', p || jsonb_build_object('workspace_id', ws, 'created_by', auth.uid()), public.casa_cols('expenses'));
      return jsonb_build_object('table', 'expenses', 'id', (v ->> 'id')::uuid, 'after', v);
    elsif pr.action = 'update' then
      v := public.casa_update('expenses', pr.target_id, p, public.casa_cols('expenses'));
      return jsonb_build_object('table', 'expenses', 'id', pr.target_id, 'after', v, 'changed', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p) k));
    elsif pr.action = 'delete' then
      v := public.casa_update('expenses', pr.target_id, jsonb_build_object('deleted_at', now()), public.casa_cols('expenses'));
      return jsonb_build_object('table', 'expenses', 'id', pr.target_id, 'after', v, 'changed', '["deleted_at"]'::jsonb);
    end if;

  -- ===== jobs and prep tasks =====
  elsif pr.tool = 'propose_job' then
    if coalesce(pr.target_table, p ->> 'table', 'tasks') = 'stay_tasks' then
      if pr.action = 'create' then
        -- the villa's own checklist first, if this stay does not have it yet: a task added by chat must not be the
        -- reason the checklist never arrives
        perform public.casa_ensure_stay_tasks((p ->> 'booking_id')::uuid);
        v := public.casa_insert('stay_tasks', (p - 'table') || jsonb_build_object('workspace_id', ws,
               'sort_order', coalesce((select max(s.sort_order) + 1 from stay_tasks s where s.booking_id = (p ->> 'booking_id')::uuid), 1)), public.casa_cols('stay_tasks'));
        return jsonb_build_object('table', 'stay_tasks', 'id', (v ->> 'id')::uuid, 'after', v);
      elsif pr.action in ('update', 'complete') then
        v := public.casa_update('stay_tasks', pr.target_id, case when pr.action = 'complete' then p || jsonb_build_object('status', 'completed') else p end, public.casa_cols('stay_tasks'));
        return jsonb_build_object('table', 'stay_tasks', 'id', pr.target_id, 'after', v, 'changed', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p || case when pr.action = 'complete' then '{"status":1}'::jsonb else '{}'::jsonb end) k));
      elsif pr.action = 'delete' then
        delete from stay_tasks where id = pr.target_id;
        if not found then raise exception 'the task was not found, or you may not remove it' using errcode = '42501'; end if;
        return jsonb_build_object('table', 'stay_tasks', 'id', pr.target_id, 'after', null, 'deleted', true);
      end if;
    else
      if pr.action = 'create' then
        v := public.casa_insert('tasks', (p - 'table') || jsonb_build_object('workspace_id', ws), public.casa_cols('tasks'));
        return jsonb_build_object('table', 'tasks', 'id', (v ->> 'id')::uuid, 'after', v);
      elsif pr.action = 'update' then
        v := public.casa_update('tasks', pr.target_id, p, public.casa_cols('tasks'));
        return jsonb_build_object('table', 'tasks', 'id', pr.target_id, 'after', v, 'changed', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p) k));
      elsif pr.action = 'complete' then
        v := public.casa_update('tasks', pr.target_id, p || jsonb_build_object('status', 'done', 'completed_at', now()), public.casa_cols('tasks'));
        return jsonb_build_object('table', 'tasks', 'id', pr.target_id, 'after', v, 'changed', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p || '{"status":1,"completed_at":1}'::jsonb) k));
      elsif pr.action = 'delete' then
        v := public.casa_update('tasks', pr.target_id, jsonb_build_object('deleted_at', now()), public.casa_cols('tasks'));
        return jsonb_build_object('table', 'tasks', 'id', pr.target_id, 'after', v, 'changed', '["deleted_at"]'::jsonb);
      end if;
    end if;

  -- ===== services, events, requests, preferences on a stay =====
  elsif pr.tool = 'propose_stay_item' then
    if p ->> 'item_type' = 'preference' then
      if pr.action = 'add' then
        select b.guest_id into v_guest from bookings b where b.id = (p ->> 'booking_id')::uuid;
        if v_guest is null then
          select g.id into v_guest from guests g where g.workspace_id = ws and public.casa_fold(g.name) = public.casa_fold(p ->> 'guest_name') limit 1;
          if v_guest is null then
            insert into guests (workspace_id, name) values (ws, p ->> 'guest_name') returning id into v_guest;
            v_created := true;
          end if;
          update bookings set guest_id = v_guest where id = (p ->> 'booking_id')::uuid and guest_id is null;
          v_linked := found;
        end if;
        update guests g set preferences = coalesce(g.preferences, '[]'::jsonb) || jsonb_build_array(p -> 'pref'), updated_at = now() where g.id = v_guest returning to_jsonb(g.*) into v;
        if v is null then raise exception 'the guest was not found, or you may not change it' using errcode = '42501'; end if;
        return jsonb_build_object('table', 'guests', 'id', v_guest, 'after', v, 'pref', p -> 'pref', 'created_guest', v_created,
                                  'linked_booking_id', case when v_linked then p ->> 'booking_id' end);
      elsif pr.action = 'delete' then
        update guests g set preferences = coalesce((select jsonb_agg(e order by ord) from jsonb_array_elements(coalesce(g.preferences, '[]'::jsonb)) with ordinality t(e, ord)
                                                    where not (e ->> 'key' = p #>> '{pref,key}' and e ->> 'value' = p #>> '{pref,value}')), '[]'::jsonb), updated_at = now()
          where g.id = pr.target_id returning to_jsonb(g.*) into v;
        if v is null then raise exception 'the guest was not found, or you may not change it' using errcode = '42501'; end if;
        return jsonb_build_object('table', 'guests', 'id', pr.target_id, 'after', v, 'pref', p -> 'pref', 'removed', true);
      end if;
    else
      if pr.action = 'add' then
        v := public.casa_insert(p ->> 'table', (p - 'table' - 'item_type') || jsonb_build_object('workspace_id', ws), public.casa_cols(p ->> 'table'));
        return jsonb_build_object('table', p ->> 'table', 'id', (v ->> 'id')::uuid, 'after', v);
      elsif pr.action = 'update' then
        v := public.casa_update(pr.target_table, pr.target_id, p - 'table' - 'item_type', public.casa_cols(pr.target_table));
        return jsonb_build_object('table', pr.target_table, 'id', pr.target_id, 'after', v, 'changed', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(p - 'table' - 'item_type') k));
      elsif pr.action = 'delete' then
        if pr.target_table not in ('guest_services', 'stay_events', 'guest_requests') then raise exception 'cannot remove from %', pr.target_table; end if;
        -- An event takes its preparation tasks with it (the database removes them) and lets go of its services.
        -- Both are kept with the card, so that Undo brings back the whole event and not an empty one.
        if pr.target_table = 'stay_events' then
          select coalesce(jsonb_agg(to_jsonb(t) order by t.sort_order, t.created_at), '[]'::jsonb) into v_prev from stay_tasks t where t.event_id = pr.target_id;
          select coalesce(jsonb_agg(gs.id), '[]'::jsonb) into v_set from guest_services gs where gs.event_id = pr.target_id;
        end if;
        execute format('delete from %I where id = $1', pr.target_table) using pr.target_id;
        return jsonb_build_object('table', pr.target_table, 'id', pr.target_id, 'after', null, 'deleted', true)
               || case when pr.target_table = 'stay_events' then jsonb_build_object('event_tasks', v_prev, 'event_services', v_set) else '{}'::jsonb end;
      end if;
    end if;

  -- ===== contacts (an agency's commission lives on the agency) =====
  elsif pr.tool = 'propose_contact' then
    if pr.action = 'save' then
      v_agency := null;
      if p ->> 'kind' = 'agency' then
        select a.id, a.commission_bps into v_agency, v_bps from agencies a where a.workspace_id = ws and public.casa_fold(a.name) = public.casa_fold(p ->> 'name') limit 1;
        if v_agency is null then
          -- this card makes the contact itself, so the forms' agency-to-contact trigger stands aside for this one insert
          perform set_config('casa.no_contact_sync', '1', true);
          insert into agencies (workspace_id, name, commission_bps) values (ws, p ->> 'name', nullif(p ->> 'commission_bps', '')::integer) returning id into v_agency;
          perform set_config('casa.no_contact_sync', '0', true);
          v_created := true;
        elsif p ? 'commission_bps' then
          v_prev := jsonb_build_object('agency_id', v_agency, 'commission_bps', v_bps);
          update agencies set commission_bps = nullif(p ->> 'commission_bps', '')::integer where id = v_agency;
        end if;
      end if;
      v := public.casa_insert('contacts', (p - 'commission_bps') || jsonb_build_object('workspace_id', ws, 'agency_id', v_agency), public.casa_cols('contacts'));
      return jsonb_build_object('table', 'contacts', 'id', (v ->> 'id')::uuid, 'after', v, 'created_agency_id', case when v_created then v_agency end, 'agency_prev', v_prev,
                                'agency_after', case when v_prev is not null then public.assistant_row('agencies', v_agency) end);
    elsif pr.action = 'update' then
      v_agency := public.casa_uuid(pr.before ->> 'agency_id');
      if p ? 'commission_bps' and v_agency is null then raise exception 'only an agency has a commission'; end if;
      if v_agency is not null and (p ? 'commission_bps' or p ? 'name') then
        -- what the agency was, so that Undo can put back everything this card changes on it (the name too)
        select jsonb_build_object('agency_id', a.id) || case when p ? 'commission_bps' then jsonb_build_object('commission_bps', a.commission_bps) else '{}'::jsonb end
                                                     || case when p ? 'name' then jsonb_build_object('name', a.name) else '{}'::jsonb end
          into v_prev from agencies a where a.id = v_agency;
        update agencies set commission_bps = case when p ? 'commission_bps' then nullif(p ->> 'commission_bps', '')::integer else commission_bps end,
                            name = case when p ? 'name' then p ->> 'name' else name end
         where id = v_agency;
        if not found then raise exception 'the agency was not found, or you may not change it' using errcode = '42501'; end if;
      end if;
      v_row := (p - 'commission_bps') || jsonb_build_object('updated_at', now());
      v := public.casa_update('contacts', pr.target_id, v_row, public.casa_cols('contacts'));
      return jsonb_build_object('table', 'contacts', 'id', pr.target_id, 'after', v, 'agency_prev', v_prev,
                                'agency_after', case when v_prev is not null then public.assistant_row('agencies', v_agency) end,
                                'changed', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(v_row) k));
    elsif pr.action = 'delete' then
      v := public.casa_update('contacts', pr.target_id, jsonb_build_object('deleted_at', now()), public.casa_cols('contacts'));
      return jsonb_build_object('table', 'contacts', 'id', pr.target_id, 'after', v, 'changed', '["deleted_at"]'::jsonb);
    end if;

  -- ===== notes and standing rules =====
  elsif pr.tool = 'propose_note' then
    if pr.action = 'save' then
      v := public.casa_insert('notes', p || jsonb_build_object('workspace_id', ws, 'created_by', auth.uid()), public.casa_cols('notes'));
      return jsonb_build_object('table', 'notes', 'id', (v ->> 'id')::uuid, 'after', v);
    elsif pr.action = 'delete' then
      v := public.casa_update('notes', pr.target_id, jsonb_build_object('deleted_at', now()), public.casa_cols('notes'));
      return jsonb_build_object('table', 'notes', 'id', pr.target_id, 'after', v, 'changed', '["deleted_at"]'::jsonb);
    end if;

  -- ===== nothing to write: the site opens WhatsApp or mail, or builds the file =====
  elsif pr.tool in ('propose_message', 'make_export') then
    return jsonb_build_object('table', null, 'id', null, 'after', null, 'payload', p);
  end if;

  raise exception 'apply_proposal does not know % / %', pr.tool, pr.action using errcode = '22023';
end $fn$;

create or replace function public.apply_proposal(p_id uuid) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $fn$
declare pr assistant_proposals; v_now jsonb; v_res jsonb; v_msg text; v_state text;
begin
  select * into pr from assistant_proposals where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'This card no longer exists, or you may not confirm it.'); end if;
  if pr.status = 'applied' then return jsonb_build_object('ok', true, 'status', 'applied', 'repeat', true, 'result', pr.result); end if;
  if pr.status <> 'pending' then return jsonb_build_object('ok', false, 'code', 'not_pending', 'status', pr.status, 'message', 'This card was already decided.'); end if;
  if not public.can_write(pr.workspace_id) then return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'You can look but not change things here.'); end if;

  if pr.target_id is not null then
    v_now := public.assistant_row(pr.target_table, pr.target_id);
    if v_now is null or public.casa_cmp(v_now) is distinct from public.casa_cmp(pr.before) then
      update assistant_proposals set status = 'expired', decided_at = now(), decided_by = auth.uid(), result = jsonb_build_object('reason', 'stale') where id = p_id;
      return jsonb_build_object('ok', false, 'code', 'stale', 'status', 'expired', 'message', 'This changed since the card was made. Ask again.');
    end if;
  end if;

  begin
    v_res := public.casa_apply(pr);
  exception when others then
    get stacked diagnostics v_msg = message_text, v_state = returned_sqlstate;
    return jsonb_build_object('ok', false, 'code', case v_state when 'CASA4' then 'duplicate' when '42501' then 'forbidden' when '23514' then 'check' else 'failed' end, 'status', 'pending', 'message', v_msg);
  end;

  update assistant_proposals set status = 'applied', result = v_res, decided_at = now(), decided_by = auth.uid() where id = p_id;
  return jsonb_build_object('ok', true, 'status', 'applied', 'result', v_res);
end $fn$;

-- Reverse what apply wrote. Refuses when the record was changed again afterwards.
create or replace function public.undo_proposal(p_id uuid) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $fn$
declare
  pr assistant_proposals; r jsonb; v_table text; v_tid uuid; v_now jsonb; v_restore jsonb; v_keys text[]; v_ids uuid[];
begin
  select * into pr from assistant_proposals where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'This card no longer exists, or you may not undo it.'); end if;
  if pr.status = 'undone' then return jsonb_build_object('ok', true, 'status', 'undone', 'repeat', true); end if;
  if pr.status <> 'applied' then return jsonb_build_object('ok', false, 'code', 'not_applied', 'status', pr.status, 'message', 'Only something that was saved can be undone.'); end if;
  if not public.can_write(pr.workspace_id) then return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'You can look but not change things here.'); end if;
  r := pr.result; v_table := r ->> 'table'; v_tid := public.casa_uuid(r ->> 'id');
  if v_table is null then return jsonb_build_object('ok', false, 'code', 'not_undoable', 'message', 'There is nothing to undo for this card.'); end if;

  v_now := public.assistant_row(v_table, v_tid);
  if public.casa_cmp(v_now) is distinct from public.casa_cmp(nullif(r -> 'after', 'null'::jsonb)) then
    return jsonb_build_object('ok', false, 'code', 'changed', 'message', 'This was changed again after it was saved. Correct it by hand, or tell the assistant what to change.');
  end if;
  -- a contact card that also wrote to the agency: the agency must still be as the card left it
  if jsonb_typeof(r -> 'agency_after') = 'object'
     and public.casa_cmp(public.assistant_row('agencies', public.casa_uuid(r #>> '{agency_after,id}'))) is distinct from public.casa_cmp(r -> 'agency_after') then
    return jsonb_build_object('ok', false, 'code', 'changed', 'message', 'The agency was changed again after this was saved. Correct it by hand, or tell the assistant what to change.');
  end if;

  if coalesce((r ->> 'deleted')::boolean, false) then
    -- a hard delete: put the row back exactly as it was
    perform public.casa_insert(v_table, pr.before, public.casa_cols(v_table));
    if v_table = 'stay_events' then
      if jsonb_typeof(r -> 'event_tasks') = 'array' then
        insert into stay_tasks select * from jsonb_populate_recordset(null::stay_tasks, r -> 'event_tasks');
      end if;
      if jsonb_typeof(r -> 'event_services') = 'array' then
        update guest_services gs set event_id = v_tid where gs.event_id is null and gs.id in (select x::uuid from jsonb_array_elements_text(r -> 'event_services') x);
      end if;
    end if;
  elsif pr.before is null or pr.target_id is null then
    -- something was created
    if v_table = 'guests' then
      update guests g set preferences = coalesce((select jsonb_agg(e order by ord) from jsonb_array_elements(coalesce(g.preferences, '[]'::jsonb)) with ordinality t(e, ord)
                                                  where not (e ->> 'key' = r #>> '{pref,key}' and e ->> 'value' = r #>> '{pref,value}')), '[]'::jsonb), updated_at = now() where g.id = v_tid;
    elsif v_table in ('bookings', 'expenses', 'tasks', 'contacts', 'notes') then
      execute format('update %I set deleted_at = now() where id = $1', v_table) using v_tid;
      if v_table = 'bookings' and jsonb_typeof(r -> 'prep_task_ids') = 'array' then
        select array_agg(x::uuid) into v_ids from jsonb_array_elements_text(r -> 'prep_task_ids') x;
        delete from stay_tasks where id = any(coalesce(v_ids, array[]::uuid[]));
      end if;
    else
      execute format('delete from %I where id = $1', v_table) using v_tid;
    end if;
  elsif v_table = 'guests' then
    -- a preference was removed: put it back
    update guests g set preferences = coalesce(pr.before -> 'preferences', '[]'::jsonb), updated_at = now() where g.id = v_tid;
  else
    -- something was changed: restore exactly the columns that were written
    select array_agg(k) into v_keys from jsonb_array_elements_text(coalesce(r -> 'changed', '[]'::jsonb)) k;
    v_restore := (select coalesce(jsonb_object_agg(k, pr.before -> k), '{}'::jsonb) from unnest(coalesce(v_keys, array[]::text[])) k where pr.before ? k);
    perform public.casa_update(v_table, v_tid, v_restore, public.casa_cols(v_table));
  end if;
  if r -> 'agency_prev' is not null and jsonb_typeof(r -> 'agency_prev') = 'object' then
    -- put back exactly what the card changed on the agency: its commission, its name, or both
    update agencies a
       set commission_bps = case when r -> 'agency_prev' ? 'commission_bps' then nullif(r #>> '{agency_prev,commission_bps}', '')::integer else a.commission_bps end,
           name = case when r -> 'agency_prev' ? 'name' then r #>> '{agency_prev,name}' else a.name end
     where a.id = (r #>> '{agency_prev,agency_id}')::uuid;
  end if;
  -- A contact card that made a new agency takes that agency back with it, unless a booking has used it since.
  -- (An agency that came with a STAY card stays: the undone stay is kept in "Removed" and still names it.)
  if pr.tool = 'propose_contact' and public.casa_uuid(r ->> 'created_agency_id') is not null then
    delete from agencies a where a.id = public.casa_uuid(r ->> 'created_agency_id') and not exists (select 1 from bookings b where b.agency_id = a.id);
  end if;

  update assistant_proposals set status = 'undone', decided_at = now(), decided_by = auth.uid() where id = p_id;
  return jsonb_build_object('ok', true, 'status', 'undone', 'table', v_table, 'id', v_tid, 'row', public.assistant_row(v_table, v_tid));
end $fn$;

create or replace function public.dismiss_proposal(p_id uuid) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $fn$
declare pr assistant_proposals;
begin
  select * into pr from assistant_proposals where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'This card no longer exists.'); end if;
  if pr.status = 'dismissed' then return jsonb_build_object('ok', true, 'status', 'dismissed', 'repeat', true); end if;
  if pr.status <> 'pending' then return jsonb_build_object('ok', false, 'code', 'not_pending', 'status', pr.status, 'message', 'This card was already decided.'); end if;
  update assistant_proposals set status = 'dismissed', decided_at = now(), decided_by = auth.uid() where id = p_id;
  return jsonb_build_object('ok', true, 'status', 'dismissed');
end $fn$;

-- ---------- what the chat screen shows ----------
create or replace function public.assistant_thread(p_workspace uuid, p_chat text, p_limit integer default 40, p_before timestamptz default null) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(x.turn order by x.created_at), '[]'::jsonb)
  from (
    select t.created_at, jsonb_build_object(
             'id', t.id, 'at', t.created_at, 'user_id', t.user_id, 'text', t.user_text, 'attachment_path', t.attachment_path,
             'reply', t.reply, 'question', t.question, 'status', t.status, 'error', t.error,
             'proposals', coalesce((select jsonb_agg(to_jsonb(p) - 'before' order by p.created_at) from assistant_proposals p where p.turn_id = t.id), '[]'::jsonb)) as turn
    from assistant_turns t
    where t.workspace_id = p_workspace and t.chat_id = p_chat and (p_before is null or t.created_at < p_before)
    order by t.created_at desc limit least(greatest(coalesce(p_limit, 40), 1), 100)
  ) x;
$$;

create or replace function public.assistant_usage_summary(p_workspace uuid) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $fn$
declare v_cap integer; v_months jsonb;
begin
  if not public.is_member(p_workspace) then raise exception 'not a member of this workspace' using errcode = '42501'; end if;
  select coalesce((select a.ai_monthly_cap_usd_cents from workspace_admin a where a.workspace_id = p_workspace), 2000) into v_cap;
  select coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'calls', m.calls, 'input_tokens', m.input_tokens, 'output_tokens', m.output_tokens,
           'cache_read_tokens', m.cache_read_tokens, 'cost_cents', ceil(m.micro / 10000.0)::bigint) order by m.month desc), '[]'::jsonb) into v_months
  from (
    select to_char(u.created_at at time zone 'Europe/Madrid', 'YYYY-MM') as month, count(*) as calls,
           sum(u.input_tokens + u.cache_read_tokens + u.cache_write_tokens) as input_tokens, sum(u.output_tokens) as output_tokens,
           sum(u.cache_read_tokens) as cache_read_tokens, sum(u.cost_microusd) as micro
    from ai_usage u
    where u.workspace_id = p_workspace and u.created_at >= (date_trunc('month', now() at time zone 'Europe/Madrid') - interval '6 months') at time zone 'Europe/Madrid'
    group by 1
  ) m;
  return jsonb_build_object('cap_cents', v_cap, 'this_month', to_char(now() at time zone 'Europe/Madrid', 'YYYY-MM'), 'months', v_months);
end $fn$;

create or replace function public.assistant_report(p jsonb) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $fn$
declare r assistant_reports;
begin
  insert into assistant_reports (workspace_id, turn_id, proposal_id, note, created_by)
  values ((p ->> 'workspace_id')::uuid, public.casa_uuid(p ->> 'turn_id'), public.casa_uuid(p ->> 'proposal_id'), left(coalesce(p ->> 'note', ''), 2000), auth.uid())
  returning * into r;
  return jsonb_build_object('ok', true, 'id', r.id);
end $fn$;

grant execute on function
  public.assistant_preflight(uuid, text, date), public.assistant_begin_turn(uuid, text, uuid, text, text), public.assistant_finish_turn(uuid, jsonb),
  public.assistant_log_usage(jsonb), public.assistant_set_summary(uuid, text, text, timestamptz), public.assistant_turns_to_summarise(uuid, text, integer),
  public.assistant_propose(jsonb), public.apply_proposal(uuid), public.undo_proposal(uuid), public.dismiss_proposal(uuid),
  public.assistant_thread(uuid, text, integer, timestamptz), public.assistant_usage_summary(uuid), public.assistant_report(jsonb), public.casa_ai_allowed(uuid),
  public.casa_ensure_stay_tasks(uuid), public.casa_cmp(jsonb)
to authenticated;

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 52));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
