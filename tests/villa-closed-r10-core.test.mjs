// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 10, in the assistant in use on live
// (site/assistant-core.js, the same file in the Worker). Round 9 still let a word list decide the villa: an also-word
// ("too", "as well", "also paid", "aussi", "auch", "ook", "también") in his reply to the record's own open question,
// with another name from the model or only a rewording of the payee ("Construction work" for "Builder"), made the reply
// "another record by his words", and the model's Jondal was written with no question, against Can Vell's question still
// owed (state.shut) or his tap of Nou (state.villa_chosen). Checks of round 9:
//   A: tap Nou -> "How much was it?" -> "Pedro got 300 too, like at Jondal" (and 24 more: "also paid in cash, same as
//      at Jondal", "also the usual Jondal price, 300", "Pedro recibio 300 tambien, como en Jondal", ...): Pedro 300 on
//      Jondal; the total owed -> "No, Toni got 65000 too, like at Jondal": Toni 65,000 on Jondal;
//   B: (a) the total owed -> "No 65000, we paid the same at Jondal too" (the model: "Construction work", Jondal);
//      (b) "No 65000, it was Toni, we paid the same at Jondal too"; (c) tap Nou -> "300, we paid the same at Jondal too"
//      (the model: "Garden service"); (d) "300, it was Pedro, we hired the same guy at Jondal too"; (e) "300, it was
//      Pedro, who we also pay at Jondal"; (f) "No 65000, it was Toni, the builder we also hired for Jondal"; (g) the rent
//      owed -> "Sorry, 60000, it is the Wagners, who we also booked at Jondal last summer"; (h) "Non, 65000, c'était
//      Toni, le maçon que j'ai aussi payé à Jondal": each written on Jondal;
//   minor: "Also paid the Jondal gardener 200" after his tap of Nou, the model keeping Nou: a card on Nou; "no, Nou"
//      typed to "Which villa is this for?" asked again; "No the Jondal pool man got 200" read Jondal as passing.
// Round 10 (rule 2: ask, never guess):
//   1. no word list decides the villa: when the same record keeps his tap or still owes Can Vell's question, and any
//      other reading would put the record in another villa, the chat asks (Can Vell's question when it is still owed,
//      else "Which villa is this for?"). The one exception: the model says revises_draft false AND his words name that
//      villa as the place of the new record (villasMeant: not after a comparison, a no, inside a clause about the payee
//      or guest, after he / she / they, next to a price, nor in a clause after one that says something else, nor after
//      a message that starts with the figure asked).
//      With the flag left out, "Also paid the Jondal pool man 200" and the like now ask (deliberate);
//   2. his words start another record and name another open villa than the card's while the model keeps his tap: asked;
//   3. "no, Nou" and "not Jondal, Nou" answer the question; "No the Jondal pool man got 200" names Jondal.
// With no villa closed nothing changes. Each test fails on round 9 (wip/round5/villa9.patch) and passes after the change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const core = await site('assistant-core.js');
const { buildContext, finalize, idleState, applyAnswer, interpret } = core;
const TODAY = '2026-12-05';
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
const BUILDER = { say: 'Paid the Can Vell builder 650000 by transfer today', kind: 'create_expense', fields: ex('hv', 'Builder', 650000) };
const WEBERS = { say: 'Book the Webers at Can Vell 10 to 17 July 2027 for 600000 direct, paying guests', kind: 'create_booking', fields: bk('hv', 'Webers', 600000) };
const TOTAL_Q = '650,000 € for one invoice does not look right. What is the total?';
const RENT_Q = '600,000 € for one stay does not look right. What is the rent?';
// check A of round 9: an also-word that only tells more about the same record, Jondal in passing
const TAP_A = ['Pedro got 300 as well, same as the Jondal guy', 'Pedro got 300 too, like at Jondal', 'Pedro got 300 too, same as the Jondal gardener', 'Pedro got 300 as well, he also does Jondal',
  'It was Pedro, Pedro got 300 too, like the Jondal one', '300, it was Pedro, also paid by transfer like at Jondal', '300, it was Pedro, also paid in cash, same as at Jondal', 'Pedro, 300. Also cheaper than at Jondal',
  'Pedro, 300, and also the same price as at Jondal', 'Pedro, 300, plus the same at Jondal last year', 'Pedro got 300, the Jondal guy got 300 too', '300, Pedro got paid as well, like at Jondal',
  'Pedro 300, also by transfer as at Jondal', '300 to Pedro, also transferred like Jondal', 'Pedro recibio 300 tambien, como en Jondal', 'Pedro a recu 300 aussi, comme a Jondal', 'Pedro bekam 300 auch, wie in Jondal',
  'Pedro kreeg 300 ook, net als in Jondal', 'It was Pedro, also the usual Jondal price, 300', 'Pedro, also the Jondal rate, 300', 'It was Pedro, and also the Jondal guy, 300 each', 'Pedro. Also the same as Jondal, 300',
  'Pedro, plus the usual Jondal rate, 300',
  // and new wordings of round 10 (a clause about him, a clause after the answer, a message that starts with the figure)
  'Pedro charged 300 here and also at Jondal', '300 Pedro also known from Jondal', 'Pedro 300 and also at Jondal he charges the same', '300, it was Pedro - Jondal also uses him',
  '300, era Pedro, el que también trabaja en Jondal', '300, Pedro, igual que en Jondal', "300, Pedro, il travaille aussi à Jondal", "300, Pedro, qu'on paie aussi à Jondal",
  '300, Pedro, der auch in Jondal arbeitet', '300, Pedro, er arbeitet auch in Jondal', '300, Pedro, hij werkt ook in Jondal', '300, het was Pedro, dezelfde als in Jondal', '300, Pedro, auch für Jondal'];
