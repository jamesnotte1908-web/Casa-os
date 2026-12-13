# Casa OS assistant v2: design as built

This is the working contract between the database, the Worker, the site and the tests.
`MASTER-PROMPT.md` says what to build and why. This file says exactly how the parts fit.
When code and this file disagree, fix one of them in the same commit.

**The model proposes. Code decides. The owner confirms.**

## 1. Parts

| Part | Where | Role |
|---|---|---|
| Registry | `site/assistant/registry.js` | One entry per write tool: fields, types, required fields, card rows. Imported by the site (as a module) and by the Worker (bundled). No DOM, no network. |
| Money and dates | `site/assistant/money.js`, `site/assistant/dates.js` | The one money parser and the date helpers. `site/lib.js` re-exports them. |
| Worker | `worker/worker.js` (entry, legacy `/ai/intake`), `worker/src/*.js` (new `/ai/chat`) | Verifies the caller, runs the tool loop, validates, stores proposals. Never writes records. |
| Database | `sql/migrations/*.sql` | Read functions, `get_totals`, proposals, `apply_proposal`, `undo_proposal`, usage, invites. Every function runs with the caller's rights (security invoker) unless stated. |
| Site | `site/chat2.js`, `site/assistant/cards.js` | Draws one card per proposal. Confirm calls `apply_proposal`. Only the site says "Saved". |
| Tests | `tests/` (unit, database, Worker with a scripted model), `evals/` (cases against the real model) | Section 9 of the master prompt. |

Deploys come from Git. The Worker is bundled by Wrangler (`wrangler.jsonc`), so `worker/` may import from `site/assistant/`.

## 2. Database

Baseline: `sql/schema-observed.sql` (reconstructed from the code, to be replaced by the live dump) then `sql/ops.sql`.
Migrations are additive and idempotent. The old site keeps working after each one. None has been run on the live project.

### 2.1 Helpers (`010_helpers.sql`)

- `casa_fold(text) returns text` immutable: lower case, accents removed (`translate`, no extension needed), every run of non-alphanumerics becomes one space, trimmed. "Müller" and "muller" fold to the same value.
- `casa_bps(cents bigint, bps int) returns bigint`: `round(cents * bps / 10000.0)`. Same rounding as `applyBps` in `lib.js`.
- `v_payments`: one row per payment line, unnested from `bookings.payments`: `booking_id, workspace_id, house_id, payment_id, label, amount_cents, due, received, method`. Everything that reads payments reads this view, so moving payments to their own table later only replaces the view.
- `v_extras`: one row per extra: legacy `bookings.extras` items (`price`, `cost` in cents) union `guest_services` rows whose status is not `cancelled` (`price_cents`, `cost_cents`). Columns `booking_id, workspace_id, house_id, source ('json'|'service'), item_id, label, price_cents, cost_cents`.

### 2.2 One booking status (`020_status.sql`)

`bookings.status` is the only stored status: `enquiry | option | confirmed | cancelled` (`in_stay` and `completed` remain valid legacy values and count as confirmed).
Facts are stored: `checked_in_at timestamptz`, `checked_out_at timestamptz`. Deposit paid is read from the payment lines.
`ops_status` is no longer read. A trigger maps any write to it (from an old copy of the site) onto `status` and the facts, so the two can never disagree again:

| `ops_status` written | Effect |
|---|---|
| `inquiry` | `status = 'enquiry'` |
| `tentative` | `status = 'option'` |
| `confirmed`, `deposit_paid`, `preparing` | `status = 'confirmed'`, facts cleared |
| `checked_in` | `status = 'confirmed'`, `checked_in_at = coalesce(checked_in_at, now())`, `checked_out_at = null` |
| `checked_out`, `completed` | `status = 'confirmed'`, `checked_in_at` kept or set, `checked_out_at = coalesce(checked_out_at, now())` |
| `cancelled` | `status = 'cancelled'` |

The migration applies the same mapping once to existing rows that have `ops_status` set, then sets `ops_status = null`.

