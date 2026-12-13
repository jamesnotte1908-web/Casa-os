// (4/24) James, 5 December 2026, round 3: a total corrected by hand empties the base and IVA read with another total,
// so the accountant's file never shows base + IVA different from the total. THE rule (site/assistant/invoices.js
// totalByHand), order-independent: the figures AS READ (total, base, IVA, rate) stay on the draft, through the app's
// "Is the total X?" and through the Worker's state, there and back. A money figure changes only when this message's
// total differs from the draft's total before it: the same total again changes nothing, whatever else the message
// changes. A new total equal to the total as read, to the total the app offered, or to base + IVA as read: base, IVA and
// rate as read; any other: base, IVA and rate null (never 0). A rate he states himself (beside a word for the tax), in
// this message or an earlier one, stays.
// Round 2 ran the rule whenever the model's fields carried a total. The Worker's [STATE] prompt asks the model for "the
// complete draft with the change", so every later message repeated the card's total and counted as a total set by hand:
// a water invoice read as 100 with IVA 21 at 21 %, "Is the total 121 €?", he taps 121, then types "paid by card, not
// transfer", and the IVA disappeared (check of round 2, W1 and W2). So every message here is played twice: the model
// returning the complete draft the [STATE] prompt shows it, with his change ('complete'), and only the changed fields
// ('changed'). The chat on live (/ai/intake, the shared core site/assistant-core.js), only the model played.
// Screens and Confirm: iva-echo-e2e.test.mjs. Every test here fails on the code before (HEAD kept base and IVA as read
// beside any total).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNet, call, intakeBody, toolReply } from './helpers/worker.mjs';
import { MODES, stateDraft, played } from './helpers/model-draft.mjs';

// imported as a whole, so that this file still runs on the code before (where the rule does not exist)
const inv = await import('../site/assistant/invoices.js');

const toolName = body => body && body.tools && body.tools[0] && body.tools[0].name;
const base = { vendor: 'Aigua SL', category: 'water', house_id: 'h1', date: '2026-11-20', method: 'transfer', invoice_number: 'AG-1', description: 'Water' };
// one message of his. change: the fields the model gives; mode 'complete': the [STATE] draft with the change (the model
// is told to); 'changed': the change alone. extra: the state, the thread, a tapped button.
async function turn(mode, words, change, extra) {
  let seen = null;
  const net = fakeNet({ model: body => {
    if (toolName(body) !== 'file_record') return toolReply({ candidates: [] });
    seen = stateDraft(body); const fields = played(mode, body, change);
    return toolReply({ kind: 'create_expense', revises_draft: true, reply: '', summary: 'Aigua', done: true, confidence: 0.95, fields, field_sources: [], unresolved: [] });
  } });
  try {
    const r = await call('/ai/intake', intakeBody(words, extra || {}));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    if (mode === 'complete' && change != null && extra && extra.state && extra.state.mode !== 'idle') assert.ok(seen, 'the [STATE] prompt shows the model the draft');
    return r.json;
  } finally { net.restore(); }
}
const split = p => [p.fields.amount, p.fields.net == null ? null : p.fields.net, p.fields.vat == null ? null : p.fields.vat, p.fields.vat_pct == null ? null : p.fields.vat_pct];
// a conversation: each message after the first goes with the state the last answer gave and the thread so far
function chat(mode) {
  let last = null; const thread = [];
  const say = async (words, change, tap) => {
    thread.push({ role: 'user', text: words });
    const extra = last ? Object.assign({ state: last.state, messages: thread.slice() }, tap ? { answerField: 'amount', answerValue: tap } : {}) : { messages: thread.slice() };
    last = await turn(mode, words, change, extra);
    thread.push({ role: 'assistant', text: last.proposal.question ? last.proposal.question.text : '(showed a card to confirm: ' + (last.proposal.summary || '') + ')' });
    return last.proposal;
  };
  return { say, state: () => last.state };
}

