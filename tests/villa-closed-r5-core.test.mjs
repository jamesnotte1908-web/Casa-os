// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 5, in the assistant in use on live
// (site/assistant-core.js, the same file in the Worker). Four rounds picked an open villa from the words around a closed
// villa's name, and each failed on new sentences: round 3's weighting of a word two villas share changed every workspace,
// closed villa or not ("Paid the gardener 300 for Vell, not Nou", every villa open, went on Can Vell Nou with no
// question); round 4 read "sorry not Jondal but Can Vell", Can Vell closed, as an aside and filed the record on Jondal.
// Round 5 is one rule (rule 2, ask, never guess):
//   * with no villa closed, every villa is read exactly as on live;
//   * a new record (stay, expense, job, money of no stay) asks "Which villa is this for?", the open villas as buttons,
//     when the model's villa is closed, when his words fit a closed villa best or as well as another, or when his words
//     name a closed villa anywhere ("Can Vell Nou" does not name Can Vell). No open villa is taken from the words or the
//     chat, whatever else they say: he taps. "X is closed, ..." when his words clearly name one closed villa;
//   * every new record of such a message asks;
//   * his typed answer to the question is read only when it is an open villa's name ("not Jondal" is never Jondal).
// The rows with a closed villa fail before the change (on live there is no closed villa; on round 4 the correction went
// on Jondal); the rows with every villa open pass on live and must keep passing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const { buildContext, finalize, idleState, interpret, applyAnswer } = await site('assistant-core.js');
const TODAY = '2026-12-05';
const ctxOf = (houses, extra) => buildContext(Object.assign({ today: TODAY, language: 'English', activeHouse: null, houses, agencies: [], bookings: [], expenses: [], tasks: [], facts: [], guests: [] }, extra || {}), []);
const run = (ctx, kind, fields, words, opts) => finalize({ kind, fields, reply: '', summary: '' }, idleState(), ctx, [{ role: 'user', text: words }], opts || {}).proposal;
const exp = (h, more) => Object.assign({ house_id: h, amount: 300, vendor: 'Gardener', category: 'garden', method: 'transfer', date: TODAY }, more || {});
const bk = (h, more) => Object.assign({ house_id: h, guest_name: 'Webers', arrival: '2027-07-10', departure: '2027-07-17', rent: 60000, agency_name: null, source_channel: 'direct', friend: false, agency_id: 'direct' }, more || {});
const closedQ = name => name + ' is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?';
const asked = (p, text, opts, what) => {
  assert.equal(p.done, false, what + ': no card to confirm: ' + JSON.stringify(p.fields));
  assert.equal(p.question && p.question.field, 'house_id', what + ': ' + JSON.stringify(p.question));
  assert.equal(p.question.text, text, what);
  assert.deepEqual(p.question.options.map(o => o.label), opts, what + ': the open villas are the buttons');
  assert.ok(!p.fields.house_id, what + ': no villa is put in for him: ' + p.fields.house_id);
};
const villas = (closed) => [Object.assign({ id: 'hv', name: 'Can Vell', short_name: 'Vell' }, closed ? { closed: true } : {}), { id: 'hn', name: 'Can Vell Nou', short_name: 'Nou' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }];