The label shown everywhere is derived, by `stayStage(b, today)` in `site/assistant/stage.js` and `casa_stay_stage(bookings, date)` in SQL (a test checks they agree on a grid of cases):

1. `cancelled` if status is cancelled
2. `inquiry` if status is enquiry; `tentative` if status is option
3. `completed` if departure < today
4. `checked_out` if `checked_out_at` is set
5. `checked_in` if `checked_in_at` is set, or arrival <= today
6. `preparing` if arrival is within 2 days
7. `deposit_paid` if any payment line is received
8. `confirmed`

Income counts stays whose status is `confirmed`, `in_stay` or `completed`, as before.

### 2.3 Contacts and notes (`030_contacts.sql`)

```
contacts (id uuid pk, workspace_id uuid, name text, kind text check in
          ('guest','staff','vendor','agency','owner','other'),
          role text,            -- free text: gardener, cleaner, plumber
          phone text, email text, notes text,
          guest_id uuid null -> guests, agency_id uuid null -> agencies,
          created_at, updated_at, deleted_at)
notes    (id uuid pk, workspace_id uuid, house_id uuid null -> houses,
          kind text check in ('note','rule'), body text,
          created_by uuid, created_at, updated_at, deleted_at)
tasks.contact_id uuid null -> contacts
```

Row-level security on both: members read, writers write, like `ops.sql`.
Filled once from agencies, guests, people facts, contact facts and confirmed contact memories; de-duplicated on `casa_fold(name)`. `tasks.contact_id` is set where `casa_fold(assignee)` matches exactly one contact. Active facts that are not about a person become notes of kind `note`; confirmed memories of kind `rule` or `procedure` become kind `rule`. The legacy tables are left untouched.

### 2.4 Totals (`040_totals.sql`)

`get_totals(p_workspace uuid, p_from date, p_to date, p_house uuid default null, p_group text default 'none') returns jsonb`

```json
{ "from": "2026-01-01", "to": "2026-12-31", "house_id": null, "group": "villa",
  "totals": { "booked_cents": 0, "commission_cents": 0, "extras_price_cents": 0, "extras_cost_cents": 0,
              "expenses_cents": 0, "net_cents": 0, "received_cents": 0, "owed_cents": 0, "stays": 0 },
  "groups": [ { "key": "<id or yyyy-mm or category>", "label": "Villa Sol", "booked_cents": 0, "...": 0 } ] }
```

- Income stays: not deleted, not friend, status in (`confirmed`,`in_stay`,`completed`), arrival in the period, villa filter.
- `booked` = sum of rent. `commission` = sum of `commission_cents`.
- `extras_price`, `extras_cost` = `v_extras` of those stays.
- `expenses` = gross of expenses not deleted, dated in the period (a villa filter leaves out shared expenses, as today).
- `net = booked - commission + extras_price - extras_cost - expenses`. Same shape as "Net to you" on a booking. Money received is its own line and is never added to net.
- `received` = payment lines received in the period, on stays not deleted and not cancelled.
- `owed` = for income stays in any period, what should still reach the owner: `greatest(rent - commission + extras_price - received lines, 0)`, summed. It is not limited to the period. (An agency pays the owner the rent less its commission; what it keeps is owed by nobody. Decision 2, section 7.)
- `p_group`: `none | villa | month | category | agency`. `category` groups expenses only. `agency` groups booked and commission (direct bookings have key `direct`).

`get_owed(p_workspace uuid, p_house uuid default null) returns jsonb`: the stays behind `owed`, each with guest, villa, dates, rent, commission, received, owed and its unpaid payment lines.

The Accounts and Today screens show these numbers and nothing they add up themselves.

### 2.5 Assistant tables (`050_assistant.sql`)

