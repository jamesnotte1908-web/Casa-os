// (4/24) James, 5 December 2026: when the total of an expense is corrected by hand, its base and IVA are cleared
// (empty, never 0) instead of kept as read, so the accountant's file never shows a base and an IVA that do not make the
// total. When the total did not change, nothing changes. Driven through the real site in a DOM (tests/helpers/app.mjs):
// the expense form (Accounts, "Edit this expense", and the chat's "Correct it" open the same form), the accountant's
// file, the chat's expense card (a total tapped and typed over) and the chat's "Change an expense" card with its Undo.
// The typed correction of a card ("the total was 130") and the new assistant's change card: iva-total-corrected-worker.
// Every test here fails on the code before (base and IVA were kept as read).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, card, HOUSE, WS, sleep } from './helpers/app.mjs';
import { csvForExpenses } from '../site/lib.js';

// imported as a whole, so that this file still runs on the code before (where the rule does not exist)
const inv = await import('../site/assistant/invoices.js');

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const exp = (id, vendor, gross, net, vat, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, date: T, vendor, description: 'Invoice ' + vendor, category: 'electricity', gross_cents: gross, net_cents: net, vat_cents: vat, vat_bps: net == null ? null : 2100, method: 'transfer', receipt_path: WS + '/receipts/' + id + '.jpg', needs_review: false, deleted_at: null, invoice_number: 'F-' + id, source: 'photo' }, more || {});
const expenses = [
  exp('e-endesa', 'Endesa', 12100, 10000, 2100),            // its total will be corrected: base and IVA go
  exp('e-pool', 'Piscinas Ibiza', 24200, 20000, 4200),      // only its invoice number changes: base and IVA stay
  exp('e-misread', 'Ferreteria Can Pep', 1000, 10000, 2100), // a total misread as 10,00, corrected to the 121,00 base + IVA make: they stay
  exp('e-water', 'Aqualia', 6050, 5000, 1050)                // changed from the chat
];
let next = null;
const app = await bootApp({ tab: 'money', tables: { expenses }, intake: () => next() });
after(() => app.close());

const row = id => app.db.expenses.find(e => e.id === id);
const split = id => { const e = row(id); return [e.gross_cents, e.net_cents, e.vat_cents, e.vat_bps]; };
const sheet = () => app.$('.scrim .sheet');
const field = label => [...sheet().querySelectorAll('.field')].find(x => x.querySelector('.label').textContent.trim() === label);
const type = (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); };
const saveButton = () => [...sheet().querySelectorAll('button')].find(b => /^(Save expense|Saving…)$/.test(b.textContent.trim()));
const updates = id => app.log.writes.filter(w => w.table === 'expenses' && w.op === 'update' && w.id === id);
async function openEdit(vendor) {
  app.click(await app.until(() => app.$$('.main .row .grow').find(r => r.textContent.includes(vendor)), 'the row of ' + vendor));
  app.click(await app.until(() => sheet() && app.byText('.sheet button', /^Edit this expense$/), 'the expense sheet'));
  await app.until(() => sheet() && saveButton(), 'the edit form');
}
async function save() { await sleep(30); app.click(saveButton()); await app.until(() => !sheet(), 'the form to close'); }
const hint = () => field('Total on the invoice').querySelector('.muted').textContent.trim();
const fileRows = () => csvForExpenses(app.db.expenses, [], 'all', 'this_month', T).text.split('\r\n').map(l => l.split(';').map(c => c.replace(/^"|"$/g, '')));

