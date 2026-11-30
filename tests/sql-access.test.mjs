// Phase 6: invite-only, the monthly cap, and usage rows nobody can change.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack } from './stack/mini.mjs';
import { seed } from './fixtures.mjs';

let stack, f;
before(async () => { stack = await startStack({ name: 'access' }); f = await seed(stack); });
after(async () => { await stack.close(); });

// run SQL exactly as the browser's database client would: as the signed-in person, under row-level security
async function asUser(user, text, params) {
  const c = await stack.admin.connect();
  try {
    await c.query('begin'); await c.query('set local role authenticated');
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user.id, email: user.email, role: 'authenticated' })]);
    const r = await c.query(text, params); await c.query('commit'); return r;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}

// "Refused" for a write the app must never be able to make: either the table is not open to the app for that at all
// ("permission denied", since the migrations bring their own grants), or the row rules let no row through.
const refused = p => p.then(r => assert.equal(r.rowCount, 0, 'the write went through'), e => assert.match(String(e.message), /permission denied|row-level security/));

test('an uninvited account cannot create a workspace; an invited one can, and the invitation is marked used', async () => {
  const newcomer = await stack.createUser({ email: 'newcomer@gmail.test' });
  assert.deepEqual(await stack.rpc(newcomer.token, 'casa_my_access', {}), { invited: false, workspaces: 0 });
  await assert.rejects(() => asUser(newcomer, 'insert into workspaces (name, owner_id) values ($1, $2)', ['Mine', newcomer.id]), /row-level security/);
  assert.equal((await stack.sql("select count(*)::int n from workspaces where name = 'Mine'")).rows[0].n, 0);
  await stack.sql("insert into invites (email, note) values ('newcomer@gmail.test', 'second client')");
  assert.equal((await stack.rpc(newcomer.token, 'casa_my_access', {})).invited, true);
  await asUser(newcomer, 'insert into workspaces (name, owner_id) values ($1, $2)', ['Mine', newcomer.id]);
  const inv = (await stack.sql("select used_at, workspace_id from invites where email = 'newcomer@gmail.test'")).rows[0];
  assert.ok(inv.used_at && inv.workspace_id);
});

// Review of 29 November 2026: an invitation was never used up, so one invited address could make any number of
// workspaces, each with its own monthly cap.
test('one invitation allows two workspaces (one retry), not any number; the owner of the list can raise it', async () => {
  const client = await stack.createUser({ email: 'client@gmail.test' });
  await stack.sql("insert into invites (email, note) values ('client@gmail.test', 'first client')");
  const make = name => asUser(client, 'insert into workspaces (name, owner_id) values ($1, $2)', [name, client.id]);
  await make('W1'); await make('W2, after a set-up that broke half way');
  assert.equal((await stack.rpc(client.token, 'casa_my_access', {})).invited, false, 'the invitation is used up');
  await assert.rejects(() => make('W3'), /row-level security/);
  await assert.rejects(() => make('W4'), /row-level security/);
  assert.equal((await stack.sql('select count(*)::int n from workspaces where owner_id = $1', [client.id])).rows[0].n, 2);
  await stack.sql("update invites set max_workspaces = 3 where email = 'client@gmail.test'");   // James, in the dashboard
  await make('W3');
  await assert.rejects(() => make('W4'), /row-level security/);
  // people who already own workspaces and are on no list are not affected in what they have; they just cannot add one
  assert.equal((await stack.rpc(f.owner.token, 'casa_my_access', {})).workspaces >= 1, true);
});

test('an invitation typed with a stray space, a line break or a capital is refused when it is typed', async () => {
  for (const bad of ['bob@example.com ', ' bob@example.com', 'bob@example.com\n', 'bob@example.com ', 'Bob@example.com', '', 'bob', 'bob@localhost'])
    await assert.rejects(() => stack.sql('insert into invites (email) values ($1)', [bad]), /invites_email_plain/, JSON.stringify(bad));
  for (const good of ['bob.smith+villa@mail.example.co.uk', 'a_b-c%1@x-y.io'])
    assert.equal((await stack.sql('insert into invites (email) values ($1)', [good])).rowCount, 1, good);
});

