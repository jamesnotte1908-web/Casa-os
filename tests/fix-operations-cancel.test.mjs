// Operations > Open stay > the Status picker, fault 9 of the testers (1 December 2026), known as fix 13.
// On the owner's database as it is today (schema 0: status and ops_status side by side), "Cancelled" in this picker
// wrote ops_status only. Operations said "Cancelled"; the stay stayed on the Calendar, in Income booked and out of
// Settings > Removed and cancelled, which all read status. The database update 020 makes one status of the two.
// Until it has run the site now cancels the stay itself, after a question because income goes with it. The Operations
// label is cleared with it, so a stay put back from Settings does not keep saying "Cancelled" in Operations. And a
// cancelled stay that is set to something else here is a stay again; if its nights are taken now, the app asks.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep } from './helpers/app.mjs';
import { HOUSES, stay, plus, hands } from './fix-operations-kit.mjs';

const app = await bootApp({ tab: 'ops', tables: { houses: HOUSES, bookings: [
  stay('b1', 'Familia Inventada', 4, 11, 950050, { payments: [{ id: 'p1', label: 'Deposit', due: plus(-3), amount: 200000, received: plus(-3) }] }),
  stay('b2', 'Bis Guest', 20, 27, 700000), stay('b3', 'Sombra Guest', 22, 25, 0, { friend: true }),              // Sombra was put in alongside Bis
  stay('b4', 'Nach Guest', 40, 47, 300000, { checked_in_at: null, checked_out_at: null })] } });                 // a row as it is after the database update 020
after(() => app.close());
const h = hands(app);
const row = id => app.db.bookings.find(b => b.id === id);
const picker = () => h.staySheet().querySelector('select[aria-label="Status"]');

test('"Cancelled" asks first and says what goes; "Keep it" changes nothing', async () => {
  await h.openStay('Familia Inventada');
  assert.equal(picker().value, 'deposit_paid');
  await h.choose(picker(), 'cancelled');
  await app.until(() => h.title() === 'Cancel Familia Inventada?', 'the question');
  assert.deepEqual(h.writes(), [], 'nothing is written before the answer');
  const q = h.sheetText();
  assert.match(q, /€9\.500,50 of rent comes off the calendar and out of your income\./);
  assert.match(q, /€2\.000 has already been received\. You would owe that back\./);
  assert.match(q, /It is not deleted\. You can put it back from Settings\./);
  await h.tap(/^Keep it$/);
  await app.until(() => h.title() === 'Familia Inventada', 'the stay sheet again');
  await sleep(60);
  assert.deepEqual(h.writes(), []);
  assert.equal(picker().value, 'deposit_paid', 'the picker shows what is saved, not what was refused');
  assert.deepEqual([row('b1').status, row('b1').ops_status], ['confirmed', null]);
});

test('"Yes, cancel it" cancels the stay itself, so the Calendar and Accounts no longer count it', async () => {
  await h.choose(picker(), 'cancelled');
  await h.tap(/^Yes, cancel it$/);
  await app.until(() => h.writes().length === 1, 'the write');
  assert.deepEqual(h.writes()[0], { op: 'update', table: 'bookings', id: 'b1', patch: { status: 'cancelled', ops_status: null } });
  assert.equal(row('b1').status, 'cancelled', 'status is what the Calendar, Accounts and Settings read');
  await app.until(() => /Cancelled\. You can put it back from Settings\./.test(h.toast()), 'the message, after the write');
  assert.equal(picker().value, 'cancelled');
  assert.ok(!h.card('Familia Inventada'), 'it is off the list of stays in Operations');
});

test('a cancelled stay set to "Confirmed" here is a stay again, in both columns', async () => {
  await h.choose(picker(), 'confirmed');
  await app.until(() => h.writes().length === 2, 'the write');
  assert.deepEqual(h.writes()[1].patch, { ops_status: 'confirmed', status: 'confirmed' });
  assert.equal(row('b1').status, 'confirmed');
  await app.until(() => h.card('Familia Inventada'), 'the stay back on the list');
  // every other choice still writes the Operations label only, as before (the database update 020 makes them one)
  await h.choose(picker(), 'preparing');
  await app.until(() => h.writes().length === 3, 'the write');
  assert.deepEqual(h.writes()[2].patch, { ops_status: 'preparing' });
  assert.equal(row('b1').status, 'confirmed');
  await h.close();
});

test('a cancelled stay whose nights are taken is not put back without the question of the booking form', async () => {
  await h.openStay('Bis Guest');
  await h.choose(picker(), 'cancelled');
  await h.tap(/^Yes, cancel it$/);
  await app.until(() => row('b2').status === 'cancelled', 'the cancellation');
  const n = h.writes().length;
  await h.choose(picker(), 'confirmed');
  await app.until(() => h.title() === 'Those dates are taken', 'the question');
  assert.match(h.sheetText(), /Sombra Guest/);
  assert.equal(h.writes().length, n, 'nothing is written before the answer');
  await h.tap(/^Pick different dates$/);
  await app.until(() => h.title() === 'Bis Guest', 'the stay sheet again');
  await sleep(60);
  assert.equal(h.writes().length, n);
  assert.deepEqual([row('b2').status, picker().value], ['cancelled', 'cancelled']);
  // with the answer "alongside" it is put back
  await h.choose(picker(), 'confirmed');
  await h.tap(/^Put them in alongside Sombra$/);
  await app.until(() => row('b2').status === 'confirmed', 'the stay to be put back');
  assert.deepEqual(h.writes()[n].patch, { ops_status: 'confirmed', status: 'confirmed' });
  assert.equal(row('b3').status, 'confirmed', 'the friend who is in at the same time is untouched');
  // cancelled once more, for the look at Accounts below
  await app.until(() => h.title() === 'Bis Guest', 'the stay sheet');
  await h.choose(picker(), 'cancelled');
  await h.tap(/^Yes, cancel it$/);
  await app.until(() => row('b2').status === 'cancelled', 'the cancellation');
  await h.close();
});

test('after the database update 020 (one status): the same question, and the stay\'s status is all that is written', async () => {
  await h.openStay('Nach Guest');
  assert.deepEqual([...picker().querySelectorAll('option')].filter(o => !o.disabled).map(o => o.value), ['inquiry', 'tentative', 'confirmed', 'checked_in', 'checked_out', 'cancelled']);
  const n = h.writes().length;
  await h.choose(picker(), 'cancelled');
  await app.until(() => h.title() === 'Cancel Nach Guest?', 'the question');
  assert.equal(h.writes().length, n);
  await h.tap(/^Yes, cancel it$/);
  await app.until(() => h.writes().length === n + 1, 'the write');
  assert.deepEqual(h.writes()[n], { op: 'update', table: 'bookings', id: 'b4', patch: { status: 'cancelled' } });
  await h.close();
});

test('Accounts counts what is left: the stay that was put back, not the cancelled one', async () => {
  app.click(app.byText('.nav button', /^Accounts$/));
  app.click(await app.until(() => app.byText('.main .chip', /^All time$/), 'the period buttons'));
  await app.until(() => /Income booked/.test(app.text()), 'Accounts');
  const kpi = label => { const el = app.$$('.main .kpi').find(k => k.querySelector('.muted') && k.querySelector('.muted').textContent.trim() === label); return el ? el.querySelector('.big').textContent.trim() : null; };
  assert.equal(kpi('Income booked'), '€9.500,50', 'Familia Inventada (confirmed again) counts, Bis Guest (cancelled, €7.000) does not');
});
