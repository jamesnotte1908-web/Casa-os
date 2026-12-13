// Migration 008: a villa is closed instead of deleted (James, 5 December 2026, decision 19 of the 39 faults).
// Deleting a villa deleted its stays and their payments ("on delete cascade") and kept its expenses as shared, so the
// Net of past years dropped. Here: 008 on the live layout of today (the observed schema with 005 and 007, nothing else),
// the two guards as the app meets them (signed in, under row-level security), and, with every migration, the totals
// and the assistant's list of villas once a villa is closed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startStack, BASELINE, MIGRATION_FILES, migrations } from './stack/mini.mjs';
import { seed } from './fixtures.mjs';
import { site } from './helpers/site.mjs';

const SQL = fs.readFileSync(new URL('../sql/migrations/008_house_closed.sql', import.meta.url), 'utf8');
const V = await site('villas.js');
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

let stack, ws, owner, viewer, vell, nova;
const ids = {};
before(async () => {
  stack = await startStack({ name: 'close008', sql: BASELINE.concat(migrations('007_security_deposit')) });   // live today: 005 and 007 have run
  owner = await stack.createUser({ email: 'owner@casa.test', name: 'Olive Owner' });
  viewer = await stack.createUser({ email: 'viewer@casa.test', name: 'Vic Viewer' });
  ws = (await stack.sql('insert into workspaces (name, owner_id) values ($1, $2) returning id', ['Villas', owner.id])).rows[0].id;
  await stack.sql("insert into members (workspace_id, email, role, user_id) values ($1, $2, 'owner', $3), ($1, $4, 'viewer', $5)", [ws, owner.email, owner.id, viewer.email, viewer.id]);
  vell = (await stack.sql("insert into houses (workspace_id, name, short_name) values ($1, 'Can Vell', 'Vell') returning id", [ws])).rows[0].id;
  nova = (await stack.sql("insert into houses (workspace_id, name, short_name, sort_order) values ($1, 'Villa Nova', 'Nova', 1) returning id", [ws])).rows[0].id;
  const add = async (key, house, guest, a, d, more) => { ids[key] = (await stack.sql("insert into bookings (workspace_id, house_id, guest_name, arrival, departure, rent_cents, status, payments, deleted_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id",
    [ws, house, guest, a, d, (more && more.rent) || 950000, (more && more.status) || 'confirmed', JSON.stringify((more && more.payments) || []), (more && more.deleted_at) || null])).rows[0].id; };
  await add('weber', vell, 'Familie Weber', '2025-08-01', '2025-08-08', { payments: [{ id: 'p1', label: 'Balance', amount: 950000, received: '2025-07-20' }] });
  await add('petrov', vell, 'Petrov family', plus(10), plus(17));
  await add('dupont', vell, 'Dupont', plus(20), plus(27), { status: 'cancelled' });
  await add('removed', vell, 'Removed guest', plus(30), plus(37), { deleted_at: '2026-11-01T10:00:00Z' });
  await add('rossi', nova, 'Rossi family', plus(40), plus(47));
});
after(async () => { await stack.close(); });
const houseRow = async id => (await stack.sql('select * from houses where id = $1', [id])).rows[0];
const asOwner = (text, params) => stack.sqlAs(owner.token, text, params);
const policies = async () => (await stack.sql("select tablename, policyname, cmd, qual, with_check from pg_policies where tablename in ('houses', 'bookings') order by 1, 2")).rows;
const rls = async () => (await stack.sql("select relname, relrowsecurity from pg_class where relname in ('houses', 'bookings') order by 1")).rows;