for (const mode of MODES) {
  test(mode + ': IVA on the total, he taps 121; "paid by card" keeps the IVA he accepted; a third total empties it; 121 again brings it back (W1)', async () => {
    const c = chat(mode);
    const q = await c.say('Aigua invoice: 100, IVA 21 euros', Object.assign({ amount: 100, vat: 21, vat_pct: 21 }, base));
    assert.ok(q.question && q.question.field === 'amount', 'the app asks: ' + JSON.stringify(q.question));
    assert.match(q.question.text, /Is the total 121 €\?$/);
    const tapped = await c.say('121', null, '121');
    assert.deepEqual(split(tapped), [121, null, 21, 21], 'the figure the app offered: nothing changes');
    const card = await c.say('paid by card, not transfer', { method: 'card' });
    assert.equal(card.fields.method, 'card');
    assert.deepEqual(split(card), [121, null, 21, 21], 'the same total again: the IVA he accepted stays (round 2 emptied it)');
    const other = await c.say('the total was 125', { amount: 125 });
    assert.deepEqual(split(other), [125, null, null, null], 'a third total: base, IVA and rate null, never 0');
    const back = await c.say('no, 121 after all', { amount: 121 });
    assert.deepEqual(split(back), [121, null, 21, 21], 'the total the app offered again: the IVA and rate as read come back');
    const date = await c.say('the date was the 19th', { date: '2026-11-19' });
    assert.deepEqual(split(date), [121, null, 21, 21], 'another line: no money figure changes');
    assert.equal(back.read.amount, 100, 'the card carries the figures as read, for its Total field');
  });

  test(mode + ': "the total was 110, IVA at 10%" keeps his 10%; "paid by card" does not drop it (W2)', async () => {
    const c = chat(mode);
    const first = await c.say('Aigua invoice 121, base 100, IVA 21', Object.assign({ amount: 121, net: 100, vat: 21, vat_pct: 21 }, base));
    assert.deepEqual(split(first), [121, 100, 21, 21]);
    const ten = await c.say('the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 });
    assert.deepEqual(split(ten), [110, null, null, 10], 'base and IVA read for 121 go; the rate he gave stays');
    const card = await c.say('paid by card', { method: 'card' });
    assert.deepEqual(split(card), [110, null, null, 10], 'a correction of the method: his rate stays');
    const more = await c.say('sorry, the total was 112', { amount: 112 });
    assert.deepEqual(split(more), [112, null, null, 10], 'a rate he stated in an earlier message stays with a new total');
  });

  test(mode + ': "the total was 130, IVA 21%" then "paid by card": the rate he stated stays (S5)', async () => {
    const c = chat(mode);
    await c.say('Aigua invoice 121, base 100, IVA 21', Object.assign({ amount: 121, net: 100, vat: 21, vat_pct: 21 }, base));
    const r4 = await c.say('the total was 130, IVA 21%', { amount: 130, vat_pct: 21 });
    assert.deepEqual(split(r4), [130, null, null, 21]);
    const r5 = await c.say('paid by card', { method: 'card' });
    assert.deepEqual(split(r5), [130, null, null, 21], 'the rate he stated was wiped when the model repeated total and rate');
  });

  test(mode + ': the total stays: a base and an IVA the model brings back from the thread are not taken; the ones his words give are', async () => {
    const c = chat(mode);
    await c.say('Aigua invoice 121, base 100, IVA 21', Object.assign({ amount: 121, net: 100, vat: 21, vat_pct: 21 }, base));
    assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null]);
    const card = await c.say('paid by card', { method: 'card', net: 100, vat: 21 });
    assert.equal(card.fields.method, 'card');
    assert.deepEqual(split(card), [125, null, null, null], 'base and IVA read for 121 came back beside 125');
    // (round 12) 103,31 + 21,69 is 21 % of 125 as a supplier rounds it: the rate as read goes with them
    assert.deepEqual(split(await c.say('the base is 103,31 and the IVA 21,69', { net: 103.31, vat: 21.69 })), [125, 103.31, 21.69, 21], 'his own base and IVA');
  });

  test(mode + ': a typo, then the right figure: 121, 1210, 121 ends with base and IVA as read; the total as read brings them back too', async () => {
    const c = chat(mode);
    await c.say('Aigua invoice 121, base 100, IVA 21', Object.assign({ amount: 121, net: 100, vat: 21, vat_pct: 21 }, base));
    assert.deepEqual(split(await c.say('the total was 1210', { amount: 1210 })), [1210, null, null, null]);
    assert.deepEqual(split(await c.say('the total was 1210', { amount: 1210 })), [1210, null, null, null], 'said again: nothing changes');
    assert.deepEqual(split(await c.say('sorry, 121', { amount: 121 })), [121, 100, 21, 21], 'back to the total as read: base, IVA and rate as read');
    // read 130 with base 100 and IVA 21: "Is the total 121 €?"
    const d = chat(mode);
    const q = await d.say('Aigua invoice 130, base 100, IVA 21', Object.assign({ amount: 130, net: 100, vat: 21, vat_pct: 21 }, base));
    assert.match(q.question.text, /Is the total 121 €\?$/);
    assert.deepEqual(split(await d.say('121', null, '121')), [121, 100, 21, 21]);
    assert.deepEqual(split(await d.say('no wait, the total is 125', { amount: 125 })), [125, null, null, null]);
    assert.deepEqual(split(await d.say('the total was 130 after all', { amount: 130 })), [130, 100, 21, 21], 'the total as read: as read');
    assert.deepEqual(split(await d.say('no, 121', { amount: 121 })), [121, 100, 21, 21], 'base + IVA as read');
    assert.deepEqual(split(await d.say('paid in cash', { method: 'cash' })), [121, 100, 21, 21]);
  });
}

