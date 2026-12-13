// sql/migrate-all.sql is what James pastes ONCE into the Supabase SQL Editor from his phone, instead of nine files.
// The editor sends a pasted file as one query, so Postgres runs it as one transaction. This test proves, on a database
// laid out like live today (the observed schema plus 005 and 007, which ran on 3 December 2026), with records in it:
//   * the file is exactly the migrations 008 to 060, copied by tools/sql-bundle.mjs (one source, CLAUDE.md rule 8),
//   * sent as ONE query it gives the same database as the nine files run one at a time, ends on version 60 and says so,
//   * it can be run a second time and changes nothing,
//   * when anything in it fails, nothing at all has changed (no half-run migrations on live).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startStack, BASELINE, MIGRATION_FILES, migrations } from './stack/mini.mjs';
import { build, BUNDLED } from '../tools/sql-bundle.mjs';

const BUNDLE = readFileSync(new URL('../sql/migrate-all.sql', import.meta.url), 'utf8');
const CHECK2 = readFileSync(new URL('../sql/check-2.sql', import.meta.url), 'utf8');
const sqlText = f => readFileSync(new URL('../sql/migrations/' + f + '.sql', import.meta.url), 'utf8');
const LIVE_TODAY = BASELINE.concat(migrations('007_security_deposit'));
let one, each, broken;

async function seed(stack) {
  const owner = await stack.createUser({ email: 'owner@test' }), viewer = await stack.createUser({ email: 'viewer@test' });
  const ws = (await stack.sql('insert into workspaces (name, owner_id) values ($1,$2) returning id', ['W', owner.id])).rows[0].id;
  await stack.sql("insert into members (workspace_id, email, role, user_id) values ($1,'owner@test','owner',$2), ($1,'viewer@test','viewer',$3)", [ws, owner.id, viewer.id]);
  const house = (await stack.sql("insert into houses (workspace_id, name, short_name) values ($1,'Villa Sol','Sol') returning id", [ws])).rows[0].id;
  await stack.sql("insert into house_default_tasks (workspace_id, house_id, phase, title, sort_order) values ($1,$2,'checkin','Clean house',1)", [ws, house]);
  const stays = [['Cancelled in Operations', 'confirmed', 'cancelled'], ['Deposit paid', 'option', 'deposit_paid'], ['Inquiry', 'confirmed', 'inquiry'],
    ['Tentative', 'confirmed', 'tentative'], ['Checked in', 'option', 'checked_in'], ['No label', 'option', null], ['Plain confirmed', 'confirmed', null]];
  for (const [i, [guest, status, ops]] of stays.entries()) {
    await stack.sql("insert into bookings (workspace_id, house_id, status, ops_status, guest_name, arrival, departure, rent_cents, check_in_time, check_out_time) values ($1,$2,$3,$4,$5,$6,$7,$8,'16:00','11:00')",
      [ws, house, status, ops, guest, '2026-0' + (i + 2) + '-01', '2026-0' + (i + 2) + '-08', 500000 + i * 1000]);
  }
  await stack.sql("insert into agencies (workspace_id, name, commission_bps, contact_email) values ($1,'Ibiza Homes',1500,'desk@agency.test')", [ws]);
  await stack.sql("insert into guests (workspace_id, name, phone) values ($1,'Anna Ricci','+34 600 000 001')", [ws]);
  await stack.sql(`insert into facts (workspace_id, label, value, active) values ($1,'Bob — gardener','{"people_name":"Bob","people_role":"gardener","people_phone":"+34 600 000 002"}',true)`, [ws]);
  await stack.sql("insert into expenses (workspace_id, house_id, category, gross_cents, date, description) values ($1,$2,'pool',12000,'2026-03-02','Pool')", [ws, house]);
  return { owner, viewer, ws, house };
}

// everything a migration can make or change, without ids (they differ from one database to the other)
const shape = async s => (await s.sql(`select
  (select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', ',' order by p.proname, pg_get_function_identity_arguments(p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public') as functions,
  (select string_agg(table_name || '.' || column_name || ':' || data_type, ',' order by table_name, column_name) from information_schema.columns where table_schema = 'public') as columns,
  (select string_agg(c.relname || '.' || t.tgname, ',' order by c.relname, t.tgname) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal) as triggers,
  (select string_agg(tablename || '.' || policyname || ':' || cmd || ':' || permissive, ',' order by tablename, policyname) from pg_policies where schemaname = 'public') as policies,
  (select string_agg(table_name || ':' || grantee || ':' || privilege_type, ',' order by table_name, grantee, privilege_type) from information_schema.role_table_grants where table_schema = 'public') as grants`)).rows[0];
const records = async s => (await s.sql(`select
  (select jsonb_agg(jsonb_build_object('g', guest_name, 's', status, 'ops', ops_status, 'in', checked_in_at, 'out', checked_out_at) order by guest_name) from bookings) as bookings,
  (select jsonb_agg(jsonb_build_object('n', name, 'k', kind, 'r', role, 'p', phone, 'e', email) order by name) from contacts) as contacts,
  (select count(*)::int from notes) as notes, (select count(*)::int from expenses) as expenses`)).rows[0];
// the same, with only the columns live has today (for the database the failed run must leave untouched)
const recordsNow = async s => (await s.sql(`select
  (select jsonb_agg(jsonb_build_object('g', guest_name, 's', status, 'ops', ops_status) order by guest_name) from bookings) as bookings,
  (select count(*)::int from expenses) as expenses, (select count(*)::int from facts) as facts, (select count(*)::int from guests) as guests`)).rows[0];
