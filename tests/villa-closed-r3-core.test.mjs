// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 3, in the assistant in use on live
// (site/assistant-core.js, the same file in the Worker). Checker B of round 2 found a guess (rule 2): the villas a
// message was read against were the open ones only, so a closed villa's name matched a word it shares with an open villa
// ("Santa", "Cala", "Vell") or the start of one ("Roca" in Rocamar), and that open villa won, over the model's own pick:
// "Paid the Finca Santa Gertrudis gardener 300 by transfer today", Gertrudis closed, became an expense of Villa Santa
// Eulalia with no question, and Confirm wrote it there. Now his words are read against every villa, closed ones
// included, and the closed rule is applied to the one they name: nothing new goes into a closed villa (a stay, an expense,
// a job, money that no stay takes); he is told it is closed and asked which villa, the open villas as buttons. A payment
// on a stay of the closed villa keeps it. A closed villa's name never makes an open villa win.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const { buildContext, finalize, idleState, applyAnswer } = await site('assistant-core.js');
const TODAY = '2026-12-05';
const ctxOf = (houses, extra) => buildContext(Object.assign({ today: TODAY, language: 'English', activeHouse: null, houses, agencies: [], bookings: [], expenses: [], tasks: [], facts: [], guests: [] }, extra || {}), []);
const said = t => [{ role: 'user', text: t }];
const closedQ = name => name + ' is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?';
const run = (ctx, kind, fields, words, opts) => finalize({ kind, fields, reply: '', summary: '' }, idleState(), ctx, said(words), opts || {}).proposal;
const exp = house_id => ({ house_id, amount: 300, vendor: 'Gardener', category: 'garden', method: 'transfer', date: TODAY });
const asked = (p, name, opts) => {
  assert.equal(p.done, false, 'no card to confirm: ' + JSON.stringify(p));
  assert.equal(p.question && p.question.field, 'house_id', JSON.stringify(p.question));
  assert.equal(p.question.text, closedQ(name));
  assert.deepEqual(p.question.options.map(o => o.label), opts, 'the open villas are the buttons');
  assert.ok(!p.fields.house_id, 'no villa is put in for him: ' + p.fields.house_id);
};

const SANTA = [{ id: 'hsg', name: 'Finca Santa Gertrudis', short_name: 'Gertrudis', closed: true }, { id: 'hse', name: 'Villa Santa Eulalia', short_name: 'Eulalia' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }];