test('an "Is the total X?" open at deploy time (a state of the Worker before, no figures as read): either figure tapped changes nothing; a third total typed empties them (S11)', async () => {
  const q = { text: 'The base of 100 € and the IVA of 21 € make 121 €, not 130 €. Is the total 121 €?' };
  // what the Worker before saved: the total set to null while it asks, no figures as read, no offered total
  const old = { mode: 'gathering', kind: 'create_expense', draft: Object.assign({ amount: null, net: 100, vat: 21, vat_pct: 21 }, base), asked: ['amount'], skipped: [], field: 'amount', questions: 1, lastQuestion: q.text };
  const thread = words => [{ role: 'user', text: 'Aigua invoice' }, { role: 'assistant', text: q.text }, { role: 'user', text: words }];
  const tap = async v => (await turn('changed', v, null, { state: old, messages: thread(v), answerField: 'amount', answerValue: v })).proposal;
  assert.deepEqual(split(await tap('130')), [130, 100, 21, 21], 'the figure read, tapped: nothing changes (round 2 emptied them)');
  assert.deepEqual(split(await tap('121')), [121, 100, 21, 21], 'the figure offered, tapped: nothing changes');
  const typed = (await turn('changed', '125', { amount: 125 }, { state: old, messages: thread('125') })).proposal;
  assert.deepEqual(split(typed), [125, null, null, null], 'a third total he types: they go');
});

