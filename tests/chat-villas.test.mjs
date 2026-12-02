// The first client has three villas of about ten million each (James, 1 December 2026). What such an owner says, and
// what code must do whatever the model does (evals/cases-villas.mjs has the same messages as cases for a real model):
//   * "9,500 a night": the total is worked out by the app, and the rate is never accepted as the total;
//   * a security deposit is not rent received;
//   * money given back to a guest is not money received;
//   * an amount in dollars is not written down as euros;
//   * a commission the owner states for this booking wins over the agency's usual one;
//   * a season let above a million and a renovation invoice above 200,000 are possible.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults, idsIn } from './stack/fake-anthropic.mjs';
import { LIMITS } from '../site/assistant/constants.js';
import { moneyCandidates } from '../site/assistant/money.js';
import { RULES } from '../worker/src/rules.js';
import { statedAmounts } from '../worker/src/chat.js';

let t, f;
before(async () => { t = await chatStack({ name: 'villas' }); f = t.f; });
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const rec = (tool, action, target, fields) => use(tool, { action, target_id: target || '', set: set(fields || {}), summary: tool + ' ' + action });
const stay = fields => rec('propose_stay', 'create', '', fields);
const results = body => lastResults(body).map(r => String(r.content));
const fresh = async () => { await t.stack.sql('delete from assistant_proposals where workspace_id = $1', [f.ws]); await t.stack.sql('delete from assistant_turns where workspace_id = $1', [f.ws]); };

test('a rate per night: the app multiplies, the card says how, and the reply may name the total', async () => {
  await fresh();
  const r = await t.say('Lord Ashcombe, Villa Sol, 10 to 20 August 2027, 9,500 a night, direct',
    [() => calls([stay({ villa: f.villa.sol, guest: 'Lord Ashcombe', arrival: '2027-08-10', departure: '2027-08-20', rent_per_night: '9500', agency: 'none' })]), () => text('Here is the booking card: ten nights at 9,500, 95,000 in all. Check it and confirm.')]);
  assert.equal(r.proposals.length, 1, JSON.stringify(r));
  assert.equal(r.proposals[0].patch.rent_cents, 9500000, 'ten nights at 9,500');
  assert.match(r.proposals[0].warnings.join(' '), /Rent worked out by the app: 10 nights at 9500\.00 EUR = 95000\.00 EUR\./);
  assert.match(r.reply, /95,000/, 'the total came from code, so the reply may state it');
  assert.equal(r.proposals[0].patch.rent_per_night, undefined, 'only the total is stored');
});

test('the rate put in as the total is refused, per night and per week; a weekly rate needs whole weeks', async () => {
  await fresh();
  let seen = [];
  const a = await t.say('Lord Ashcombe, Villa Sol, 10 to 20 August 2027, 9,500 a night, direct',
    [() => calls([stay({ villa: f.villa.sol, guest: 'Lord Ashcombe', arrival: '2027-08-10', departure: '2027-08-20', rent: '9500', agency: 'none' })]), body => { seen = results(body); return text('What is the total rent?'); }]);
  assert.deepEqual(a.proposals, []);
  assert.match(seen[0], /^REJECTED: 9500\.00 EUR is what the owner gave PER NIGHT, not the total for 10 nights\. Call propose_stay again with rent_per_night/);
  await fresh();
  const b = await t.say('Villa Sol for the Rossis, two weeks from 5 June 2027, 60,000 a week, through White Angel',
    [() => calls([stay({ villa: f.villa.sol, guest: 'Rossi', arrival: '2027-06-05', departure: '2027-06-19', rent: '60000', agency: f.agency.angel })]),
      body => { seen = results(body); return calls([stay({ villa: f.villa.sol, guest: 'Rossi', arrival: '2027-06-05', departure: '2027-06-19', rent_per_week: '60000', agency: f.agency.angel })]); }, () => text('Here is the booking card.')]);
  assert.match(seen[0], /^REJECTED: 60000\.00 EUR is what the owner gave PER WEEK/);
  assert.equal(b.proposals.length, 1); assert.equal(b.proposals[0].patch.rent_cents, 12000000);
  assert.equal(b.proposals[0].patch.commission_bps, 1500, 'White Angel\'s usual 15%');
  await fresh();
  const c = await t.say('The Rossis again, Villa Sol, 5 to 15 September 2027, 60,000 a week, direct',
    [() => calls([stay({ villa: f.villa.sol, guest: 'Rossi', arrival: '2027-09-05', departure: '2027-09-15', rent_per_week: '60000', agency: 'none' })]), body => { seen = results(body); return text('That is ten nights. What is the total rent?'); }]);
  assert.deepEqual(c.proposals, []);
  assert.match(seen[0], /^REJECTED: The stay is 10 nights, which is not a whole number of weeks/);
});

