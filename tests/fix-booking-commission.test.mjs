// Fault 33 (testers, 1 December 2026): a stay whose recorded commission is not its percentage of the rent (rent 30.000,
// 15%, commission recorded 4.000: such a record comes from outside the forms, an import or an amount agreed with the
// agency). The stay sheet printed "Agency commission (15%)  -4.000", which is not 15%. And the form showed 4.500 and
// wrote 4.500 on Save with nothing changed: the net of the stay moved by 500 without a word.
// Every total in the app uses the recorded amount. The sheet now shows the percent only when the amount IS that percent,
// and the form shows and keeps the recorded amount until the rent, the percent or the agency is changed in it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, sleep } from './helpers/app.mjs';
import { stay, day, hands } from './fix-booking-kit.mjs';

const app = await bootApp({ tab: 'calendar', tables: { agencies: [{ id: 'ag1', workspace_id: WS, name: 'Ibiza Luxury', commission_bps: 1500 }, { id: 'ag2', workspace_id: WS, name: 'Also Fifteen', commission_bps: 1500 }], bookings: [
  stay('b-odd', 'Hohenlohe', day(3), day(10), { rent_cents: 3000000, agency_id: 'ag1', commission_bps: 1500, commission_cents: 400000 }),
  stay('b-pct', 'Plain Percent', day(12), day(15), { rent_cents: 800000, agency_id: 'ag1', commission_bps: 1200, commission_cents: 96000 }),
  stay('b-amt', 'Amount Only', day(17), day(20), { rent_cents: 1000000, agency_id: 'ag1', commission_bps: null, commission_cents: 250000 })] } });
after(() => app.close());
const h = hands(app);
const row = id => app.db.bookings.find(b => b.id === id);
const money = id => [row(id).rent_cents, row(id).commission_bps, row(id).commission_cents];
const listRow = name => app.until(() => [...app.$$('.main .row')].find(r => r.textContent.includes(name)), name);
const edit = async name => { await h.tap(/^Edit$/, await listRow(name)); await app.until(() => h.title() === 'Edit this booking', 'the form'); };
const openSheet = async name => { app.click((await listRow(name)).querySelector('.grow')); await app.until(() => h.title() === name, 'the sheet of ' + name); return h.sheetText(); };
const close = async () => { app.click(h.sheet().querySelector('.sheet-head button')); await h.closed(); };

test('the stay sheet shows the percent only beside an amount that is that percent', async () => {
  await app.until(() => h.button(/^Add a booking$/, app.doc), 'the calendar');
  app.click(app.$('button[aria-label="Next month"]')); await sleep(60);
  const odd = await openSheet('Hohenlohe');
  assert.match(odd, /Agency commission−€4\.000/, 'the recorded amount, and no "(15%)" beside it');
  assert.match(odd, /Net to you€26\.000/);
  await close();
  assert.match(await openSheet('Plain Percent'), /Agency commission \(12%\)−€960/);
  await close();
});

test('Edit, then Save with nothing changed: the commission is as it was', async () => {
  await edit('Hohenlohe');
  assert.match(h.sheetText(), /Commission €4\.000 \(as recorded\) · you keep €26\.000/, 'the form shows what is recorded');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.deepEqual(money('b-odd'), [3000000, 1500, 400000]);
});

test('something else changed (the number of guests): still as it was. The rent or the percent changed: worked out anew', async () => {
  await edit('Hohenlohe');
  await h.type(h.field('Guests'), '9');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.equal(row('b-odd').guest_count, 9);
  assert.deepEqual(money('b-odd'), [3000000, 1500, 400000]);
  await edit('Hohenlohe');
  await h.type(h.field('Commission %'), '10');
  assert.match(h.sheetText(), /Commission €3\.000 · you keep €27\.000/, 'he sees the new figure before he saves');
  await h.type(h.field('Commission %'), '15');
  assert.match(h.sheetText(), /Commission €4\.000 \(as recorded\)/, 'put back to what it was: as recorded again');
  await h.choose(h.field('Agency'), 'ag2');
  assert.match(h.sheetText(), /Commission €4\.500 · you keep €25\.500/, 'another agency: the amount agreed with the first one is not carried over');
  await h.choose(h.field('Agency'), 'ag1');
  await h.type(h.field('Rent for the stay'), '20000');
  assert.match(h.sheetText(), /Commission €3\.000 · you keep €17\.000/);
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.deepEqual(money('b-odd'), [2000000, 1500, 300000]);
});

test('a commission recorded as an amount with no percent is not wiped by a Save', async () => {
  await edit('Amount Only');
  assert.match(h.sheetText(), /Commission €2\.500 \(as recorded\) · you keep €7\.500/);
  await h.type(h.field('Name'), 'Amount Only Renamed');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.equal(row('b-amt').guest_name, 'Amount Only Renamed');
  assert.deepEqual(money('b-amt'), [1000000, null, 250000]);
});

test('an ordinary stay is saved as before: rent x percent', async () => {
  await edit('Plain Percent');
  assert.match(h.sheetText(), /Commission €960 · you keep €7\.040/); assert.doesNotMatch(h.sheetText(), /as recorded/);
  await h.type(h.field('Rent for the stay'), '8.500,50');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.deepEqual(money('b-pct'), [850050, 1200, 102006]);
});
