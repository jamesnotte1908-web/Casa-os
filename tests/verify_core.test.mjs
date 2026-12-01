// The pure functions of the legacy assistant core (site/assistant-core.js), run against small made-up data.
// Each case is a bug from MASTER-PROMPT.md section 10. Cases marked "todo" are the ones the fix list assigns
// to Phase 3: they are replaced by the new assistant and are tested there against /ai/chat, not patched here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const core = await site('assistant-core.js');
const { buildContext, finalize, idleState } = core;

const TODAY = '2026-11-29';
const houses = [{ id: 'h1', name: 'Can Blau', short_name: 'Blau' }, { id: 'h2', name: 'Villa Sol', short_name: 'Sol' }];
const agencies = [{ id: 'a1', name: 'White Angel', commission_bps: 1500 }];
const bk = (id, guest, house, arrival, departure, extra) => Object.assign({
  id, guest_name: guest, house_id: house, arrival, departure, status: 'confirmed', rent_cents: 800000, payments: [], source: 'chat'
}, extra || {});
const ctxOf = (bookings, extra) => buildContext(Object.assign({
  today: TODAY, language: 'English', activeHouse: null, houses, agencies, bookings, expenses: [], tasks: [], facts: [], guests: []
}, extra || {}), []);
const user = text => [{ role: 'user', text }];

// ---- fix 7: the "never claim to have saved" rule was corrupted by the version stamp in the site's copy ----
test('fix 7: a reply that claims to have saved is rewritten, with and without the apostrophe', () => {
  const ctx = ctxOf([bk('b6', 'Familia Ricci', 'h1', '2027-06-01', '2027-06-08')]);
  for (const reply of ["I've saved the booking.", 'I have saved the booking.', 'Ive added the job.']) {
    const r = finalize({ kind: 'create_task', fields: { title: 'Check gas', house_id: 'h1', due: '2026-12-01', assignee: 'Antonio' }, reply, summary: '' },
      idleState(), ctx, user('Antonio must check the gas at Can Blau tomorrow'), {});
    assert.doesNotMatch(r.proposal.reply, /\b(saved|added)\b/i, 'reply was: ' + r.proposal.reply);
    assert.match(r.proposal.reply, /I am preparing/);
  }
});

// ---- Phase 3 (new assistant): reproduced here so the gap stays visible ----
test('fix 3: an edit phrased without an "edit verb" stays an update', { todo: 'Phase 3: replaced by /ai/chat (starter case 3)' }, () => {
  const ctx = ctxOf([bk('b1', 'James Smith', 'h1', '2027-06-10', '2027-06-17'), bk('b9', 'Anna Jones', 'h2', '2027-07-01', '2027-07-08')]);
  for (const text of ['Make the Smith booking from the 12th to the 20th', 'Extend the Smith stay by two nights', 'The Smiths now arrive on the 12th']) {
    const r = finalize({ kind: 'update_booking', fields: { booking_id: 'b1', arrival: '2027-06-12', departure: '2027-06-20' }, reply: '', summary: '' }, idleState(), ctx, user(text), {});
    assert.equal(r.proposal.kind, 'update_booking', text);
  }
});
test('fix 4: a payment is not attached to the only upcoming stay when the payer is someone else', { todo: 'Phase 3: replaced by /ai/chat (starter cases 5 and 6)' }, () => {
  const ctx = ctxOf([bk('b2', 'Familia Ricci', 'h1', '2027-06-01', '2027-06-08')]);
  const r = finalize({ kind: 'record_payment', fields: { guest_name: 'Muller', amount: 2000, method: 'transfer', payment_label: 'Deposit', house_id: 'h1' }, reply: '', summary: '' },
    idleState(), ctx, user('Muller paid 2000 deposit by transfer'), {});
  assert.notEqual(r.proposal.fields.booking_id, 'b2');
});
test('fix 4: a guest who has already left can still be found for a payment', { todo: 'Phase 3: replaced by /ai/chat (starter case 5)' }, () => {
  const ctx = ctxOf([bk('b3', 'James Smith', 'h1', '2026-08-10', '2026-08-17'), bk('b4', 'Familia Ricci', 'h1', '2027-06-01', '2027-06-08')]);
  assert.ok(ctx.stays.some(s => /Smith/.test(s.label)));
});
test('fix 10: a wrong stay id from the model is caught', { todo: 'Phase 3: replaced by /ai/chat (starter cases 2 and 30)' }, () => {
  const ctx = ctxOf([bk('b1', 'James Smith', 'h1', '2027-06-10', '2027-06-17'), bk('b9', 'Anna Jones', 'h2', '2027-07-01', '2027-07-08')]);
  const r = finalize({ kind: 'update_booking', fields: { booking_id: 'b9', departure: '2027-06-20' }, reply: '', summary: '' }, idleState(), ctx, user('Move the Smith booking to leave on the 20th'), {});
  assert.notEqual(r.proposal.fields.booking_id, 'b9');
});