const OWED_A = ['No, Toni got 65000 too, like at Jondal', 'No 65000, Toni got 65000 as well, same as the Jondal builder', 'No 65000, it was Toni, also paid by transfer like at Jondal', 'No, Toni, 65000. Also cheaper than at Jondal',
  'No, 65000, it was Toni, plus he did Jondal', 'No 65000. Toni got 65000 too, he also did Jondal', 'No, it was Toni, also the usual Jondal price, 65000', 'No, Toni, plus the usual Jondal rate, 65000'];
const RENT_A = ['Sorry, 60000, the Wagners got the same price too, like at Jondal', 'Sorry, 60000, it is the Wagners, also booked direct like at Jondal', 'Sorry, 60000, the Wagners, also paying guests like at Jondal'];

test('his reply to "How much was it?", the total or the rent, with an also-word that only tells more about the same record and Jondal in passing, is asked whatever the model says; his tap then decides (check A of round 9)', () => {
  const ctx = ctxOf(true);
  for (const s of TAP_A) for (const [fl, flag] of FLAGS) {
    const what = s + ' | ' + fl;
    const { seen, state } = talk(ctx, [GARDENER, { tap: 'hn' }, Object.assign({ say: s, kind: 'create_expense', fields: ex('hj', 'Pedro', 300, { category: 'garden' }), reply: 'Done, 300 at Jondal.' }, flag), { tap: 'hn' }]);
    asked(seen[0], what, closedQ); assert.equal(seen[1].question && seen[1].question.text, 'How much was it?', what);
    asked(seen[2], what, plainQ); assert.equal(seen[2].reply, plainQ, what + ': the model\'s reply is dropped');
    card(seen[3], what + ', his tap', 'hn'); assert.equal(seen[3].fields.vendor, 'Pedro'); assert.equal(seen[3].fields.amount, 300); assert.equal(seen[3].done, true, what);
    assert.equal(state.villa_chosen, 'hn', what);
    // the model keeping Nou or giving no villa: never Jondal
    for (const h of [null, 'hn']) notJondal(talk(ctx, [GARDENER, { tap: 'hn' }, Object.assign({ say: s, kind: 'create_expense', fields: ex(h, 'Pedro', 300, { category: 'garden' }) }, flag)]).seen[2], what + ' | model ' + h);
  }
  for (const s of OWED_A) for (const [fl, flag] of FLAGS) for (const h of ['hj', null]) {
    const what = s + ' | ' + fl + ' | model ' + h;
    const { seen } = talk(ctx, [BUILDER, Object.assign({ say: s, kind: 'create_expense', fields: ex(h, 'Toni', 65000) }, flag), { tap: 'hn' }]);
    assert.equal(seen[0].question.text, TOTAL_Q, what);
    asked(seen[1], what, closedQ); assert.equal(seen[1].fields.amount, 65000, what);
    card(seen[2], what + ', his tap', 'hn'); assert.equal(seen[2].fields.vendor, 'Toni'); assert.equal(seen[2].done, true, what);
  }
  for (const s of RENT_A) for (const [fl, flag] of FLAGS) for (const h of ['hj', null]) {
    const what = s + ' | ' + fl + ' | model ' + h;
    const { seen } = talk(ctx, [WEBERS, Object.assign({ say: s, kind: 'create_booking', fields: bk(h, 'Wagners', 60000) }, flag), { tap: 'hn' }]);
    assert.equal(seen[0].question.text, RENT_Q, what);
    asked(seen[1], what, closedQ);
    card(seen[2], what + ', his tap', 'hn'); assert.equal(seen[2].fields.guest_name, 'Wagners'); assert.equal(seen[2].fields.rent, 60000);
  }
});

