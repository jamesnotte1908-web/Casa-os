// The stay sheet (tap a stay on the calendar), found by the testers on 1 December 2026:
//   * fault 12: a deposit and a balance with their dates could not be recorded. "Add a payment line" wrote a line at once:
//     the first one for the whole rent, the second for 0, both due today (so "overdue" from the next day), and a line
//     could be neither changed nor taken off. Now the line is shown first, with its amount and its due date to set; a
//     line can be changed, and removed after a question. An amount or a due date that cannot be read is not saved;
//   * fault 32: removing a stay said "the accountant's row shows VOID". The accountant's file holds expenses only: it has
//     no row for a stay. The words now say what happens: nothing is wiped, it can be put back from Settings.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep } from './helpers/app.mjs';
import { stay, day, typed, hands } from './fix-booking-kit.mjs';

const app = await bootApp({ tab: 'calendar', tables: { bookings: [
  stay('b1', 'Familia Inventada', day(12), day(19)),
  stay('b2', 'Paid Guest', day(21), day(25), { rent_cents: 500000, payments: [{ id: 'p-got', label: 'Deposit', due: day(1), amount: 150000, received: day(2), method: 'transfer' }] })] } });
after(() => app.close());
const h = hands(app);
const row = id => app.db.bookings.find(b => b.id === id);
const lines = id => row(id).payments.map(p => [p.label, p.amount, p.due, p.received]);
const openSheet = async name => { app.click((await app.until(() => [...app.$$('.main .row')].find(r => r.textContent.includes(name)), name)).querySelector('.grow')); await app.until(() => h.title() === name, 'the sheet of ' + name); };
const payments = () => [...h.sheet().querySelectorAll('section.card')].find(s => /^Payments/.test(s.textContent.trim()));
const lineRow = label => [...payments().querySelectorAll('.row')].find(r => r.querySelector('.t').textContent.trim() === label);
const box = label => { const f = [...payments().querySelectorAll('.field')].find(x => x.querySelector('.label').textContent.trim() === label); return f ? f.querySelector('input') : null; };
const setDue = async iso => { await h.type(box('Due'), iso ? typed(iso) : ''); box('Due').dispatchEvent(new app.win.Event('blur')); await sleep(30); };

test('fault 12: a deposit of 2.400 due on a day he chooses, then the balance due on arrival', async () => {
  await app.until(() => h.button(/^Add a booking$/, app.doc), 'the calendar');
  app.click(app.$('button[aria-label="Next month"]')); await sleep(60);
  await openSheet('Familia Inventada');
  await h.tap(/^Add a payment line$/, payments());
  await app.until(() => box('Amount'), 'the new line, to fill in');
  assert.equal(h.writes().length, 0, 'nothing is written until he saves the line');
  assert.equal(box('Amount').value, '8000', 'the amount offered is what no line covers yet');
  assert.equal(box('Due').value, '', 'and no due date is made up');
  await h.type(box('Amount'), '2.400'); await setDue(day(2));
  await h.tap(/^Save$/, payments());
  await app.until(() => row('b1').payments.length === 1, 'the deposit');
  assert.deepEqual(lines('b1'), [['Deposit', 240000, day(2), null]]);
  await app.until(() => !box('Amount') && lineRow('Deposit'), 'the line in the list');
  assert.match(lineRow('Deposit').textContent, /Due 2 \w+.*€2\.400/);
  await h.tap(/^Add a payment line$/, payments());
  await app.until(() => box('Amount'), 'the second line');
  assert.equal(box('Amount').value, '5600', 'the rest');
  await setDue(day(12));
  await h.tap(/^Save$/, payments());
  await app.until(() => row('b1').payments.length === 2, 'the balance');
  assert.deepEqual(lines('b1'), [['Deposit', 240000, day(2), null], ['Balance', 560000, day(12), null]]);
});

test('a line can be changed: its amount and its due date, nothing else of it', async () => {
  const id = row('b1').payments[0].id;
  await h.tap(/^Edit$/, lineRow('Deposit'));
  await app.until(() => box('Amount'), 'the line, open');
  assert.deepEqual([box('Amount').value, box('Due').value], ['2400', typed(day(2))]);
  await h.type(box('Amount'), '2500,50'); await setDue(day(3));
  await h.tap(/^Save$/, payments());
  await app.until(() => row('b1').payments[0].amount === 250050, 'the change');
  assert.deepEqual(row('b1').payments[0], { id, label: 'Deposit', due: day(3), amount: 250050, received: null });
  assert.equal(row('b1').payments.length, 2);
});