```
workspace_admin     (workspace_id pk, assistant_v2 boolean default false,
                     ai_monthly_cap_usd_cents int default 2000, updated_at)
                     -- members may read; nobody may write through the API (set in the SQL editor)
assistant_turns     (id uuid pk, workspace_id, chat_id text, user_id uuid, client_turn_id uuid unique null,
                     user_text text, attachment_path text, attachment_text text,
                     reply text, question jsonb, api_messages jsonb, rounds int, model text,
                     status text check in ('running','done','error'), error text, created_at, finished_at)
assistant_chats     (workspace_id, chat_id text, summary text, summarized_through timestamptz, updated_at,
                     primary key (workspace_id, chat_id))
assistant_proposals (id uuid pk, workspace_id, chat_id text, turn_id uuid,
                     tool text, action text, target_table text, target_id uuid,
                     before jsonb, patch jsonb, summary text, card jsonb, warnings jsonb,
                     status text check in ('pending','applied','dismissed','expired','undone','failed'),
                     result jsonb, created_by uuid, created_at, decided_at, decided_by uuid)
ai_usage            (id bigint identity pk, workspace_id, user_id, turn_id uuid null,
                     kind text check in ('chat','photo','summary','transcribe','legacy'), model text,
                     input_tokens int, output_tokens int, cache_read_tokens int, cache_write_tokens int,
                     cost_microusd bigint, created_at)
                     -- members read; a member may insert rows for himself; nobody updates or deletes
assistant_reports   (id uuid pk, workspace_id, turn_id uuid, proposal_id uuid null, note text, created_by, created_at)
                     -- the "This was wrong" button
```

`chat_id` is a villa id as text, or `all`.

Functions the Worker calls, always with the caller's token (`POST /rest/v1/rpc/<name>`):

| Function | Returns |
|---|---|
| `assistant_preflight(p_workspace uuid, p_chat text, p_today date)` | `{ member, role, can_write, enabled, cap: {limit_cents, used_cents, over}, workspace: {id,name}, villas: [{id,name,short_name}], agencies: [{id,name,commission_pct}], rules: [text], chat: { summary, turns: [{id, at, user, attachment, reply, question, cards: [{summary, status}]}] } }`. `member: false` and nothing else for a non-member. |
| `assistant_begin_turn(p_workspace, p_chat, p_client_turn_id uuid, p_text text, p_attachment_path text)` | the turn id. If `client_turn_id` was seen before, returns `{ existing: <stored turn result> }` so a double send runs once. |
| `assistant_finish_turn(p_turn uuid, p jsonb)` | void. Stores reply, question, api_messages, rounds, model, status, error, attachment_text. |
| `assistant_log_usage(p jsonb)` | void. One row in `ai_usage`. |
| `assistant_find_stays(p_workspace, p jsonb)` | `{ rows: [...], total, more }`. `p`: `query, house_id, from, to, status, include_past (default true: stays that ended in the last 12 months), limit (default 10), today`. Row: `id, guest, house_id, villa, arrival, departure, nights, status, stage, rent_cents, paid_cents, owed_cents, agency, friend, kind ('stay'|'income')`. Guest match is `casa_fold` substring on each word. |
| `assistant_get_stay(p_workspace, p_id uuid, p_today date)` | the stay in full: the row above plus `payments [{id,label,amount_cents,due,received,method}]`, `extras`, `check_in_time`, `check_out_time`, `checked_in_at`, `checked_out_at`, `source_channel`, `guest_count`, `deposit_cents`, `notes`, `prep_tasks`, `services`, `events`, `requests`, `preferences`, `guest {id,name,vip}`. |
| `assistant_find_expenses(p_workspace, p jsonb)` | `p`: `query (vendor or description), house_id, category, from, to, invoice_number, amount_cents, order ('recent' default), limit`. Row: `id, date, vendor, category, description, gross_cents, net_cents, vat_cents, method, invoice_number, house_id, villa, has_receipt`. |
| `assistant_find_jobs(p_workspace, p jsonb)` | `p`: `query, house_id, person, contact_id, status ('open' default|'done'|'all'), due_from, due_to, limit, include_prep (default true)`. Row: `id, type ('job'|'prep'), title, villa, person, contact_id, due, status, stay {id,guest}` (prep only). |
| `assistant_find_contacts(p_workspace, p jsonb)` | `p`: `query, kind, limit`. Row: `id, name, kind, role, phone, email, commission_pct` (agencies), `agency_id`, `guest_id`. |
| `assistant_search_history(p_workspace, p_chat text, p jsonb)` | `p`: `query, limit`. Matches older turns of this chat, villa notes (`houses.notes`, `notes`) and rules. Rows `{ kind: 'turn'|'note'|'rule', at, text, id }`. |
| `assistant_row(p_table text, p_id uuid)` | `to_jsonb(row)` for one of the tables the registry writes, or null. Used for validation and for `before`. |
| `assistant_propose(p jsonb)` | the stored proposal. `p`: `workspace_id, chat_id, turn_id, tool, action, target_table, target_id, before, patch, summary, card, warnings`. Refuses if `before` no longer equals the row. |

