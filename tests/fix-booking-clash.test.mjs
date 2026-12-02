// "Those dates are taken", found by the testers on 1 December 2026:
//   * fault 0: asked while SAVING a stay (new by the button, or an existing one moved), "Cancel that guest and take these
//     dates" cancelled nobody: both stays stayed confirmed on the same nights and both counted as income;
//   * fault 7: asked after two taps on the calendar, the answer then held for whatever was saved from the form. Another
//     villa chosen in the form was double-booked without a question, or the first villa's guest was cancelled although
//     the new stay no longer touched him. And the sheet did not say which villa it was about.
// The answer now holds only for the villa and the nights it was given for; anything else is checked again on Save.
// Seen while mending fault 0: when the new stay was saved but the write that cancels the other guest failed, the form
// stayed open as a NEW stay, and Save again would have added it a second time. It is now the stay it has just added.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, sleep } from './helpers/app.mjs';
import { HOUSES, HOUSE2, stay, day, typed, hands } from './fix-booking-kit.mjs';

const paid = { payments: [{ id: 'p1', label: 'Deposit', due: day(1), amount: 300000, received: day(1) }] };
const app = await bootApp({ tab: 'calendar', house: 'all', tables: { houses: HOUSES, bookings: [
  stay('b-a', 'Guest Alpha', day(3), day(6), paid), stay('b-b', 'Guest Bravo', day(8), day(11)), stay('b-mov', 'Moving Guest', day(13), day(15), { rent_cents: 500000 }),
  stay('b-c', 'Guest Charlie', day(17), day(20)), stay('b-d', 'Guest Delta', day(18), day(22), { house_id: HOUSE2 }), stay('b-e', 'Guest Echo', day(24), day(27)),
  stay('b-g', 'Guest Golf', day(2), day(6), { house_id: HOUSE2 })] } });
after(() => app.close());
const h = hands(app);
const row = id => app.db.bookings.find(b => b.id === id);
const added = name => app.db.bookings.filter(b => b.guest_name === name);
const dayCell = n => app.$$('.day').filter(d => !d.classList.contains('out')).find(d => d.querySelector('span').textContent.trim() === String(n));
const twoTaps = async (a, b) => { app.click(dayCell(a)); await sleep(40); app.click(dayCell(b)); await app.until(() => h.title() === 'Those dates are taken', 'the question'); };

test('fault 0: a new stay on taken nights, "Cancel that guest and take these dates": the other guest IS cancelled', async () => {
  await app.until(() => h.button(/^Add a booking$/, app.doc), 'the calendar');
  app.click(app.$('button[aria-label="Next month"]')); await sleep(60);
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.chip('Uno');                                     // with "All villas" chosen the form opens with no villa lit
  await h.typeDate('First night', typed(day(4))); await h.typeDate('Leaves', typed(day(5)));
  await h.type(h.field('Name'), 'Second Guest'); await h.type(h.field('Rent for the stay'), '5000'); await h.chip('Confirmed');
  await h.tap(/^Save booking$/);
  await app.until(() => h.title() === 'Those dates are taken', 'the question');
  assert.equal(added('Second Guest').length, 0, 'nothing is saved before he has answered');
  await h.tap(/^Cancel Guest Alpha and take these dates$/);
  assert.match(h.sheetText(), /€3\.000 already received/, 'he is told what Alpha has paid');
  await h.tap(/^Yes, cancel it and take the dates$/);
  await app.until(() => added('Second Guest').length === 1, 'the new stay');
  await h.closed();
  assert.equal(row('b-a').status, 'cancelled', 'Guest Alpha is cancelled');
  assert.deepEqual(h.writes().filter(w => w.id === 'b-a').map(w => w.patch), [{ status: 'cancelled' }], 'by one write that changes nothing else of that stay');
  const s = added('Second Guest')[0];
  assert.deepEqual([s.house_id, s.arrival, s.departure, s.status, s.rent_cents], [HOUSE, day(4), day(5), 'confirmed', 500000]);
});

test('fault 0: an existing stay moved onto taken nights, the same answer: the other guest is cancelled and the stay is moved', async () => {
  const edit = [...app.$$('.main .row')].find(r => /Moving Guest/.test(r.textContent));
  await h.tap(/^Edit$/, edit);
  await app.until(() => h.title() === 'Edit this booking', 'the form');
  await h.typeDate('First night', typed(day(9))); await h.typeDate('Leaves', typed(day(10)));
  await h.tap(/^Save booking$/);
  await app.until(() => h.title() === 'Those dates are taken', 'the question');
  await h.tap(/^Cancel Guest Bravo and take these dates$/);
  await h.tap(/^Yes, cancel it and take the dates$/);
  await app.until(() => row('b-mov').arrival === day(9), 'the stay to be moved');
  await h.closed();
  assert.equal(row('b-b').status, 'cancelled');
  assert.equal(app.db.bookings.length, 8, 'no stay was added');
});

