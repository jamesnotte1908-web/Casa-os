// James, 2 December 2026: a photo is not always an invoice. A booking confirmation should offer the booking, proof of
// a payment should offer the payment, and he confirms each. The chat screen he uses today (the old assistant) told the
// Worker that every photo is "an invoice or receipt".
// Here: the real site with the Worker's answers played. What the Worker is told is in tests/worker-intake.test.mjs.
//   * the photo is sent as "a document", not as an invoice;
//   * a booking document with a payment already received gives two cards: the booking, and the payment;
//   * the payment cannot be saved as loose money while its booking card is still waiting, and once the booking is
//     saved it goes onto THAT stay (it used to become "money received" that belongs to no stay: counted twice);
//   * proof of a payment for a stay that exists goes onto that stay.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, card, HOUSE, WS, sleep } from './helpers/app.mjs';

let next = null;
const app = await bootApp({ intake: body => next(body), tables: {
  agencies: [{ id: 'a1', workspace_id: WS, name: 'Ibiza Luxury', commission_bps: 2000 }],
  bookings: [{ id: 'b-old', workspace_id: WS, house_id: HOUSE, guest_name: 'Rossi family', status: 'confirmed', friend: false, agency_id: null, arrival: '2027-06-05', departure: '2027-06-19', rent_cents: 12000000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }] } });
after(() => app.close());
// a PDF, as agencies and banks send them (a photo takes the same road; the test DOM cannot shrink a picture)
const photo = name => new app.win.File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], name, { type: 'application/pdf' });
const cardOf = re => app.until(() => app.cards().find(x => re.test(x.textContent)), 'card ' + re);
const tap = async (re, label) => { const c = await cardOf(re); app.click(app.cardButton(c, label)); await sleep(30); };
const toast = () => (app.$('.toast') || {}).textContent || '';
const stay = guest => app.db.bookings.find(b => b.guest_name === guest && b.source !== 'income');

test('a photographed booking confirmation gives a booking card and a card for the payment it shows as received', async () => {
  let sent = null;
  const booking = card('create_booking', { guest_name: 'Henderson family', house_id: HOUSE, arrival: '2027-07-03', departure: '2027-07-17', rent: 96000, agency_name: 'Ibiza Luxury', commission_pct: 20, guest_count: 12, deposit: 25000, status: 'confirmed' }, 'Henderson family · 3 to 17 July 2027 · €96.000',
    { reply: 'This is a booking confirmation from Ibiza Luxury. The second half of 48.000 is due on 8 May.' });
  const payment = card('record_payment', { guest_name: 'Henderson family', amount: 48000, date: '2026-11-20', method: 'transfer', payment_label: 'Deposit' }, 'Received €48.000 · Henderson family').proposal;
  next = body => { sent = body; return Object.assign({}, booking, { proposals: [booking.proposal, payment] }); };
  await app.attach(photo('confirmation.pdf'));
  await cardOf(/Henderson family · 3 to 17 July/);
  // what the Worker was sent
  assert.ok(sent.image && sent.image.data, 'the photo');
  const said = sent.messages[sent.messages.length - 1].text;
  assert.match(said, /photo or PDF of a document/);
  assert.match(said, /an invoice or receipt, a booking confirmation or contract, proof of a payment I received, or something else/);
  assert.doesNotMatch(said, /^Here is an invoice/);
  // two cards, nothing written
  await cardOf(/Received €48\.000 · Henderson family/);
  assert.equal(app.db.bookings.length, 1, 'nothing is saved before Confirm');
  // the payment first: refused, its stay does not exist yet
  await tap(/Received €48\.000/, /^Confirm/);
  await app.until(() => /Confirm the booking first, then this payment\./.test(toast()), 'the refusal');
  assert.equal(app.db.bookings.length, 1, 'no loose "money received" was made');
  // the booking, as the document says: confirmed, through the agency, with the security deposit
  await tap(/Henderson family · 3 to 17 July/, /^Confirm/);
  await app.until(() => stay('Henderson family'), 'the booking to be saved');
  const b = stay('Henderson family');
  assert.deepEqual([b.house_id, b.arrival, b.departure, b.rent_cents, b.status, b.agency_id, b.commission_bps, b.commission_cents, b.deposit_cents, b.guest_count], [HOUSE, '2027-07-03', '2027-07-17', 9600000, 'confirmed', 'a1', 2000, 1920000, 2500000, 12]);
  assert.deepEqual(b.payments || [], [], 'the booking itself carries no payment yet');
  // now the payment: onto that stay, not beside it
  await sleep(2700);                                             // the "saved" message has gone
  await tap(/Received €48\.000/, /^Confirm/);
  await app.until(() => (stay('Henderson family').payments || []).length === 1, 'the payment on the stay');
  const p = stay('Henderson family').payments[0];
  assert.deepEqual([p.label, p.amount, p.received, p.method], ['Deposit', 4800000, '2026-11-20', 'transfer']);
  assert.equal(app.db.bookings.filter(x => x.source === 'income').length, 0, 'and no second record of the same money');
  assert.equal(app.db.expenses.length, 0, 'a booking document makes no expense');
});

test('a photographed transfer advice for a guest who has a stay goes onto that stay', async () => {
  next = () => card('record_payment', { booking_id: 'b-old', guest_name: 'Rossi family', amount: 60000, date: '2026-12-01', method: 'transfer', payment_label: 'Deposit' }, 'Received €60.000 · Rossi family', { reply: 'A transfer of 60.000 from Rossi, received on 1 December.' });
  await app.attach(photo('transfer.pdf'));
  await tap(/Received €60\.000 · Rossi family/, /^Confirm/);
  await app.until(() => (stay('Rossi family').payments || []).length === 1, 'the payment on the stay');
  assert.deepEqual([stay('Rossi family').payments[0].amount, stay('Rossi family').payments[0].received], [6000000, '2026-12-01']);
  assert.equal(stay('Rossi family').rent_cents, 12000000, 'the rent is not touched');
});

test('the screen no longer speaks of invoices only', async () => {
  assert.ok(app.$('button[aria-label="Photograph a document"]'), 'the camera button');
  assert.equal(app.$('button[aria-label="Photograph an invoice"]'), null);
});
