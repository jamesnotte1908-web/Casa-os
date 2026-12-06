// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 9, in the assistant in use on live
// (site/assistant-core.js, the same file in the Worker). Round 8 read his reply to the record's own open question as a
// NEW record whenever his words held an also-word anywhere (also, as well, plus, aussi, también, además, auch, ook),
// also when the word only tells more about the same payee or guest; the closed villa's question still owed
// (state.shut) and the villa he tapped (state.villa_chosen) were dropped, and the model's Jondal was written with no
// question (checks of round 8, A and B):
//   "Paid the Can Vell builder 650000 by transfer today" -> "What is the total?" -> "No 65000, he also did the Jondal job"
//   (the model: Builder, 65000, Jondal): an expense card on Jondal;
//   tap Nou -> "How much was it?" -> "300, he does the Jondal garden as well": a card on Jondal against his tap; the
//   same with "también trabaja en Jondal", "il fait aussi Jondal", "er macht auch Jondal", "hij doet ook Jondal";
//   the Webers' rent answered "Sorry, 60000, they also stayed at Jondal last year": a booking on Jondal;
//   with another name too: "No 65000, it was Toni, he also does Jondal", "300, it was Pedro, he also does Jondal".
// Round 9:
//   * his words start another record only when an also-word brings in a record of its own: in a clause with a record
//     verb of his (subject him or nobody: "Also paid the Jondal pool man 200", "J'ai aussi payé le pisciniste"), to start
//     a clause with a payee and a figure ("and also the pool man, 200"), at the end of a clause where someone got a
//     figure ("The Jondal pool man got 200 as well"), or "another / otro / un autre / noch ein / nog een" before a figure
//     or a record noun; never after he / she / they / who;
//   * even then the reply is another record by his words only when the model's draft is another record too (another
//     payee, guest or title); otherwise it is the same record: the owed question is asked, his tap stays;
//   * his answer to the open question with another payee, guest or title and nothing that settles it keeps his tap,
//     unless his words put the record in another villa: then "Which villa is this for?" (check of round 8, B, minor 1:
//     "The Jondal pool man got 200 by transfer" to "How much was it?" after his tap of Nou, the model giving only the
//     payee and the amount, made a card on Nou);
//   * round 7's own cases keep their Jondal card, and with no villa closed nothing changes.
// The tests fail on round 8 (wip/round5/villa8.patch) and on HEAD, and pass after the change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const core = await site('assistant-core.js');
const { buildContext, finalize, idleState, applyAnswer, startsAnother } = core;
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
const card = (p, what, h) => { assert.equal(p.fields.house_id, h, what + ': ' + JSON.stringify(p.question)); assert.ok(!p.question || p.question.field !== 'house_id', what + ': ' + JSON.stringify(p.question)); };
const BUILDER = { say: 'Paid the Can Vell builder 650000 by transfer today', kind: 'create_expense', fields: ex('hv', 'Builder', 650000) };
const GARDENER = { say: 'Paid the Can Vell gardener by transfer today', kind: 'create_expense', fields: ex('hv', 'Gardener', null, { category: 'garden' }) };
const WEBERS = { say: 'Book the Webers at Can Vell 10 to 17 July 2027 for 600000 direct, paying guests', kind: 'create_booking', fields: bk('hv', 'Webers', 600000) };
const TOTAL_Q = '650,000 € for one invoice does not look right. What is the total?';

