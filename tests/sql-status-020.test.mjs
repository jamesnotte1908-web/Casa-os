// Migration 020 (one booking status) against the four findings of the independent review of 29 November 2026:
//   1. after 020, "Undo this" on an old-chat status card did not put the status back;
//   2. the preview was two queries, and the Supabase SQL editor shows only the last one;
//   3. the backfill brought a CANCELLED stay back to confirmed when it still carried an older Operations label;
//   4. the backfill also changed removed bookings, which the preview left out.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startStack, BASELINE, migrations } from './stack/mini.mjs';
import { bootApp, HOUSE, WS, card } from './helpers/app.mjs';

const file = f => readFileSync(new URL('../sql/' + f, import.meta.url), 'utf8');
const PREVIEW = file('preview/020_status_preview.sql'), M020 = file('migrations/020_status.sql');
const INCOME = "select coalesce(sum(rent_cents), 0)::int c from bookings where workspace_id = $1 and deleted_at is null and not coalesce(friend, false) and status in ('confirmed', 'in_stay', 'completed')";

let stack, ws, house, owner, ids, before020, preview;
before(async () => {
  stack = await startStack({ name: 'status020', sql: BASELINE.concat(migrations('010_helpers')) });
  owner = await stack.createUser({ email: 'owner@test' });
  ws = (await stack.sql('insert into workspaces (name, owner_id) values ($1,$2) returning id', ['Ibiza villas', owner.id])).rows[0].id;
  await stack.sql("insert into members (workspace_id, email, role, user_id) values ($1,'owner@test','owner',$2)", [ws, owner.id]);
  house = (await stack.sql("insert into houses (workspace_id, name, short_name) values ($1,'Villa Sol','Sol') returning id", [ws])).rows[0].id;
  const add = async (guest, status, ops, rent, extra) => (await stack.sql(
    'insert into bookings (workspace_id, house_id, status, ops_status, guest_name, arrival, departure, rent_cents, friend, deleted_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id',
    [ws, house, status, ops, guest, (extra && extra.arrival) || '2027-06-12', (extra && extra.departure) || '2027-06-19', rent, !!(extra && extra.friend), extra && extra.removed ? '2026-11-01T10:00:00Z' : null])).rows[0].id;
  ids = {
    victoria: await add('Victoria', 'option', 'checked_in', 400000, { arrival: '2026-12-10', departure: '2026-12-17' }), // the one row live has
    plain: await add('No label', 'option', null, 300000),
    smith: await add('Smith, cancelled after a deposit label', 'cancelled', 'deposit_paid', 900000),   // finding 3
    jones: await add('Jones, same nights', 'confirmed', null, 1000000),
    cancelledLabel: await add('Cancelled in Operations', 'confirmed', 'cancelled', 600000),
    removed: await add('Removed while checked in', 'option', 'checked_in', 400000, { removed: true, arrival: '2027-07-01', departure: '2027-07-08' }), // finding 4
    removedCancelled: await add('Removed and cancelled', 'cancelled', 'confirmed', 100000, { removed: true }),
    friend: await add('Friends', 'option', 'confirmed', 0, { friend: true, arrival: '2027-08-01', departure: '2027-08-05' }),
    inquiry: await add('Back to inquiry', 'confirmed', 'inquiry', 200000, { arrival: '2027-09-01', departure: '2027-09-05' })
  };
  before020 = new Map((await stack.sql('select id, status from bookings')).rows.map(r => [r.id, r.status]));
  before020.income = (await stack.sql(INCOME, [ws])).rows[0].c;
  preview = await stack.sql(PREVIEW);   // run BEFORE the migration, as James will
  await stack.sql(M020);
});
after(async () => { await stack.close(); });
const row = async id => (await stack.sql('select status, ops_status, checked_in_at, checked_out_at, deleted_at from bookings where id = $1', [id])).rows[0];

