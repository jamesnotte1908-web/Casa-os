// (4/24) James, 5 December 2026, round 2: a total set by hand that is not the total AS READ keeps the base and IVA only
// when they make it to the cent; otherwise base, IVA and rate become null (never 0). It is compared with the total as
// read, never with the figure in the box just before. Here: the one rule (site/assistant/invoices.js, shared with the
// Worker), the chat's expense card on the real site in a DOM (tests/helpers/app.mjs), and the owner's words in French
// and Spanish. The chat's questions and typed corrections: iva-total-as-read-worker.test.mjs.
// The checker of round 1: on the card, a typo in Total ('130,,', which the one parser cannot read: Not set) and then 130
// kept base 100 and IVA 21, because the figure before 130 was "not set". Every test here fails on the code before.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, card, HOUSE, WS, sleep } from './helpers/app.mjs';

// imported as a whole, so that this file still runs on the code before (where the rule does not exist)
const inv = await import('../site/assistant/invoices.js');

test('the rule: the total as read, or base + IVA to the cent; anything else empties them, and his own rate stays', () => {
  for (const k of ['ivaKept', 'totalByHand', 'rateSaid']) assert.equal(typeof inv[k], 'function', k + ' in site/assistant/invoices.js');
  assert.equal(inv.ivaKept(13000, 13000, 10000, 2100), true, 'the total as read: nothing changes');
  assert.equal(inv.ivaKept(13000, 12100, 10000, 2100), true, 'base + IVA make it');
  assert.equal(inv.ivaKept(13000, 12500, 10000, 2100), false, 'a third total');
  assert.equal(inv.ivaKept(null, 12500, 10000, 2100), false, 'no total was read ("How much was it?"): a total they do not make empties them');
  assert.equal(inv.ivaKept(null, 12100, 10000, 2100), true, 'no total was read, and they make the one he gives');
  assert.equal(inv.ivaKept(13000, 12100, 10000, 2099), false, 'one cent off is off');
  assert.equal(inv.ivaKept(13000, null, 10000, 2100), true, 'no total yet (a typo): nothing is decided');
  assert.equal(inv.ivaKept([100000, 121000], 121000, null, 21000), true, 'a figure the app offered in its own question');
  // (round 3: on a draft, totalByHand(draft, figures before, figures as read, { rate }))
  const asRead = { amount: 130, net: 100, vat: 21, vat_pct: 21 };
  const card1 = { amount: 125, net: 100, vat: 21, vat_pct: 21 };
  assert.equal(inv.totalByHand(card1, { amount: 121, net: 100, vat: 21, vat_pct: 21 }, asRead), true);
  assert.deepEqual(card1, { amount: 125, net: null, vat: null, vat_pct: null }, 'null, never 0, the rate with them');
  const card2 = { amount: 110, net: 100, vat: 21, vat_pct: 10 };
  inv.totalByHand(card2, { amount: 121, net: 100, vat: 21, vat_pct: 21 }, { amount: 121, net: 100, vat: 21, vat_pct: 21 }, { rate: 10 });
  assert.deepEqual(card2, { amount: 110, net: null, vat: null, vat_pct: 10 }, 'a rate he states with the new total stays');
  const card3 = { amount: 121, net: 100, vat: 21, vat_pct: 21 };
  assert.equal(inv.totalByHand(card3, { amount: null, net: 100, vat: 21, vat_pct: 21 }, asRead), false);
  assert.deepEqual(card3, { amount: 121, net: 100, vat: 21, vat_pct: 21 });
  assert.deepEqual(inv.ivaCleared({ gross_cents: 12100, net_cents: 10000, vat_cents: 2100, vat_bps: 2100 }, 11000, true), { net_cents: null, vat_cents: null }, 'his rate stays on a row too');
  // his rate is in his words, never one the model copied back from the card
  assert.equal(inv.rateSaid('the total was 110, IVA at 10%', 10), true);
  assert.equal(inv.rateSaid('le total était 130, TVA à 20 %', 20), true);
  assert.equal(inv.rateSaid('el total era 110, IVA al 10 por ciento', 10), true);
  assert.equal(inv.rateSaid('IVA 10,5 %', 10.5), true);
  assert.equal(inv.rateSaid('the total was 121', 21), false);
  assert.equal(inv.rateSaid('total 130, IVA 21', 21), false, 'a figure after IVA alone may be the IVA in euros');
});

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
let next = null;
const aqualia = { id: 'e-aq', workspace_id: WS, house_id: HOUSE, date: T, vendor: 'Aqualia', description: 'Water', category: 'water', gross_cents: 6050, net_cents: 5000, vat_cents: 1050, vat_bps: 2100, method: 'transfer', receipt_path: null, needs_review: false, deleted_at: null, invoice_number: 'AQ-3', source: 'photo' };
const app = await bootApp({ tab: 'chat', tables: { expenses: [aqualia] }, intake: () => next() });
after(() => app.close());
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
async function confirm(vendor) {
  app.click(app.cardButton(cur(), /^Confirm expense/));
  const e = await app.until(() => app.db.expenses.find(x => x.vendor === vendor), 'the expense of ' + vendor);
  return [e.gross_cents, e.net_cents, e.vat_cents, e.vat_bps];
}
const ivaShown = () => labels(cur()).filter(l => /^(Base imponible|IVA)/.test(l));
const read = (vendor, more) => Object.assign({ amount: 121, net: 100, vat: 21, vat_pct: 21, vendor, category: 'other', house_id: HOUSE, date: T, method: 'transfer', invoice_number: vendor.slice(0, 3) + '-1' }, more || {});

