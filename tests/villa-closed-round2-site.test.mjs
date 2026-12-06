// A villa is closed instead of deleted (decision 19), round 2 of the fix, driven through the real site in a DOM:
//   * Calendar under All villas: a closed villa was one of the villas until the day it was closed. It keeps its calendar
//     and its nights in "X of Y nights booked" for every month that starts on or before that day, stays or not. Only in a
//     later month may it be left out, and only when it has nothing there (no stay, no money of no stay);
//   * Accounts: a closed villa's own accounts (its Net, its expenses, its file for the accountant) can be opened, from its
//     line in "Income by villa" or from "Closed villas"; nothing new can be added there;
//   * a stay of a closed villa does not become a stay to come again: not from the stay form (its dates moved on), not
//     from "Removed and cancelled" (a cancelled or removed stay to come put back), not from an old chat card. Past ones
//     can still be put back;
//   * a villa with no record at all (no stay, expense, job or note) can still be deleted; one with a history only closed;
//   * the Calendar line is "€X income booked this month": it has money of no stay in it too.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, card, answer, WS, sleep } from './helpers/app.mjs';
import { hands, typed } from './fix-booking-kit.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mAdd = (ym, k) => { let [y, m] = ym.split('-').map(Number); m += k; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return y + '-' + String(m).padStart(2, '0'); };
const daysIn = ym => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
const TM = T.slice(0, 7), M1 = mAdd(TM, -1), M2 = mAdd(TM, -2), M3 = mAdd(TM, -3), M4 = mAdd(TM, -4), M5 = mAdd(TM, -5);
const H = i => '00000000-0000-4000-8000-0000000000d' + i;
// Sa Penya was closed on the 15th, three months ago
const CLOSED_AT = M3 + '-15T10:00:00.000Z';
const house = (i, name, short, closed_at) => ({ id: H(i), workspace_id: WS, name, short_name: short, accent: '#2F5D74', sort_order: i, notes: null, photo_path: null, description: null, closed_at });
const stay = (id, h, guest, arrival, departure, more) => Object.assign({ id, workspace_id: WS, house_id: H(h), guest_name: guest, guest_count: 6, status: 'confirmed', friend: false, agency_id: null, arrival, departure,
  rent_cents: 800000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], notes: null, deleted_at: null, source: 'manual', source_channel: 'direct', check_in_time: '15:00', check_out_time: '11:00' }, more || {});
const GONE = new Date(Date.now() - 86400e3).toISOString();
const expense = (id, h, vendor, date, cents) => ({ id, workspace_id: WS, house_id: H(h), category: 'insurance', vendor, description: vendor + ' bill', gross_cents: cents, method: 'transfer', date, invoice_number: null, needs_review: false, deleted_at: null, source: 'manual' });

let next = () => answer('Noted.');
const app = await bootApp({ tab: 'calendar', house: 'all', intake: body => next(body),
  rpc: fn => (fn === 'casa_schema_version' ? 30 : undefined),
  tables: {
    houses: [house(1, 'Can Vell', 'Vell', null), house(2, 'Villa Nova', 'Nova', null), house(3, 'Sa Penya', 'Penya', CLOSED_AT), house(4, 'Es Pi', 'Pi', null)],
    bookings: [
      stay('vell3', 1, 'Familie Weber', M3 + '-03', M3 + '-10'),
      stay('pen5', 3, 'Familie Becker', M5 + '-05', M5 + '-12', { payments: [{ id: 'pb', label: 'Balance', amount: 800000, received: M5 + '-01', due: null }] }),
      stay('penInc', 3, 'Payment received', M1 + '-10', M1 + '-11', { status: 'completed', rent_cents: 50000, source: 'income', guest_count: null, payments: [{ id: 'pi', label: 'Other', amount: 50000, received: M1 + '-10', due: null }] }),
      stay('penCan', 3, 'Dupont cancelled', plus(20), plus(27), { status: 'cancelled' }),
      stay('penGone', 3, 'Removed to come', plus(30), plus(37), { deleted_at: GONE }),
      stay('penOld', 3, 'Removed long ago', M4 + '-01', M4 + '-05', { deleted_at: GONE })],
    expenses: [expense('e-pen', 3, 'Mapfre', M5 + '-20', 30000), expense('e-vell', 1, 'Bob', M3 + '-16', 20000)],
    notes: [{ id: 'n1', workspace_id: WS, house_id: H(4), title: 'Gate', body: 'Gate code 1234', kind: 'note', deleted_at: null, created_at: GONE }],
    contacts: [] } });
