// Review of 29 November 2026, migration 040: the per-stay "owed" figure was 0 for every option and enquiry (17 of the
// 23 bookings on live were options). The assistant would have said an unpaid option owes nothing, and every first
// deposit, which is how an option becomes a booking, would have carried "this is more than the stay still owes (0.00)".
// A stay now has its own balance (rent + extras - received); totals of money owed still count confirmed stays only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults, idsIn } from './stack/fake-anthropic.mjs';

let t, f;
before(async () => { t = await chatStack({ name: 'optiondeposit' }); f = t.f; });
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const result = body => String(lastResults(body)[0].content);

test('in the database: an option has a balance of its own and counts in no total of money owed', async () => {
  const m = (await t.stack.sql('select owed_cents::int o, balance_cents::int b from casa_stay_money($1) where booking_id = $2', [f.ws, f.stay.smithB])).rows[0];
  assert.deepEqual(m, { o: 0, b: 750000 }, 'Anna Smith: option, rent 7,500, nothing received');
  const owed = await t.stack.rpc(f.owner.token, 'get_owed', { p_workspace: f.ws, p_house: null });
  assert.ok(!owed.stays.some(s => /Anna Smith/.test(s.guest || s.guest_name || '')), 'she is not on the list of what is still owed');
  const totals = await t.stack.rpc(f.owner.token, 'get_totals', { p_workspace: f.ws, p_from: '2027-01-01', p_to: '2027-12-31', p_house: null, p_group: 'none' });
  assert.equal(totals.totals.owed_cents, owed.total_cents, 'and the total is the sum of that list');
  const owing = await t.stack.rpc(f.owner.token, 'assistant_find_stays', { p_workspace: f.ws, p: { owing_only: true, limit: 25, today: '2026-11-29' } });
  assert.ok(!owing.rows.some(s => s.guest === 'Anna Smith'), '"what is still owed?" does not list an option');
  const one = await t.stack.rpc(f.owner.token, 'assistant_find_stays', { p_workspace: f.ws, p: { query: 'Anna Smith', limit: 5, today: '2026-11-29' } });
  assert.equal(one.rows[0].owed_cents, 750000, 'but asked about her stay, the assistant reads what it has left to pay');
  // friends and cancelled stays have nothing to pay
  const others = (await t.stack.sql("select b.guest_name, m.balance_cents::int b from casa_stay_money($1) m join bookings b on b.id = m.booking_id where b.friend or b.status = 'cancelled'", [f.ws])).rows;
  assert.ok(others.length >= 2); others.forEach(o => assert.equal(o.b, 0, o.guest_name));
});

test('a first deposit on an option: the stay line shows what is left to pay, and the card carries no false warning', async () => {
  let line = null;
  const r = await t.say('Anna Smith paid a 2,000 deposit by transfer', [
    () => calls([use('find_stays', { query: 'Anna Smith' })]),
    body => { line = result(body); return calls([use('propose_payment', { action: 'record', target_id: idsIn(line)[0], set: set({ amount: '2000', method: 'transfer', label: 'Deposit' }), summary: 'Anna Smith, deposit €2,000' })]); },
    () => text('Here is the deposit for Anna Smith. Check it and confirm.')]);
  assert.match(line, /Anna Smith \| Villa Sol \| 2027-07-03 to 2027-07-10 .*option.*\| rent 7500\.00 EUR \| paid 0\.00 EUR \| owed 7500\.00 EUR/);
  assert.equal(r.proposals.length, 1, JSON.stringify(r.reply));
  assert.deepEqual(r.proposals[0].warnings.filter(w => /more than the stay still owes/.test(w)), [], 'a 2,000 deposit on a 7,500 option is not "more than it owes"');
  // confirmed: the balance goes down by the deposit
  assert.ok((await t.confirm(r.proposals[0].id)).ok);
  assert.equal((await t.stack.sql('select balance_cents::int b from casa_stay_money($1) where booking_id = $2', [f.ws, f.stay.smithB])).rows[0].b, 550000);
});

test('a payment that really is more than the stay has left still gets the warning', async () => {
  let line = null;
  const r = await t.say('Anna Smith paid another 6,000', [
    () => calls([use('find_stays', { query: 'Anna Smith' })]),
    body => { line = result(body); return calls([use('propose_payment', { action: 'record', target_id: idsIn(line)[0], set: set({ amount: '6000' }), summary: 'Anna Smith, €6,000' })]); },
    () => text('Here is the payment.')]);
  assert.match(line, /owed 5500\.00 EUR/);
  assert.ok(r.proposals[0].warnings.some(w => /more than the stay still owes \(5500\.00 EUR\)/.test(w)), JSON.stringify(r.proposals[0].warnings));
});
