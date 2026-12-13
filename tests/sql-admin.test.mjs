// Migration 061 (James, 13 December 2026): the new assistant for every workspace with no switch in the app, and an
// Admin page for the owner of the app: who may set up a workspace, what each workspace spends, its monthly limit.
//   * every workspace is on the new assistant after 061: one switched off, one with no row, and one created later;
//   * only a login whose own confirmed address is on app_admins gets anything from the admin functions;
//   * the app can neither read nor change app_admins;
//   * the overview adds up what was spent this month and last month (Ibiza months), per workspace and in all;
//   * invitations and monthly limits can be changed from the page, within bounds.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startStack, BASELINE, migrations } from './stack/mini.mjs';
import { seed } from './fixtures.mjs';

const GOOGLE = { provider: 'google', providers: ['google'] };
const M061 = readFileSync(new URL('../sql/migrations/061_admin.sql', import.meta.url), 'utf8');
let stack, f, admin;
before(async () => {
  stack = await startStack({ name: 'admin' }); f = await seed(stack);
  admin = await stack.createUser({ email: 'boss@casa.test' });
  await stack.sql('update auth.users set raw_app_meta_data = $2 where id = $1', [admin.id, JSON.stringify(GOOGLE)]);   // signed in with Google, as everyone in Casa OS
});
after(async () => { await stack.close(); });

async function asUser(user, text, params) {
  const c = await stack.admin.connect();
  try {
    await c.query('begin'); await c.query('set local role authenticated');
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user.id, email: user.email, role: 'authenticated' })]);
    const r = await c.query(text, params); await c.query('commit'); return r;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
const NOT_ADMIN = /Only an admin of Casa OS/;
const makeAdmin = email => stack.sql('insert into app_admins (email) values ($1) on conflict do nothing', [email]);
const dropAdmin = email => stack.sql('delete from app_admins where email = $1', [email]);

test('061 puts every workspace on the new assistant: one switched off, one with no row, one with its own limit, and every new one', async () => {
  const s = await startStack({ name: 'admin060', sql: BASELINE.concat(migrations('060_access')) });
  try {
    const mk = async (email, name) => {
      const u = await s.createUser({ email });
      const ws = (await s.sql('insert into workspaces (name, owner_id) values ($1, $2) returning id', [name, u.id])).rows[0].id;
      await s.sql("insert into members (workspace_id, email, role, user_id) values ($1, $2, 'owner', $3)", [ws, email, u.id]);
      return { u, ws };
    };
    const off = await mk('off@test', 'Switched off'), none = await mk('none@test', 'No row'), own = await mk('own@test', 'Own limit');
    await s.sql('insert into workspace_admin (workspace_id, assistant_v2) values ($1, false)', [off.ws]);
    await s.sql('insert into workspace_admin (workspace_id, assistant_v2, ai_monthly_cap_usd_cents) values ($1, true, 5000)', [own.ws]);
    const enabled = x => s.rpc(x.u.token, 'assistant_preflight', { p_workspace: x.ws, p_chat: 'all' }).then(p => p.enabled);
    assert.deepEqual([await enabled(off), await enabled(none), await enabled(own)], [false, false, true], 'before 061');

    await s.sql(M061);
    assert.deepEqual([await enabled(off), await enabled(none), await enabled(own)], [true, true, true], 'after 061');
    const rows = (await s.sql('select w.name, a.assistant_v2, a.ai_monthly_cap_usd_cents as cap from workspaces w join workspace_admin a on a.workspace_id = w.id order by w.name')).rows;
    assert.deepEqual(rows, [{ name: 'No row', assistant_v2: true, cap: 2000 }, { name: 'Own limit', assistant_v2: true, cap: 5000 }, { name: 'Switched off', assistant_v2: true, cap: 2000 }], 'every workspace has its row; a limit set by hand is kept');

    // a new client, invited, sets up a workspace from the app: it has the new assistant at once
    await s.sql("insert into invites (email) values ('newclient@test.com')");
    const client = await s.createUser({ email: 'newclient@test.com' });
    const ws = (await s.sqlAs(client.token, "insert into workspaces (name, owner_id) values ('Fresh', $1) returning id", [client.id])).rows[0].id;
    await s.sqlAs(client.token, "insert into members (workspace_id, email, role, user_id) values ($1, 'newclient@test.com', 'owner', $2)", [ws, client.id]);
    assert.equal(await enabled({ u: client, ws }), true, 'a workspace created after 061');
    assert.equal((await s.sqlAs(client.token, 'select assistant_v2 from workspace_admin where workspace_id = $1', [ws])).rows[0].assistant_v2, true, 'and the site reads it on');

    // the emergency way back for one workspace works, the rest stay on, and running 061 again does not undo it
    await s.sql('update workspace_admin set assistant_v2 = false where workspace_id = $1', [none.ws]);
    assert.deepEqual([await enabled(none), await enabled(off)], [false, true]);
    await s.sql('delete from workspace_admin where workspace_id = $1', [own.ws]);   // a row lost by hand
    assert.equal(await enabled(own), false, 'a missing row is the old assistant, for the Worker as for the site');
    await s.sql(M061);
    assert.equal(await enabled(none), false, 'a second run leaves the switch back alone');
    assert.equal(await enabled(own), true, 'a second run gives back a lost row, switched on');
    assert.equal((await s.sql('select public.casa_schema_version() v')).rows[0].v, 61);
  } finally { await s.close(); }
});

