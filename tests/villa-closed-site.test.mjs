// A villa is closed instead of deleted (James, 5 December 2026, decision 19 of the 39 faults). Once migration 008 has
// run, the rows carry closed_at and the site switches from "Delete this villa" to "Close villa":
//   * a closed villa keeps its past: its stays show in the calendar months they were in, its income in Accounts;
//   * it is offered for nothing new: no button at the top, not in the stay or expense form, not on a chat card;
//   * it cannot be closed while it has stays to come, and the owner is told which ones;
//   * closing is a change to the villa (closed_at), never a delete, and a closed villa can be reopened.
// Driven through the real site in a DOM (tests/helpers/app.mjs).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, card, answer, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const LAST = Number(T.slice(0, 4)) - 1;
const PREV = (() => { const [y, m] = T.split('-').map(Number); return (m === 1 ? y - 1 : y) + '-' + String(m === 1 ? 12 : m - 1).padStart(2, '0'); })();
const H = i => '00000000-0000-4000-8000-0000000000c' + i;
const house = (i, name, short, closed_at) => ({ id: H(i), workspace_id: WS, name, short_name: short, accent: '#2F5D74', sort_order: i, notes: null, photo_path: null, description: null, closed_at });
const stay = (id, h, guest, arrival, departure, more) => Object.assign({ id, workspace_id: WS, house_id: H(h), guest_name: guest, guest_count: 6, status: 'confirmed', friend: false, agency_id: null, arrival, departure,
  rent_cents: 950000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], notes: null, deleted_at: null, source: 'manual', source_channel: 'direct', check_in_time: '15:00', check_out_time: '11:00' }, more || {});
const paid = (amount, on) => [{ id: 'p-' + on, label: 'Balance', amount, received: on, due: null }];

let next = () => answer('Noted.');
const app = await bootApp({ tab: 'chat', house: 'all', intake: body => next(body), tables: {
  houses: [house(1, 'Can Vell', 'Vell', null), house(2, 'Villa Nova', 'Nova', null), house(3, 'Sa Penya', 'Penya', '2026-06-30T10:00:00.000Z')],
  bookings: [
    stay('old1', 1, 'Familie Weber', LAST + '-08-01', LAST + '-08-08', { payments: paid(950000, LAST + '-07-20') }),
    stay('fut1', 1, 'Petrov family', plus(10), plus(17)),
    stay('opt1', 1, 'Lindqvist', plus(40), plus(47), { status: 'option' }),
    stay('can1', 1, 'Dupont', plus(20), plus(27), { status: 'cancelled' }),
    stay('gone1', 1, 'Removed guest', plus(50), plus(57), { deleted_at: '2026-11-01T10:00:00.000Z' }),
    stay('nova1', 2, 'Rossi family', LAST + '-09-01', LAST + '-09-08', { rent_cents: 500000 }),
    stay('pen1', 3, 'Familie Becker', PREV + '-10', PREV + '-17', { rent_cents: 800000, payments: paid(800000, PREV + '-05') }),
    stay('pen0', 3, 'Old guest', LAST + '-07-01', LAST + '-07-08', { rent_cents: 700000 })] } });
after(() => app.close());

const sheet = () => app.$$('.scrim .sheet').pop();
const sheetText = () => (sheet() ? sheet().textContent.replace(/\s+/g, ' ') : '');
const pills = () => app.$$('.pills .pill').map(p => p.textContent.trim());
const chipsOf = label => { const f = [...sheet().querySelectorAll('.field')].find(x => x.querySelector('.label') && x.querySelector('.label').textContent.trim() === label); return [...f.querySelectorAll('.chip')].map(c => c.textContent.trim()); };
const tap = async (re, scope) => { const b = await app.until(() => [...(scope || sheet() || app.doc).querySelectorAll('button')].find(x => re.test(x.textContent.trim())), 'the button ' + re); app.click(b); await sleep(40); };
const nav = async name => { app.click(app.byText('.nav button', new RegExp('^' + name + '$'))); await sleep(60); };
const closeSheet = async () => { app.click(app.$$('.scrim .sheet-head button').pop()); await app.until(() => !app.$('.scrim'), 'the sheet to close'); };
const toast = () => (app.$('.toast') || { textContent: '' }).textContent;
const villaHeads = () => app.$$('.main > .card .villa-head').map(v => v.textContent.trim());