after(() => app.close());

const h = hands(app);
const villaHeads = () => app.$$('.main > .card .villa-head').map(v => v.textContent.trim());
const summary = () => (app.$('.calsum') || { textContent: '' }).textContent.replace(/\s+/g, ' ');
const monthBack = async k => { for (let i = 0; i < k; i++) { app.click(app.$('.cal-head .arr[aria-label="Previous month"]')); await sleep(40); } };
const thisMonth = async () => { app.click(app.$('.cal-head .mon')); await sleep(60); };
const nav = async name => { app.click(app.byText('.nav button', new RegExp('^' + name + '$'))); await sleep(60); };

test('Calendar, All villas: a closed villa keeps its calendar and its nights in every month that starts on or before the day it was closed', async () => {
  await app.until(() => villaHeads().length, 'the calendar');
  // this month and last month: after the closing; last month it still has money of no stay, this month nothing
  assert.deepEqual(villaHeads(), ['Can Vell', 'Villa Nova', 'Es Pi'], 'this month: Sa Penya has nothing, so it is left out');
  assert.match(summary(), new RegExp('All villas · 0 of ' + 3 * daysIn(TM) + ' nights booked'));
  await monthBack(1);
  await app.until(() => villaHeads().length === 4, 'last month');
  assert.deepEqual(villaHeads(), ['Can Vell', 'Villa Nova', 'Sa Penya · closed', 'Es Pi'], 'money of no stay there last month: it keeps its line');
  assert.match(summary(), new RegExp('All villas · 0 of ' + 4 * daysIn(M1) + ' nights booked\\s*€500 income booked this month'), summary());
  // two months ago: after the closing, nothing there -> left out
  await monthBack(1);
  await app.until(() => villaHeads().length === 3, 'two months ago');
  assert.deepEqual(villaHeads(), ['Can Vell', 'Villa Nova', 'Es Pi']);
  assert.match(summary(), new RegExp('All villas · 0 of ' + 3 * daysIn(M2) + ' nights booked'));
  // the month it was closed in starts before the closing: it was one of the villas, with no stay that month
  await monthBack(1);
  await app.until(() => villaHeads().length === 4, 'the month it was closed');
  assert.deepEqual(villaHeads(), ['Can Vell', 'Villa Nova', 'Sa Penya · closed', 'Es Pi']);
  assert.match(summary(), new RegExp('All villas · 7 of ' + 4 * daysIn(M3) + ' nights booked\\s*€8\\.000 income booked this month'), summary());
  // the month before that: no stay there either, and still one of the villas
  await monthBack(1);
  await app.until(() => /All villas · 0 of/.test(summary()), 'four months ago');
  assert.deepEqual(villaHeads(), ['Can Vell', 'Villa Nova', 'Sa Penya · closed', 'Es Pi']);
  assert.match(summary(), new RegExp('All villas · 0 of ' + 4 * daysIn(M4) + ' nights booked'));
  await thisMonth();
});

