// A closed villa (migration 008, James, 5 December 2026, decision 19) in the new assistant (/ai/chat, worker/src),
// whose villa list comes from the database (assistant_preflight). It keeps its name for old stays, look-ups and totals;
// it is offered for nothing new; when the owner names it for a new stay or expense, the card is refused with a message
// for him that it is closed, also when the model picks another villa. The assistant in use on live:
// tests/villa-closed-core.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults } from './stack/fake-anthropic.mjs';
import { mapFor } from '../worker/src/rules.js';

const TODAY = '2026-11-29';
let t, f;
before(async () => {
  t = await chatStack({ name: 'closedvilla' });
  f = t.f;
  // Can Roca is closed. Its two stays to come are cancelled first: the guard of migration 008 refuses otherwise.
  await t.stack.sql("update bookings set status = 'cancelled' where house_id = $1 and departure > $2", [f.villa.roca, '2026-12-01']);
  await t.stack.sqlAs(f.owner.token, 'update houses set closed_at = now() where id = $1', [f.villa.roca]);
});
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const fresh = async () => { await t.stack.sql('delete from assistant_proposals where workspace_id = $1', [f.ws]); await t.stack.sql('delete from assistant_turns where workspace_id = $1', [f.ws]); };
const systemOf = r => r.requests[0].body.system.map(b => b.text).join('\n');

test('new assistant: told which villa is closed; it is not in the list of villas it may use', async () => {
  await fresh();
  const r = await t.say('Thanks', [() => text('You are welcome.')]);
  const sys = systemOf(r);
  assert.match(sys, /^VILLAS: Villa Sol \("Sol"\) = [0-9a-f-]+; Casa Blanca \("Blanca"\) = [0-9a-f-]+$/m);
  assert.match(sys, new RegExp('^CLOSED VILLAS \\(.*nothing new can go there.*\\): Can Roca = ' + f.villa.roca + '$', 'm'));
  assert.doesNotMatch(mapFor({ today: TODAY, villas: [{ id: 'x', name: 'Villa Sol' }], closedVillas: [] }), /CLOSED VILLAS/, 'no line while no villa is closed');
});

test('new assistant: a new stay or expense in the closed villa is refused, also when the model picks another villa', async () => {
  const cases = [
    ['Book the Parkers into Can Roca from 10 to 17 June 2027, 9,000, direct', 'propose_stay', { villa: f.villa.roca, guest: 'The Parkers', arrival: '2027-06-10', departure: '2027-06-17', rent: '9000', agency: 'none' }],
    ['Book the Parkers into Roca from 10 to 17 June 2027, 9,000, direct', 'propose_stay', { villa: f.villa.sol, guest: 'The Parkers', arrival: '2027-06-10', departure: '2027-06-17', rent: '9000', agency: 'none' }],
    ['Book the Parkers into Roca from 10 to 17 June 2027, 9,000, direct', 'propose_stay', { guest: 'The Parkers', arrival: '2027-06-10', departure: '2027-06-17', rent: '9000', agency: 'none' }],
    ['Paid Bob 300 cash for the garden at Can Roca', 'propose_expense', { villa: f.villa.roca, amount: '300', category: 'garden', vendor: 'Bob', method: 'cash', date: '2026-11-28' }],
    ['Paid Bob 300 cash for the garden at Can Roca', 'propose_expense', { villa: 'shared', amount: '300', category: 'garden', vendor: 'Bob', method: 'cash', date: '2026-11-28' }]];
  for (const [said, tool, fields] of cases) {
    await fresh();
    let seen = [];
    const r = await t.say(said, [() => calls([use(tool, { action: 'create', target_id: '', set: set(fields), summary: said })]),
      body => { seen = lastResults(body).map(x => String(x.content)); return text('Can Roca is closed. You can reopen it in Settings, Villas.'); }]);
    assert.deepEqual(r.proposals, [], said + ' / ' + JSON.stringify(fields));
    assert.match(seen[0] || '', /^REJECTED: Can Roca is closed: the owner closed it in Settings\. Nothing new can go there/, said + ' / ' + JSON.stringify(fields));
  }
  assert.deepEqual(await t.pendingCards(), [], 'no card waits');
});