test('a word the closed villa shares with an open one: the open villa does not win, he is asked (expense, booking, job; whatever villa the model gave)', () => {
  const ctx = ctxOf(SANTA);
  for (const model of ['hsg', 'hse', null]) {
    asked(run(ctx, 'create_expense', exp(model), 'Paid the Finca Santa Gertrudis gardener 300 by transfer today'), 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']);
    asked(run(ctx, 'create_expense', exp(model), 'Santa Gertrudis gardener 250'), 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']);
    asked(run(ctx, 'create_booking', { house_id: model, guest_name: 'Webers', arrival: '2027-07-10', departure: '2027-07-17', rent: 60000, agency_name: null }, 'Book the Webers at Finca Santa Gertrudis 10 to 17 July 2027 for 60000 direct'), 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']);
    asked(run(ctx, 'create_task', { house_id: model, title: 'Fix the gate' }, 'Fix the gate at Santa Gertrudis'), 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']);
  }
  // the open villa he names by its own name is taken, with no question about the villa; but when the model put it in the
  // closed villa he is asked (round 5: a closed villa in it, he taps)
  for (const model of ['hse', null]) {
    const own = run(ctx, 'create_expense', exp(model), 'Paid the Villa Santa Eulalia gardener 300 by transfer today');
    assert.equal(own.fields.house_id, 'hse'); assert.ok(!own.question || own.question.field !== 'house_id', JSON.stringify(own.question));
  }
  const modelShut = run(ctx, 'create_expense', exp('hsg'), 'Paid the Villa Santa Eulalia gardener 300 by transfer today');
  assert.equal(modelShut.question && modelShut.question.text, 'Which villa is this for?'); assert.ok(!modelShut.fields.house_id);
  const short = run(ctx, 'create_expense', exp(null), 'Eulalia gardener 300 by transfer today');
  assert.equal(short.fields.house_id, 'hse');
});

test('a closed villa whose name is inside an open villa\'s name, or the other way round, or the start of one', () => {
  const vell = ctxOf([{ id: 'hv', name: 'Can Vell', short_name: 'Vell', closed: true }, { id: 'hn', name: 'Can Vell Nou', short_name: 'Nou' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }]);
  for (const model of ['hv', 'hn', null]) {
    asked(run(vell, 'create_expense', exp(model), 'Paid the Can Vell gardener 300'), 'Can Vell', ['Nou', 'Jondal']);
    asked(run(vell, 'create_expense', exp(model), 'Vell gardener 300'), 'Can Vell', ['Nou', 'Jondal']);
  }
  const nou = run(vell, 'create_expense', exp(null), 'Paid the Can Vell Nou gardener 300');
  assert.equal(nou.fields.house_id, 'hn', 'Can Vell Nou is named whole: it is that villa');
  // the reverse: Can Vell Nou closed, Can Vell open: "Can Vell Nou" does not name Can Vell
  const rev = ctxOf([{ id: 'hv', name: 'Can Vell', short_name: 'Vell' }, { id: 'hn', name: 'Can Vell Nou', short_name: 'Nou', closed: true }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }]);
  asked(run(rev, 'create_expense', exp('hv'), 'Paid the Can Vell Nou gardener 300'), 'Can Vell Nou', ['Vell', 'Jondal']);
  assert.equal(run(rev, 'create_expense', exp(null), 'Paid the Can Vell gardener 300').fields.house_id, 'hv');
  // Can Roca closed, Villa Rocamar open
  const roca = ctxOf([{ id: 'hr', name: 'Can Roca', short_name: 'Roca', closed: true }, { id: 'hm', name: 'Villa Rocamar', short_name: 'Rocamar' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }]);
  for (const model of ['hr', 'hm', null]) asked(run(roca, 'create_expense', exp(model), 'Roca pool 300'), 'Can Roca', ['Rocamar', 'Jondal']);
  assert.equal(run(roca, 'create_expense', exp(null), 'Rocamar pool 300').fields.house_id, 'hm');
});

test('a place word two villas share: the closed one\'s name asks; the open one named by its own word is taken', () => {
  const cala = ctxOf([{ id: 'hcj', name: 'Villa Cala Jondal', short_name: 'Jondal', closed: true }, { id: 'hcs', name: 'Cala Salada House', short_name: 'Salada' }, { id: 'hro', name: 'Can Roca', short_name: 'Roca' }]);
  asked(run(cala, 'create_expense', exp('hcj'), 'Cala Jondal pool 300'), 'Villa Cala Jondal', ['Salada', 'Roca']);
  asked(run(cala, 'create_expense', exp('hcs'), 'Paid the pool man 300 for Cala Jondal'), 'Villa Cala Jondal', ['Salada', 'Roca']);
  asked(run(cala, 'create_booking', { house_id: 'hcs', guest_name: 'Smiths', arrival: '2027-08-01', departure: '2027-08-08', rent: 40000 }, 'Smiths at Cala Jondal 1-8 Aug 2027, 40000'), 'Villa Cala Jondal', ['Salada', 'Roca']);
  // "Cala Salada" fits the closed villa ("Cala") as well as Salada for the resolver: a closed villa in the tie, so asked
  // (round 5: never taken from the words when a closed villa is in it)
  const calaSalada = run(cala, 'create_expense', exp(null), 'Cala Salada pool 300');
  assert.equal(calaSalada.question && calaSalada.question.text, 'Which villa is this for?'); assert.ok(!calaSalada.fields.house_id);
  // "Cala" alone fits both: unclear, so asked, the open villas as buttons; a word both names have does not say the
  // closed one is meant, so the question is a plain one (round 4)
  const calaOnly = run(cala, 'create_expense', exp('hcs'), 'Cala pool 300');
  assert.equal(calaOnly.done, false); assert.equal(calaOnly.question && calaOnly.question.text, 'Which villa is this for?', JSON.stringify(calaOnly.question));
  assert.deepEqual(calaOnly.question.options.map(o => o.label), ['Salada', 'Roca']); assert.ok(!calaOnly.fields.house_id);
  // with no villa closed, the villas are read exactly as on live (round 5: round 3 weighed a word two villas share less,
  // for every workspace, and "Paid the gardener 300 for Vell, not Nou" went on Nou with no question): "Cala" fits both,
  // so the villa the model gave stands, as it always has
  const open = ctxOf([{ id: 'hcj', name: 'Villa Cala Jondal', short_name: 'Jondal' }, { id: 'hcs', name: 'Cala Salada House', short_name: 'Salada' }]);
  assert.equal(run(open, 'create_expense', exp('hcs'), 'Cala Jondal pool 300').fields.house_id, 'hcs');
  assert.equal(run(open, 'create_expense', exp('hcj'), 'Cala Salada pool 300').fields.house_id, 'hcj');
});

test('the villa printed on a document, and his answer to "Which villa?", follow the same rule', () => {
  const ctx = ctxOf(SANTA);
  const doc = finalize({ kind: 'create_expense', fields: Object.assign(exp('hse'), { villa_printed: 'Finca Santa Gertrudis', invoice_number: 'F-77' }), reply: '', summary: 'Invoice' }, idleState(), ctx, [{ role: 'user', text: '(photo of a document)' }], { document: true }).proposal;
  asked(doc, 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']);
  const first = finalize({ kind: 'create_expense', fields: exp('hsg'), reply: '', summary: '' }, idleState(), ctx, said('Paid the Finca Santa Gertrudis gardener 300 by transfer today'), {});
  for (const answer of ['Santa Gertrudis', 'Finca Santa Gertrudis', 'Gertrudis', 'hsg']) {
    const again = applyAnswer(Object.assign({}, first.state, { field: 'house_id' }), 'house_id', answer, ctx);
    assert.equal(again && again.ask && again.ask.text, closedQ('Finca Santa Gertrudis'), answer);
    assert.deepEqual(again.ask.options.map(o => o.label), ['Eulalia', 'Jondal']);
  }
  const ok = applyAnswer(Object.assign({}, first.state, { field: 'house_id' }), 'house_id', 'Eulalia', ctx);
  assert.ok(ok && !ok.ask); assert.equal(ok.state.draft.house_id, 'hse');
  const done = finalize({ kind: 'create_expense', reply: '', fields: {} }, ok.state, ctx, said('Paid the Finca Santa Gertrudis gardener 300 by transfer today').concat([{ role: 'user', text: 'Answer to "' + closedQ('Finca Santa Gertrudis') + '" (house_id): Eulalia' }]), {}).proposal;
  assert.equal(done.fields.house_id, 'hse'); assert.equal(done.done, true, JSON.stringify(done.question));
});

test('in an open villa\'s chat: a closed villa named in passing asks, also with "this villa" or "here" (round 5: he taps)', () => {
  const ctx = ctxOf(SANTA, { activeHouse: 'hj' });
  for (const w of ['Same cleaner as at Finca Santa Gertrudis, paid Maria 300 for the cleaning of this villa', 'Same cleaner as at Finca Santa Gertrudis, paid Maria 300 for the cleaning', 'Here is the Finca Santa Gertrudis gardener invoice, 300', 'Paid Maria 300 for the Gertrudis cleaning'])
    asked(run(ctx, 'create_expense', Object.assign(exp('hj'), { vendor: 'Maria' }), w), 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']);
  // in French and Spanish ("cette villa", "esta villa")
  for (const [language, w] of [['French', 'Même femme de ménage qu’à Finca Santa Gertrudis, payé Maria 300 pour le ménage de cette villa'], ['Spanish', 'La misma limpiadora que en Finca Santa Gertrudis, pagué a Maria 300 por la limpieza de esta villa']]) {
    const p = run(Object.assign({}, ctx, { language }), 'create_expense', exp('hj'), w);
    assert.equal(p.fields.house_id, null, w); assert.equal(p.question && p.question.field, 'house_id', w); assert.equal(p.done, false, w);
  }
  // "here" / "ici" / "aquí" alone do not say the villa (round 4): asked
  for (const [language, w] of [['English', 'Same cleaner as at Finca Santa Gertrudis, paid Maria 300 for the cleaning here'], ['French', 'Même femme de ménage qu’à Finca Santa Gertrudis, payé Maria 300 pour le ménage ici'], ['Spanish', 'La misma limpiadora que en Finca Santa Gertrudis, pagué a Maria 300 por la limpieza aquí']]) {
    const p = run(Object.assign({}, ctx, { language }), 'create_expense', exp('hj'), w);
    assert.equal(p.fields.house_id, null, w); assert.equal(p.question && p.question.field, 'house_id', w);
  }
  // "aca" or "ici" inside a longer word is not "here" ("acaba": she has just been paid)
  const sp = Object.assign({}, ctx, { language: 'Spanish' });
  const acaba = run(sp, 'create_expense', exp('hj'), 'La limpiadora de Finca Santa Gertrudis acaba de cobrar 300');
  assert.equal(acaba.fields.house_id, null, JSON.stringify(acaba.fields)); assert.equal(acaba.question && acaba.question.field, 'house_id');
  // an open villa he names besides the closed one is not taken either: asked (round 5)
  for (const model of ['hsg', 'hse', null]) asked(run(ctxOf(SANTA), 'create_expense', exp(model), 'Same cleaner as at Finca Santa Gertrudis, paid Maria 300 for the cleaning at Villa Santa Eulalia'), 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']);
});

test('money that no stay takes is not filed in the closed villa; money on one of its stays keeps it', () => {
  const ctx = ctxOf(SANTA, { bookings: [{ id: 'v6', guest_name: 'Petrov family', house_id: 'hsg', arrival: '2026-11-20', departure: '2026-11-27', status: 'confirmed', rent_cents: 5000000, payments: [{ id: 'p1', label: 'Deposit', amount: 2000000, received: '2026-10-01' }], source: 'manual' }] });
  asked(run(ctx, 'record_payment', { no_stay: true, guest_name: 'Film shoot', amount: 2500, house_id: 'hsg', date: TODAY, method: 'transfer' }, 'Film shoot paid 2500 for Finca Santa Gertrudis'), 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']);
  asked(run(ctx, 'record_payment', { guest_name: 'Film shoot', amount: 2500, house_id: 'hse', date: TODAY, method: 'transfer' }, 'Film shoot paid 2500 for Santa Gertrudis'), 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']);
  const pay = run(ctx, 'record_payment', { booking_id: 'v6', guest_name: 'Petrov family', amount: 30000, method: 'transfer', date: TODAY }, 'The Petrovs paid the 30,000 balance for their Finca Santa Gertrudis stay');
  assert.equal(pay.fields.booking_id, 'v6'); assert.equal(pay.fields.house_id, 'hsg', 'the stay keeps its villa');
  assert.ok(!pay.question || pay.question.field !== 'house_id', JSON.stringify(pay.question));
});

test('a stay moved to an open villa the model picked while he names the closed one is asked', () => {
  const ctx = ctxOf(SANTA, { bookings: [{ id: 'b2', guest_name: 'Familia Ricci', house_id: 'hj', arrival: '2027-06-01', departure: '2027-06-08', status: 'confirmed', rent_cents: 800000, payments: [], source: 'manual' }] });
  const p = run(ctx, 'update_booking', { booking_id: 'b2', house_id: 'hse' }, 'Move the Riccis to Santa Gertrudis');
  assert.equal(p.question && p.question.text, closedQ('Finca Santa Gertrudis'), JSON.stringify(p));
  assert.ok(!p.fields.house_id);
  const ok = run(ctx, 'update_booking', { booking_id: 'b2', house_id: 'hse' }, 'Move the Riccis to Eulalia');
  assert.equal(ok.fields.house_id, 'hse');
});
