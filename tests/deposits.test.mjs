// Security deposits (James, 1 December 2026: "just security deposits"). A stay can say when the money held against
// damage arrived, when it went back, and how much was kept and why; the owner can see what he is holding.
// Here: the database step (migration 007) on the live layout, and the functions the screens use (site/deposits.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startStack, BASELINE, MIGRATION_FILES } from './stack/mini.mjs';
import { site } from './helpers/site.mjs';

const SQL = fs.readFileSync(new URL('../sql/migrations/007_security_deposit.sql', import.meta.url), 'utf8');
const D = await site('deposits.js');
let stack, ws, house, owner;
before(async () => {
  stack = await startStack({ name: 'deposit007', sql: BASELINE });                 // the database as it is on live today, nothing else run
  owner = await stack.createUser({ email: 'owner@casa.test', name: 'Olive Owner' });
  ws = (await stack.sql('insert into workspaces (name, owner_id) values ($1, $2) returning id', ['Villas', owner.id])).rows[0].id;
  await stack.sql("insert into members (workspace_id, email, role, user_id) values ($1, $2, 'owner', $3)", [ws, owner.email, owner.id]);
  house = (await stack.sql("insert into houses (workspace_id, name, short_name) values ($1, 'Sa Talaia Estate', 'Sa Talaia') returning id", [ws])).rows[0].id;
});
after(async () => { await stack.close(); });
const newStay = async more => (await stack.sql("insert into bookings (workspace_id, house_id, guest_name, arrival, departure, rent_cents, deposit_cents, status) values ($1, $2, 'Petrov family', '2026-12-04', '2027-01-01', 42000000, 5000000, 'confirmed') returning *", [ws, house])).rows[0];

test('migration 007 runs on the live layout by itself, twice, and changes no existing stay', async () => {
  const before = await newStay();
  assert.ok(!('deposit_received_on' in before), 'the live layout does not have the fields yet');
  assert.equal(D.depositsOn([before]), false, 'so the site keeps the deposit tools hidden');
  await stack.sql(SQL); await stack.sql(SQL);
  const after = (await stack.sql('select * from bookings where id = $1', [before.id])).rows[0];
  assert.equal(D.depositsOn([after]), true);
  assert.deepEqual([Number(after.deposit_cents), Number(after.rent_cents), after.deposit_received_on, after.deposit_received_cents, after.deposit_returned_on, Number(after.deposit_kept_cents)], [5000000, 42000000, null, null, null, 0], 'the amount agreed and the rent are as they were; the new fields are empty');
  assert.ok(MIGRATION_FILES.includes('007_security_deposit'), 'and it is in the list of database steps the tests run');
});

test('the database refuses figures that cannot be: money back that never arrived, more kept than came in', async () => {
  const b = await newStay();
  const set = sql => stack.sql('update bookings set ' + sql + ' where id = $1', [b.id]);
  await assert.rejects(set("deposit_returned_on = '2027-01-02', deposit_returned_cents = 5000000"), /bookings_deposit_order/, 'given back without having arrived');
  await set("deposit_received_on = '2026-12-01', deposit_received_cents = 5000000, deposit_method = 'transfer'");
  await assert.rejects(set("deposit_returned_on = '2027-01-02', deposit_returned_cents = 4000000, deposit_kept_cents = 2000000"), /bookings_deposit_order/, 'more than arrived');
  await assert.rejects(set("deposit_kept_cents = 100000"), /bookings_deposit_order/, 'kept before it was settled');
  await assert.rejects(set("deposit_method = 'bitcoin'"), /bookings_deposit_method/);
  await set("deposit_returned_on = '2027-01-02', deposit_returned_cents = 4880000, deposit_kept_cents = 120000, deposit_kept_note = 'Broken glass table'");
  const row = (await stack.sql('select * from bookings where id = $1', [b.id])).rows[0];
  assert.equal(D.depositOf(Object.assign({}, row, { deposit_cents: Number(row.deposit_cents), deposit_received_cents: Number(row.deposit_received_cents), deposit_returned_cents: Number(row.deposit_returned_cents), deposit_kept_cents: Number(row.deposit_kept_cents) })).state, 'kept_part');
});

