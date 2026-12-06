// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 6, in the assistant in use on live
// (site/assistant-core.js, the same file in the Worker). Round 5 asked "Which villa is this for?" whenever a new record
// named a closed villa, but read its conditions only from the latest message that names a villa: when another question
// was asked first (the rent or the total over 500,000, the dates the wrong way round) his answer to it named an open villa
// in passing ("60000 of course, and not Jondal", "the same as the Joneses pay at Jondal", "the week after the Joneses at
// Jondal", "he is cheaper than the Jondal builder", "60000, and for Nou") and the record went on that villa with no
// question (check of round 5, B). And a villa he tapped moved when the model read another one later. Round 6:
//   * once the rule has asked for a record, the question stays owed (state.shut: true, or the closed villa it named) until
//     he answers it by a tap, or a typed open villa's name alone; every later turn of the record asks it, whatever villa
//     his words or the model give;
//   * the villa he gives for it stays for the record (state.villa_chosen), whatever the model reads later;
//   * both come back from the browser, so only true and the ids of his own villas are taken;
//   * a record beside another in a typed message asks the closed villa's question first (the others are not asked of it);
//   * with no villa closed nothing changes.
// The rows with a closed villa fail before the change (round 5 filed them on Jondal or Nou; on live there is no closed
// villa); the rows with every villa open pass on live and must keep passing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const { buildContext, finalize, idleState, interpret, applyAnswer } = await site('assistant-core.js');
const TODAY = '2026-12-05';
const villas = closed => [Object.assign({ id: 'hv', name: 'Can Vell', short_name: 'Vell' }, closed ? { closed: true } : {}), { id: 'hn', name: 'Can Vell Nou', short_name: 'Nou' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }];
const ctxOf = (closed, extra) => buildContext(Object.assign({ today: TODAY, language: 'English', activeHouse: null, houses: villas(closed), agencies: [], bookings: [], expenses: [], tasks: [], facts: [], guests: [] }, extra || {}), []);
const closedQ = 'Can Vell is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?';
const bk = (h, rent, a, d) => ({ house_id: h, guest_name: 'Webers', arrival: a || '2027-07-10', departure: d || '2027-07-17', rent, agency_name: null, source_channel: 'direct', friend: false });
const exp = (h, amount, more) => Object.assign({ house_id: h, amount, vendor: 'Builder', category: 'repairs', method: 'transfer', date: TODAY }, more || {});
// a conversation: each turn { say, kind, fields } goes to the model (finalize, the state carried as the Worker carries it),
// or { tap } answers the open question as a tap does (applyAnswer, then finalize)
function talk(ctx, kind, turns) {
  let state = idleState(); const thread = [], seen = [];
  for (const t of turns) {
    let f;
    if (t.tap != null) {
      thread.push({ role: 'user', text: t.label || String(t.tap) });
      const ap = applyAnswer(state, state.field, t.tap, ctx);
      f = ap.ask ? { proposal: { done: false, question: ap.ask, fields: ap.state.draft }, state: Object.assign({}, ap.state, { field: ap.ask.field }) } : finalize({ kind: ap.state.kind, reply: '', fields: {} }, ap.state, ctx, thread, {});
    } else if (t.typed != null) {
      thread.push({ role: 'user', text: t.typed });
      const i = interpret(state, t.typed, null, ctx);
      assert.equal(i.intent, 'answer', t.typed + ': ' + JSON.stringify(i));
      const ap = applyAnswer(state, i.field, i.value, ctx);
      f = ap.ask ? { proposal: { done: false, question: ap.ask, fields: ap.state.draft }, state: Object.assign({}, ap.state, { field: ap.ask.field }) } : finalize({ kind: ap.state.kind, reply: '', fields: {} }, ap.state, ctx, thread, {});
    } else {
      thread.push({ role: 'user', text: t.say });
      f = finalize({ kind: t.kind || kind, fields: t.fields, reply: '', summary: '' }, state, ctx, thread.slice(), t.opts || {});
    }
    thread.push({ role: 'assistant', text: f.proposal.question ? f.proposal.question.text : 'card' });
    seen.push(f.proposal); state = f.state;
  }
  return { seen, state };
}
const asked = (p, what, text) => {
  assert.equal(p.done, false, what + ': no card: ' + JSON.stringify(p.fields));
  assert.equal(p.question && p.question.field, 'house_id', what + ': ' + JSON.stringify(p.question));
  assert.equal(p.question.text, text || closedQ, what);
  assert.deepEqual(p.question.options.map(o => o.label), ['Nou', 'Jondal'], what + ': the open villas are the buttons');
  assert.ok(!p.fields.house_id, what + ': no villa put in for him: ' + p.fields.house_id);
};
const BOOK = 'Book the Webers at Can Vell 10 to 17 July 2027 for 600000 direct';
// checker B's sequences: [what, kind, his first message, the model's first record, his answer, the model's reading of it]
const POSTPONED = [
  ['rent, "and not Jondal"', 'create_booking', BOOK, bk('hv', 600000), '60000 of course, and not Jondal', bk(null, 60000)],
  ['rent, "same as the Joneses pay at Jondal"', 'create_booking', BOOK, bk('hv', 600000), 'Sorry I meant 60000, the same as the Joneses pay at Jondal', bk(null, 60000)],
  ['rent, only the rent read', 'create_booking', BOOK, bk('hv', 600000), 'Sorry I meant 60000, the same as the Joneses pay at Jondal', { rent: 60000 }],
  ['rent, the model reads Jondal', 'create_booking', BOOK, bk('hv', 600000), 'Sorry I meant 60000, the same as the Joneses pay at Jondal', bk('hj', 60000)],
  ['rent, the model reads Can Vell again', 'create_booking', BOOK, bk('hv', 600000), 'Sorry I meant 60000, the same as the Joneses pay at Jondal', bk('hv', 60000)],
  ['rent, "and for Nou"', 'create_booking', BOOK, bk('hv', 600000), '60000, and for Nou', bk(null, 60000)],
  ['dates, "the week after the Joneses at Jondal"', 'create_booking', 'Book the Webers at Can Vell 17 to 10 July 2027 for 60000 direct', bk('hv', 60000, '2027-07-17', '2027-07-10'), '10 to 17 July, the week after the Joneses at Jondal', bk(null, 60000)],
  ['total, "cheaper than the Jondal builder"', 'create_expense', 'Paid the Can Vell builder 650000 by transfer today', exp('hv', 650000), 'No 65000, he is cheaper than the Jondal builder', exp(null, 65000)],
  ['total, the model reads Jondal', 'create_expense', 'Paid the Can Vell builder 650000 by transfer today', exp('hv', 650000), 'No 65000, he is cheaper than the Jondal builder', exp('hj', 65000)]];