test('008 runs on the live layout by itself, twice; it adds closed_at and changes no row and no access rule', async () => {
  const housesBefore = (await stack.sql('select * from houses order by name')).rows, staysBefore = (await stack.sql('select * from bookings order by id')).rows;
  const polBefore = await policies(), rlsBefore = await rls();
  assert.ok(!('closed_at' in housesBefore[0]), 'live has no closed_at yet');
  assert.equal(V.closingOn(housesBefore), false, 'so the site keeps "Delete this villa", with the warning about the income');
  assert.equal((await stack.sql('select public.casa_schema_version() v')).rows[0].v, 7);
  await stack.sql(SQL); await stack.sql(SQL);
  const housesAfter = (await stack.sql('select * from houses order by name')).rows;
  assert.equal(V.closingOn(housesAfter), true, 'the site switches to "Close villa"');
  assert.deepEqual(housesAfter.map(h => h.closed_at), [null, null], 'every villa is open');
  assert.deepEqual(housesAfter.map(h => { const c = Object.assign({}, h); delete c.closed_at; return c; }), housesBefore, 'nothing else changed on the villas');
  assert.deepEqual((await stack.sql('select * from bookings order by id')).rows, staysBefore, 'no stay changed');
  assert.deepEqual(await policies(), polBefore, 'row-level security rules unchanged');
  assert.deepEqual(await rls(), rlsBefore);
  assert.equal((await stack.sql('select public.casa_schema_version() v')).rows[0].v, 8);
  assert.ok(MIGRATION_FILES.indexOf('008_house_closed') === MIGRATION_FILES.indexOf('007_security_deposit') + 1, 'and it is in the list the tests run, after 007');
});

test('a villa with stays to come cannot be closed, and the refusal names them', async () => {
  await assert.rejects(asOwner('update houses set closed_at = now() where id = $1', [vell]), e => {
    assert.equal(e.code, '23514');
    assert.equal(e.message, 'this villa still has stays to come: Petrov family (' + plus(10) + ' to ' + plus(17) + '). Cancel them or move them to another villa first.', 'not the cancelled one, not the removed one, not the past one');
    return true;
  });
  assert.equal((await houseRow(vell)).closed_at, null);
});

test('a viewer cannot close a villa: access is decided as before', async () => {
  await stack.sql("update bookings set status = 'cancelled' where id = $1", [ids.rossi]);
  const r = await stack.sqlAs(viewer.token, 'update houses set closed_at = now() where id = $1', [nova]);
  assert.equal(r.rowCount, 0);
  assert.equal((await houseRow(nova)).closed_at, null);
  await stack.sql("update bookings set status = 'confirmed' where id = $1", [ids.rossi]);
});

test('once its stays to come are cancelled it closes; its past stays and payments are all kept', async () => {
  await asOwner("update bookings set status = 'cancelled' where id = $1", [ids.petrov]);
  const r = await asOwner('update houses set closed_at = now() where id = $1 returning closed_at', [vell]);
  assert.equal(r.rowCount, 1); assert.ok(r.rows[0].closed_at);
  const weber = (await stack.sql('select * from bookings where id = $1', [ids.weber])).rows[0];
  assert.deepEqual([weber.house_id, Number(weber.rent_cents), weber.payments[0].amount, weber.deleted_at], [vell, 950000, 950000, null]);
  assert.equal((await stack.sql('select count(*)::int n from bookings where house_id = $1', [vell])).rows[0].n, 4, 'every stay is still there');
});

test('nothing new can be booked into a closed villa, and no stay moved into it; its old stays can still be changed', async () => {
  await assert.rejects(asOwner("insert into bookings (workspace_id, house_id, guest_name, arrival, departure) values ($1, $2, 'New guest', $3, $4)", [ws, vell, plus(60), plus(67)]),
    e => e.code === '23514' && /^this villa is closed\. Reopen it in Settings, Villas, to book it again\.$/.test(e.message));
  await assert.rejects(asOwner('update bookings set house_id = $1 where id = $2', [vell, ids.rossi]), /this villa is closed/);
  assert.equal((await stack.sql('select house_id from bookings where id = $1', [ids.rossi])).rows[0].house_id, nova);
  // a late payment on an old stay, its notes, removing it and putting it back
  const pays = JSON.stringify([{ id: 'p1', label: 'Balance', amount: 950000, received: '2025-07-20' }, { id: 'p2', label: 'Extras', amount: 30000, received: T }]);
  assert.equal((await asOwner("update bookings set payments = $1, notes = 'Paid the extras late' where id = $2", [pays, ids.weber])).rowCount, 1);
  assert.equal((await asOwner('update bookings set deleted_at = now() where id = $1', [ids.weber])).rowCount, 1);
  assert.equal((await asOwner('update bookings set deleted_at = null where id = $1', [ids.weber])).rowCount, 1);
  // a stay can be moved out of a closed villa
  assert.equal((await asOwner('update bookings set house_id = $1 where id = $2', [nova, ids.dupont])).rowCount, 1);
});

