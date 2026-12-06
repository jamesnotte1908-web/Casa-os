// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 4, in the assistant in use on live
// (site/assistant-core.js, the same file in the Worker). Checker B of round 3 found a guess (rule 2): in finalize's
// closed-villa rule, once the closed villa's words were taken out, ANY open villa named anywhere in the message became the
// villa of a record he said was for the closed villa: named in passing ("he is also starting at Jondal next week"), with a
// no ("not the Jondal one"), as a town or a shop ("he lives in Santa Eulalia", "Ferreteria Eulalia"), as background ("like
// we did at Jondal"), or for ANOTHER record of the same message (the Worker finalizes each record of a message with the
// whole message: "Paid the Can Vell gardener 300 and the Jondal pool man 200" put the gardener on Jondal). Round 4 read
// the words around the closed villa's name instead, and that failed on new sentences too (a correction to the closed
// villa, "sorry not Jondal but Can Vell", was read as an aside and the record went on Jondal). Round 5, one rule:
//   * a new record (stay, expense, job, money of no stay) whose message names a closed villa, whose words fit one, or that
//     the model put in one, asks "Which villa is this for?" with the open villas as buttons; no open villa is taken from
//     the words or from the chat, whatever else they say ("not", "here", "this villa", "for Nou", a correction): he taps;
//   * it says "X is closed, ... Which villa is this for?" when his words clearly name one closed villa; a word the closed
//     villa only shares with an open one ("the Santa gardener") asks the plain question;
//   * every new record of such a message asks on its own.
// Each test fails before the change (on HEAD there is no closed villa at all; on round 3 the open villa named elsewhere
// won; on round 4 an open villa was still taken from the record's own words).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const { buildContext, finalize, idleState, applyAnswer } = await site('assistant-core.js');
const TODAY = '2026-12-05';
const V = [{ id: 'hv', name: 'Can Vell', short_name: 'Vell', closed: true }, { id: 'hn', name: 'Can Vell Nou', short_name: 'Nou' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }];
const S = [{ id: 'hsg', name: 'Finca Santa Gertrudis', short_name: 'Gertrudis', closed: true }, { id: 'hse', name: 'Villa Santa Eulalia', short_name: 'Eulalia' }, { id: 'hj', name: 'Villa Cala Jondal', short_name: 'Jondal' }];
const ctxOf = (houses, extra) => buildContext(Object.assign({ today: TODAY, language: 'English', activeHouse: null, houses, agencies: [], bookings: [], expenses: [], tasks: [], facts: [], guests: [] }, extra || {}), []);
const run = (ctx, kind, fields, words, opts) => finalize({ kind, fields, reply: '', summary: '' }, idleState(), ctx, [{ role: 'user', text: words }], opts || {}).proposal;
const exp = (h, more) => Object.assign({ house_id: h, amount: 300, vendor: 'Gardener', category: 'garden', method: 'transfer', date: TODAY }, more || {});
const closedQ = name => name + ' is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?';
const asked = (p, text, opts, what) => {
  assert.equal(p.done, false, what + ': no card to confirm: ' + JSON.stringify(p.fields));
  assert.equal(p.question && p.question.field, 'house_id', what + ': ' + JSON.stringify(p.question));
  assert.equal(p.question.text, text, what);
  assert.deepEqual(p.question.options.map(o => o.label), opts, what + ': the open villas are the buttons');
  assert.ok(!p.fields.house_id, what + ': no villa is put in for him: ' + p.fields.house_id);
};
const kept = (p, id, what) => { assert.equal(p.fields.house_id, id, what + ': ' + JSON.stringify(p.question)); assert.ok(!p.question || p.question.field !== 'house_id', what + ': ' + JSON.stringify(p.question)); };