// check B of round 9: a comparison, a relative clause or "the same guy" about the payee or guest, with a first-person
// record verb and an also-word; the model writes another name or only rewords the payee
const TAP_B = ['300, it was Pedro, we paid the same at Jondal too', '300, it was Pedro, we hired the same guy at Jondal too', '300, it was Pedro, who we also pay at Jondal', '300, it was Pedro, the one we also pay at Jondal',
  '300, it was Pedro, the gardener we also hired for Jondal', '300, it was Pedro, the same guy we also use and pay at Jondal', '300, it was Pedro, I also paid the same guy at Jondal last year', '300, Pedro, whom I also paid for Jondal last summer',
  '300, it was Pedro, we also booked him for Jondal', '300, era Pedro, también pagamos a Pedro en Jondal', "300, c'était Pedro, le jardinier que j'ai aussi payé à Jondal", '300, es war Pedro, den ich auch in Jondal bezahlt habe',
  '300, het was Pedro, die ik ook in Jondal heb betaald', '300, it was Pedro, also the one who does Jondal', '300, it was Pedro. Also the Jondal gardener charges 300', '300, it was Pedro, Pedro got 300 at Jondal too',
  '300, it was Pedro, and we also paid Pedro at Jondal before', '300, era Pedro, el mismo que contratamos también en Jondal', '300, era Pedro, que también contratamos en Jondal', '300, es war Pedro, wir haben Pedro auch für Jondal gebucht',
  '300, it was Pedro, also paid at Jondal', "300, it was Pedro, who I've also hired at Jondal", '300, it was Pedro, I also pay his brother at Jondal', '300, it was Pedro, we use him and pay him at Jondal too',
  '300, it was Pedro, the one I paid at Jondal as well', '300, it was Pedro, the same we pay at Jondal as well'];
const OWED_B = [['No 65000, we paid the same at Jondal too', 'Construction work'], ['No 65000, it was Toni, we paid the same at Jondal too', 'Toni'], ['No 65000, it was Toni, the builder we also hired for Jondal', 'Toni'],
  ['No 65000, it was Toni, who we also paid for the Jondal job', 'Toni'], ['No 65000, it was Toni, we also hired Toni for Jondal last year', 'Toni'], ['No 65000, it was Toni, I also paid the same guy for the Jondal job', 'Toni'],
  ['No, 65000, era Toni, también contratamos a Toni en Jondal', 'Toni'], ['No 65000, it was Toni, the builder we also hired for Jondal', 'Builder']];
const RENT_B = ['Sorry, 60000, it is the Wagners, who we also booked at Jondal last summer', 'Sorry, 60000, it is the Wagners, the family we also booked at Jondal last year', 'Sorry, 60000, it is the Wagners, we booked that family at Jondal too last year'];