test('his answer to the total or the rent asked first, with an also-word about the same payee or guest, is the same record: Can Vell is still asked, then his tap decides (checks of round 8)', () => {
  const ctx = ctxOf(true);
  for (const [words, fields] of [['No 65000, he also does Jondal', ex('hj', 'Builder', 65000)], ['No 65000, he also does Jondal', { amount: 65000, house_id: 'hj' }], ['No 65000, he also did the Jondal job', ex('hj', 'Builder', 65000)],
    ['No 65000, the same he charged at Jondal as well', ex('hj', 'Builder', 65000)], ['No 65000, plus he did Jondal last year for the same', ex('hj', 'Builder', 65000)], ['No 65000. Also cheaper than at Jondal', ex('hj', 'Builder', 65000)],
    ['No 65000, he did Jondal as well', ex('hj', 'Builder', 65000)], ['No 65000, he also does Jondal', ex(null, 'Builder', 65000)]]) {
    const what = words + ' ' + JSON.stringify(fields.house_id);
    const { seen, state } = talk(ctx, [BUILDER, { say: words, kind: 'create_expense', fields }, { tap: 'hn' }]);
    assert.equal(seen[0].question.text, TOTAL_Q, what);
    asked(seen[1], what, closedQ); assert.equal(seen[1].fields.amount, 65000, what);
    card(seen[2], what + ', his tap', 'hn'); assert.equal(seen[2].done, true, what); assert.equal(state.villa_chosen, 'hn', what);
  }
  // in his languages
  for (const [first, payee, words] of [['Pagué al constructor de Can Vell 650000 por transferencia hoy', 'Constructor', 'No, 65000, él también trabaja en Jondal'], ["J'ai payé le maçon de Can Vell 650000 par virement aujourd'hui", 'Maçon', 'Non, 65000, il fait aussi Jondal'],
    ['Habe den Bauarbeiter von Can Vell 650000 per Überweisung heute bezahlt', 'Bauarbeiter', 'Nein, 65000, er macht auch Jondal'], ['Betaalde de bouwer van Can Vell 650000 per overschrijving vandaag', 'Bouwer', 'Nee, 65000, hij doet ook Jondal']]) {
    const { seen } = talk(ctx, [{ say: first, kind: 'create_expense', fields: ex('hv', payee, 650000) }, { say: words, kind: 'create_expense', fields: ex('hj', payee, 65000) }]);
    asked(seen[1], words, closedQ);
  }
  // the stay: the same family
  for (const words of ['Sorry, 60000, they also stayed at Jondal last year', 'Sorry, 60000, the Joneses also pay that at Jondal']) {
    const { seen } = talk(ctx, [WEBERS, { say: words, kind: 'create_booking', fields: bk('hj', 'Webers', 60000) }, { tap: 'hn' }]);
    assert.equal(seen[0].question.text, '600,000 € for one stay does not look right. What is the rent?');
    asked(seen[1], words, closedQ);
    card(seen[2], words, 'hn'); assert.equal(seen[2].fields.guest_name, 'Webers'); assert.equal(seen[2].fields.rent, 60000);
  }
  // controls: a new record typed while the total is owed still goes where the model and his words put it (round 7), when
  // the model says it is a new record (revises_draft false). Round 10: with the flag left out it may be his answer to the
  // total, so Can Vell's question, still owed, is asked (changed from the Jondal card); his tap decides
  const pool = talk(ctx, [BUILDER, { say: 'Also paid the Jondal pool man 200 by transfer', kind: 'create_expense', revises_draft: false, fields: ex('hj', 'Pool man', 200, { category: 'pool' }) }]);
  card(pool.seen[1], 'the pool man while the total is owed', 'hj'); assert.equal(pool.seen[1].fields.vendor, 'Pool man'); assert.equal(pool.seen[1].done, true);
  const poolNf = talk(ctx, [BUILDER, { say: 'Also paid the Jondal pool man 200 by transfer', kind: 'create_expense', fields: ex('hj', 'Pool man', 200, { category: 'pool' }) }, { tap: 'hj' }]);
  asked(poolNf.seen[1], 'the pool man while the total is owed, flag left out (round 10)', closedQ);
  card(poolNf.seen[2], 'his tap', 'hj'); assert.equal(poolNf.seen[2].fields.vendor, 'Pool man'); assert.equal(poolNf.seen[2].done, true);
  // with no villa closed: the model's villa, as on live
  const open = ctxOf(false);
  for (const words of ['No 65000, he also does Jondal', 'No 65000, he also did the Jondal job']) {
    const { seen } = talk(open, [BUILDER, { say: words, kind: 'create_expense', fields: ex('hj', 'Builder', 65000) }]);
    card(seen[1], 'live: ' + words, 'hj'); assert.equal(seen[1].done, true);
  }
});

