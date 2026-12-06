// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 8, in the assistant in use on live
// (site/assistant-core.js, the same file in the Worker). Round 7 started a new record fresh (the closed villa's question
// still owed, state.shut, and the open villa he tapped, state.villa_chosen, dropped) whenever the model wrote another
// payee, guest or title than the draft's and did not say it revises the draft. Checker B of round 7 found that this reads
// the SAME record as a new one when the model only names the payee or guest more precisely in his reply to the record's
// own open question, and the villa his words named in passing was then written with no question:
//   "Paid the Can Vell builder 650000 by transfer today" -> "What is the total?" -> "No 65000, it was Toni, he is cheaper
//   than the Jondal builder" (the model: vendor Toni): an expense card on Jondal;
//   tap Nou -> "How much was it?" -> "300, it was Pedro, not the Jondal guy" (vendor Pedro): the card moved to Jondal;
//   Spanish "jardinero" written "Gardener" by the model: the same; the Webers' rent answered "it is the Wagners, they pay
//   the same as the Joneses at Jondal": a booking card on Jondal.
// Round 8:
//   * a reply that answers the record's own open question (it fills the field asked) is the same record, whatever payee,
//     guest or title the model now writes, unless the model says revises_draft false or his own words start another
//     record ("also", "as well", "another", "aussi", "un autre", "también", "otro", "auch", "noch 200", "ook", "nog een",
//     a word of his message, not inside a name): the owed question is still asked, his tapped villa stays;
//   * when the readings still disagree on the villa (another name and nothing that settles it; or a new record that gets
//     a villa from his words alone, which neither the same record nor the model gives it), "Which villa is this for?" is
//     asked, never a villa from a passing mention in his words;
//   * round 7's own cases keep working (tests/villa-closed-r7-core.test.mjs), and with no villa closed nothing changes.
// The rows with a closed villa fail on round 7 (wip/round5/villa7.patch) and pass after the change; the rows with every
// villa open give what live gives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const core = await site('assistant-core.js');
const { buildContext, finalize, idleState, applyAnswer } = core;
const TODAY = '2026-12-05';
const villas = closed => [Object.assign({ id: 'hv', name: 'Can Vell', short_name: 'Vell' }, closed ? { closed: true } : {}), { id: 'hn', name: 'Can Vell Nou', short_name: 'Nou' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }];
const ctxOf = (closed, extra) => buildContext(Object.assign({ today: TODAY, language: 'English', activeHouse: null, houses: villas(closed), agencies: [], bookings: [], expenses: [], tasks: [], facts: [], guests: [] }, extra || {}), []);
const closedQ = 'Can Vell is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?';
const plainQ = 'Which villa is this for?';
const ex = (h, vendor, amount, more) => { const f = Object.assign({ house_id: h, vendor, category: 'repairs', method: 'transfer', date: TODAY }, amount == null ? {} : { amount }, more || {}); if (h === undefined) delete f.house_id; return f; };
const bk = (h, guest, rent, more) => { const f = Object.assign({ house_id: h, guest_name: guest, arrival: '2027-07-10', departure: '2027-07-17', rent, agency_name: null, source_channel: 'direct', friend: false }, more || {}); if (h === undefined) delete f.house_id; return f; };
// a conversation as the Worker carries it: { say, kind, fields, revises_draft } goes to the model (finalize), { tap }
// answers the open question as a tap does (applyAnswer, then finalize)
function talk(ctx, turns) {
  let state = idleState(); const thread = [], seen = [];
  for (const t of turns) {
    let f;
    if (t.tap != null) {
      thread.push({ role: 'user', text: { hn: 'Nou', hj: 'Jondal' }[t.tap] || String(t.tap) });
      const ap = applyAnswer(state, state.field, t.tap, ctx);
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
const BUILDER = { say: 'Paid the Can Vell builder 650000 by transfer today', kind: 'create_expense', fields: ex('hv', 'Builder', 650000) };
const TONI = 'No 65000, it was Toni, he is cheaper than the Jondal builder';
const GARDENER = { say: 'Paid the Can Vell gardener by transfer today', kind: 'create_expense', fields: ex('hv', 'Gardener', null, { category: 'garden' }) };
const PEDRO = '300, it was Pedro, not the Jondal guy';
const WEBERS = { say: 'Book the Webers at Can Vell 10 to 17 July 2027 for 600000 direct', kind: 'create_booking', fields: bk('hv', 'Webers', 600000) };
const WAGNERS = 'Sorry, 60000, and it is the Wagners, they pay the same as the Joneses at Jondal';

test('his answer to the total or the rent asked first is the same record, whatever payee or guest the model now writes: the closed villa is still asked, then his tap decides (checker B of round 7)', () => {
  const ctx = ctxOf(true);
  for (const [what, fields, flag] of [['Toni, house null', ex(null, 'Toni', 65000), {}], ['Toni, house Jondal', ex('hj', 'Toni', 65000), {}], ['Toni, only payee and total', { vendor: 'Toni', amount: 65000 }, {}],
    ['Constructor', ex(null, 'Constructor', 65000), {}], ['Toni, revises_draft true', ex(null, 'Toni', 65000), { revises_draft: true }]]) {
    const { seen, state } = talk(ctx, [BUILDER, Object.assign({ say: TONI, kind: 'create_expense', fields }, flag), { tap: 'hn' }]);
    assert.equal(seen[0].question.text, '650,000 € for one invoice does not look right. What is the total?');
    asked(seen[1], what, closedQ); assert.equal(seen[1].fields.amount, 65000, what);
    assert.equal(seen[2].fields.house_id, 'hn', what + ': his tap'); assert.equal(seen[2].done, true, what);
    assert.equal(state.villa_chosen, 'hn');
  }
  // the model says it is a new record (revises_draft false) and gives no villa: the villa would come from his words
  // alone ("the Jondal builder"), which neither the same record nor the model gives: asked. Round 10: Can Vell's closed
  // question is still owed for this record (his answer to the total), so that question is the one asked (the text
  // changed from the plain "Which villa is this for?"; still a question, no card)
  const nf = talk(ctx, [BUILDER, { say: TONI, kind: 'create_expense', revises_draft: false, fields: ex(null, 'Toni', 65000) }]);
  asked(nf.seen[1], 'Toni, revises_draft false', closedQ);
  assert.equal(nf.seen[1].reply, closedQ);
  // Spanish, the model writes the payee in English
  const es = talk(ctx, [{ say: 'Pagué al jardinero de Can Vell 650000 por transferencia hoy', kind: 'create_expense', fields: ex('hv', 'Jardinero', 650000, { category: 'garden' }) },
    { say: 'No, 650, es más barato que el de Jondal', kind: 'create_expense', fields: ex(null, 'Gardener', 650, { category: 'garden' }) }]);
  asked(es.seen[1], 'jardinero -> Gardener', closedQ);
  // the stay: the Wagners for the Webers
  for (const [what, fields] of [['Wagners, house null', bk(null, 'Wagners', 60000)], ['Wagners, house Jondal', bk('hj', 'Wagners', 60000)], ['Wagners, house left out', bk(undefined, 'Wagners', 60000)]]) {
    const { seen } = talk(ctx, [WEBERS, { say: WAGNERS, kind: 'create_booking', fields }, { tap: 'hn' }]);
    assert.equal(seen[0].question.text, '600,000 € for one stay does not look right. What is the rent?');
    asked(seen[1], what, closedQ);
    assert.equal(seen[2].fields.house_id, 'hn', what); assert.equal(seen[2].fields.guest_name, 'Wagners'); assert.equal(seen[2].fields.rent, 60000);
  }
});

test('after his tap of Nou, his answer to "How much was it?" that renames the payee keeps Nou; another villa from the model is asked (checker B of round 7)', () => {
  const ctx = ctxOf(true);
  for (const [what, fields, keeps] of [['Pedro, house Nou', ex('hn', 'Pedro', 300), true], ['Pedro, house null', ex(null, 'Pedro', 300), true], ['Pedro, house left out', ex(undefined, 'Pedro', 300), true],
    ['only payee and amount', { vendor: 'Pedro', amount: 300 }, true], ['Pedro, house Jondal', ex('hj', 'Pedro', 300), false]]) {
    const { seen, state } = talk(ctx, [GARDENER, { tap: 'hn' }, { say: PEDRO, kind: 'create_expense', fields, reply: 'Done, 300 at Jondal.' }]);
    asked(seen[0], what, closedQ);
    assert.equal(seen[1].question && seen[1].question.text, 'How much was it?');
    if (!keeps) { asked(seen[2], what, plainQ); assert.equal(seen[2].reply, plainQ, what + ': the model\'s reply is dropped'); continue; }
    assert.equal(seen[2].fields.house_id, 'hn', what + ': his tap stays'); assert.equal(seen[2].done, true, what); assert.equal(seen[2].fields.vendor, 'Pedro');
    assert.equal(state.villa_chosen, 'hn', what);
  }
  // Spanish: the model translates the payee between turns
  const es = talk(ctx, [{ say: 'Pagué al jardinero de Can Vell por transferencia hoy', kind: 'create_expense', fields: ex('hv', 'Jardinero', null, { category: 'garden' }) }, { tap: 'hn' },
    { say: '300, no el de Jondal', kind: 'create_expense', fields: ex(null, 'Gardener', 300, { category: 'garden' }) }]);
  assert.equal(es.seen[2].fields.house_id, 'hn', 'jardinero -> Gardener keeps Nou'); assert.equal(es.seen[2].done, true);
  // the job: his answer to "When should it be done?" retitles it
  const job = talk(ctx, [{ say: 'Remind me to get the Can Vell pool pump fixed', kind: 'create_task', fields: { house_id: 'hv', title: 'Fix the pool pump' } }, { tap: 'hn' },
    { say: 'Friday, and it is the heater, not the pump, same problem as Jondal', kind: 'create_task', fields: { house_id: null, title: 'Fix the heater', due: '2026-12-11' } }]);
  assert.equal(job.seen[2].fields.house_id, 'hn'); assert.equal(job.seen[2].question && job.seen[2].question.text, 'Who should do it?');
});

test('another payee or guest and nothing that settles it: when the two readings disagree on the villa, "Which villa is this for?"; when they agree, his villa', () => {
  const ctx = ctxOf(true);
  // the card waiting on Nou: "paying guests, it is the Wagners actually, same as the Joneses at Jondal", no flag
  const c2 = talk(ctx, [{ say: 'Book the Webers at Can Vell 10 to 17 July 2027 for 60000, direct', kind: 'create_booking', fields: bk('hv', 'Webers', 60000, { friend: null }) }, { tap: 'hn' },
    { say: 'paying guests, it is the Wagners actually, same as the Joneses at Jondal', kind: 'create_booking', fields: bk(null, 'Wagners', 60000), reply: 'The Wagners at Jondal.' }]);
  assert.equal(c2.seen[1].fields.house_id, 'hn'); assert.equal(c2.seen[1].done, true);
  asked(c2.seen[2], 'the Wagners on the card', plainQ); assert.equal(c2.seen[2].reply, plainQ);
  assert.equal(c2.state.closed_asked, 'hv', 'the closed villa he was asked about stays remembered');
  // marked as a change of the card (revises_draft true): his tap stays
  const c2t = talk(ctx, [{ say: 'Book the Webers at Can Vell 10 to 17 July 2027 for 60000, direct', kind: 'create_booking', fields: bk('hv', 'Webers', 60000, { friend: null }) }, { tap: 'hn' },
    { say: 'paying guests, it is the Wagners actually, same as the Joneses at Jondal', kind: 'create_booking', revises_draft: true, fields: bk(null, 'Wagners', 60000) }]);
  assert.equal(c2t.seen[2].fields.house_id, 'hn'); assert.equal(c2t.seen[2].fields.guest_name, 'Wagners');
  // "How much was it?" open, his reply gives no amount but another payee
  const p1 = talk(ctx, [GARDENER, { tap: 'hn' }, { say: 'It was Pedro, not the Jondal guy', kind: 'create_expense', fields: ex(null, 'Pedro') }]);
  asked(p1.seen[2], 'Pedro, no amount', plainQ);
  // the closed villa's question itself open, his reply renames the payee (check of round 7, B, part 2)
  for (const [words, fields] of [['not Jondal, it was Pedro', ex(null, 'Pedro', 300)], ['Pedro did it, the one who also does Jondal', ex(null, 'Pedro', 300)], ['the other one, not Jondal; Pedro', ex('hn', 'Pedro', 300)]]) {
    const { seen } = talk(ctx, [{ say: 'Paid the Can Vell gardener 300 by transfer today', kind: 'create_expense', fields: ex('hv', 'Gardener', 300) }, { say: words, kind: 'create_expense', fields }]);
    asked(seen[0], words, closedQ); asked(seen[1], words, plainQ);
  }
  // the closed villa's question open, the model retitles the job or spells the payee another way, his words name Jondal
  const job = talk(ctx, [{ say: 'Remind me to get the Can Vell pool pump fixed', kind: 'create_task', fields: { house_id: 'hv', title: 'Fix the pool pump' } },
    { say: 'the Jondal plumber should do it, call him by Friday', kind: 'create_task', fields: { house_id: null, title: 'Call the plumber', due: '2026-12-11' } }]);
  asked(job.seen[1], 'the job retitled', plainQ);
  const typo = talk(ctx, [{ say: 'Paid the Can Vell gardner 300 by transfer today', kind: 'create_expense', fields: ex('hv', 'Gardner', 300) }, { say: 'gardener, sorry, the one from Jondal', kind: 'create_expense', fields: ex(null, 'Gardener', 300) }]);
  asked(typo.seen[1], 'the payee spelt another way', plainQ);
  // the two readings agree (his words name no other villa): his tap stays, no question
  const p2 = talk(ctx, [GARDENER, { tap: 'hn' }, { say: 'It was Pedro', kind: 'create_expense', fields: ex(null, 'Pedro') }, { say: PEDRO, kind: 'create_expense', fields: ex(null, 'Pedro', 300) }]);
  assert.equal(p2.seen[2].fields.house_id, 'hn'); assert.ok(!p2.seen[2].question || p2.seen[2].question.field !== 'house_id', JSON.stringify(p2.seen[2].question));
  assert.equal(p2.seen[3].fields.house_id, 'hn', 'and it stays his villa on the next turn'); assert.equal(p2.state.villa_chosen, 'hn'); assert.equal(p2.state.closed_asked, 'hv');
  // with no villa closed every answer is the model's villa or the villa of his words, as on live
  {
    const ctx = ctxOf(false);
    const a = talk(ctx, [BUILDER, { say: TONI, kind: 'create_expense', fields: ex(null, 'Toni', 65000) }]);
    assert.equal(a.seen[1].fields.house_id, 'hj', 'live: the latest villa he named');
    const a2 = talk(ctx, [BUILDER, { say: TONI, kind: 'create_expense', revises_draft: false, fields: ex(null, 'Toni', 65000) }]);
    assert.equal(a2.seen[1].fields.house_id, 'hj');
    const b = talk(ctx, [GARDENER, { say: PEDRO, kind: 'create_expense', fields: ex('hv', 'Pedro', 300) }]);
    assert.equal(b.seen[1].fields.house_id, 'hj');
    const c = talk(ctx, [WEBERS, { say: WAGNERS, kind: 'create_booking', fields: bk(null, 'Wagners', 60000) }]);
    assert.equal(c.seen[1].fields.house_id, 'hj');
    const d = talk(ctx, [GARDENER, { say: 'Also paid the pool man 200 by transfer', kind: 'create_expense', fields: ex(null, 'Pool man', 200) }]);
    assert.equal(d.seen[1].fields.house_id, 'hv', 'live: the villa of the conversation');
  }
});

test('his own words that start another record: a word of his message, not inside a name; a new record his words alone put in a villa the model does not give is asked', () => {
  const { startsAnother } = core;
  const ctx = ctxOf(true, { bookings: [{ id: 'b1', guest_name: 'Otro family', house_id: 'hn', arrival: '2027-07-01', departure: '2027-07-08', status: 'confirmed', rent_cents: 4000000, payments: [] }] });
  for (const s of ['Also paid the Jondal pool man 200 by transfer', 'The Jondal pool man got 200 by transfer as well', 'and also the pool man, 200', 'Another 200 for the pool man', 'Plus the pool man, 200',
    '300. Plus the pool man 200', "J'ai aussi payé le pisciniste 200", 'Un autre paiement de 200 au pisciniste', 'Une autre facture, 200', 'También pagué al piscinero 200', 'Además, el piscinero 200', 'Otro pago de 200 al piscinero',
    'Ich habe auch den Poolmann bezahlt, 200', 'Noch 200 an den Poolmann', 'Noch ein Auftrag für Jondal', 'Ik heb ook de poolman betaald, 200', 'Nog een betaling van 200', 'nog 200 voor de poolman', 'Paid the pool man également'])
    assert.equal(startsAnother(s, ctx, []), true, s);
  for (const s of ['300, it was Pedro, not the Jondal guy', 'No 65000, it was Toni, he is cheaper than the Jondal builder', '65000 plus IVA', '65000, plus IVA', 'Plus 200', '300, il est plus cher que celui de Jondal',
    '300, no el otro de Jondal', 'la otra, la de Jondal', 'Er ist noch billiger als der von Jondal', 'Nog niet betaald, 300', 'Nou as well as Jondal', "300, c'est l'autre", 'the Otro family paid 300',
    'Nogales did the garden, 300', 'Ookami Pools, 300', 'Paid Plus Pools 300']) assert.equal(startsAnother(s, ctx, ['Plus Pools']), false, s);
  // "also" in his words, the model puts the new record in no villa or in his: asked (a word of his can be wrong)
  const closed = ctxOf(true);
  for (const [words, fields] of [['300, it was Pedro, he also does Jondal', ex(null, 'Pedro', 300)], ['300, it was Pedro, he also does Jondal', ex('hn', 'Pedro', 300)], ['Also paid the Jondal pool man 200 by transfer', ex(null, 'Pool man', 200)]]) {
    const { seen } = talk(closed, [GARDENER, { tap: 'hn' }, { say: words, kind: 'create_expense', fields }]);
    asked(seen[2], words + ' ' + JSON.stringify(fields.house_id), plainQ);
  }
  // the model says it is a new record and puts it on Jondal, his words name no villa and the conversation's last villa is
  // his tap of Nou: asked (round 7 put it on Nou against the model's Jondal)
  const nj = talk(closed, [GARDENER, { tap: 'hn' }, { say: 'Also paid the pool man 200 by transfer', kind: 'create_expense', revises_draft: false, fields: ex('hj', 'Pool man', 200) }]);
  asked(nj.seen[2], 'the pool man, model Jondal', plainQ);
  // the model puts it in the villa his words give and says it is a new record: the new record goes there (round 7, as on
  // live). Round 10: with revises_draft left out the model has not said it is a new record, and no word list decides the
  // villa, so the row with the flag left out changed from the Jondal card to "Which villa is this for?"; his tap decides
  const pool = talk(closed, [GARDENER, { tap: 'hn' }, { say: 'Also paid the Jondal pool man 200 by transfer', kind: 'create_expense', revises_draft: false, fields: ex('hj', 'Pool man', 200) }]);
  assert.equal(pool.seen[2].fields.house_id, 'hj'); assert.equal(pool.seen[2].done, true);
  const poolNf = talk(closed, [GARDENER, { tap: 'hn' }, { say: 'Also paid the Jondal pool man 200 by transfer', kind: 'create_expense', fields: ex('hj', 'Pool man', 200) }, { tap: 'hj' }]);
  asked(poolNf.seen[2], 'the pool man, flag left out (round 10)', plainQ);
  assert.equal(poolNf.seen[3].fields.house_id, 'hj'); assert.equal(poolNf.seen[3].fields.vendor, 'Pool man'); assert.equal(poolNf.seen[3].done, true);
});
