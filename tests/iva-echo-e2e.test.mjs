// (4/24) James, 5 December 2026, round 3: the rule of a total corrected by hand (site/assistant/invoices.js
// totalByHand) on the screens, end to end: the real site in a DOM (tests/helpers/app.mjs) with the real Worker
// /ai/intake behind it (only the model is played, both ways: the complete draft the [STATE] prompt shows it, as it is
// told to, and only what changed; round 4), down to what Confirm writes. A money figure changes only when the total changes; the same total again
// changes nothing; the total as read, the one the app offered, or base + IVA as read bring back base, IVA and rate as
// read; any other total empties them (null, never 0); a rate he states stays.
// The checks of round 2: a water invoice read as 100 with IVA 21 at 21 %, "Is the total 121 €?", 121 tapped, then
// "paid by card, not transfer": the IVA row disappeared and Confirm wrote 12100/null/null/null (E1); the card's Total
// typed 1210 and then 121 left base and IVA empty for good (flow, Echo); a total typed on the card came back as the old
// one with its base and IVA after the next message under the card (E2). Every test here fails on the code before.
// (round 4, rule d: a rate in his own typed words is his, so the first message of E1 gives the IVA in euros, as read)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.js';
import { ENV, USER, toolReply } from './helpers/worker.mjs';
import { bootApp, HOUSE, sleep } from './helpers/app.mjs';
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
// his correction as the model returns it in this mode: the complete draft the [STATE] prompt shows it with his change,
// or only the change (revises_draft: a correction)
const fix = (mode, change) => b => { if (mode === 'complete') assert.ok(stateDraft(b), 'the [STATE] prompt shows the draft'); return Object.assign(rec(played(mode, b, change)), { revises_draft: true }); };
const script = [];
const app = await bootApp({ tab: 'chat', intake: async body => { const r = await viaWorker(body, b => { const n = script.shift(); if (!n) throw new Error('the model was called with nothing played'); return typeof n === 'function' ? n(b) : n; }); return r.status === 200 ? r.json : { __status: r.status, body: r.json }; } });
after(() => app.close());

const cur = () => app.cards().slice(-1)[0];
const rowOf = (c, label) => [...c.querySelectorAll('.fld')].find(f => ((f.querySelector('.k') || {}).textContent || '').trim().startsWith(label));
const money = c => [...c.querySelectorAll('.fld')].map(f => f.textContent.trim().replace(/\s+/g, ' ')).filter(l => /^(Total|Base imponible|IVA)/.test(l));
async function edit(label, value) {
  app.click(rowOf(cur(), label));
  const box = await app.until(() => cur().querySelector('input.input'), 'the box of ' + label);
  box.value = value; box.dispatchEvent(new app.win.Event('blur'));
  await app.until(() => !cur().querySelector('input.input'), 'the box closed'); await sleep(60);
}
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
const fileLine = id => { const rows = csvForExpenses(app.db.expenses, [], 'all', 'this_month', T).text.split('\r\n').map(l => l.split(';').map(c => c.replace(/^"|"$/g, ''))); const h = rows[0], r = rows.find(x => x[0] === id); return [r[h.indexOf('Base')], r[h.indexOf('IVA')], r[h.indexOf('Total')]]; };

