// The security rules of the LIVE database (sql/schema-observed.sql), tried as real signed-in users, and the one hole
// they have: "members_claim" lets a person change every column of a member row that carries his email.
// Migration 005 closes it. Both sides are shown: the hole on the database as it is today, and the fix.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack, BASELINE, migrations } from './stack/mini.mjs';

// a small workspace, built the way the app builds one
async function world(stack) {
  const owner = await stack.createUser({ email: 'olive@example.com', name: 'Olive Owner' });
  const viewer = await stack.createUser({ email: 'vera@example.com', name: 'Vera Viewer' });
  const manager = await stack.createUser({ email: 'max@example.com', name: 'Max Manager' });
  const invited = await stack.createUser({ email: 'ivan@example.com', name: 'Ivan Invited' });
  const outsider = await stack.createUser({ email: 'oscar@example.com', name: 'Oscar Outsider' });
  const q = async (text, params) => (await stack.sql(text, params)).rows[0];
  const ws = (await q('insert into workspaces (name, owner_id) values ($1, $2) returning id', ['Ibiza villas', owner.id])).id;
  const other = (await q('insert into workspaces (name, owner_id) values ($1, $2) returning id', ['Someone else', outsider.id])).id;
  await q("insert into members (workspace_id, email, role, user_id) values ($1, $2, 'owner', $3) returning id", [ws, owner.email, owner.id]);
  await q("insert into members (workspace_id, email, role, user_id) values ($1, $2, 'viewer', $3) returning id", [ws, viewer.email, viewer.id]);
  await q("insert into members (workspace_id, email, role, user_id) values ($1, $2, 'manager', $3) returning id", [ws, manager.email, manager.id]);
  await q("insert into members (workspace_id, email, role) values ($1, $2, 'viewer') returning id", [ws, invited.email]); // invited, never signed in
  await q("insert into members (workspace_id, email, role, user_id) values ($1, $2, 'owner', $3) returning id", [other, outsider.email, outsider.id]);
  const house = (await q("insert into houses (workspace_id, name, short_name) values ($1, 'Can Roca', 'Roca') returning id", [ws])).id;
  await q("insert into houses (workspace_id, name, short_name) values ($1, 'Their villa', 'Theirs') returning id", [other]);
  return { owner, viewer, manager, invited, outsider, ws, other, house };
}
const role = async (stack, email, ws) => (await stack.sql('select role, user_id, workspace_id from members where email = $1 and workspace_id = $2', [email, ws])).rows[0];
const denied = p => p.then(r => (r.rowCount === 0 ? 'no row' : 'ALLOWED'), e => (/42501|row-level security|permission|only link|cannot be moved|sign in first/.test((e.code || '') + ' ' + e.message) ? 'refused' : 'error: ' + e.message));

let live, fixed, L, F;
before(async () => {
  live = await startStack({ name: 'seclive', sql: BASELINE }); L = await world(live);                                  // as live is today
  fixed = await startStack({ name: 'secfixed', sql: BASELINE.concat(migrations('005_members_guard')) }); F = await world(fixed);
});
after(async () => { await live.close(); await fixed.close(); });

test('the rules that hold on live today: members read, writers write, strangers get nothing', async () => {
  for (const [stack, w] of [[live, L], [fixed, F]]) {
    assert.equal((await stack.sqlAs(w.viewer.token, 'select name from houses')).rows.length, 1, 'a member sees his workspace only');
    assert.equal((await stack.sqlAs(w.outsider.token, 'select name from houses where workspace_id = $1', [w.ws])).rows.length, 0, 'a stranger sees nothing of it');
    assert.equal(await denied(stack.sqlAs(w.viewer.token, "insert into houses (workspace_id, name, short_name) values ($1, 'X', 'X')", [w.ws])), 'refused', 'a viewer cannot write');
    assert.equal(await denied(stack.sqlAs(w.viewer.token, "update houses set name = 'Hacked' where workspace_id = $1", [w.ws])), 'no row');
    assert.equal(await denied(stack.sqlAs(w.outsider.token, "insert into expenses (workspace_id, gross_cents, date) values ($1, 100, '2026-01-01')", [w.ws])), 'refused');
    assert.equal((await stack.sqlAs(w.manager.token, "insert into expenses (workspace_id, gross_cents, date) values ($1, 100, '2026-01-01') returning description", [w.ws])).rows[0].description, '', 'a manager can write; description takes its default');
    assert.equal(await denied(stack.sqlAs(null, 'select 1 from workspaces')), 'no row', 'without a login: nothing');
  }
});

test('the hole on live today: a "can only look" member can make himself owner', async () => {
  // This goes through the normal table API: PATCH members?email=eq.<his own address> with { role: 'owner' }.
  const r1 = await live.sqlAs(L.viewer.token, "update members set role = 'owner' where email = $1 and workspace_id = $2", [L.viewer.email, L.ws]);
  assert.equal(r1.rowCount, 1, 'live accepts it');
  assert.equal((await role(live, L.viewer.email, L.ws)).role, 'owner');
  assert.equal((await live.sqlAs(L.viewer.token, "update houses set name = 'Changed by the viewer' where workspace_id = $1", [L.ws])).rowCount, 1, 'and now he can change the records');
});