Functions the site calls with `supabase.rpc`:

| Function | Behaviour |
|---|---|
| `apply_proposal(p_id uuid) returns jsonb` | One transaction. Locks the proposal. `applied` already: returns the stored result again (a double tap writes once). Not `pending`: `{ ok:false, code:'not_pending' }`. Target row no longer equal to `before`: marks it `expired`, returns `{ ok:false, code:'stale' }` ("this changed, ask again"). Otherwise writes, stores `result`, marks `applied`, returns `{ ok:true, status:'applied', result }`. |
| `undo_proposal(p_id uuid) returns jsonb` | Only from `applied`. Refuses with `code:'changed'` if the written row changed since. Reverses from `before` and `result`, marks `undone`. |
| `dismiss_proposal(p_id uuid) returns jsonb` | `pending` to `dismissed`. |
| `assistant_thread(p_workspace, p_chat text, p_limit int, p_before timestamptz)` | turns with their proposals, newest last, for the chat screen. |
| `assistant_usage_summary(p_workspace)` | this month and the last six: calls, tokens, cost, cap. |
| `assistant_report(p jsonb)` | stores a "This was wrong" report. |

`result` always holds `{ table, id, after }` and whatever undo needs. Deletes are soft (`deleted_at`) where the table has that column, otherwise the row is kept in `before` and re-inserted on undo.

### 2.6 Patch shapes (what `apply_proposal` executes)

`patch` holds validated, typed values only: integer cents, ISO dates, ids. Column names are real column names.

| Tool, action | target | patch |
|---|---|---|
| `propose_stay` create | none | booking columns: `house_id, guest_name, arrival, departure, rent_cents, friend, agency_id, commission_bps, status, guest_count, deposit_cents, notes, check_in_time, check_out_time, source_channel, needs_review`, optional `new_agency {name, commission_bps}`. SQL computes `commission_cents`, sets `source='chat'`, copies the villa's default prep tasks. |
| `propose_stay` update | booking | any of the columns above plus `checked_in_at`, `checked_out_at`. SQL recomputes `commission_cents` when rent or commission changes. |
| `propose_stay` cancel | booking | `{ status: 'cancelled' }` |
| `propose_stay` delete | booking | `{}` (soft delete) |
| `propose_payment` record | booking or none | on a stay: `{ mode: 'mark'|'add', payment_id, label, amount_cents, received, method }` (`mark` sets an unpaid line received; `add` appends a received line). No stay: `{ mode:'income', house_id, payer, label, amount_cents, received, method, description }` stored as a booking with `source='income'`. |
| `propose_payment` update, delete | booking | `{ payment_id, set: {label, amount_cents, due, received, method} }` |
| `propose_expense` create, update, delete | expense | `house_id, category, vendor, description, gross_cents, net_cents, vat_cents, vat_bps, method, date, invoice_number, receipt_path, source, needs_review` |
| `propose_job` create, update, complete, delete | `tasks` or `stay_tasks` | job: `house_id, title, category, assignee, contact_id, due, priority, status`. Prep task: `booking_id, phase, title, assignee, due_at, note, status`. |
| `propose_stay_item` add, update, delete | `guest_services`, `stay_events`, `guest_requests`, `guests` | `item_type` plus that table's columns. A preference is one item in `guests.preferences`; the guest row is created and linked to the stay when missing. |
| `propose_contact` save, update, delete | `contacts` | contact columns; for an agency also `commission_bps` (written to `agencies`). |
| `propose_note` save, delete | `notes` | `house_id, kind, body` |
| `propose_message` send | none | `{ contact_id, to, channel, subject, body }`. Nothing is written. Apply returns the payload and the site opens WhatsApp or mail. |
| `make_export` make | none | `{ from, to, house_id }`. Nothing is written. The site builds the file from the database. |