test('a security deposit is refused as money received, and goes on the stay instead', async () => {
  await fresh();
  let seen = [], id = null;
  const r = await t.say('The Müllers paid the 5,000 security deposit by transfer',
    [() => calls([use('find_stays', { query: 'Müller' })]), body => { id = idsIn(results(body)[0])[0]; return calls([rec('propose_payment', 'record', id, { amount: '5000', method: 'transfer', label: 'Deposit' })]); },
      body => { seen = results(body); return calls([rec('propose_stay', 'update', id, { deposit: '5000' })]); }, () => text('Here is the card that puts the security deposit on the stay.')]);
  assert.match(seen[0], /^REJECTED: The owner is talking about a SECURITY deposit of 5000\.00 EUR/);
  assert.deepEqual(r.proposals.map(p => p.tool + '.' + p.action), ['propose_stay.update']);
  assert.equal(r.proposals[0].patch.deposit_cents, 500000);
  // rent paid in the same breath is still a payment
  await fresh();
  const b = await t.say('The Müllers paid the 7,000 balance by transfer and will bring the 5,000 security deposit in cash',
    [() => calls([use('find_stays', { query: 'Müller' })]), body => calls([rec('propose_payment', 'record', idsIn(results(body)[0])[0], { amount: '7000', method: 'transfer', label: 'Balance' })]), () => text('Here is the payment card for the balance.')]);
  assert.deepEqual(b.proposals.map(p => [p.tool, p.patch.amount_cents]), [['propose_payment', 700000]]);
});

test('money given back is refused as money received; dollars are refused as euros', async () => {
  await fresh();
  let seen = [];
  const a = await t.say('I refunded the Webers 500 because the air conditioning broke',
    [() => calls([use('find_stays', { query: 'Weber' })]), body => calls([rec('propose_payment', 'record', idsIn(results(body)[0])[0], { amount: '500', method: 'transfer' })]), body => { seen = results(body); return text('Shall I put the 500 down as an expense of Villa Sol, or take it off what the Webers still owe?'); }]);
  assert.deepEqual(a.proposals, []);
  assert.match(seen[0], /^REJECTED: The owner is talking about money he gave BACK to a guest/);
  await fresh();
  const b = await t.say('Anna Smith paid 5,000 dollars by transfer',
    [() => calls([use('find_stays', { query: 'Anna Smith' })]), body => calls([rec('propose_payment', 'record', idsIn(results(body)[0])[0], { amount: '5000', method: 'transfer' })]), body => { seen = results(body); return text('The books are in euros. How much is that in euros?'); }]);
  assert.deepEqual(b.proposals, []);
  assert.match(seen[0], /^REJECTED: The owner gave 5000\.00 in another currency/);
  await fresh();
  const c = await t.say('Paid the lawyer $1,200 for the contract of Can Roca',
    [() => calls([rec('propose_expense', 'create', '', { amount: '1200', vendor: 'Lawyer', category: 'professional_fees', villa: f.villa.roca })]), body => { seen = results(body); return text('How much is that in euros?'); }]);
  assert.deepEqual(c.proposals, []);
  assert.match(seen[0], /another currency/);
});

