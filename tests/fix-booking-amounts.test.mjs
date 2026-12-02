// Fault 22 (testers, 1 December 2026): a rent typed in a way the app does not understand ("10.000,-", "10000 + IVA",
// "10.000.50" from the phone's number keys) was saved as 0 euros with the message "Booking updated": the rent and the
// commission of the stay gone, the month's income down by the whole stay. The only sign was a grey "No rent set yet".
// The same slip sat in the deposit box, the two boxes of an extra and the percent box.
// Now nothing is saved while a box holds something that cannot be read: the form says which box, and stays open.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, sleep } from './helpers/app.mjs';
import { stay, day, typed, hands } from './fix-booking-kit.mjs';

const app = await bootApp({ tab: 'calendar', tables: { agencies: [{ id: 'ag1', workspace_id: WS, name: 'Ibiza Luxury', commission_bps: 1500 }], bookings: [
  stay('b1', 'Ricci', day(3), day(10), { rent_cents: 999999, agency_id: 'ag1', commission_bps: 1500, commission_cents: 150000, deposit_cents: 200000, extras: [{ id: 'x1', label: 'Boat', price: 120000, cost: 80000 }] })] } });
after(() => app.close());
const h = hands(app);
const ricci = () => app.db.bookings.find(b => b.id === 'b1');
let was = JSON.stringify(ricci());
const edit = async () => { await h.tap(/^Edit$/, await app.until(() => [...app.$$('.main .row')].find(r => r.textContent.includes('Ricci')), 'Ricci')); await app.until(() => h.title() === 'Edit this booking', 'the form'); };
// Save must be refused: the form stays, nothing is written, the record is as it was, and the message names the box
const refused = async (box, what) => {
  await h.tap(/^Save booking$/); await sleep(120);
  assert.equal(h.title(), 'Edit this booking', what + ': the form is still open');
  assert.equal(h.writes().length, 0, what + ': nothing was written');
  assert.equal(JSON.stringify(ricci()), was, what + ': the stay is as it was');
  assert.ok(h.toast().startsWith(box + ': '), what + ': the message names the box (' + h.toast() + ')');
  assert.match(h.toast(), box === 'Commission %' ? /The percentage must be a number from 0 to 100, like 15 or 12,5/ : /I could not read that amount\./);
};

test('a rent that cannot be read is not saved as 0: the form says so and keeps the stay as it was', async () => {
  await app.until(() => h.button(/^Add a booking$/, app.doc), 'the calendar');
  app.click(app.$('button[aria-label="Next month"]')); await sleep(60);
  await edit();
  for (const text of ['10.000,-', '10000.-', '10000 + IVA', '10000/week', '10.000.50', '10,000,50', '1.5.0', '-500']) {
    await h.type(h.field('Rent for the stay'), text);
    assert.match(h.sheetText(), /Rent for the stay: Type it like 10000 or 10\.000,50/, text + ': said under the boxes while he types');
    assert.doesNotMatch(h.sheetText(), /No rent set yet/);
    await refused('Rent for the stay', 'rent "' + text + '"');
  }
});

test('what the app does understand is saved as before, to the cent', async () => {
  await h.type(h.field('Rent for the stay'), '10.000,50');
  assert.match(h.sheetText(), /Commission €1\.500,08 · you keep €8\.500,42/);
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.deepEqual([ricci().rent_cents, ricci().commission_bps, ricci().commission_cents, ricci().deposit_cents], [1000050, 1500, 150008, 200000]);
  assert.match(h.toast(), /Booking updated/);
});

test('the same for the deposit, the two boxes of an extra and the percent', async () => {
  await sleep(2700);                                               // the "Booking updated" message has gone
  was = JSON.stringify(ricci()); app.log.writes.length = 0;        // the stay as it is now: rent 10.000,50 at 15%
  await edit();
  await h.type(h.field('Security deposit'), '2000,-'); await refused('Security deposit', 'deposit');
  await h.type(h.field('Security deposit'), '2000');
  await h.type(h.field('You charge'), '1.2.3'); await refused('You charge', 'price of an extra');
  await h.type(h.field('You charge'), '1200');
  await h.type(h.field('It costs you'), 'ask Pedro'); await refused('It costs you', 'cost of an extra');
  await h.type(h.field('It costs you'), '800');
  for (const text of ['quince', '15-20', '150']) { await h.type(h.field('Commission %'), text); assert.match(h.sheetText(), /Commission %: The percentage must be a number from 0 to 100, like 15 or 12,5/, text + ': said under the boxes'); await refused('Commission %', 'percent "' + text + '"'); }
  await h.type(h.field('Commission %'), '12,5 %');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.deepEqual([ricci().rent_cents, ricci().commission_bps, ricci().commission_cents, ricci().deposit_cents, ricci().extras], [1000050, 1250, 125006, 200000, [{ id: 'x1', label: 'Boat', cost: 80000, price: 120000 }]]);
});

test('an empty box is not a mistake: a stay with no rent and no deposit yet is saved', async () => {
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.typeDate('First night', typed(day(14))); await h.typeDate('Leaves', typed(day(16)));
  await h.type(h.field('Name'), 'No Price Yet');
  assert.match(h.sheetText(), /No rent set yet/);
  await h.tap(/^Save booking$/);
  await h.closed();
  const b = app.db.bookings.find(x => x.guest_name === 'No Price Yet');
  assert.deepEqual([b.rent_cents, b.commission_bps, b.commission_cents, b.deposit_cents], [0, null, 0, 0]);
});
