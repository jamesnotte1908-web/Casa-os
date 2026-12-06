// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 11, in the assistant in use on live
// (site/assistant-core.js, the same file in the Worker). Checks of round 10, A and B (both blocking, the same problem):
// a typed answer to "Which villa is this for?" with a bare no between two villa names ("Nou no it's Jondal", "Jondal nope
// Nou", "Nou nein Jondal", "Jondal no Nou", "Nou no the Jondal one", "Nou no para Jondal") took one villa, the one after
// or before the no, while what he turned away from is not clear ("Jondal, no, Nou" takes Jondal back; "Jondal no Nou"
// can mean "Jondal, not Nou").
// Round 11 (rule 2: ask, never guess): a bare no (no, non, nee, nein, nope) between two villa names asks again, whatever
// the commas, and in a message each villa he names counts as named (asked, never the model's pick of one). The not-words
// ("Nou not Jondal", "not Jondal, Nou", "nicht Nou, sondern Jondal") and a no that starts his answer before any villa
// ("no, Nou", "No. Nou") still answer it. With no villa closed nothing changes. Each test fails on round 10
// (wip/round5/villa10.patch) and passes after the change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const core = await site('assistant-core.js');
const { buildContext, finalize, idleState, applyAnswer, interpret } = core;
const TODAY = '2026-12-06';
const villas = closed => [Object.assign({ id: 'hv', name: 'Can Vell', short_name: 'Vell' }, closed ? { closed: true } : {}), { id: 'hn', name: 'Can Vell Nou', short_name: 'Nou' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }];
const ctxOf = closed => buildContext({ today: TODAY, language: 'English', activeHouse: null, houses: villas(closed), agencies: [], bookings: [], expenses: [], tasks: [], facts: [], guests: [] }, []);
const closedQ = 'Can Vell is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?';
const plainQ = 'Which villa is this for?';
const ex = (h, vendor, amount, more) => { const f = Object.assign({ house_id: h, vendor, category: 'repairs', method: 'transfer', date: TODAY }, amount == null ? {} : { amount }, more || {}); if (h === undefined) delete f.house_id; return f; };
const bk = (h, guest, rent, more) => { const f = Object.assign({ house_id: h, guest_name: guest, arrival: '2027-07-10', departure: '2027-07-17', rent, agency_name: null, source_channel: 'direct', friend: false }, more || {}); if (h === undefined) delete f.house_id; return f; };
// a conversation as the Worker carries it: { say, kind, fields, revises_draft } goes to the model (finalize), { tap }
// answers the open question as a tap does, { typed } as a typed answer does (interpret, applyAnswer, then finalize)
function talk(ctx, turns) {
  let state = idleState(); const thread = [], seen = [];
  for (const t of turns) {
    let f;
    if (t.tap != null || t.typed != null) {
      thread.push({ role: 'user', text: t.typed != null ? t.typed : { hn: 'Nou', hj: 'Jondal' }[t.tap] });
      let field = state.field, value = t.tap;
      if (t.typed != null) { const i = interpret(state, t.typed, null, ctx); assert.equal(i && i.intent, 'answer', t.typed + ': ' + JSON.stringify(i)); field = i.field; value = i.value; }
      const ap = applyAnswer(state, field, value, ctx);
      f = ap.ask ? { proposal: { done: false, question: ap.ask, fields: ap.state.draft, reply: ap.ask.text }, state: Object.assign({}, ap.state, { field: ap.ask.field }) } : finalize({ kind: ap.state.kind, reply: '', fields: {} }, ap.state, ctx, thread, {});
    } else {
      thread.push({ role: 'user', text: t.say });
      const parsed = { kind: t.kind, fields: t.fields, reply: t.reply || '', summary: t.summary || '' };
      if ('revises_draft' in t) parsed.revises_draft = t.revises_draft;
      f = finalize(parsed, state, ctx, thread.slice(), {});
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
const card = (p, what, h) => { assert.equal(p.fields.house_id, h, what + ': ' + JSON.stringify(p.question)); assert.ok(!p.question || p.question.field !== 'house_id', what + ': ' + JSON.stringify(p.question)); };
// never the model's Jondal: asked, or his tap kept
const notJondal = (p, what) => { assert.notEqual(p.fields.house_id, 'hj', what + ': written on Jondal with no question'); if (p.fields.house_id) card(p, what, 'hn'); else asked(p, what, plainQ); };
const FLAGS = [['flag left out', {}], ['revises_draft false', { revises_draft: false }], ['revises_draft true', { revises_draft: true }]];
const GARDENER = { say: 'Paid the Can Vell gardener by transfer today', kind: 'create_expense', fields: ex('hv', 'Gardener', null, { category: 'garden' }) };
const CANVELL = { say: 'Paid the Can Vell gardener 300 by transfer today', kind: 'create_expense', fields: ex('hv', 'Gardener', 300, { category: 'garden' }) };
const PEDRO = { say: '300, it was Pedro, who we also pay at Jondal', kind: 'create_expense', fields: ex('hj', 'Pedro', 300, { category: 'garden' }) };
const BETWEEN = [["Nou no it's Jondal"], ['Jondal nope Nou'], ['Nou nein Jondal'], ['Jondal no Nou'], ['Nou no the Jondal one'], ['Nou no para Jondal'], ['Nou. No, Jondal'], ['Jondal, no, Nou'],
  ['Nou non Jondal'], ['Jondal nee Nou'], ['Can Vell no Nou'], ['Nou no, Jondal']];
const CLEAR = [['no, Nou', 'hn'], ['No. Nou', 'hn'], ['non, Jondal', 'hj'], ['not Jondal, Nou', 'hn'], ['Nou, not Jondal', 'hn'], ['Nou not Jondal', 'hn'], ['Jondal not Nou', 'hj'],
  ['not Nou but Jondal', 'hj'], ['nicht Nou, sondern Jondal', 'hj'], ['not Can Vell, Nou', 'hn'], ['no it is Nou', 'hn'], ['Nou', 'hn'], ['for Jondal please', 'hj']];

test('a bare no between two villa names, typed to "Which villa is this for?", is asked again, then his tap decides; the not-words and a no that starts his answer still answer it (checks of round 10, A and B)', () => {
  const ctx = ctxOf(true);
  for (const [typed] of BETWEEN) for (const h of ['hn', 'hj']) {
    // Can Vell's closed question, then the plain question again, then his tap
    const first = talk(ctx, [CANVELL, { typed }, { tap: h }]);
    asked(first.seen[0], typed, closedQ); asked(first.seen[1], typed + ': asked again', plainQ);
    card(first.seen[2], typed + ': his tap', h); assert.equal(first.seen[2].done, true, typed);
    // the plain question after his tap and another payee, then the same
    const again = talk(ctx, [GARDENER, { tap: 'hn' }, PEDRO, { typed }, { tap: h }]);
    asked(again.seen[2], typed + ' (plain)', plainQ); asked(again.seen[3], typed + ' (plain): asked again', plainQ);
    card(again.seen[4], typed + ' (plain): his tap', h); assert.equal(again.seen[4].fields.vendor, 'Pedro');
  }
  for (const [typed, h] of CLEAR) {
    const first = talk(ctx, [CANVELL, { typed }]);
    asked(first.seen[0], typed, closedQ); card(first.seen[1], typed, h); assert.equal(first.seen[1].done, true, typed);
    const again = talk(ctx, [GARDENER, { tap: 'hn' }, PEDRO, { typed }]);
    asked(again.seen[2], typed + ' (plain)', plainQ); card(again.seen[3], typed + ' (plain)', h); assert.equal(again.seen[3].fields.vendor, 'Pedro');
  }
});

test('a villa his words may mean as the place of a new record, other than the one the card would get, is asked: a bare no between two villa names in a message after his tap names both, whatever villa the model gives or the flag says; one villa named keeps round 10', () => {
  const ctx = ctxOf(true);
  const POOL = { category: 'pool' };
  for (const s of ['Also paid the Jondal pool man 200, no, Nou', 'Also paid the Nou pool man 200, no, Jondal', 'Also paid the Jondal no Nou pool man 200', 'Also paid the Jondal pool man 200. No, Nou',
    'Also paid the Nou pool man 200. No, Jondal', 'The pool man got 200, Jondal no Nou'])
    for (const h of ['hj', 'hn', null]) for (const [fl, flag] of FLAGS) {
      const fields = ex(h, 'Pool man', 200, POOL); if (h === null) delete fields.house_id;
      const t = talk(ctx, [GARDENER, { tap: 'hn' }, Object.assign({ say: s, kind: 'create_expense', fields }, flag), { tap: 'hj' }]);
      asked(t.seen[2], s + ' | model ' + h + ' | ' + fl, plainQ); card(t.seen[3], s + ' | model ' + h + ' | ' + fl + ': his tap', 'hj');
    }
  // his words put the new record in Jondal, the model in Nou, his tap: asked (round 10 made a card on Nou)
  for (const [fl, flag] of FLAGS) asked(talk(ctx, [GARDENER, { tap: 'hn' }, Object.assign({ say: 'Also paid the Jondal pool man 200 by transfer', kind: 'create_expense', fields: ex('hn', 'Pool man', 200, POOL) }, flag)]).seen[2], 'model Nou | ' + fl, plainQ);
  // one villa named, the model saying it is a new record there: its card, as in round 10
  card(talk(ctx, [GARDENER, { tap: 'hn' }, { say: 'Also paid the Jondal pool man 200 by transfer', kind: 'create_expense', revises_draft: false, fields: ex('hj', 'Pool man', 200, POOL) }]).seen[2], 'one villa', 'hj');
  card(talk(ctx, [GARDENER, { tap: 'hn' }, { say: 'Also paid the Nou pool man 200 by transfer', kind: 'create_expense', revises_draft: false, fields: ex('hn', 'Pool man', 200, POOL) }]).seen[2], 'his tap named', 'hn');
  // with every villa open: the model's villa, as on live
  const open = ctxOf(false);
  for (const s of ['Also paid the Jondal pool man 200, no, Nou', 'Jondal no Nou']) for (const [fl, flag] of FLAGS) {
    const p = talk(open, [GARDENER, Object.assign({ say: s, kind: 'create_expense', fields: ex('hj', 'Pool man', 200, POOL) }, flag)]).seen[1];
    assert.equal(p.fields.house_id, 'hj', 'open: ' + s + ' | ' + fl);
  }
});