test('after his tap of Nou, "300, he also does Jondal" and the like to "How much was it?" keep his tap; Jondal from the model is asked, never written (checks of round 8)', () => {
  const ctx = ctxOf(true);
  for (const words of ['300, he also does Jondal', '300, he does the Jondal garden as well', '300, he also cuts the hedges at Jondal', '300, il fait aussi Jondal', '300, er macht auch Jondal', '300, hij doet ook Jondal', '300, plus he does Jondal too'])
    for (const [tag, fields, keeps] of [['model Jondal', ex('hj', 'Gardener', 300, { category: 'garden' }), false], ['model Nou', ex('hn', 'Gardener', 300, { category: 'garden' }), true], ['model no villa', ex(null, 'Gardener', 300, { category: 'garden' }), true], ['only the amount', { amount: 300 }, true]]) {
      const what = words + ' | ' + tag;
      const { seen, state } = talk(ctx, [GARDENER, { tap: 'hn' }, { say: words, kind: 'create_expense', fields, reply: 'Done, 300 at Jondal.' }]);
      asked(seen[0], what, closedQ); assert.equal(seen[1].question && seen[1].question.text, 'How much was it?', what);
      if (!keeps) { asked(seen[2], what, plainQ); assert.equal(seen[2].reply, plainQ, what + ': the model\'s reply is dropped'); continue; }
      card(seen[2], what, 'hn'); assert.equal(seen[2].done, true, what); assert.equal(state.villa_chosen, 'hn', what);
    }
  // Spanish, the model keeping "Jardinero"
  for (const words of ['300, también trabaja en Jondal', '300, también hace Jondal']) {
    const es = talk(ctx, [{ say: 'Pagué al jardinero de Can Vell por transferencia hoy', kind: 'create_expense', fields: ex('hv', 'Jardinero', null, { category: 'garden' }) }, { tap: 'hn' },
      { say: words, kind: 'create_expense', fields: ex('hj', 'Jardinero', 300, { category: 'garden' }) }, { tap: 'hn' }]);
    asked(es.seen[2], words, plainQ); card(es.seen[3], words + ', tapped again', 'hn'); assert.equal(es.seen[3].done, true);
  }
  // round 7's own cases: a new record after his tap keeps its Jondal card when the model says it is a new record
  // (revises_draft false). Round 10: with the flag left out the record may still be the Nou one and no word list decides
  // the villa, so those rows changed from the Jondal card to "Which villa is this for?"; his tap of Jondal gives the card
  for (const [what, turn] of [['Also paid, revises_draft false', { say: 'Also paid the Jondal pool man 200 by transfer', revises_draft: false, fields: ex('hj', 'Pool man', 200, { category: 'pool' }) }],
    ['got 200 as well, revises_draft false', { say: 'The Jondal pool man got 200 by transfer as well', revises_draft: false, fields: ex('hj', 'Pool man', 200, { category: 'pool' }) }]]) {
    const { seen } = talk(ctx, [GARDENER, { tap: 'hn' }, Object.assign({ kind: 'create_expense' }, turn)]);
    card(seen[2], what, 'hj'); assert.equal(seen[2].fields.vendor, 'Pool man'); assert.equal(seen[2].done, true, what);
  }
  for (const [what, turn] of [['Also paid, flag left out', { say: 'Also paid the Jondal pool man 200 by transfer', fields: ex('hj', 'Pool man', 200, { category: 'pool' }) }],
    ['got 200 as well, flag left out', { say: 'The Jondal pool man got 200 by transfer as well', fields: ex('hj', 'Pool man', 200, { category: 'pool' }) }]]) {
    const { seen } = talk(ctx, [GARDENER, { tap: 'hn' }, Object.assign({ kind: 'create_expense' }, turn), { tap: 'hj' }]);
    asked(seen[2], what + ' (round 10)', plainQ);
    card(seen[3], what + ', his tap', 'hj'); assert.equal(seen[3].fields.vendor, 'Pool man'); assert.equal(seen[3].done, true, what);
  }
  for (const flag of [{ revises_draft: false }, {}]) {
    const fr = talk(ctx, [{ say: "J'ai payé le jardinier de Can Vell par virement aujourd'hui", kind: 'create_expense', fields: ex('hv', 'Jardinier', null, { category: 'garden' }) }, { tap: 'hn' },
      Object.assign({ say: "J'ai aussi payé le pisciniste de Jondal 200", kind: 'create_expense', fields: ex('hj', 'Pisciniste', 200, { category: 'pool' }) }, flag)]);
    if ('revises_draft' in flag) { card(fr.seen[2], 'J\'ai aussi payé le pisciniste', 'hj'); assert.equal(fr.seen[2].done, true); }
    else asked(fr.seen[2], 'J\'ai aussi payé le pisciniste, flag left out (round 10)', plainQ);
  }
  const job = talk(ctx, [{ say: 'Remind me to get the Can Vell pool pump fixed', kind: 'create_task', fields: { house_id: 'hv', title: 'Fix the pool pump' } }, { tap: 'hn' },
    { say: 'And a job for Jondal: repaint the gate by Friday', kind: 'create_task', revises_draft: false, fields: { house_id: 'hj', title: 'Repaint the gate', due: '2026-12-11' } }]);
  card(job.seen[2], 'the job', 'hj');
  for (const flag of [{ revises_draft: false }, {}]) {
    const smiths = talk(ctx, [{ say: 'Book the Webers at Can Vell 10 to 17 July 2027, direct', kind: 'create_booking', fields: bk('hv', 'Webers', undefined, { friend: null }) }, { tap: 'hn' },
      Object.assign({ say: 'Also book the Smiths at Jondal 1 to 8 August 2027 for 50000, direct, paying guests', kind: 'create_booking', fields: bk('hj', 'Smiths', 50000, { arrival: '2027-08-01', departure: '2027-08-08' }) }, flag)]);
    if ('revises_draft' in flag) { card(smiths.seen[2], 'the Smiths ' + JSON.stringify(flag), 'hj'); assert.equal(smiths.seen[2].fields.guest_name, 'Smiths'); }
    else asked(smiths.seen[2], 'the Smiths, flag left out (round 10)', plainQ);
  }
});