test('a closed villa has no button at the top, and the chat is told it is closed', async () => {
  await app.until(() => pills().length, 'the villa buttons');
  assert.deepEqual(pills(), ['All villas', 'Vell', 'Nova'], 'Sa Penya is closed: no button; All villas stays, so its past is still reachable');
  await app.send('How did last year go?');
  await app.until(() => app.log.intake.length === 1, 'the message to reach the assistant');
  assert.deepEqual(app.log.intake[0].context.houses.map(h => [h.name, !!h.closed]), [['Can Vell', false], ['Villa Nova', false], ['Sa Penya', true]],
    'every villa is sent, so old stays keep their villa; the closed one is marked');
});

test('a chat card that puts something new in a closed villa writes nothing', async () => {
  next = () => card('create_expense', { amount: 120, vendor: 'Pedro', category: 'garden', method: 'cash', house_id: H(3), date: T }, 'Pedro 120');
  await app.send('paid Pedro 120 cash for the garden at Sa Penya');
  const c = await app.until(() => app.cards().find(x => /Pedro/.test(x.textContent)), 'the card');
  app.click(app.cardButton(c, /Confirm expense/));
  await app.until(() => /Sa Penya is closed/.test(toast()), 'the message that the villa is closed');
  await sleep(60);
  assert.equal(app.db.expenses.length, 0, 'nothing is written');
});

test('a new stay or expense is not offered a closed villa', async () => {
  await nav('Calendar');
  await tap(/^Add a booking$/, app.doc);
  await app.until(() => sheet() && /New booking/.test(sheetText()), 'the stay form');
  assert.deepEqual(chipsOf('Villa'), ['Vell', 'Nova']);
  await closeSheet();
  await nav('Accounts');
  await tap(/^Add an expense$/, app.doc);
  await app.until(() => sheet() && chipsOf('Villa').length, 'the expense form');
  assert.deepEqual(chipsOf('Villa'), ['Shared', 'Vell', 'Nova']);
  await closeSheet();
});

test('Accounts: a closed villa\'s income stays, in the periods it had money', async () => {
  await app.until(() => /Income by villa/.test(app.text()), 'Accounts');
  const byVilla = () => { const c = app.$$('.main section.card').find(s => /Income by villa/.test(s.textContent)); return [...c.querySelectorAll('.form > div')].map(d => d.textContent.replace(/\s+/g, ' ').trim()); };
  assert.ok(!byVilla().some(r => /Sa Penya/.test(r)), 'nothing this month: not listed');
  await tap(/^All time$/, app.doc);
  await app.until(() => byVilla().some(r => /Sa Penya/.test(r)), 'all time');
  assert.ok(byVilla().includes('Sa Penya · closed€15.000'), 'its two stays, 8,000 and 7,000: ' + byVilla().join(' | '));
  assert.ok(byVilla().includes('Can Vell€19.000') && byVilla().includes('Villa Nova€5.000'), byVilla().join(' | '));
});

test('Calendar: a closed villa shows in the months it had stays, and takes no new stay', async () => {
  await nav('Calendar');
  await app.until(() => villaHeads().length === 2, 'this month');
  assert.deepEqual(villaHeads(), ['Can Vell', 'Villa Nova'], 'no stay of Sa Penya this month');
  app.click(app.$('.cal-head .arr[aria-label="Previous month"]'));
  await app.until(() => villaHeads().length === 3, 'last month');
  assert.deepEqual(villaHeads(), ['Can Vell', 'Villa Nova', 'Sa Penya · closed']);
  const penya = app.$$('.main > .card').find(c => c.querySelector('.villa-head') && /Sa Penya/.test(c.querySelector('.villa-head').textContent));
  const cell = n => [...penya.querySelectorAll('.day')].find(d => !d.classList.contains('out') && d.firstElementChild.textContent.trim() === String(n));
  app.click(cell(25)); await sleep(60);
  assert.ok(!/First night/.test(penya.textContent) && !app.$('.scrim'), 'an empty day of a closed villa starts nothing');
  // an old stay there can still be changed (a late payment, a note): it keeps its villa
  app.click(cell(12));
  await app.until(() => app.$('.scrim') && /Familie Becker/.test(app.$('.scrim').textContent), 'the stay sheet');
  await tap(/^Edit this booking$/);
  await app.until(() => sheet() && /Edit this booking/.test(sheet().querySelector('.sheet-head').textContent), 'the stay form');
  assert.deepEqual(chipsOf('Villa'), ['Vell', 'Nova', 'Penya'], 'its own villa is still there to keep');
  const before = app.log.writes.length;
  await tap(/^Save booking$/);
  await app.until(() => app.log.writes.length > before, 'the stay to be saved');
  assert.equal(app.db.bookings.find(b => b.id === 'pen1').house_id, H(3));
  await app.until(() => !app.$('.scrim'), 'the form to close');
  app.click(app.$('.cal-head .mon'));
});

