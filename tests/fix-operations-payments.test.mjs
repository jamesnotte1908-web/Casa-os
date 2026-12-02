// Operations > Open stay > Money > the payment lines. Three faults of the testers (1 December 2026).
// 26. "+ Payment" wrote a line at once, for everything not yet RECEIVED: tapped twice on a stay of 10.500,50 it wrote
//     "Deposit 10.500,50" and "Balance 10.500,50", and Accounts > Still owed listed both, double the rent.
// 12. A deposit and a balance with their dates could not be recorded: both lines were due today, the due date could
//     not be changed and a line could not be taken off.
// 34. A line ticked as received always got today's date, with no way to change it, and "Money received" is counted
//     per month.
// Now nothing is written until Save: "+ Payment" and a tap on a line open the line (amount, due date, received or
// not and on which day). A new line is offered what no line covers yet. A line can be removed, after a question.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep } from './helpers/app.mjs';
import { HOUSES, stay, plus, T, hands } from './fix-operations-kit.mjs';

const app = await bootApp({ tab: 'ops', tables: { houses: HOUSES, bookings: [
  stay('b10', 'Laurent', 20, 27, 1050050),
  stay('b04', 'Smith', -4, 3, 840000, { status: 'in_stay', payments: [{ id: 'p04a', label: 'Deposit', due: plus(-45), amount: 252000, received: plus(-45), method: 'transfer' }, { id: 'p04b', label: 'Balance', due: plus(-10), amount: 588000, received: null }] })] } });
after(() => app.close());
const h = hands(app);
const row = id => app.db.bookings.find(b => b.id === id);
const lines = id => row(id).payments.map(p => [p.label, p.amount, p.due, p.received]);
const addButton = () => h.button(/^\+ Payment$/, h.moneyCard());
const openLine = async i => { app.click(h.payRows()[i].querySelector('.grow')); await app.until(() => /^Payment/.test(h.title()), 'the payment line to open'); };
const tick = async i => { app.click(h.payRows()[i].querySelector('button[aria-label="Received"]')); await app.until(() => /^Payment/.test(h.title()), 'the payment line to open'); };
const save = () => h.tap(/^Save$/);

test('26: "+ Payment" writes nothing by itself and offers what no line covers yet, so the lines cannot double the rent', async () => {
  await h.openStay('Laurent');
  app.click(addButton());
  await app.until(() => h.title() === 'Payment · Deposit', 'the new line');
  await sleep(60);
  assert.deepEqual(h.writes(), [], 'nothing is written by the tap on "+ Payment"');
  assert.equal(h.field('Amount').value, '10500.5', 'the whole rent, since no line covers any of it yet');
  assert.equal(h.field('Due').value, '', 'no due date is made up');
  await save();
  await app.until(() => h.writes().length === 1, 'the write');
  assert.deepEqual(lines('b10'), [['Deposit', 1050050, null, null]]);
  assert.match(row('b10').payments[0].id, /^[0-9a-f-]{36}$/, 'the line has an id of its own');
  await app.until(() => h.title() === 'Laurent', 'the stay sheet again');
  // the second tap: the rent is covered, so no amount is offered, and a line without an amount is not saved
  app.click(addButton());
  await app.until(() => h.title() === 'Payment · Balance', 'the second line');
  assert.equal(h.field('Amount').value, '');
  await save();
  await app.until(() => /Put in an amount first/.test(h.toast()), 'the message');
  assert.equal(h.writes().length, 1);
  assert.deepEqual(lines('b10'), [['Deposit', 1050050, null, null]], 'still one line of 10.500,50 on a rent of 10.500,50');
  await h.tap(/^Close$/, h.sheet().querySelector('.sheet-head'));
});

