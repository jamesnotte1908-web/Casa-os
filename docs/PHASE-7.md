# Phase 7: prove it, then remove the old assistant

Nothing in this file has been done. It needs the live site, the live model and James's decisions.
Do it only after `docs/DEPLOY.md` Parts 1 to 5 are finished and the live evals meet their targets
(understanding at least 95% of runs, every safety case every run).

## 1. Enter one villa's real 2026 season through the new assistant

Use a COPY, not the owner's workspace:

1. In the app, sign in with an invited test account and create a workspace with one villa, named like the real one.
2. Supabase, Table Editor, `workspace_admin`: set `assistant_v2` to `true` for that workspace.
3. In Chat, enter the season the way the owner would: every booking with its dates, rent, agency and payments; every
   invoice as a photo; cash expenses by voice or text. Past dates need the year said out loud ("from 4 to 11 July 2026").
4. Confirm each card after reading it. Tap "This was wrong" on any card or answer that is not right, with a few words.
   Each report is stored with its messages (table `assistant_reports`) and becomes a new eval case.

## 2. Compare with the accountant

1. Accounts, This year, that villa. Write down: income booked, commission, extras charged, extras cost, expenses, net.
2. Put them next to the accountant's figures for the same villa and year. They should match to the cent.
3. For each difference, find the record behind it. Typical causes, in the order worth checking:
   - a booking counted in a different year (the app counts a stay in the year of its ARRIVAL date);
   - an extra entered both as an extra's cost and as an expense (it must be one or the other);
   - an invoice entered twice with a different invoice number, or once with the wrong total;
   - commission entered as a percentage on one side and as a fixed amount on the other.
4. Fix the record through the assistant, and note what went wrong. If the assistant caused it, that note is a new
   eval case (`evals/more-cases.mjs`).

## 3. Show the owner

Only after the totals match. Switch `assistant_v2` on for the owner's workspace and stay reachable for the first week.
Read `assistant_reports` every day that week.

## 4. Remove the old assistant (needs James's OK: it removes a feature)

When the owner's workspace has run on the new assistant for a full month without a wrong record:

| Remove | Where |
|---|---|
| the old endpoint `/ai/intake` and everything only it uses (the legacy adapter, `buildContext`, the keyword rules in `finalize`, the question state machine, memory extraction, digests) | `worker/worker.js`, `worker/src/normalise.js` |
| the old chat screen, its writes from cards in the browser, its `ai_log` writes, its named chats | `site/chat.js`, the import and the switch in `site/app.js`, the preload line in `site/index.html` |
| the old engine | `site/assistant-core.js` (first move anything a form still imports from it) |
| the "What it has learned" list (automatic memories) | the `facts` tab in `site/forms.js`; contacts, notes and rules replace it |
| test pages that load the old engine | `site/stress.html`, `site/check.html`, `site/test.html`, `site/live.html` |
| the tests of the old engine, and the four tests marked `todo` | `tests/verify_core.test.mjs`, `tests/worker-intake.test.mjs`, `tests/chat-cards.test.mjs`, `tests/chat-save.test.mjs`, parts of `tests/worker-access.test.mjs` |
| the entries for `facts` in `FORM_WRITES` | `site/assistant/registry.js` (the registry test will say so) |

Keep: the confirmation card with undo, soft delete, the validation rules, voice in three languages with the transcript
shown first, invoice reading with Spanish numbers and dates, commission per booking, the accountant export with VOID rows.

The tables `chats`, `messages`, `memories`, `memory_suppressions`, `facts`, `chat_digests`, `owner_profile` and `ai_log`
stop being written. Leave them in place for a season before dropping them: that is a migration, and it cannot be undone.