test('the commission the owner states for this booking wins over the agency\'s usual one', async () => {
  await fresh();
  let seen = [];
  const parkers = more => stay(Object.assign({ villa: f.villa.blanca, guest: 'Parkers', arrival: '2027-06-20', departure: '2027-06-27', rent: '80000', agency: f.agency.luxury }, more || {}));
  const r = await t.say('Ibiza Luxury brought the Parkers for Casa Blanca, 20 to 27 June 2027, 80,000, and their commission is 20% this time',
    [() => calls([parkers()]), body => { seen = results(body); return calls([parkers({ commission_pct: '20' })]); }, () => text('Here is the booking card with 20% commission.')]);
  assert.match(seen[0], /^REJECTED: The owner said the commission for this booking is 20%\. Call propose_stay again with commission_pct=20\. The card would have shown 12%\./);
  assert.equal(r.proposals.length, 1); assert.equal(r.proposals[0].patch.commission_bps, 2000);
  // no percentage said: the usual one, as before
  await fresh();
  const b = await t.say('Ibiza Luxury brought the Parkers for Casa Blanca, 20 to 27 June 2027, 80,000', [() => calls([parkers()]), () => text('Here is the booking card.')]);
  assert.equal(b.proposals[0].patch.commission_bps, 1200);
});

test('a season let above a million and an invoice above 200,000 are possible; a figure a hundred times off still is not', async () => {
  assert.ok(LIMITS.maxRentCents >= 500000000 && LIMITS.maxExpenseCents >= 100000000);
  assert.ok(moneyCandidates('for 1.4 million, direct').has(140000000));
  assert.ok(moneyCandidates('2 millones de euros').has(200000000));
  assert.ok(!moneyCandidates('2 mil').has(100000), '"2 mil" is two thousand, not also one thousand');
  await fresh();
  const a = await t.say('Winter let: Mr Volkov rents Villa Sol from 1 September to 31 December 2027 for 1.4 million, direct',
    [() => calls([stay({ villa: f.villa.sol, guest: 'Mr Volkov', arrival: '2027-09-01', departure: '2027-12-31', rent: '1400000', agency: 'none' })]), () => text('Here is the booking card.')]);
  assert.equal(a.proposals.length, 1); assert.equal(a.proposals[0].patch.rent_cents, 140000000);
  await fresh();
  let seen = [];
  const b = await t.say('Paid Construcciones Marí 285,000 by transfer for the renovation of Casa Blanca',
    [() => calls([rec('propose_expense', 'create', '', { amount: '28500000', vendor: 'Construcciones Marí', category: 'maintenance_repairs', villa: f.villa.blanca, method: 'transfer' })]),
      body => { seen = results(body); return calls([rec('propose_expense', 'create', '', { amount: '285000', vendor: 'Construcciones Marí', category: 'maintenance_repairs', villa: f.villa.blanca, method: 'transfer' })]); }, () => text('Here is the expense card.')]);
  assert.match(seen[0], /^REJECTED/, 'a hundred times too much is still refused');
  assert.equal(b.proposals.length, 1); assert.equal(b.proposals[0].patch.gross_cents, 28500000);
  assert.match(RULES, /A security deposit \(held against damage and given back\) is not rent and never a payment/);
  assert.match(RULES, /goes into rent_per_night or rent_per_week of a new stay and the app works out the total/);
});

// ---- found by the third run with a stand-in model (48 answers, 1 December 2026) ----
test('a year beside an amount is not read as part of the amount, so a correct reply is not sent back as "invented"', async () => {
  const cents = s => statedAmounts(s).map(a => a.cents);
  assert.deepEqual(cents('del 1 al 15 de agosto de 2027, 160.000 euros'), [16000000], 'it used to read 2027160.000');
  assert.deepEqual(cents('from 1 June to 30 September 2027 185000 euros'), [18500000]);
  assert.deepEqual(cents('3 July 2027 96.000 €'), [9600000]);
  assert.deepEqual(cents('arrival 2027-07-03, 96000 EUR'), [9600000], 'not "03, 96000"');
  assert.deepEqual(cents('in 2027 €185,000, in 2028 €190,000'), [18500000, 19000000], 'the € belongs to the figure after it');
  // what was read correctly before still is
  assert.deepEqual(cents('rent 185 000 €, 2 500 € paid, 1.234,56 € open, €1,200.50 and EUR 300'), [18500000, 250000, 123456, 120050, 30000]);
  // end to end: the owner's own figure, restated beside the year, reaches him as written
  await fresh();
  let rounds = 0;
  const said = 'Here is the booking card: Villa Sol, 1 to 15 August 2027, 160.000 euros, direct.';
  const r = await t.say('Los García, Villa Sol, del 1 al 15 de agosto de 2027, 160.000 euros, directo',
    [() => calls([stay({ villa: f.villa.sol, guest: 'García', arrival: '2027-08-01', departure: '2027-08-15', rent: '160000', agency: 'none' })]), () => { rounds++; return text(said); }, () => { rounds++; return text('SECOND TRY'); }]);
  assert.equal(r.reply, said, 'no "App check" round and no stand-in sentence');
  assert.equal(rounds, 1);
  assert.equal(r.proposals[0].patch.rent_cents, 16000000);
});

