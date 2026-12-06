// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 10, through the real chat screen and the
// real Worker /ai/intake (the assistant in use on live); only the model is played (tests/villa-closed-r6-chat-kit.mjs,
// one conversation per process). Checks of round 9: a word list still decided the villa. His reply to the record's own
// open question with an also-word that only tells more about the same record, and the model's Jondal, was written on
// Jondal with no question:
//   (a) "Paid the Can Vell builder 650000 by transfer today" -> "What is the total?" -> "No 65000, we paid the same at
//       Jondal too" (the model only rewords the payee: "Construction work"): 65,000 € written on Jondal;
//   (c) tap Nou -> "How much was it?" -> "300, we paid the same at Jondal too" (the model: "Garden service"): 300 € on
//       Jondal against his tap;
//   check A: "Pedro got 300 too, like at Jondal": Pedro 300 € on Jondal; (h) "Non, 65000, c'était Toni, le maçon que
//   j'ai aussi payé à Jondal": Toni 65,000 € on Jondal;
//   minor: "Also paid the Jondal gardener 200" after his tap of Nou, the model keeping Nou: written on Nou.
// Round 10 (rule 2: ask, never guess): asked, whatever the model says of revises_draft; nothing is written before his
// tap; after it, written once, on the villa he tapped. A new record the model marks as new, its villa named by his
// words, keeps its card. Each test fails on round 9 (wip/round5/villa9.patch) and on HEAD, and passes after the change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = fileURLToPath(new URL('./villa-closed-r6-chat-kit.mjs', import.meta.url));
const run = steps => {
  const r = spawnSync(process.execPath, [KIT, JSON.stringify(steps)], { encoding: 'utf8', timeout: 120000 });
  const line = String(r.stdout || '').split('\n').reverse().find(l => l.startsWith('RESULT '));
  assert.ok(line, 'no result: ' + String(r.stdout || '').slice(-600) + String(r.stderr || '').slice(-600));
  const o = JSON.parse(line.slice(7)); assert.ok(!o.error, o.error); return o;
};
const closedQ = 'Can Vell is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?';
const plainQ = 'Which villa is this for?';
const asked = (seen, what, text) => {
  assert.equal(seen.said, text, what + ': ' + JSON.stringify(seen));
  assert.deepEqual(seen.chips, ['Nou', 'Jondal'], what + ': the open villas are the buttons');
  assert.equal(seen.cards.length, 0, what + ': no card before his tap: ' + JSON.stringify(seen.cards));
};
const oneCard = (seen, what, villa) => {
  assert.equal(seen.cards.length, 1, what + ': ' + JSON.stringify(seen));
  assert.ok(new RegExp(villa === 'Jondal' ? 'Villa ?Villa Cala Jondal' : 'Villa ?Can Vell Nou').test(seen.cards[0]), what + ': ' + seen.cards[0]);
};
const ex = (h, vendor, amount, more) => ({ kind: 'create_expense', fields: Object.assign({ house_id: h, vendor, category: 'repairs', method: 'transfer', date: 'TODAY' }, amount == null ? {} : { amount }, more || {}) });
const garden = { category: 'garden' };
const flagged = (m, flag) => Object.assign({}, m, flag);

test('the total asked first, then "No 65000, we paid the same at Jondal too" (the model rewording the payee) or the French maçon: Can Vell\'s question, nothing written before his tap (check B of round 9, (a) and (h))', () => {
  for (const [what, first, payee, words, answer, flag] of [
    ['(a)', 'Paid the Can Vell builder 650000 by transfer today', 'Builder', 'No 65000, we paid the same at Jondal too', ex('JON', 'Construction work', 65000), {}],
    ['(h), revises_draft false', "J'ai payé le maçon de Can Vell 650000 par virement aujourd'hui", 'Maçon', "Non, 65000, c'était Toni, le maçon que j'ai aussi payé à Jondal", ex('JON', 'Toni', 65000), { revises_draft: false }]]) {
    const o = run([{ say: first, models: [ex('VELL', payee, 650000)] }, { say: words, models: [flagged(answer, flag)] }, { confirm: 1 }, { tap: 'Nou' }, { confirm: 1 }]);
    assert.ok(/650[,.\s]?000 € /.test(o.steps[0].said) && /\?$/.test(o.steps[0].said), what + ': ' + o.steps[0].said);
    asked(o.steps[1], what, closedQ); asked(o.steps[2], what + ', Confirm', closedQ);
    oneCard(o.steps[3], what, 'Nou');
    assert.deepEqual(o.exps, [[answer.fields.vendor, 6500000, 'Nou']], what + ': written once, on the villa he tapped');
  }
});

