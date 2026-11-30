// The order James will follow on live: one migration at a time, with the app in use in between (the site and the Worker
// are already deployed and decide by the schema number what they may use). After EVERY step:
//   * the same file can be run a second time and changes nothing that matters ("safe to re-run"),
//   * the schema number is the number of that file and never goes down,
//   * the forms' writes still work for the signed-in owner and are still refused for someone who may only look
//     (this is what the missing grants broke after 030, and nothing here could see it then).
// Also: a file run before the ones it needs fails as a whole and leaves nothing half-made.
// (The independent review of 29 November 2026 never reached this area; this test stands in for it.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startStack, BASELINE, MIGRATION_FILES } from './stack/mini.mjs';

const sqlText = f => readFileSync(new URL('../sql/migrations/' + f + '.sql', import.meta.url), 'utf8');
const NUMBER = f => Number(f.slice(0, 3));
let stack, ws, house, owner, viewer, n = 0;
before(async () => {
  stack = await startStack({ name: 'order', sql: BASELINE });
  owner = await stack.createUser({ email: 'owner@test' }); viewer = await stack.createUser({ email: 'viewer@test' });
  ws = (await stack.sql('insert into workspaces (name, owner_id) values ($1,$2) returning id', ['W', owner.id])).rows[0].id;
  await stack.sql("insert into members (workspace_id, email, role, user_id) values ($1,'owner@test','owner',$2), ($1,'viewer@test','viewer',$3)", [ws, owner.id, viewer.id]);
  house = (await stack.sql("insert into houses (workspace_id, name, short_name) values ($1,'Villa Sol','Sol') returning id", [ws])).rows[0].id;
  await stack.sql("insert into house_default_tasks (workspace_id, house_id, phase, title, sort_order) values ($1,$2,'checkin','Clean house',1)", [ws, house]);
  await stack.sql("insert into bookings (workspace_id, house_id, status, ops_status, guest_name, arrival, departure, rent_cents) values ($1,$2,'option','checked_in','Victoria','2026-12-10','2026-12-17',400000)", [ws, house]);
  await stack.sql(`insert into facts (workspace_id, label, value, active) values ($1,'Bob — gardener','{"people_name":"Bob","people_role":"gardener"}',true)`, [ws]);
});
after(async () => { await stack.close(); });

// what the forms and the old chat write, exactly as the browser sends it: as the signed-in person, through the table rules
async function useTheApp(step) {
  n += 1; const tag = step + '-' + n;
  const as = (who, q, p) => stack.sqlAs(who.token, q, p);
  const b = (await as(owner, "insert into bookings (workspace_id, house_id, status, guest_name, arrival, departure, rent_cents, payments, source) values ($1,$2,'confirmed',$3,'2027-06-01','2027-06-08',500000,'[]','manual') returning id", [ws, house, 'Guest ' + tag])).rows[0].id;
  assert.equal((await as(owner, "update bookings set ops_status = 'deposit_paid' where id = $1", [b])).rowCount, 1, tag + ': Operations picker');
  assert.equal((await as(owner, 'update bookings set payments = $2 where id = $1', [b, JSON.stringify([{ id: 'p-' + tag, label: 'Deposit', amount: 100000, received: '2026-11-29' }])])).rowCount, 1, tag + ': a payment line');
  assert.equal((await as(owner, "insert into expenses (workspace_id, house_id, category, gross_cents, date, description) values ($1,$2,'pool',12000,'2026-11-29','Pool')", [ws, house])).rowCount, 1, tag + ': an expense');
  const a = (await as(owner, 'insert into agencies (workspace_id, name, commission_bps) values ($1,$2,1200) returning id', [ws, 'Agency ' + tag])).rows[0].id;
  assert.equal((await as(owner, 'update agencies set commission_bps = 1500 where id = $1', [a])).rowCount, 1);
  const g = (await as(owner, "insert into guests (workspace_id, name, phone, preferences) values ($1,$2,'+34 600','[]') returning id", [ws, 'Person ' + tag])).rows[0].id;
  assert.equal((await as(owner, "update guests set email = 'p@example.com' where id = $1", [g])).rowCount, 1, tag + ': Guest profile');
  const t = (await as(owner, "insert into tasks (workspace_id, title, assignee) values ($1,$2,'Bob') returning id", [ws, 'Job ' + tag])).rows[0].id;
  assert.equal((await as(owner, "update tasks set assignee = 'Someone else', status = 'done' where id = $1", [t])).rowCount, 1, tag + ': To do');
  assert.equal((await as(owner, "insert into stay_tasks (workspace_id, booking_id, phase, title) values ($1,$2,'checkin','Welcome basket')", [ws, b])).rowCount, 1, tag + ': a prep task');
  assert.equal((await as(owner, 'delete from agencies where id = $1', [a])).rowCount, 1, tag + ': remove an agency');
  assert.equal((await as(owner, 'update bookings set deleted_at = now() where id = $1', [b])).rowCount, 1, tag + ': remove a booking');
  // someone who may only look still reads and still cannot write
  assert.ok((await as(viewer, 'select id from bookings where workspace_id = $1', [ws])).rowCount >= 1, tag + ': a viewer reads');
  const tried = await as(viewer, "insert into expenses (workspace_id, gross_cents, date) values ($1, 100, '2026-11-29')", [ws]).then(() => 'ALLOWED', e => (/row-level security|permission denied/.test(e.message) ? 'refused' : 'error: ' + e.message));
  assert.equal(tried, 'refused', tag + ': a viewer writes nothing');
}
const version = async () => { try { return (await stack.sql('select public.casa_schema_version() v')).rows[0].v; } catch (e) { return 0; } };
const shape = async () => (await stack.sql(`select (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public') as functions,
  (select count(*) from pg_tables where schemaname = 'public') as tables, (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal) as triggers,
  (select count(*) from pg_policies where schemaname = 'public') as policies`)).rows[0];