test('an amount that cannot be read, or none, is not saved as a line', async () => {
  const was = JSON.stringify(row('b1').payments), n = h.writes().length;
  await h.tap(/^Edit$/, lineRow('Balance'));
  await app.until(() => box('Amount'), 'the line, open');
  for (const [text, says] of [['5.600,-', 'Amount: I could not read that amount.'], ['', 'Put in an amount first'], ['0', 'Put in an amount first']]) {
    await h.type(box('Amount'), text);
    await h.tap(/^Save$/, payments()); await sleep(100);
    assert.ok(box('Amount'), '"' + text + '": the line is still open');
    assert.equal(h.writes().length, n, '"' + text + '": nothing was written');
    assert.equal(h.toast(), says);
  }
  // a due date that is no date: his text stays, the line says so, and nothing is saved with the old date in its place
  await h.type(box('Amount'), '5600');
  await h.type(box('Due'), 'on arrival'); box('Due').dispatchEvent(new app.win.Event('blur')); await sleep(30);
  assert.equal(box('Due').value, 'on arrival');
  assert.match(payments().textContent, /Due: Type it like this: \d\d\/\d\d\/\d{4}/);
  await h.tap(/^Save$/, payments()); await sleep(100);
  assert.equal(h.writes().length, n, 'a due date that cannot be read: nothing was written');
  assert.equal(h.toast(), 'Due: I could not read that date.');
  await h.tap(/^Cancel$/, payments());
  await app.until(() => !box('Amount'), 'the line closed');
  assert.equal(JSON.stringify(row('b1').payments), was);
});

test('a line can be removed, after a question; "Keep it" keeps it', async () => {
  await h.tap(/^Edit$/, lineRow('Balance'));
  await h.tap(/^Remove this line$/, payments());
  await app.until(() => h.title() === 'Remove this payment line?', 'the question');
  assert.match(h.sheetText(), /Balance · €5\.600/);
  await h.tap(/^Keep it$/);
  await app.until(() => h.title() === 'Familia Inventada', 'the stay sheet again');
  assert.equal(row('b1').payments.length, 2);
  await h.tap(/^Remove this line$/, payments());
  await app.until(() => h.title() === 'Remove this payment line?', 'the question');
  await h.tap(/^Yes, remove it$/);
  await app.until(() => row('b1').payments.length === 1, 'the line gone');
  assert.deepEqual(lines('b1'), [['Deposit', 250050, day(3), null]]);
  app.click(h.sheet().querySelector('.sheet-head button'));
  await h.closed();
});

test('a line marked as received: the question says that the money received goes down', async () => {
  await openSheet('Paid Guest');
  await h.tap(/^Edit$/, lineRow('Deposit'));
  await h.tap(/^Remove this line$/, payments());
  await app.until(() => h.title() === 'Remove this payment line?', 'the question');
  assert.match(h.sheetText(), /Deposit · €1\.500/);
  assert.match(h.sheetText(), /It is marked as received\. Removing it takes that amount off the money received\./);
  await h.tap(/^Keep it$/);
  await app.until(() => h.title() === 'Paid Guest', 'the stay sheet again');
  assert.deepEqual(row('b2').payments, [{ id: 'p-got', label: 'Deposit', due: day(1), amount: 150000, received: day(2), method: 'transfer' }]);
  await h.tap(/^Cancel$/, payments());
});

test('fault 32: removing a stay does not speak of the accountant\'s file, which has no row for a stay', async () => {
  await h.tap(/^Remove$/);
  await app.until(() => h.title() === 'Remove Paid Guest?', 'the question');
  assert.doesNotMatch(h.sheetText(), /accountant|VOID/);
  assert.match(h.sheetText(), /Nothing is wiped\. You can put it back from Settings\./);
  await h.tap(/^Yes, remove it$/);
  await app.until(() => row('b2').deleted_at, 'the stay removed');
  await app.until(() => h.toast(), 'the message');
  assert.equal(h.toast(), 'Removed. You can put it back from Settings.');
});