test('Settings: the closed villa is listed apart, with Reopen', async () => {
  app.click(app.byText('.titlebar button', /^Settings$/));
  const row = await app.until(() => app.$('.full .closed-villa'), 'the closed villas');
  assert.match(app.$('.full').textContent, /Closed villas/);
  assert.match(row.textContent, /Sa Penya.*Closed on/);
  const listed = app.$$('.full section.card .row:not(.closed-villa) .t').map(x => x.textContent.trim());
  assert.deepEqual(listed, ['Can Vell', 'Villa Nova']);
});

const editVilla = async name => {
  const row = await app.until(() => app.$$('.full section.card .row').find(r => r.querySelector('.t') && r.querySelector('.t').textContent.trim() === name), 'the villa ' + name);
  app.click([...row.querySelectorAll('button')].find(b => /^Edit$/.test(b.textContent.trim())));
  await app.until(() => sheet() && /Save villa/.test(sheetText()), 'the villa form');
};

test('a villa with stays to come cannot be closed, and the owner is told which ones', async () => {
  await editVilla('Can Vell');
  assert.ok(!/Delete this villa/.test(sheetText()), 'no delete once the database can close a villa');
  await tap(/^Close villa$/);
  await app.until(() => /Close Can Vell\?/.test(sheetText()), 'the question');
  assert.match(sheetText(), /It still has stays to come\. Cancel them or move them to another villa first:/);
  const ahead = app.$$('.scrim .stay-ahead').map(p => p.textContent.replace(/\s+/g, ' ').trim());
  assert.equal(ahead.length, 2, ahead.join(' | '));
  assert.match(ahead[0], /^Petrov family · .+ · Confirmed$/);
  assert.match(ahead[1], /^Lindqvist · .+ · Option$/);
  assert.ok(!/Dupont|Removed guest|Weber/.test(ahead.join(' ')), 'not a cancelled, removed or past stay');
  assert.ok(![...sheet().querySelectorAll('button')].some(b => /^Yes, close it$/.test(b.textContent.trim())), 'nothing to confirm');
  await tap(/^Back$/);
  await closeSheet();
  assert.equal(app.db.houses.find(h => h.id === H(1)).closed_at, null);
});

test('closing keeps everything: it is a change to the villa, never a delete, and it can be reopened', async () => {
  await editVilla('Villa Nova');
  await tap(/^Close villa$/);
  await app.until(() => /Close Villa Nova\?/.test(sheetText()), 'the question');
  assert.match(sheetText(), /Its past stays, payments and expenses are kept\. They still count in your totals, in Accounts and in the accountant’s file/);
  assert.match(sheetText(), /It is no longer offered for new stays, expenses or jobs, nor in the chat\. You can reopen it at any time in Settings, Villas\./);
  await tap(/^Yes, close it$/);
  await app.until(() => app.db.houses.find(h => h.id === H(2)).closed_at, 'the villa to be closed');
  assert.deepEqual(app.log.writes.filter(w => w.op === 'delete'), [], 'nothing is deleted');
  assert.deepEqual(app.log.writes.filter(w => w.table === 'houses').map(w => [w.op, w.id, Object.keys(w.patch)]), [['update', H(2), ['closed_at']]]);
  assert.equal(app.db.bookings.length, 8, 'every stay is still there');
  await app.until(() => /Villa Nova is closed\. Its past stays and money are kept\./.test(toast()), 'the message');
  await app.until(() => app.$$('.full .closed-villa').length === 2, 'two closed villas');
  await app.until(() => pills().join() === 'All villas,Vell', 'its button to go');
  // reopened, it is offered again
  const nova = app.$$('.full .closed-villa').find(r => /Villa Nova/.test(r.textContent));
  app.click([...nova.querySelectorAll('button')].find(b => /^Reopen$/.test(b.textContent.trim())));
  await app.until(() => app.db.houses.find(h => h.id === H(2)).closed_at === null, 'the villa to be open again');
  await app.until(() => /Villa Nova is open again/.test(toast()), 'the message');
  await app.until(() => pills().join() === 'All villas,Vell,Nova', 'its button to come back');
});
