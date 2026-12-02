// James, 1 December 2026, about the Calendar with "All villas" chosen: "just have one for each villa so no overlap".
// The one grid that mixed every villa put two guests of two villas on one day ("+1"), and a stay tapped in on it went
// to the first villa without saying so. Now each villa has its own month, one under the other, and a stay tapped in on
// a villa's grid is a stay of that villa.
// Two faults the testers found in the same taps are closed with it: a stay could not start on the day another guest
// leaves (fault 11), and could not run from one month into the next by tapping (fault 10).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const MONTH = T.slice(0, 7);
const day = n => MONTH + '-' + String(n).padStart(2, '0');
const [Y, M] = MONTH.split('-').map(Number);
const DAYS = new Date(Date.UTC(Y, M, 0)).getUTCDate();
const NEXT = M === 12 ? (Y + 1) + '-01' : Y + '-' + String(M + 1).padStart(2, '0');
const H1 = '00000000-0000-4000-8000-0000000000c1', H2 = '00000000-0000-4000-8000-0000000000c2', H3 = '00000000-0000-4000-8000-0000000000c3';
const house = (id, name, short, accent, i) => ({ id, workspace_id: WS, name, short_name: short, accent, sort_order: i, notes: null, photo_path: null });
const stay = (id, h, guest, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: h, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: day(a), departure: day(d), rent_cents: 9600000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }, more || {});
const app = await bootApp({ tab: 'calendar', house: 'all', tables: {
  houses: [house(H1, 'Can Xumeu', 'Xumeu', '#2F5D74', 0), house(H2, 'Villa Sa Punta', 'Sa Punta', '#6F7B45', 1), house(H3, 'Sa Talaia Estate', 'Sa Talaia', '#A0495F', 2)],
  // the 6th to the 9th are nights with a guest in the first villa AND one in the second
  bookings: [stay('x1', H1, 'Henderson party', 3, 10), stay('p1', H2, 'Lord Ashcombe', 6, 12, { rent_cents: 4000000 }), stay('p2', H2, 'Famille de Villeneuve', 14, 18, { status: 'option', rent_cents: 2500000 })] } });
after(() => app.close());

const cards = () => app.$$('.main > .card').filter(c => c.querySelector('.villa-head'));
const cardOf = name => cards().find(c => c.querySelector('.villa-head').textContent.trim() === name);
const cell = (card, n) => [...card.querySelectorAll('.day')].find(d => !d.classList.contains('out') && d.firstElementChild.textContent.trim() === String(n));
const sheetGone = () => app.until(() => !app.$('.scrim'), 'the sheet to close');

test('with "All villas", each villa has its own month and no day mixes two villas', async () => {
  await app.until(() => cards().length === 3, 'three calendars');
  assert.deepEqual(cards().map(c => c.querySelector('.villa-head').textContent.trim()), ['Can Xumeu', 'Villa Sa Punta', 'Sa Talaia Estate']);
  assert.equal(app.$$('.day .gc').length, 0, 'no "+1": a night with a guest in two villas is two different calendars');
  assert.equal(cell(cardOf('Can Xumeu'), 7).querySelector('.gn').textContent, 'Henderson');
  assert.equal(cell(cardOf('Villa Sa Punta'), 7).querySelector('.gn').textContent, 'Ashcombe');
  assert.equal(cell(cardOf('Sa Talaia Estate'), 7).querySelector('.gn'), null, 'the third villa is free that night');
  // each villa says its own nights and its own rent; the line for all villas adds them up
  assert.match(cardOf('Can Xumeu').textContent, new RegExp('7 of ' + DAYS + ' nights booked\\s*€96\\.000 in stays that start this month'));
  assert.match(cardOf('Villa Sa Punta').textContent, new RegExp('10 of ' + DAYS + ' nights booked\\s*€40\\.000 in stays that start this month'), 'the option fills nights but is not income yet');
  assert.match(cardOf('Sa Talaia Estate').textContent, new RegExp('0 of ' + DAYS + ' nights booked\\s*€0 in stays that start this month'));
  assert.match(app.$('.calsum').textContent, new RegExp('17 of ' + DAYS * 3 + ' nights booked\\s*€136\\.000 in stays that start this month'));
  assert.equal(app.$$('.cal-head').length, 1, 'one month and one pair of arrows for all of them');
});

