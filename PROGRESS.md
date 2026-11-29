# Casa OS progress

Keep this file current. A new session reads `MASTER-PROMPT.md` and then this file.
Tick a box only when its test passes. Add a dated line under "Log" for anything a later session must know.

## Phase 0. See everything, change nothing
- [x] Git repository exists and the folder is committed as received
- [x] `tests/verify_core.mjs` and `tests/verify_accounts.mjs` run (now `*.test.mjs`, pass/fail)
- [ ] James ran `sql/check-security.sql` and `sql/check-schema.sql`; results saved in `sql/schema-observed.sql`
      (not done: the build container cannot reach Supabase. `sql/schema-inferred.sql` is the schema reconstructed from the code.)
- [ ] Tables without row-level security listed (needs the two check files)
- [ ] Deploys come from the repository (config is in: `wrangler.jsonc` with `keep_vars`, `netlify.toml`; a dry-run build passes. James still has to connect Netlify and Cloudflare to the repository, see `docs/DEPLOY.md`.)
- [x] Test database: a local Postgres with a Supabase stand-in (`tests/stack`). A hosted test project is still worth creating before the first live migration.
- [x] Report sent to James

## Phase 1. Stop wrong numbers and lost records (current app)
Every box has a test that fails on the old code. `npm test` runs them all.
- [x] 11 Net no longer counts income twice (sample shows €8,000)
- [x] 20 one money parse function ("350.50" is 350.50)
- [x] 22 currency switch hidden
- [x] 1 and 12 a waiting card is never replaced by an answer, an error or another record
- [x] 2 Confirm cannot save twice
- [x] 5 day and month without a year rolls forward
- [x] 6 invoice photo is linked to its expense
- [x] 17 image attached to the photo message
- [x] 7 two corrupted lines restored, stamp limited to asset references (`tools/stamp.mjs`)
- [x] 8 "job not found" shows the right message
- [x] 9 notes are saved
- [x] 19 extracted memories are not activated without asking
- [x] 27 villa photo shrunk on upload, fallback colour behind it
- [x] 16 Worker checks membership, rejects other origins, limits file size
- [x] Found on the way and fixed: the Worker carried a drifted copy of the core (now imported, rule 9); upserts from the Worker lost their credentials; memories were fetched and dropped; `db.plainError` did not exist; the contact card said Saved and wrote nothing; a failed load showed the "set up a workspace" screens.
- [ ] Deployed to live (James: needs the Git deploys of Phase 0; no database change needed for Phase 1)

## Phase 2. Foundations
Migrations are in `sql/migrations/`, tried on the local test database only. NONE has been run on live.
- [x] One booking status (`020_status.sql`, preview query in `sql/preview/`)
- [x] Contacts table, filled from existing data (`030_contacts.sql`)
- [x] `get_totals` in SQL, extras included (`040_totals.sql`); tested against a season worked out by hand
- [ ] Accounts and Today read `get_totals` (site change, gated on the schema version)
- [ ] Operations reads and writes the one status (site change, gated on the schema version)
- [x] Payments: kept inside the booking, changed atomically on the server, read through the view `v_payments`. The move to a table is NOT done and needs James's OK.
- [x] Proposals, turns and usage tables; `apply_proposal`, `undo_proposal` (`050` to `052`)
- [ ] James approved and ran each migration on a test project, then on live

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
- 2026-11-29 (session 2): Phases 0 and 1 done in code, Phase 2 database done and tested locally. See the boxes above.
  Things a later session must know:
  - The build container cannot reach Supabase, the Worker or Netlify. Nothing has been deployed and no migration has run on live.
  - `sql/schema-inferred.sql` is a reconstruction. Replace it with `sql/schema-observed.sql` once James sends the two check outputs, and re-read every migration against it before he runs any.
  - The Worker now imports `site/assistant-core.js` (no pasted copy). It must be deployed from the repository with Wrangler. `npm run build:worker` makes one file in `dist/` for an emergency paste.
  - Tests: `npm test`. Database tests need the local Postgres (`pg_ctlcluster 16 main start`). `tests/helpers/app.mjs` boots the real site in a DOM with an in-memory backend.
  - The fix 19 Worker change landed inside the "Fix 17" commit, and fixes 1, 12, 2, 6, 8, 9 share one commit (one file). Each has its own named test.
  - Decisions still open for James are listed in `docs/ASSISTANT-V2.md` section 7.