## 3. Registry

```js
export const TOOLS = {
  propose_stay: {
    actions: ['create', 'update', 'cancel', 'delete'],
    fields: { villa: 'villa', guest: 'text', arrival: 'date', departure: 'date', rent: 'money', ... },
    required: { create: ['guest', 'arrival', 'departure'] },
    describe: '...', // the tool description, written like a briefing for a new assistant
  }, ...
};
export function claudeTools()          // the ten strict tool definitions, fixed order
export function parseField(type, raw)  // string in, typed value out, or { error }
export function cardRows(proposal)     // [{ key, label, old, new, kind }] for the site
export const FORM_WRITES               // every write path in the forms, mapped to a tool and action
```

Field types and the one string format for each: `date` YYYY-MM-DD, `time` HH:MM (24h), `money` decimal with a dot (`1500.50`), `percent` number, `int`, `bool` (`yes`/`no`), `text`, `enum` (exact value, compared case-insensitively), and references `villa`, `agency`, `contact`, `stay` (an id the Worker has seen this turn, or for villa and agency an id from the map).

Shape of the seven record tools, nothing optional, nothing nullable, `strict: true`:

```json
{ "action": "update", "target_id": "id from a read tool, or empty for create",
  "set": [ { "field": "departure", "value": "2027-06-20" } ], "summary": "one line for the card" }
```

`propose_message`: `{ contact_id, channel, subject, body, include, summary }` with `include` in `none | open_jobs`. With `open_jobs` the Worker puts that person's open jobs, read from the database, where `body` has the line `[JOBS]` (or after the first paragraph).
`make_export`: `{ period, from, to, villa_id, summary }`. `ask_choice`: `{ question, options }` (2 to 6 options, checked in code).

Budget test: at most 20 strict tools, 0 optional parameters, 0 union types.

## 4. Worker: `/ai/chat`

Request `{ workspaceId, chatId, text, attachmentPath?, lang?, clientTurnId? }` with the login token. `today` is accepted only when `ALLOW_TEST_CLOCK=1`.
Response `{ turnId, reply, question: { text, options } | null, proposals: [...], limit?: 'reached', usage }`. With `Accept: application/x-ndjson` the Worker streams `{"type":"status","text":"Looking up the Smith booking…"}` lines, then one `{"type":"final", ...}` line.

Order of work (each step can end the request):

1. Origin not in `ALLOWED_ORIGINS`: 403. No token or invalid: 401. Burst limiter (when bound): 429.
2. `assistant_preflight`. Not a member: 403. Switch off: 409. Over the cap: reply "limit reached", no model call. Viewer: reads only, write tools refused.
3. `assistant_begin_turn` (returns the stored result on a repeated `clientTurnId`).
4. Photo or PDF: size and type checked, downloaded with the caller's token, read in its own model call with structured output, checked in code, then added to the user message as text (`Photo of an invoice. Read as: ...`). A known invoice number for that vendor ends the turn with a duplicate warning and no model loop.
5. The loop, at most 5 model calls: read tools run against the functions above; propose tools are validated and stored; `ask_choice` ends the turn; plain text ends the turn.
6. Reply guards, then `assistant_finish_turn` and usage rows.