test('fault 7: the sheet names the villa, and "Put both in" does not hold for another villa chosen in the form', async () => {
  await twoTaps(16, 18);                                         // All villas: one calendar per villa; the first one is Uno's
  const asked = h.sheetText();
  assert.match(asked, /Guest Charlie/);
  await h.tap(/^Put both in at the same time$/);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.chip('Dos');
  await h.typeDate('First night', typed(day(19))); await h.typeDate('Leaves', typed(day(21)));
  await h.type(h.field('Name'), 'New In Dos'); await h.chip('Confirmed');
  await h.tap(/^Save booking$/);
  await app.until(() => h.title() === 'Those dates are taken', 'the question, asked again for Dos');
  assert.equal(added('New In Dos').length, 0, 'Dos is not double-booked without a question');
  assert.match(h.sheetText(), /Guest Delta/);
  assert.match(asked, /Villa Uno de Prueba/, 'the first sheet said which villa is not free');
  assert.match(h.sheetText(), /Casa Dos Inventada/, 'and so does this one');
  await h.tap(/^Pick different dates$/);
  await app.until(() => h.title() === 'New booking', 'the form again');
  app.click(h.sheet().querySelector('.sheet-head button'));
  await h.closed();
});

test('fault 7: "Cancel that guest" does not cancel him when the stay is then saved somewhere it does not touch him', async () => {
  await twoTaps(16, 18);
  await h.tap(/^Cancel Guest Charlie and take these dates$/);
  await h.tap(/^Yes, cancel it and take the dates$/);
  await app.until(() => h.title() === 'New booking', 'the form');
  assert.equal(row('b-c').status, 'confirmed', 'nothing is cancelled until the new stay is saved');
  await h.chip('Dos');
  await h.typeDate('First night', typed(day(24))); await h.typeDate('Leaves', typed(day(26)));   // free in Dos
  await h.type(h.field('Name'), 'Free In Dos'); await h.chip('Confirmed');
  await h.tap(/^Save booking$/);
  await app.until(() => added('Free In Dos').length === 1, 'the new stay');
  await h.closed();
  assert.equal(added('Free In Dos')[0].house_id, HOUSE2);
  assert.equal(row('b-c').status, 'confirmed', 'Guest Charlie in Uno is left alone');
});

test('the answer still holds when villa and nights are left as they were: asked once, the guest is cancelled on Save', async () => {
  await twoTaps(23, 25);                                         // Guest Echo, Uno, from the 24th
  await h.tap(/^Cancel Guest Echo and take these dates$/);
  await h.tap(/^Yes, cancel it and take the dates$/);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.type(h.field('Name'), 'Takes The Dates'); await h.type(h.field('Rent for the stay'), '4000'); await h.chip('Confirmed');
  await h.tap(/^Save booking$/);
  await app.until(() => added('Takes The Dates').length === 1, 'the new stay, without a second question');
  await h.closed();
  assert.equal(row('b-e').status, 'cancelled');
  assert.deepEqual([added('Takes The Dates')[0].arrival, added('Takes The Dates')[0].departure], [day(23), day(26)]);
});

test('fault 32: cancelling a stay does not speak of "the accountant\'s row": his file has no row for a stay', async () => {
  await twoTaps(16, 18);
  await h.tap(/^Cancel Guest Charlie and take these dates$/);
  assert.doesNotMatch(h.sheetText(), /accountant|VOID/);
  assert.match(h.sheetText(), /It goes to cancelled, not deleted\. You can put it back from Settings\./);
  await h.tap(/^Leave it as it is$/);
  await h.tap(/^Pick different dates$/);
  await h.closed();
});

test('the new stay is saved but the other guest cannot be cancelled: the app says so, and Save again does not add the stay a second time', async () => {
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.chip('Dos');
  await h.typeDate('First night', typed(day(3))); await h.typeDate('Leaves', typed(day(5)));
  await h.type(h.field('Name'), 'Third Guest'); await h.type(h.field('Rent for the stay'), '6000'); await h.chip('Confirmed');
  await h.tap(/^Save booking$/);
  await app.until(() => h.title() === 'Those dates are taken', 'the question');
  await h.tap(/^Cancel Guest Golf and take these dates$/);
  // the write that cancels Golf fails: on the server his stay is not there to be changed at this moment
  const golf = app.db.bookings.splice(app.db.bookings.findIndex(b => b.id === 'b-g'), 1)[0];
  await h.tap(/^Yes, cancel it and take the dates$/);
  await app.until(() => /could not be cancelled/.test(h.toast()), 'the message');
  assert.equal(h.toast(), 'The stay is saved, but the other one could not be cancelled. Tap Save again.');
  assert.equal(added('Third Guest').length, 1, 'the new stay is in the records');
  assert.equal(h.title(), 'Edit this booking', 'the form is still open, and it is now about the stay it has just added');
  app.db.bookings.push(golf);
  await h.tap(/^Save booking$/);
  await app.until(() => h.title() === 'Those dates are taken', 'the question again: Golf is still there');
  assert.doesNotMatch(h.sheetText(), /Third Guest/, 'the stay does not clash with itself');
  await h.tap(/^Cancel Guest Golf and take these dates$/);
  await h.tap(/^Yes, cancel it and take the dates$/);
  await h.closed();
  assert.equal(added('Third Guest').length, 1, 'still one: the second Save changed it, it did not add it again');
  assert.equal(h.writes().filter(w => w.op === 'insert' && w.row.guest_name === 'Third Guest').length, 1);
  assert.equal(row('b-g').status, 'cancelled');
  assert.deepEqual([added('Third Guest')[0].house_id, added('Third Guest')[0].arrival, added('Third Guest')[0].departure, added('Third Guest')[0].rent_cents], [HOUSE2, day(3), day(5), 600000]);
});