test('on live today a member row can also be moved into another workspace, but only by a statement with no filter at all', async () => {
  // With a filter (which the table API always sends) Postgres also applies the read rule to the NEW row, and refuses.
  assert.equal(await denied(live.sqlAs(L.outsider.token, 'update members set workspace_id = $1 where email = $2', [L.ws, L.outsider.email])), 'refused');
  // Without any filter the read rule is not applied, and the row rules alone let it through. Hosted Supabase normally
  // refuses unfiltered updates through its API (the "safeupdate" setting), so this is a second lock that should not be
  // the only one. Migration 005 refuses it in the database itself.
  const r2 = await live.sqlAs(L.outsider.token, 'update members set workspace_id = $1', [L.ws]);
  assert.equal(r2.rowCount, 1, 'the row rules alone accept it');
  assert.equal((await live.sqlAs(L.outsider.token, 'select name from houses where workspace_id = $1', [L.ws])).rows.length, 1, 'a stranger would then read another owner\'s villas');
});

test('after migration 005 both are refused, and nothing else changes', async () => {
  assert.equal(await denied(fixed.sqlAs(F.viewer.token, "update members set role = 'owner' where email = $1 and workspace_id = $2", [F.viewer.email, F.ws])), 'refused');
  assert.equal(await denied(fixed.sqlAs(F.viewer.token, "update members set role = 'manager' where email = $1 and workspace_id = $2", [F.viewer.email, F.ws])), 'refused');
  assert.equal((await role(fixed, F.viewer.email, F.ws)).role, 'viewer');
  assert.equal(await denied(fixed.sqlAs(F.outsider.token, 'update members set workspace_id = $1 where email = $2', [F.ws, F.outsider.email])), 'refused');
  assert.equal(await denied(fixed.sqlAs(F.outsider.token, 'update members set workspace_id = $1', [F.ws])), 'refused', 'also without any filter');
  assert.equal((await fixed.sqlAs(F.outsider.token, 'select name from houses where workspace_id = $1', [F.ws])).rows.length, 0);
  // not even a manager or an owner can move a member row to another workspace
  assert.equal(await denied(fixed.sqlAs(F.manager.token, 'update members set workspace_id = $1 where email = $2', [F.other, F.manager.email])), 'refused');
  assert.equal(await denied(fixed.sqlAs(F.viewer.token, "update members set email = $1 where email = $2", [F.owner.email + '.x', F.viewer.email])), 'refused', 'nor take another address');
  assert.equal(await denied(fixed.sqlAs(F.viewer.token, 'update members set user_id = $1 where email = $2', [F.owner.id, F.viewer.email])), 'refused', 'nor point his row at someone else\'s login');
});

test('after migration 005 the app still works: claiming an invite, and owners and managers managing access', async () => {
  // exactly what site/db.js does on sign-in
  const claim = await fixed.sqlAs(F.invited.token, 'update members set user_id = $1 where user_id is null and email ilike $2', [F.invited.id, F.invited.email]);
  assert.equal(claim.rowCount, 1);
  assert.deepEqual([(await role(fixed, F.invited.email, F.ws)).user_id, (await role(fixed, F.invited.email, F.ws)).role], [F.invited.id, 'viewer']);
  assert.equal((await fixed.sqlAs(F.invited.token, 'update members set user_id = $1 where user_id is null and email ilike $2', [F.invited.id, F.invited.email])).rowCount, 0, 'a second sign-in changes nothing');
  assert.equal((await fixed.sqlAs(F.invited.token, 'select name from houses')).rows.length, 1, 'and he sees the workspace he was invited to');
  // Settings, Access
  assert.equal((await fixed.sqlAs(F.owner.token, "update members set role = 'manager' where email = $1 and workspace_id = $2", [F.viewer.email, F.ws])).rowCount, 1);
  assert.equal((await fixed.sqlAs(F.manager.token, "update members set role = 'viewer' where email = $1 and workspace_id = $2", [F.viewer.email, F.ws])).rowCount, 1);
  assert.equal((await fixed.sqlAs(F.owner.token, "insert into members (workspace_id, email, role) values ($1, 'new@example.com', 'viewer')", [F.ws])).rowCount, 1);
  assert.equal((await fixed.sqlAs(F.owner.token, "delete from members where email = 'new@example.com' and workspace_id = $1", [F.ws])).rowCount, 1);
  // the dashboard and the SQL editor are not restricted (no app role there)
  assert.equal((await fixed.sql("update members set role = 'viewer' where email = $1 and workspace_id = $2", [F.manager.email, F.ws])).rowCount, 1);
  await fixed.sql("update members set role = 'manager' where email = $1 and workspace_id = $2", [F.manager.email, F.ws]);
  // the migration is safe to run twice
  const fs = await import('node:fs');
  await fixed.sql(fs.readFileSync(new URL('../sql/migrations/005_members_guard.sql', import.meta.url), 'utf8'));
  assert.equal(await denied(fixed.sqlAs(F.viewer.token, "update members set role = 'owner' where email = $1 and workspace_id = $2", [F.viewer.email, F.ws])), 'refused');
});

test('after migration 005 a request without a login can never change a member row, not even one with an empty email', async () => {
  // The forms cannot make a row with an empty email, but the database does not forbid one. For a visitor without a login
  // my_email() is '' too, so the live rule "members_claim" lets that row through; the guard has to stop it.
  for (const stack of [live, fixed]) await stack.sql("insert into members (workspace_id, email, role) values ($1, '', 'viewer')", [stack === live ? L.ws : F.ws]);
  const blank = async stack => (await stack.sql("select user_id from members where email = ''")).rows[0].user_id;
  assert.equal(await denied(live.sqlAs(null, "update members set user_id = $1 where email = ''", [L.outsider.id])), 'ALLOWED', 'on live today, with only the public key');
  assert.equal(await blank(live), L.outsider.id);
  assert.equal(await denied(fixed.sqlAs(null, "update members set user_id = $1 where email = ''", [F.outsider.id])), 'refused');
  assert.equal(await blank(fixed), null);
  await live.sql("delete from members where email = ''"); await fixed.sql("delete from members where email = ''");
});