test('a comparison, a relative clause or "the same guy" about the payee or guest in his reply is the same record: asked, whatever the model says; his tap then decides (check B of round 9, (a)-(h))', () => {
  const ctx = ctxOf(true);
  // (c): his words rename nobody, the model only rewords the payee
  for (const v2 of ['Garden service', 'Gardener', 'The gardener', 'Gardener (Can Vell)', 'Jardinero']) for (const [fl, flag] of FLAGS) {
    const what = '(c) ' + v2 + ' | ' + fl;
    const { seen } = talk(ctx, [GARDENER, { tap: 'hn' }, Object.assign({ say: '300, we paid the same at Jondal too', kind: 'create_expense', fields: ex('hj', v2, 300, { category: 'garden' }) }, flag), { tap: 'hn' }]);
    asked(seen[2], what, plainQ); card(seen[3], what + ', his tap', 'hn'); assert.equal(seen[3].fields.amount, 300); assert.equal(seen[3].done, true);
  }
  for (const s of TAP_B) for (const [fl, flag] of FLAGS) for (const h of ['hj', null]) {
    const what = s + ' | ' + fl + ' | model ' + h;
    const turn = Object.assign({ say: s, kind: 'create_expense', fields: ex(h, 'Pedro', 300, { category: 'garden' }) }, flag);
    if (h !== 'hj') { notJondal(talk(ctx, [GARDENER, { tap: 'hn' }, turn]).seen[2], what); continue; }
    const { seen } = talk(ctx, [GARDENER, { tap: 'hn' }, turn, { tap: 'hn' }]);
    asked(seen[2], what, plainQ); card(seen[3], what + ', his tap', 'hn'); assert.equal(seen[3].fields.vendor, 'Pedro'); assert.equal(seen[3].done, true, what);
  }
  // (a), (b), (f) and the like: the total owed
  for (const [s, payee] of OWED_B) for (const [fl, flag] of FLAGS) for (const h of ['hj', null]) {
    const what = s + ' | ' + payee + ' | ' + fl + ' | model ' + h;
    const { seen } = talk(ctx, [BUILDER, Object.assign({ say: s, kind: 'create_expense', fields: ex(h, payee, 65000) }, flag), { tap: 'hn' }]);
    assert.equal(seen[0].question.text, TOTAL_Q, what);
    asked(seen[1], what, closedQ); card(seen[2], what + ', his tap', 'hn'); assert.equal(seen[2].fields.amount, 65000); assert.equal(seen[2].done, true, what);
  }
  // (h): French
  for (const [fl, flag] of FLAGS) {
    const { seen } = talk(ctx, [{ say: "J'ai payé le maçon de Can Vell 650000 par virement aujourd'hui", kind: 'create_expense', fields: ex('hv', 'Maçon', 650000) },
      Object.assign({ say: "Non, 65000, c'était Toni, le maçon que j'ai aussi payé à Jondal", kind: 'create_expense', fields: ex('hj', 'Toni', 65000) }, flag), { tap: 'hn' }]);
    asked(seen[1], '(h) ' + fl, closedQ); card(seen[2], '(h) ' + fl + ', his tap', 'hn');
  }
  // (g): the rent owed
  for (const s of RENT_B) for (const [fl, flag] of FLAGS) for (const h of ['hj', null]) {
    const what = s + ' | ' + fl + ' | model ' + h;
    const { seen } = talk(ctx, [WEBERS, Object.assign({ say: s, kind: 'create_booking', fields: bk(h, 'Wagners', 60000) }, flag), { tap: 'hn' }]);
    asked(seen[1], what, closedQ); card(seen[2], what + ', his tap', 'hn'); assert.equal(seen[2].fields.guest_name, 'Wagners');
  }
  // a card waiting on Nou: "Actually it was Pedro, who we also pay at Jondal" is asked, never put on Jondal
  for (const [fl, flag] of FLAGS) {
    const { seen } = talk(ctx, [{ say: 'Paid the Can Vell gardener 300 by transfer today', kind: 'create_expense', fields: ex('hv', 'Gardener', 300, { category: 'garden' }) }, { tap: 'hn' },
      Object.assign({ say: 'Actually it was Pedro, who we also pay at Jondal', kind: 'create_expense', fields: ex('hj', 'Pedro', 300, { category: 'garden' }) }, flag)]);
    card(seen[1], 'the card on Nou', 'hn'); asked(seen[2], 'Actually it was Pedro | ' + fl, plainQ);
  }
});

test('his words start another record and name another villa than his tap, the model keeping his tap or giving none: asked, then his tap decides (rule 2; check A of round 9, minor 1)', () => {
  const ctx = ctxOf(true);
  // (also when the model says it corrects the draft, and when no also-word is in his words: "got another 200")
  for (const s of ['Also paid the Jondal gardener 200', 'I also paid the gardener 200 for Jondal', 'And I paid the Jondal gardener another 200', 'También pagué al jardinero de Jondal 200', 'Plus the Jondal pool man 200',
    'The Jondal gardener got another 200', "J'ai aussi payé le jardinier de Jondal 200", 'Ich habe auch den Gärtner von Jondal bezahlt, 200', 'Nog 200 voor de tuinman van Jondal', 'Thanks. Also paid the Jondal gardener 200'])
    for (const [tag, fields] of [['model Nou', ex('hn', 'Gardener', 200, { category: 'garden' })], ['model no villa', ex(null, 'Gardener', 200, { category: 'garden' })], ['only the amount', { amount: 200 }]])
      for (const [fl, flag] of FLAGS) {
        const what = s + ' | ' + tag + ' | ' + fl;
        const { seen } = talk(ctx, [GARDENER, { tap: 'hn' }, Object.assign({ say: s, kind: 'create_expense', fields }, flag), { tap: 'hj' }]);
        asked(seen[2], what, plainQ);
        card(seen[3], what + ', his tap', 'hj'); assert.equal(seen[3].fields.amount, 200, what); assert.equal(seen[3].done, true, what);
      }
  // a new record of another payee the model marks as a correction and keeps on Nou: asked too
  for (const s of ['300. Also paid the Jondal pool man 200', 'Thanks. Also paid the Jondal pool man 200', "Et j'ai payé 200 au pisciniste de Jondal"])
    for (const h of ['hn', null]) asked(talk(ctx, [GARDENER, { tap: 'hn' }, { say: s, kind: 'create_expense', revises_draft: true, fields: ex(h, 'Pool man', 200, { category: 'pool' }) }]).seen[2], s + ' | revises_draft true | ' + h, plainQ);
  // his words name his own villa again, or none: his tap stays
  for (const s of ['Also paid the Nou gardener 200', 'And another 200 for him'])
    card(talk(ctx, [GARDENER, { tap: 'hn' }, { say: s, kind: 'create_expense', fields: ex('hn', 'Gardener', 200, { category: 'garden' }) }]).seen[2], s, 'hn');
});