test('another name and an also-word about that person: still the same record; the owed question is asked, another villa than his tap is asked, his tap then decides (checks of round 8)', () => {
  const ctx = ctxOf(true);
  for (const [words, fields] of [['No 65000, it was Toni, he also does Jondal', ex('hj', 'Toni', 65000)], ['No 65000, it was Toni, he is also cheaper than the Jondal builder', ex('hj', 'Toni', 65000)], ['No 65000, it was Toni, he also does Jondal', { vendor: 'Toni', amount: 65000 }]]) {
    const { seen } = talk(ctx, [BUILDER, { say: words, kind: 'create_expense', fields }, { tap: 'hn' }]);
    asked(seen[1], words, closedQ);
    card(seen[2], words + ', his tap', 'hn'); assert.equal(seen[2].fields.vendor, 'Toni'); assert.equal(seen[2].fields.amount, 65000);
  }
  for (const words of ['Sorry, 60000, it is the Wagners, they also stayed at Jondal', 'Sorry, 60000, it is the Wagners, we also booked them at Jondal last year']) {
    const wag = talk(ctx, [WEBERS, { say: words, kind: 'create_booking', fields: bk('hj', 'Wagners', 60000) }, { tap: 'hn' }]);
    asked(wag.seen[1], words, closedQ); card(wag.seen[2], words + ', his tap', 'hn'); assert.equal(wag.seen[2].fields.guest_name, 'Wagners');
  }
  for (const [words, fields] of [['300, it was Pedro, he also does Jondal', ex('hj', 'Pedro', 300)], ['300, it was Pedro, he does Jondal as well', ex(null, 'Pedro', 300)], ['300, it was Pedro, he also does Jondal', { vendor: 'Pedro', amount: 300 }],
    ['300, era Pedro, también trabaja en Jondal', ex('hj', 'Pedro', 300)], ['300, era Pedro, también trabaja en Jondal', ex(undefined, 'Pedro', 300)], ['300, it was Pedro, we also hired him at Jondal', ex('hj', 'Pedro', 300)]]) {
    const what = words + ' ' + JSON.stringify(fields.house_id);
    const { seen, state } = talk(ctx, [GARDENER, { tap: 'hn' }, { say: words, kind: 'create_expense', fields }, { tap: 'hj' }]);
    asked(seen[2], what, plainQ); assert.equal(state.closed_asked, 'hv', what + ': the closed villa he was asked about stays remembered');
    card(seen[3], what + ', his tap of Jondal', 'hj'); assert.equal(seen[3].fields.vendor, 'Pedro'); assert.equal(seen[3].done, true);
  }
  // with no villa closed: the model's villa, as on live
  const open = ctxOf(false);
  const t = talk(open, [BUILDER, { say: 'No 65000, it was Toni, he also does Jondal', kind: 'create_expense', fields: ex('hj', 'Toni', 65000) }]);
  card(t.seen[1], 'live: Toni', 'hj');
});

