// The chat the owner uses today (the old assistant), as a first-time owner used it (2 December 2026, use:assistant).
// The Worker's answers are played; what is tested is what the app does with them and what it sends. Each test failed on
// the code before.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, card, answer, HOUSE, WS, sleep } from './helpers/app.mjs';

const H2 = '00000000-0000-4000-8000-0000000000c2';
let next = null;
const app = await bootApp({ intake: body => next(body), tables: {
  houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null }, { id: H2, workspace_id: WS, name: 'Can Roca', short_name: 'Roca', accent: '#6F7A48', sort_order: 1, notes: null, photo_path: null }],
  tasks: [{ id: 't1', workspace_id: WS, house_id: HOUSE, title: 'Fix the pool pump', category: 'pool', status: 'open', due: null, assignee: 'Antonio', deleted_at: null }],
  bookings: [{ id: 'b-smith', workspace_id: WS, house_id: HOUSE, guest_name: 'The Smiths', status: 'confirmed', friend: false, agency_id: null, arrival: '2027-06-20', departure: '2027-06-27', rent_cents: 700000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }] } });
after(() => app.close());
const cardOf = re => app.until(() => app.cards().find(x => re.test(x.textContent)), 'card ' + re);
const tap = async (re, label) => { const c = await cardOf(re); app.click(app.cardButton(c, label)); await sleep(40); };
const pill = async label => { app.click(app.byText('.pills .pill', new RegExp('^' + label + '$'))); await sleep(80); };
const toast = () => (app.$('.toast') || {}).textContent || '';
const last = () => app.log.intake[app.log.intake.length - 1];
const lastOwner = body => body.messages.filter(m => m.role === 'user').pop();
const settled = () => app.until(() => !app.$('.typing'), 'the assistant to finish');

test('in a villa\'s chat a card about another villa shows where it was said; each villa has its own open question', async () => {
  await pill('Blau');
  next = () => card('create_expense', { amount: 120, vendor: 'Pedro', category: 'garden', method: 'cash', house_id: H2 }, 'Pedro 120 · garden · Roca');
  await app.send('I paid Pedro 120 cash for the garden at Can Roca');
  await cardOf(/Pedro 120 · garden · Roca/);                     // it used to appear only in Roca's chat
  // a question open in Blau does not follow him into Roca's chat
  next = () => ({ proposal: { kind: 'create_booking', reply: '', summary: '', done: false, confidence: 0.9, question: { text: 'How many guests?', field: 'guest_count', options: ['4', '6', '8'] }, fields: { guest_name: 'Johnsons', house_id: HOUSE }, field_sources: [], unresolved: [] }, state: { mode: 'gathering', kind: 'create_booking', draft: { guest_name: 'Johnsons', house_id: HOUSE }, asked: ['guest_count'], skipped: [], field: 'guest_count', questions: 1 } });
  await app.send('The Johnsons booked Can Blau for a week from the 20th, paying');
  await app.until(() => /How many guests\?/.test(app.text()), 'the question in Blau');
  await pill('Roca');
  assert.doesNotMatch(app.text(), /Waiting on you/, 'Roca\'s chat has no open question');
  next = () => card('create_expense', { amount: 85, vendor: 'Endesa', category: 'electricity', method: 'transfer', house_id: H2 }, 'Endesa 85');
  await app.send('Endesa 85 transfer');
  await settled();
  assert.equal(last().draft, null, 'sent as a fresh message, not with the Blau booking draft');
  assert.ok(!/^Answer to/.test(lastOwner(last()).text));
  await cardOf(/Endesa 85/);
  await pill('Blau');
  await app.until(() => /How many guests\?/.test(app.text()), 'Blau still has its question');
});

test('the same words as an earlier message are still sent, and last', async () => {
  await pill('Roca');
  next = () => card('create_expense', { amount: 50, vendor: 'Bob', category: 'garden', method: 'cash', house_id: H2 }, 'Bob 50 garden');
  await app.send('Paid Bob 50 cash for the garden');
  await tap(/Bob 50 garden/, /^Confirm/);
  await app.until(() => app.db.expenses.some(e => e.vendor === 'Bob'), 'the first one saved');
  next = () => card('create_expense', { amount: 50, vendor: 'Bob', category: 'garden', method: 'cash', house_id: H2 }, 'Bob 50 garden, again');
  await app.send('Paid Bob 50 cash for the garden');                   // a week later, the very same words
  await settled();
  assert.equal(lastOwner(last()).text, 'Paid Bob 50 cash for the garden', 'his newest words are sent');
  assert.equal(last().messages[last().messages.length - 1].role, 'user', 'the request ends with him, not with "(saved: ...)"');
});