test('new assistant: a stay cannot be moved into the closed villa; a stay elsewhere is still fine', async () => {
  await fresh();
  let seen = [];
  const r = await t.say('Move the Müllers to Can Roca', [() => calls([use('find_stays', { query: 'Müller' })]), () => calls([use('propose_stay', { action: 'update', target_id: f.stay.muller, set: set({ villa: f.villa.roca }), summary: 'Move the Müllers' })]),
    body => { seen = lastResults(body).map(x => String(x.content)); return text('Can Roca is closed.'); }]);
  assert.deepEqual(r.proposals, []);
  assert.match(seen[0] || '', /^REJECTED: Can Roca is closed/);
  await fresh();
  const ok = await t.say('Book the Parkers into Villa Sol from 10 to 17 June 2027, 9,000, direct', [() => calls([use('propose_stay', { action: 'create', target_id: '', set: set({ villa: f.villa.sol, guest: 'The Parkers', arrival: '2027-06-10', departure: '2027-06-17', rent: '9000', agency: 'none' }), summary: 'Parkers' })]),
    () => text('Here is the booking card.')]);
  assert.equal(ok.proposals.length, 1, JSON.stringify(ok));
  assert.equal(ok.proposals[0].patch.house_id, f.villa.sol);
});

test('new assistant: the database refuses a stay in the closed villa whoever writes it', async () => {
  await assert.rejects(t.stack.sqlAs(f.owner.token, "insert into bookings (workspace_id, house_id, guest_name, arrival, departure) values ($1, $2, 'The Parkers', '2027-06-10', '2027-06-17')", [f.ws, f.villa.roca]), /this villa is closed/);
});

// Fix 19, round 2 (minor a): the closed villa is refused only when the record would really go INTO it. Money on an old
// stay there is looked up first and gets its card; a change to an old expense of it keeps it; a closed villa named in
// passing does not override the villa of the chat, or an open villa the owner named before.
test('new assistant (round 2): money on an old stay of the closed villa finds the stay first and gets its card', async () => {
  await fresh();
  let first = '';
  const r = await t.say('The Garcías paid another 500 cash for their July stay at Can Roca', [
    () => calls([use('propose_payment', { action: 'record', target_id: '', set: set({ amount: '500', method: 'cash', payer: 'García' }), summary: 'García paid €500' })]),
    body => { first = String((lastResults(body)[0] || {}).content || ''); return calls([use('propose_payment', { action: 'record', target_id: f.stay.garcia26, set: set({ amount: '500', method: 'cash' }), summary: 'García paid €500 cash' })]); },
    () => text('Here is the card for the García payment.')]);
  assert.match(first, /^REJECTED: A stay exists for "García"/, first);
  assert.doesNotMatch(first, /is closed/);
  assert.equal(r.proposals.length, 1, JSON.stringify(r));
  assert.deepEqual([r.proposals[0].tool, r.proposals[0].target_id, r.proposals[0].patch.amount_cents], ['propose_payment', f.stay.garcia26, 50000]);
  // and the database takes it: a payment on a past stay of a closed villa is no stay to come
  const before = JSON.stringify((await t.stack.sql('select payments from bookings where id = $1', [f.stay.garcia26])).rows[0].payments);
  await t.confirm(r.proposals[0].id);
  const after = (await t.stack.sql('select payments from bookings where id = $1', [f.stay.garcia26])).rows[0].payments;
  assert.notEqual(JSON.stringify(after), before, 'the payment is on the stay');
  assert.equal((await t.stack.sql('select status from assistant_proposals where id = $1', [r.proposals[0].id])).rows[0].status, 'applied');
  // money of NO stay that would go into the closed villa itself is still refused
  await fresh();
  let none = '';
  const r2 = await t.say('Got 200 cash from a neighbour for the firewood at Can Roca', [
    () => calls([use('propose_payment', { action: 'record', target_id: '', set: set({ amount: '200', method: 'cash', payer: 'Neighbour Zzyzx' }), summary: '€200 firewood' })]),
    body => { none = String((lastResults(body)[0] || {}).content || ''); return text('Can Roca is closed.'); }]);
  assert.deepEqual(r2.proposals, []);
  assert.match(none, /^REJECTED: Can Roca is closed/, none);
});

test('new assistant (round 2): a change to an old expense of the closed villa keeps it', async () => {
  await fresh();
  const r = await t.say('The last garden bill from Bob at Can Roca was 320, not 300', [
    () => calls([use('find_expenses', { query: 'Bob' })]),
    () => calls([use('propose_expense', { action: 'update', target_id: f.expense[13], set: set({ amount: '320', villa: f.villa.roca }), summary: 'Bob 320' })]),
    () => text('Here is the change.')]);
  assert.equal(r.proposals.length, 1, JSON.stringify(r));
  assert.equal(r.proposals[0].target_id, f.expense[13]);
  assert.equal(r.proposals[0].patch.gross_cents, 32000);
});