test('another question asked first: once it is answered the closed villa is asked, whatever villa his answer names or the model reads (checker B, 1-5)', () => {
  const ctx = ctxOf(true);
  for (const [what, kind, w1, f1, w2, f2] of POSTPONED) {
    const { seen, state } = talk(ctx, kind, [{ say: w1, fields: f1 }, { say: w2, fields: f2 }]);
    assert.ok(['rent', 'arrival', 'amount'].includes(seen[0].question && seen[0].question.field), what + ': the first question: ' + JSON.stringify(seen[0].question));
    asked(seen[1], what);
    assert.equal(state.shut, 'hv', what + ': still owed');
  }
  // his answer typed alone ("60000") and the figure read tapped: asked too
  for (const t of [{ typed: '60000' }, { tap: '600000', label: '600,000 €' }]) {
    const { seen } = talk(ctx, 'create_booking', [{ say: BOOK, fields: bk('hv', 600000) }, t]);
    asked(seen[1], JSON.stringify(t));
  }
});

test('the question is asked on every later turn of the record until he answers it; then the record goes where he said, and stays there', () => {
  const ctx = ctxOf(true);
  for (const [what, kind, w1, f1, w2, f2] of POSTPONED) {
    // another turn with an open villa in it before he answers: asked again (plainly, he has been told it is closed)
    // (round 7: a later turn where the model gives another villa than his is asked again, never kept silently; his
    // tap then stays: round 6 kept Nou here without a word)
    const { seen, state } = talk(ctx, kind, [{ say: w1, fields: f1 }, { say: w2, fields: f2 }, { say: 'yes I said Jondal, the Joneses villa, 7 nights', fields: Object.assign({}, f2, { house_id: 'hj' }) }, { tap: 'hn', label: 'Nou' }, { say: 'and it is Jondal really', fields: Object.assign({}, f2, { house_id: 'hj' }) }, { tap: 'hj', label: 'Jondal' }, { say: 'thanks', fields: Object.assign({}, f2, { house_id: 'hv' }) }]);
    asked(seen[2], what + ': the third turn', 'Which villa is this for?');
    assert.equal(seen[3].fields.house_id, 'hn', what + ': where he tapped'); assert.ok(!seen[3].question || seen[3].question.field !== 'house_id', what + ': ' + JSON.stringify(seen[3].question));
    asked(seen[4], what + ': the model\'s later villa is asked, never kept silently', 'Which villa is this for?');
    assert.equal(seen[5].fields.house_id, 'hj', what + ': his second tap'); assert.equal(seen[6].fields.house_id, 'hj', what + ': the closed villa again keeps it');
    assert.equal(state.villa_chosen, 'hj', what);
  }
  // typed alone, his answer is the villa too ("for Nou please"); the model's Jondal afterwards is asked
  const t = talk(ctx, 'create_expense', [{ say: 'Paid the Can Vell builder 650000 by transfer today', fields: exp('hv', 650000) }, { say: 'No 65000, he is cheaper than the Jondal builder', fields: exp(null, 65000) }, { typed: 'for Nou please' }, { say: '65000, not the Jondal guy', fields: exp('hj', 65000) }, { say: '65000, not the Jondal guy', fields: exp(null, 65000) }]);
  asked(t.seen[1], 'typed');
  assert.equal(t.seen[2].fields.house_id, 'hn'); asked(t.seen[3], 'the model reads Jondal', 'Which villa is this for?');
  asked(t.seen[4], 'still owed', 'Which villa is this for?'); assert.equal(t.state.shut, true); assert.equal(t.state.closed_asked, 'hv', 'the closed villa he was asked about');
  // "Shared" is an answer too: no question, and no villa is taken from his words then or later
  const s = talk(ctx, 'create_expense', [{ say: 'Paid the Can Vell builder 650000 by transfer today', fields: exp('hv', 650000) }, { say: 'No 65000, he is cheaper than the Jondal builder', fields: exp(null, 65000) }, { tap: 'shared', label: 'Shared' }, { say: 'the Jondal builder, 65000', fields: exp('hj', 65000) }]);
  for (const p of s.seen.slice(2)) { assert.ok(!p.fields.house_id, JSON.stringify(p.fields)); assert.equal(p.done, true, JSON.stringify(p.question)); }
});

