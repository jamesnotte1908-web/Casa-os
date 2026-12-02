// Faults 3 and 23 (both testers, 1 December 2026): choosing ANOTHER agency in the stay form kept the first agency's
// percentage. The app itself had put "12" in the box for White Angel; when Ibiza Lux (usually 20%) was chosen the box
// still said 12 and the stay was saved for Ibiza Lux at 12%: a commission that is nobody's.
// The percent the app filled in now follows the agency. A percent the owner typed himself is left alone, as before.
// The sum is unchanged: commission = rent x the percent in the box.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, sleep } from './helpers/app.mjs';
import { stay, day, typed, hands } from './fix-booking-kit.mjs';

const AG = [{ id: 'ag1', workspace_id: WS, name: 'White Angel', commission_bps: 1200 }, { id: 'ag2', workspace_id: WS, name: 'Ibiza Lux', commission_bps: 2000 }, { id: 'ag3', workspace_id: WS, name: 'No Rate Agency', commission_bps: null }];
const app = await bootApp({ tab: 'calendar', tables: { agencies: AG, bookings: [
  stay('b1', 'Usual Percent', day(3), day(10), { agency_id: 'ag1', commission_bps: 1200, commission_cents: 96000 }),
  stay('b2', 'Own Percent', day(12), day(19), { agency_id: 'ag1', commission_bps: 1000, commission_cents: 80000 })] } });
after(() => app.close());
const h = hands(app);
const row = id => app.db.bookings.find(b => b.id === id);
const named = name => app.db.bookings.find(b => b.guest_name === name);
const edit = async name => { await h.tap(/^Edit$/, await app.until(() => [...app.$$('.main .row')].find(r => r.textContent.includes(name)), name)); await app.until(() => h.title() === 'Edit this booking', 'the form'); };
const pct = () => h.field('Commission %').value;

test('fault 3: an existing stay, another agency chosen: the box and the commission saved are the new agency\'s', async () => {
  await app.until(() => h.button(/^Add a booking$/, app.doc), 'the calendar');
  app.click(app.$('button[aria-label="Next month"]')); await sleep(60);
  await edit('Usual Percent');
  assert.equal(pct(), '12');
  await h.type(h.field('Rent for the stay'), '9.500,50');
  await h.choose(h.field('Agency'), 'ag2');
  assert.equal(pct(), '20', 'the box follows the agency');
  assert.match(h.sheetText(), /Commission €1\.900,10 · you keep €7\.600,40/);
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.deepEqual([row('b1').agency_id, row('b1').commission_bps, row('b1').commission_cents, row('b1').rent_cents], ['ag2', 2000, 190010, 950050]);
});

test('fault 23: a new stay, first one agency then another: saved at the percent of the agency chosen last', async () => {
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.typeDate('First night', typed(day(21))); await h.typeDate('Leaves', typed(day(27)));
  await h.type(h.field('Name'), 'Novak'); await h.type(h.field('Rent for the stay'), '12.345,67'); await h.chip('Confirmed');
  await h.choose(h.field('Agency'), 'ag1');
  assert.equal(pct(), '12');
  await h.choose(h.field('Agency'), 'ag2');
  assert.equal(pct(), '20');
  await h.tap(/^Save booking$/);
  await h.closed();
  const b = named('Novak');
  assert.deepEqual([b.agency_id, b.commission_bps, b.commission_cents, b.rent_cents], ['ag2', 2000, 246913, 1234567]);
});

test('a percent he agreed himself is not replaced: 10% with White Angel stays 10% when the agency is changed', async () => {
  await edit('Own Percent');
  assert.equal(pct(), '10');
  await h.choose(h.field('Agency'), 'ag2');
  assert.equal(pct(), '10', 'his own figure is left alone');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.deepEqual([row('b2').agency_id, row('b2').commission_bps, row('b2').commission_cents], ['ag2', 1000, 80000]);
});

test('typed over the usual percent, then another agency: his figure stays. An agency with no usual percent empties a box the app filled', async () => {
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.choose(h.field('Agency'), 'ag1');
  await h.type(h.field('Commission %'), '8');
  await h.choose(h.field('Agency'), 'ag2');
  assert.equal(pct(), '8');
  await h.choose(h.field('Agency'), '');                          // direct: no commission, as before
  assert.equal(pct(), '');
  await h.choose(h.field('Agency'), 'ag2');
  assert.equal(pct(), '20');
  await h.choose(h.field('Agency'), 'ag3');
  assert.equal(pct(), '', 'the 20 was Ibiza Lux\'s, not this agency\'s');
  app.click(h.sheet().querySelector('.sheet-head button'));
  await h.closed();
});