test('12: a deposit and a balance, each with its amount and its due date', async () => {
  await openLine(0);
  await h.type(h.field('Amount'), '3.150');
  await h.choose(h.field('Due'), plus(10));
  await save();
  await app.until(() => h.writes().length === 2, 'the write');
  assert.deepEqual(lines('b10'), [['Deposit', 315000, plus(10), null]]);
  await app.until(() => h.title() === 'Laurent', 'the stay sheet again');
  app.click(addButton());
  await app.until(() => h.title() === 'Payment · Balance', 'the balance line');
  assert.equal(h.field('Amount').value, '7350.5', 'what the deposit does not cover: 10.500,50 less 3.150');
  await h.choose(h.field('Due'), plus(20));
  await save();
  await app.until(() => h.writes().length === 3, 'the write');
  assert.deepEqual(lines('b10'), [['Deposit', 315000, plus(10), null], ['Balance', 735050, plus(20), null]]);
  assert.equal(row('b10').payments.reduce((n, p) => n + p.amount, 0), row('b10').rent_cents, 'the two lines add up to the rent');
  // an amount that cannot be read is not saved as something else
  await app.until(() => h.title() === 'Laurent', 'the stay sheet again');
  await openLine(1);
  await h.type(h.field('Amount'), '7.35o');
  await save();
  await app.until(() => /Put in an amount first/.test(h.toast()), 'the message');
  assert.equal(h.writes().length, 3);
  await h.tap(/^Close$/, h.sheet().querySelector('.sheet-head'));
});

test('12: a line added by mistake is taken off, after a question', async () => {
  app.click(addButton());
  await app.until(() => h.title() === 'Payment · Balance', 'a third line');
  await h.type(h.field('Amount'), '100');
  await save();
  await app.until(() => row('b10').payments.length === 3, 'the third line');
  await app.until(() => h.title() === 'Laurent', 'the stay sheet again');
  await openLine(2);
  await h.tap(/^Remove this line$/);
  await app.until(() => /^Remove “Balance €100”\?$/.test(h.title()), 'the question');
  await h.tap(/^Keep it$/);
  await sleep(60);
  assert.equal(row('b10').payments.length, 3, 'asking removes nothing');
  await h.tap(/^Remove this line$/);
  await h.tap(/^Yes, remove it$/);
  await app.until(() => row('b10').payments.length === 2, 'the line to go');
  assert.deepEqual(lines('b10'), [['Deposit', 315000, plus(10), null], ['Balance', 735050, plus(20), null]]);
  await app.until(() => /Payment line removed/.test(h.toast()), 'the message, after the write');
  await app.until(() => h.title() === 'Laurent', 'the stay sheet again');
  await h.close();
});

test('34: ticking a line asks on which day the money came in, and writes that day', async () => {
  await h.openStay('Smith');
  const n = h.writes().length;
  app.click(addButton());
  await app.until(() => h.title() === 'Payment · Balance', 'a new line');
  assert.equal(h.field('Amount').value, '', 'Smith\'s two lines cover the rent: nothing is offered (it used to offer 5.880 once more)');
  await h.tap(/^Close$/, h.sheet().querySelector('.sheet-head'));
  await tick(1);
  await sleep(60);
  assert.equal(h.writes().length, n, 'the tick writes nothing by itself');
  assert.equal(h.field('Received on').value, T, 'today is filled in');
  await h.choose(h.field('Received on'), plus(3));
  await save();
  await app.until(() => /Put in the day the money came in/.test(h.toast()), 'a day still to come is refused');
  assert.equal(h.writes().length, n);
  await h.choose(h.field('Received on'), plus(-30));
  await save();
  await app.until(() => h.writes().length === n + 1, 'the write');
  assert.deepEqual(lines('b04'), [['Deposit', 252000, plus(-45), plus(-45)], ['Balance', 588000, plus(-10), plus(-30)]]);
  assert.equal(row('b04').payments[0].method, 'transfer', 'what else a line carries is kept');
  await app.until(() => h.title() === 'Smith', 'the stay sheet again');
  assert.match(h.moneyCard().textContent, /Paid in full/);
});

test('34: the day of a line already received can be changed, and a line can be set back to not received', async () => {
  const n = h.writes().length;
  await openLine(0);
  assert.equal(h.field('Received on').value, plus(-45));
  await h.choose(h.field('Received on'), plus(-50));
  await save();
  await app.until(() => h.writes().length === n + 1, 'the write');
  assert.equal(row('b04').payments[0].received, plus(-50));
  await app.until(() => h.title() === 'Smith', 'the stay sheet again');
  await tick(1);                                                         // a tap on the tick of a received line
  await sleep(60);
  assert.equal(h.writes().length, n + 1, 'a slip on a tick loses nothing');
  assert.ok(!h.field('Received on'), '"Not yet" is offered: no day to fill in');
  await save();
  await app.until(() => h.writes().length === n + 2, 'the write');
  assert.equal(row('b04').payments[1].received, null);
  await app.until(() => h.title() === 'Smith', 'the stay sheet again');
  assert.match(h.moneyCard().textContent, /€5\.880 still owed/);
});