test('a villa he tapped for the question stays: "300, not the Jondal guy" to "How much was it?" never moves it, whatever villa the model gives', () => {
  const ctx = ctxOf(true), G = { vendor: 'Gardener', category: 'garden', method: 'transfer', date: TODAY };
  // (round 7: the model's Jondal, by id or by name, is asked again, never kept silently; told Can Vell is closed only
  // when his words name it again. Round 6 kept Nou in those rows without a word)
  for (const later of [{ amount: 300 }, Object.assign({ house_id: 'hj', amount: 300 }, G), Object.assign({ house_id: 'hv', amount: 300 }, G), { house_id: null, amount: 300 }, { house_id: 'Jondal', amount: 300 }, Object.assign({ house_id: 'hn', amount: 300 }, G)]) for (const words of ['300, not the Jondal guy', 'about 300, same as last month at Jondal', '300 for the Can Vell hedges']) {
    const { seen, state } = talk(ctx, 'create_expense', [{ say: 'Paid the Can Vell gardener by transfer today', fields: Object.assign({ house_id: 'hv' }, G) }, { tap: 'hn', label: 'Nou' }, { say: words, fields: later }]);
    asked(seen[0], 'the gardener');
    assert.equal(seen[1].question && seen[1].question.text, 'How much was it?');
    if (['hj', 'Jondal'].includes(later.house_id)) {
      asked(seen[2], words + ' / ' + JSON.stringify(later), /Can Vell/.test(words) ? closedQ : 'Which villa is this for?');
      assert.ok(!state.villa_chosen, words); continue;
    }
    assert.equal(seen[2].fields.house_id, 'hn', words + ' / ' + JSON.stringify(later));
    assert.equal(seen[2].done, true, words); assert.equal(state.villa_chosen, 'hn');
  }
  // a stay moved away from the closed villa's name: once asked, a typed answer with more than a villa's name asks again,
  // and the villa he taps stays
  const cs = ctxOf(true, { bookings: [{ id: 'r1', guest_name: 'Ricci family', house_id: 'hn', arrival: '2027-07-01', departure: '2027-07-08', status: 'confirmed', rent_cents: 4000000, payments: [] }] });
  // (round 7: the model's Nou afterwards is asked, never kept silently; the model leaving the villa out keeps his tap)
  const m = talk(cs, 'update_booking', [{ say: 'Move the Riccis to Jondal, not Can Vell', fields: { booking_id: 'r1', house_id: 'hj' } }, { say: 'Jondal, they want the sea view and the price is 40000', fields: { booking_id: 'r1', house_id: 'hj' } }, { tap: 'hj', label: 'Jondal' }, { say: 'and Nou had a leak', fields: { booking_id: 'r1', house_id: 'hn' } }]);
  asked(m.seen[0], 'the move'); asked(m.seen[1], 'the move, typed with more words', 'Which villa is this for?');
  assert.equal(m.seen[2].fields.house_id, 'hj'); asked(m.seen[3], 'the model gives Nou', 'Which villa is this for?');
  const m2 = talk(cs, 'update_booking', [{ say: 'Move the Riccis to Jondal, not Can Vell', fields: { booking_id: 'r1', house_id: 'hj' } }, { tap: 'hj', label: 'Jondal' }, { say: 'and Nou had a leak', fields: { booking_id: 'r1' } }]);
  assert.equal(m2.seen[1].fields.house_id, 'hj'); assert.equal(m2.seen[2].fields.house_id, 'hj');
});