test('"96,000 direct": nobody is asked who brought the booking', async () => {
  await fresh();
  let seen = [];
  // the model asks all the same: refused, and told why
  const a = await t.say('The Hendersons confirmed Casa Blanca from 3 to 17 July 2027, 96,000 direct, half now and half eight weeks before arrival',
    [() => calls([use('ask_choice', { question: 'Who brought the Hendersons\' booking?', options: ['Direct', 'Ibiza Luxury', 'White Angel'] })]),
      body => { seen = results(body); return calls([stay({ villa: f.villa.blanca, guest: 'Hendersons', arrival: '2027-07-03', departure: '2027-07-17', rent: '96000', status: 'confirmed' })]); }, () => text('Here is the booking card.')]);
  assert.match(seen[0], /^REJECTED: Do not ask this\. The owner said the booking is direct/);
  assert.equal(a.question, null, 'the question never reaches him');
  // ... and a card with no agency on it is taken as direct, because he said so
  assert.deepEqual(a.proposals.map(p => [p.tool + '.' + p.action, p.patch.rent_cents, p.patch.agency_id, p.patch.source_channel]), [['propose_stay.create', 9600000, null, 'direct']]);
  // "paid me directly" is about the money, not about who brought the booking: the app still asks
  await fresh();
  const b = await t.say('The Okafors take Casa Blanca 3 to 10 September 2027 for 30,000, they paid me directly by transfer',
    [() => calls([stay({ villa: f.villa.blanca, guest: 'Okafors', arrival: '2027-09-03', departure: '2027-09-10', rent: '30000' })]), body => { seen = results(body); return calls([use('ask_choice', { question: 'Did the Okafors book direct or through an agency?', options: ['Direct', 'Ibiza Luxury', 'White Angel'] })]); }]);
  assert.match(seen[0], /^REJECTED: The owner has not said whether the booking came direct or through an agency/);
  assert.equal(b.proposals.length, 0);
  assert.ok(b.question && /direct or through an agency/.test(b.question.text), 'the question he needs is asked');
  // an agency named in the same words: "direct" alone does not settle which booking is the direct one
  await fresh();
  const c = await t.say('Two bookings for Casa Blanca in October 2027: the Nilssons 2 to 9 for 20,000 direct, the Duponts 12 to 19 for 22,000 through Ibiza Luxury',
    [() => calls([stay({ villa: f.villa.blanca, guest: 'Nilssons', arrival: '2027-10-02', departure: '2027-10-09', rent: '20000' })]), body => { seen = results(body); return text('Which of the two came through Ibiza Luxury?'); }]);
  assert.match(seen[0], /^REJECTED: The owner has not said whether the booking came direct/, 'the model has to say which is which itself (agency "none")');
});

