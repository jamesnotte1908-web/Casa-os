// (4/24) James, 5 December 2026, round 4: THE rule for the base, IVA and rate of an expense (site/assistant/invoices.js
// figuresTurn, totalByHand) on the screens, end to end: the real site in a DOM (tests/helpers/app.mjs) with the real
// Worker /ai/intake behind it, only the model played, both ways (the complete draft the [STATE] prompt shows it with his
// change, and only what changed), down to what Confirm writes and the accountant's file shows. The checks of round 3
// (A, blocking): a photo read 121, base 100, IVA 21 at 21 %;
// - "the IVA was 10%, not 21%", the model working out 110 + 11 at 10 %: round 3 showed "IVA 10% EUR 21,00" beside base
//   100 and wrote 12100/10000/2100/1000 (R1); "there is no IVA on this one": 12100/10000/2100/0 (R2); "the base was 110,
//   not 100" or "the IVA was 11 euros" asked about a mismatch round 3 made itself (R4 R5 R6);
// - "the base was 110, not 100" (the model changing only the base), "Is the total 131 €?", 131 tapped: round 3 wrote
//   13100/10000/2100/2100, the base as first read (R7); "the IVA was 31 euros", 131 tapped: his 31 lost (R8).
// Live (v70) wrote each of those right: those rows are GUARD rows, which pass on the code before and must keep passing.
// The rows that are not GUARD fail on the code before. The chat on live, message by message: iva-turn-worker.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.js';
import { ENV, USER, toolReply } from './helpers/worker.mjs';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';
import { csvForExpenses } from '../site/lib.js';
import { MODES, stateDraft, played } from './helpers/model-draft.mjs';

const SB = ENV.SUPABASE_URL;
const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } });
async function viaWorker(body, model) {
  const prev = globalThis.fetch; const pending = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === SB + '/auth/v1/user') return J(USER);
    if (url.startsWith(SB + '/rest/v1/')) { const t = url.slice((SB + '/rest/v1/').length).split('?')[0]; if (t.startsWith('rpc/')) return J({ code: 'PGRST202', message: 'no such function' }, 404); if (t === 'members') return J([{ role: 'owner' }]); return J(init && init.method && init.method !== 'GET' ? {} : []); }
    if (url.startsWith('https://api.anthropic.com/')) { const b = JSON.parse(init.body); const name = b.tools && b.tools[0] && b.tools[0].name; return J(toolReply(name === 'file_record' ? model(b) : { candidates: [], digest: '', open_threads: [] })); }
    return prev(input, init);
  };
  try {
    const req = new Request('https://worker.test/ai/intake', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://casa.test', Authorization: 'Bearer tok' }, body: JSON.stringify(body) });
    const res = await worker.fetch(req, ENV, { waitUntil: p => pending.push(Promise.resolve(p).catch(() => {})) });
    await Promise.all(pending);
    return { status: res.status, json: await res.json() };
  } finally { globalThis.fetch = prev; }
}
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const rec = fields => ({ kind: 'create_expense', reply: '', summary: 'Expense', done: true, confidence: 0.95, fields, field_sources: [], unresolved: [] });
// his correction, played as the model returns it in this mode (revises_draft: a correction of the card)
const fix = (mode, change) => b => { if (mode === 'complete') assert.ok(stateDraft(b), 'the [STATE] prompt shows the draft'); return Object.assign(rec(played(mode, b, change)), { revises_draft: true }); };
const script = [];
// a row read with a rate alone (no base or IVA), for the expense form
const rateOnly = { id: 'e-rate', workspace_id: WS, house_id: HOUSE, date: T, vendor: 'Jardines Rate SL', description: 'Garden', category: 'garden', gross_cents: 50000, net_cents: null, vat_cents: null, vat_bps: 2100, method: 'transfer', receipt_path: null, needs_review: false, deleted_at: null, invoice_number: 'JR-1', source: 'photo' };
const baseOnly = { id: 'e-base', workspace_id: WS, house_id: HOUSE, date: T, vendor: 'Base Only SL', description: 'Repairs', category: 'maintenance_repairs', gross_cents: 12100, net_cents: 10000, vat_cents: null, vat_bps: null, method: 'transfer', receipt_path: null, needs_review: false, deleted_at: null, invoice_number: 'BO-1', source: 'photo' };
const app = await bootApp({ tab: 'chat', tables: { expenses: [rateOnly, baseOnly] }, intake: async body => { const r = await viaWorker(body, b => { const n = script.shift(); if (!n) throw new Error('the model was called with nothing played'); return typeof n === 'function' ? n(b) : n; }); return r.status === 200 ? r.json : { __status: r.status, body: r.json }; } });
after(() => app.close());

