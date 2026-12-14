// (4/24) James, 5 December 2026: when the total of an expense is corrected by hand, its base and IVA are cleared
// (empty, never 0) instead of kept as read; when the total did not change, nothing changes. The Worker's two ways:
// 1. the chat on live (/ai/intake): a typed correction of an open expense card ("the total was 130") is merged into the
//    card by the shared core (site/assistant-core.js finalize), which kept the base and IVA of the old total;
// 2. the new assistant (/ai/chat, propose_expense update) on the local database: a new total for an expense in the
//    records kept its base, IVA and rate.
// The screens (form, card tapped, "Change an expense" card, the accountant's file): iva-total-corrected.test.mjs.
// Both tests fail on the code before.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNet, call, intakeBody, toolReply } from './helpers/worker.mjs';
// the model played as the [STATE] prompt asks (the complete draft with the change) and with only the changed fields
import { MODES, played } from './helpers/model-draft.mjs';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults, idsIn } from './stack/fake-anthropic.mjs';

// ---------- 1. the chat on live: a typed correction of the open card ----------
const draft = { amount: 121, net: 100, vat: 21, vat_pct: 21, vendor: 'Endesa', category: 'electricity', house_id: 'h1', date: '2026-11-20', method: 'transfer', invoice_number: 'FE-9', description: 'Electricity' };
const toolName = body => body && body.tools && body.tools[0] && body.tools[0].name;
async function correct(mode, words, fields) {
  const net = fakeNet({ model: body => toolReply(toolName(body) === 'file_record'
    ? { kind: 'create_expense', revises_draft: true, reply: '', summary: 'Endesa', done: true, confidence: 0.95, fields: played(mode, body, fields), field_sources: [], unresolved: [] }
    : { candidates: [] }) });
  try {
    const r = await call('/ai/intake', intakeBody(words, { messages: [{ role: 'user', text: 'Endesa invoice' }, { role: 'assistant', text: '(showed a card to confirm: Endesa, 121)' }, { role: 'user', text: words }],
      draft, draftKind: 'create_expense', state: { mode: 'confirming', kind: 'create_expense', draft, asked: [], skipped: [], field: null, questions: 0 } }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.proposal;
  } finally { net.restore(); }
}

for (const mode of MODES) {
  test(mode + ': the chat: a total corrected in words empties the base and IVA of the open card; new ones or another line keep them', async () => {
    const p = await correct(mode, 'the total was 130, not 121', { amount: 130 });
    assert.equal(p.kind, 'create_expense'); assert.equal(p.revises_open_card, true, 'it replaces the open card');
    assert.equal(p.question, null, 'no question: he gave the total');
    assert.deepEqual([p.fields.amount, p.fields.net, p.fields.vat, p.fields.vat_pct], [130, null, null, null], 'null, never 0');
    assert.equal(p.fields.vendor, 'Endesa', 'the rest of the card stays');
    // the model copies the old base and IVA back beside the new total: not new ones, they still go
    const copied = await correct(mode, 'the total was 130', { amount: 130, net: 100, vat: 21, vat_pct: 21 });
    assert.deepEqual([copied.fields.amount, copied.fields.net, copied.fields.vat, copied.fields.vat_pct], [130, null, null, null]);
    // new base and IVA given with the new total: those are kept
    const given = await correct(mode, 'the total was 130: base 107,44 and IVA 22,56', { amount: 130, net: 107.44, vat: 22.56 });
    assert.deepEqual([given.fields.amount, given.fields.net, given.fields.vat], [130, 107.44, 22.56]);
    // another line changed, the total as read: base and IVA as read
    const cash = await correct(mode, 'it was paid in cash', { method: 'cash' });
    assert.deepEqual([cash.fields.amount, cash.fields.net, cash.fields.vat, cash.fields.vat_pct, cash.fields.method], [121, 100, 21, 21, 'cash']);
  });
}

// ---------- 2. the new assistant: propose_expense update ----------
let t, f, id;
before(async () => {
  t = await chatStack({ name: 'iva_total' }); f = t.f;
  id = (await t.stack.sql(`insert into expenses (workspace_id, house_id, category, vendor, description, gross_cents, net_cents, vat_cents, vat_bps, method, date, invoice_number, source, created_by)
    values ($1, $2, 'maintenance_repairs', 'Ferreteria Sa Riba', 'Tools', 12100, 10000, 2100, 2100, 'card', '2026-11-20', 'SR-41', 'photo', $3) returning id`, [f.ws, f.villa.sol, f.owner.id])).rows[0].id;
});
after(async () => { if (t) await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const now = async () => (await t.stack.sql('select gross_cents::int g, net_cents::int n, vat_cents::int v, vat_bps b, description from expenses where id = $1', [id])).rows[0];
async function change(words, fields, query = 'Ferreteria Sa Riba') {
  const texts = [];
  const r = await t.say(words, [() => calls([use('find_expenses', { query })]),
    body => { texts.push(...lastResults(body).map(x => String(x.content))); return calls([use('propose_expense', { action: 'update', target_id: idsIn(texts[texts.length - 1])[0], set: set(fields), summary: 'Change the Sa Riba invoice' })]); },
    body => { texts.push(...lastResults(body).map(x => String(x.content))); return text('Here is the card.'); }]);
  r.texts = texts; return r;
}

test('the new assistant: a new total empties base, IVA and rate on the card and in the records; Undo puts them back', async () => {
  // another line only: base and IVA are not touched
  const d = await change('The Sa Riba invoice was for paint', { description: 'Paint' });
  assert.equal(d.proposals.length, 1, d.texts.join('\n'));
  assert.deepEqual(d.proposals[0].patch, { description: 'Paint' });
  await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: d.proposals[0].id });
  // the total corrected (the model copies the old base and IVA back): they go, each shown going on the card
  const r = await change('The Sa Riba invoice was 130, not 121', { amount: '130', base: '100', iva: '21' });
  assert.equal(r.proposals.length, 1, r.texts.join('\n'));
  const p = r.proposals[0];
  assert.deepEqual(p.patch, { gross_cents: 13000, net_cents: null, vat_cents: null, vat_bps: null }, 'null, never 0');
  const rows = Object.fromEntries(p.card.rows.map(x => [x.key, [x.old, x.new]]));
  assert.deepEqual(rows, { amount: [12100, 13000], base: [10000, null], iva: [2100, null], iva_pct: [2100, null] });
  // James, 14 December 2026: the card emptied them while the reply said "the base (100) and IVA (21) stay as they were".
  // The card now says why, and the model is told in the same words, so its reply cannot say the opposite.
  assert.equal(p.warnings.length, 1, JSON.stringify(p.warnings));
  assert.match(p.warnings[0], /^Base 100(\.00)? EUR and IVA 21(\.00)? EUR were for the old total and do not make the new total of 130(\.00)? EUR, so the card empties them, with the IVA rate \(21%\)\.$/);
  // the card speaks to him; what to do about it is told to the model only (review of v75)
  assert.ok(r.texts.some(x => x.includes('The card carries these notes: ' + p.warnings[0] + ' Say so to the owner; if he has the corrected invoice, ask for its base and IVA.')), 'the model reads the same note, and what to do');
  assert.deepEqual(d.proposals[0].warnings, [], 'no note when the total does not change');
  const c = await t.confirm(p.id);
  assert.ok(c.ok, JSON.stringify(c));
  assert.deepEqual(await now(), { g: 13000, n: null, v: null, b: null, description: 'Tools' });
  const u = await t.stack.rpc(f.owner.token, 'undo_proposal', { p_id: p.id });
  assert.ok(u.ok, JSON.stringify(u));
  assert.deepEqual(await now(), { g: 12100, n: 10000, v: 2100, b: 2100, description: 'Tools' }, 'as read again');
  // a new total with a new base and IVA that make it: those are written
  const g = await change('Sa Riba: total 130, base 107.44, IVA 22.56', { amount: '130', base: '107.44', iva: '22.56' });
  assert.deepEqual(g.proposals[0].patch, { gross_cents: 13000, net_cents: 10744, vat_cents: 2256 });
  await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: g.proposals[0].id });
  // a new total with a base that does not make it: refused, as for a new expense
  const bad = await change('Sa Riba: total 130, base 110', { amount: '130', base: '110' });
  assert.deepEqual(bad.proposals, []);
  assert.match(bad.texts.join('\n'), /does not equal the new total/);
});