test('what a stay says about its deposit, step by step', () => {
  const b = { id: 'b', deposit_cents: 5000000, arrival: '2026-12-04', departure: '2027-01-01', status: 'confirmed', deposit_received_on: null, deposit_received_cents: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0 };
  assert.equal(D.depositOf({ deposit_cents: 0, deposit_received_on: null }).state, 'none');
  assert.deepEqual([D.depositOf(b).state, D.depositOf(b).holding], ['due', 0]);
  const got = D.depositReceived(b, { on: '2026-12-01', cents: null, method: 'transfer' });
  assert.deepEqual(got.patch, { deposit_received_on: '2026-12-01', deposit_received_cents: 5000000, deposit_method: 'transfer' }, 'no amount typed: the amount agreed');
  const held = Object.assign({}, b, got.patch);
  assert.deepEqual([D.depositOf(held).state, D.depositOf(held).holding], ['held', 5000000]);
  // settled: 1,200 kept for a table, the rest goes back
  assert.match(D.depositSettled(held, { on: '2027-01-02', keptCents: 120000, note: ' ' }).error, /why something was kept/);
  assert.match(D.depositSettled(held, { on: '2027-01-02', keptCents: 6000000, note: 'x' }).error, /cannot keep more/);
  assert.match(D.depositSettled(b, { on: '2027-01-02', keptCents: 0 }).error, /no deposit being held/);
  const s = D.depositSettled(held, { on: '2027-01-02', keptCents: 120000, note: 'Broken glass table' });
  assert.deepEqual(s.patch, { deposit_returned_on: '2027-01-02', deposit_returned_cents: 4880000, deposit_kept_cents: 120000, deposit_kept_note: 'Broken glass table' });
  const done = Object.assign({}, held, s.patch);
  assert.deepEqual([D.depositOf(done).state, D.depositOf(done).holding, D.depositOf(done).back, D.depositOf(done).kept], ['kept_part', 0, 4880000, 120000]);
  assert.equal(D.depositOf(Object.assign({}, held, D.depositSettled(held, { on: '2027-01-02', keptCents: 0 }).patch)).state, 'returned');
  assert.equal(D.depositOf(Object.assign({}, held, D.depositSettled(held, { on: '2027-01-02', keptCents: 5000000, note: 'Fire damage' }).patch)).state, 'kept_all');
  // a slip of the thumb can be taken back, one step at a time
  assert.equal(D.depositOf(Object.assign({}, done, D.depositNotSettled())).state, 'held');
  assert.equal(D.depositOf(Object.assign({}, done, D.depositNotReceived())).state, 'due');
  // a deposit that arrives on a stay where none was agreed becomes the deposit of that stay
  assert.equal(D.depositReceived({ deposit_cents: 0 }, { on: '2026-12-01', cents: 2500000 }).patch.deposit_cents, 2500000);
  assert.match(D.depositReceived({ deposit_cents: 0 }, { on: '2026-12-01', cents: null }).error, /amount is missing/);
});

test('what the owner is holding, what is still to come, what must go back', () => {
  const T = '2026-12-01';
  const stay = (id, guest, a, d, dep, more) => Object.assign({ id, guest_name: guest, arrival: a, departure: d, status: 'confirmed', deposit_cents: dep, deposit_received_on: null, deposit_received_cents: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deleted_at: null, source: 'manual' }, more || {});
  const list = [
    stay('in', 'Al-Rashid family', '2026-11-22', '2026-12-06', 3000000, { deposit_received_on: '2026-11-20', deposit_received_cents: 3000000 }),          // held, in the villa
    stay('left', 'Rossi family', '2026-11-10', '2026-11-24', 2500000, { deposit_received_on: '2026-11-08', deposit_received_cents: 2500000 }),             // held, they left a week ago
    stay('soon', 'Petrov family', '2026-12-04', '2027-01-01', 5000000),                                                                                        // arrives in 3 days, nothing arrived
    stay('far', 'Sheikha Al-Thani', '2027-07-19', '2027-08-16', 7500000),                                                                                      // far away: not chased yet
    stay('done', 'The Kleins', '2026-08-28', '2026-09-11', 2500000, { deposit_received_on: '2026-08-20', deposit_received_cents: 2500000, deposit_returned_on: '2026-09-14', deposit_returned_cents: 2380000, deposit_kept_cents: 120000, deposit_kept_note: 'Table' }),
    stay('gone', 'Morgan', '2026-12-10', '2026-12-17', 2500000, { status: 'cancelled' }),
    stay('none', 'Tom and Kate', '2026-12-17', '2026-12-21', 0)
  ];
  const s = D.depositsSummary(list, T, 30);
  assert.deepEqual(s.held.map(x => x.b.id).sort(), ['in', 'left']);
  assert.equal(s.heldCents, 5500000);
  assert.deepEqual(s.toCome.map(x => x.b.id), ['soon'], 'only the stay that arrives soon; a cancelled stay and one next summer are not chased');
  assert.equal(s.toComeCents, 5000000);
  assert.deepEqual(s.toGive.map(x => x.b.id), ['left'], 'the guests have left and the money is still here');
  assert.equal(s.kept('2026-01-01', '2026-12-31'), 120000);
  assert.equal(s.kept('2026-12-01', '2026-12-31'), 0);
});