test('on the live layout of today, before any migration, the forms work', async () => { await useTheApp('live'); assert.equal(await version(), 0); });

test('a migration run before the ones it needs fails as a whole and leaves nothing behind', async () => {
  const was = await shape();
  for (const early of ['030_contacts', '040_totals', '051_assistant_read', '052_assistant_write']) {
    await assert.rejects(() => stack.sql(sqlText(early)), undefined, early + ' ran without what it needs');
    assert.deepEqual(await shape(), was, early + ' left something half-made');
  }
  assert.equal(await version(), 0);
  await useTheApp('after-failed-runs');
});

for (const f of MIGRATION_FILES) {
  test(f + ': runs, runs a second time, moves the schema number to ' + NUMBER(f) + ', and the forms keep working', async () => {
    const versionBefore = await version();
    await stack.sql(sqlText(f));
    assert.equal(await version(), Math.max(versionBefore, NUMBER(f)));
    await useTheApp(f);
    const rows = async () => JSON.stringify((await stack.sql("select (select count(*)::int from bookings) b, (select count(*)::int from expenses) e, (select count(*)::int from tasks) t, (select coalesce(sum(rent_cents), 0)::int from bookings where status in ('confirmed','in_stay','completed') and deleted_at is null) income")).rows[0]);
    const wasShape = await shape(), wasRows = await rows();
    await stack.sql(sqlText(f));                       // the same file again
    assert.deepEqual(await shape(), wasShape, 'a second run added or removed a table, function, trigger or rule');
    assert.equal(await rows(), wasRows, 'a second run changed records');
    assert.equal(await version(), Math.max(versionBefore, NUMBER(f)), 'the schema number never goes down');
    await useTheApp(f + '-again');
  });
}

test('at the end: everything is in, in the order of the files', async () => {
  assert.equal(await version(), 60);
  assert.equal((await stack.sql("select status from bookings where guest_name = 'Victoria'")).rows[0].status, 'confirmed', '020 gave the checked-in option its real status');
  assert.deepEqual((await stack.sql("select role from contacts where name = 'Bob'")).rows, [{ role: 'gardener' }], '030 carried the gardener');
  assert.ok((await stack.rpc(owner.token, 'get_totals', { p_workspace: ws, p_from: '2026-01-01', p_to: '2027-12-31', p_house: null, p_group: 'none' })).totals.booked_cents >= 400000);
});