test('"no, Nou" and "not Jondal, Nou" answer "Which villa is this for?"; a no that starts a sentence does not make the villa after it a passing mention (rule 3; check A minor 2, check B minor 1)', () => {
  const ctx = ctxOf(true);
  // the closed question, then round 9's plain question after his tap
  for (const [typed, h] of [['no, Nou', 'hn'], ['not Jondal, Nou', 'hn'], ['not Can Vell, Nou', 'hn'], ['Jondal not Nou', 'hj'], ['not Nou but Jondal', 'hj'], ['nicht Nou, sondern Jondal', 'hj'], ['non, Jondal', 'hj'], ['No. Nou', 'hn']]) {
    const first = talk(ctx, [{ say: 'Paid the Can Vell gardener 300 by transfer today', kind: 'create_expense', fields: ex('hv', 'Gardener', 300, { category: 'garden' }) }, { typed }]);
    asked(first.seen[0], typed, closedQ); card(first.seen[1], typed, h); assert.equal(first.seen[1].done, true, typed);
    const again = talk(ctx, [GARDENER, { tap: 'hn' }, { say: '300, it was Pedro, who we also pay at Jondal', kind: 'create_expense', fields: ex('hj', 'Pedro', 300, { category: 'garden' }) }, { typed }]);
    asked(again.seen[2], typed + ' (plain)', plainQ); card(again.seen[3], typed + ' (plain)', h); assert.equal(again.seen[3].fields.vendor, 'Pedro');
  }
  // still asked again: a no about the only villa, two villas, a no after the villa
  for (const typed of ['not Jondal', 'no Jondal', 'Nou y Jondal', 'Jondal, no wait', 'Nou? no', 'no Nou no Jondal', 'not Nou or Jondal']) {
    const st = talk(ctx, [{ say: 'Paid the Can Vell gardener 300 by transfer today', kind: 'create_expense', fields: ex('hv', 'Gardener', 300, { category: 'garden' }) }]).state;
    const i = interpret(Object.assign({}, st, { field: 'house_id' }), typed, null, ctx);
    assert.equal(i.value, '__again', typed + ': ' + JSON.stringify(i));
  }
  // a no that starts a sentence: Jondal is named, the model giving only payee and amount after his tap of Nou: asked
  for (const s of ['No the Jondal pool man got 200', 'No it was Pedro at Jondal, 300', '300, it was Pedro, not Nou but Jondal', 'No, the Jondal pool man got 200'])
    for (const fields of [{ vendor: /Pedro/.test(s) ? 'Pedro' : 'Pool man', amount: /200/.test(s) ? 200 : 300 }, ex(null, /Pedro/.test(s) ? 'Pedro' : 'Pool man', /200/.test(s) ? 200 : 300)])
      asked(talk(ctx, [GARDENER, { tap: 'hn' }, { say: s, kind: 'create_expense', fields }]).seen[2], s + ' ' + JSON.stringify(fields.house_id), plainQ);
});