test('the rule: base and IVA stay with the total they were read with', () => {
  assert.equal(typeof inv.ivaKept, 'function', 'one rule, in site/assistant/invoices.js (shared with the Worker)');
  assert.equal(inv.ivaKept(12100, 12100, 10000, 2100), true, 'the total did not change');
  assert.equal(inv.ivaKept(12100, 13000, 10000, 2100), false, 'a total corrected by hand');
  assert.equal(inv.ivaKept(1000, 12100, 10000, 2100), true, 'corrected to what base + IVA make: they stay');
  assert.equal(inv.ivaKept(null, 13000, 10000, 2100), false, 'no total read (the app was asking for it): a total they do not make empties them (round 2)');
  assert.equal(inv.ivaKept(12100, 13000, null, 2100), false, 'an IVA alone does not make the new total');
  assert.deepEqual(inv.ivaCleared({ gross_cents: 12100, net_cents: 10000, vat_cents: 2100, vat_bps: 2100 }, 13000), { net_cents: null, vat_cents: null, vat_bps: null }, 'emptied: null, never 0');
  assert.deepEqual(inv.ivaCleared({ gross_cents: 12100, net_cents: 10000, vat_cents: 2100, vat_bps: 2100 }, 12100), {}, 'the same total: nothing goes');
  assert.deepEqual(inv.ivaCleared({ gross_cents: 12000, net_cents: null, vat_cents: null, vat_bps: null }, 13000), {}, 'nothing to empty');
  assert.deepEqual(inv.ivaCleared({ gross_cents: '12100', net_cents: '10000', vat_cents: '2100', vat_bps: 2100 }, 13000), { net_cents: null, vat_cents: null, vat_bps: null }, 'figures as the database may send them');
});

test('the expense form: a total corrected by hand empties base and IVA; anything else leaves them as read', async () => {
  // only the invoice number: base and IVA as read, and no write of them at all
  await openEdit('Piscinas Ibiza');
  type(field('Total on the invoice').querySelector('input'), '242'); await sleep(30);
  assert.doesNotMatch(hint(), /base and IVA/i, 'the same total: nothing is said about the base and IVA');
  type(field('Invoice number').querySelector('input'), 'F-pool-b');
  await save();
  assert.deepEqual(split('e-pool'), [24200, 20000, 4200, 2100], 'base, IVA and rate as read');
  const pool = updates('e-pool').pop().patch;
  assert.ok(!('net_cents' in pool) && !('vat_cents' in pool) && !('vat_bps' in pool), 'the edit does not write them');
  // the total corrected: base, IVA and rate are emptied, and the line under the box says so before Save
  await openEdit('Endesa');
  type(field('Total on the invoice').querySelector('input'), '130'); await sleep(30);
  assert.match(hint(), /^Saving €130\. The base and IVA read for €121 will be left empty\.$/);
  await save();
  assert.deepEqual(split('e-endesa'), [13000, null, null, null], 'null, never 0');
  const endesa = updates('e-endesa').pop().patch;
  assert.deepEqual([endesa.gross_cents, endesa.net_cents, endesa.vat_cents, endesa.vat_bps], [13000, null, null, null], 'written as empty');
  assert.equal(row('e-endesa').source, 'photo', 'still a photographed invoice');
  // its sheet says the base and IVA are not broken out
  app.click(await app.until(() => app.$$('.main .row .grow').find(r => r.textContent.includes('Endesa')), 'the row of Endesa'));
  await app.until(() => sheet() && /Base imponible/.test(sheet().textContent), 'the expense sheet');
  const kpi = label => [...sheet().querySelectorAll('.kpi')].find(k => k.textContent.startsWith(label)).textContent.slice(label.length).trim();
  assert.deepEqual([kpi('Base imponible'), kpi('IVA'), kpi('Total')], ['Not broken out', 'Not stated', '€130,00']);
  app.click(app.byText('.sheet button', /^Close$/)); await app.until(() => !sheet(), 'the sheet to close');
  // a misread total corrected to what the base and IVA make: they stay
  await openEdit('Ferreteria Can Pep');
  type(field('Total on the invoice').querySelector('input'), '121'); await sleep(30);
  assert.doesNotMatch(hint(), /base and IVA/i);
  await save();
  assert.deepEqual(split('e-misread'), [12100, 10000, 2100, 2100], 'base + IVA make the new total: kept');
});