// Round 2 (checker B): a closed villa could be given a stay to come again through an old stay already in it.
test('a closed villa gets no stay to come through an old stay: not un-cancelled, not put back, not moved on; past edits still work', async () => {
  const row = async id => (await stack.sql('select status, deleted_at, arrival::text a, departure::text d, notes from bookings where id = $1', [id])).rows[0];
  const refused = e => e.code === '23514' && /^this villa is closed, so it takes no stay to come\. Reopen it in Settings, Villas, to book it again\.$/.test(e.message);
  // Petrov's stay to come was cancelled to close the villa; Removed guest's stay to come was removed
  await assert.rejects(asOwner("update bookings set status = 'confirmed' where id = $1", [ids.petrov]), refused, 'a cancelled stay to come set back to Confirmed');
  await assert.rejects(asOwner("update bookings set status = 'option' where id = $1", [ids.petrov]), refused, 'or to Option');
  await assert.rejects(asOwner('update bookings set deleted_at = null where id = $1', [ids.removed]), refused, 'a removed stay to come put back');
  await assert.rejects(asOwner('update bookings set arrival = $2, departure = $3 where id = $1', [ids.weber, plus(5), plus(12)]), refused, 'a past stay moved on to dates ahead');
  assert.deepEqual([(await row(ids.petrov)).status, !!(await row(ids.removed)).deleted_at, (await row(ids.weber)).a], ['cancelled', true, '2025-08-01'], 'nothing changed');
  // what still works: the form saving an old stay as it is, its dates moved within the past, its status, a cancelled
  // stay's own details while it stays cancelled
  assert.equal((await asOwner("update bookings set house_id = $2, status = 'confirmed', arrival = '2025-08-01', departure = '2025-08-08', source = 'manual' where id = $1", [ids.weber, vell])).rowCount, 1);
  assert.equal((await asOwner("update bookings set departure = '2025-08-09', status = 'completed' where id = $1", [ids.weber])).rowCount, 1);
  assert.equal((await asOwner("update bookings set arrival = $2, departure = $3, notes = 'Asked for a refund' where id = $1", [ids.petrov, plus(11), plus(18)])).rowCount, 1);
  assert.deepEqual(await row(ids.weber), { status: 'completed', deleted_at: null, a: '2025-08-01', d: '2025-08-09', notes: 'Paid the extras late' });
  assert.equal((await asOwner("update bookings set departure = '2025-08-08', status = 'confirmed' where id = $1", [ids.weber])).rowCount, 1);
  // the dashboard is not stopped (James can still put things right by hand)
  assert.equal((await stack.sql('update bookings set deleted_at = null where id = $1', [ids.removed])).rowCount, 1);
  await stack.sql('update bookings set deleted_at = $2 where id = $1', [ids.removed, '2026-11-01T10:00:00Z']);
});

