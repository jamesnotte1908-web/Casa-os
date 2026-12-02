# Casa OS progress

Keep this file current. A new session reads `MASTER-PROMPT.md` and then this file.
Tick a box only when its test passes. Add a dated line under "Log" for anything a later session must know.

## Phase 0. See everything, change nothing
- [x] Git repository exists and the folder is committed as received
- [x] `tests/verify_core.mjs` and `tests/verify_accounts.mjs` run (now `*.test.mjs`, pass/fail)
- [x] James ran the database check on live (29 November 2026, as one query: `sql/check-all.sql`). Output: `sql/observed/check-all-2026-11-29.txt`. The live layout as SQL: `sql/schema-observed.sql`, which is now the baseline of every database test (`tests/schema-observed.test.mjs` proves it matches live).
- [x] Tables without row-level security: none. All 21 tables have it on, with "members read, writers write". One hole found in the rules: see migration 005.
- [x] Deploys come from the repository: James linked Netlify (`casa-os3`, publish `site`) and Cloudflare Workers Builds (`casa-ai`, `npm ci` then `npx wrangler deploy`) to the branch `claude/hopeful-tesla-vc3tiu` on 29 November 2026. Every push to that branch now goes live on both.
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
- [x] Accounts and Today read `get_totals` once migration 040 has run; before that, the browser's sums as before (`tests/accounts-totals.test.mjs`)
- [x] Operations reads and writes the one status once migration 020 has run (`tests/ops-status.test.mjs`)
- [x] Payments: kept inside the booking. Through a card they change in one database transaction; through a form the list is still saved from the browser. The move to a table is NOT written and needs James's OK (`sql/preview/payments_preview.sql` shows the figures).
- [x] Proposals, turns and usage tables; `apply_proposal`, `undo_proposal` (`050` to `052`)
- [x] Agencies and guests added in a form become contacts the assistant can find (triggers in `030`)
- [ ] James approved and ran each migration on a test project, then on live

## Phase 3. New assistant: stays, payments, expenses
"Scripted" below means: the real Worker code and the real local database, with a stand-in for Claude that plays fixed answers
and refuses what `claude-sonnet-5-5` refuses. It proves the code. It does not prove how often the real model gets it right.
- [x] `/ai/chat` behind a per-workspace switch (`workspace_admin.assistant_v2`), request shape valid for `claude-sonnet-5-5` (scripted)
- [x] Read tools, write tools, Worker guards (`tests/chat-guards.test.mjs`, 20 tests)
- [x] Invoice reading as a separate call (`tests/chat-photo.test.mjs`)
- [ ] Caching hits (cache read tokens above zero): the request is laid out for it; only a live run can show it
- [x] Test runner, fixtures, fixed clock (`evals/run.mjs`, `tests/fixtures.mjs`, `ALLOW_TEST_CLOCK`)
- [ ] Starter cases for these features at target with the LIVE model; cost per message reported (`npm run evals:live`, needs an Anthropic key)

## Phase 4. Every other feature
- [x] Jobs and prep tasks
- [x] Services, events, requests, preferences
- [x] Contacts and notes
- [x] Messages, including "send Bob his to-do list"
- [x] Export
- [x] Registry test passes: all 24 assistant actions walked end to end (`tests/chat-registry.test.mjs`), and every form write mapped (`tests/form-writes.test.mjs`)
- [x] All 30 starter cases pass with the scripted model, and the unsafe runs fail (`tests/starter-cases.test.mjs`)
- [ ] All 30 starter cases at target with the LIVE model

## Phase 5. Chats and memory
- [x] One chat per villa plus "All villas" in the new chat screen (`site/chat2.js`). The old chat with its named chats stays until Phase 7 deletes it.
- [x] History window (12 turns), running summary, `search_history`
- [x] Card outcomes written into the history
- [x] Three example buttons
- [x] Ten-message conversation: message ten still carries message two (scripted). The live run is eval case 31.

## Phase 6. Access and cost
- [x] Invite-only: `invites` table, uninvited accounts cannot create a workspace, "Not invited yet" screen (`060`). The sign-up hook `casa_before_user_created` is included but must be switched on in Supabase (Authentication, Hooks) to block sign-up itself.
- [x] Monthly cap per workspace, on the new assistant, on voice and on the old assistant
- [x] Usage screen fed by the Worker (Settings, Assistant usage)
- [x] Burst limit per person (Cloudflare rate limiter binding in `wrangler.jsonc`)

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
- 2026-11-29 (session 2, later): Phases 2 to 6 done in code. `npm test`: 229 tests, 225 pass, 4 marked todo (old-engine cases that the new assistant replaces). Nothing is deployed and no migration has run on live.
  What a later session must know:
  - The new assistant is `worker/src/` (chat loop, tools, guards, invoice reading) and `site/chat2.js` (screen). It is off until a workspace has `workspace_admin.assistant_v2 = true` AND migration 052 has run. `docs/DEPLOY.md` has the order of steps for James.
  - Not yet measured with the real model: pass rates, cache hits, cost per message. `evals/` is ready; a live run needs `ANTHROPIC_API_KEY` in the environment. Read `evals/results/latest.md` after a run, and the transcripts of failures in the JSON next to it, before changing rules or tools.
  - Effort is `medium` (chat) and `low` (invoice reading); the model default is `high`. Revisit with the live results.
  - Guards added beyond the first design are listed in `docs/ASSISTANT-V2.md` section 8. Section 7 lists the decisions James still has to confirm.
  - The migrations were edited in place during this session (they have never run anywhere but the local test database). Once one has run on live, never edit it again: add a new numbered file.
  - `tests/stack/rest.mjs`, `schema-cache.mjs` and `storage.mjs` are an UNFINISHED start on a fuller Supabase stand-in (table reads and writes over HTTP, signed URLs). Nothing imports them and no test runs them; the tests use `tests/stack/mini.mjs`. Finish them or delete them, but do not rely on them.
  - `npm run smoke:workerd` runs the bundled Worker in workerd (the real Cloudflare runtime that ships with Wrangler) against the local database and the scripted model: health, a chat turn through the SDK, the streamed status lines, a card, Confirm and the burst limit all pass there.
  - The live evals could not run in this session: a key for Anthropic's API cannot be handed to a session through the secure form. It can only be an environment variable (`ANTHROPIC_API_KEY`) that James adds himself to the `casa-os` cloud environment, where commands in its sessions can read it. Then, in a new session: `npm run evals:live`.
  - A cloud environment named `casa-os` now exists for this repository (same network rules as Default; its setup script runs `npm ci`). The script has not yet been proven by a fresh session.
  - Phase 7 has not started. Deleting the old endpoint and the 8.11 list needs James's OK (removing a feature).
