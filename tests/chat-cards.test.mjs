// Fixes 1, 12 and 2 in the chat screen, driven through the real site in a DOM (tests/helpers/app.mjs).
//   1  typing while a card waits must not replace the card when the reply is an answer or an error
//   12 a different record said while a card is open must not make the first card vanish
//   2  a double tap on Confirm must save once
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, card, answer, HOUSE, sleep } from './helpers/app.mjs';

const booking = card('create_booking', { house_id: HOUSE, guest_name: 'Dupont', arrival: '2027-07-10', departure: '2027-07-17', rent: 9000, friend: false, status: 'option' }, 'Booking for Dupont, 10 to 17 July');
const expense = card('create_expense', { amount: 350, vendor: 'Antonio', category: 'pool', method: 'cash', house_id: HOUSE, date: '2026-11-29' }, 'Antonio, 350 cash, pool');
let next = () => booking;
const app = await bootApp({ intake: body => next(body) });
after(() => app.close());

test('fix 1: a question typed while a card waits gets its answer and the card stays', async () => {
  next = () => booking;
  await app.send('Dupont family 10 to 17 July at Can Blau, 9000');
  await app.until(() => app.cards().length === 1, 'the booking card');
  next = () => answer('Nothing is outstanding.');
  await app.send('what is still owed?');
  await app.until(() => app.bubbles().includes('Nothing is outstanding.'), 'the answer');
  await app.idle(); await sleep(80);
  assert.equal(app.cards().length, 1, 'the booking card is still there');
  assert.ok(!app.text().includes('Replaced by the version below'), 'nothing was replaced');
});

test('fix 1: an error while a card waits leaves the card alone', async () => {
  next = () => ({ __status: 503, body: { error: 'The assistant is busy right now' } });
  await app.send('and another thing');
  await app.until(() => /busy right now/.test(app.text()), 'the error');
  await app.idle(); await sleep(80);
  assert.equal(app.cards().length, 1);
  assert.ok(!app.text().includes('Replaced by the version below'));
});

test('fix 12: a different record said while a card is open adds a second card; the first is kept', async () => {
  next = () => expense;
  await app.send('Also paid Antonio 350 cash for the pool');
  await app.until(() => app.cards().length === 2, 'two cards');
  await app.idle(); await sleep(80);
  assert.equal(app.cards().length, 2);
  assert.ok(app.cards().some(c => /Dupont/.test(c.textContent)), 'the booking card survived');
  assert.ok(app.cards().some(c => /Antonio/.test(c.textContent)), 'the expense card was added');
  assert.ok(!app.text().includes('Replaced by the version below'));
});

test('a correction of the open card still replaces that card (same record, changed)', async () => {
  const fixed = card('create_expense', Object.assign({}, expense.proposal.fields, { amount: 360 }), 'Antonio, 360 cash, pool');
  next = () => Object.assign({}, fixed, { proposal: Object.assign({}, fixed.proposal, { revises_open_card: true }) });
  await app.send('it was 360');
  await app.until(() => app.cards().some(c => /360/.test(c.textContent)), 'the corrected card');
  await app.idle(); await sleep(80);
  assert.equal(app.cards().filter(c => /Antonio/.test(c.textContent)).length, 1, 'one expense card, the corrected one');
  assert.ok(app.cards().some(c => /Dupont/.test(c.textContent)), 'the booking card is untouched');
});

test('fix 2: a double tap on Confirm saves once', async () => {
  const c = app.cards().find(x => /Antonio/.test(x.textContent));
  const btn = app.cardButton(c, /Confirm expense/);
  app.click(btn); app.click(btn); app.click(btn);
  await app.until(() => app.db.expenses.length >= 1, 'the expense to be saved');
  await sleep(250);
  assert.equal(app.db.expenses.length, 1, 'exactly one expense row');
  assert.equal(app.db.expenses[0].gross_cents, 36000);
  await app.until(() => app.saved().some(s => /Expense/.test(s)), 'the saved chip');
});

test('fix 2: two cards confirmed one after the other both save, once each', async () => {
  const c = app.cards().find(x => /Dupont/.test(x.textContent));
  const btn = app.cardButton(c, /Confirm booking/);
  app.click(btn); app.click(btn);
  await app.until(() => app.db.bookings.length >= 1, 'the booking to be saved');
  await sleep(250);
  assert.equal(app.db.bookings.length, 1);
  assert.equal(app.db.bookings[0].rent_cents, 900000);
  assert.equal(app.db.expenses.length, 1);
});