const cur = () => app.cards().slice(-1)[0];
const money = c => [...c.querySelectorAll('.fld')].map(f => f.textContent.trim().replace(/\s+/g, ' ')).filter(l => /^(Total|Base imponible|IVA)/.test(l));
async function say(words, model) { script.push(model); await app.send(words); await app.idle(); await sleep(80); }
async function tap(label) {
  const opt = app.$$('button').filter(b => new RegExp('^' + label + '\\s*€$').test(b.textContent.trim())).pop();
  assert.ok(opt, 'the button ' + label + ' €');
  app.click(opt); await app.idle(); await sleep(100);
  await app.until(() => cur() && money(cur())[0] === 'Total€' + label + ',00', 'the card with ' + label + ' €');
}
async function confirm(vendor) {
  app.click(app.cardButton(cur(), /^Confirm expense/));
  const e = await app.until(() => app.db.expenses.find(x => x.vendor === vendor), 'the expense of ' + vendor);
  return [e.gross_cents, e.net_cents == null ? null : e.net_cents, e.vat_cents == null ? null : e.vat_cents, e.vat_bps == null ? null : e.vat_bps];
}
// the accountant's file: Base, IVA and Total of the expense
const fileLine = vendor => { const id = app.db.expenses.find(x => x.vendor === vendor).id; const rows = csvForExpenses(app.db.expenses, [], 'all', 'all', T).text.split('\r\n').map(l => l.split(';').map(c => c.replace(/^"|"$/g, ''))); const h = rows[0], r = rows.find(x => x[0] === id); return [r[h.indexOf('Base')], r[h.indexOf('IVA')], r[h.indexOf('Total')]]; };
// a photo read 121, base 100, IVA 21 at 21 %
const read121 = (vendor, n) => rec({ amount: 121, net: 100, vat: 21, vat_pct: 21, vendor, category: 'electricity', house_id: HOUSE, date: T, method: 'transfer', invoice_number: 'IN-' + n, description: 'Power' });
let n = 0;
async function opened(vendor) { await say(vendor + ' invoice 121, base 100, IVA 21', read121(vendor, ++n)); assert.deepEqual(money(cur()), ['Total€121,00', 'Base imponible€100,00', 'IVA 21%€21,00']); }

for (const mode of MODES) {
  const v = name => name + (mode === 'complete' ? ' SL' : ' SA');
  test(mode + ' GUARD: the total stays and the model works out a new base and IVA that make it: the card, Confirm and the file show them (R1 R2 R4 R6)', async () => {
    for (const [name, words, change, shown, written, file] of [
      ['Cater', 'the IVA was 10%, not 21%', { net: 110, vat: 11, vat_pct: 10 }, ['Total€121,00', 'Base imponible€110,00', 'IVA 10%€11,00'], [12100, 11000, 1100, 1000], ['110,00', '11,00', '121,00']],
      ['Medico', 'there is no IVA on this one', { net: 121, vat: 0, vat_pct: 0 }, ['Total€121,00', 'Base imponible€121,00', 'IVA 0%€0,00'], [12100, 12100, 0, 0], ['121,00', '0,00', '121,00']],
      ['Luz Uno', 'the base was 110, not 100', { net: 110, vat: 11, vat_pct: 10 }, ['Total€121,00', 'Base imponible€110,00', 'IVA 10%€11,00'], [12100, 11000, 1100, 1000], ['110,00', '11,00', '121,00']],
      ['Luz Tres', 'the IVA was 11 euros', { net: 110, vat: 11, vat_pct: 10 }, ['Total€121,00', 'Base imponible€110,00', 'IVA 10%€11,00'], [12100, 11000, 1100, 1000], ['110,00', '11,00', '121,00']]
    ]) {
      await opened(v(name));
      await say(words, fix(mode, change));
      assert.doesNotMatch(app.bubbles().slice(-1)[0] || '', /Is the total/, words + ': nothing to ask (round 3 asked about a mismatch it made itself)');
      assert.deepEqual(money(cur()), shown, words + ' (round 3 showed "IVA 10% €21,00" beside base 100)');
      assert.deepEqual(await confirm(v(name)), written, words);
      assert.deepEqual(fileLine(v(name)), file, words + ": the accountant's file");
    }
  });

  test(mode + ' GUARD: "the base was 110, not 100" or "the IVA was 31 euros", "Is the total 131 €?", 131 tapped: written with his base or IVA (R7 R8)', async () => {
    for (const [name, words, change, ask, shown, written, file] of [
      ['Luz Cuatro', 'the base was 110, not 100', { net: 110 }, /The base of 110 € and the IVA of 21 € make 131 €, not 121 €\. Is the total 131 €\?$/, ['Total€131,00', 'Base imponible€110,00', 'IVA 21%€21,00'], [13100, 11000, 2100, 2100], ['110,00', '21,00', '131,00']],
      ['Luz Cinco', 'the IVA was 31 euros', { vat: 31 }, /The base of 100 € and the IVA of 31 € make 131 €, not 121 €\. Is the total 131 €\?$/, ['Total€131,00', 'Base imponible€100,00', 'IVA 21%€31,00'], [13100, 10000, 3100, 2100], ['100,00', '31,00', '131,00']]
    ]) {
      await opened(v(name));
      await say(words, fix(mode, change));
      assert.match(app.bubbles().slice(-1)[0], ask);
      await tap('131');
      assert.deepEqual(money(cur()), shown, words + ', 131 tapped (round 3 brought back the figures as first read)');
      assert.deepEqual(await confirm(v(name)), written, words + ': round 3 wrote 13100/10000/2100/2100');
      assert.deepEqual(fileLine(v(name)), file, words + ": the accountant's file");
    }
  });

  test(mode + ': after the total became 125, "paid by card" with the base, IVA and rate read for 121 brought back: Confirm writes 125 alone (A6)', async () => {
    await opened(v('Aigua'));
    await say('the total was 125', fix(mode, { amount: 125 }));
    assert.deepEqual(money(cur()), ['Total€125,00'], 'a third total: base, IVA and rate go');
    await say('paid by card', fix(mode, { method: 'card', net: 100, vat: 21, vat_pct: 21 }));
    assert.deepEqual(money(cur()), ['Total€125,00'], 'brought back beside 125 (round 3 put the rate back)');
    assert.deepEqual(await confirm(v('Aigua')), [12500, null, null, null]);
    assert.deepEqual(fileLine(v('Aigua')), ['', '', '125,00'], "the accountant's file: empty cells, not 0,00");
  });
}