test('only a login whose own confirmed address is on app_admins gets in; everyone else learns only "no"', async () => {
  for (const who of [f.owner, f.viewer, f.stranger, admin]) {
    assert.equal(await stack.rpc(who.token, 'casa_is_admin', {}), false, who.email + ' before the list has anyone');
    await assert.rejects(() => stack.rpc(who.token, 'admin_overview', {}), NOT_ADMIN);
    await assert.rejects(() => stack.rpc(who.token, 'admin_set_invite', { p_email: 'x@test.com', p_note: null, p_max: null }), NOT_ADMIN);
    await assert.rejects(() => stack.rpc(who.token, 'admin_remove_invite', { p_email: 'x@test.com' }), NOT_ADMIN);
    await assert.rejects(() => stack.rpc(who.token, 'admin_set_cap', { p_workspace: f.ws, p_cap_cents: 99999 }), NOT_ADMIN);
  }
  for (const fn of ['casa_is_admin', 'admin_overview']) await assert.rejects(() => stack.rpc(null, fn, {}), /permission denied/, fn + ' for a visitor without a login');
  assert.equal((await stack.sql("select count(*)::int n from invites where email = 'x@test.com'")).rows[0].n, 0);
  assert.equal((await stack.sql('select ai_monthly_cap_usd_cents c from workspace_admin where workspace_id = $1', [f.ws])).rows[0].c, 2000);

  await makeAdmin('boss@casa.test');
  assert.equal(await stack.rpc(admin.token, 'casa_is_admin', {}), true);
  assert.equal(await stack.rpc(f.owner.token, 'casa_is_admin', {}), false, 'the others are still not admins');
  // a token that claims the admin's address for another login is not enough, nor is an address nobody confirmed
  const forged = stack.mintToken({ sub: f.stranger.id, email: 'boss@casa.test' });
  assert.equal(await stack.rpc(forged, 'casa_is_admin', {}), false, 'the token says boss, the login is someone else');
  await assert.rejects(() => stack.rpc(forged, 'admin_overview', {}), NOT_ADMIN);
  await stack.sql('update auth.users set email_confirmed_at = null where id = $1', [admin.id]);
  assert.equal(await stack.rpc(admin.token, 'casa_is_admin', {}), false, 'an address that was never confirmed');
  await stack.sql('update auth.users set email_confirmed_at = now() where id = $1', [admin.id]);
  assert.equal(await stack.rpc(admin.token, 'casa_is_admin', {}), true);
  // the same confirmed address on an email-and-password login (if Supabase ever allowed one) is not an admin
  await stack.sql('update auth.users set raw_app_meta_data = $2 where id = $1', [admin.id, JSON.stringify({ provider: 'email', providers: ['email'] })]);
  assert.equal(await stack.rpc(admin.token, 'casa_is_admin', {}), false, 'not a Google login');
  await stack.sql('update auth.users set raw_app_meta_data = $2 where id = $1', [admin.id, JSON.stringify({ provider: 'email', providers: ['email', 'google'] })]);
  assert.equal(await stack.rpc(admin.token, 'casa_is_admin', {}), true, 'Google linked to the login later');
  await stack.sql('update auth.users set raw_app_meta_data = $2 where id = $1', [admin.id, JSON.stringify(GOOGLE)]);
});