test('with no villa closed (live today), every villa is read exactly as on live: the model\'s villa or the question, never a villa named elsewhere', () => {
  const cv = ctxOf(villas(false));
  const cs = ctxOf([{ id: 'hsg', name: 'Finca Santa Gertrudis', short_name: 'Santa Gertrudis' }, { id: 'hse', name: 'Villa Santa Eulalia', short_name: 'Eulalia' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }]);
  const cc = ctxOf([{ id: 'hcj', name: 'Cala Jondal', short_name: 'Cala Jondal' }, { id: 'hcs', name: 'Cala Salada', short_name: 'Salada' }, { id: 'hro', name: 'Can Roca', short_name: 'Roca' }]);
  const which = 'Which villa is this for?';
  // [villas, kind, fields, his words, the villa on live, the question on live]
  const rows = [
    [cv, 'create_booking', bk('hv'), 'Book the Webers at Vell 10 to 17 July 2027 for 60000 direct, they stayed at Nou last year', 'hv', null],
    [cv, 'create_expense', exp('hv'), 'Paid the Vell gardener 300; Nou gets its own gardener next week', 'hv', null],
    [cv, 'create_expense', exp('hv'), 'Vell gardener 300', 'hv', null],
    [cv, 'create_expense', exp('hv'), 'Paid the gardener 300 for Vell, not Nou', 'hv', null],
    [cv, 'create_expense', exp(null), 'Paid the gardener 300 for Vell, not Nou', null, which],
    [cv, 'create_expense', exp('hv'), 'Paid the Vell gardener 300, same guy who does Nou', 'hv', null],
    [cv, 'create_expense', exp(null), 'Paid the Vell gardener 300, same guy who does Nou', null, which],
    [cv, 'create_expense', exp('hv'), 'Paid the Vell gardener 300 and the Nou pool man 200', 'hv', null],
    [cv, 'create_expense', exp('hn', { vendor: 'Pool man', amount: 200, category: 'pool' }), 'Paid the Vell gardener 300 and the Nou pool man 200', 'hn', null],
    [cv, 'create_expense', exp(null), 'Paid the Vell gardener 300', null, which],
    [cs, 'create_expense', exp('hsg'), 'Paid the Santa Gertrudis gardener 300, he lives in Eulalia', 'hsg', null],
    [cc, 'create_expense', exp('hcj'), 'Paid the Cala gardener 300, not the Salada one', 'hcj', null],
    [cc, 'create_expense', exp('hcj'), 'Paid the Cala Jondal gardener 300 and the Salada pool man 200', 'hcj', null],
    [cc, 'create_expense', exp('hcj'), 'Paid the Jondal gardener 300, same guy as at Salada', 'hcj', null]];
  for (const [ctx, kind, fields, words, house, q] of rows) {
    const p = run(ctx, kind, fields, words);
    assert.equal(p.fields.house_id || null, house, words + ' / model ' + fields.house_id);
    assert.equal(p.question ? p.question.text : null, q, words + ' / model ' + fields.house_id);
  }
});

test('he corrects the villa to the closed one: asked, whatever villa the model gave (en, es, fr, de)', () => {
  const cv = ctxOf(villas(true));
  for (const w of ['Paid the gardener 300 for Jondal by transfer today, sorry not Jondal but Can Vell', 'Paid the Jondal gardener 300, not Jondal but Can Vell', 'Paid the Jondal gardener 300, no, not Jondal, Can Vell',
    'Paid the Jondal gardener 300, no it was Can Vell', 'Paid the Jondal gardener 300, no sorry Can Vell', 'Paid the Jondal gardener 300. No I mean Can Vell', 'Paid the Jondal gardener 300, or rather Can Vell',
    'Paid the Jondal gardener 300, Can Vell instead', 'Paid the Jondal gardener 300, Can Vell rather than Jondal', 'Paid the gardener 300 for Jondal, no wait for Can Vell', 'Paid the Jondal gardener 300, I would like it on Can Vell',
    'Paid the Jondal gardener 300, put it on Can Vell like last time', 'Paid the gardener 300 at Jondal, same thing, it was for Can Vell', 'Paid the Jondal gardener 300. Not Jondal. Can Vell.',
    'Habe dem Jondal Gärtner 300 bezahlt, nicht Jondal sondern Can Vell', 'Pagué 300 al jardinero de Jondal, no Jondal sino Can Vell', 'Pagué 300 al jardinero de Jondal por transferencia hoy, no perdón Can Vell',
    "J'ai payé 300 au jardinier de Jondal, pas Jondal mais Can Vell", "J'ai payé 300 au jardinier de Jondal, plutôt Can Vell", "J'ai payé 300 au jardinier, pas pour Jondal, pour Can Vell"])
    for (const model of ['hv', 'hj', null]) asked(run(cv, 'create_expense', exp(model), w), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ' / model ' + model);
  for (const w of ['Book the Webers at Jondal 10 to 17 July 2027 for 60000 direct, sorry not Jondal but Can Vell', 'Book the Webers at Jondal 10 to 17 July 2027 for 60000 direct, no I mean Can Vell', 'Book the Webers at Jondal 10 to 17 July 2027 for 60000 direct, or rather Can Vell'])
    for (const model of ['hv', 'hj', null]) asked(run(cv, 'create_booking', bk(model), w), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ' / model ' + model);
  asked(run(cv, 'create_task', { house_id: 'hj', title: 'Fix the gate', due: '2026-12-10' }, 'Fix the gate at Jondal on Thursday, Can Vell instead'), closedQ('Can Vell'), ['Nou', 'Jondal'], 'a job');
  const cs = ctxOf([{ id: 'hsg', name: 'Finca Santa Gertrudis', short_name: 'Gertrudis', closed: true }, { id: 'hse', name: 'Villa Santa Eulalia', short_name: 'Eulalia' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }]);
  asked(run(cs, 'create_expense', exp('hse'), 'Paid the Eulalia gardener 300, no sorry Gertrudis'), closedQ('Finca Santa Gertrudis'), ['Eulalia', 'Jondal'], 'Gertrudis');
});

