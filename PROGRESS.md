# Casa OS progress

Keep this file current. A new session reads `MASTER-PROMPT.md` and then this file.
Tick a box only when its test passes. Add a dated line under "Log" for anything a later session must know.

## Phase 0. See everything, change nothing
- [ ] Git repository exists and the folder is committed as received
- [ ] `tests/verify_core.mjs` and `tests/verify_accounts.mjs` run
- [ ] James ran `sql/check-security.sql` and `sql/check-schema.sql`; results saved in `sql/schema-observed.sql`
- [ ] Tables without row-level security listed
- [ ] Deploys come from the repository (site and Worker), dashboard variables preserved
- [ ] Test Supabase project created
- [ ] Report sent to James

## Phase 1. Stop wrong numbers and lost records (current app)
- [ ] 11 Net no longer counts income twice (sample shows €8,000)
- [ ] 20 one money parse function ("350.50" is 350.50)
- [ ] 22 currency switch hidden
- [ ] 1 and 12 a waiting card is never replaced by an answer, an error or another record
- [ ] 2 Confirm cannot save twice
- [ ] 5 day and month without a year rolls forward
- [ ] 6 invoice photo is linked to its expense
- [ ] 17 image attached to the photo message
- [ ] 7 two corrupted lines restored, stamp limited to `.js?v`
- [ ] 8 "job not found" shows the right message
- [ ] 9 notes are saved
- [ ] 19 extracted memories are not activated without asking
- [ ] 27 villa photo shrunk on upload, fallback colour behind it
- [ ] 16 Worker checks membership, rejects other origins, limits file size

## Phase 2. Foundations
- [ ] One booking status
- [ ] Contacts table, filled from existing data
- [ ] `get_totals` in SQL, read by Accounts and by the assistant, extras included (14)
- [ ] Payments table (if James approves), sums equal before and after
- [ ] Proposals, turns and usage tables; `apply_proposal`, `undo_proposal`

## Phase 3. New assistant: stays, payments, expenses
- [ ] `/ai/chat` behind a per-workspace switch, request shape valid for `claude-sonnet-5-5`
- [ ] Read tools, write tools, Worker guards
- [ ] Invoice reading as a separate call
- [ ] Caching hits (cache read tokens above zero)
- [ ] Test runner, fixtures, fixed clock
- [ ] Starter cases for these features at target; cost per message reported

## Phase 4. Every other feature
- [ ] Jobs and prep tasks
- [ ] Services, events, requests, preferences
- [ ] Contacts and notes
- [ ] Messages, including "send Bob his to-do list"
- [ ] Export
- [ ] Registry test passes; all 30 starter cases at target

## Phase 5. Chats and memory
- [ ] One chat per villa plus "All villas"; named chats removed
- [ ] History window, running summary, `search_history`
- [ ] Card outcomes written into the history
- [ ] Three example buttons
- [ ] Ten-message conversation test passes

## Phase 6. Access and cost
- [ ] Invite-only sign-up
- [ ] Monthly cap per workspace
- [ ] Usage screen fed by the Worker

## Phase 7. Prove it
- [ ] One villa's real 2026 season entered through the assistant
- [ ] Totals match the accountant
- [ ] Shown to the owner
- [ ] Old endpoint and the code listed in section 8.11 deleted

## Log
- 2026-11-29: Handoff written. Worker moved to `claude-sonnet-4-6` by James; `/health` confirmed it. Nothing else changed.