test('nobody can invite himself, read the list or change it through the app; the note about a client stays with the owner of the list', async () => {
  const sneaky = await stack.createUser({ email: 'sneaky@gmail.test' });
  await refused(asUser(sneaky, "insert into invites (email) values ('sneaky@gmail.test')"));
  assert.equal((await stack.sql("select count(*)::int n from invites where email = 'sneaky@gmail.test'")).rows[0].n, 0);
  await assert.rejects(() => asUser(sneaky, 'select * from invites'), /permission denied/);
  // an invited person cannot read his own row either: it holds what was noted about him
  await stack.sql("insert into invites (email, note) values ('noted@gmail.test', 'private note about this client')");
  const noted = await stack.createUser({ email: 'noted@gmail.test' });
  await assert.rejects(() => asUser(noted, 'select note from invites'), /permission denied/);
  await assert.rejects(() => asUser(noted, 'select email from invites'), /permission denied/);
  assert.equal((await stack.rpc(noted.token, 'casa_my_access', {})).invited, true, 'the app still learns that he is invited, as a yes or no');
  await refused(asUser(f.owner, "update invites set note = 'x'"));
  await refused(asUser(f.owner, 'delete from invites'));
  assert.equal((await stack.sql("select count(*)::int n from invites where note = 'x'")).rows[0].n, 0);
});

test('the switch and the cap can be read by members and changed by nobody through the app', async () => {
  assert.equal((await asUser(f.viewer, 'select * from workspace_admin where workspace_id = $1', [f.ws])).rowCount, 1);
  assert.equal((await asUser(f.stranger, 'select * from workspace_admin where workspace_id = $1', [f.ws])).rowCount, 0);
  await refused(asUser(f.owner, 'update workspace_admin set ai_monthly_cap_usd_cents = 999999 where workspace_id = $1', [f.ws]));
  await refused(asUser(f.owner, 'insert into workspace_admin (workspace_id, ai_monthly_cap_usd_cents) values ($1, 999999)', [f.otherWs]));
  await refused(asUser(f.owner, 'delete from workspace_admin where workspace_id = $1', [f.ws]));
  assert.equal((await stack.sql('select ai_monthly_cap_usd_cents c from workspace_admin where workspace_id = $1', [f.ws])).rows[0].c, 2000);
});

