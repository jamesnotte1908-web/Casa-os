// Security deposits by voice and chat, in the assistant he uses today (/ai/intake, site/chat.js).
// A security deposit is money held against damage and given back after the stay (25,000 at the first client's villas).
// Said in chat it was filed as money received, so income went up by the deposit; given back, as an expense. Now it is a
// "Security deposit" card on the stay, written with the same functions as the stay sheet (site/deposits.js), and before
// the database can follow deposits (migration 007) nothing is filed and the reply says why.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';
import { bootApp, card, HOUSE, WS } from './helpers/app.mjs';

const core = await site('assistant-core.js');
const { buildContext, finalize, idleState, securityDepositRead, parseAnswer } = core;

const TODAY = '2026-07-20';
const houses = [{ id: 'h1', name: 'Can Blau', short_name: 'Blau' }, { id: 'h2', name: 'Villa Sol', short_name: 'Sol' }];
const D7 = { deposit_received_on: null, deposit_received_cents: null, deposit_method: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deposit_kept_note: null };
const bk = (id, guest, house, arrival, departure, extra) => Object.assign({ id, guest_name: guest, house_id: house, arrival, departure, status: 'confirmed', rent_cents: 9600000, payments: [], source: 'chat', deposit_cents: 2500000 }, extra || {});
const ctxOf = (bookings, deposits) => buildContext({ today: TODAY, language: 'English', activeHouse: null, houses, agencies: [], bookings: deposits ? bookings.map(b => Object.assign({}, D7, b)) : bookings.map(b => Object.fromEntries(Object.entries(b).filter(([k]) => !(k in D7)))), expenses: [], tasks: [], facts: [], guests: [] }, []);
const user = text => [{ role: 'user', text }];
const STAYS = [bk('b1', 'Smith family', 'h1', '2026-07-18', '2026-08-01'), bk('b2', 'Rossi family', 'h2', '2026-07-01', '2026-07-15', { deposit_received_on: '2026-06-28', deposit_received_cents: 2500000 })];
const run = (kind, fields, text, deposits) => finalize({ kind, fields, reply: '', summary: '' }, idleState(), ctxOf(STAYS, deposits), user(text), {}).proposal;

test('which money in a sentence is the security deposit, and which is not', () => {
  const cases = [
    ['Got the 5000 security deposit from the Smiths in cash', 5000, 'record_payment', { step: 'received' }],
    ['Got the 7,000 balance by transfer and the 5,000 security deposit in cash', 7000, 'record_payment', null],
    ['Got the 7,000 balance by transfer and the 5,000 security deposit in cash', 5000, 'record_payment', { step: 'received' }],
    ['Got 12,000 from the Smiths: 10,000 rent and 2,000 security deposit', 12000, 'record_payment', { other: 2000 }],
    ['Gave the Smiths their security deposit back', 5000, 'create_expense', { step: 'returned', backEuros: 5000, keptEuros: 0 }],
    ['Gave the Smiths 4000 of their security deposit back and kept 1000 for the broken table', 1000, 'record_payment', { step: 'returned', backEuros: null, keptEuros: 1000 }],
    ['Gave the Smiths 4000 of their security deposit back and kept 1000 for the broken table', 4000, 'create_expense', { step: 'returned', backEuros: 4000, keptEuros: 1000 }],
    ['Got 5000 from the Smiths, the security deposit comes next week', 5000, 'record_payment', null],
    ['The Smiths paid the security deposit. 5000 cash.', 5000, 'record_payment', { step: 'received' }],
    ['Recibí la fianza de los García, 3.000 en efectivo', 3000, 'record_payment', { step: 'received' }],
    ['Les Martin ont payé la caution de 2 500 euros', 2500, 'record_payment', { step: 'received' }],
    ['received five thousand security deposit from Hans', 5000, 'record_payment', { step: 'received' }],
    ['the 5000 security deposit is due next week', 5000, 'record_payment', { step: 'due' }],
    // a plain "deposit" is the first part of the rent; the security company is not a deposit
    ['Got the deposit from the Smiths, 3000', 3000, 'record_payment', null],
    ['Paid the security company 300 for the alarm', 300, 'create_expense', null],
    ['Got 3000 from Mr Borg', 3000, 'record_payment', null]
  ];
  for (const [text, euros, kind, want] of cases) assert.deepEqual(securityDepositRead(text, euros, kind), want, text + ' / ' + euros);
});