for (const mode of MODES) {
  const v = name => mode === 'complete' ? name : name + ' Dos';
  test(mode + ': IVA on the total: he taps 121, types "paid by card, not transfer"; the IVA he accepted stays; 125 on the card empties it, 121 brings it back; Confirm (E1)', async () => {
    await say(v('Aigua SL') + ' invoice: 100, IVA 21 euros', rec({ amount: 100, vat: 21, vat_pct: 21, vendor: v('Aigua SL'), category: 'water', house_id: HOUSE, date: T, method: 'transfer', invoice_number: v('AG-1'), description: 'Water' }));
    assert.match(app.bubbles().slice(-1)[0], /Is the total 121 €\?$/);
    await tap('121');
    assert.deepEqual(money(cur()), ['Total€121,00', 'IVA 21%€21,00']);
    await say('paid by card, not transfer', fix(mode, { method: 'card' }));
    assert.match(rowOf(cur(), 'Paid by').textContent, /card/);
    assert.deepEqual(money(cur()), ['Total€121,00', 'IVA 21%€21,00'], 'the IVA row disappeared without a word (round 2)');
    await edit('Total', '121');
    assert.deepEqual(money(cur()), ['Total€121,00', 'IVA 21%€21,00'], 'the same total typed again: nothing changes');
    await edit('Total', '125');
    assert.deepEqual(money(cur()), ['Total€125,00'], 'a third total: the IVA read with another total goes');
    await edit('Total', '121');
    assert.deepEqual(money(cur()), ['Total€121,00', 'IVA 21%€21,00'], 'the total the app offered: the IVA and rate as read come back');
    await say('the invoice number is AG-2', fix(mode, { invoice_number: v('AG-2') }));
    assert.deepEqual(money(cur()), ['Total€121,00', 'IVA 21%€21,00']);
    assert.deepEqual(await confirm(v('Aigua SL')), [12100, null, 2100, 2100], 'HEAD of round 2 wrote 12100/null/null/null');
  });

  test(mode + ': a total typed on the card stays through the next message under it; base and IVA read for 121 stay empty; Confirm (E2)', async () => {
    await say(v('Gas SL') + ' invoice 121, base 100, IVA 21', rec({ amount: 121, net: 100, vat: 21, vat_pct: 21, vendor: v('Gas SL'), category: 'gas', house_id: HOUSE, date: T, method: 'transfer', invoice_number: v('GS-1'), description: 'Gas' }));
    assert.deepEqual(money(cur()), ['Total€121,00', 'Base imponible€100,00', 'IVA 21%€21,00']);
    await edit('Total', '130');
    assert.deepEqual(money(cur()), ['Total€130,00']);
    await say('the vendor is Gas Ibiza SL', fix(mode, { vendor: v('Gas Ibiza SL') }));
    assert.match(rowOf(cur(), 'Paid to').textContent, /Gas Ibiza SL/);
    assert.deepEqual(money(cur()), ['Total€130,00'], 'his 130 came back as 121 with the base and IVA read');
    assert.deepEqual(await confirm(v('Gas Ibiza SL')), [13000, null, null, null]);
    assert.deepEqual(fileLine(app.db.expenses.find(x => x.vendor === v('Gas Ibiza SL')).id), ['', '', '130,00'], "the accountant's file: empty cells, not 0,00");
  });

  test(mode + ': "the total was 110, IVA at 10%", then "paid by card": his 10 % is written, base and IVA read for 121 are not (W2 on the screens)', async () => {
    await say(v('Luz SL') + ' invoice 121, base 100, IVA 21 at 21%', rec({ amount: 121, net: 100, vat: 21, vat_pct: 21, vendor: v('Luz SL'), category: 'electricity', house_id: HOUSE, date: T, method: 'transfer', invoice_number: v('LZ-1'), description: 'Electricity' }));
    await say('the total was 110, IVA at 10%', fix(mode, { amount: 110, vat_pct: 10 }));
    assert.deepEqual(money(cur()), ['Total€110,00', 'IVA rate10%'], 'his rate is shown before Confirm writes it');
    await say('paid by card', fix(mode, { method: 'card' }));
    assert.deepEqual(money(cur()), ['Total€110,00', 'IVA rate10%']);
    assert.deepEqual(await confirm(v('Luz SL')), [11000, null, null, 1000]);
  });

  // read 130 with base 100 and IVA 21: "The base of 100 € and the IVA of 21 € make 121 €, not 130 €. Is the total 121 €?"
  // He taps one figure, then types totals in the card's Total.
  async function flow(vendor, tapped, typed) {
    await say(vendor + ' invoice total 130, base 100, IVA 21', rec({ amount: 130, net: 100, vat: 21, vat_pct: 21, vendor, category: 'electricity', house_id: HOUSE, date: T, method: 'transfer', invoice_number: vendor.replace(/\W/g, '') + '-9', description: 'Electricity' }));
    assert.match(app.bubbles().slice(-1)[0], /make 121 €, not 130 €\. Is the total 121 €\?$/);
    await tap(tapped);
    assert.deepEqual(money(cur()), ['Total€' + tapped + ',00', 'Base imponible€100,00', 'IVA 21%€21,00'], 'either figure tapped: nothing changes');
    for (const x of typed) await edit('Total', x);
    return { shown: money(cur()), written: await confirm(vendor) };
  }
  test(mode + ': "Is the total 121 €?" tapped, then the card\'s Total: the total as read or base + IVA keep them, a third total empties them, a typo then 121 brings them back (flow)', async () => {
    assert.deepEqual((await flow(v('Alpha'), '121', ['130'])).written, [13000, 10000, 2100, 2100], 'the total as read: base, IVA and rate as read');
    assert.deepEqual((await flow(v('Bravo'), '121', ['125'])).written, [12500, null, null, null], 'a third total: null, never 0');
    assert.deepEqual((await flow(v('Charlie'), '130', ['121'])).written, [12100, 10000, 2100, 2100], 'base + IVA as read');
    assert.deepEqual((await flow(v('Delta'), '130', ['125'])).written, [12500, null, null, null]);
    const e = await flow(v('Echo'), '121', ['1210', '121']);
    assert.deepEqual(e.shown, ['Total€121,00', 'Base imponible€100,00', 'IVA 21%€21,00'], 'a typo, then the right figure: as read again');
    assert.deepEqual(e.written, [12100, 10000, 2100, 2100], 'round 2 wrote 12100/null/null/null');
  });
}
