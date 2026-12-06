// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 7, in the assistant in use on live
// (site/assistant-core.js, the same file in the Worker). Round 6 remembered, for the record being asked, the closed
// villa's question still owed (state.shut) and the open villa he gave for it (state.villa_chosen), and kept that villa
// whatever the model read later. Checker B of round 6 found two faults:
//   1. both were taken for ANY message of the same kind while the record was asked: "Also paid the Jondal pool man 200
//      by transfer", typed after he tapped Nou for the Can Vell gardener, made a Pool man card on Nou (the same for a job
//      and a stay of another family); and a new record typed while the question was owed was asked about the closed villa;
//   2. a later turn of the same record that gave another villa was kept on his tap without a word, under the model's own
//      "Moved to Jondal.": he could not correct a mistaken tap by words, and Confirm wrote it on Nou.
// Round 7:
//   * a message that starts a new record starts fresh, as on live: the model says it is a new record (revises_draft
//     false, unless it only answers the open question for the same payee, guest or title), or it is of another payee,
//     guest, title or stay than the draft's (and the model does not say it corrects the draft). It goes through the
//     closed-villa rule on its own: asked when it names the closed villa or the model gives it, else the model's villa;
//   * on the same record, after he answered the question, the model leaving the villa out, null, his villa or the closed
//     villa he was asked about keeps his villa; any other villa asks "Which villa is this for?" again (told it is closed
//     only when a closed villa is named again), and the model's reply and summary of that turn are dropped; his tap then
//     answers it and becomes the villa he chose. The same for a change of a stay and a record of a document;
//   * with no villa closed nothing changes.
// Each test fails on round 6 (wip/round5/villa6.patch) and passes after the change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const { buildContext, finalize, idleState, interpret, applyAnswer } = await site('assistant-core.js');
const TODAY = '2026-12-05';
const villas = (closed, cubells) => [Object.assign({ id: 'hv', name: 'Can Vell', short_name: 'Vell' }, closed ? { closed: true } : {}), { id: 'hn', name: 'Can Vell Nou', short_name: 'Nou' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }].concat(cubells ? [{ id: 'hc', name: 'Villa Es Cubells', short_name: 'Cubells', closed: true }] : []);
const ctxOf = (closed, extra, cubells) => buildContext(Object.assign({ today: TODAY, language: 'English', activeHouse: null, houses: villas(closed, cubells), agencies: [], bookings: [], expenses: [], tasks: [], facts: [], guests: [] }, extra || {}), []);
const closedQ = v => (v || 'Can Vell') + ' is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?';
const plainQ = 'Which villa is this for?';
const G = { vendor: 'Gardener', category: 'garden', method: 'transfer', date: TODAY };
const ex = (h, amount, more) => Object.assign({ house_id: h }, G, amount == null ? {} : { amount }, more || {});
const POOL = { vendor: 'Pool man', category: 'pool' };
const WEBERS = h => ({ house_id: h, guest_name: 'Webers', arrival: '2027-07-10', departure: '2027-07-17', source_channel: 'direct' });
const SMITHS = { house_id: 'hj', guest_name: 'Smiths', arrival: '2027-08-01', departure: '2027-08-08', rent: 50000, friend: false, source_channel: 'direct' };
// a conversation as the Worker carries it: { say, kind, fields, revises_draft, reply, summary } goes to the model
// (finalize), { tap } answers the open question as a tap does, { typed } as a typed answer does (applyAnswer, finalize)
function talk(ctx, turns, kind0) {
  let state = idleState(); const thread = [], seen = [];
  for (const t of turns) {
    let f;
    if (t.tap != null || t.typed != null) {
      thread.push({ role: 'user', text: t.typed != null ? t.typed : t.label || String(t.tap) });
      let field = state.field, value = t.tap;
      if (t.typed != null) { const i = interpret(state, t.typed, null, ctx); assert.equal(i.intent, 'answer', t.typed + ': ' + JSON.stringify(i)); field = i.field; value = i.value; }
      const ap = applyAnswer(state, field, value, ctx);
      f = ap.ask ? { proposal: { done: false, question: ap.ask, fields: ap.state.draft, reply: ap.ask.text }, state: Object.assign({}, ap.state, { field: ap.ask.field }) } : finalize({ kind: ap.state.kind, reply: '', fields: {} }, ap.state, ctx, thread, {});
    } else {
      thread.push({ role: 'user', text: t.say });
      const parsed = { kind: t.kind || kind0, fields: t.fields, reply: t.reply || '', summary: t.summary || '' };
      if ('revises_draft' in t) parsed.revises_draft = t.revises_draft;
      f = finalize(parsed, state, ctx, thread.slice(), t.opts || {});
    }
    thread.push({ role: 'assistant', text: f.proposal.question ? f.proposal.question.text : 'card' });
    seen.push(f.proposal); state = f.state;
  }
  return { seen, state };
}
const asked = (p, what, text) => {
  assert.equal(p.done, false, what + ': no card: ' + JSON.stringify(p.fields));
  assert.equal(p.question && p.question.field, 'house_id', what + ': ' + JSON.stringify(p.question));
  assert.equal(p.question.text, text, what);
  assert.deepEqual(p.question.options.map(o => o.label), ['Nou', 'Jondal'], what + ': the open villas are the buttons');
  assert.ok(!p.fields.house_id, what + ': no villa put in for him: ' + p.fields.house_id);
};
const GARDENER = { say: 'Paid the Can Vell gardener by transfer today', fields: ex('hv') };
const GARDENER300 = { say: 'Paid the Can Vell gardener 300 by transfer today', fields: ex('hv', 300) };
const fresh = st => assert.ok(!st.shut && !st.villa_chosen && !st.closed_asked, 'nothing of the first record is carried: ' + JSON.stringify({ shut: st.shut, villa_chosen: st.villa_chosen, closed_asked: st.closed_asked }));