test('nobody can read, add to or change the list of admins through the app, the admins included', async () => {
  await makeAdmin('boss@casa.test');
  for (const who of [f.owner, admin]) {
    await assert.rejects(() => asUser(who, 'select * from app_admins'), /permission denied/);
    await assert.rejects(() => asUser(who, "insert into app_admins (email) values ('owner@casa.test')"), /permission denied/);
    await assert.rejects(() => asUser(who, 'delete from app_admins'), /permission denied/);
  }
  assert.deepEqual((await stack.sql('select email from app_admins order by 1')).rows, [{ email: 'boss@casa.test' }]);
  await assert.rejects(() => stack.sql("insert into app_admins (email) values ('Boss@Casa.test ')"), /app_admins_email_plain/, 'a capital or a stray space would never match');
});

test('the overview: this month and last month in all, and per workspace its owner, villas, people, limit, spend and failed messages', async () => {
  await makeAdmin('boss@casa.test');
  await stack.sql('delete from ai_usage');
  // Ibiza time: the first of this month, and a moment in the middle of last month
  const { m0 } = (await stack.sql("select (date_trunc('month', now() at time zone 'Europe/Madrid')) at time zone 'Europe/Madrid' as m0")).rows[0];
  const log = (ws, kind, micro, at) => stack.sql('insert into ai_usage (workspace_id, user_id, kind, model, cost_microusd, created_at) values ($1, $2, $3, $4, $5, $6)', [ws, f.owner.id, kind, 'm', micro, at]);
  const thisMonth = new Date(m0.getTime() + 60 * 1000), lastMonth = new Date(m0.getTime() - 10 * 86400000), longAgo = new Date(m0.getTime() - 70 * 86400000);
  await log(f.ws, 'chat', 12_000_000, thisMonth); await log(f.ws, 'photo', 3_500_000, thisMonth); await log(f.ws, 'transcribe', 250_000, thisMonth);
  await log(f.ws, 'chat', 5_000_000, lastMonth); await log(f.ws, 'chat', 9_000_000, longAgo);
  await log(f.otherWs, 'legacy', 1_000_000, thisMonth);
  await log(f.otherWs, 'chat', 2_000_000, new Date(m0.getTime() - 1000));   // one second before this month began: last month
  await stack.sql('delete from assistant_turns where workspace_id = $1', [f.ws]);
  await stack.sql("insert into assistant_turns (workspace_id, chat_id, user_id, user_text, status, created_at) values ($1, 'all', $2, 'a', 'done', $3), ($1, 'all', $2, 'b', 'error', $3), ($1, 'all', $2, 'c', 'error', $4)", [f.ws, f.owner.id, thisMonth, lastMonth]);
  await stack.sql("insert into invites (email, note, max_workspaces) values ('owner@casa.test', 'the first client', 3) on conflict (email) do update set note = excluded.note, max_workspaces = 3");

  const o = await stack.rpc(admin.token, 'admin_overview', {});
  assert.deepEqual(o.spend, { month_microusd: 16_750_000, last_month_microusd: 7_000_000, calls: 4, by_kind: { chat: 12_000_000, photo: 3_500_000, transcribe: 250_000, legacy: 1_000_000 } });
  const mine = o.accounts.find(a => a.id === f.ws), other = o.accounts.find(a => a.id === f.otherWs);
  assert.equal(o.accounts[0].id, f.ws, 'the biggest spender first');
  assert.equal(mine.name, 'Ibiza villas'); assert.equal(mine.owner_email, 'owner@casa.test');
  assert.equal(mine.villas, 3); assert.equal(mine.people, 3); assert.equal(mine.cap_cents, 2000); assert.equal(mine.new_assistant, true);
  assert.equal(mine.spent_microusd, 15_750_000); assert.equal(mine.messages, 2); assert.equal(mine.failed, 1, 'the failed message of last month is not counted');
  assert.ok(mine.last_active, 'when the workspace was last used');
  assert.equal(other.owner_email, 'stranger@other.test'); assert.equal(other.spent_microusd, 1_000_000); assert.equal(other.villas, 1);
  const inv = o.invites.find(i => i.email === 'owner@casa.test');
  assert.deepEqual([inv.note, inv.max_workspaces, inv.workspaces], ['the first client', 3, 1], 'the invitation, and how many workspaces that address has set up');
  assert.deepEqual(o.admins, ['boss@casa.test']);
  // a closed villa is not counted as one of the villas in use
  await stack.sql('update houses set closed_at = now() where id = $1', [f.villa.blanca]);
  assert.equal((await stack.rpc(admin.token, 'admin_overview', {})).accounts.find(a => a.id === f.ws).villas, 2);
  await stack.sql('update houses set closed_at = null where id = $1', [f.villa.blanca]);
});