test('his answer to "How much was it?" after his tap that names another payee in another villa is asked, not put on his tap; a passing mention keeps his tap (check of round 8, B, minor 1)', () => {
  const ctx = ctxOf(true);
  for (const words of ['The Jondal pool man got 200 by transfer', 'Paid the Jondal pool man 200 by transfer', 'Jondal pool man, 200'])
    for (const [tag, fields] of [['only payee and amount', { vendor: 'Pool man', amount: 200 }], ['model no villa', ex(null, 'Pool man', 200, { category: 'pool' })], ['model Nou', ex('hn', 'Pool man', 200, { category: 'pool' })], ['model Jondal', ex('hj', 'Pool man', 200, { category: 'pool' })]]) {
      const what = words + ' | ' + tag;
      const { seen } = talk(ctx, [GARDENER, { tap: 'hn' }, { say: words, kind: 'create_expense', fields, reply: 'Pool man, 200 at Nou.' }, { tap: 'hj' }]);
      asked(seen[2], what, plainQ); assert.equal(seen[2].reply, plainQ, what + ': the model\'s reply is dropped');
      card(seen[3], what + ', his tap of Jondal', 'hj'); assert.equal(seen[3].fields.vendor, 'Pool man'); assert.equal(seen[3].fields.amount, 200); assert.equal(seen[3].done, true);
    }
  // the villa he names first, before a no, is named ("Jondal not Nou")
  for (const words of ['300, it was Pedro, Jondal not Nou', '300, it was Pedro, Jondal, not Nou']) {
    const { seen } = talk(ctx, [GARDENER, { tap: 'hn' }, { say: words, kind: 'create_expense', fields: { vendor: 'Pedro', amount: 300 } }]);
    asked(seen[2], words, plainQ);
  }
  // his tap of Nou answers it too
  const nou = talk(ctx, [GARDENER, { tap: 'hn' }, { say: 'The Jondal pool man got 200 by transfer', kind: 'create_expense', fields: { vendor: 'Pool man', amount: 200 } }, { tap: 'hn' }]);
  card(nou.seen[3], 'his tap of Nou', 'hn'); assert.equal(nou.state.villa_chosen, 'hn');
  // a villa named in passing (after a no, in a comparison) or the closed villa he was asked about keeps his tap
  for (const [words, fields] of [['300, it was Pedro, not the Jondal guy', ex(null, 'Pedro', 300)], ['300, it was Pedro, same as at Jondal', ex(null, 'Pedro', 300)], ['300, it was Pedro, the Can Vell one', ex(null, 'Pedro', 300)], ['300, it was Pedro', { vendor: 'Pedro', amount: 300 }]]) {
    const { seen, state } = talk(ctx, [GARDENER, { tap: 'hn' }, { say: words, kind: 'create_expense', fields }]);
    card(seen[2], words, 'hn'); assert.equal(seen[2].done, true, words); assert.equal(state.villa_chosen, 'hn', words);
  }
  // with no villa closed: the villa of his words, as on live
  const open = ctxOf(false);
  const o = talk(open, [GARDENER, { say: 'The Jondal pool man got 200 by transfer', kind: 'create_expense', fields: { vendor: 'Pool man', amount: 200 } }]);
  card(o.seen[1], 'live: the Jondal pool man', 'hj');
});