test('a new record typed after his tap starts fresh: an expense, a job, a stay of another family go where the model reads them (checker B of round 6, 1)', () => {
  const ctx = ctxOf(true);
  // the expense: revises_draft false; the tap typed as "Nou" too
  // Round 10 (rule 2: ask, never guess): the row with revises_draft left out ("The Jondal pool man got 200 by transfer as
  // well") changed from the Jondal card to "Which villa is this for?": without the model's word that it is a new record it
  // may still be the Nou one, and no word list decides the villa. His tap of Jondal then gives the Pool man card on Jondal.
  {
    const { seen } = talk(ctx, [GARDENER, { tap: 'hn', label: 'Nou' }, { say: 'The Jondal pool man got 200 by transfer as well', fields: ex('hj', 200, POOL) }, { tap: 'hj', label: 'Jondal' }], 'create_expense');
    asked(seen[2], 'tapped, no flag (round 10)', plainQ);
    assert.equal(seen[3].fields.house_id, 'hj'); assert.equal(seen[3].fields.vendor, 'Pool man'); assert.equal(seen[3].fields.amount, 200); assert.equal(seen[3].done, true, JSON.stringify(seen[3].question));
  }
  for (const [what, answer, turn] of [
    ['tapped, revises_draft false', { tap: 'hn', label: 'Nou' }, { say: 'Also paid the Jondal pool man 200 by transfer', revises_draft: false, fields: ex('hj', 200, POOL) }],
    ['typed Nou, revises_draft false', { typed: 'Nou' }, { say: 'Also paid the Jondal pool man 200 by transfer', revises_draft: false, fields: ex('hj', 200, POOL) }]]) {
    const { seen, state } = talk(ctx, [GARDENER, answer, turn], 'create_expense');
    asked(seen[0], what, closedQ());
    assert.equal(seen[1].fields.house_id, 'hn'); assert.equal(seen[1].question && seen[1].question.text, 'How much was it?', what);
    assert.equal(seen[2].fields.house_id, 'hj', what + ': the Pool man card on Jondal, as on live');
    assert.equal(seen[2].fields.vendor, 'Pool man'); assert.equal(seen[2].done, true, what + ': ' + JSON.stringify(seen[2].question));
    fresh(state);
  }
  // the job
  const job = talk(ctx, [{ say: 'Remind me to get the Can Vell pool pump fixed', fields: { house_id: 'hv', title: 'Fix the pool pump' } }, { tap: 'hn', label: 'Nou' },
    { say: 'And a job for Jondal: repaint the gate by Friday', revises_draft: false, fields: { house_id: 'hj', title: 'Repaint the gate', due: '2026-12-11' } }], 'create_task');
  asked(job.seen[0], 'the job', closedQ());
  assert.equal(job.seen[1].question && job.seen[1].question.text, 'When should it be done?');
  assert.equal(job.seen[2].fields.house_id, 'hj', 'the job on Jondal'); assert.equal(job.seen[2].fields.title, 'Repaint the gate');
  assert.ok(!job.seen[2].question || job.seen[2].question.field !== 'house_id', JSON.stringify(job.seen[2].question)); fresh(job.state);
  // the stay of another family, revises_draft false
  for (const flag of [{ revises_draft: false }]) {
    const bk = talk(ctx, [{ say: 'Book the Webers at Can Vell 10 to 17 July 2027, direct', fields: WEBERS('hv') }, { tap: 'hn', label: 'Nou' },
      Object.assign({ say: 'Also book the Smiths at Jondal 1 to 8 August 2027 for 50000, direct, paying guests', fields: SMITHS }, flag)], 'create_booking');
    asked(bk.seen[0], 'the Webers', closedQ());
    assert.equal(bk.seen[1].question && bk.seen[1].question.text, 'Friends, or paying guests?');
    assert.equal(bk.seen[2].fields.house_id, 'hj', 'the Smiths at Jondal ' + JSON.stringify(flag)); assert.equal(bk.seen[2].fields.guest_name, 'Smiths');
    fresh(bk.state);
  }
  // round 10: with revises_draft left out the Smiths are asked (changed from the Jondal card), and his tap decides
  {
    const bk = talk(ctx, [{ say: 'Book the Webers at Can Vell 10 to 17 July 2027, direct', fields: WEBERS('hv') }, { tap: 'hn', label: 'Nou' },
      { say: 'Also book the Smiths at Jondal 1 to 8 August 2027 for 50000, direct, paying guests', fields: SMITHS }, { tap: 'hj', label: 'Jondal' }], 'create_booking');
    asked(bk.seen[2], 'the Smiths, no flag (round 10)', plainQ);
    assert.equal(bk.seen[3].fields.house_id, 'hj'); assert.equal(bk.seen[3].fields.guest_name, 'Smiths');
  }
  // a new record still asks on its own when it names the closed villa, or the model gives it
  const again = talk(ctx, [GARDENER, { tap: 'hn', label: 'Nou' }, { say: 'Also paid the Can Vell pool man 200 by transfer', revises_draft: false, fields: ex('hv', 200, POOL) }], 'create_expense');
  asked(again.seen[2], 'a new record for the closed villa', closedQ());
  const modelOnly = talk(ctx, [GARDENER, { tap: 'hn', label: 'Nou' }, { say: 'Also paid the pool man 200 by transfer', revises_draft: false, fields: ex('hv', 200, POOL) }], 'create_expense');
  asked(modelOnly.seen[2], 'the model gives the closed villa', plainQ);
  // every villa open: the same messages give the same answers with or without what round 6 carried
  const open = ctxOf(false);
  const o1 = talk(open, [GARDENER, { say: 'Also paid the Jondal pool man 200 by transfer', revises_draft: false, fields: ex('hj', 200, POOL) }], 'create_expense').seen[1];
  assert.equal(o1.fields.house_id, 'hj', 'live: Jondal');
});