test('an open villa named in passing, with a no, as a town, a shop or background is not the villa of a record he said was for the closed one', () => {
  const cv = ctxOf(V), cs = ctxOf(S);
  for (const w of ['Paid the Can Vell gardener 300, he is also starting at Jondal next week', 'Paid the Can Vell gardener 300, same guy who does Jondal', 'Paid the Can Vell gardener 300, not the Jondal one', 'Paid the Can Vell gardener 300 by transfer today, not the Jondal one'])
    for (const model of ['hv', 'hj', null]) asked(run(cv, 'create_expense', exp(model), w), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ' / model ' + model);
  for (const model of ['hsg', 'hse', null]) {
    asked(run(cs, 'create_expense', exp(model), 'Paid the Gertrudis gardener 300 by transfer today, he lives in Santa Eulalia'), closedQ('Finca Santa Gertrudis'), ['Eulalia', 'Jondal'], 'town / ' + model);
    asked(run(cs, 'create_expense', exp(model, { vendor: 'Ferreteria Eulalia', amount: 120, category: 'maintenance_repairs' }), 'Bought a new gate lock for Gertrudis at Ferreteria Eulalia, 120'), closedQ('Finca Santa Gertrudis'), ['Eulalia', 'Jondal'], 'shop / ' + model);
  }
  asked(run(cv, 'create_task', { house_id: 'hj', title: 'Fix the gate' }, 'Fix the gate at Can Vell like we did at Jondal'), closedQ('Can Vell'), ['Nou', 'Jondal'], 'a job, a likeness');
  asked(run(cv, 'create_booking', { house_id: 'hj', guest_name: 'Webers', arrival: '2027-07-10', departure: '2027-07-17', rent: 60000, agency_id: 'direct' }, 'Book the Webers at Can Vell 10 to 17 July 2027 for 60000 direct, the same family who stayed at Jondal last year'), closedQ('Can Vell'), ['Nou', 'Jondal'], 'a booking of 60,000');
  // an open villa he names besides the closed one is not taken either (round 5): he taps
  for (const model of ['hsg', 'hse', null]) asked(run(cs, 'create_expense', exp(model, { vendor: 'Maria', category: 'cleaning' }), 'Same cleaner as at Finca Santa Gertrudis, paid Maria 300 for the cleaning at Villa Santa Eulalia'), closedQ('Finca Santa Gertrudis'), ['Eulalia', 'Jondal'], 'its own villa / ' + model);
  // "Can Vell Nou" does not name Can Vell: taken, unless the model put it in Can Vell (then asked plainly)
  for (const model of ['hn', null]) kept(run(cv, 'create_expense', exp(model), 'Paid the Can Vell Nou gardener 300'), 'hn', '"Can Vell Nou" is the longest name there / ' + model);
  asked(run(cv, 'create_expense', exp('hv'), 'Paid the Can Vell Nou gardener 300'), 'Which villa is this for?', ['Nou', 'Jondal'], 'the model put it in Can Vell');
});

