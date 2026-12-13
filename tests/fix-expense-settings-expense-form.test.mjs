// The expense form, three faults the testers found on 1 December 2026 (driven through the real site in a DOM).
// 1. A second tap on "Save expense" before the first save had come back saved the expense twice.
// 2. Saving an edit always wrote "Typed in by hand" over where the expense came from, also for a photographed invoice
//    whose photo is still attached.
// 3. With "-50" in the box the line under it said "Saving −€50" and Save then answered "Put in an amount first".
// What happens to the base and the IVA when the total of a photographed invoice is corrected was the owner's decision
// (James, 5 December 2026: they are emptied): tests/iva-total-corrected.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const photo = { id: 'e-photo', workspace_id: WS, house_id: HOUSE, date: T, vendor: 'Endesa', description: 'Electricity', category: 'electricity', gross_cents: 12100, net_cents: 10000, vat_cents: 2100, vat_bps: 2100, method: 'direct_debit', receipt_path: WS + '/receipts/a.jpg', needs_review: false, deleted_at: null, invoice_number: 'FE-1', source: 'photo' };
const said = { id: 'e-chat', workspace_id: WS, house_id: HOUSE, date: T, vendor: 'Pedro', description: 'Garden', category: 'garden', gross_cents: 12000, net_cents: null, vat_cents: null, vat_bps: null, method: 'cash', receipt_path: null, needs_review: false, deleted_at: null, invoice_number: null, source: 'chat' };
const app = await bootApp({ tab: 'money', tables: { expenses: [photo, said] } });
after(() => app.close());

// every answer from the database arrives this much later, as on a phone with a weak signal
const realText = Response.prototype.text; let delay = 0;
Response.prototype.text = async function () { if (delay) await sleep(delay); return realText.call(this); };
const sheet = () => app.$('.scrim .sheet');
const field = label => { const f = [...sheet().querySelectorAll('.field')].find(x => x.querySelector('.label').textContent.trim() === label); return f.querySelector('input'); };
const hint = label => { const f = [...sheet().querySelectorAll('.field')].find(x => x.querySelector('.label').textContent.trim() === label); return f.querySelector('.muted').textContent.trim(); };
const type = (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); };
const saveButton = () => [...sheet().querySelectorAll('button')].find(b => /^(Save expense|Saving…)$/.test(b.textContent.trim()));
const toast = () => (app.$('.toast') || { textContent: '' }).textContent;
const inserts = () => app.log.writes.filter(w => w.table === 'expenses' && w.op === 'insert');

test('fault 21: the line under the amount does not say "Saving" for an amount that Save refuses', async () => {
  app.click(await app.until(() => app.byText('button', /^Add an expense$/), 'the Add an expense button'));
  await app.until(() => sheet() && field('Total on the invoice'), 'the expense form');
  type(field('Total on the invoice'), '-50'); await sleep(30);
  assert.doesNotMatch(hint('Total on the invoice'), /Saving/, 'no "Saving −€50" for an amount that cannot be saved');
  assert.match(hint('Total on the invoice'), /Type the total as an amount above zero/, 'it says how to type it instead');
  app.click(saveButton());
  await app.until(() => /Put in an amount first/.test(toast()), 'the refusal');
  assert.equal(inserts().length, 0, 'nothing was saved');
  type(field('Total on the invoice'), '1.234,56'); await sleep(30);
  assert.match(hint('Total on the invoice'), /Saving €1\.234,56/, 'an amount that will be saved is still shown back');
});

test('fault 1: two taps on "Save expense" while the first save is under way save one expense', async () => {
  type(field('Total on the invoice'), '250'); type(field('Paid to'), 'Double Expense'); await sleep(30);
  delay = 250;
  app.click(saveButton());
  await sleep(60);   // the first save is on its way; the answer comes 250 ms later
  const again = saveButton();
  assert.ok(again, 'the form is still open while the save is under way');
  assert.equal(again.disabled, true, 'the button does not take a second tap');
  assert.equal(again.textContent.trim(), 'Saving…', 'and it says that the save is under way');
  app.click(again);
  await app.until(() => !sheet(), 'the form to close');
  await sleep(400); delay = 0;
  assert.deepEqual(inserts().map(w => [w.row.vendor, w.row.gross_cents]), [['Double Expense', 25000]], 'one expense, in cents');
  assert.equal(app.db.expenses.filter(e => e.vendor === 'Double Expense').length, 1);
});