test('a new record typed while the closed villa\'s question is owed, behind the total or itself open, starts fresh too (checker A of round 6, 2; checker B, minor 2)', () => {
  const ctx = ctxOf(true);
  // owed behind "What is the total?"
  const owed = talk(ctx, [{ say: 'Paid the Can Vell builder 650000 by transfer today', fields: ex('hv', 650000, { vendor: 'Builder', category: 'repairs' }) },
    { say: 'Also paid the Jondal pool man 200 by transfer today', revises_draft: false, fields: ex('hj', 200, POOL) }], 'create_expense');
  assert.equal(owed.seen[0].question.text, '650,000 € for one invoice does not look right. What is the total?');
  assert.equal(owed.seen[1].fields.house_id, 'hj', 'the pool man on Jondal, not asked about Can Vell'); assert.equal(owed.seen[1].done, true, JSON.stringify(owed.seen[1].question));
  fresh(owed.state);
  // the question itself open: a new record typed instead is not an answer to it
  for (const flag of [{ revises_draft: false }]) {
    const open = talk(ctx, [GARDENER300, Object.assign({ say: 'Also paid the Jondal pool man 200 by transfer today', fields: ex('hj', 200, POOL) }, flag)], 'create_expense');
    asked(open.seen[0], 'the gardener', closedQ());
    assert.equal(open.seen[1].fields.house_id, 'hj', 'the pool man on Jondal ' + JSON.stringify(flag)); assert.equal(open.seen[1].done, true); fresh(open.state);
  }
  // round 10: with revises_draft left out it may be his answer for the gardener, so "Which villa is this for?" is asked
  // (changed from the Jondal card); his tap decides
  {
    const open = talk(ctx, [GARDENER300, { say: 'Also paid the Jondal pool man 200 by transfer today', fields: ex('hj', 200, POOL) }, { tap: 'hj', label: 'Jondal' }], 'create_expense');
    asked(open.seen[1], 'the pool man, no flag (round 10)', plainQ);
    assert.equal(open.seen[2].fields.house_id, 'hj'); assert.equal(open.seen[2].fields.vendor, 'Pool man'); assert.equal(open.seen[2].done, true);
  }
  // the same record's answer is still read as before: his typed villa alone, or asked again
  const own = talk(ctx, [GARDENER300, { say: 'Jondal I think, the pool man knows', fields: ex('hj', 300) }], 'create_expense');
  asked(own.seen[1], 'the gardener again', plainQ);
});