test('invite from the page: the address is cleaned, the note and the allowance can be changed, a wrong address is refused, and removing it stops new set-ups only', async () => {
  await makeAdmin('boss@casa.test');
  const set = (email, note, max) => stack.rpc(admin.token, 'admin_set_invite', { p_email: email, p_note: note, p_max: max });
  let r = await set('  New.Client@Example.COM \n', ' met at the fair ', null);
  assert.deepEqual([r.email, r.note, r.max_workspaces], ['new.client@example.com', 'met at the fair', 2], 'cleaned of spaces and capitals; two workspaces by default');
  r = await set('new.client@example.com', '', 4);
  assert.deepEqual([r.note, r.max_workspaces], ['met at the fair', 4], 'an empty note keeps the note; the allowance changes');
  r = await set('new.client@example.com', 'now a client', null);
  assert.deepEqual([r.note, r.max_workspaces], ['now a client', 4]);
  for (const bad of ['bob', '', 'bob@localhost', 'bob@@example.com']) await assert.rejects(() => set(bad, null, null), /invites_email_plain/, JSON.stringify(bad));
  for (const max of [-1, 21]) await assert.rejects(() => set('new.client@example.com', null, max), /between 0 and 20/);

  // the invited person can now set up a workspace, until the invitation is taken away
  const client = await stack.createUser({ email: 'new.client@example.com' });
  assert.equal((await stack.rpc(client.token, 'casa_my_access', {})).invited, true);
  const ws = (await stack.sqlAs(client.token, "insert into workspaces (name, owner_id) values ('Client villas', $1) returning id", [client.id])).rows[0].id;
  assert.equal(await stack.rpc(admin.token, 'admin_remove_invite', { p_email: ' New.Client@example.com' }), true);
  assert.equal(await stack.rpc(admin.token, 'admin_remove_invite', { p_email: 'new.client@example.com' }), false, 'already gone');
  assert.equal((await stack.rpc(client.token, 'casa_my_access', {})).invited, false);
  await assert.rejects(() => stack.sqlAs(client.token, "insert into workspaces (name, owner_id) values ('Another', $1)", [client.id]), /row-level security/);
  assert.equal((await stack.sql('select count(*)::int n from workspaces where id = $1', [ws])).rows[0].n, 1, 'the workspace already set up is kept');
});

test('the monthly limit: changed from the page, used by the assistant at once, and kept within $0 to $1000', async () => {
  await makeAdmin('boss@casa.test');
  const cap = (ws, cents) => stack.rpc(admin.token, 'admin_set_cap', { p_workspace: ws, p_cap_cents: cents });
  assert.equal((await cap(f.ws, 5000)).ai_monthly_cap_usd_cents, 5000);
  assert.equal((await stack.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' })).cap.limit_cents, 5000);
  assert.equal((await stack.rpc(f.owner.token, 'assistant_usage_summary', { p_workspace: f.ws })).cap_cents, 5000, 'Settings, Assistant usage shows it');
  for (const bad of [-1, 100001, null]) await assert.rejects(() => cap(f.ws, bad), /between \$0 and \$1000/, String(bad));
  await assert.rejects(() => cap('00000000-0000-0000-0000-000000000000', 1000), /no such workspace/);
  // a workspace that had lost its row: the overview says old assistant (as the Worker would), and a limit set from the
  // page gives the row back, on the new assistant
  await stack.sql('delete from workspace_admin where workspace_id = $1', [f.otherWs]);
  assert.equal((await stack.rpc(admin.token, 'admin_overview', {})).accounts.find(a => a.id === f.otherWs).new_assistant, false);
  const r = await cap(f.otherWs, 0);
  assert.deepEqual([r.ai_monthly_cap_usd_cents, r.assistant_v2], [0, true]);
  assert.equal((await stack.rpc(f.stranger.token, 'assistant_preflight', { p_workspace: f.otherWs, p_chat: 'all' })).cap.over, true, 'a limit of $0 stops the assistant');
  await cap(f.ws, 2000); await cap(f.otherWs, 2000);
  // admins are not members: the page changes the limit, it opens nobody's records
  assert.equal((await stack.rpc(admin.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' })).member, false);
});

test('when someone is taken off the list of admins, the page closes for them at once', async () => {
  await makeAdmin('boss@casa.test');
  assert.ok(await stack.rpc(admin.token, 'admin_overview', {}));
  await dropAdmin('boss@casa.test');
  await assert.rejects(() => stack.rpc(admin.token, 'admin_overview', {}), NOT_ADMIN);
  assert.equal(await stack.rpc(admin.token, 'casa_is_admin', {}), false);
});