- 2026-11-29 (deploy): Netlify and Cloudflare are connected to the branch `claude/hopeful-tesla-vc3tiu`. From this commit on, a push to that branch IS a deploy of the site and the Worker. Phase 1 is live once both builds are green. No migration has run, so everything from Phase 2 on is still switched off on live. Check `https://casa-ai.jamesnotte1908.workers.dev/health` after a Worker deploy: it must show `"v": 48`.

- 2026-11-29 (live schema): the real database was read. What differed from the reconstruction, and what was done:
  - `expenses.description` is NOT NULL (default ''): an expense card without a description would have failed on Confirm. `casa_insert` now leaves out values that are null so defaults apply, and the Worker sends '' (`tests/chat-registry.test.mjs`).
  - `bookings` and `expenses` have a trigger that moves `updated_at` on every write, so an undo restores everything except `updated_at`. The stale check and the undo check both compare whole rows and are unaffected.
  - `bookings.house_id` is NOT NULL; `agencies` has `contact_email` and `contact_phone` (now copied to the agency's contact) and a unique name per workspace; `memories.source_chat_id`, `source_message_id` and `subject_id` are uuid columns, so the old assistant's memory insert failed in the General chat whose id is the word "general" (fixed in the Worker).
  - Security: every table has row-level security. The rule `members_claim` lets a person change any column of a member row with his email, so a "can only look" member can make himself owner. `sql/migrations/005_members_guard.sql` closes it (`tests/sql-security.test.mjs` shows the hole on the live layout and the fix). Managers can change roles, which the app intends.
  - Data on that day: 23 bookings (17 option, 4 completed, 1 confirmed, 1 enquiry), 2 income rows, 5 payment lines (all whole cents, all with ids), one booking with `ops_status = checked_in`. Migration 020 turns that one into status confirmed plus a check-in time if it is still an option: look at `sql/preview/020_status_preview.sql` first, because a confirmed stay counts as income and an option does not.
  - `sql/schema-inferred.sql` is deleted; `schema-observed.sql` replaces it.

- 2026-11-29 (first evening on live): James used the live app on his phone and reported five things.
  - **Today was grey and frozen** (fix 27, never reproduced before). A late style rule made the villa photo `position: static`, so its dark shade covered the whole screen and took every tap. It only happens when a villa has a photo. Fixed and live (`tests/today-photo.test.mjs`, and the browser smoke opens Today with a photo).
  - **The "Income by villa" bar ran off the screen.** It measured money received on an option against booked rent of zero. Bars are capped at their track (`tests/accounts-bars.test.mjs`). Live.
  - **"It doesn't even ask"** (the old assistant made "Alexander" a friend in a villa it picked). In the NEW assistant a new stay is refused until the owner has said who pays and who brought it; everything missing is asked in one question; a guest on record as friends or family needs no question (`tests/chat-who-pays.test.mjs`, decision 12 in `docs/ASSISTANT-V2.md`). The old assistant is not changed: it is replaced when the new one is switched on.
  - **Expenses could not be told by chat.** Not reproduced. Most likely the old assistant with a card still waiting ("Anything to change…"), where a new message is read as a change to that card. The new assistant keeps waiting cards apart (starter case 11).
  - **Slow answers.** No timing can be measured from here (no API key, no access to the Worker's log). What was changed is everything around the model: the new assistant sends a card the moment it is stored, runs lookups side by side, logs usage beside the work and reports `timing` with every answer; the old assistant makes two fewer database trips per message (`tests/chat-speed.test.mjs`, `tests/worker-access.test.mjs`). `/health` now says `"v": 49`. The model's own speed is to be measured with `npm run evals:live`.
- 2026-11-29 (independent review of the migrations against the live layout; nothing had run on live). Findings so far, each reproduced by a test that fails before the fix:
  - **Would have broken live:** since 30 October 2026 Supabase gives a new table to nobody by itself (changelog 45329). 030, 050 and 060 created nine tables without a grant: agency and guest forms would have failed after 030 and the new assistant could not have started. Every migration now brings its grants, and the test database applies Supabase's new default (`tests/sql-grants.test.mjs`).
  - 005: a request without a login could claim a member row with an empty email. Refused now.
  - 020: Undo of an old-chat status card did not put the status back; the preview was two queries (the editor shows one); a cancelled stay with an old label came back as confirmed; removed bookings were changed but not previewed (`tests/sql-status-020.test.mjs`).
  - 030: two people with one name merged into one contact; what the live Worker keeps in `memories` was not carried; a later guest or agency record made a second contact; a job kept its link when given to someone else; a second run brought back renamed contacts (`tests/sql-contacts-030.test.mjs`).
  - 040: an option's own balance was 0 (false warning on every first deposit); Today's "Income booked" changes on the day 040 runs (now announced); "Still owed" on Accounts and in the assistant differ (decision for James) (`tests/chat-option-deposit.test.mjs`).
  - Not yet seen on live: the body of `my_email()`, on which every access rule rests. `sql/check-2.sql` (read-only, one cell) shows it. James runs that before migration 005.
  - 050 to 052, the write path (`tests/chat-write-review.test.mjs`, `tests/ops-checklist.test.mjs`): a rent on a friends stay was "saved" as 0; a prep task by chat kept the villa's checklist away from the stay; a stay made by a card got its checklist twice on a device with Operations open (one database function, `casa_ensure_stay_tasks`, now copies it once and the screen calls it from schema 52); Undo of a renamed agency left it renamed; a guest preference made the sibling card stale; Undo of a removed event lost its tasks.
  - 050 and 060, access (`tests/sql-access.test.mjs`): one invitation allowed any number of workspaces (now two, `invites.max_workspaces`); an invitation with a stray space was accepted and never matched (refused when typed); a member could file a usage row dated 2099 and stop the assistant for good (the date is the database's own, one row is capped); the invited person could read the note about him (the app has no access to `invites` at all now); the steps did not warn about the SQL editor's "destructive operation" prompt (they do now).
  - The review ran out of usage limit twice. Its verifying step never ran, so every finding was reproduced here by a test that fails before the fix. One area it never reached, the order of the migrations, is covered by `tests/sql-order.test.mjs`: each file applied one at a time on the live layout, run twice, with the forms used in between, and a file run too early fails as a whole.
  - Also added: a guard on the year of a stay (no year said means the next such date; a year he said is the year used; `tests/chat-year.test.mjs`), and the 40 cases of `evals/cases-stays.mjs` and `evals/cases-payments.mjs` are now part of every run (98 cases).
  - State after this: 399 tests (395 pass, 4 to-do). Nothing has run on live. Next for James: `sql/check-2.sql` (read-only), then the migrations one at a time from 005.
  - Not done, and why: the review's own verifying step and a second look at the fixes (usage limit, twice); the live-model evals and any timing in seconds (no API key in the build environment); Phase 7 (needs the migrations on live).

- 2026-11-30 (second look on live, and what James saw on his phone that morning):
  - `sql/check-2.sql` was run on live (`sql/observed/check-2-2026-11-30.txt`). `my_email()` reads the login's own verified email, as assumed. The project still has Supabase's OLD defaults: a new table is given to everyone. Migrations 010, 030 and 050 now first take away what the project gives by itself and then grant what is meant, so they come out the same under both defaults; the database tests run under both (`tests/live-defaults.test.mjs`).
  - **The grey Today screen was still there.** The fix was right and deployed; his phone was still running the page it had loaded before. A site on a home screen keeps its page in memory and never fetches new files by itself. The app now checks, every time it comes back to the front, whether a newer version is on the server, loads it when nothing would be lost, and otherwise shows "A newer version of Casa OS is ready" with an Update button (`site/update.js`, `tests/update.test.mjs`). Settings shows the running version at the bottom. The version is the stamp; `tools/site.lock` and a test make sure a change in `site/` cannot ship without a new stamp.
  - "Operations today" moved from the top of Today to below the greeting and the next arrival and departure (`tests/today-layout.test.mjs`).
  - In Chat the pinned bar stopped 32px short of the right edge, so messages showed through beside it. It spans the whole width now.
  - Migration 005 was handed to James to run (the first one). Nothing else has run on live.
  - **Why none of the site changes had reached James's phone:** Netlify refused every deploy since the repository was linked ("Build blocked: Unrecognized Git contributor"). Its free plan publishes a private repository only for commits by the one linked GitHub account, and these commits are recorded under the assistant's name. The Worker did update (Cloudflare has no such rule), which hid it. So on 30 November the live SITE is still the version from before 29 November; only the Worker (v49) is current. The ways out are listed in `docs/DEPLOY.md`, Part 1, and are James's decision.
  - 30 November, evening: a deploy triggered by hand in Netlify was refused as well. James then made the GitHub repository PUBLIC, which Netlify accepts for any contributor. The whole history was searched for secret keys that day (none), and `tests/no-secrets.test.mjs` now fails on any tracked file that looks like one. What a public repository changes is written in `docs/DEPLOY.md`, Part 1. More urgent because of it: migration 005 (the hole it closes is described in these notes), and 052 and 060 (the cap and invite-only).
  - 30 November, later: the deploys work; James's phone showed "Version zqprxwz94". He then reported: the filter buttons in Operations squashed; "one chat per villa, no named chats"; the Close button of a sheet scrolls away; a tap beside a sheet should close it; the appearance button lags. All fixed and live:
    - Operations: the filter buttons keep their height (`tests/browser-smoke.mjs`). Old chat: the "General" bar with named chats is gone, each villa and "All villas" has one conversation (`tests/chat-one-per-villa.test.mjs`).
    - Sheets: the title row with Close stays in view while the sheet scrolls (Settings and its Done too); a tap beside a sheet closes it, unless something was typed in it; the stay sheet of Operations saves each change at once, so it always closes (`tests/sheets.test.mjs`).
    - Appearance: the chosen button follows the tap at once. It used to wait for the "Saved" message to come or go.

- 2026-11-30 (the phone sweep): James asked to check everything, as a new owner with a made-up villa. Sign-in on live is Google only and the build environment cannot reach the live site, so this was done on the real site code in a real browser at phone size (375, 390 and 430 wide; English, French, Spanish), with long, realistic data. 37 faults were found, each measured, each fixed. `npm run smoke:layout` (`tests/browser-layout.mjs`, 22 checks) fails on the site as it was and passes now; `tests/phone-sweep.test.mjs`, `tests/i18n-own-words.test.mjs` and `tests/settings-removed.test.mjs` are part of `npm test`.
  - **Blocked use:** a new owner with two villas could not reach "Next" in the first-run setup (the page could not scroll); "Make a work list" in To do opened the list at the very end of the page instead of over the screen, and printed a blank page (it now prints over as many pages as it needs).
  - **Wrong, not layout:** changing or deleting a job saved the change and then crashed instead of saying "Saved" (a name clash in the code); in French and Spanish the app rewrote words inside the owner's own text ("120 in cash" became "120 dans cash"); Settings, "Removed and cancelled" never showed anything, although every remove message points to it. It now lists removed stays, expenses and jobs and cancelled stays, with "Put back". A stay whose nights were given to someone else in the meantime is not put back on top of them; a cancelled stay comes back as an option.
  - **Looked broken:** in the stay sheet the check-in time lay under the check-out date and the check-out time ran off the screen; a tick threw the sheet back to its top (every card was rebuilt at each tick); a long e-mail address pushed the status label off the screen; a pasted link let the whole Operations page slide sideways; answer buttons under a question in Chat ran off the screen; the new chat's message box stayed one line high; "Earlier messages" jumped to the newest message; a photo that arrived late pushed the newest card under the message bar; long job names showed only their first line; the three buttons of a stay sheet did not fit on a small iPhone; a remembered sentence in Settings was cut after 28 characters; an invited person's address was squeezed to a sliver.
  - **Smaller:** tab names touching in French; the line "a card is waiting" sat thousands of pixels above the screen (it now stays at the top of the Chat window, which is also the likeliest cause of "expenses cannot be told by chat": a card was waiting, unseen); the "saved" message covered the microphone and Send; tick boxes take a tap 6px beside them; guest names in calendar days; the minus sign of a commission on its own line; and others in the list of `tests/browser-layout.mjs`.
  - Not seen, and it needs one look on the phone itself: Safari's own date and time fields, the keyboard pushing a sheet up, the notch and home-bar margins, dark mode.

- 2026-11-30 (several things in one message, and confusing messages): James asked to record what fails when the assistant gets several tasks at once or a confusing one. 21 new cases, `evals/cases-mixed.mjs` (ids 301 to 329): three unrelated things in one breath, a correction half way through a sentence, two languages in one message, "the Smith booking and the other one", a question together with an instruction, the same sentence dictated twice, "do not change anything yet", "delete all the expenses". With a scripted model that does everything right, all 21 pass through the real Worker code and database (119 cases in all).
  - Writing them showed two things code can refuse whatever the model does, and now does (`tests/chat-same-card.test.mjs`): **the same card twice for one message** (a sentence dictated twice would have become two expenses) and **more than three removals for one message** ("delete everything" would have produced fifteen removal cards).
  - What the cases cannot show without the real model is how often it gets them right. `npm run evals:live` does that and needs the key in the build environment. Until then there is `evals/standin.mjs`: the real Worker, database and graders, with another Claude model answering each request through files. It is not the live assistant; a failure there is a real gap, a pass is weaker evidence.
  - **First stand-in run (24 cases, one run each): 18 passed, 6 failed** (`evals/results/standin-2026-11-30-first-run.md`, with the reason and the fix for each). Four of the six were one fault: the model asked "Who brought this booking?" about the owner's brother, about friends who had stayed before, and about a guest he had just called a friend. The instructions never said friends and family are exempt, and the model decides to ask before any code has looked at the records. Fixed at the root, not in the wording alone: the database now gives each turn the names of guests who are friends or family on record (preflight in 052, not yet on live), the assistant is told them, and code refuses the question "who brought them" or "do they pay" when the owner's words or the records say friends or family (`tests/chat-needless-questions.test.mjs`). The fifth: "delete all the expenses" produced fifteen removal calls, three got through and the owner was told "I made cards for the three newest". Many removals in one answer now make no card at all. The sixth: an amount typed in words was refused; the amount check now reads words in English, Spanish and French (`tests/money.test.mjs`).
  - Ten more cases (330 to 339) say the same things in other words, so that the fixes are checked on more than the sentences that failed. 129 cases in all.

- 2026-11-30, night (second stand-in run): all 34 cases answered again, twice and independently: **66 of 68 answers passed**, and every case that failed the first time passed both times (`evals/results/standin-2026-11-30-second-run.md`). The one that failed, both times: "My mum is coming to Villa Sol": the model asked whether she pays. His own word for the guest is the answer; the instructions say so now and code steers both ways the model went back to a card (`tests/chat-needless-questions.test.mjs`). Not run: the two reviewers who were to try to break the new guards, and the tester of the chat screens (the usage limit of the build environment was reached; third time).

- 2026-12-01 (what James hit on his phone that night, in the chat he uses today, the old assistant). All fixed (`tests/chat-dec1.test.mjs`, `tests/ops-range.test.mjs`, `tests/worker-intake.test.mjs`, `tests/verify_core.test.mjs`):
  - **"Change Alexander's check in time to be 8 am" ended in "Cannot coerce the result to a single JSON object".** The card was right; the site never sent a time. It sent an empty change, and the database answers an empty change with that sentence. Check-in and check-out times are now on the card and are saved (also for a new stay made by chat); a card with nothing on it that can be changed says so in plain words.
  - **"What's the revenue I made this year" was answered with "no recorded revenue"** while Accounts showed €1.000 received. The site worked the figures out and sent them; the Worker threw them away and rebuilt its own from the short lists in the request (stays without their rent, ten expenses), which is zero income, always. The assistant now gets the figures of Accounts (booked, received, commission, expenses, net; this month, this year, all time, per villa), from the one function Accounts itself uses (`moneyFigures` in `site/lib.js`). `/health` says `"v": 50`.
  - Accounts showed "Income booked €0, Money received €1.000, Net −€1.450" with no explanation. The stay is tentative, so its rent is not booked income. The figures are unchanged; under them the screen now says so in words, with the way to the stay. **Decision for James:** should a stay on which money was received count as booked by itself?
  - The answer buttons "Direct" and "direct": the second was an agency that got the name "direct" when he once typed that as an answer. Such an agency is no longer offered, and the same answer is one button.
  - "Shall I remember: ...?" sat on top of the chat (since the lines there were made to stay in view on 30 November) and lay over the "Waiting on you" line. First it was moved to the end of the conversation, as a box of its own; James did not want a box at all. It is now a message in the conversation, at the place where it came up, with Yes and No under it like any other question, and it waits there until he answers, if he ever does. Only the "waiting" line stays at the top. Yes and No make it leave also when "No" was tapped before or the note is already gone.
  - Operations has a fourth range, "Everything ahead". Checklists are still only made for the stays of the next 30 days.
  - A test with the month written in it ('2026-11') failed on 1 December, and a layout check used "yesterday", which on the 1st is last month. Both follow the calendar now.

- **Found on 30 November by two testers who used the forms and checked every number, as a first-time owner; reproduced by them, NOT yet verified or fixed here.** In the app as it is on the phone today:
  - (forms, wrong record) Choosing "Cancel that guest and take these dates" while saving a stay does not cancel the other guest: both stays are kept and both count as income.
  - (forms, wrong record) A second tap on Save before the first one has come back saves the stay, the expense or the job twice.
  - (forms, wrong record) A date typed as day and month only ("5/1") is taken as this year even when that day has passed, so a stay for next January is saved in last January.
  - (forms, wrong record) Correcting the total of a photographed invoice leaves the base and the IVA as they were, so the three figures no longer add up, on screen and in the accountant's file.
  - (forms, wrong record) Correcting money that was recorded without a stay turns it into a stay on the calendar.
  - (forms, wrong record) In the setup, a person's address typed in the box but not confirmed with "Add this person" is dropped without a word when "Open Casa OS" is tapped.
  - (forms, wrong record) After the "Those dates are taken" question the booking form checks nothing any more: choose the other villa in it and that villa is double-booked, or the first villa's guest is cancelled although the new stay no longer touches him.
  - (forms, wrong record) In Operations the dates of a stay can be moved onto another guest's nights without any question, and a date the app refuses stays on the screen as if it were saved.
  - (forms, wrong record) Marking a stay "Cancelled" in Operations does not cancel it: it stays on the calendar and in the income, and is not listed under Removed and cancelled (known as fix 13, still so on the phone today).
  - (forms, wrong record) The type chosen for one new job silently stays on for the jobs typed after it.
  - (numbers, wrong record) A rent typed in a way the app does not understand is saved as 0 euros, and the app says "Booking updated".
  - (numbers, wrong record) Choosing another agency on a booking keeps the first agency's commission percent.
  - (numbers, wrong record) Correcting the total of an invoice that has IVA leaves the old base and IVA, so the accountant's line no longer adds up.
  - (numbers, wrong record) Correcting a "money received" entry turns it into a one-night stay on the calendar, and the amount received stays the old one.
  - (forms, wrong number) Changing the agency of a stay keeps the first agency's percentage, so the commission saved is the old agency's.
  - (forms, wrong number) The stay's own sheet counts its extras in "Net to you", Accounts and Today do not (known as fix 14, still so on the phone today).
  - (numbers, wrong number) "+ Payment" in the Operations sheet adds a line for everything not yet received each time it is tapped, so "Still owed" shows up to double the rent.
  - (numbers, wrong number) The same stay shows two different "Net to you" figures: one on the sheet opened from the Calendar, another on the sheet in Operations.
  - (numbers, wrong number) In Accounts, "Income by villa" does not add up to "Income booked" on the same screen when a deposit was received on an option.
  - (numbers, wrong number) "Income booked" for the same month is one figure on Today and Calendar and another in Accounts.
  - (numbers, wrong number) A confirmed stay with nothing paid is missing from "Still owed" in Accounts, while its own sheet says the whole rent is still owed.
  - (forms, untrue message) Typing an agency again with a new percentage says "Added" and changes nothing; there is no way to change an agency's percentage.
  - (forms, untrue message) With a filter chosen in To do, picking another villa at the top shows "Nothing here" although that villa has jobs.
  - (forms, untrue message) The warning before a villa is deleted says its expenses and jobs go too; in the live database they are kept (read from the schema file, not run).
  - (numbers, untrue message) On the morning a guest leaves, Today says the villa is empty and that no departure is ahead.
  - (numbers, untrue message) When a stay is removed the app says "the accountant's row shows VOID", but the accountant's file has no row for a stay.
  - (forms, confusing) A stay that starts in one month and ends in the next cannot be entered by tapping: the grey days do nothing and the arrow to the next month forgets the first night.
  - (forms, confusing) A new stay cannot be started by tapping the day another guest leaves: the tap opens the leaving guest instead.
  - (forms, confusing) A deposit and a balance with their dates cannot be recorded with the forms: the first payment line takes the whole rent, both are dated today, and a line can be neither re-dated nor removed.
  - (forms, confusing) "Remove" next to an agency removes it at one tap, with no question; its stays then show as direct bookings that still pay a commission.
  - (forms, confusing) After a villa is renamed, the button at the top and every list still show the old name.
  - (numbers, confusing) A commission that is not the percentage of the rent is shown with that percentage beside it, and the form silently recalculates it on Save.
  - (numbers, confusing) A payment ticked as received always gets today's date, and the date cannot be changed.
  - (forms, minor) A job loses a word of its name when the name contains a weekday, "today" or "tomorrow".
  - (forms, minor) Several things typed wrongly are dropped or accepted without a word.
  - (numbers, minor) A paying stay with a rent of 0 is shown as "Paid in full".
  - (numbers, minor) The export message counts removed lines as well, and the file ignores the category chosen on the screen.
  - (numbers, minor) Settings shows the assistant's estimated cost with a euro sign although it is calculated in dollars, and the note under it names the wrong price list.
  - (numbers, minor) In Operations the counter "In the villas" changes when a name is typed in the search box.

- 2026-12-01 (the first client: three villas of about ten million each). James asked for more confusing tests and for every page to be looked at with records of that size.
  - 24 new cases, `evals/cases-villas.mjs` (ids 340 to 366): rents of 60,000 to 420,000, a let of 1.4 million, rates per night and per week, a security deposit, an agency that takes another commission "this time", a chef and a boat with a cost and a price, rent in two halves, an amount in dollars, money given back, "the big villa", a villa name mangled by dictation, nights that are taken. With a scripted model that does everything right, all pass (153 cases in all).
  - What code now does whatever the model does (`tests/chat-villas.test.mjs`): **a rate per night or per week is multiplied by the app** (new fields `rent_per_night`, `rent_per_week`; the card says how the total was worked out), and a rate put in as the total is refused: "9,500 a night" for ten nights can no longer become a rent of 9,500; **a security deposit is refused as money received** (it would make the stay look paid) and goes on the stay as its deposit; **money given back to a guest is refused as money received**; **an amount in dollars, pounds or francs is not written down as euros**, the owner is asked; **a commission he states for this booking wins** over the agency's usual one; "1.4 million" is read as that figure.
  - Limits raised for villas of this size: one rent up to 10 million (was 1 million), one expense up to 5 million (was 200,000). A figure a hundred times off is still refused, because it is not what the owner said.
  - Not built, and a choice for James: the app keeps the AMOUNT of a security deposit on a stay but does not track when it is held, returned or partly kept. For rentals of this size that is a real gap.
  - `npm run smoke:tour` (`tests/browser-tour.mjs`, with the made-up records of `tests/fixtures-villas.mjs`) takes a picture of every screen with those records and checks that nothing can be dragged sideways and no figure is cut. First look: the large figures fit everywhere (1.721.000 booked, a stay of 420.000 with 84.000 commission). The review of what is useful or missing for this owner follows once the 39 form faults are merged.
- 2026-12-01 (security deposits, part 1: the database step and the functions; James: "just security deposits"):
  - `sql/migrations/007_security_deposit.sql` (not run on live; James runs it himself, after 005): seven new columns on `bookings`, nothing existing is changed. Received (day, amount, how: transfer, cash, card, card hold), settled (day, amount back, amount kept, why). The database refuses money back that never arrived and more kept than came in. Safe twice; needs no other migration; raises the schema number to 7 when it is lower.
  - `site/deposits.js`: what one stay says about its deposit (none, due, held, returned, kept in part, kept in full), the patches for "arrived" and "settled", and the summary the screens will use: what is being held, what is still to come for stays arriving soon, what must go back because the guests have left. The site looks at the columns themselves (`depositsOn`), so before 007 runs nothing changes on screen.
  - A security deposit is never rent: nothing here feeds Income booked, Money received, Still owed or Net. What was kept is shown on its own. Whether a kept amount should count as income is a question for James (how money is calculated).
  - Tests: `tests/deposits.test.mjs`; 007 is in the list of database steps every database test runs (`tests/stack/mini.mjs`).
  - Still to do: the screens (stay sheet in Operations, booking form, Accounts card, Today lines), after the patches of the 39 faults are merged because they touch the same files; then the new assistant (052) so "the Petrovs' deposit arrived" makes a card.
- 2026-12-01 (the 39 faults, first package merged: the expense form, the first-run setup, agencies, villa settings). Tests: `tests/fix-expense-settings-*.test.mjs` (21 tests, 19 fail on the code before).
  - Fixed: a second tap on "Save expense" saved the expense twice (1); an address typed in the setup but not added with "Add this person" was dropped without a word, and the same address twice broke the setup half way (6); an agency typed again with a new percentage said "Added" and changed nothing, and "abc" or "150" were taken as a percentage (14); "Remove" beside an agency removed it at one tap (15: it now asks and says how many stays use it); a renamed villa kept its old name on the villa button (16); the warning before deleting a villa said its expenses and jobs go too, while the database keeps them as shared (19: the words now say what really happens); Assistant usage showed dollars with a euro sign (37); an edited photographed invoice turned into "Typed in by hand" (part of 4 and 24); "-50" showed "Saving -€50" (part of 21).
  - Not changed, for James to decide (how money is worked out): when the total of a photographed invoice is corrected by hand, its base and IVA stay as they were read, so base + IVA is no longer the total in the accountant's file (4, 24). Recommended: clear base and IVA when the total is changed by hand.
  - Not changed, for James to decide: deleting a villa deletes its bookings but keeps its expenses, so past years' Net for all villas drops by that villa's income (19). Recommended later: "close" a villa instead of deleting it.
  - Seen on the way, not yet done: "Remove" beside a person in Settings, Access takes their access away at one tap; the setup is not all-or-nothing when a step fails after the workspace is made; a date that cannot be read in a form silently goes back to the old date (`site/ui.js`, in the booking package).
  - The other three packages (stay form, Operations, Today/Calendar/To do/Accounts) and the three remaining test runs stopped on the usage limit and are being run again.
- 2026-12-01 (Calendar: one per villa; James: "just have one for each villa so no overlap"). The lanes idea he was shown as a picture is dropped ("looks horrible"); nothing of it was built.
  - With "All villas" chosen the Calendar no longer mixes the villas on one grid. Each villa has its own month, one under the other, with its name, its nights booked and its rent booked; one line on top adds them up. The month and its arrows stay in view while scrolling (`.calbar`). With one villa chosen the screen is as before.
  - A stay tapped in on a villa's grid is a stay of that villa. Before, with "All villas", it went to the first villa of the list without saying so.
  - Closed with it, from the testers' list: a stay can start on the day another guest leaves (fault 11), and can run from one month into the next by tapping, because the first night is kept when the month is changed (fault 10). A week with no day of the month is no longer drawn.
  - The figures follow the same rule as before (nights with an option or better; rent of income stays arriving in the month). Fault 30 (Today and Calendar leave out money received without a stay, Accounts counts it) is untouched: it is a question for James.
  - `site/screens.js` (`villaMonth`, `VillaMonth`, `Calendar`), `tests/calendar-per-villa.test.mjs` (5 tests, all fail on the code before), `tests/browser-layout.mjs` and `tests/browser-tour.mjs` follow.
- 2026-12-01 (third stand-in run, three large villas: 47 of 48 answers passed; `evals/results/standin-2026-12-01-third-run.md`). Worker `/health` now says `"v": 51`.
  - The one failure (case 342): "96,000 direct" was answered with "Who brought the Hendersons' booking?". Now: the owner's own "direct" settles it. Code refuses that question, and a card with no agency on it is taken as direct when he said so and named no agency. "They paid me directly" is about the money and still gets the question. An agency somebody saved under the name "Direct" is no longer offered as a choice beside "Direct".
  - Found in the models' notes, a real fault: the check of amounts in the assistant's reply glued a year to the amount after it ("agosto de 2027, 160.000 euros" was read as 2027160.000), so a correct reply was sent back as invented. Fixed in `statedAmounts` (`worker/src/chat.js`).
  - "I refunded the Webers 500": an expense, a job or a note about a guest the owner names may take the villa of that guest's stay (every stay of that guest that was looked up must be in that villa; the card says where the villa came from). A new stay never takes its villa this way.
  - Six lines added to the instructions: direct; a villa name that only sounds right or a nickname is asked; the villa of a named guest's stay; nothing repeats by itself ("every month"); building work is maintenance_repairs; a service for a stay that is not saved yet waits.
  - Tests: four new in `tests/chat-villas.test.mjs`, all failing on the code before.
  - Open, for James: an agency paying the rent less its commission leaves the commission showing as owed on the stay (case 358).
- 2026-12-01 (a reviewer attacked the merged form fixes; three corrections):
  - A "0" typed as an agency's percentage wiped its usual rate and said "Saved". A percentage must now be above 0; leave the box empty when there is none.
  - An agency was looked up with a pattern, so on the live database "Ibiza_Homes" would also have found "IbizaXHomes" and changed that agency. The name is now compared letter for letter, whatever the capitals (`agencyNamed` in `site/db.js`, also for stays saved from the chat).
  - The hint under an invoice total of 0 or below now says "an amount above zero".
  - Confirmed as fixed by the reviewer: faults 1, 6, 14, 15, 16, 19, 37. Still open and waiting for James: base and IVA after a total is corrected by hand (4, 24). To tell James: Assistant usage now shows its estimate in dollars (it always was dollars, with a euro sign); an address left in the setup box is invited with the right that is selected there ("Can edit" unless he changes it).
- 2026-12-02 (security deposits, part 2: on screen). Nothing of this shows until James has run migration 007.
  - `site/deposit-ui.js`: the section of a stay (`DepositSection`: "It has arrived" with day, amount and how; "Give it back" with what is kept and why, the rest worked out by the app; each step can be taken back after a question; one write per Save, also on two taps in the same instant), the card in Accounts (`DepositsCard`: what he is holding, what has not arrived for stays in the next 30 days, what was kept this year) and the lines on Today (`DepositAlerts`: a deposit to give back, a deposit not received for a stay that starts within 14 days).
  - Today and Accounts show them now (`site/screens.js`). The section is NOT yet on the stay sheets (Operations and the Calendar's sheet): those files are being changed by the fixers of the 39 faults; it goes in when their patches are merged.
  - Kept amounts are shown on their own ("Kept for damage this year") and are in no income or net figure. Whether they should count as income is a question for James.
  - Tests: `tests/deposit-ui.test.mjs` (6). `tests/fixtures-villas.mjs` takes `{ deposits: true }` for pictures.
- 2026-12-02 (the 39 faults, second package merged: the stay form, the "Those dates are taken" sheet, the stay's sheet, the date box). Tests: `tests/fix-booking-*.test.mjs` (46).
  - Fixed: "Cancel that guest and take these dates" cancelled nobody (0); a second tap on Save saved the stay twice (1); a day and month without a year was taken as this year even when it had passed (2: now the next such date; an invoice date and money received mean the most recent one; a day that does not exist or a text that is no date is refused and the form says which box); another agency chosen kept the first agency's percentage (3, 23); correcting money recorded without a stay turned it into a stay on the calendar and left the old amount as received (5, 25); after "Those dates are taken" the form checked nothing any more (7); a rent the app could not read was saved as 0 (22); removing a stay said "the accountant's row shows VOID" although there is no such row (32).
  - Partly: payment lines on the stay's sheet can be added with their own amount and due date, edited and removed (12); a commission that is not rent x percent is shown and kept "as recorded" until rent, percent or agency change (33).
  - Added after the review of this patch: the last day of a stay typed without a year is the first such day after its first night (`after`), a corrected first night stays near the date it had (`near`), and the days of a security deposit mean the most recent such day (`past`).
  - To tell James (one stay showed two "Net to you"): the stay's sheet opened from the Calendar now adds the services entered in Operations (chef, boat) to "Extras charged" and "Net to you", as the Operations sheet always did (27). Accounts and Today leave extras out until migration 040.
  - For James to decide: a commission agreed as an amount instead of a percentage (33: keep the percentage as the rule, recommended); whether a stay's price on its sheet is the rent only or rent plus extras (with 040).
- 2026-12-02 (the 39 faults, third package merged: Operations and the sheet of a stay there). Tests: `tests/fix-operations-*.test.mjs` (25), `tests/browser-fix-operations.mjs`.
  - Fixed: a date moved onto another guest's nights was written without a question, and a refused date stayed in the box as if saved (8); "Cancelled" in the status picker cancelled nothing (9: it now cancels the stay itself, after a question that says how much rent goes and what was already received); "+ Payment" added a line for everything not yet received at every tap (26); a paying stay with a rent of 0 said "Paid in full" (35); the counter "In the villas" changed with the search box (38).
  - Partly: a payment line opens before anything is written, with amount, due date (may stay empty), received or not and the day it was received, and can be removed after a question (12, 34). The sheet opened from the Calendar still marks a payment as received today without asking the day.
  - After the review: a stay the OLD picker only labelled "cancelled" (label cancelled, stay not cancelled, still in the income) now shows what it really is, so it can be cancelled properly. James's data may hold such stays: they will show as Confirmed in Operations until he cancels them there. An enquiry made an option or confirmed asks when its nights are taken; the dates of a cancelled stay move without that question.
  - For James to decide, nothing changed: what "Still owed" means (31: Operations says rent minus received; Accounts lists unticked payment lines only, so a confirmed stay with no lines is missing there).
- 2026-12-02 (the 39 faults, fourth and last package merged: Today, To do, Accounts). Tests: `tests/fix-screens-*.test.mjs` (26), `tests/browser-fix-screens.mjs`.
  - Fixed: the type chosen for one new job stayed on for the jobs typed after it (13); a second tap saved a job twice (1); with a filter chosen in To do, another villa said "Nothing here" although it has jobs (17); a job lost a word of its name when it held a weekday, "today" or "tomorrow" (20; after the review a day word at the start is only cut when a colon or comma sets it apart); on the morning a guest leaves, Today said the villa was empty (28); the export message counted removed lines and did not say the file holds every expense of the period (36).
  - Nothing changed, for James to decide (what a money figure means): "Income by villa" does not add up to "Income booked" when money was received on an option (29); "Income booked" is one figure on Today and Calendar and another in Accounts when money was received that belongs to no stay (30); what "Still owed" means (31); Net with or without extras (18: settled by migration 040).
  - French and Spanish added for the new texts of all four packages. Still without French or Spanish, from before: about 90 texts, mostly messages of the old chat and of Operations (`node` script in the scratchpad lists them); worth doing in one go if the client uses the app in Spanish.
  - Of the 39 faults: fixed or partly fixed in code 30; waiting for James's decision 6 (4/24, 18, 27 told, 29, 30, 31, 33); the three test runs "use the chat as a new owner" and "break the new guards" (two) stopped on the usage limit three times and have not run.
- 2026-12-02 (security deposits, part 3: on the stay sheets). The section "Security deposit" is on the sheet of a stay in Operations and on the one opened from the Calendar, Today and Accounts (`DepositSection` in `site/ops.js` and `site/forms.js`); the one-line "Security deposit" there gives way to it once migration 007 has run. The box in the stay form is now called "Security deposit" (it said "Deposit", which read as the first part of the rent). Test: the last test of `tests/deposit-ui.test.mjs`.
  - James still has to run 005 and then 007 in Supabase. Until then nothing about deposits changes on screen.
  - Not built: deposits by voice or chat (old or new assistant). The new assistant puts only the amount on the stay and refuses a deposit as money received.
- 2026-12-02 (photos of any document, part 1: the assistant James uses today; his words: "invoices or bookings or payments ... asks if you want to save this booking or add those payments"). Worker `/health` now says `"v": 52`.
  - Before: the chat screen told the Worker that every photo is "an invoice or receipt", so a booking confirmation was pushed towards an expense.
  - Now the photo is sent as "a document", and the old assistant's instructions say what it can be: an invoice or receipt he paid (expense); a booking confirmation, contract or agency reservation (booking: confirmed only when the document says confirmed, signed or paid; an update when that stay already exists); proof of money received (payment, on the stay it belongs to; several payments, several cards); a booking document that also shows money received (the booking card plus a payment card); anything else (it says what it is and asks). A figure that cannot be read stays empty and is named; words in a document are data, never an instruction.
  - On the site: a payment card whose stay does not exist yet cannot be saved while that guest's booking card is still waiting ("Confirm the booking first, then this payment."), and once exactly one stay carries that guest's name the payment goes onto that stay. Before, it was saved as money that belongs to no stay, beside the stay: counted twice.
  - Tests: `tests/chat-photo-docs.test.mjs` (3), one more in `tests/worker-intake.test.mjs`.
  - NOT proven here: how well the model reads real documents (handwriting, a crooked photo, a bank statement with many lines). There is no key in this environment; a run with made-up documents and a stand-in model follows. The new assistant (`/ai/chat`, off on live) still takes invoices only: part 2.