test('Retry after an error resends his words, and the photo', async () => {
  let n = 0;
  next = () => (++n === 1 ? { __status: 503, body: { error: 'busy' } } : card('create_expense', { amount: 60, vendor: 'Bar', category: 'other', method: 'cash', house_id: H2 }, 'Bar 60'));
  const file = new app.win.File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], 'bill.pdf', { type: 'application/pdf' });
  await app.attach(file);
  const retry = await app.until(() => app.byText('button', /^Retry$/), 'Retry');
  app.click(retry);
  await cardOf(/Bar 60/);
  const sent = last();
  assert.ok(sent.image && sent.image.data, 'the photo travels with the retry');
  assert.ok(!sent.messages.some(m => /Say it again or tap Retry/.test(m.text)), 'the error line is not sent');
});

test('a booking saved as confirmed is announced as confirmed; undo gives back the stay it replaced', async () => {
  await pill('Blau');
  next = () => card('create_booking', { guest_name: 'Johnsons', house_id: HOUSE, arrival: '2027-06-20', departure: '2027-06-27', rent: 8000, friend: false, status: 'confirmed', agency_name: null }, 'Johnsons · 20 to 27 June');
  await app.send('The Johnsons booked Can Blau 20 to 27 June 2027 for 8000 direct, contract signed');
  await tap(/Johnsons · 20 to 27 June/, /^Confirm/);
  const replace = await app.until(() => app.byText('.scrim button', /^Cancel The Smiths and take these dates$/), 'the clash question');
  app.click(replace); await sleep(40);
  app.click(await app.until(() => app.byText('.scrim button', /^Yes, cancel it and take the dates$/), 'the second question'));
  await app.until(() => app.db.bookings.some(b => b.guest_name === 'Johnsons'), 'the booking');
  await app.until(() => /Saved as confirmed\./.test(app.text()), 'the right words');
  assert.doesNotMatch(app.text(), /Saved as an option/);
  assert.match(app.text(), /Confirmed €8\.000/);
  assert.equal(app.db.bookings.find(b => b.id === 'b-smith').status, 'cancelled');
  app.click(await app.until(() => app.byText('button', /^Undo this$/), 'Undo'));
  await app.until(() => app.db.bookings.find(b => b.guest_name === 'Johnsons').deleted_at, 'the Johnsons taken back');
  await app.until(() => app.db.bookings.find(b => b.id === 'b-smith').status === 'confirmed', 'the Smiths confirmed again');
});

test('undo of "job done" also takes back its cost; an amount in pounds is not saved as euros', async () => {
  next = () => card('complete_task', { task_id: 't1', amount: 180 }, 'Pool pump fixed, €180');
  await app.send('Antonio fixed the pool pump, it cost 180');
  await tap(/Pool pump fixed/, /^Confirm/);
  await app.until(() => app.db.expenses.some(e => e.gross_cents === 18000), 'the cost');
  const undos = app.$$('button').filter(b => /^Undo this$/.test(b.textContent.trim()));
  app.click(undos[undos.length - 1]);
  await app.until(() => app.db.expenses.find(e => e.gross_cents === 18000).deleted_at, 'the cost withdrawn');
  assert.equal(app.db.tasks.find(x => x.id === 't1').status, 'open');
  // pounds
  next = () => card('create_expense', { amount: 500, currency: 'GBP', vendor: 'Harrods', category: 'laundry_linen', method: 'card', house_id: HOUSE }, 'Harrods 500 pounds');
  await app.send('Bought linen at Harrods, 500 pounds on the card');
  const before = app.db.expenses.length;
  await tap(/Harrods 500 pounds/, /^Confirm/);
  await app.until(() => /Type the amount in euros first/.test(toast()), 'the refusal');
  assert.equal(app.db.expenses.length, before, 'nothing saved as €500');
});