test('Accounts: a closed villa\'s own accounts can be opened, from its line or from Closed villas, and nothing new can be added there', async () => {
  await nav('Accounts');
  await app.until(() => /Income by villa/.test(app.text()), 'Accounts');
  await h.tap(/^All time$/, app.doc);
  const row = await app.until(() => app.$('.main .closed-row'), 'the line of Sa Penya');
  assert.match(row.textContent.replace(/\s+/g, ' '), /Sa Penya · closed\s*€8\.500/);
  const shut = () => app.$('.main .closed-villas');
  assert.match(shut().textContent, /Closed villas — open the accounts of one:\s*Penya/);
  app.click(row);
  const strip = await app.until(() => app.$('.main .closed-view'), 'the accounts of Sa Penya');
  assert.match(strip.textContent, /^Sa Penya · closed\. Its accounts, to look at: nothing new can be added to it\.All villas$/);
  const main = () => app.$('.main').textContent.replace(/\s+/g, ' ');
  assert.match(main(), /All time · Sa Penya · closed/);
  assert.match(main(), /Income booked\s*€8\.500/);
  assert.match(main(), /Expenses\s*−€300/);
  assert.match(main(), /Mapfre/);
  assert.ok(!/Bob/.test(main()), 'only its own expenses');
  assert.ok(!app.$$('.main button').some(b => /^Add an expense$/.test(b.textContent.trim())), 'nothing new can be added to it');
  assert.ok(!app.$('.main .closed-villas') && !/Income by villa/.test(main()), 'its own view, not the list of villas');
  // its file for the accountant: its own expenses only
  app.click(app.byText('.main button', /^Export for Excel$/));
  await app.until(() => /^1 lines for All time/.test(h.toast()), 'the file of Sa Penya: ' + h.toast());
  // back to All villas, then the same accounts from Closed villas
  app.click([...strip.querySelectorAll('button')].find(b => /^All villas$/.test(b.textContent.trim())));
  await app.until(() => !app.$('.main .closed-view') && /Income by villa/.test(app.text()), 'All villas again');
  app.click([...shut().querySelectorAll('button')].find(b => /^Penya$/.test(b.textContent.trim())));
  await app.until(() => app.$('.main .closed-view'), 'the accounts of Sa Penya from Closed villas');
  assert.deepEqual(app.$$('.pills .pill').map(p => p.textContent.trim()), ['All villas', 'Vell', 'Nova', 'Pi'], 'it is not a villa button: nothing new is offered for it');
  // a villa button leaves its accounts
  app.click(app.byText('.pills .pill', /^Vell$/)); await sleep(60);
  await app.until(() => !app.$('.main .closed-view'), 'the accounts of Can Vell');
  app.click(app.byText('.pills .pill', /^All villas$/)); await sleep(60);
});

test('a stay of a closed villa does not become a stay to come again: not from the stay form, not from Removed and cancelled', async () => {
  // the stay form: its dates moved on into the weeks ahead
  await nav('Calendar');
  await monthBack(5);
  await app.until(() => villaHeads().includes('Sa Penya · closed'), 'five months ago');
  const penya = app.$$('.main > .card').find(c => c.querySelector('.villa-head') && /Sa Penya/.test(c.querySelector('.villa-head').textContent));
  const cell = n => [...penya.querySelectorAll('.day')].find(d => !d.classList.contains('out') && d.firstElementChild.textContent.trim() === String(n));
  app.click(cell(6));
  await app.until(() => app.$('.scrim') && /Familie Becker/.test(app.$('.scrim').textContent), 'the stay sheet');
  await h.tap(/^Edit this booking$/);
  await app.until(() => h.title() === 'Edit this booking', 'the stay form');
  const before = h.writes().length;
  await h.typeDate('First night', typed(plus(40)));
  await h.typeDate('Leaves', typed(plus(47)));
  await h.tap(/^Save booking$/);
  await app.until(() => /Sa Penya is closed, so it takes no stay to come\. Reopen it in Settings, Villas, to book it again\./.test(h.toast()), 'the message: ' + h.toast());
  assert.equal(h.writes().length, before, 'nothing written');
  assert.equal(app.db.bookings.find(b => b.id === 'pen5').arrival, M5 + '-05');
  app.click(app.$$('.scrim .sheet-head button').pop()); await h.closed();
  await thisMonth();
  // Removed and cancelled: a cancelled or removed stay to come is not put back; a past removed one is
  app.click(app.byText('button', /^Settings$/));
  await app.until(() => app.$('.full'), 'Settings');
  app.click(app.$$('.full .chip').find(c => c.textContent.trim() === 'Removed and cancelled'));
  const tab = () => (app.$('.full') || { textContent: '' }).textContent.replace(/\s+/g, ' ');
  await app.until(() => /Removed to come/.test(tab()) && /Dupont cancelled/.test(tab()), 'the list');
  const putBack = name => { const r = app.$$('.full .row').find(x => x.textContent.includes(name)); return [...r.querySelectorAll('button')].find(b => /^Put back$/.test(b.textContent.trim())); };
  for (const name of ['Dupont cancelled', 'Removed to come']) {
    const n = h.writes().length;
    app.click(putBack(name));
    await app.until(() => /Sa Penya is closed, so it takes no stay to come/.test(h.toast()), 'the message for ' + name);
    await sleep(40);
    assert.equal(h.writes().length, n, name + ': nothing written');
  }
  assert.equal(app.db.bookings.find(b => b.id === 'penCan').status, 'cancelled');
  assert.ok(app.db.bookings.find(b => b.id === 'penGone').deleted_at);
  app.click(putBack('Removed long ago'));
  await app.until(() => app.db.bookings.find(b => b.id === 'penOld').deleted_at === null, 'a past stay of it is put back');
  app.click(app.$('.full .sheet-head button, .full .back, .titlebar button[aria-label="Back"]') || app.byText('button', /^Done$|^Close$|^Back$/));
  await sleep(60);
});