test('before the database can follow deposits: nothing is filed, and the reply says why', () => {
  const p = run('record_payment', { guest_name: 'Smith family', amount: 5000, method: 'cash', payment_label: 'Deposit', booking_id: 'b1' }, 'Got the 5000 security deposit from the Smiths in cash', false);
  assert.equal(p.kind, 'answer');
  assert.match(p.reply, /A security deposit is not rent, so I have not recorded it as money received\. The app can follow security deposits once its database has been updated\./);
  const q = run('create_expense', { vendor: 'Smith family', amount: 25000, house_id: 'h2', method: 'transfer' }, 'Gave the Rossis their security deposit back, 25,000 by transfer', false);
  assert.equal(q.kind, 'answer');
  assert.match(q.reply, /given back is not an expense/);
});

test('with the database ready: a payment card for a security deposit becomes a security deposit card on that stay', () => {
  const p = run('record_payment', { guest_name: 'Smith family', amount: 5000, method: 'cash', payment_label: 'Deposit', house_id: 'h1' }, 'Got the 5000 security deposit from the Smiths in cash', true);
  assert.equal(p.kind, 'security_deposit');
  assert.equal(p.fields.deposit_step, 'received');
  assert.equal(p.fields.amount, 5000);
  assert.equal(p.fields.method, 'cash');
  assert.equal(p.fields.booking_id, 'b1', 'the stay of the Smiths');
  assert.equal(p.fields.payment_label, undefined, 'nothing of the payment is left on it');
  assert.equal(p.done, true);
});

test('given back after the guests left: the stay that still holds the deposit is found; an expense card becomes the settlement', () => {
  const ctx = ctxOf(STAYS, true);
  assert.ok(ctx.stays.some(s => s.id === 'b2'), 'the Rossi stay ended on 15 July but still holds its deposit, so it is in view');
  assert.ok(!ctxOf(STAYS.map(b => b.id === 'b2' ? Object.assign({}, b, { deposit_returned_on: '2026-07-17' }) : b), true).stays.some(s => s.id === 'b2'), 'once settled it is not');
  const p = run('create_expense', { vendor: 'Rossi family', amount: 25000, house_id: 'h2', method: 'transfer', category: 'other' }, 'Gave the Rossis their security deposit back, 25,000 by transfer', true);
  assert.equal(p.kind, 'security_deposit');
  assert.deepEqual([p.fields.deposit_step, p.fields.amount, p.fields.kept, p.fields.booking_id], ['returned', 25000, 0, 'b2']);
  assert.equal(p.fields.vendor, undefined); assert.equal(p.fields.category, undefined);
});

test('part kept: the card asks why, and a mixed amount keeps its payment card with a warning', () => {
  const p = run('record_payment', { guest_name: 'Rossi family', amount: 1000 }, 'Gave the Rossis 24,000 of their security deposit back and kept 1000', true);
  assert.equal(p.kind, 'security_deposit');
  assert.deepEqual([p.fields.deposit_step, p.fields.kept, p.fields.booking_id], ['returned', 1000, 'b2']);
  assert.equal(p.question && p.question.field, 'kept_note');
  assert.match(p.reply, /Why was part of it kept\?/);
  const m = run('record_payment', { guest_name: 'Smith family', amount: 12000, booking_id: 'b1', method: 'transfer', payment_label: 'Balance' }, 'Got 12,000 from the Smiths: 10,000 rent and 2,000 security deposit', true);
  assert.equal(m.kind, 'record_payment');
  assert.ok(m.unresolved.some(u => /A security deposit of 2000 € was mentioned\. It is not rent/.test(u)), m.unresolved.join(' | '));
});