// ---- fix 5: a day and month without a year ----
test('fix 5: "12/06" for a stay means the next 12 June, not one that has passed', () => {
  const { parseDate, parseAnswer } = core;
  assert.equal(parseDate('12/06', TODAY), '2027-06-12');
  assert.equal(parseDate('12 June', TODAY), '2027-06-12');
  assert.equal(parseDate('12 juin', TODAY), '2027-06-12');
  assert.equal(parseDate('29/11', TODAY), '2026-11-29', 'today itself counts');
  assert.equal(parseDate('28/11', TODAY), '2027-11-28');
  assert.equal(parseDate('12 November', TODAY), '2027-11-12');
  // a year that was given is respected, also when it is in the past
  assert.equal(parseDate('12/06/2026', TODAY), '2026-06-12');
  assert.equal(parseDate('12/06/27', TODAY), '2027-06-12');
  assert.equal(parseDate('12 June 2026', TODAY), '2026-06-12');
  assert.equal(parseDate('31/02', TODAY), null, 'not a real day');
  const ctx = ctxOf([]);
  assert.equal(parseAnswer('arrival', '12/06', ctx), '2027-06-12');
  assert.equal(parseAnswer('due', '03/12', ctx), '2026-12-03');
});
test('fix 5: the date of an expense or a payment is the nearest such day, usually in the past', () => {
  const { parseDate, parseAnswer } = core;
  assert.equal(parseDate('12/11', TODAY, 'near'), '2026-11-12');
  assert.equal(parseDate('12/06', TODAY, 'near'), '2026-06-12');
  assert.equal(parseDate('05/12', TODAY, 'near'), '2026-12-05');
  assert.equal(parseAnswer('date', '12/11', ctxOf([])), '2026-11-12');
});

// James, 1 December 2026: the question "Through an agency, or direct?" came with the buttons "Direct" and "direct".
// The second one was an agency: one that got the name "direct" when he once typed that as his answer.
test('the agency question offers "Direct" once, also when an agency is literally called "direct"', () => {
  const ctx = buildContext({ today: TODAY, language: 'English', activeHouse: null, houses, agencies: [{ id: 'a0', name: 'direct', commission_bps: null }, { id: 'a1', name: 'White Angel', commission_bps: 1500 }], bookings: [], expenses: [], tasks: [], facts: [], guests: [] }, []);
  const r = finalize({ kind: 'create_booking', fields: { house_id: 'h1', guest_name: 'Noah Martin', arrival: '2026-12-10', departure: '2026-12-17', friend: false, rent: 7000 }, reply: '', summary: '' }, idleState(), ctx, user('Noah Martin at Can Blau 10 to 17 December, paying guests, 7000'), {});
  assert.equal(r.proposal.done, false);
  assert.equal(r.proposal.question.field, 'agency_name');
  assert.deepEqual(r.proposal.question.options, ['Direct', 'White Angel']);
});

test('the money figures the app worked out are what the assistant is given; without them, the old fallback', () => {
  const figures = { this_year: { period: '2026', income_booked: 0, money_received: 1000, commission: 0, expenses: 1450, net: -1450 } };
  assert.deepEqual(ctxOf([], { money: figures }).money, figures);
  assert.ok('income_by_villa_this_year' in ctxOf([], {}).money);
  assert.ok('income_by_villa_this_year' in ctxOf([], { money: {} }).money, 'an empty object is no figures');
});