test('a villa with a history cannot be deleted through the app, it is closed instead; an empty villa can still be deleted', async () => {
  const history = /^this villa has a history \(stays, expenses, jobs or notes\), so it is closed instead of deleted: its past stays in your totals\.$/;
  await assert.rejects(asOwner('delete from houses where id = $1', [vell]), e => e.code === '23514' && history.test(e.message));
  await assert.rejects(asOwner('delete from houses where id = $1', [nova]), e => history.test(e.message), 'an open villa with stays too');
  const villa = async name => (await stack.sql('insert into houses (workspace_id, name, short_name, sort_order) values ($1, $2, $2, 9) returning id', [ws, name])).rows[0].id;
  const empty = await villa('Added by mistake');
  assert.equal((await asOwner('delete from houses where id = $1', [empty])).rowCount, 1, 'no record at all: it can go');
  // one record of any kind, removed or cancelled ones included, is a history
  const kinds = {
    'a cancelled stay': id => stack.sql("insert into bookings (workspace_id, house_id, guest_name, arrival, departure, status) values ($1, $2, 'X', '2026-01-01', '2026-01-05', 'cancelled')", [ws, id]),
    'a removed stay': id => stack.sql("insert into bookings (workspace_id, house_id, guest_name, arrival, departure, deleted_at) values ($1, $2, 'X', '2026-01-01', '2026-01-05', now())", [ws, id]),
    'money with no stay': id => stack.sql("insert into bookings (workspace_id, house_id, guest_name, arrival, departure, source, payments) values ($1, $2, 'Payment received', '2026-01-01', '2026-01-02', 'income', '[]')", [ws, id]),
    'a removed expense': id => stack.sql("insert into expenses (workspace_id, house_id, category, gross_cents, date, description, deleted_at) values ($1, $2, 'pool', 1000, '2026-01-01', 'Pool', now())", [ws, id]),
    'a job': id => stack.sql("insert into tasks (workspace_id, house_id, title) values ($1, $2, 'Fix the gate')", [ws, id])
  };
  for (const [what, add] of Object.entries(kinds)) {
    const id = await villa('With ' + what); await add(id);
    await assert.rejects(asOwner('delete from houses where id = $1', [id]), e => history.test(e.message), what);
    assert.equal((await stack.sql('select count(*)::int n from houses where id = $1', [id])).rows[0].n, 1, what + ': still there');
    await stack.sql('delete from houses where id = $1', [id]);   // the dashboard is not stopped
  }
  assert.equal((await stack.sqlAs(viewer.token, 'delete from houses where id = $1', [vell])).rowCount, 0, 'and a viewer deletes nothing, as before');
});

test('a closed villa can be reopened, and then booked again', async () => {
  assert.equal((await asOwner('update houses set closed_at = null where id = $1', [vell])).rowCount, 1);
  assert.equal((await asOwner("insert into bookings (workspace_id, house_id, guest_name, arrival, departure) values ($1, $2, 'New guest', $3, $4)", [ws, vell, plus(60), plus(67)])).rowCount, 1);
  // and with that stay to come it cannot be closed again
  await assert.rejects(asOwner('update houses set closed_at = now() where id = $1', [vell]), /still has stays to come: New guest/);
});

test('with every migration: a closed villa stays in the totals, and the assistant is told it is closed', async () => {
  const full = await startStack({ name: 'close008full' });
  try {
    const f = await seed(full);
    const totals = () => full.rpc(f.owner.token, 'get_totals', { p_workspace: f.ws, p_from: '2026-01-01', p_to: '2026-12-31', p_group: 'villa' });
    const before = await totals();
    // the owner closes Can Roca once its stays to come are cancelled (the dashboard is not stopped by the guard)
    await full.sql("update houses set closed_at = now() where id = $1", [f.villa.roca]);
    assert.deepEqual(await totals(), before, 'the totals of 2026 are exactly as before: Can Roca\'s income is still in them');
    const roca = (await totals()).groups.find(g => g.key === f.villa.roca);
    assert.ok(roca && roca.label === 'Can Roca' && roca.booked_cents > 0 && roca.received_cents > 0, 'Can Roca keeps its own line, with its income: ' + JSON.stringify(roca));
    const pre = await full.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' });
    assert.deepEqual(pre.villas.map(v => [v.name, v.closed]), [['Can Roca', true], ['Villa Sol', false], ['Casa Blanca', false]]);
    // 008 run once more after 060 (James may run it late): the schema number stays, the guards stay; once the notes of
    // 030 exist, a villa whose only record is a note has a history too
    await full.sql(SQL);
    assert.equal((await full.sql('select public.casa_schema_version() v')).rows[0].v, 61, 'the number of the last migration (061)');
    const noted = (await full.sql("insert into houses (workspace_id, name, short_name, sort_order) values ($1, 'Noted villa', 'Noted', 9) returning id", [f.ws])).rows[0].id;
    await full.sql("insert into notes (workspace_id, house_id, kind, body) values ($1, $2, 'note', 'Gate code 1234')", [f.ws, noted]);
    await assert.rejects(full.sqlAs(f.owner.token, 'delete from houses where id = $1', [noted]), e => /^this villa has a history/.test(e.message));
    await full.sql('delete from notes where house_id = $1', [noted]);
    assert.equal((await full.sqlAs(f.owner.token, 'delete from houses where id = $1', [noted])).rowCount, 1, 'with nothing at all it can go');
  } finally { await full.close(); }
});
