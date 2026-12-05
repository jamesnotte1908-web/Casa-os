// Faults 5 and 25 (both testers, 1 December 2026): money received with no stay behind it (the old chat filed it as a
// booking marked source "income"; the live database has two) is shown in Accounts as "Payment received". Correcting it
// through "Edit this booking" turned it into an ordinary one-night stay: on the calendar, counted as a night booked, and
// in Today. Even Save with nothing changed did that. And the amount received stayed the old one.
// The form wrote source "manual" on every save. It now says where a stay came from only when it creates one. Such an
// entry is not a stay: it takes nobody's nights (it is not asked about "taken dates", and no stay is stopped by it), and
// its one payment line, which IS the money received, follows a correction of the amount or of the day.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep } from './helpers/app.mjs';
import { T, plus, stay, hands } from './fix-booking-kit.mjs';

const income = (id, date, cents, lineCents, more) => stay(id, 'Payment received', date, plus(1, date), Object.assign({ status: 'completed', rent_cents: cents, source: 'income', guest_count: null, notes: 'Money received: payment',
  payments: [{ id: 'p-' + id, label: 'Payment', due: date, amount: lineCents, received: date, method: 'transfer' }] }, more || {}));
const app = await bootApp({ tab: 'money', tables: { bookings: [
  income('inc1', T, 50000, 50000), income('inc2', plus(-400), 30000, 25000, { guest_name: 'Old Payment' }), income('inc3', plus(22), 70000, 70000, { guest_name: 'Paid During A Stay' }),
  income('inc4', plus(60), 40000, 40000, { guest_name: 'Marked Confirmed', status: 'confirmed' }),
  stay('st1', 'Guest In House', plus(20), plus(27), { source: 'chat' })] } });
after(() => app.close());
const h = hands(app);
const row = id => app.db.bookings.find(b => b.id === id);
const openFromAccounts = async name => {
  await h.nav('Accounts');
  app.click(await app.until(() => app.$$('.main .chip').find(c => c.textContent.trim() === 'All time'), 'Accounts')); await sleep(60);
  const income = app.$$('.main section.card').find(s => /^Rental income/.test(s.textContent.trim()));
  app.click([...income.querySelectorAll('.row .grow')].find(r => r.textContent.includes(name)));
  await app.until(() => h.title() === name, 'the sheet of ' + name);
  await h.tap(/^Edit this booking$/);
  await app.until(() => h.title() === 'Edit this booking', 'the form');
};
const nights = text => text.match(/\d+ of \d+ nights booked/)[0];
// the month's "Income booked" under the nights: money received that belongs to no stay is in it, on its day, as on Today
// and Accounts (James, 5 December 2026, fault 30)
const booked = text => text.match(/nights booked\s*(\S+) in stays that start this month/)[1];
const onCalendar = async () => { await h.nav('Calendar'); await app.until(() => /nights booked/.test(app.$('.main').textContent), 'the calendar'); return app.$('.main').textContent.replace(/\s+/g, ' '); };

test('correcting the amount changes the amount, booked and received, and it stays off the calendar', async () => {
  const before = await onCalendar();
  assert.doesNotMatch(before, /Payment received/);
  await openFromAccounts('Payment received');
  await h.type(h.field('Rent for the stay'), '650');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.match(h.toast(), /Booking updated/);
  const r = row('inc1');
  assert.equal(r.source, 'income', 'it is still money without a stay');
  assert.equal(r.rent_cents, 65000);
  assert.deepEqual(r.payments, [{ id: 'p-inc1', label: 'Payment', due: T, amount: 65000, received: T, method: 'transfer' }], 'the amount received is the corrected one; date and method are as they were');
  await sleep(60);
  const accounts = app.$('.main').textContent.replace(/\s+/g, ' ');
  assert.match(accounts, /Payment received · Payment[^+]*\+€650/, 'Accounts shows 650 received');
  const after = await onCalendar();
  assert.equal(nights(after), nights(before), 'no night is booked by it');
  const euros = s => Number(s.replace(/[€.]/g, '').replace(',', '.'));
  assert.equal(euros(booked(after)) - euros(booked(before)), 150, 'the month\'s income booked follows the corrected amount, as on Today and Accounts');
  assert.doesNotMatch(after, /Payment received/, 'and it is not listed as a stay');
});