test('fault 1: two taps in the same instant also save one expense', async () => {
  app.click(app.byText('button', /^Add an expense$/));
  await app.until(() => sheet() && field('Total on the invoice'), 'the expense form');
  type(field('Total on the invoice'), '80'); type(field('Paid to'), 'Same Instant'); await sleep(30);
  const b = saveButton(); app.click(b); app.click(b);
  await app.until(() => !sheet(), 'the form to close');
  await sleep(150);
  assert.equal(app.db.expenses.filter(e => e.vendor === 'Same Instant').length, 1);
});

test('a save that fails gives the button back, so the owner can try again', async () => {
  app.click(app.byText('button', /^Add an expense$/));
  await app.until(() => sheet() && field('Total on the invoice'), 'the expense form');
  type(field('Total on the invoice'), '40'); type(field('Paid to'), 'Second Try'); await sleep(30);
  const real = app.db.expenses; delete app.db.expenses;   // the table is away for one request: the save fails
  app.click(saveButton());
  await app.until(() => toast() && !/Expense added/.test(toast()), 'the error message');
  app.db.expenses = real;
  assert.ok(sheet(), 'the form stays open with what was typed');
  await app.until(() => saveButton() && !saveButton().disabled && saveButton().textContent.trim() === 'Save expense', 'the button to come back');
  app.click(saveButton());
  await app.until(() => app.db.expenses.filter(e => e.vendor === 'Second Try').length === 1, 'the expense after the second try');
});

const edit = async (vendor, change) => {
  app.click(await app.until(() => app.$$('.main .row .grow').find(r => r.textContent.includes(vendor)), 'the row of ' + vendor));
  app.click(await app.until(() => sheet() && app.byText('.sheet button', /^Edit this expense$/), 'the expense sheet'));
  await app.until(() => sheet() && saveButton(), 'the edit form');
  change();
  await sleep(30); app.click(saveButton());
  await app.until(() => !sheet(), 'the form to close');
};
const cameFrom = async vendor => {
  app.click(await app.until(() => app.$$('.main .row .grow').find(r => r.textContent.includes(vendor)), 'the row of ' + vendor));
  await app.until(() => sheet() && /Came from/.test(sheet().textContent), 'the expense sheet');
  const row = [...sheet().querySelectorAll('.kpi')].find(k => /Came from/.test(k.textContent)); const text = row.textContent.replace('Came from', '').trim();
  app.click(app.byText('.sheet button', /^Close$/)); await app.until(() => !sheet(), 'the sheet to close');
  return text;
};

test('faults 4 and 24: editing an expense keeps where it came from (a photographed invoice stays one)', async () => {
  await edit('Endesa', () => type(field('Invoice number'), 'FE-1b'));
  const e = app.db.expenses.find(x => x.id === 'e-photo');
  assert.equal(e.invoice_number, 'FE-1b', 'the edit was saved');
  assert.equal(e.source, 'photo', 'still a photographed invoice in the records');
  assert.equal(e.receipt_path, WS + '/receipts/a.jpg', 'its photo is still attached');
  assert.equal(await cameFrom('Endesa'), 'Photographed invoice');
  const patch = app.log.writes.filter(w => w.table === 'expenses' && w.op === 'update' && w.id === 'e-photo').pop().patch;
  assert.ok(!('source' in patch), 'an edit does not write the source at all');
  await edit('Pedro', () => type(field('Total on the invoice'), '130'));
  const c = app.db.expenses.find(x => x.id === 'e-chat');
  assert.equal(c.gross_cents, 13000); assert.equal(c.source, 'chat');
  assert.equal(await cameFrom('Pedro'), 'What you said');
});

test('a new expense typed in the form is still marked as typed in by hand', () => {
  assert.equal(app.db.expenses.find(e => e.vendor === 'Double Expense').source, 'manual');
});
