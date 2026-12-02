// What the reviewer of the Operations fixes found (2 December 2026), on the owner's database as it is today:
//  * a stay that the OLD picker "cancelled" carries the label cancelled and is not cancelled: it is still on the
//    calendar and in the income, and the picker, already saying "Cancelled", could not cancel it. The picker now
//    shows what the stay really is, so "Cancelled" can be chosen and works;
//  * a cancelled stay holds no nights: moving its dates onto another guest's nights needs no question.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep } from './helpers/app.mjs';
import { HOUSES, stay, plus, hands } from './fix-operations-kit.mjs';

const app = await bootApp({ tab: 'ops', tables: { houses: HOUSES, bookings: [
  stay('old', 'Legacy Guest', 30, 37, 500000, { ops_status: 'cancelled' }),          // as the old picker left it: status still 'confirmed'
  stay('other', 'Other Guest', 50, 57, 600000),
  stay('move', 'Move Guest', 60, 67, 400000), stay('late', 'Late Guest', 70, 77, 300000)] } });
after(() => app.close());
const h = hands(app);
const row = id => app.db.bookings.find(b => b.id === id);
const picker = () => h.staySheet().querySelector('select[aria-label="Status"]');
const dates = () => [...h.staySheet().querySelectorAll('input[type="date"]')];

test('a stay the old picker only labelled "cancelled" shows what it is, and can now be cancelled', async () => {
  await h.openStay('Legacy Guest');
  assert.notEqual(picker().value, 'cancelled', 'it is not cancelled: it counts in the income and is on the calendar');
  await h.choose(picker(), 'cancelled');
  await app.until(() => h.title() === 'Cancel Legacy Guest?', 'the question');
  await h.tap(/^Yes, cancel it$/);
  await app.until(() => row('old').status === 'cancelled', 'the stay itself cancelled');
  assert.equal(row('old').ops_status, null);
  await h.close();
});

test('the dates of a cancelled stay can be moved without the question about taken nights', async () => {
  await h.openStay('Move Guest');
  await h.choose(picker(), 'cancelled');
  await app.until(() => h.title() === 'Cancel Move Guest?', 'the question');
  await h.tap(/^Yes, cancel it$/);
  await app.until(() => row('move').status === 'cancelled', 'cancelled');
  await app.until(() => h.title() === 'Move Guest', 'the stay sheet again');
  await h.choose(dates()[0], plus(52));                          // onto Other Guest's nights
  await app.until(() => row('move').arrival === plus(52), 'the date to be written');
  assert.equal(h.title(), 'Move Guest', 'no "Those dates are taken"');
  assert.equal(row('other').status, 'confirmed');
  await h.close();
});

test('a stay that is not cancelled still gets the question', async () => {
  await h.openStay('Other Guest');
  const before = h.writes().length;
  await h.choose(dates()[1], plus(72));                          // its last day onto Late Guest's nights
  await app.until(() => h.sheets().length === 2, 'the question about taken nights');
  assert.match(h.sheetText(), /Late Guest/);
  assert.equal(row('other').departure, plus(57), 'nothing written before the answer');
  assert.equal(h.writes().length, before);
});
