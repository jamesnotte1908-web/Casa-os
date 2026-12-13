// (4/24) James, 5 December 2026, round 2: a total set by hand that is not the total AS READ keeps the base and IVA only
// when they make it to the cent; otherwise base, IVA and rate become null (never 0). Either figure of the app's own
// question "Is the total X?" changes nothing; a rate he states in the same correction stays. The chat on live
// (/ai/intake, the shared core site/assistant-core.js), with the three ways the checkers of round 1 found base and IVA
// kept beside a total they do not make:
// 1. "The base of 100 € and the IVA of 21 € make 121 €, not 130 €. Is the total 121 €?" set the total to null before
//    asking, so a third total he typed (125) counted as "no total before" and base 100 and IVA 21 stayed beside it;
// 2. a typed correction with a new total and only one of base, IVA or rate ("the total was 110, IVA at 10%") kept the
//    other figures read, which no longer add up (110 with base 100 and IVA 21);
// 3. "How much was it?" asked of a reading with a base and an IVA but no total: the total he typed kept them.
// The card's Total field and the rule itself: iva-total-as-read.test.mjs. Every test here fails on the code before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNet, call, intakeBody, toolReply } from './helpers/worker.mjs';
// the model played as the [STATE] prompt asks (the complete draft with the change) and with only the changed fields
import { MODES, played } from './helpers/model-draft.mjs';

const toolName = body => body && body.tools && body.tools[0] && body.tools[0].name;
const base = { vendor: 'Endesa', category: 'electricity', house_id: 'h1', date: '2026-11-20', method: 'transfer', invoice_number: 'FE-9', description: 'Electricity' };
// one turn of the chat: the model (played) reads `fields`; extra: the state, the thread, a tapped button. mode: the
// model returns the complete draft the [STATE] prompt shows it with `fields` ('complete'), or `fields` alone
let mode = 'changed';
async function turn(words, fields, extra) {
  const net = fakeNet({ model: body => toolReply(toolName(body) === 'file_record'
    ? { kind: 'create_expense', revises_draft: true, reply: '', summary: 'Endesa', done: true, confidence: 0.95, fields: played(mode, body, fields), field_sources: [], unresolved: [] }
    : { candidates: [] }) });
  try {
    const r = await call('/ai/intake', intakeBody(words, extra || {}));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json;
  } finally { net.restore(); }
}
const split = p => [p.fields.amount, p.fields.net, p.fields.vat, p.fields.vat_pct];
// the photo read, the app asks; then his answer, typed (through the model when it is a sentence) or tapped
async function asked(read, said) {
  const a = await turn(said, read);
  assert.ok(a.proposal.question && a.proposal.question.field === 'amount', 'the app asks for the total: ' + JSON.stringify(a.proposal.question));
  const answer = async (words, fields, tap) => (await turn(words, fields, Object.assign({ state: a.state, messages: [{ role: 'user', text: said }, { role: 'assistant', text: a.proposal.question.text }, { role: 'user', text: words }] }, tap ? { answerField: 'amount', answerValue: tap } : {}))).proposal;
  return { q: a.proposal.question, state: a.state, answer };
}