test('a stay tapped in on a villa\'s calendar is a stay of that villa', async () => {
  app.click(cell(cardOf('Sa Talaia Estate'), 20));
  await app.until(() => /First night/.test(cardOf('Sa Talaia Estate').textContent), 'the first night in the third villa');
  assert.ok(!/First night/.test(cardOf('Can Xumeu').textContent), 'the other calendars are not waiting for a tap');
  app.click(cell(cardOf('Sa Talaia Estate'), 24));
  const save = await app.until(() => app.byText('.scrim .btn.primary', /^Save booking$/), 'the booking form');
  app.click(save);
  await app.until(() => app.db.bookings.length === 4, 'the stay to be saved');
  const b = app.db.bookings[3];
  assert.deepEqual([b.house_id, b.arrival, b.departure], [H3, day(20), day(25)], 'it used to be saved on the first villa of the list');
  await sheetGone();
});

test('the day a guest leaves can be the first night of the next guest', async () => {
  // the Hendersons leave Can Xumeu on the 10th
  app.click(cell(cardOf('Can Xumeu'), 10));
  await app.until(() => /First night/.test(cardOf('Can Xumeu').textContent), 'the 10th as a first night (it used to open the leaving guest)');
  assert.equal(app.$('.scrim'), null);
  app.click(app.byText('.strip.ink button', /^Cancel$/));
  await app.until(() => !app.$('.strip.ink'), 'the tap taken back');
  // a night somebody sleeps there still opens that stay
  app.click(cell(cardOf('Can Xumeu'), 5));
  await app.until(() => app.$('.scrim') && /Henderson party/.test(app.$('.scrim').textContent), 'the stay sheet');
  app.click(app.$$('.scrim .sheet-head button').pop());
  await sheetGone();
});

test('a stay can start in one month and end in the next', async () => {
  app.click(cell(cardOf('Sa Talaia Estate'), DAYS));
  await app.until(() => /First night/.test(cardOf('Sa Talaia Estate').textContent), 'the last day of the month as a first night');
  app.click(app.$('.cal-head .arr[aria-label="Next month"]'));
  await app.until(() => cardOf('Sa Talaia Estate') && /First night/.test(cardOf('Sa Talaia Estate').textContent) && !/Henderson/.test(cardOf('Can Xumeu').textContent), 'the next month, still waiting for the last night');
  app.click(cell(cardOf('Sa Talaia Estate'), 4));
  const save = await app.until(() => app.byText('.scrim .btn.primary', /^Save booking$/), 'the booking form');
  app.click(save);
  await app.until(() => app.db.bookings.length === 5, 'the stay to be saved');
  const b = app.db.bookings[4];
  assert.deepEqual([b.house_id, b.arrival, b.departure], [H3, day(DAYS), NEXT + '-05']);
  await sheetGone();
  app.click(app.$('.cal-head .mon'));        // back to this month
  await app.until(() => /Henderson/.test(cardOf('Can Xumeu').textContent), 'this month again');
});

test('with one villa chosen there is one calendar, as before', async () => {
  app.click(app.byText('.pills .pill', /^Sa Punta$/));
  await app.until(() => app.$$('.main .wk .dh').length === 7, 'one grid');
  assert.equal(cards().length, 0, 'no villa heading: the villa is the one chosen at the top');
  assert.match(app.$('.main').textContent, new RegExp('10 of ' + DAYS + ' nights booked\\s*€40\\.000 in stays that start this month'));
  assert.ok(/Lord Ashcombe/.test(app.$('.legend.stays').textContent) && !/Henderson/.test(app.$('.main').textContent), 'only that villa\'s guests');
});