// round 6 (check of round 5, B: P1 P1card K3 K3card): his base and IVA at a total are its figures from then on. A typo
// and that total again, in the chat or in the card's Total, writes his, never the figures as read he corrected (round 5
// wrote 12100/10000/2100) nor those of an offer he changed since (round 5 wrote 13100/11000/2100).
const rowOf = (c, label) => [...c.querySelectorAll('.fld')].find(f => ((f.querySelector('.k') || {}).textContent || '').trim().startsWith(label));
async function edit(label, value) {
  app.click(rowOf(cur(), label));
  const box = await app.until(() => cur().querySelector('input.input'), 'the box of ' + label);
  box.value = value; box.dispatchEvent(new app.win.Event('blur'));
  await app.until(() => !cur().querySelector('input.input'), 'the box closed'); await sleep(40);
}
for (const mode of MODES) {
  const v = name => name + (mode === 'complete' ? ' SL' : ' SA');
  test(mode + ' (f): "the base was 110 and the IVA 11", a typo, then 121, in the chat and in the card\'s Total: Confirm writes his (P1 P1card)', async () => {
    for (const [name, onCard] of [['Agua Seis', false], ['Agua Siete', true]]) {
      await opened(v(name));
      await say('the base was 110 and the IVA 11', fix(mode, { net: 110, vat: 11 }));
      assert.deepEqual(money(cur()), ['Total€121,00', 'Base imponible€110,00', 'IVA 21%€11,00']);
      if (onCard) { await edit('Total', '125'); await edit('Total', '121'); }
      else { await say('the total was 125', fix(mode, { amount: 125 })); await say('no, 121', fix(mode, { amount: 121 })); }
      assert.deepEqual(money(cur()), ['Total€121,00', 'Base imponible€110,00', 'IVA 21%€11,00'], name + ': his base and IVA back (round 5 showed 100 + 21)');
      assert.deepEqual(await confirm(v(name)), [12100, 11000, 1100, 2100], name);
      assert.deepEqual(fileLine(v(name)), ['110,00', '11,00', '121,00'], name + ": the accountant's file");
    }
  });

  test(mode + ' (f): 131 tapped with base 110, then "base 100 and IVA 31", a typo, then 131, in the chat and in the card\'s Total: Confirm writes his (K3 K3card)', async () => {
    for (const [name, onCard] of [['Agua Ocho', false], ['Agua Nueve', true]]) {
      await opened(v(name));
      await say('the base was 110, not 100', fix(mode, { net: 110 }));
      await tap('131');
      await say('sorry: base 100 and IVA 31', fix(mode, { net: 100, vat: 31 }));
      assert.deepEqual(money(cur()), ['Total€131,00', 'Base imponible€100,00', 'IVA 21%€31,00']);
      if (onCard) { await edit('Total', '135'); await edit('Total', '131'); }
      else { await say('the total was 135', fix(mode, { amount: 135 })); await say('no, 131', fix(mode, { amount: 131 })); }
      assert.deepEqual(money(cur()), ['Total€131,00', 'Base imponible€100,00', 'IVA 21%€31,00'], name + ': his base and IVA back (round 5 showed 110 + 21)');
      assert.deepEqual(await confirm(v(name)), [13100, 10000, 3100, 2100], name);
      assert.deepEqual(fileLine(v(name)), ['100,00', '31,00', '131,00'], name + ": the accountant's file");
    }
  });
}