test('his words start another record only when an also-word brings one in; words that tell more about the same person never do', () => {
  const ctx = ctxOf(true, { bookings: [{ id: 'b1', guest_name: 'Jones family', house_id: 'hj', arrival: '2027-07-01', departure: '2027-07-08', status: 'confirmed', rent_cents: 4000000, payments: [] }] });
  for (const s of ['No 65000, he also does Jondal', 'No 65000, he also did the Jondal job', '300, he does the Jondal garden as well', 'Sorry, 60000, they also stayed at Jondal last year', '300, también trabaja en Jondal', '300, también hace Jondal',
    'Non, 65000, il fait aussi Jondal', 'Nein, 65000, er macht auch Jondal', 'Nee, 65000, hij doet ook Jondal', 'No 65000. Also cheaper than at Jondal', 'No 65000, it was Toni, he also does Jondal', '300, it was Pedro, he also does Jondal',
    'it is the Wagners, they also stayed at Jondal', 'No 65000, the same he charged at Jondal as well', 'No 65000, plus he did Jondal last year for the same', 'Sorry, 60000, the Joneses also pay that at Jondal', '300, same as he gets at Jondal as well',
    '300, plus he does Jondal too', 'No, 65000, él también trabaja en Jondal', 'No, 65000, es el mismo que además hace Jondal', 'No 65000, it was Toni, he is also cheaper than the Jondal builder', 'the gardener who also does Jondal',
    'and it was cash, he also does Jondal', 'Paid the pool man who also does Jondal 200', 'he paid the pool man too', 'I think he also paid at Jondal', '300, he did another job at Jondal', 'era Pedro, también trabaja en Jondal y le pagué 300', '300 too much',
    '300, it was Pedro, we also hired him at Jondal', '300, it was Pedro, I also paid him at Jondal', 'it is the Wagners, we also booked them at Jondal last year', "300, c'est Pedro, je l'ai aussi payé à Jondal", '300, era Pedro, también lo contraté en Jondal',
    'Ich habe ihn auch in Jondal bezahlt', 'Ik heb hem ook in Jondal betaald'])
    assert.equal(startsAnother(s, ctx, ['Gardener', 'Builder']), false, s);
  for (const s of ['Also paid the Jondal pool man 200 by transfer', 'The Jondal pool man got 200 by transfer as well', 'Paid the pool man 200 as well', 'I also paid the pool man 200', 'We booked the Smiths at Jondal too',
    'and also the pool man, 200', 'Also, the Jondal pool man got 200', 'Also book the Smiths at Jondal 1 to 8 August 2027', "J'ai aussi payé le pisciniste 200", "et j'ai aussi réservé les Smith", 'y también pagué al piscinero 300',
    'He pagado también al piscinero 200', 'Además, el piscinero 200', 'Ich habe den Poolmann auch bezahlt', 'Den Poolmann habe ich auch bezahlt', 'Ik heb de poolman ook betaald', 'I paid another 200 to the pool man',
    'Another invoice from the pool man, 200', 'Noch ein Auftrag für Jondal', 'paid the pool man 2,000 as well'])
    assert.equal(startsAnother(s, ctx, ['Pool man']), true, s);
});