test('the card: a typo in Total, then 130: compared with the total as read, the base and IVA go', async () => {
  await show(card('create_expense', read('Typo SL'), 'Typo SL, 121'), 'Typo SL invoice, 121');
  await edit('Total', '130,,');
  assert.match(rowOf(cur(), 'Total').querySelector('.v').textContent, /Not set/, 'the parser cannot read it');
  await edit('Total', '130');
  assert.deepEqual(ivaShown(), [], 'gone from the card: ' + labels(cur()));
  assert.deepEqual(await confirm('Typo SL'), [13000, null, null, null], 'null, never 0: it wrote 13000, 10000, 2100, 2100');
});

test('the card: a total he types where none was read, or after he answered "Is the total 121 €?", against the total as read', async () => {
  // base and IVA read, no total: the total he types is not one they make
  await show(card('create_expense', read('NoTotal SL', { amount: null }), 'NoTotal SL'), 'NoTotal SL invoice');
  await edit('Total', '130');
  assert.deepEqual(await confirm('NoTotal SL'), [13000, null, null, null]);
  // he tapped 121 (base + IVA) for an invoice read as 130; the card carries 130 as read (the Worker gives it)
  await show(card('create_expense', read('Tapped SL'), 'Tapped SL, 121', { total_read: 130 }), 'Tapped SL invoice');
  await edit('Total', '121');
  assert.equal(ivaShown().length, 2, 'base + IVA make 121: still there');
  await edit('Total', '125');
  assert.deepEqual(ivaShown(), [], 'a third total: gone');
  assert.deepEqual(await confirm('Tapped SL'), [12500, null, null, null]);
});

test('"Change an expense" with a new total and the rate he states: base and IVA go, his rate is written, Undo puts all back', async () => {
  const split = () => { const e = app.db.expenses.find(x => x.id === 'e-aq'); return [e.gross_cents, e.net_cents, e.vat_cents, e.vat_bps]; };
  await show(card('update_expense', { expense_id: 'e-aq', amount: 65, vat_pct: 10 }, 'Aqualia: total 65, IVA 10%'), 'The Aqualia bill was 65, IVA at 10%');
  assert.equal(rowOf(cur(), 'Base and IVA').querySelector('.v').textContent.trim(), 'Left empty: they were read for €60,50');
  assert.equal(rowOf(cur(), 'IVA rate').querySelector('.v').textContent.trim(), '10%', 'the card shows the rate before anything is written');
  app.click(app.cardButton(cur(), /^Apply the change$/));
  await app.until(() => split()[0] === 6500, 'the change');
  assert.deepEqual(split(), [6500, null, null, 1000], 'his rate kept, base and IVA read for 60,50 empty');
  const undo = await app.until(() => { const chip = app.$$('.savedchip').filter(b => /Aqualia/.test(b.textContent)).pop(); const msg = chip && chip.closest('.msg'); return msg ? [...msg.querySelectorAll('button')].find(b => /^Undo this$/.test(b.textContent.trim())) : null; }, 'Undo this');
  app.click(undo);
  await app.until(() => split()[0] === 6050, 'the undo');
  assert.deepEqual(split(), [6050, 5000, 1050, 2100], 'as read again');
});

test('the words for the owner in French and Spanish', async () => {
  const { t } = await import('../site/i18n.js');
  const was = localStorage.getItem('casa.lang');
  try {
    for (const [lang, want] of [['fr', ['La base et l’IVA lues pour {x} seront laissées vides.', 'Base et IVA', 'Laissées vides : elles avaient été lues pour {x}', 'Base imponible', 'Taux d’IVA']], ['es', ['La base y el IVA leídos para {x} se dejarán vacíos.', 'Base e IVA', 'Se dejan vacíos: se leyeron para {x}', 'Base imponible', 'Tipo de IVA']]]) {
      localStorage.setItem('casa.lang', lang);
      assert.deepEqual(['The base and IVA read for {x} will be left empty.', 'Base and IVA', 'Left empty: they were read for {x}', 'Base', 'IVA rate'].map(t), want, lang);
    }
  } finally { if (was === null) localStorage.removeItem('casa.lang'); else localStorage.setItem('casa.lang', was); }
});