test('the model\'s own security deposit card: before the database is ready it is a sentence; a plain "deposit" is still rent', () => {
  const p = finalize({ kind: 'security_deposit', fields: { booking_id: 'b1', deposit_step: 'received', amount: 5000 }, reply: '', summary: '' }, idleState(), ctxOf(STAYS, false), user('Smiths paid their damage deposit'), {}).proposal;
  assert.equal(p.kind, 'answer');
  const q = run('record_payment', { guest_name: 'Smith family', amount: 3000, booking_id: 'b1', method: 'transfer', payment_label: 'Deposit' }, 'Got the deposit from the Smiths, 3000 by transfer', true);
  assert.equal(q.kind, 'record_payment');
  // "fianza" and "caution" are the security deposit in Spanish and French: they were taken as the first part of the rent
  const ctx = ctxOf(STAYS, true);
  assert.equal(parseAnswer('payment_label', 'fianza', ctx), undefined);
  assert.equal(parseAnswer('payment_label', 'caution', ctx), undefined);
  assert.equal(parseAnswer('payment_label', 'acompte', ctx), 'Deposit');
});

// ---- the card in the real chat screen ----
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const row = (id, guest, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'confirmed', friend: false, arrival: plus(a), departure: plus(d), rent_cents: 9600000, commission_bps: null, commission_cents: 0, deposit_cents: 2500000, payments: [], extras: [], source: 'chat' }, D7, more || {});
let next = null; let lastBody = null;
const app = await bootApp({ intake: body => { lastBody = body; return next(body); }, tables: { bookings: [row('s1', 'Smith family', -2, 12), row('s2', 'Rossi family', -20, -6, { deposit_received_on: plus(-22), deposit_received_cents: 2500000, deposit_method: 'transfer' })] } });
after(() => app.close());
const sheetCard = re => app.until(() => app.cards().find(x => re.test(x.textContent)), 'card ' + re);

test('the chat sends whether deposits can be followed, and the stay that left still holding one', async () => {
  next = () => card('security_deposit', { booking_id: 's1', deposit_step: 'received', amount: 25000, method: 'transfer', date: T }, 'Security deposit received 25000 € · Smith family');
  await app.send('The Smiths paid the 25,000 security deposit by transfer');
  const c = await sheetCard(/Security deposit/);
  const ctx = lastBody.context || {};
  assert.equal(ctx.deposits_on, true);
  assert.ok((ctx.bookings || []).some(b => b.id === 's2' && b.deposit_received_on), 'the Rossi stay left 6 days ago and still holds its deposit');
  assert.match(c.textContent, /Not rent: held for the guest, not counted as income/);
  app.click(app.cardButton(c, /^Confirm deposit$/));
  await app.until(() => app.db.bookings.find(b => b.id === 's1').deposit_received_on, 'the deposit written on the stay');
  const b = app.db.bookings.find(x => x.id === 's1');
  assert.deepEqual([b.deposit_received_on, b.deposit_received_cents, b.deposit_method], [T, 2500000, 'transfer']);
  assert.equal(b.payments.length, 0, 'no money received was added: it is not rent');
  await app.until(() => /Security deposit received €25\.000 · Smith family → not income/.test(app.text()), 'the saved line');
  app.click(app.byText('button', /^Undo this$/));
  await app.until(() => app.db.bookings.find(x => x.id === 's1').deposit_received_on === null, 'Undo takes it off again');
  assert.equal(app.db.bookings.find(x => x.id === 's1').deposit_received_cents, null);
});

test('given back with part kept: the stay is settled and the reason is kept', async () => {
  next = () => card('security_deposit', { booking_id: 's2', deposit_step: 'returned', amount: null, kept: 1200, kept_note: 'broken glass table', date: T }, 'Security deposit settled, kept 1200 € · Rossi family');
  await app.send('Gave the Rossis their deposit back but kept 1,200 for the glass table');
  const c = await sheetCard(/Rossi family/);
  assert.match(c.textContent, /Given back€23\.800/); assert.match(c.textContent, /Kept€1\.200/); assert.match(c.textContent, /broken glass table/);
  app.click(app.cardButton(c, /^Confirm deposit$/));
  await app.until(() => app.db.bookings.find(b => b.id === 's2').deposit_returned_on, 'the settlement written');
  const b = app.db.bookings.find(x => x.id === 's2');
  assert.deepEqual([b.deposit_returned_on, b.deposit_returned_cents, b.deposit_kept_cents, b.deposit_kept_note], [T, 2380000, 120000, 'broken glass table']);
  assert.equal(app.db.expenses.length, 0, 'not an expense');
});