// round 9 (check B of round 8, F1): his 110 + 11, a typo total 125, then "no, 121" with a model that fills the empty
// base and IVA from his first message (100 + 21). Round 8 showed 100 + 21 with no word and wrote 12100/10000/2100. Now
// the chat asks which, with two buttons, and Confirm writes the one he taps. Fails on round 8.
for (const mode of MODES) {
  const v = name => name + (mode === 'complete' ? ' SL' : ' SA');
  test(mode + ' round 9: the model fills the empty base and IVA from his first message: "Which base and IVA?", and Confirm writes the one he taps (B: F1)', async () => {
    for (const [name, label, shown, written, file] of [
      ['Agua Mine', /^Base 110 € and IVA 11 € as you said$/, ['Total€121,00', 'Base imponible€110,00', 'IVA 21%€11,00'], [12100, 11000, 1100, 2100], ['110,00', '11,00', '121,00']],
      ['Agua Read', /^Base 100 € and IVA 21 € as in your first message$/, ['Total€121,00', 'Base imponible€100,00', 'IVA 21%€21,00'], [12100, 10000, 2100, 2100], ['100,00', '21,00', '121,00']]
    ]) {
      await opened(v(name));
      await say('the base was 110 and the IVA 11', fix(mode, { net: 110, vat: 11 }));
      assert.deepEqual(money(cur()), ['Total€121,00', 'Base imponible€110,00', 'IVA 21%€11,00'], name);
      await say('the total was 125', fix(mode, { amount: 125 }));
      await say('no, 121', fix(mode, { amount: 121, net: 100, vat: 21 }));
      const btn = await app.until(() => app.$$('button').filter(b => label.test(b.textContent.trim())).pop(), name + ': the button ' + label + ' (round 8 showed 100 + 21 with no word)');
      assert.ok(app.doc.body.textContent.includes('Which base and IVA: base 110 € and IVA 11 € as you said, or base 100 € and IVA 21 € as in your first message?'), name + ': the question');
      app.click(btn); await app.idle(); await sleep(100);
      await app.until(() => cur() && JSON.stringify(money(cur())) === JSON.stringify(shown), name + ': the card ' + JSON.stringify(shown));
      assert.deepEqual(await confirm(v(name)), written, name);
      assert.deepEqual(fileLine(v(name)), file, name + ": the accountant's file");
    }
  });
}

test('the expense form names what a new total empties: a rate read alone, a base alone (minor of the check of round 3)', async () => {
  const sheet = () => app.$('.scrim .sheet');
  const field = label => [...sheet().querySelectorAll('.field')].find(x => x.querySelector('.label').textContent.trim() === label);
  const type = (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); };
  const hint = () => field('Total on the invoice').querySelector('.muted').textContent.trim();
  const close = async () => { app.click(app.byText('.sheet button', /^Close$/)); await app.until(() => !sheet(), 'the form to close'); };
  for (const [vendor, line] of [['Jardines Rate SL', /^Saving €550\. The IVA rate read for €500 will be left empty\.$/], ['Base Only SL', /^Saving €550\. The base read for €121 will be left empty\.$/]]) {
    app.click(await app.until(() => app.byText('button', /^Money$|^Accounts$/), 'the Accounts tab'));
    app.click(await app.until(() => app.$$('.main .row .grow').find(r => r.textContent.includes(vendor)), 'the row of ' + vendor));
    app.click(await app.until(() => sheet() && app.byText('.sheet button', /^Edit this expense$/), 'the expense sheet'));
    await app.until(() => sheet() && field('Total on the invoice'), 'the edit form');
    type(field('Total on the invoice').querySelector('input'), '550'); await sleep(30);
    assert.match(hint(), line, vendor + ' (round 3 said "The base and IVA read for €500 will be left empty.")');
    await close();
  }
});