test('several records in one message that names a closed villa: every new record asks (round 5)', () => {
  // (the Worker finalizes every record of a message with the whole message; each knows the others: opts.siblings for
  // a record beside the main one, extra_proposals for the main one)
  const cv = ctxOf(V), words = 'Paid the Can Vell gardener 300 and the Jondal pool man 200';
  const gard = h => exp(h), pool = h => exp(h, { vendor: 'Pool man', amount: 200, category: 'pool' });
  const main = (f, w, extras) => finalize({ kind: 'create_expense', fields: f, reply: '', summary: '', extra_proposals: extras.map(x => ({ kind: 'create_expense', summary: '', fields: x })) }, idleState(), cv, [{ role: 'user', text: w }], {}).proposal;
  const side = (f, w, sib) => run(cv, 'create_expense', f, w, { siblings: sib });
  for (const model of ['hv', 'hj', null]) {
    asked(main(gard(model), words, [pool('hj')]), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the gardener (main) / model ' + model);
    asked(side(gard(model), words, [pool('hj')]), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the gardener (beside) / model ' + model);
  }
  // the pool man too: an extra question, never a guess
  asked(side(pool('hj'), words, [gard('hv')]), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the pool man beside the gardener');
  asked(side(pool(null), words, [gard('hv')]), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the pool man, no villa from the model');
  asked(main(pool('hj'), words, [gard('hv')]), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the pool man as the main record');
  // the other way round, and with the open villa's whole name (round 3 filed both on Jondal: "Villa Cala Jondal" won the
  // whole message)
  for (const w of ['Paid the Jondal pool man 200 and the Can Vell gardener 300', 'Paid the Villa Cala Jondal pool man 200 and the Can Vell gardener 300']) {
    asked(main(pool('hj'), w, [gard('hv')]), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ': the pool man');
    asked(side(gard('hv'), w, [pool('hj')]), closedQ('Can Vell'), ['Nou', 'Jondal'], w + ': the gardener');
  }
  // the model put both on Jondal: the gardener is still asked (its own words name Can Vell)
  asked(side(gard('hj'), words, [pool('hj')]), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the gardener the model put on Jondal');
  // a booking at Nou beside the gardener: both ask
  const both = 'Paid the Can Vell gardener 300; also book the Smiths at Nou 1 to 8 August 2027 for 40000', smiths = { house_id: 'hn', guest_name: 'Smiths', arrival: '2027-08-01', departure: '2027-08-08', rent: 40000, agency_id: 'direct' };
  asked(run(cv, 'create_expense', exp('hv'), both), closedQ('Can Vell'), ['Nou', 'Jondal'], 'gardener beside a booking');
  asked(run(cv, 'create_booking', smiths, both, { siblings: [gard('hv')] }), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the booking at Nou');
  // a record whose part cannot be told, its villa said apart ("it was for Can Vell"), finalized alone: asked
  asked(side(exp('hj', { vendor: null, amount: 250, category: 'other' }), words, [gard('hv')]), closedQ('Can Vell'), ['Nou', 'Jondal'], 'a record whose part is unknown');
  asked(run(cv, 'create_expense', pool('hj'), 'Paid the Jondal pool man 200, it was for Can Vell'), closedQ('Can Vell'), ['Nou', 'Jondal'], 'its villa said apart');
  asked(run(cv, 'create_expense', pool('hj'), words), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the pool man finalized as if alone');
  asked(side(pool('hj'), 'Paid the Can Vell gardener 300 and the pool man 200 not at Jondal', [gard('hv')]), closedQ('Can Vell'), ['Nou', 'Jondal'], 'the pool man, Jondal with a no');
});

test('in an open villa\'s chat: a closed villa named asks, with "here" in any sense and with "this villa" (en, fr, es, nl, de) too (round 5)', () => {
  const base = ctxOf(V, { activeHouse: 'hj' });
  const lang = l => Object.assign({}, base, { language: l });
  for (const [l, w] of [['English', 'Paid the Can Vell gardener 300, receipt here'], ['English', 'Paid the Can Vell gardener 300, I have the invoice here somewhere'], ['English', 'Paid the Can Vell gardener 300 - here we go again with the hedges'],
    ['English', 'Here: paid the Can Vell gardener 300 by transfer'], ['English', 'Paid the Can Vell gardener 300 cash, from here on he is paid monthly'], ['French', 'Payé le jardinier de Can Vell 300, d’ici vendredi'],
    ['Spanish', 'Pagué 300 al jardinero de Can Vell en efectivo, de aquí al lunes'], ['Spanish', 'Pagué 300 al jardinero de Can Vell, te dejo aquí la factura']]) {
    const p = run(lang(l), 'create_expense', exp('hj'), w);
    assert.equal(p.done, false, w); assert.equal(p.question && p.question.field, 'house_id', w); assert.ok(!p.fields.house_id, w);
  }
  for (const [l, w] of [['English', 'Same gardener as at Can Vell, paid him 300 for the hedges of this villa'], ['French', 'Même jardinier qu’à Can Vell, payé 300 pour les haies de cette villa'],
    ['Spanish', 'El mismo jardinero que en Can Vell, le pagué 300 por los setos de esta villa'], ['English', 'Zelfde tuinman als in Can Vell, 300 betaald voor deze villa'], ['English', 'Gleicher Gärtner wie in Can Vell, 300 bezahlt für diese Villa']]) {
    const p = run(lang(l), 'create_expense', exp('hj'), w);
    assert.equal(p.done, false, w); assert.equal(p.question && p.question.field, 'house_id', w); assert.ok(!p.fields.house_id, w);
  }
  // the chat's villa named by its own name beside the closed one: asked too; "this villa" said with a no
  asked(run(base, 'create_expense', exp('hj'), 'Same gardener as at Can Vell, paid him 300 for Jondal'), closedQ('Can Vell'), ['Nou', 'Jondal'], 'its own name');
  asked(run(base, 'create_expense', exp('hj'), 'Paid the Can Vell gardener 300, not for this villa'), closedQ('Can Vell'), ['Nou', 'Jondal'], 'not this villa');
});

test('a word the closed villa only shares with an open one asks a plain "Which villa is this for?"; its own name says it is closed', () => {
  const cs = ctxOf(S);
  for (const model of ['hsg', 'hse', null]) {
    asked(run(cs, 'create_expense', exp(model), 'Paid the Santa gardener 300'), 'Which villa is this for?', ['Eulalia', 'Jondal'], 'Santa / ' + model);
    asked(run(cs, 'create_expense', exp(model), 'Paid the Gertrudis gardener 300'), closedQ('Finca Santa Gertrudis'), ['Eulalia', 'Jondal'], 'Gertrudis / ' + model);
  }
  const cala = ctxOf([{ id: 'hcj', name: 'Villa Cala Jondal', short_name: 'Jondal', closed: true }, { id: 'hcs', name: 'Cala Salada House', short_name: 'Salada' }, { id: 'hro', name: 'Can Roca', short_name: 'Roca' }]);
  asked(run(cala, 'create_expense', exp('hcs'), 'Cala pool 300'), 'Which villa is this for?', ['Salada', 'Roca'], 'Cala');
  // the answer then goes as before
  const first = finalize({ kind: 'create_expense', fields: exp('hsg'), reply: '', summary: '' }, idleState(), cs, [{ role: 'user', text: 'Paid the Santa gardener 300' }], {});
  const ok = applyAnswer(Object.assign({}, first.state, { field: 'house_id' }), 'house_id', 'Eulalia', cs);
  assert.ok(ok && !ok.ask); assert.equal(ok.state.draft.house_id, 'hse');
  // in French and Spanish
  assert.equal(run(Object.assign({}, cs, { language: 'French' }), 'create_expense', exp('hsg'), 'Payé le jardinier de Santa 300').question.text, 'Pour quelle villa ?');
  assert.equal(run(Object.assign({}, cs, { language: 'Spanish' }), 'create_expense', exp('hsg'), 'Pagué 300 al jardinero de Santa').question.text, '¿Para qué villa?');
});

test('a stay moved while the closed villa is named is asked, whichever way round (round 5); out of its own closed villa it may go', () => {
  const ctx = ctxOf(V, { bookings: [{ id: 'b2', guest_name: 'Familia Ricci', house_id: 'hn', arrival: '2027-06-01', departure: '2027-06-08', status: 'confirmed', rent_cents: 800000, payments: [], source: 'manual' },
    { id: 'v6', guest_name: 'Petrov family', house_id: 'hv', arrival: '2026-11-20', departure: '2026-11-27', status: 'confirmed', rent_cents: 5000000, payments: [], source: 'manual' }] });
  for (const w of ['Move the Riccis to Can Vell, not Jondal', 'Move the Riccis to Jondal, not Can Vell']) {
    const p = run(ctx, 'update_booking', { booking_id: 'b2', house_id: 'hj' }, w);
    assert.equal(p.question && p.question.text, closedQ('Can Vell'), w + ': ' + JSON.stringify(p)); assert.ok(!p.fields.house_id, w);
  }
  assert.equal(run(ctx, 'update_booking', { booking_id: 'b2', house_id: 'hj' }, 'Move the Riccis to Jondal').fields.house_id, 'hj');
  const out = run(ctx, 'update_booking', { booking_id: 'v6', house_id: 'hn' }, 'Move the Petrovs from Can Vell to Nou');
  assert.equal(out.fields.house_id, 'hn', JSON.stringify(out.question));
});
