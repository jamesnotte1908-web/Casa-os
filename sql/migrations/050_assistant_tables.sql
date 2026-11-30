-- Casa OS migration 050: tables for the new assistant. Adds tables only. Changes nothing that exists.
-- Safe to re-run. Requires 010_helpers.sql.
--
-- workspace_admin      the per-workspace switch for the new assistant and the monthly spending cap.
--                      Members can read it. NOBODY can change it through the app: set it in the SQL editor.
-- assistant_turns      one row per owner message and the assistant's answer.
-- assistant_chats      the running summary of each chat (chat_id = a villa id as text, or 'all').
-- assistant_proposals  one row per card. Nothing is written to the records until apply_proposal() runs.
-- ai_usage             one row per model call, written by the Worker. Rows cannot be changed or deleted.
-- assistant_reports    the "This was wrong" button.

create table if not exists workspace_admin (
  workspace_id uuid primary key references workspaces(id) on delete cascade,
  assistant_v2 boolean not null default false,
  ai_monthly_cap_usd_cents integer not null default 2000 check (ai_monthly_cap_usd_cents >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists assistant_turns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  chat_id text not null,
  user_id uuid not null default auth.uid(),
  client_turn_id uuid,
  user_text text not null default '',
  attachment_path text,
  attachment_text text,
  attachment_reading jsonb,      -- the invoice fields as checked in code, kept so a photo survives one question (which villa?)
  reply text,
  question jsonb,
  api_messages jsonb,
  rounds integer,
  model text,
  status text not null default 'running' check (status in ('running', 'done', 'error')),
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
-- a message sent twice (double tap, retry) is one turn: the browser's request id is unique per person
drop index if exists assistant_turns_client;
create unique index assistant_turns_client on assistant_turns (workspace_id, user_id, client_turn_id) where client_turn_id is not null;
create index if not exists assistant_turns_chat on assistant_turns (workspace_id, chat_id, created_at);

create table if not exists assistant_chats (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  chat_id text not null,
  summary text,
  summarized_through timestamptz,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, chat_id)
);

create table if not exists assistant_proposals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  chat_id text not null,
  turn_id uuid references assistant_turns(id) on delete set null,
  tool text not null,
  action text not null,
  target_table text,
  target_id uuid,
  before jsonb,                           -- the row as it was when the card was made
  patch jsonb not null default '{}',      -- validated values only: integer cents, ISO dates, ids
  summary text not null default '',
  card jsonb not null default '{}',       -- what the card shows
  warnings jsonb not null default '[]',
  status text not null default 'pending' check (status in ('pending', 'applied', 'dismissed', 'expired', 'undone', 'failed')),
  result jsonb,                           -- what was written, for undo
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
create index if not exists assistant_proposals_chat on assistant_proposals (workspace_id, chat_id, created_at);
create index if not exists assistant_proposals_turn on assistant_proposals (turn_id);

create table if not exists ai_usage (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  turn_id uuid,
  kind text not null check (kind in ('chat', 'photo', 'summary', 'transcribe', 'legacy')),
  model text,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  -- millionths of a US dollar. Never negative: a row can only ever add to what was spent, so nobody can log their way under the cap.
  cost_microusd bigint not null default 0 check (cost_microusd >= 0),
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_ws_month on ai_usage (workspace_id, created_at);
-- One row is one call to a model. No call costs anywhere near 50 dollars or 20 million tokens; a row that claims so is
-- refused, so that one absurd row cannot use up a month's limit or overflow the sum.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ai_usage_one_call' and conrelid = 'public.ai_usage'::regclass) then
    alter table ai_usage add constraint ai_usage_one_call check (cost_microusd <= 50000000 and input_tokens <= 20000000 and output_tokens <= 20000000 and cache_read_tokens <= 20000000 and cache_write_tokens <= 20000000);
  end if;
end $$;

create table if not exists assistant_reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  turn_id uuid,
  proposal_id uuid,
  note text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);