test('the same record after his tap: another villa from the model is asked, never kept silently, and its reply is dropped; none, null, his villa or the closed one keep his tap (checker B of round 6, 2; checker A, 1)', () => {
  const ctx = ctxOf(true);
  // the card waiting on Nou: "Sorry, put it on Jondal" (the model moves it and says so)
  for (const [words, fields, text] of [
    ['Sorry, put it on Jondal', ex('hj', 300), plainQ],
    ['sorry, make it Jondal', ex('Jondal', 300), plainQ],
    ['no, Jondal, not Can Vell', ex('hj', 300), closedQ()]]) {
    const { seen, state } = talk(ctx, [GARDENER300, { tap: 'hn', label: 'Nou' }, { say: words, revises_draft: true, reply: 'Moved to Jondal.', summary: '300 € → Gardener · Jondal', fields },
      { tap: 'hj', label: 'Jondal' }, { say: 'it was cash actually', revises_draft: true, fields: ex('hj', 300, { method: 'cash' }) }, { say: 'and the receipt says Can Vell', revises_draft: true, fields: ex('hv', 300, { method: 'cash' }) }], 'create_expense');
    assert.equal(seen[1].fields.house_id, 'hn'); assert.equal(seen[1].done, true);
    asked(seen[2], words, text);
    assert.equal(seen[2].reply, text, words + ': the model\'s "Moved to Jondal." is not shown'); assert.ok(!/Jondal/.test(seen[2].summary || ''), seen[2].summary);
    assert.equal(seen[3].fields.house_id, 'hj', words + ': his tap'); assert.equal(seen[3].done, true);
    assert.equal(seen[4].fields.house_id, 'hj'); assert.equal(seen[4].fields.method, 'cash');
    assert.equal(seen[5].fields.house_id, 'hj', 'the closed villa again keeps his villa'); assert.equal(seen[5].reply, '', 'its reply dropped');
    assert.equal(state.villa_chosen, 'hj');
  }
  // "300, not the Jondal guy" to "How much was it?": asked when the model reads Jondal (also when it marks the reply as a
  // new record of the same payee), else his tap stays
  for (const [fields, flag, keeps] of [[ex('hj', 300), {}, false], [{ house_id: 'Jondal', amount: 300 }, {}, false], [ex('hj', 300), { revises_draft: false }, false], [ex('hj', 300), { revises_draft: true }, false],
    [{ amount: 300 }, {}, true], [{ house_id: null, amount: 300 }, {}, true], [ex('hn', 300), {}, true], [ex('hv', 300), {}, true], [ex('Nou', 300), {}, true]]) {
    const { seen, state } = talk(ctx, [GARDENER, { tap: 'hn', label: 'Nou' }, Object.assign({ say: '300, not the Jondal guy', fields, reply: 'Done, 300 at Jondal.' }, flag)], 'create_expense');
    const what = JSON.stringify(fields) + JSON.stringify(flag);
    if (!keeps) { asked(seen[2], what, plainQ); assert.equal(seen[2].reply, plainQ, what); assert.equal(state.shut, true); assert.equal(state.closed_asked, 'hv'); continue; }
    assert.equal(seen[2].fields.house_id, 'hn', what); assert.equal(seen[2].done, true, what); assert.equal(state.villa_chosen, 'hn', what);
  }
  // another closed villa than the one he was asked about: asked, told it is closed
  const two = ctxOf(true, null, true);
  const c = talk(two, [GARDENER300, { tap: 'hn', label: 'Nou' }, { say: 'no wait, that was Es Cubells', revises_draft: true, fields: ex('hc', 300) }], 'create_expense');
  asked(Object.assign({}, c.seen[2], { question: Object.assign({}, c.seen[2].question, { options: c.seen[2].question.options.filter(o => o.label !== 'Cubells') }) }), 'Es Cubells', closedQ('Villa Es Cubells'));
  const k = talk(two, [GARDENER300, { tap: 'hn', label: 'Nou' }, { say: 'the Can Vell gardener, yes', revises_draft: true, fields: ex('hv', 300) }], 'create_expense');
  assert.equal(k.seen[2].fields.house_id, 'hn', 'the closed villa he was asked about keeps his tap');
  // from the browser only a closed villa of his is taken as the one he was asked about
  for (const closed_asked of ['hn', 'zz', true, { id: 'hc' }]) {
    const s0 = talk(two, [GARDENER300, { tap: 'hn', label: 'Nou' }], 'create_expense').state;
    const p = finalize({ kind: 'create_expense', revises_draft: true, fields: ex('hc', 300), reply: '', summary: '' }, Object.assign({}, s0, { closed_asked }), two, [{ role: 'user', text: 'Es Cubells' }], {}).proposal;
    assert.equal(p.fields.house_id, 'hn', JSON.stringify(closed_asked) + ' is not taken');
  }
  // every villa open: the model's villa, as on live, also with round 6's and round 7's flags in the state
  const open = ctxOf(false);
  const s1 = talk(open, [GARDENER300], 'create_expense').state;
  for (const st of [s1, Object.assign({}, s1, { villa_chosen: 'hn', shut: true, closed_asked: 'hv' })]) {
    const p = finalize({ kind: 'create_expense', revises_draft: true, fields: ex('hj', 300), reply: 'Moved to Jondal.', summary: '' }, st, open, [{ role: 'user', text: 'Sorry, put it on Jondal' }], {}).proposal;
    assert.equal(p.fields.house_id, 'hj'); assert.equal(p.reply, 'Moved to Jondal.');
  }
});