for (const m of MODES) {
  test(m + ': "Is the total 121 €?": a third total he types empties base, IVA and rate; either figure he taps changes nothing', async () => {
    mode = m;
    const read = Object.assign({ amount: 130, net: 100, vat: 21, vat_pct: 21 }, base);
    const x = await asked(read, 'Endesa invoice: total 130, base 100, IVA 21');
    assert.match(x.q.text, /make 121 €, not 130 €\. Is the total 121 €\?$/);
    assert.deepEqual(x.q.options.map(o => o.id), ['121', '130']);
    // typed, a figure alone (read by code)
    const typed = await x.answer('125', { amount: 125 });
    assert.equal(typed.question, null);
    assert.deepEqual(split(typed), [125, null, null, null], 'null, never 0: 125 with base 100 and IVA 21 went to Confirm');
    assert.equal(typed.fields.vendor, 'Endesa', 'the rest of the card stays');
    // typed in a sentence (read by the model)
    const sentence = await x.answer('no, the total is 125', { amount: 125 });
    assert.deepEqual(split(sentence), [125, null, null, null]);
    // tapped: base + IVA, or the figure read
    const sum = await x.answer('121', null, '121');
    assert.deepEqual(split(sum), [121, 100, 21, 21], 'base + IVA make it: kept');
    const asRead = await x.answer('130', null, '130');
    assert.deepEqual(split(asRead), [130, 100, 21, 21], 'the figure read, his choice: nothing changes');
    // the card carries the figures as read, for its Total field (site/chat.js)
    assert.equal(sum.read.amount, 130);
  });

  test(m + ': "…so 1,000 € is the base, not the total. Is the total 1,210 €?": "no, the total is 1300" empties base and IVA', async () => {
    mode = m;
    const read = Object.assign({ amount: 1000, net: 1000, vat: 210, vat_pct: 21 }, base, { vendor: 'Piscinas Ibiza', category: 'pool', invoice_number: 'P-7' });
    const x = await asked(read, 'Piscinas Ibiza invoice');
    assert.match(x.q.text, /Is the total 1,210 €\?$/);
    assert.deepEqual(split(await x.answer('no, the total is 1300', { amount: 1300 })), [1300, null, null, null]);
    assert.deepEqual(split(await x.answer('1210', null, '1210')), [1210, 1000, 210, 21], 'the figure the app offered: nothing changes');
  });

  test(m + ': "How much was it?" of a reading with a base and an IVA but no total: a total they do not make empties them', async () => {
    mode = m;
    const read = Object.assign({ net: 100, vat: 21, vat_pct: 21 }, base);
    const x = await asked(read, 'Endesa invoice, the total is under a stain');
    assert.deepEqual(split(await x.answer('130', { amount: 130 })), [130, null, null, null]);
    assert.deepEqual(split(await x.answer('121', { amount: 121 })), [121, 100, 21, 21], 'base + IVA make it: kept');
  });

  test(m + ': a typed correction of the card: base and IVA must make the new total, whichever of them he gives; a rate he states stays', async () => {
    mode = m;
    const draft = Object.assign({ amount: 121, net: 100, vat: 21, vat_pct: 21 }, base);
    const state = { mode: 'confirming', kind: 'create_expense', draft, asked: [], skipped: [], field: null, questions: 0 };
    const correct = async (words, fields) => (await turn(words, fields, { state, messages: [{ role: 'user', text: 'Endesa invoice' }, { role: 'assistant', text: '(showed a card to confirm: Endesa, 121)' }, { role: 'user', text: words }] })).proposal;
    const ten = await correct('the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 });
    assert.equal(ten.question, null, 'nothing to ask: 110 with base 100 and IVA 21 was asked "Is the total 121 €?", and 110 tapped kept them');
    assert.deepEqual(split(ten), [110, null, null, 10], 'the rate he gave stays; base and IVA read for 121 go');
    assert.deepEqual(split(await correct('the total was 130 and the base 107,44', { amount: 130, net: 107.44 })), [130, null, null, null], 'base 107,44 + IVA 21 do not make 130');
    assert.deepEqual(split(await correct('the total was 130, the IVA 22,56', { amount: 130, vat: 22.56 })), [130, null, null, null], 'base 100 + IVA 22,56 do not make 130');
    assert.deepEqual(split(await correct('the total was 121,80 and the base 100,50', { amount: 121.8, net: 100.5 })), [121.8, null, null, null], '100,50 + 21 is 121,50, not 121,80');
    assert.deepEqual(split(await correct('the total was 130, IVA 21%', { amount: 130, vat_pct: 21 })), [130, null, null, 21], 'the same rate, said by him: it stays');
    assert.deepEqual(split(await correct('the total was 130, base 107,44 and IVA 22,56', { amount: 130, net: 107.44, vat: 22.56 })), [130, 107.44, 22.56, 21], 'his base and IVA make it: kept');
    // a card made from the answer to "Is the total 121 €?" (the total as read, 130, travels in the state): another total empties them
    const after = Object.assign({}, state, { read: { amount: 130, net: 100, vat: 21, vat_pct: 21 } });
    const p = (await turn('the total was 125', { amount: 125 }, { state: after, messages: [{ role: 'user', text: 'Endesa invoice' }, { role: 'assistant', text: '(showed a card to confirm: Endesa, 121)' }, { role: 'user', text: 'the total was 125' }] })).proposal;
    assert.deepEqual(split(p), [125, null, null, null]);
    assert.equal(p.read.amount, 130, 'still the total as read');
  });
}

test('"Change an expense": a rate he states with the new total goes on the card; one the model only copied does not', async () => {
  const net = words => fakeNet({ model: body => toolReply(toolName(body) === 'file_record'
    ? { kind: 'update_expense', reply: '', summary: 'Aqualia: total 65', done: true, confidence: 0.95, fields: { expense_id: 'e-aq', amount: 65, vat_pct: /10%/.test(words) ? 10 : 21 }, field_sources: [], unresolved: [] }
    : { candidates: [] }) });
  const ctxWith = { context: Object.assign({}, intakeBody('').context, { expenses: [{ id: 'e-aq', vendor: 'Aqualia', amount: 60.5, date: '2026-11-20', category: 'water', house: 'h1', invoice: 'AQ-3' }] }) };
  const ask = async words => { const n = net(words); try { const r = await call('/ai/intake', intakeBody(words, ctxWith)); assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json.proposal; } finally { n.restore(); } };
  const his = await ask('The Aqualia bill was 65, IVA at 10%');
  assert.equal(his.kind, 'update_expense');
  assert.deepEqual([his.fields.amount, his.fields.vat_pct], [65, 10]);
  const copied = await ask('The Aqualia bill was 65');
  assert.equal(copied.fields.amount, 65);
  assert.equal(copied.fields.vat_pct, undefined, 'not in his words: no rate to write (site/chat.js empties it with base and IVA)');
});
