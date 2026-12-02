// What the Calendar hands to the "Those dates are taken" question and to the booking form (testers' fault 7, the part
// that was in site/screens.js), and the grey days of the next month (their fault 10).
// When the testers ran it, "All villas" was ONE grid and two taps on it always meant the first villa: free nights in
// the second villa were called taken because the first villa had a guest. Since the Calendar is one calendar per villa
// (1 December 2026) the taps belong to the villa whose calendar was tapped. These checks pass on that Calendar as it
// is; they are here so that it stays so. What is left of fault 7 is in the booking form itself (site/forms.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const MONTH = T.slice(0, 7);
const day = n => MONTH + '-' + String(n).padStart(2, '0');
const [Y, M] = MONTH.split('-').map(Number);
const DAYS = new Date(Date.UTC(Y, M, 0)).getUTCDate();
const NEXT = M === 12 ? (Y + 1) + '-01' : Y + '-' + String(M + 1).padStart(2, '0');
const H1 = '00000000-0000-4000-8000-0000000000c1', H2 = '00000000-0000-4000-8000-0000000000c2';
const house = (id, name, short, accent, i) => ({ id, workspace_id: WS, name, short_name: short, accent, sort_order: i, notes: null, photo_path: null });
const stay = (id, h, guest, a, d) => ({ id, workspace_id: WS, house_id: h, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: day(a), departure: day(d), rent_cents: 800000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' });
const app = await bootApp({ tab: 'calendar', house: 'all', tables: {
  houses: [house(H1, 'Villa Uno', 'Uno', '#2F5D74', 0), house(H2, 'Casa Dos', 'Dos', '#6F7B45', 1)],
  bookings: [stay('u1', H1, 'Guest In Uno', 5, 12), stay('d1', H2, 'Guest In Dos', 8, 15)] } });
after(() => app.close());

const cards = () => app.$$('.main > .card').filter(c => c.querySelector('.villa-head'));
const cardOf = name => cards().find(c => c.querySelector('.villa-head').textContent.trim() === name);
const cell = (card, n) => [...card.querySelectorAll('.day')].find(d => !d.classList.contains('out') && d.firstElementChild.textContent.trim() === String(n));
const grey = (card, n) => [...card.querySelectorAll('.day.out')].filter(d => d.firstElementChild.textContent.trim() === String(n)).pop();
const sheet = () => app.$('.scrim .sheet');
const title = () => sheet() && sheet().querySelector('.sheet-head h2').textContent.trim();
const villaChosen = () => [...[...sheet().querySelectorAll('.field')].find(f => f.querySelector('.label').textContent.trim() === 'Villa').querySelectorAll('.chip.on')].map(c => c.textContent.trim());
const closeSheet = async () => { app.click(sheet().querySelector('.sheet-head button')); await app.until(() => !sheet(), 'the sheet to close'); };

test('nights that are free in the second villa are not called taken because the first villa has a guest', async () => {
  await app.until(() => cards().length === 2, 'two calendars');
  app.click(cell(cardOf('Casa Dos'), 2));
  await app.until(() => /First night/.test(cardOf('Casa Dos').textContent), 'the first night in Casa Dos');
  app.click(cell(cardOf('Casa Dos'), 6));     // the 2nd to the 6th: Uno has a guest from the 5th, Dos is free until the 8th
  await app.until(() => sheet(), 'a sheet');
  assert.equal(title(), 'New booking', 'the form, with no "Those dates are taken" question');
  assert.deepEqual(villaChosen(), ['Dos'], 'for the villa whose calendar was tapped');
  app.click(app.byText('.scrim .btn.primary', /^Save booking$/));
  await app.until(() => app.db.bookings.length === 3, 'the stay to be saved');
  const b = app.db.bookings[2];
  assert.deepEqual([b.house_id, b.arrival, b.departure], [H2, day(2), day(7)]);
  await app.until(() => !sheet(), 'the form to close');
});

test('the same taps on the first villa ask about that villa\'s guest, and the form that follows is for that villa', async () => {
  app.click(cell(cardOf('Villa Uno'), 2));
  await app.until(() => /First night/.test(cardOf('Villa Uno').textContent), 'the first night in Villa Uno');
  app.click(cell(cardOf('Villa Uno'), 6));
  await app.until(() => sheet(), 'a sheet');
  assert.equal(title(), 'Those dates are taken');
  assert.match(sheet().textContent, /Guest In Uno/);
  assert.doesNotMatch(sheet().textContent, /Guest In Dos/, 'only the stays of the villa that was tapped');
  app.click(app.byText('.scrim button', /^Put both in at the same time$/));
  await app.until(() => title() === 'New booking', 'the booking form');
  assert.deepEqual(villaChosen(), ['Uno']);
  await closeSheet();
  await sleep(40);
  assert.equal(app.db.bookings.length, 3, 'nothing was saved by asking');
});

test('fault 10: with a first night chosen, a grey day of the next month is the last night', async () => {
  // the last week of the month shows the first days of the next month in grey, unless the month ends on a Sunday
  const last = new Date(Date.UTC(Y, M, 0)).getUTCDay();
  if (last === 0) return;
  app.click(cell(cardOf('Casa Dos'), DAYS));
  await app.until(() => /First night/.test(cardOf('Casa Dos').textContent), 'the last day of the month as a first night');
  app.click(grey(cardOf('Casa Dos'), 1));
  await app.until(() => title() === 'New booking', 'the booking form');
  assert.deepEqual(villaChosen(), ['Dos']);
  app.click(app.byText('.scrim .btn.primary', /^Save booking$/));
  await app.until(() => app.db.bookings.length === 4, 'the stay to be saved');
  const b = app.db.bookings[3];
  assert.deepEqual([b.house_id, b.arrival, b.departure], [H2, day(DAYS), NEXT + '-02'], 'the last night of this month and the first of the next');
});