test('a rate alone, emptied by a new total, is named on the card too, so the reply cannot say it stays (review of v75)', async () => {
  await t.stack.sql(`insert into expenses (workspace_id, house_id, category, vendor, description, gross_cents, net_cents, vat_cents, vat_bps, method, date, invoice_number, source, created_by)
    values ($1, $2, 'maintenance_repairs', 'Vivers Can Roig', 'Plants', 8000, null, null, 1000, 'card', '2026-11-21', 'CR-7', 'photo', $3)`, [f.ws, f.villa.sol, f.owner.id]);
  const r = await change('Can Roig was 85, not 80', { amount: '85' }, 'Vivers Can Roig');
  assert.equal(r.proposals.length, 1, r.texts.join('\n'));
  const p = r.proposals[0];
  assert.deepEqual(p.patch, { gross_cents: 8500, vat_bps: null });
  assert.equal(p.warnings.length, 1, JSON.stringify(p.warnings));
  assert.match(p.warnings[0], /^The IVA rate \(10%\) went with the old total of 80(\.00)? EUR, so the card empties it\.$/);
  assert.ok(r.texts.some(x => x.includes(p.warnings[0] + ' Say so to the owner')), r.texts.join('\n'));
  await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: p.id });
});

// round 2: "110, IVA at 10%" was refused again and again (the old base and IVA do not make 110, and the model gave none);
// the rate he states stays, the base and IVA read for 121 go. One cent off is off.
test('the new assistant: a rate he states with the new total stays; base and IVA must make it to the cent', async () => {
  const dismiss = p => t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: p.id });
  const ten = await change('The Sa Riba invoice was 110, IVA at 10%', { amount: '110', iva_pct: '10' });
  assert.equal(ten.proposals.length, 1, ten.texts.join('\n'));
  assert.deepEqual(ten.proposals[0].patch, { gross_cents: 11000, vat_bps: 1000, net_cents: null, vat_cents: null });
  await dismiss(ten.proposals[0]);
  // the same rate, said by him: it stays (not written, it does not change)
  const same = await change('Sa Riba: total 130, IVA 21%', { amount: '130', iva_pct: '21' });
  assert.deepEqual(same.proposals[0].patch, { gross_cents: 13000, net_cents: null, vat_cents: null });
  await dismiss(same.proposals[0]);
  // the rate only copied back from find_expenses: it goes with the base and IVA
  const copied = await change('Sa Riba: the total was 130', { amount: '130', iva_pct: '21' });
  assert.deepEqual(copied.proposals[0].patch, { gross_cents: 13000, net_cents: null, vat_cents: null, vat_bps: null });
  await dismiss(copied.proposals[0]);
  const off = await change('Sa Riba: total 130, base 107.44, IVA 22.55', { amount: '130', base: '107.44', iva: '22.55' });
  assert.deepEqual(off.proposals, [], 'one cent off: refused');
  assert.match(off.texts.join('\n'), /does not equal the new total/);
});