test('the preview is ONE query with ONE result that a person can read on a phone', () => {
  const statements = PREVIEW.replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  assert.equal(statements.length, 1, 'the Supabase SQL editor shows only the last result of several');
  assert.match(statements[0], /^with /i); assert.doesNotMatch(statements[0], /\b(insert|update|delete|alter|create|drop)\b/i, 'it reads, it never writes');
  assert.deepEqual(preview.fields.map(f => f.name), ['what migration 020 will change'], 'one column of plain lines');
});

test('a cancelled stay stays cancelled, whatever old label it still carries', async () => {
  assert.equal((await row(ids.smith)).status, 'cancelled', 'Smith was cancelled after the "deposit paid" label: the cancellation is the last word');
  assert.equal((await row(ids.smith)).checked_in_at, null);
  assert.equal((await row(ids.removedCancelled)).status, 'cancelled');
  assert.equal((await row(ids.jones)).status, 'confirmed');
  assert.equal((await stack.sql("select count(*)::int n from bookings where workspace_id = $1 and deleted_at is null and status in ('confirmed','in_stay','completed') and arrival = '2027-06-12'", [ws])).rows[0].n, 1, 'no second confirmed stay on the same nights');
});

test('the preview lists exactly the bookings the migration changes, removed ones included and marked', async () => {
  const lines = preview.rows.map(r => r['what migration 020 will change']);
  const after020 = new Map((await stack.sql('select id, status, guest_name, deleted_at from bookings')).rows.map(r => [r.id, r]));
  const changed = [...after020.values()].filter(r => r.status !== before020.get(r.id));
  assert.deepEqual(changed.map(r => r.guest_name).sort(), ['Back to inquiry', 'Cancelled in Operations', 'Friends', 'Removed while checked in', 'Victoria']);
  const listed = lines.filter(l => l.startsWith('   '));
  assert.equal(listed.length, changed.length, 'one line per changed booking:\n' + lines.join('\n'));
  for (const r of changed) {
    const l = listed.find(x => x.includes(r.guest_name)); assert.ok(l, 'no line for ' + r.guest_name);
    assert.ok(l.includes(before020.get(r.id) + ' -> ' + r.status), l);
    assert.equal(/\| removed/.test(l), !!r.deleted_at, l);
  }
  assert.match(listed.find(x => x.includes('Victoria')), /Victoria \| Villa Sol \| 10 Dec 2026 to 17 Dec 2026 \| rent 4,000\.00 \| option -> confirmed \(label in Operations: checked_in\)$/);
  assert.ok(!lines.some(l => /Smith/.test(l)), 'a stay that stays cancelled is not listed');
});

test('the income line of the preview is what the accounts show before and after', async () => {
  const head = preview.rows[0]['what migration 020 will change'];
  const incomeAfter = (await stack.sql(INCOME, [ws])).rows[0].c;
  // before: Jones 10,000 + Cancelled-in-Operations 6,000 + Back-to-inquiry 2,000. After: Jones 10,000 + Victoria 4,000.
  assert.deepEqual([before020.income, incomeAfter], [1800000, 1400000]);
  assert.equal(head, 'Ibiza villas: income booked 18,000.00 -> 14,000.00 EUR. 5 bookings change:');
});

test('running the migration a second time changes nothing', async () => {
  const snap = async () => JSON.stringify((await stack.sql('select id, status, ops_status, checked_in_at, checked_out_at from bookings order by id')).rows);
  const a = await snap(); await stack.sql(M020); assert.equal(await snap(), a);
  assert.deepEqual((await stack.sql(PREVIEW)).rows.map(r => r['what migration 020 will change']), ['Ibiza villas: income booked 14,000.00 -> 14,000.00 EUR. No booking changes.'], 'and the preview then says so');
});