test('the same for a change of a stay and for a record of a document: another villa from the model after his tap is asked', () => {
  const cs = ctxOf(true, { bookings: [{ id: 'r1', guest_name: 'Ricci family', house_id: 'hn', arrival: '2027-07-01', departure: '2027-07-08', status: 'confirmed', rent_cents: 4000000, payments: [] }, { id: 'r2', guest_name: 'Smith family', house_id: 'hn', arrival: '2027-08-01', departure: '2027-08-08', status: 'confirmed', rent_cents: 5000000, payments: [] }] });
  const m = talk(cs, [{ say: 'Move the Riccis to Can Vell', fields: { booking_id: 'r1', house_id: 'hv' } }, { tap: 'hj', label: 'Jondal' },
    { say: 'no, keep them at Nou', revises_draft: true, reply: 'Kept at Nou.', fields: { booking_id: 'r1', house_id: 'hn' } }, { tap: 'hn', label: 'Nou' }], 'update_booking');
  asked(m.seen[0], 'the move', closedQ());
  assert.equal(m.seen[1].fields.house_id, 'hj');
  asked(m.seen[2], 'the model gives Nou', plainQ); assert.equal(m.seen[2].reply, plainQ);
  assert.equal(m.seen[3].fields.house_id, 'hn', 'his second tap');
  // another stay is another record: it starts fresh
  const n = talk(cs, [{ say: 'Move the Riccis to Can Vell', fields: { booking_id: 'r1', house_id: 'hv' } }, { tap: 'hj', label: 'Jondal' },
    { say: 'and move the Smiths to Jondal as well', revises_draft: false, fields: { booking_id: 'r2', house_id: 'hj' } }], 'update_booking');
  assert.equal(n.seen[2].fields.house_id, 'hj'); assert.equal(n.seen[2].fields.booking_id, 'r2'); assert.ok(!n.seen[2].question, JSON.stringify(n.seen[2].question));
  // a record of a photographed document that has its villa (he gave it for the closed villa's question)
  const ctx = ctxOf(true);
  const st = { mode: 'gathering', kind: 'create_expense', draft: ex('hn'), asked: ['house_id', 'amount'], skipped: [], field: 'amount', questions: 2, doc: true, villa_chosen: 'hn', closed_asked: 'hv' };
  const th = [{ role: 'user', text: '[document]' }, { role: 'assistant', text: 'How much was it?' }, { role: 'user', text: '300, the one for Jondal' }];
  const d1 = finalize({ kind: 'create_expense', fields: ex('hj', 300), reply: 'Put on Jondal.', summary: '' }, st, ctx, th, {}).proposal;
  asked(d1, 'the document record', plainQ); assert.equal(d1.reply, plainQ);
  const d2 = finalize({ kind: 'create_expense', fields: { amount: 300 }, reply: '', summary: '' }, st, ctx, th, {}).proposal;
  assert.equal(d2.fields.house_id, 'hn', 'none given: his villa');
  const d3 = finalize({ kind: 'create_expense', fields: ex('hv', 300), reply: 'Put on Can Vell.', summary: '' }, st, ctx, th, {}).proposal;
  assert.equal(d3.fields.house_id, 'hn', 'the closed one: his villa'); assert.equal(d3.reply, '');
});
