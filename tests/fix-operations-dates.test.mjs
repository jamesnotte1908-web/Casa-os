// Operations > Open stay > the Check-in and Check-out date boxes, fault 8 of the testers (1 December 2026).
// A date chosen there was written at once, also onto the nights of another guest: no question, two guests in one villa.
// And a date the app refused (a check-out before the check-in) stayed in the box as if it had been saved.
// Now: nights that are taken bring up the same question as the booking form, and nothing is written until it is
// answered; a refused date goes back to the saved one, with a message.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep } from './helpers/app.mjs';
import { HOUSES, HOUSE2, stay, plus, hands } from './fix-operations-kit.mjs';

const app = await bootApp({ tab: 'ops', tables: { houses: HOUSES, bookings: [
  stay('A', 'Alfa Guest', 4, 11, 800000), stay('B', 'Bravo Guest', 13, 17, 800000),
  stay('C', 'Charlie Guest', 20, 25, 600000, { payments: [{ id: 'pc', label: 'Deposit', due: plus(-5), amount: 150000, received: plus(-5) }] }), stay('D', 'Delta Guest', 27, 30, 600000),
  stay('E', 'Echo Guest', 31, 36, 500000, { house_id: HOUSE2 })] } });
after(() => app.close());
const h = hands(app);
const row = id => app.db.bookings.find(b => b.id === id);
const dates = () => [...h.staySheet().querySelectorAll('input[type=date]')];   // [check-in, check-out]

test('a check-in moved onto another guest\'s nights asks first; "Pick different dates" leaves everything as it was', async () => {
  await h.openStay('Bravo Guest');
  await h.choose(dates()[0], plus(7));
  await app.until(() => h.title() === 'Those dates are taken', 'the question');
  assert.deepEqual(h.writes(), [], 'nothing is written before the question is answered');
  assert.match(h.sheetText(), /Alfa Guest/, 'it says whose nights they are');
  await h.tap(/^Pick different dates$/);
  await app.until(() => h.title() === 'Bravo Guest', 'the stay sheet again');
  await sleep(60);
  assert.deepEqual(h.writes(), []);
  assert.equal(dates()[0].value, plus(13), 'the box shows the saved check-in again');
  assert.deepEqual([row('B').arrival, row('B').departure], [plus(13), plus(17)]);
});

test('"Put both in at the same time" writes the new date, and only that', async () => {
  await h.choose(dates()[0], plus(7));
  await app.until(() => h.title() === 'Those dates are taken', 'the question');
  await h.tap(/^Put both in at the same time$/);
  await app.until(() => h.writes().length === 1, 'the write');
  assert.deepEqual(h.writes()[0], { op: 'update', table: 'bookings', id: 'B', patch: { arrival: plus(7) } });
  assert.deepEqual([row('A').arrival, row('A').departure, row('A').status], [plus(4), plus(11), 'confirmed'], 'the other guest is untouched');
  await app.until(() => h.title() === 'Bravo Guest' && dates()[0].value === plus(7), 'the box to show the new check-in');
});

test('a check-out before the check-in is refused: the box goes back to the saved date and a message says why', async () => {
  await h.choose(dates()[1], plus(1));
  await app.until(() => /last night must come after the first night/i.test(h.toast()), 'the message');
  assert.equal(h.writes().length, 1, 'nothing more was written');
  assert.equal(dates()[1].value, plus(17), 'the box shows the saved check-out, not the refused one');
  assert.equal(row('B').departure, plus(17));
  // and a date box that was emptied
  await h.choose(dates()[1], '');
  await app.until(() => /A stay needs both dates/.test(h.toast()), 'the message for an emptied box');
  assert.equal(dates()[1].value, plus(17));
  assert.equal(h.writes().length, 1);
  await h.close();
});

test('"Cancel that guest and take these dates" cancels the other stay, after its own question', async () => {
  await h.openStay('Delta Guest');
  await h.choose(dates()[0], plus(23));
  await app.until(() => h.title() === 'Those dates are taken', 'the question');
  await h.tap(/^Cancel Charlie Guest and take these dates$/);
  assert.match(h.sheetText(), /€1\.500 already received/, 'it says what was already received from the guest who would be cancelled');
  assert.equal(h.writes().length, 1, 'still nothing written');
  await h.tap(/^Yes, cancel it and take the dates$/);
  await app.until(() => row('C').status === 'cancelled', 'the other stay to be cancelled');
  assert.equal(row('D').arrival, plus(23));
  assert.deepEqual(h.writes().slice(1).map(w => [w.id, w.patch]), [['D', { arrival: plus(23) }], ['C', { status: 'cancelled', ops_status: null }]], 'the date first, then the cancellation');
});

test('free nights are written at once, and a stay in another villa is not in the way', async () => {
  await app.until(() => h.title() === 'Delta Guest', 'the stay sheet');
  const n = h.writes().length;
  await h.choose(dates()[1], plus(33));                                    // Echo is in the other villa on those nights
  await app.until(() => h.writes().length === n + 1, 'the write');
  assert.deepEqual(h.writes()[n], { op: 'update', table: 'bookings', id: 'D', patch: { departure: plus(33) } });
  assert.equal(h.sheets().length, 1, 'no question');
});