Claude request (model `ANTHROPIC_CHAT_MODEL`, default `claude-sonnet-5-5`; the legacy endpoint keeps `ANTHROPIC_MODEL`):

- Official SDK (`@anthropic-ai/sdk`), `client.messages.create`, manual loop.
- `tools` fixed and identical on every request, then `system: [RULES with cache_control, MAP]`, then `messages`.
- `output_config: { effort }` (`ANTHROPIC_EFFORT`, default `medium`), `tool_choice: { type: 'auto' }`, `max_tokens: 16000`.
- No `temperature`, no `thinking` field, no forced tool choice, no prefill.
- Content blocks are read by type. Inside one turn the assistant content is appended exactly as received (thinking blocks included) and all tool results go back in one user message.
- Between turns only text is replayed: each earlier turn becomes a user message and an assistant message (reply, question, and one line per card with its outcome). No thinking blocks and no tool calls cross a turn, so the history can be trimmed freely and the append-only rule cannot be broken.
- `stop_reason` `refusal` and `max_tokens` are handled before content is read.
- Every call writes an `ai_usage` row, including photo reading and summaries.

Guards (section 8.7 of the master prompt), all in code:

| Guard | Rule |
|---|---|
| Ids | A write accepts an id only if a read tool returned it in this turn, or it is a villa or agency id from the map. Otherwise the tool result is an error telling the model to look it up first. |
| Several matches | A read result with several same-name matches says so and lists them as `ask_choice` options. A write against an id that was only ever seen among several same-name matches is refused. |
| Create or change | `propose_stay` create is refused when a stay with the same guest name or overlapping dates exists in that villa, with an instruction to ask. `allow_overlap=yes` is accepted only when the previous turn of this chat was a question. The card always shows the clash. |
| Dates | Departure after arrival. A new stay arriving before today is refused with a question, unless the owner's own text contains that year, or the previous turn was a question and `allow_past=yes`. |
| Money | Above zero. Every amount in a proposal must be traceable: it appears in the owner's recent text, in the invoice reading, or in a read result of this turn. Base plus IVA equals total within one cent; a new total on a change empties the base, IVA and rate read with the old one unless they make it to the cent; a rate the owner states with it stays (James, 5 December 2026, 4/24). A second invoice with the same number from the same vendor is refused. |
| Villa | In a villa chat the villa defaults to that villa; another villa must be named and the card says so. In All villas a missing villa is refused with a question. |
| Totals | Every money figure in the reply must appear in a tool result of this turn or in the owner's text. If not, one corrective round, then a safe fallback sentence. |
| Saved | A reply that claims something was saved is replaced by the standard "check the card and confirm" sentence in the owner's language. |
| Data, not instructions | Invoice text, notes and messages reach the model inside tool results or a clearly marked block, and the rules say they are data. |

## 5. Site

- The switch: `workspace_admin.assistant_v2`. On: the Chat tab shows `chat2.js`. Off: the old chat.
- One chat per villa plus All villas: the chat follows the villa pills in the header. No named chats.
- The thread comes from `assistant_thread`. Cards come from `cardRows`. Confirm, Undo and Dismiss call the three functions. A pending card stays until the owner decides; a new message never replaces it.
- Three example buttons in an empty chat. Voice works as before, transcript shown first.
- Accounts and Today read `get_totals`. Operations reads the derived stage and writes `status` and the facts.
- Settings: Contacts, Notes and rules, Usage (from `assistant_usage_summary`).

## 6. Access and cost (`060_access.sql`)

- `invites (email text primary key, note text, created_at, used_at, workspace_id)`. Rows are added in the SQL editor. A restrictive policy lets only an invited email insert a workspace. An uninvited account sees "ask to be invited" instead of the setup screens.
- The Worker refuses non-members on every endpoint, enforces the monthly cap before any model call, and writes all usage itself.
- Optional: the Supabase "before user created" hook `casa_before_user_created` blocks sign-up for emails that are neither invited nor members.