test("the accountant's file: Base and IVA are empty for the corrected total, and as read for the others", () => {
  const rows = fileRows(), head = rows[0], at = name => head.indexOf(name);
  const line = id => { const r = rows.find(x => x[0] === id); return [r[at('Base')], r[at('IVA')], r[at('Total')]]; };
  assert.deepEqual(line('e-endesa'), ['', '', '130,00'], 'empty cells, not 0,00');
  assert.deepEqual(line('e-pool'), ['200,00', '42,00', '242,00']);
  assert.deepEqual(line('e-misread'), ['100,00', '21,00', '121,00']);
  for (const r of rows.slice(1)) if (r[at('Base')] !== '') {
    const c = s => Math.round(Number(s.replace(',', '.')) * 100);
    assert.equal(c(r[at('Base')]) + c(r[at('IVA')]), c(r[at('Total')]), r[0] + ': base + IVA make the total');
  }
});

// ---------- the chat ----------
const cur = () => app.cards().slice(-1)[0];
const rowOf = (c, label) => [...c.querySelectorAll('.fld')].find(f => ((f.querySelector('.k') || {}).textContent || '').trim().startsWith(label));
const labels = c => [...c.querySelectorAll('.fld .k')].map(k => k.textContent.trim());
async function show(proposal, said) { next = () => proposal; const n = app.cards().length; await app.send(said); await app.until(() => app.cards().length > n, 'the card'); await app.idle(); }
async function edit(label, value) {
  app.click(rowOf(cur(), label));
  const box = await app.until(() => cur().querySelector('input.input'), 'the box of ' + label);
  box.value = value; box.dispatchEvent(new app.win.Event('blur'));
  await app.until(() => !cur().querySelector('input.input'), 'the box closed'); await sleep(40);
}

test('the chat card: a total typed over the one read empties its base and IVA, and Confirm writes them empty', async () => {
  app.click(app.byText('.nav button', /^Chat$/));
  await show(card('create_expense', { amount: 121, net: 100, vat: 21, vat_pct: 21, vendor: 'Gas Ibiza', category: 'other', house_id: HOUSE, date: T, method: 'transfer', invoice_number: 'G-7' }, 'Gas Ibiza, 121'), 'Gas Ibiza invoice, 121');
  assert.ok(['Base imponible', 'IVA 21%'].every(l => labels(cur()).includes(l)), 'the card shows the base and IVA read: ' + labels(cur()));
  await edit('Paid to', 'Gas Ibiza SL');
  await edit('Total', '121');
  assert.ok(['Base imponible', 'IVA 21%'].every(l => labels(cur()).includes(l)), 'another line changed, or the same total: still there');
  await edit('Total', '130');
  assert.ok(!labels(cur()).some(l => /^(Base imponible|IVA)/.test(l)), 'gone from the card once the total is corrected: ' + labels(cur()));
  app.click(app.cardButton(cur(), /^Confirm expense/));
  const e = await app.until(() => app.db.expenses.find(x => x.vendor === 'Gas Ibiza SL'), 'the expense');
  assert.deepEqual([e.gross_cents, e.net_cents, e.vat_cents, e.vat_bps], [13000, null, null, null]);
});

test('the chat\'s "Change an expense" card: a new total says the base and IVA go, Confirm empties them, Undo puts them back', async () => {
  await show(card('update_expense', { expense_id: 'e-water', amount: 65 }, 'Aqualia: total 65'), 'The Aqualia bill was 65');
  const r = rowOf(cur(), 'Base and IVA');
  assert.ok(r, 'the card says what happens to the base and IVA: ' + labels(cur()));
  assert.equal(r.querySelector('.v').textContent.trim(), 'Left empty: they were read for €60,50');
  app.click(app.cardButton(cur(), /^Apply the change$/));
  await app.until(() => row('e-water').gross_cents === 6500, 'the change');
  assert.deepEqual(split('e-water'), [6500, null, null, null]);
  const undo = await app.until(() => { const chip = app.$$('.savedchip').filter(b => /Aqualia/.test(b.textContent)).pop(); const msg = chip && chip.closest('.msg'); return msg ? [...msg.querySelectorAll('button')].find(b => /^Undo this$/.test(b.textContent.trim())) : null; }, 'Undo this');
  app.click(undo);
  await app.until(() => row('e-water').gross_cents === 6050, 'the undo');
  assert.deepEqual(split('e-water'), [6050, 5000, 1050, 2100], 'Undo puts the base, IVA and rate back as read');
});
