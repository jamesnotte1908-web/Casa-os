// A closed villa (migration 008, James, 5 December 2026, decision 19) in the assistant in use on live
// (site/assistant-core.js, the same file in the Worker). It keeps its name for old stays; it is offered for nothing
// new; when the owner names it for a new stay, expense or job he is told it is closed, and it is never put in another
// villa for him: he is asked which. The new assistant: tests/villa-closed-chat.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const core = await site('assistant-core.js');
const { buildContext, finalize, idleState, applyAnswer } = core;

const TODAY = '2026-11-29';
const houses = [{ id: 'h1', name: 'Can Blau', short_name: 'Blau' }, { id: 'h2', name: 'Villa Sol', short_name: 'Sol' }, { id: 'h3', name: 'Sa Penya', short_name: 'Penya', closed: true }];
const bk = (id, guest, house, arrival, departure, extra) => Object.assign({ id, guest_name: guest, house_id: house, arrival, departure, status: 'confirmed', rent_cents: 800000, payments: [], source: 'chat' }, extra || {});
const ctxOf = extra => buildContext(Object.assign({ today: TODAY, language: 'English', activeHouse: null, houses, agencies: [],
  bookings: [bk('b1', 'Familie Becker', 'h3', '2026-08-01', '2026-08-08'), bk('b2', 'Familia Ricci', 'h1', '2027-06-01', '2027-06-08')], expenses: [], tasks: [], facts: [], guests: [] }, extra || {}), []);
const user = t => [{ role: 'user', text: t }];
const CLOSED_Q = 'Sa Penya is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?';

test('old assistant: the closed villa is not in its list of villas, and old stays keep its name', () => {
  const ctx = ctxOf();
  assert.deepEqual(ctx.houses.map(h => h.label), ['Can Blau', 'Villa Sol']);
  assert.deepEqual(ctx.closed_houses.map(h => h.label), ['Sa Penya']);
  assert.ok(ctx.past_stays.some(s => s.label === 'Familie Becker' && s.house_id === 'h3' && s.house === 'Penya'), 'its old stay can still be found, with its villa: ' + JSON.stringify(ctx.past_stays));
  assert.equal(ctxOf({ activeHouse: 'h3' }).active_house_id, null, 'a closed villa is never the villa of the chat');
  assert.equal(buildContext({ today: TODAY, language: 'English', houses: houses.slice(0, 2), agencies: [], bookings: [], expenses: [], tasks: [], facts: [], guests: [] }, []).closed_houses, undefined, 'nothing changes while no villa is closed');
});

test('old assistant: a new stay, expense or job named for the closed villa is not filed there, nor in another villa: it asks; money on its old stays still goes there', () => {
  const ctx = ctxOf();
  const cases = [
    ['create_booking', { guest_name: 'The Parkers', arrival: '2027-06-10', departure: '2027-06-17', rent: 9000, house_id: 'h3' }, 'Book the Parkers into Sa Penya from 10 to 17 June 2027, 9000'],
    ['create_booking', { guest_name: 'The Parkers', arrival: '2027-06-10', departure: '2027-06-17', rent: 9000, house_id: 'h1' }, 'Book the Parkers into Sa Penya from 10 to 17 June 2027, 9000'],
    ['create_expense', { amount: 120, vendor: 'Pedro', category: 'garden', method: 'cash', house_id: 'Penya' }, 'Paid Pedro 120 cash for the garden at Penya'],
    ['create_task', { title: 'Fix the pool pump', house_id: 'h2', due: '2026-12-02' }, 'The pool pump at Sa Penya needs fixing on Wednesday']];
  for (const [kind, fields, said] of cases) {
    const r = finalize({ kind, fields, reply: '', summary: '' }, idleState(), ctx, user(said), {});
    assert.equal(r.proposal.kind, kind, said);
    assert.equal(r.proposal.done, false, said + ': no card to confirm yet');
    assert.ok(r.proposal.question, said + ': ' + JSON.stringify(r.proposal));
    assert.equal(r.proposal.question.field, 'house_id', said);
    assert.equal(r.proposal.question.text, CLOSED_Q, said);
    assert.deepEqual(r.proposal.question.options.map(o => o.label), ['Blau', 'Sol'], said + ': only open villas are offered');
    assert.ok(!r.proposal.fields.house_id, said + ': no villa is put in for him');
  }
  // his answer naming it again is told the same, and a typed open villa is taken
  const r = finalize({ kind: 'create_booking', fields: cases[0][1], reply: '', summary: '' }, idleState(), ctx, user(cases[0][2]), {});
  const again = applyAnswer(Object.assign({}, r.state, { field: 'house_id' }), 'house_id', 'Sa Penya', ctx);
  assert.equal(again.ask && again.ask.text, CLOSED_Q);
  const sol = applyAnswer(Object.assign({}, r.state, { field: 'house_id' }), 'house_id', 'Villa Sol', ctx);
  assert.ok(!sol.ask, JSON.stringify(sol.ask));
  // money on an old stay there still goes on that stay, in its villa
  const pay = finalize({ kind: 'record_payment', fields: { booking_id: 'b1', guest_name: 'Familie Becker', amount: 300, method: 'transfer', payment_label: 'Extras', received: '2026-11-28', house_id: 'h3' }, reply: '', summary: '' },
    idleState(), ctx, user('Familie Becker paid the 300 for extras yesterday by transfer'), {});
  assert.ok(!(pay.proposal.question && pay.proposal.question.text === CLOSED_Q), JSON.stringify(pay.proposal.question));
  assert.equal(pay.proposal.fields.booking_id, 'b1');
  assert.equal(pay.proposal.fields.house_id, 'h3', 'it keeps its villa');
});

// Round 2 (checker B): a change card that moves a stay INTO the closed villa was still offered (only the create kinds were
// stopped). It is asked like a new stay there; a stay already in the closed villa keeps it.
test('old assistant: a stay is not moved into the closed villa: it asks, as for a new stay; its own stays keep it', () => {
  const ctx = ctxOf();
  for (const house_id of ['h3', 'Sa Penya']) {
    const r = finalize({ kind: 'update_booking', fields: { booking_id: 'b2', house_id }, reply: '', summary: '' }, idleState(), ctx, user('Move the Riccis to Sa Penya'), {});
    assert.equal(r.proposal.kind, 'update_booking', house_id);
    assert.equal(r.proposal.done, false, house_id + ': no card to confirm');
    assert.equal(r.proposal.question && r.proposal.question.text, CLOSED_Q, house_id + ': ' + JSON.stringify(r.proposal));
    assert.deepEqual(r.proposal.question.options.map(o => o.label), ['Blau', 'Sol']);
    assert.ok(!r.proposal.fields.house_id, house_id + ': not moved for him');
  }
  // the Beckers' old stay is in Sa Penya: a change to it keeps its villa, and asks nothing about it
  const own = finalize({ kind: 'update_booking', fields: { booking_id: 'b1', house_id: 'h3', guest_count: 8 }, reply: '', summary: '' }, idleState(), ctx, user('The Beckers were 8 in the end'), {});
  assert.ok(!(own.proposal.question && own.proposal.question.text === CLOSED_Q), JSON.stringify(own.proposal.question));
  assert.equal(own.proposal.fields.house_id, 'h3');
});