test('an expense about a guest he names may take the villa of that guest\'s stay; a villa nobody named still may not be picked', async () => {
  await fresh();
  let seen = [];
  const a = await t.say('I refunded the Webers 500 because the air conditioning broke',
    [() => calls([use('find_stays', { query: 'Weber' })]), () => calls([rec('propose_expense', 'create', '', { amount: '500', vendor: 'Weber', category: 'other', villa: f.villa.sol, description: 'Refund, air conditioning broke' })]), () => text('Here is the expense card for Villa Sol, where the Webers stay.')]);
  assert.deepEqual(a.proposals.map(p => [p.tool, p.patch.house_id, p.patch.gross_cents]), [['propose_expense', f.villa.sol, 50000]], JSON.stringify(a));
  assert.match(a.proposals[0].warnings.join(' '), /Villa taken from the stay of .*Weber.*: Villa Sol\./, 'and the card says where the villa came from');
  // the same expense put on another villa: refused, the Webers are not there
  await fresh();
  const b = await t.say('I refunded the Webers 500 because the air conditioning broke',
    [() => calls([use('find_stays', { query: 'Weber' })]), () => calls([rec('propose_expense', 'create', '', { amount: '500', vendor: 'Weber', category: 'other', villa: f.villa.roca })]), body => { seen = results(body); return text('Which villa is it for?'); }]);
  assert.match(seen[0], /^REJECTED: The owner did not name Can Roca/);
  assert.equal(b.proposals.length, 0);
  // no guest looked up: as before
  await fresh();
  const c = await t.say('Paid the plumber 300 in cash',
    [() => calls([rec('propose_expense', 'create', '', { amount: '300', vendor: 'Plumber', category: 'maintenance_repairs', villa: f.villa.sol, method: 'cash' })]), body => { seen = results(body); return text('Which villa is it for?'); }]);
  assert.match(seen[0], /^REJECTED: The owner did not name Villa Sol/);
  // a new stay never takes its villa this way
  await fresh();
  const d = await t.say('The Webers want to come again from 1 to 8 October 2027 for 9,000 direct',
    [() => calls([use('find_stays', { query: 'Weber' })]), () => calls([stay({ villa: f.villa.sol, guest: 'Weber', arrival: '2027-10-01', departure: '2027-10-08', rent: '9000', agency: 'none' })]), body => { seen = results(body); return text('Which villa is it for?'); }]);
  assert.match(seen[0], /^REJECTED: .*did not name Villa Sol/);
  assert.equal(d.proposals.length, 0);
});

test('the instructions cover what the stand-in model found missing', () => {
  for (const re of [/booking is direct .*agency "none", and no question/, /only sounds like one on the list/, /may take the villa of that guest's stay/, /Nothing in the app repeats by itself/, /Building work .* maintenance_repairs/, /Never make an expense for something still to be arranged/]) assert.match(RULES, re);
});

// The attack on amounts in words (2 December 2026): the checks that look for an amount beside "a night", "dollars" or
// "security deposit" read figures only, so the same amount said in words passed.
test('a rate, dollars and a security deposit said in words are caught like figures; the reply check reads words and bare thousands', async () => {
  await fresh();
  let seen = [];
  await t.say('Lord Ashcombe, Villa Sol, 10 to 20 August 2027, nine thousand five hundred a night, direct',
    [() => calls([stay({ villa: f.villa.sol, guest: 'Lord Ashcombe', arrival: '2027-08-10', departure: '2027-08-20', rent: '9500', agency: 'none' })]), body => { seen = results(body); return text('Is that per night?'); }]);
  assert.match(seen[0], /^REJECTED: .*PER NIGHT/);
  await fresh();
  await t.say('Anna Smith paid five thousand dollars by transfer',
    [() => calls([use('find_stays', { query: 'Anna Smith' })]), body => calls([rec('propose_payment', 'record', idsIn(results(body)[0])[0], { amount: '5000', method: 'transfer' })]), body => { seen = results(body); return text('What is that in euros?'); }]);
  assert.match(seen[0], /^REJECTED: .*another currency/);
  await fresh();
  const b = await t.say('The Müllers paid the 7,000 balance by transfer and the security deposit of 5,000 in cash',
    [() => calls([use('find_stays', { query: 'Müller' })]), body => { const id = idsIn(results(body)[0])[0]; return calls([rec('propose_payment', 'record', id, { amount: '7000', method: 'transfer', label: 'Balance' }), rec('propose_payment', 'record', id, { amount: '5000', method: 'cash', label: 'Deposit' })]); },
      body => { seen = results(body); return text('Here is the payment card for the balance.'); }]);
  assert.match(seen[0], /^Card shown/, 'the 7,000 balance is a payment');
  assert.match(seen[1], /^REJECTED: The owner is talking about a SECURITY deposit of 5000\.00 EUR/, 'the 5,000 is the deposit');
  assert.deepEqual(b.proposals.map(p => p.patch.amount_cents), [700000]);
  // the reply check: an invented total in words, or with thousands and no sign, goes back to the model
  await fresh();
  let rounds = 0;
  const r = await t.say('How much did I spend on cleaning this year?', [() => { rounds++; return text('You spent four thousand two hundred euros on cleaning this year.'); }, () => { rounds++; return text('You spent 4,200 on cleaning this year.'); }]);
  assert.equal(rounds, 2, 'sent back once');
  assert.doesNotMatch(r.reply, /4,200|four thousand/, 'and the second invented figure is replaced');
});
