// Fault 27 (testers, 1 December 2026): one stay showed two different "Net to you". The sheet opened from the Calendar
// added up only the extras written on the stay itself (boat 1.200, cost 800: net 8.800). The sheet in Operations also
// counted the services added there (airport transfer 480, cost 360: net 8.920). Both are what the guest pays on top of
// the rent: the rule of the database's totals is "the extras of a stay are its own list plus its services that are not
// cancelled" (sql/migrations/040_totals.sql), and the Operations sheet follows it. The Calendar sheet now does too, and
// lists the services with the extras, so the two lines above the net can be followed.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, sleep } from './helpers/app.mjs';
import { stay, day, hands } from './fix-booking-kit.mjs';

const app = await bootApp({ tab: 'calendar', tables: { bookings: [
  stay('b4', 'Smith', day(5), day(12), { rent_cents: 840000, extras: [{ id: 'x1', label: 'Boat day', price: 120000, cost: 80000 }] }),
  stay('b5', 'Only Services', day(14), day(17), { rent_cents: 300000 }),
  stay('b6', 'Plain Stay', day(20), day(23), { rent_cents: 500000, extras: [{ id: 'x2', label: 'Chef', price: 140000, cost: 95000 }] })],
  guest_services: [
    { id: 's4a', workspace_id: WS, booking_id: 'b4', name: 'Airport transfer', date: day(5), time: '14:10:00', provider: 'Taxi Toni', price_cents: 48000, cost_cents: 36000, notes: null, status: 'requested' },
    { id: 's4b', workspace_id: WS, booking_id: 'b4', name: 'Cancelled massage', date: day(6), time: null, provider: null, price_cents: 30000, cost_cents: 20000, notes: null, status: 'cancelled' },
    { id: 's5a', workspace_id: WS, booking_id: 'b5', name: 'Yoga on the terrace', date: day(15), time: null, provider: null, price_cents: 25050, cost_cents: null, notes: null, status: 'confirmed' }] } });
after(() => app.close());
const h = hands(app);
const openSheet = async name => { app.click((await app.until(() => [...app.$$('.main .row')].find(r => r.textContent.includes(name)), name)).querySelector('.grow')); await app.until(() => h.title() === name, 'the sheet of ' + name); return h.sheetText(); };
const close = async () => { app.click(h.sheet().querySelector('.sheet-head button')); await h.closed(); };
const net = text => (text.match(/Net to you\s*(€[\d.,]+)/) || [])[1];
const card = title => [...h.sheet().querySelectorAll('section.card')].map(s => s.textContent.replace(/\s+/g, ' ')).find(x => x.startsWith(title));

test('a stay with an extra and a service: the Calendar sheet counts both, and shows the same net as the Operations sheet', async () => {
  await app.until(() => h.button(/^Add a booking$/, app.doc), 'the calendar');
  app.click(app.$('button[aria-label="Next month"]')); await sleep(60);
  const cal = await openSheet('Smith');
  assert.match(cal, /Extras & services charged€1\.680/, 'boat 1.200 + transfer 480; the cancelled massage is left out');
  assert.match(cal, /Extras & services cost−€1\.160/, '800 + 360');
  assert.equal(net(cal), '€8.920', '8.400 + 1.680 - 1.160');
  const listed = card('Guest services and extras');
  assert.match(listed, /Boat day.*charged €1\.200 · cost €800.*Margin €400/);
  assert.match(listed, /Airport transfer.*charged €480 · cost €360.*Margin €120/, 'the service is listed with the extra, so the sum can be followed');
  assert.doesNotMatch(listed, /massage/, 'a cancelled service is not');
  await h.tap(/^Operations$/);
  const ops = await app.until(() => { const s = h.sheetText(); return /Net to you/.test(s) && !/Edit this booking/.test(s) ? s : null; }, 'the stay in Operations');
  assert.equal(net(ops), net(cal), 'one stay, one net, on both sheets');
  await close();
});

test('a stay with a service and no extra of its own shows the service; a service with no cost counts as costing nothing', async () => {
  const cal = await openSheet('Only Services');
  assert.match(cal, /Extras & services charged€250,50/);
  assert.doesNotMatch(cal, /Extras & services cost/, 'a line of nothing is left out, as on the Operations sheet');
  assert.equal(net(cal), '€3.250,50');
  assert.match(card('Guest services and extras'), /Yoga on the terrace.*charged €250,50 · cost €0/);
  await close();
});

test('a stay without services is shown as before', async () => {
  const cal = await openSheet('Plain Stay');
  assert.match(cal, /Extras & services charged€1\.400/);
  assert.equal(net(cal), '€5.450', '5.000 + 1.400 - 950');
  assert.doesNotMatch(card('Guest services and extras'), /transfer|Yoga/);
  await close();
});