test('after 020, undoing an old-chat status card puts the status and the check-in facts back', async () => {
  // exactly the two writes site/chat.js sends, as the signed-in owner
  const was = await row(ids.plain); // option, no label
  assert.deepEqual([was.status, was.ops_status, was.checked_in_at], ['option', null, null]);
  await stack.sqlAs(owner.token, "update bookings set ops_status = 'checked_in' where id = $1", [ids.plain]);                    // Confirm on the card
  const mid = await row(ids.plain);
  assert.equal(mid.status, 'confirmed'); assert.ok(mid.checked_in_at, 'the label set the real status and the fact');
  assert.equal((await stack.sql(INCOME, [ws])).rows[0].c, 1700000, 'and its rent counts');
  // "Undo this" as it was (label only): nothing came back. This is the finding.
  await stack.sqlAs(owner.token, 'update bookings set ops_status = null where id = $1', [ids.plain]);
  assert.equal((await row(ids.plain)).status, 'confirmed', 'the old undo left the stay confirmed');
  // "Undo this" as it is now: the label AND what the card had changed
  await stack.sqlAs(owner.token, "update bookings set ops_status = 'checked_in' where id = $1", [ids.plain]);
  await stack.sqlAs(owner.token, 'update bookings set ops_status = $2, status = $3, checked_in_at = $4, checked_out_at = $5 where id = $1', [ids.plain, null, 'option', null, null]);
  const back = await row(ids.plain);
  assert.deepEqual([back.status, back.ops_status, back.checked_in_at, back.checked_out_at], ['option', null, null, null]);
  assert.equal((await stack.sql(INCOME, [ws])).rows[0].c, 1400000, 'income is as before the card');
  // a cancellation by mistake comes back too
  await stack.sqlAs(owner.token, "update bookings set ops_status = 'cancelled' where id = $1", [ids.jones]);
  assert.equal((await row(ids.jones)).status, 'cancelled');
  await stack.sqlAs(owner.token, 'update bookings set ops_status = $2, status = $3, checked_in_at = $4, checked_out_at = $5 where id = $1', [ids.jones, null, 'confirmed', null, null]);
  assert.equal((await row(ids.jones)).status, 'confirmed');
});

// ---- the old chat screen sends exactly those writes ----
// One app, two stays: b1 as a row looks once 020 is in (it has the check-in columns), b2 as rows look today.
const booking = (id, guest, extra) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'option', ops_status: null, friend: false, agency_id: null, arrival: '2027-06-12', departure: '2027-06-19', rent_cents: 700000,
  commission_bps: 0, commission_cents: 0, payments: [], extras: [], source: 'chat', deleted_at: null }, extra || {});
let target = 'b1';
const app = await bootApp({ tables: { bookings: [booking('b1', 'Smith', { checked_in_at: null, checked_out_at: null }), booking('b2', 'Lopez', { arrival: '2027-07-01', departure: '2027-07-08' })] },
  intake: () => card('set_status', { booking_id: target, ops_status: 'checked_in' }, (target === 'b1' ? 'Smith' : 'Lopez') + ' → Checked in') });
after(() => app.close());
const bookingWrites = () => app.log.writes.filter(w => w.table === 'bookings');
async function confirmThenUndo(id, guest) {
  target = id;
  const start = bookingWrites().length;
  await app.send('The ' + guest + ' party has checked in');
  const c = await app.until(() => app.cards().find(x => new RegExp(guest).test(x.textContent) && app.cardButton(x, /^Confirm status$/)), 'the status card for ' + guest);
  app.click(app.cardButton(c, /^Confirm status$/));
  await app.until(() => bookingWrites().length === start + 1, 'the confirm write');
  app.click(await app.until(() => app.$$('button').filter(b => /^Undo this$/.test((b.textContent || '').trim())).pop(), 'Undo'));
  await app.until(() => bookingWrites().length === start + 2, 'the undo write');
  return bookingWrites().slice(start).map(w => [w.id, w.patch]);
}

test('old chat, after 020: Undo writes back the status and the facts the card changed', async () => {
  const w = await confirmThenUndo('b1', 'Smith');
  assert.deepEqual(w[0], ['b1', { ops_status: 'checked_in' }]);
  assert.deepEqual(w[1], ['b1', { ops_status: null, status: 'option', checked_in_at: null, checked_out_at: null }]);
});

test('old chat, before 020: Undo writes the label only, as it always did', async () => {
  const w = await confirmThenUndo('b2', 'Lopez'); // this row has no check-in columns yet
  assert.deepEqual(w, [['b2', { ops_status: 'checked_in' }], ['b2', { ops_status: null }]]);
});