test('several records in a message that names the closed villa: every new record asks ("the same for Can Vell", a booking beside an expense)', () => {
  const cv = ctxOf(villas(true));
  const side = (f, w, sib) => run(cv, f.kind || 'create_expense', f.fields || f, w, { siblings: sib });
  for (const w of ['Paid the gardener 300 for Jondal and the same for Can Vell', 'Paid the Jondal gardener 300, same for Can Vell', 'Paid the gardener 300 at Jondal, and same at Can Vell']) {
    asked(side(exp('hj'), w, [exp('hv')]), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ': the first');
    asked(side(exp('hv'), w, [exp('hj')]), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ': the second');
    asked(side(exp(null), w, [exp('hj')]), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ': the second, no villa from the model');
  }
  for (const [w, a, b] of [['Paid the gardener 300 at Can Vell and 300 at Jondal', 'hv', 'hj'], ['Paid the Jondal gardener 300 and the Can Vell gardener 300', 'hj', 'hv'], ['Paid the Can Vell gardener 300 and the pool man 200', 'hv', 'hj']]) {
    asked(side(exp(a), w, [exp(b)]), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ': ' + a);
    asked(side(exp(b, { vendor: 'Pool man', amount: w.includes('200') ? 200 : 300 }), w, [exp(a)]), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ': ' + b);
  }
  const w = 'Book the Webers at Can Vell 10 to 17 July 2027 for 60000 direct and pay the Jondal cleaner 150';
  for (const model of ['hv', 'hj']) asked(run(cv, 'create_booking', bk(model), w), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the booking / ' + model);
  asked(run(cv, 'create_expense', exp('hj', { vendor: 'Cleaner', category: 'cleaning', amount: 150 }), w, { siblings: [bk('hv')] }), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the cleaner');
});

test('an open villa beside the closed one is never taken from the words: background, a full villa, a family that moved, "instead of", "this villa"', () => {
  const cv = ctxOf(villas(true)), cvJ = ctxOf(villas(true), { activeHouse: 'hj' });
  for (const w of ['Book the Smiths at Can Vell, 10 to 17 July 2027 for 60000 direct. Jondal is full', 'Jondal is full, so book the Smiths at Can Vell 10 to 17 July 2027 for 60000', 'The Smiths moved from Jondal. Book them at Can Vell 10 to 17 July 2027 for 60000',
    'Book the Smiths at Can Vell instead of Jondal, 10 to 17 July 2027, 60000', 'Book the Smiths 10 to 17 July 2027 for 60000. Not Jondal. Can Vell'])
    for (const model of ['hv', 'hj']) asked(run(cv, 'create_booking', bk(model, { guest_name: 'Smiths' }), w), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ' / ' + model);
  asked(run(cv, 'create_expense', exp('hj'), 'Paid the Jondal gardener 300, same guy as Can Vell'), closedQ('Can Vell'), ['Nou', 'Jondal'], 'same guy');
  // a short name: "Vell" is Can Vell's own, so he is told it is closed; "for Nou" beside it does not make it Nou
  asked(run(cv, 'create_expense', exp('hv'), 'Paid the Vell gardener 300 for Nou'), closedQ('Can Vell'), ['Nou', 'Jondal'], 'for Nou');
  // in Jondal's own chat, "this villa" beside the closed villa
  for (const w of ['Paid the gardener who does this villa 300 for the Can Vell hedges', 'I know this villa is not Can Vell but paid the Can Vell gardener 300', 'Paid the Can Vell gardener 300 same as for this villa'])
    asked(run(cvJ, 'create_expense', exp('hv'), w), closedQ('Can Vell'), ['Nou', 'Jondal'], w);
  // "Can Vell Nou" names Can Vell Nou, not Can Vell; a comma parts the two names
  assert.equal(run(cv, 'create_expense', exp(null), 'Paid the Can Vell Nou gardener 300').fields.house_id, 'hn');
  asked(run(cv, 'create_expense', exp('hn'), 'Paid the gardener at Can Vell, Nou\'s guy recommended him, 300'), closedQ('Can Vell'), ['Nou', 'Jondal'], 'a comma');
});

test('his typed answer to the question is read only when it is an open villa\'s name: "not Jondal" is never Jondal', () => {
  const cv = ctxOf(villas(true));
  const first = finalize({ kind: 'create_expense', fields: exp('hv'), reply: '', summary: '' }, idleState(), cv, [{ role: 'user', text: 'Paid the Can Vell gardener 300 by transfer today' }], {});
  assert.equal(first.proposal.question.text, closedQ('Can Vell'));
  const st = Object.assign({}, first.state, { field: 'house_id' });
  const read = a => interpret(st, a, null, cv);
  for (const [a, id] of [['Nou', 'hn'], ['Jondal', 'hj'], ['Can Vell Nou', 'hn'], ['for Jondal please', 'hj'], ['Villa Cala Jondal', 'hj']]) assert.deepEqual(read(a), { intent: 'answer', field: 'house_id', value: id }, a);
  // round 10 (3): a typed answer that names exactly one open villa once the turned-down one is set aside answers it
  for (const [a, id] of [['not Can Vell, Nou', 'hn'], ['not Jondal, Nou', 'hn'], ['no, Nou', 'hn']]) assert.deepEqual(read(a), { intent: 'answer', field: 'house_id', value: id }, a);
  for (const a of ['not Jondal', 'Jondal, no wait', 'the one next to Jondal', 'Nou y Jondal', 'Jondal? No. Nou', 'nicht Jondal', 'pas Nou', 'no Jondal']) {
    const i = read(a);
    assert.equal(i.value, '__again', a + ': ' + JSON.stringify(i));
    const ap = applyAnswer(st, 'house_id', i.value, cv);
    assert.equal(ap.ask && ap.ask.text, 'Which villa is this for?', a); assert.deepEqual(ap.ask.options.map(o => o.label), ['Nou', 'Jondal'], a);
    assert.ok(!ap.state.draft.house_id, a + ': no villa');
  }
  // the closed villa named alone: told again that it is closed
  for (const a of ['Can Vell', 'Vell']) {
    const i = read(a), ap = applyAnswer(st, 'house_id', i.value, cv);
    assert.equal(ap.ask && ap.ask.text, closedQ('Can Vell'), a);
  }
  // a typed answer the model read (a reply with an amount in it goes to the model): read the same way
  const viaModel = a => finalize({ kind: 'create_expense', fields: { house_id: 'hj' }, reply: '', summary: '' }, st, cv, [{ role: 'user', text: 'Paid the Can Vell gardener 300 by transfer today' }, { role: 'assistant', text: closedQ('Can Vell') }, { role: 'user', text: 'Answer to "' + closedQ('Can Vell') + '" (house_id): ' + a }], {}).proposal;
  asked(viaModel('not Jondal, and it was 300 not 250'), 'Which villa is this for?', ['Nou', 'Jondal'], 'not Jondal (model)');
  const ok = viaModel('Jondal');
  assert.equal(ok.fields.house_id, 'hj'); assert.ok(!ok.question || ok.question.field !== 'house_id', JSON.stringify(ok.question));
});