test('usage rows are written through the Worker\'s call, add up to the cap, and cannot be changed or deleted', async () => {
  const log = (who, micro) => stack.rpc(who.token, 'assistant_log_usage', { p: { workspace_id: f.ws, kind: 'chat', model: 'claude-sonnet-5-5', input_tokens: 1000, output_tokens: 100, cache_read_tokens: 5000, cost_microusd: micro } });
  await log(f.owner, 12_000_000); // 12 dollars
  let p = await stack.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' });
  assert.deepEqual(p.cap, { limit_cents: 2000, used_cents: 1200, over: false });
  await log(f.viewer, 8_000_000);  // the cap is per workspace, whoever is talking
  p = await stack.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' });
  assert.deepEqual(p.cap, { limit_cents: 2000, used_cents: 2000, over: true });
  await assert.rejects(() => log(f.stranger, 1), /row-level security/);
  await refused(asUser(f.owner, 'update ai_usage set cost_microusd = 0'));
  await refused(asUser(f.owner, 'delete from ai_usage'));
  assert.equal((await stack.sql('select count(*)::int n, sum(cost_microusd)::bigint c from ai_usage where workspace_id = $1', [f.ws])).rows[0].c, 20000000, 'both rows are still there, unchanged');
  await assert.rejects(() => asUser(f.owner, 'insert into ai_usage (workspace_id, user_id, kind, cost_microusd) values ($1, $2, $3, 0)', [f.ws, f.viewer.id, 'chat']), /row-level security/, 'nobody can log usage in someone else\'s name');
  const u = await stack.rpc(f.owner.token, 'assistant_usage_summary', { p_workspace: f.ws });
  assert.equal(u.cap_cents, 2000); assert.equal(u.months[0].calls, 2); assert.equal(u.months[0].cost_cents, 2000);
  // last month's spending does not count against this month
  await stack.sql("update ai_usage set created_at = created_at - interval '40 days' where workspace_id = $1", [f.ws]);
  assert.equal((await stack.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' })).cap.over, false);
});

// Review of 29 November 2026: any member could file a usage row with any date and any amount. A row dated 2099 kept the
// assistant at "limit reached" for good while the usage screen showed nothing for this month.
test('a usage row always carries the database\'s own date, and one row cannot claim an absurd cost', async () => {
  const before = (await stack.sql('select count(*)::int n from ai_usage where workspace_id = $1', [f.ws])).rows[0].n;
  await assert.rejects(() => asUser(f.viewer, "insert into ai_usage (workspace_id, kind, cost_microusd, created_at) values ($1, 'chat', 20000000, '2099-01-01')", [f.ws]), /permission denied/, 'a date of his own choosing');
  await assert.rejects(() => asUser(f.viewer, "insert into ai_usage (id, workspace_id, kind, cost_microusd) overriding system value values (999999, $1, 'chat', 1)", [f.ws]), /permission denied/);
  await assert.rejects(() => asUser(f.viewer, "insert into ai_usage (workspace_id, kind, cost_microusd) values ($1, 'chat', 9223372036854775807)", [f.ws]), /ai_usage_one_call/, 'one call does not cost 9 quintillion');
  await assert.rejects(() => asUser(f.owner, "insert into ai_usage (workspace_id, kind, cost_microusd) values ($1, 'chat', 50000001)", [f.ws]), /ai_usage_one_call/);
  await assert.rejects(() => stack.rpc(f.owner.token, 'assistant_log_usage', { p: { workspace_id: f.ws, kind: 'chat', model: 'm', input_tokens: 30000000, cost_microusd: 1 } }), /ai_usage_one_call/);
  assert.equal((await stack.sql('select count(*)::int n from ai_usage where workspace_id = $1', [f.ws])).rows[0].n, before, 'none of them was written');
  // the Worker's own call still writes its row, dated now
  await stack.rpc(f.owner.token, 'assistant_log_usage', { p: { workspace_id: f.ws, kind: 'chat', model: 'claude-sonnet-5-5', input_tokens: 1200, output_tokens: 80, cost_microusd: 3200 } });
  const last = (await stack.sql("select cost_microusd::int c, (now() - created_at) < interval '1 minute' as fresh from ai_usage where workspace_id = $1 order by id desc limit 1", [f.ws])).rows[0];
  assert.deepEqual(last, { c: 3200, fresh: true });
  assert.equal((await stack.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' })).cap.over, false, 'and the assistant is not blocked');
});

test('every table of the new assistant has row-level security on', async () => {
  const r = await stack.sql("select tablename from pg_tables where schemaname = 'public' and not rowsecurity order by 1");
  assert.deepEqual(r.rows.map(x => x.tablename), []);
});

test('the optional sign-up hook lets in invited and member emails only', async () => {
  const hook = e => stack.sql('select public.casa_before_user_created($1) as r', [JSON.stringify({ user: { email: e } })]).then(r => r.rows[0].r);
  assert.deepEqual(await hook('OWNER@casa.test'), {});
  assert.deepEqual(await hook('viewer@casa.test'), {}, 'someone added to a workspace may sign up');
  assert.equal((await hook('random@gmail.test')).error.http_code, 403);
  assert.equal((await hook('')).error.http_code, 403);
});

test('the site can ask which migrations are in', async () => {
  assert.equal(await stack.rpc(f.owner.token, 'casa_schema_version', {}), 60);
});