test('from the browser only true and his own villas are taken; a record beside another asks the closed villa first; with no villa closed nothing changes', () => {
  const ctx = ctxOf(true), open = ctxOf(false);
  const W1 = 'Book the Webers at Jondal 10 to 17 July 2027 for 600000 direct';
  const first = finalize({ kind: 'create_booking', fields: bk('hj', 600000), reply: '', summary: '' }, idleState(), ctx, [{ role: 'user', text: W1 }], {});
  assert.equal(first.proposal.question.field, 'rent'); assert.ok(!first.state.shut, 'no closed villa in it: nothing owed');
  const then = (st, c) => finalize({ kind: 'create_booking', fields: bk(null, 60000), reply: '', summary: '' }, st, c || ctx, [{ role: 'user', text: W1 }, { role: 'assistant', text: 'rent?' }, { role: 'user', text: '60000 sorry' }], {}).proposal;
  assert.equal(then(first.state).fields.house_id, 'hj', 'his own villa');
  for (const shut of ['hj', 'hn', 'nope', 1, { id: 'hv' }, ['hv'], 'true']) assert.equal(then(Object.assign({}, first.state, { shut })).fields.house_id, 'hj', 'shut ' + JSON.stringify(shut) + ' is not taken');
  asked(then(Object.assign({}, first.state, { shut: true })), 'shut true', 'Which villa is this for?');
  asked(then(Object.assign({}, first.state, { shut: 'hv' })), 'shut Can Vell');
  for (const villa_chosen of ['hv', 'zz', 7, { id: 'hn' }]) assert.equal(then(Object.assign({}, first.state, { villa_chosen })).fields.house_id, 'hj', 'villa_chosen ' + JSON.stringify(villa_chosen) + ' is not taken');
  // a record beside another in a typed message (opts.side): the closed villa's question first, its total after (round 5
  // asked the total, which a record beside another is not asked, and it became a card with no villa)
  const side = finalize({ kind: 'create_expense', fields: exp('hv', 650000), reply: '', summary: '' }, idleState(), ctx, [{ role: 'user', text: 'Paid the Jondal pool man 200 and the Can Vell builder 650000 by transfer today' }], { side: true });
  asked(side.proposal, 'beside another'); assert.equal(side.state.shut, 'hv');
  // every villa open: the same as live, also with the flags in the state
  for (const [what, kind, w1, f1, w2, f2] of POSTPONED) {
    const a = talk(open, kind, [{ say: w1, fields: f1 }, { say: w2, fields: f2 }]).seen[1];
    const s0 = finalize({ kind, fields: f1, reply: '', summary: '' }, idleState(), open, [{ role: 'user', text: w1 }], {}).state;
    assert.ok(!s0.shut && !s0.villa_chosen, what);
    const b = finalize({ kind, fields: f2, reply: '', summary: '' }, Object.assign({}, s0, { shut: true, villa_chosen: 'hn' }), open, [{ role: 'user', text: w1 }, { role: 'assistant', text: '?' }, { role: 'user', text: w2 }], {}).proposal;
    assert.equal(b.fields.house_id || null, a.fields.house_id || null, what + ': the flags change nothing with every villa open');
    assert.equal(b.question ? b.question.text : null, a.question ? a.question.text : null, what);
  }
  assert.equal(talk(open, 'create_booking', [{ say: BOOK, fields: bk('hv', 600000) }, { say: '60000 of course, and not Jondal', fields: bk(null, 60000) }]).seen[1].fields.house_id, 'hj', 'live: the latest villa named');
  const sideOpen = finalize({ kind: 'create_expense', fields: exp('hv', 650000), reply: '', summary: '' }, idleState(), open, [{ role: 'user', text: 'Paid the Jondal pool man 200 and the Can Vell builder 650000 by transfer today' }], { side: true });
  assert.equal(sideOpen.proposal.question.field, 'amount', 'live: the total');
});