-- Grants. A Supabase project either gives a new table in "public" to everyone with every privilege (the old default,
-- still in force on live on 30 November 2026: sql/observed/check-2-2026-11-30.txt), or to nobody (the default since
-- changelog 45329). This file relies on neither: it first takes away whatever the project gave by itself, then grants
-- exactly what is meant. A grant only opens the table; the row rules still decide which rows. Nothing goes to "anon".
-- Each table gets exactly what its row rules below can allow: nobody deletes a turn, a usage row or a report through the
-- app, and the workspace settings are only read by it (they are changed in the Supabase dashboard).
revoke all on public.workspace_admin, public.assistant_turns, public.assistant_chats, public.assistant_proposals, public.ai_usage, public.assistant_reports from anon, authenticated;
grant select on public.workspace_admin to authenticated;
grant select, insert, update on public.assistant_turns to authenticated;
grant select, insert, update, delete on public.assistant_chats, public.assistant_proposals to authenticated;
grant select, insert on public.assistant_reports to authenticated;
-- A usage row: the app may fill in what a call cost, and nothing else. The date is always the database's own clock
-- (no grant on created_at), so nobody can file a cost under a month far away, where it would stop the assistant for
-- good while the usage screen showed nothing for this month. (Review, 29 November 2026.)
grant select on public.ai_usage to authenticated;
grant insert (workspace_id, user_id, turn_id, kind, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_microusd) on public.ai_usage to authenticated;
grant all on public.workspace_admin, public.assistant_turns, public.assistant_chats, public.assistant_proposals, public.ai_usage, public.assistant_reports to service_role;

-- ---------- row-level security ----------
alter table workspace_admin enable row level security;
drop policy if exists workspace_admin_select on workspace_admin;
create policy workspace_admin_select on workspace_admin for select using (public.is_member(workspace_id));
-- no insert, update or delete policy on purpose: the switch and the cap are set in the SQL editor only

alter table assistant_turns enable row level security;
drop policy if exists assistant_turns_select on assistant_turns;
create policy assistant_turns_select on assistant_turns for select using (public.is_member(workspace_id));
drop policy if exists assistant_turns_insert on assistant_turns;
create policy assistant_turns_insert on assistant_turns for insert with check (public.is_member(workspace_id) and user_id = auth.uid());
drop policy if exists assistant_turns_update on assistant_turns;
create policy assistant_turns_update on assistant_turns for update using (public.is_member(workspace_id) and user_id = auth.uid()) with check (public.is_member(workspace_id) and user_id = auth.uid());

alter table assistant_chats enable row level security;
drop policy if exists assistant_chats_select on assistant_chats;
create policy assistant_chats_select on assistant_chats for select using (public.is_member(workspace_id));
drop policy if exists assistant_chats_write on assistant_chats;
create policy assistant_chats_write on assistant_chats for all using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

alter table assistant_proposals enable row level security;
drop policy if exists assistant_proposals_select on assistant_proposals;
create policy assistant_proposals_select on assistant_proposals for select using (public.is_member(workspace_id));
drop policy if exists assistant_proposals_write on assistant_proposals;
create policy assistant_proposals_write on assistant_proposals for all using (public.can_write(workspace_id)) with check (public.can_write(workspace_id));

alter table ai_usage enable row level security;
drop policy if exists ai_usage_select on ai_usage;
create policy ai_usage_select on ai_usage for select using (public.is_member(workspace_id));
drop policy if exists ai_usage_insert on ai_usage;
create policy ai_usage_insert on ai_usage for insert with check (public.is_member(workspace_id) and user_id = auth.uid());
-- no update or delete policy on purpose: usage rows are permanent

alter table assistant_reports enable row level security;
drop policy if exists assistant_reports_select on assistant_reports;
create policy assistant_reports_select on assistant_reports for select using (public.is_member(workspace_id));
drop policy if exists assistant_reports_insert on assistant_reports;
create policy assistant_reports_insert on assistant_reports for insert with check (public.is_member(workspace_id) and created_by = auth.uid());

-- other devices see new cards and answers straight away
do $$ declare t text; begin
  foreach t in array array['assistant_turns', 'assistant_proposals'] loop
    execute format('alter table %I replica identity full', t);
    begin execute format('alter publication supabase_realtime add table %I', t); exception when duplicate_object then null; when undefined_object then null; end;
  end loop;
end $$;

-- The site asks this number so it never uses something a migration has not provided yet. It only ever goes up.
do $$ declare cur integer := 0; begin
  begin execute 'select public.casa_schema_version()' into cur; exception when undefined_function then cur := 0; end;
  execute format('create or replace function public.casa_schema_version() returns integer language sql immutable as $f$ select %s $f$', greatest(coalesce(cur, 0), 50));
  execute 'grant execute on function public.casa_schema_version() to anon, authenticated';
end $$;