test('Save with nothing changed changes nothing of it; a payment line that is not the whole amount is left alone', async () => {
  const was = JSON.stringify(row('inc2'));
  await openFromAccounts('Old Payment');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.equal(row('inc2').source, 'income');
  assert.equal(JSON.stringify(row('inc2')), was, 'the record is as it was');
  await openFromAccounts('Old Payment');
  await h.type(h.field('Rent for the stay'), '320');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.equal(row('inc2').rent_cents, 32000);
  assert.equal(row('inc2').payments[0].amount, 25000, 'that line was not the whole amount before, so it is not made so now');
});

test('money that came in while a guest was in the villa: correcting it does not ask about "taken dates"', async () => {
  await openFromAccounts('Paid During A Stay');
  await h.type(h.field('Rent for the stay'), '750');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.deepEqual([row('inc3').rent_cents, row('inc3').payments[0].amount, row('inc3').source], [75000, 75000, 'income']);
  assert.equal(row('st1').status, 'confirmed');
});

test('correcting the day of the payment: the day it was received follows, and a day typed without a year is the last such day, not next year\'s', async () => {
  const d = iso => iso.slice(8) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4), short = iso => Number(iso.slice(8)) + '/' + Number(iso.slice(5, 7));
  await openFromAccounts('Payment received');                       // inc1: received today, 650 since the first test
  await h.typeDate('First night', short(plus(-5))); await h.typeDate('Leaves', short(plus(-4)));
  assert.deepEqual([h.field('First night').value, h.field('Leaves').value], [d(plus(-5)), d(plus(-4))], 'money that has come in lies behind');
  await h.tap(/^Save booking$/);
  await h.closed();
  const r = row('inc1');
  assert.deepEqual([r.arrival, r.departure, r.source, r.rent_cents], [plus(-5), plus(-4), 'income', 65000]);
  assert.deepEqual(r.payments, [{ id: 'p-inc1', label: 'Payment', due: plus(-5), amount: 65000, received: plus(-5), method: 'transfer' }], 'received on the corrected day');
});

test('a stay keeps where it came from when it is edited, and a new stay made in the form is marked "manual"', async () => {
  await openFromAccounts('Guest In House');
  await h.type(h.field('Rent for the stay'), '9000');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.deepEqual([row('st1').source, row('st1').rent_cents], ['chat', 900000]);
  assert.ok(h.writes().filter(w => w.op === 'update').every(w => !('source' in w.patch)), 'no change of a record touches its source');
  await h.nav('Calendar');
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.typeDate('First night', plus(40).slice(8) + '/' + plus(40).slice(5, 7) + '/' + plus(40).slice(0, 4)); await h.typeDate('Leaves', plus(44).slice(8) + '/' + plus(44).slice(5, 7) + '/' + plus(44).slice(0, 4));
  await h.type(h.field('Name'), 'Made In The Form');
  await h.tap(/^Save booking$/);
  await h.closed();
  assert.equal(app.db.bookings.find(b => b.guest_name === 'Made In The Form').source, 'manual');
});

test('money without a stay takes nobody\'s nights: a stay put on its day is saved without "Those dates are taken"', async () => {
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  const d = iso => iso.slice(8) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
  await h.typeDate('First night', d(plus(59))); await h.typeDate('Leaves', d(plus(62)));
  await h.type(h.field('Name'), 'Over The Payment');
  await h.tap(/^Save booking$/);
  await sleep(150);
  assert.notEqual(h.title(), 'Those dates are taken', 'nobody could tell him what is "taken": the payment is on no calendar');
  await h.closed();
  assert.equal(app.db.bookings.filter(b => b.guest_name === 'Over The Payment').length, 1);
  assert.deepEqual([row('inc4').status, row('inc4').source], ['confirmed', 'income'], 'and the payment is left as it was');
});