test('new assistant (round 2): a closed villa named in passing does not override the villa of the chat or an open villa he named', async () => {
  // the Villa Sol chat: no villa given, or Sol given -> the expense is Sol's
  for (const fields of [{ amount: '300', category: 'pool', vendor: 'María', method: 'cash', date: '2026-11-28' }, { villa: f.villa.sol, amount: '300', category: 'pool', vendor: 'María', method: 'cash', date: '2026-11-28' }]) {
    await fresh();
    const r = await t.say('Same cleaner as at Can Roca, 300 cash for the pool here', [() => calls([use('propose_expense', { action: 'create', target_id: '', set: set(fields), summary: 'Pool €300' })]),
      () => text('Here is the expense card.')], { chat: f.villa.sol });
    assert.equal(r.proposals.length, 1, JSON.stringify(fields) + ' ' + JSON.stringify(r));
    assert.equal(r.proposals[0].patch.house_id, f.villa.sol);
  }
  // All villas: Sol named in his message before, Can Roca now only in passing -> Sol stays the villa
  await fresh();
  await t.say('Let us do the costs of Villa Sol now', [() => text('Sure, what is the first one?')]);
  const r = await t.say('Same cleaner as at Can Roca, 300 cash for the pool', [() => calls([use('propose_expense', { action: 'create', target_id: '', set: set({ villa: f.villa.sol, amount: '300', category: 'pool', vendor: 'María', method: 'cash', date: '2026-11-28' }), summary: 'Pool €300' })]),
    () => text('Here is the expense card.')]);
  assert.equal(r.proposals.length, 1, JSON.stringify(r));
  assert.equal(r.proposals[0].patch.house_id, f.villa.sol);
  // All villas, Can Roca named and no villa given: it is unclear, so he is asked which villa (Can Roca is not offered)
  await fresh();
  let seen = '';
  const r3 = await t.say('Same cleaner as at Can Roca, 300 cash for the pool', [() => calls([use('propose_expense', { action: 'create', target_id: '', set: set({ amount: '300', category: 'pool', vendor: 'María', method: 'cash', date: '2026-11-28' }), summary: 'Pool €300' })]),
    body => { seen = String((lastResults(body)[0] || {}).content || ''); return text('Can Roca is closed. Which villa is it for?'); }]);
  assert.deepEqual(r3.proposals, []);
  assert.match(seen, /^REJECTED: Can Roca is closed.*ask him which with ask_choice: Villa Sol \| Casa Blanca\.$/, seen);
});

test('new assistant (round 2): a cancelled stay to come of the closed villa cannot be set back to confirmed there; moved to an open villa it can', async () => {
  await fresh();
  const cancelled = (await t.stack.sql("select id from bookings where house_id = $1 and status = 'cancelled' and deleted_at is null and departure > $2 order by arrival limit 1", [f.villa.roca, TODAY])).rows[0];
  assert.ok(cancelled, 'a cancelled stay to come in Can Roca');
  let seen = '';
  const r = await t.say('Put the cancelled Can Roca stay back to confirmed', [() => calls([use('find_stays', { villa: f.villa.roca, status: 'cancelled' })]),
    () => calls([use('propose_stay', { action: 'update', target_id: cancelled.id, set: set({ status: 'confirmed' }), summary: 'Back to confirmed' })]),
    body => { seen = String((lastResults(body)[0] || {}).content || ''); return text('Can Roca is closed.'); }]);
  assert.deepEqual(r.proposals, []);
  assert.match(seen, /^REJECTED: Can Roca is closed/, seen);
  // moved out to an open villa, it may come again there
  await fresh();
  const out = await t.say('Then move it to Villa Sol and confirm it', [() => calls([use('find_stays', { villa: f.villa.roca, status: 'cancelled' })]),
    () => calls([use('propose_stay', { action: 'update', target_id: cancelled.id, set: set({ villa: f.villa.sol, status: 'confirmed' }), summary: 'To Villa Sol, confirmed' })]),
    () => text('Here is the change.')]);
  assert.equal(out.proposals.length, 1, JSON.stringify(out));
  assert.deepEqual([out.proposals[0].patch.house_id, out.proposals[0].patch.status], [f.villa.sol, 'confirmed']);
});