const version = async s => { try { return (await s.sql('select public.casa_schema_version() v')).rows[0].v; } catch (e) { return 0; } };

before(async () => {
  [one, each, broken] = await Promise.all(['bundle_one', 'bundle_each', 'bundle_broken'].map(name => startStack({ name, sql: LIVE_TODAY })));
  for (const s of [one, each, broken]) s.f = await seed(s);
});
after(async () => { await Promise.all([one, each, broken].map(s => s && s.close())); });

test('the file is the migrations after 007, in order, copied by tools/sql-bundle.mjs (run npm run sql:bundle after changing one)', () => {
  // The file is what ran on live on 13 December 2026 (008 to 060). Later migrations are run on their own, one file each.
  assert.deepEqual(BUNDLED, MIGRATION_FILES.filter(f => f > '007_security_deposit' && f <= '060_access'), 'every migration from 008 to 060, in the order of the test stack');
  assert.equal(BUNDLE, build(), 'sql/migrate-all.sql differs from the migrations: run npm run sql:bundle');
  assert.doesNotMatch(BUNDLE, /^\s*(begin|commit|rollback|start transaction)\s*;/im, 'a transaction statement inside would break the all-or-nothing run');
});

test('on the layout of live today, sent as ONE query: the same database as the nine files one at a time, version 60, one result that says so', async () => {
  assert.equal(await version(one), 7);
  const r = await one.sql(BUNDLE);
  const last = Array.isArray(r) ? r[r.length - 1] : r;
  assert.deepEqual(last.rows, [{ casa_os_result: 'Done. Casa OS database version 60' }], 'the editor shows only the last result: it must say it worked');
  for (const f of BUNDLED) await each.sql(sqlText(f));
  assert.equal(await version(one), 60);
  assert.deepEqual(await shape(one), await shape(each), 'tables, columns, functions, triggers, rules or grants differ from running the files one by one');
  assert.deepEqual(await records(one), await records(each), 'records differ from running the files one by one');
  assert.equal(JSON.parse((await one.sql(CHECK2)).rows[0].casa_os_check_2).villa_close_008, 1, 'sql/check-2.sql reports 008 in');
  const rec = await records(one);
  assert.equal(rec.bookings.find(b => b.g === 'Cancelled in Operations').s, 'cancelled', '020 ran');
  assert.ok(rec.contacts.some(c => c.n === 'Bob' && c.r === 'gardener'), '030 carried the gardener');
});

test('after the file: the owner writes, someone who may only look reads and cannot write, totals come from the database', async () => {
  const { owner, viewer, ws, house } = one.f;
  const b = (await one.sqlAs(owner.token, "insert into bookings (workspace_id, house_id, status, guest_name, arrival, departure, rent_cents, payments, source) values ($1,$2,'confirmed','New guest','2027-06-01','2027-06-08',500000,'[]','manual') returning id", [ws, house])).rows[0].id;
  assert.equal((await one.sqlAs(owner.token, "update bookings set payments = $2 where id = $1", [b, JSON.stringify([{ id: 'p1', label: 'Deposit', amount: 100000, received: '2027-05-01' }])])).rowCount, 1);
  assert.equal((await one.sqlAs(owner.token, "insert into expenses (workspace_id, house_id, category, gross_cents, date, description) values ($1,$2,'pool',12000,'2027-05-02','Pool')", [ws, house])).rowCount, 1);
  assert.ok((await one.sqlAs(viewer.token, 'select id from bookings where workspace_id = $1', [ws])).rowCount >= 1);
  const tried = await one.sqlAs(viewer.token, "insert into expenses (workspace_id, gross_cents, date) values ($1, 100, '2027-05-03')", [ws]).then(() => 'ALLOWED', e => (/row-level security|permission denied/.test(e.message) ? 'refused' : 'error: ' + e.message));
  assert.equal(tried, 'refused');
  const t = await one.rpc(owner.token, 'get_totals', { p_workspace: ws, p_from: '2026-01-01', p_to: '2027-12-31', p_house: null, p_group: 'none' });
  assert.ok(t.totals.booked_cents >= 500000);
});

test('run a second time: nothing changes and it still says version 60', async () => {
  const wasShape = await shape(one), wasRecords = await records(one);
  const r = await one.sql(BUNDLE);
  const last = Array.isArray(r) ? r[r.length - 1] : r;
  assert.deepEqual(last.rows, [{ casa_os_result: 'Done. Casa OS database version 60' }]);
  assert.deepEqual(await shape(one), wasShape);
  assert.deepEqual(await records(one), wasRecords);
});

test('when anything in it fails, nothing at all has changed: still version 7, no new column, table or function', async () => {
  const wasShape = await shape(broken), wasRecords = await recordsNow(broken);
  const failing = BUNDLE.replace(/select 'Done\. Casa OS database version '[^;]*;/, 'select 1 / 0;');
  assert.notEqual(failing, BUNDLE);
  await assert.rejects(() => broken.sql(failing), /division by zero/);
  assert.equal(await version(broken), 7);
  assert.deepEqual(await shape(broken), wasShape, 'part of the file stayed in although it failed');
  assert.deepEqual(await recordsNow(broken), wasRecords);
  assert.equal(JSON.parse((await broken.sql(CHECK2)).rows[0].casa_os_check_2).villa_close_008, 0);
});