test('an old chat card cannot move a stay into a closed villa, nor make one of its stays a stay to come', async () => {
  await nav('Chat');
  next = () => card('update_booking', { booking_id: 'vell3', house_id: H(3) }, 'Move the Webers to Sa Penya');
  await app.send('Move the Webers to Sa Penya');
  let c = await app.until(() => app.cards().find(x => /Move the Webers/.test(x.textContent)), 'the card');
  let n = h.writes().length;
  app.click(app.cardButton(c, /Apply the change|Confirm/));
  await app.until(() => /Sa Penya is closed\. Reopen it in Settings, Villas, to book it again\./.test(h.toast()), 'the message: ' + h.toast());
  assert.equal(h.writes().length, n);
  assert.equal(app.db.bookings.find(b => b.id === 'vell3').house_id, H(1));
  next = () => card('update_booking', { booking_id: 'penCan', status: 'confirmed' }, 'Dupont confirmed again');
  await app.send('The Duponts are coming after all, confirm them');
  c = await app.until(() => app.cards().find(x => /Dupont confirmed again/.test(x.textContent)), 'the card');
  n = h.writes().length;
  app.click(app.cardButton(c, /Apply the change|Confirm/));
  await app.until(() => /Sa Penya is closed, so it takes no stay to come/.test(h.toast()), 'the message: ' + h.toast());
  assert.equal(h.writes().length, n);
  assert.equal(app.db.bookings.find(b => b.id === 'penCan').status, 'cancelled');
});

test('a villa with no record at all can still be deleted; one with a history, or a note, is only closed', async () => {
  app.click(app.byText('button', /^Settings$/));
  await app.until(() => app.$('.full'), 'Settings');
  app.click(app.$$('.full .chip').find(c => c.textContent.trim() === 'Villas'));
  const editVilla = async name => {
    const row = await app.until(() => app.$$('.full section.card .row').find(r => r.querySelector('.t') && r.querySelector('.t').textContent.trim() === name), 'the villa ' + name);
    app.click([...row.querySelectorAll('button')].find(b => /^Edit$/.test(b.textContent.trim())));
    await app.until(() => h.sheet() && /Save villa/.test(h.sheetText()), 'the villa form');
  };
  const buttons = () => [...h.sheet().querySelectorAll('button')].map(b => b.textContent.trim());
  // a villa with stays and expenses: Close only
  await editVilla('Can Vell');
  await sleep(60);
  assert.ok(buttons().includes('Close villa') && !buttons().includes('Delete this villa'), buttons().join(' | '));
  app.click(app.$$('.scrim .sheet-head button').pop()); await h.closed();
  // a villa with only a note: Close only
  await editVilla('Es Pi');
  await sleep(80);
  assert.ok(buttons().includes('Close villa') && !buttons().includes('Delete this villa'), 'a note is a record: ' + buttons().join(' | '));
  app.click(app.$$('.scrim .sheet-head button').pop()); await h.closed();
  // a villa with nothing: Close, or Delete
  await editVilla('Villa Nova');
  await app.until(() => buttons().includes('Delete this villa'), 'Delete for a villa with no record');
  assert.ok(buttons().includes('Close villa'));
  await h.tap(/^Delete this villa$/);
  await app.until(() => /Delete Villa Nova\?/.test(h.sheetText()), 'the question');
  assert.match(h.sheetText(), /It has no stays, expenses, jobs or notes, so nothing else goes with it\./);
  assert.doesNotMatch(h.sheetText(), /income disappears|Bookings: \d/);
  await h.tap(/^Yes, continue$/);
  await h.type(app.$$('.scrim .sheet input').pop(), 'Villa Nova');
  await h.tap(/^Permanently delete$/);
  await app.until(() => !app.db.houses.some(x => x.id === H(2)), 'the villa to be deleted');
  assert.deepEqual(app.log.writes.filter(w => w.op === 'delete').map(w => [w.table, w.id]), [['houses', H(2)]]);
});
