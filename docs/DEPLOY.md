# Deploying Casa OS from the repository

Nothing here has been done yet. Both deploys read this repository, so the site and the Worker always go out together.
No key is ever pasted anywhere: the keys stay in the Worker's Variables and Secrets.

## Once: connect the site (Netlify)

1. Netlify, open the site `casa-os3`.
2. Site configuration, Build and deploy, Link repository. Choose GitHub, then `Casa-os`.
3. Branch to deploy: the branch that holds the work you want live.
4. Leave the build command empty. Publish directory: `site` (it is already in `netlify.toml`).
5. Save. Netlify now publishes `site/` on every push to that branch.

## Once: connect the Worker (Cloudflare)

1. Cloudflare dashboard, Workers and Pages, open `casa-ai`.
2. Settings, Build, Connect. Choose GitHub, then `Casa-os`, same branch as above.
3. Root directory: leave empty. Build command: `npm ci`. Deploy command: `npx wrangler deploy`.
4. Save.

`wrangler.jsonc` sets `keep_vars`, so the variables set in the dashboard (`ANTHROPIC_MODEL`, `ALLOWED_ORIGINS`, `SUPABASE_URL`, ...) survive every deploy. Secrets are never touched by a deploy.

After the first deploy, open `https://casa-ai.jamesnotte1908.workers.dev/health`. It must still show your model and `origin` settings.

## What each phase needs before it goes live

| Phase | Database change first? | Notes |
|---|---|---|
| 1 | No | Safe to deploy as soon as the two connections above exist. |
| 2 to 6 | Yes, the migrations in `sql/migrations/`, in number order | The site asks the database which migrations are in and only then uses them, so deploying before migrating breaks nothing: the new parts simply stay off. |

`ALLOWED_ORIGINS` must list the exact address people open (today `https://casa-os3.netlify.app`). From Phase 1 the Worker refuses every other address, including Netlify preview links.

## Running a migration

1. Read the comment at the top of the file. It says what changes.
2. If a file in `sql/preview/` has the same number, run that first and look at the result. It changes nothing.
3. Supabase, SQL Editor, paste the migration, Run. Every migration is safe to run twice.
4. Try it on a test project before the live one.

## Emergency: deploy the Worker by hand

`npm run build:worker` writes one file, `dist/worker.js`. Paste that file (not `worker/worker.js`) into the Worker's online editor.