test('a new record the model marks as new (revises_draft false) with its villa named by his words keeps its card; with the flag left out it is asked and his tap decides; with no villa closed nothing changes', () => {
  const ctx = ctxOf(true);
  const POOL = { category: 'pool' };
  const rows = [
    ['Also paid the Jondal pool man 200 by transfer', GARDENER, 'create_expense', ex('hj', 'Pool man', 200, POOL)],
    ['The Jondal pool man got 200 by transfer as well', GARDENER, 'create_expense', ex('hj', 'Pool man', 200, POOL)],
    ['Also, the Jondal pool man got 200', GARDENER, 'create_expense', ex('hj', 'Pool man', 200, POOL)],
    ['OK, also paid the Jondal pool man 200', GARDENER, 'create_expense', ex('hj', 'Pool man', 200, POOL)],
    ["J'ai aussi payé le pisciniste de Jondal 200", { say: "J'ai payé le jardinier de Can Vell par virement aujourd'hui", kind: 'create_expense', fields: ex('hv', 'Jardinier', null, { category: 'garden' }) }, 'create_expense', ex('hj', 'Pisciniste', 200, POOL)],
    ['También pagué al piscinero de Jondal 200', { say: 'Pagué al jardinero de Can Vell por transferencia hoy', kind: 'create_expense', fields: ex('hv', 'Jardinero', null, { category: 'garden' }) }, 'create_expense', ex('hj', 'Piscinero', 200, POOL)],
    ['Ich habe auch den Poolmann von Jondal bezahlt, 200', GARDENER, 'create_expense', ex('hj', 'Poolmann', 200, POOL)],
    ['Ik heb ook de poolman van Jondal betaald, 200', GARDENER, 'create_expense', ex('hj', 'Poolman', 200, POOL)],
    ['Oh and the Jondal pool man got 200 too', GARDENER, 'create_expense', ex('hj', 'Pool man', 200, POOL)],
    ['Ook 200 aan de poolman van Jondal', GARDENER, 'create_expense', ex('hj', 'Poolman', 200, POOL)],
    ['Además pagué 200 al piscinero de Jondal', GARDENER, 'create_expense', ex('hj', 'Piscinero', 200, POOL)],
    ['Pedro also got 300 at Jondal', GARDENER, 'create_expense', ex('hj', 'Pedro', 300, { category: 'garden' })],
    ['And a job for Jondal: repaint the gate by Friday', { say: 'Remind me to get the Can Vell pool pump fixed', kind: 'create_task', fields: { house_id: 'hv', title: 'Fix the pool pump' } }, 'create_task', { house_id: 'hj', title: 'Repaint the gate', due: '2026-12-11' }],
    ['Also book the Smiths at Jondal 1 to 8 August 2027 for 50000, direct, paying guests', { say: 'Book the Webers at Can Vell 10 to 17 July 2027, direct', kind: 'create_booking', fields: bk('hv', 'Webers', undefined, { friend: null }) }, 'create_booking', bk('hj', 'Smiths', 50000, { arrival: '2027-08-01', departure: '2027-08-08' })]];
  for (const [s, first, kind, fields] of rows) {
    const kept = talk(ctx, [first, { tap: 'hn' }, { say: s, kind, revises_draft: false, fields }]);
    card(kept.seen[2], s + ' | revises_draft false', 'hj');
    const nf = talk(ctx, [first, { tap: 'hn' }, { say: s, kind, fields }, { tap: 'hj' }]);
    asked(nf.seen[2], s + ' | flag left out', plainQ); card(nf.seen[3], s + ' | flag left out, his tap', 'hj');
    const tf = talk(ctx, [first, { tap: 'hn' }, { say: s, kind, revises_draft: true, fields }]);
    asked(tf.seen[2], s + ' | revises_draft true', plainQ);
  }
  // with every villa open: the model's villa, as on live, for every row of this file
  const open = ctxOf(false);
  for (const [s, first, kind, fields] of rows) for (const [fl, flag] of FLAGS) {
    const p = talk(open, [first, Object.assign({ say: s, kind, fields }, flag)]).seen[1];
    assert.equal(p.fields.house_id, 'hj', 'open: ' + s + ' | ' + fl);
  }
  for (const s of TAP_A.concat(TAP_B)) for (const [fl, flag] of FLAGS) {
    const p = talk(open, [GARDENER, Object.assign({ say: s, kind: 'create_expense', fields: ex('hj', 'Pedro', 300, { category: 'garden' }) }, flag)]).seen[1];
    card(p, 'open: ' + s + ' | ' + fl, 'hj');
  }
  for (const s of OWED_A.concat(OWED_B.map(r => r[0]))) {
    const p = talk(open, [BUILDER, { say: s, kind: 'create_expense', fields: ex('hj', 'Toni', 65000) }]).seen[1];
    card(p, 'open: ' + s, 'hj');
  }
});