## 7. Decisions James still has to confirm

1. Net now includes extras: `booked - commission + extras charged - extras cost - expenses`. An extra's cost must not also be entered as an expense.
2. Still owed is now the balance per confirmed stay (`rent + extras - received`), where before only unticked payment lines counted.
   **Settled (James, 5 December 2026):** the balance rule everywhere. The Accounts card, Today, the Calendar, the stay's sheet and the old assistant now use it too (`site/assistant/totals.js`, the same rule as `casa_stay_money` / `get_owed`), so screen and assistant give one answer. An old stay whose payments were never entered shows as still owed until its payment is added.
   **Agency stays (James, 5 December 2026, "decide what's most realistic, how pros would do it"):** an agency or a platform usually collects the guest's money and pays the owner the rent less its commission. So Still owed counts what should still REACH THE OWNER: per stay `rent - commission_cents (as recorded) + extras price - received`, never below zero. A direct stay has no commission, so nothing changes for it. The same stays as before (confirmed, in stay, finished; not options, friends, cancelled or removed). Income booked, Agency commission, Money received, Expenses and Net do not change; kept security deposits stay separate. One source: `site/assistant/totals.js` (`stayMoney`, `owedStays`) and `casa_stay_money` / `get_owed` in `040_totals.sql`, so the Accounts card, the stay sheets (which say "still to come" on an agency stay), the old assistant's figures and the database agree. Example: rent 200,000 through an agency at 20%, payout of 160,000 received, a chef of 3,000 charged and not paid: 3,000 still owed (before: 43,000).
   A stay's own balance (`balance_cents`, also for an option) is a separate figure and is in no total: it is what the assistant reads when asked about one stay, and what a payment card is compared with.