test('a percentage is an IVA rate only beside a word for the tax; "100%" is 100', async () => {
  assert.equal(typeof inv.rateSaid, 'function', 'rateSaid in site/assistant/invoices.js');
  assert.equal(inv.rateSaid('IVA 100%', 100), true, '"100%" is 100');
  assert.equal(inv.rateSaid('IVA 100%', 0), false, '"100%" is not 0');
  assert.equal(inv.rateSaid('the total was 110 after a 10% discount', 10), false, 'a discount is not a rate');
  assert.equal(inv.rateSaid('10% discount, IVA 21%', 10), false, 'the percentage beside IVA is the 21');
  assert.equal(inv.rateSaid('10% discount, IVA 21%', 21), true);
  assert.equal(inv.rateSaid('the total was 110, IVA at 10%', 10), true);
  assert.equal(inv.rateSaid('total 130, 21 % VAT', 21), true);
  assert.equal(inv.rateSaid('el total era 110, impuesto del 10 por ciento', 10), true);
  assert.equal(inv.rateSaid('le total était 130, TVA à 20 %', 20), true);
  assert.equal(inv.rateSaid('Gesamt 119, MwSt 19 %', 19), true);
  assert.equal(inv.rateSaid('totaal 121, BTW 21%', 21), true);
  assert.equal(inv.rateSaid('IVA at 10', 10), true, '"IVA at 10" is a rate');
  assert.equal(inv.rateSaid('total 130, IVA 21', 21), false, 'a figure after IVA alone may be the IVA in euros');
  assert.equal(inv.rateSaid('IVA 10,5 %', 10.5), true);
  // through the chat: a discount the model took for the rate is not his rate, and goes with base and IVA
  const c = chat('changed');
  await c.say('Aigua invoice 121, base 100, IVA 21', Object.assign({ amount: 121, net: 100, vat: 21, vat_pct: 21 }, base));
  assert.deepEqual(split(await c.say('the total was 110 after a 10% discount', { amount: 110, vat_pct: 10 })), [110, null, null, null]);
});

test('the rule itself: the same total changes nothing; the total as read, the one offered, or base + IVA as read bring them back; any other empties them', () => {
  assert.equal(typeof inv.totalByHand, 'function', 'totalByHand in site/assistant/invoices.js');
  const asRead = { amount: 130, net: 100, vat: 21, vat_pct: 21 };
  const run = (amount, before, read, opts) => { const f = Object.assign({}, before, { amount }); inv.totalByHand(f, before, read, opts); return [f.amount, f.net, f.vat, f.vat_pct]; };
  const card = { amount: 121, net: null, vat: null, vat_pct: null };
  assert.deepEqual(run(121, card, asRead), [121, null, null, null], 'the same total again: nothing changes, even when the figures are empty');
  assert.deepEqual(run(121, { amount: 1210, net: null, vat: null, vat_pct: null }, asRead), [121, 100, 21, 21], 'base + IVA as read');
  assert.deepEqual(run(130, { amount: 125, net: null, vat: null, vat_pct: null }, asRead), [130, 100, 21, 21], 'the total as read');
  assert.deepEqual(run(125, { amount: 121, net: 100, vat: 21, vat_pct: 21 }, asRead), [125, null, null, null], 'null, never 0');
  assert.deepEqual(run(125, { amount: 121, net: 100, vat: 21, vat_pct: 21 }, asRead, { rate: 10 }), [125, null, null, 10], 'his rate stays');
  assert.deepEqual(run(121, { amount: null, net: null, vat: 21, vat_pct: 21 }, { amount: 100, net: null, vat: 21, vat_pct: 21, offered: [121] }), [121, null, 21, 21], 'the total the app offered, as the answer to its question');
  assert.deepEqual(run(121, { amount: 125, net: null, vat: null, vat_pct: null }, { amount: 100, net: null, vat: 21, vat_pct: 21, held: { net: null, vat: 21, vat_pct: 21 } }), [121, null, 21, 21], 'his IVA held, 21 % of 100, fits 121, after a typo');
  assert.deepEqual(run(121, { amount: 125, net: null, vat: null, vat_pct: null }, { amount: 100, net: null, vat: 21, vat_pct: 21, offered: [{ amount: 121, net: null, vat: 21, vat_pct: 21 }] }), [121, null, 21, 21], 'round 7: the IVA read, 21 % of 100, fits 121 (100 + 21): it stays');
  assert.deepEqual(run(125, { amount: 121, net: 100, vat: 21, vat_pct: 21 }, null), [125, null, null, null], 'figures as read not known: the card\'s own base + IVA do not make it');
  assert.deepEqual(run(121, { amount: 130, net: 100, vat: 21, vat_pct: 21 }, null), [121, 100, 21, 21], '...and they make it');
  assert.deepEqual(run('121,00', { amount: 125, net: null, vat: null, vat_pct: null }, asRead), ['121,00', 100, 21, 21], 'a total as text, read by the one parse function');
});
