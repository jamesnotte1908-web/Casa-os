# Putting Casa OS live, step by step

Where things stand (13 December 2026):
- Part 1 is done: every push to the working branch publishes the site (Netlify) and the Worker (Cloudflare).
  On 13 December the site moved to `casa-os.netlify.app` (another of James's Netlify accounts): the old one,
  `casa-os3`, had used its free publishes for the month on 2 December and stayed on that version. See "The publish
  limit" below.
- Part 3 is done: `migrate-all.sql` ran on live on 13 December 2026 (schema 60).
- Part 2 is done (29 November 2026).
- Parts 4 and 5 are not done yet.

Do the parts in order. Each part is safe on its own: the app keeps working between them, and the new parts stay
switched off until their step is done.
No key is ever pasted anywhere: the keys stay in the Worker's Variables and Secrets.

## Part 1. Deploy from the repository (once)

Both deploys read this repository, so the site and the Worker always go out together.

**The site (Netlify)**
1. Netlify, open the site `casa-os3`.
2. Site configuration, Build and deploy, Link repository. Choose GitHub, then `Casa-os`.
3. Branch to deploy: the branch that holds the work you want live.
4. Leave the build command empty. Publish directory: `site` (it is already in `netlify.toml`).
5. Save. Netlify now publishes `site/` on every push to that branch.

**The publish limit (13 December 2026).** Netlify's free plan gives 300 credits a month and each publish of the site
costs 15, so about 20 publishes a month. When they are used up Netlify refuses every new version without saying so
anywhere you would see it, and the site stays on the last one. This happened on 2 December 2026: the site stayed on
that version for 11 days while the Worker (Cloudflare has no such limit) kept updating. Since then `netlify.toml` skips
a push that changes nothing in `site/`, and site changes are pushed together. To check what is live, compare the
`app.js?v...` stamp in the live `index.html` with the one in `site/index.html`. When the live stamp is old, publish by
hand with Deploys, Trigger deploy, **Clear cache and deploy site** (plain "Deploy site" can be skipped by the rule,
because Netlify compares with the last commit it built, not the last one it published). The ways out if it happens again:
Netlify's Personal plan (1,000 credits a month), or the site served from Cloudflare.

**Moving the site to another address (done 13 December 2026, `casa-os3` to `casa-os`):**
1. Netlify, the new project: link the repository as above (branch, empty build command, publish `site`), Deploy.
2. Cloudflare, Worker `casa-ai`, Settings, Variables and Secrets: `ALLOWED_ORIGINS` lists every address people open,
   comma separated, no spaces (`https://casa-os3.netlify.app,https://casa-os.netlify.app`). Without it the chat says
   "Could not reach the assistant (Load failed)". `/health` shows the value in `allowed`.
3. Supabase, Authentication, URL Configuration, Redirect URLs: add the new address. Without it Google sign-in lands
   on the old address. Google itself needs no change (it only ever returns to Supabase).
4. On the phone: open the new address, sign in, Share, Add to Home Screen; delete the old icon.

**Netlify only publishes commits it recognises as yours.** On the free plan a private repository has one Git
contributor: the GitHub account linked to your Netlify login. A commit recorded under any other name is refused with
"Build blocked: Unrecognized Git contributor", and the site silently stays on its old version. This happened to every
push from 29 to 30 November 2026: the Worker updated (Cloudflare has no such rule) and the site did not.
The commits in this repository are recorded under the assistant's name, so Netlify refused them. A deploy triggered
by hand in Netlify was refused too.

**30 November 2026: James made the GitHub repository public.** Netlify publishes a public repository for any
contributor. What that means, and what to keep in mind while it stays public:
- Anyone can read the code, these notes, the database layout and the whole history. No customer record is in the
  repository, and no secret key: the history was searched on that day, and `tests/no-secrets.test.mjs` fails on any
  file that looks like one. `site/config.js` holds only what every browser is given anyway.
- The notes describe a hole in the live access rules (closed by migration 005) and say that the app is not
  invite-only before migration 060. Run the migrations soon; set a monthly spending limit on the Anthropic account
  as a backstop until the cap of migration 052 and the invitations of 060 are in.
- To go back to a private repository later, one of these is needed, or Netlify stops publishing again: a paid Netlify
  plan (their message: unlimited contributors on private repositories); or the site served from Cloudflare, where
  pushes already deploy the Worker (the app then gets a new address, and the sign-in settings in Supabase and Google
  change with it); or the commits recorded under the owner's own GitHub account, which the assistant does not do
  without the owner's explicit say-so.

How to tell which version of the site a phone is running: Settings, at the bottom, "Version ...". It must be the
token in `tools/site.lock`. No version line at all means the site is older than 30 November 2026.

**The Worker (Cloudflare)**
1. Cloudflare dashboard, Workers and Pages, open `casa-ai`.
2. Settings, Build, Connect. Choose GitHub, then `Casa-os`, same branch as above.
3. Root directory: leave empty. Build command: `npm ci`. Deploy command: `npx wrangler deploy`.
4. Save.

`wrangler.jsonc` sets `keep_vars`, so the variables set in the dashboard (`ANTHROPIC_MODEL`, `ALLOWED_ORIGINS`,
`SUPABASE_URL`, ...) survive every deploy. Secrets are never touched by a deploy. The same file adds a burst limit
(30 assistant requests a minute per signed-in person); it needs nothing from you.

After a deploy, open `https://casa-ai.jamesnotte1908.workers.dev/health`. Its `"v"` must be the number in the
`/health` line of `worker/worker.js` for the commit you pushed; `provider` shows the model of the live chat and `chat`
the model of the new assistant.

`ALLOWED_ORIGINS` must list the exact address people open (today `https://casa-os.netlify.app`, and the old `https://casa-os3.netlify.app` while it is still used). The Worker
refuses every other address, including Netlify preview links.

**What you get after Part 1:** the Phase 1 fixes (Net no longer counts income twice, Confirm cannot save twice, a
waiting card is never replaced, invoice photos are linked, and the rest of the list in `PROGRESS.md`). No database
change is needed for this part.

## Part 2. Look before changing the database (done on 29 November 2026)

James ran `sql/check-all.sql` on live. Its output is kept in `sql/observed/check-all-2026-11-29.txt`, and
`sql/schema-observed.sql` is the live layout written out as SQL. The tests build their database from that file, and
one test checks that it matches the live output table by table. If live is ever changed by hand, run the check
again, save the new output next to the old one and update `schema-observed.sql`, or the tests no longer describe live.

Still worth doing before the first migration on live: make a second Supabase project for trying things, and run
the migrations there first.

## Part 3. The migrations, in number order

**The short way (one paste):** after 005 and 007 (on live since 3 December 2026):
1. Run `sql/preview/020_status_preview.sql`. It changes nothing; look at the result (or send it) before going on.
2. Paste the whole of `sql/migrate-all.sql` (migrations 008 to 060 in one file) and press Run once. The SQL Editor
   runs it as one transaction: if any part fails, nothing at all is changed. Safe to run twice. It worked when the
   one result reads "Done. Casa OS database version 60". The file is copied from `sql/migrations/` by
   `npm run sql:bundle`, and `tests/sql-bundle.test.mjs` proves it on the live layout.

**The long way, one file at a time.** For each file in `sql/migrations/`:
1. Read the comment at the top. It says what changes.
2. If `sql/preview/` has a file with the same number, run that first and look at the result. A preview changes nothing.
3. Supabase, SQL Editor, paste the migration, Run. Every migration is safe to run twice.
   Supabase will ask about a "destructive operation" for most of these files. That is the script removing a rule or a
   trigger of its own, which it puts back on the next line. Nothing of yours is removed. Press Run.
4. Do it on the test project first, then on live.

| File | What it adds | What you will notice |
|---|---|---|
| `005_members_guard.sql` | closes a hole in the live rules: a person invited as "can only look" could make himself owner | nothing. Run this one first, also on its own |
| `007_security_deposit.sql` | a stay can say when its security deposit arrived, when it went back, and how much was kept and why | each stay's sheet gets a "Security deposit" section (It has arrived; Give it back, with what you keep and why), Accounts shows what you are holding, Today says which deposit to give back or chase. Needs no other migration: run it after 005, or at any later moment |
| `008_house_closed.sql` | a villa can be closed instead of deleted, so its past stays, payments and expenses stay in every total | Settings, Villas, Edit says "Close villa" instead of "Delete this villa" (refused, with the stays named, while it has stays to come); "Delete this villa" stays only for a villa with no record at all. A closed villa is listed apart with Reopen and is no longer offered for new stays, expenses or jobs, nor in the chat; none of its stays can become a stay to come again. Its accounts can still be opened from Accounts. Needs no other migration: run it after 007, or at any later moment. `sql/check-2.sql` says `"villa_close_008": 1` once it has run |
| `010_helpers.sql` | small helper functions and two read-only views | nothing |
| `020_status.sql` | one booking status: check-in and check-out are stored as facts | Operations offers six statuses to choose from; "Deposit paid", "Preparing" and "Completed" follow from payments and dates. Run `sql/preview/020_status_preview.sql` first: one result, a few lines saying which bookings change and how the income total moves |
| `030_contacts.sql` | contacts and notes, filled from what is already there (agencies, guests, and what the old assistant was told to remember) | Settings shows Contacts and Notes and rules. Safe to run again later: it only adds what is new |
| `040_totals.sql` | `get_totals`: every total is worked out in the database | Accounts and Today show extras charged and extras cost on their own lines, and Net includes them. Today's "Income booked" also counts money received that belongs to no stay, as Accounts always did |
| `050` to `052` | the new assistant's tables and functions | Settings, Assistant usage shows the real spend. The new assistant itself comes with `061` (Part 4) |
| `060_access.sql` | invite-only | an account that is in no workspace and on no invite list sees "Not invited yet" |
| `061_admin.sql` | the new assistant for every workspace (also new ones); the Admin page and its functions | the Chat tab is the new assistant everywhere. After you add yourself to `app_admins` (Part 4), Settings shows "Open the admin page" |

The site asks the database which migrations are in and only then uses them, so the order of "deploy" and
"migrate" does not matter: until a migration has run, its part of the app simply stays as it was.

**Why the migrations carry `grant` lines:** since 30 October 2026 Supabase no longer opens a new table to the app by
itself (changelog 45329). Each migration grants exactly what its row rules allow. The tests run with the same setting.

**Between `040` and Part 4:** decide what "still owed" means (decision 2 in `docs/ASSISTANT-V2.md`, section 7). The
query there shows the figure for your own data.

**Before `060`:** people who are already members keep their access. To let a NEW owner create a workspace, add
their Google address first: Supabase, Table Editor, `invites`, Insert row, `email` in lower case (a stray space is
refused, so the address always matches). One invitation allows two workspaces (`max_workspaces`); raise it for
someone who needs more. To invite someone into an existing workspace nothing changes: Settings, Access, as today.

## Part 4. The new assistant and the Admin page (migration 061)

Since `061` every workspace uses the new assistant, and every workspace created later gets it too. There is no switch
in the app (James, 13 December 2026).

1. Make yourself admin, once, in the SQL Editor, with your Google address in lower case:
   `insert into app_admins (email) values ('you@gmail.com') on conflict do nothing;`
   The address is not in this repository because the repository is public.
2. Reload the app. Settings now starts with Admin, "Open the admin page": spend this month and last month (all
   accounts, and per account against its monthly limit), failed messages, who is invited (Invite, Remove, workspaces
   allowed) and a Limit button per account. Anthropic and Google do not let an app read the credit left; the page
   links to their billing pages.
3. In an emergency, one workspace can go back to the old assistant (it is still in the app):
   `update workspace_admin set assistant_v2 = false where workspace_id = '<the workspace id>';`
   Running `061` again leaves that alone. Do not delete a `workspace_admin` row: a workspace without one has the old
   assistant (the site and the Worker read a missing row that way).

## Part 5. Measure the real model

The tests in this repository prove the code with a scripted model. How often the real model understands the owner
is measured separately:

    npm run evals:live

It needs `ANTHROPIC_API_KEY` in the environment of the machine that runs it (never in a file), plays the 30 starter
cases three times each against a fresh local test database, and writes `evals/results/latest.md` with the pass
rates and the cost per message. Targets: understanding cases at least 95%, every safety case every time.

## Emergency: deploy the Worker by hand

`npm run build:worker` writes one file, `dist/worker.js`. Paste that file (not `worker/worker.js`) into the Worker's
online editor.