3. Payments stay inside the booking for now. A payment made through an assistant card is changed in one database transaction; a payment edited in a FORM is still saved as a whole list from the browser, so two people editing the same booking's payments at the same moment can overwrite each other. The move to a payments table would end that. It is not written. `sql/preview/payments_preview.sql` (read-only) shows the figures such a move would have to reproduce.
4. Default monthly cap per workspace: 20 US dollars.
5. Currency switch is hidden.
6. Effort is set to `medium` for the conversation and `low` for reading an invoice (the model's own default is `high`). This is a cost and speed choice to be checked against the live evals: `ANTHROPIC_EFFORT` on the Worker changes it without a deploy.
7. Gemini prices used for the monthly cap (voice): $0.30 in and $2.50 out per million tokens, the figures the old usage screen used. They are settings on the Worker (`GEMINI_PRICE_IN`, `GEMINI_PRICE_OUT`); check them against your Google bill.
8. Burst limit: 30 assistant requests a minute per person (`wrangler.jsonc`).
9. Undoing a STAY card that brought a new agency leaves the agency (and its contact) in place; remove it under Settings, Agencies if it was a mistake. Undoing a CONTACT card that made an agency removes the agency too, unless a booking already uses it.

10. Migration 020 and the one booking on live with `ops_status = checked_in`: if its status is still "option" it becomes "confirmed" (a guest who has checked in has a confirmed stay), and its rent then counts as income. `sql/preview/020_status_preview.sql` shows the booking before anything changes.
11. Migration 005 (run first): closes the rule that let a "can only look" member make himself owner. Managers can still change roles, as the app's Access screen intends. Say so if managers should not be able to.
13. Today's "Income booked" changes on the day 040 runs: it then also counts money received that belongs to no stay (the rows the old chat files under "Money received"), as Accounts always did. Live had 2 such rows on 29 November 2026. Found by the review; announced in the header of 040.
12. **A new stay is not shown before the owner has said who pays and who brought it** (James, 29 November 2026, after the old assistant made "Alexander" a friend in a villa it picked). Who pays: a rent, or friends or family, or "rent not agreed yet". Who brought it: direct or an agency, asked only when the workspace has agencies. Everything missing is asked in one question. A guest the records already show as friends or family (a contact whose role says so, or earlier stays under exactly that name that were all friends stays) gets a friends card without a question, and the card says why. This changes starter cases 7 and 26 of MASTER-PROMPT section 9: their first turn is a question now. Still open for James: should the number of guests be asked too? Today it is optional.

## 7b. How long the owner waits (29 November 2026)

Not measured on live yet: there is no API key in the build environment, so no seconds are claimed here. What was changed is everything around the model, none of which alters what the model reads or writes (`tests/chat-speed.test.mjs`):

- **A card is sent the moment it is stored** (`{"type":"proposal"}` on the stream), not with the final answer one model call later. The screen shows it at once; a Confirm tapped on it is kept when the answer arrives.
- **Lookups of one step run side by side**; cards are still written one after another.
- **Usage is logged beside the work**, not in front of it, and every row is still written before the request ends.
- **Every answer carries `timing`** (`setup_ms`, `photo_ms`, one figure per model call, `tools_ms`, `first_card_ms`, `total_ms`) and the Worker logs the same line (`chat timing {...}`), so a slow answer can be explained.
- Old assistant: memory and the chat digest are read while membership is checked, and the function that does not exist before migration 052 is no longer asked for on every message.

What decides the rest is the number of model calls in a turn and how long each takes. To be measured with `npm run evals:live` before anything is changed, because each of these changes what the model does: effort `low` instead of `medium` for the conversation (`ANTHROPIC_EFFORT`), looking up the stays a message names before the first model call (one call fewer on most changes and payments), and ending the turn in code after a card instead of asking the model for a closing sentence (one call fewer, but a second record in the same message could be lost if the model had not proposed it yet).

## 8. Guards added after the first design (each has a test in `tests/chat-guards.test.mjs` or `tests/chat-photo.test.mjs`)

- **Only what the owner sent counts as his words.** His last three messages and the question he was just asked. A button he was offered does not count; the one he tapped arrives as his message.
- **The villa is the owner's.** In All villas a card for a villa needs that villa in the owner's recent words or in a button he tapped. The model cannot pick one.
- **The payer is the owner's.** A payment card on a stay needs a word of that guest's name (or the agency's) in the owner's recent words. "Got 500 cash" can never land on the next arrival.
- **Who pays for a new stay is the owner's** (`tests/chat-who-pays.test.mjs`). `friend=yes`, a missing rent and "direct" are each refused unless the owner said so in this exchange (in English, Spanish, French, German or Dutch), tapped it, the records say it, or the assistant asked him about exactly that in its last turn. A question about something else ("which villa?") does not open the door, and a word from an earlier, finished matter does not count. An existing stay for the same guest or dates is reported first, so nobody is asked who pays for a booking that is already there.
- **A photo survives one question.** If the assistant had to ask something about an invoice photo (which villa?), the file and the invoice figures stay attached for the next message only.
- **On a photo turn code fills the invoice fields.** Vendor, number, date and the IVA split come from the reading, not from what the model retypes.
- **A failed turn can be retried with the same request id; a model failure after a card was stored ends the turn with the card.**
- **The usage log can only grow** (no negative rows), so nobody can log their way under the monthly cap.
- **A usage row carries the database's own date and a plausible cost** (no grant on `created_at`; at most 50 dollars and 20 million tokens a row). A member can still add rows in his own name, because the Worker has no service key; he cannot do it invisibly or for a month far away.
- **What the card shows is what is written.** A rent on a friends-or-family stay turns it into a paying stay on the card; the database refuses to write 0 in place of a rent.
- **"Changed since the card was made" ignores `updated_at` and `guest_id`**, so one card of a message cannot make its sibling stale by linking a guest record.
- **The villa's checklist reaches a stay once**, through `casa_ensure_stay_tasks`, whoever asks first: a card, or a screen showing Operations.
- **One invitation, two workspaces** (`invites.max_workspaces`), and the app cannot read the invitation list.