test('after his tap of Nou, "300, we paid the same at Jondal too" and "Pedro got 300 too, like at Jondal" with the model on Jondal are asked, flag or not; his tap decides (check B (c), check A (1))', () => {
  for (const [what, words, answer, flag] of [['(c)', '300, we paid the same at Jondal too', ex('JON', 'Garden service', 300, garden), {}],
    ['check A, revises_draft false', 'Pedro got 300 too, like at Jondal', ex('JON', 'Pedro', 300, garden), { revises_draft: false }]]) {
    const o = run([{ say: 'Paid the Can Vell gardener by transfer today', models: [ex('VELL', 'Gardener', undefined, garden)] }, { tap: 'Nou' },
      { say: words, models: [flagged(Object.assign({}, answer, { reply: 'Done, 300 at Jondal.' }), flag)] }, { confirm: 1 }, { tap: 'Nou' }, { confirm: 1 }]);
    asked(o.steps[0], what, closedQ);
    assert.equal(o.steps[1].said, 'How much was it?', what);
    asked(o.steps[2], what, plainQ); asked(o.steps[3], what + ', Confirm', plainQ);
    assert.ok(!o.bubbles.some(b => b.includes('Done, 300 at Jondal.')), what + ': the model\'s reply is never shown');
    oneCard(o.steps[4], what, 'Nou');
    assert.deepEqual(o.exps, [[answer.fields.vendor, 30000, 'Nou']], what + ': written once, where he tapped');
  }
});

test('his words start another record in another villa than his tap while the model keeps Nou: asked, then written once where he taps; a new record the model marks as new keeps its Jondal card (rule 2; check A, minor 1)', () => {
  const o = run([{ say: 'Paid the Can Vell gardener by transfer today', models: [ex('VELL', 'Gardener', undefined, garden)] }, { tap: 'Nou' },
    { say: 'Also paid the Jondal gardener 200', models: [ex('NOU', 'Gardener', 200, garden)] }, { confirm: 1 }, { tap: 'Jondal' }, { confirm: 1 }]);
  asked(o.steps[2], 'the Jondal gardener', plainQ); asked(o.steps[3], 'Confirm', plainQ);
  oneCard(o.steps[4], 'his tap', 'Jondal');
  assert.deepEqual(o.exps, [['Gardener', 20000, 'Jondal']], 'written once, on Jondal, where he tapped');
  const k = run([{ say: 'Paid the Can Vell gardener by transfer today', models: [ex('VELL', 'Gardener', undefined, garden)] }, { tap: 'Nou' },
    { say: 'Also paid the Jondal pool man 200 by transfer', models: [flagged(ex('JON', 'Pool man', 200, { category: 'pool' }), { revises_draft: false })] }, { confirm: 1 }]);
  oneCard(k.steps[2], 'the pool man, revises_draft false', 'Jondal');
  assert.deepEqual(k.exps, [['Pool man', 20000, 'Jondal']]);
  // (when the Worker sets the new record aside and asks the open question again, the record stays as it was: his tap of
  // Nou is kept, not dropped behind "Through an agency, or direct?")
  const b = run([{ say: 'Book the Webers at Can Vell 10 to 17 July 2027 for 60000', models: [{ kind: 'create_booking', fields: { house_id: 'VELL', guest_name: 'Webers', arrival: '2027-07-10', departure: '2027-07-17', rent: 60000 } }] }, { tap: 'Nou' },
    { say: 'Also book the Smiths at Jondal 1 to 8 August 2027 for 50000, direct', models: [{ kind: 'create_booking', revises_draft: false, fields: { house_id: 'JON', guest_name: 'Smiths', arrival: '2027-08-01', departure: '2027-08-08', rent: 50000, source_channel: 'direct' } }] },
    { say: 'Direct', models: [{ kind: 'create_booking', fields: { guest_name: 'Webers', source_channel: 'direct' } }] }, { confirm: 1 }]);
  assert.equal(b.steps[2].said, 'Through an agency, or direct?', 'the open question again: ' + JSON.stringify(b.steps[2]));
  oneCard(b.steps[3], 'the Webers, direct', 'Nou');
  assert.deepEqual(b.books, [['Webers', 6000000, 'Nou']], 'the Webers written once, on Nou, where he tapped');
});

test('"no, Nou" and "not Jondal, Nou" typed to the question answer it, even with the model on Jondal: written once on Nou; "not Jondal" alone is asked again (rule 3; check A, minor 2)', () => {
  const G300 = ex('VELL', 'Gardener', 300, garden);
  for (const typed of ['no, Nou', 'not Jondal, Nou']) {
    const o = run([{ say: 'Paid the Can Vell gardener 300 by transfer today', models: [G300] }, { say: typed, models: [ex('JON', 'Gardener', 300, garden)] }, { confirm: 1 }]);
    asked(o.steps[0], typed, closedQ);
    oneCard(o.steps[1], typed, 'Nou');
    assert.deepEqual(o.exps, [['Gardener', 30000, 'Nou']], typed + ': written once, on Nou');
  }
  const a = run([{ say: 'Paid the Can Vell gardener 300 by transfer today', models: [G300] }, { say: 'not Jondal', models: [ex('JON', 'Gardener', 300, garden)] }, { confirm: 1 }]);
  asked(a.steps[1], 'not Jondal', plainQ); asked(a.steps[2], 'not Jondal, Confirm', plainQ);
  assert.deepEqual(a.exps, [], 'nothing written');
});
