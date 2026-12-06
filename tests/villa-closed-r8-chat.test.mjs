// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 8, through the real chat screen and the
// real Worker /ai/intake (the assistant in use on live); only the model is played (tests/villa-closed-r6-chat-kit.mjs,
// one conversation per process), as the [STATE] prompt asks: his answer to the open question comes back as the complete
// draft with the field asked filled, revises_draft left out. Checker B of round 7: round 7 read the same record as a new
// one when the model named the payee or guest more precisely in that answer, dropped the closed villa's question still
// owed and the villa he tapped, and the villa his words named in passing was written with no question:
//   "Paid the Can Vell builder 650000 by transfer today" -> "What is the total?" -> "No 65000, it was Toni, he is cheaper
//   than the Jondal builder": Toni 65,000 € written on Jondal;
//   tap Nou -> "How much was it?" -> "300, it was Pedro, not the Jondal guy": Pedro 300 € written on Jondal although he
//   tapped Nou and the model itself sent Nou; the Spanish "jardinero" the model writes "Gardener": the same;
//   the Webers' rent answered "Sorry, 60000, and it is the Wagners, they pay the same as the Joneses at Jondal": the
//   Wagners' stay on Jondal.
// Round 8: an answer to the record's own question is the same record whatever name the model now writes; the closed
// villa is still asked and nothing is written before his tap; his tapped Nou stays. Each test fails on round 7
// (wip/round5/villa7.patch) and on HEAD, and passes after the change.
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
const asked = (seen, what) => {
  assert.equal(seen.said, closedQ, what + ': ' + JSON.stringify(seen));
  assert.deepEqual(seen.chips, ['Nou', 'Jondal'], what + ': the open villas are the buttons');
  assert.equal(seen.cards.length, 0, what + ': no card before his tap: ' + JSON.stringify(seen.cards));
};
const ex = (h, vendor, amount, more) => ({ kind: 'create_expense', fields: Object.assign({ house_id: h, vendor, category: 'repairs', amount, method: 'transfer', date: 'TODAY' }, more || {}) });
const garden = { category: 'garden' };

test('the total asked first, then his answer renames the builder and names Jondal in passing: Can Vell\'s question is still asked, nothing is written before he taps (checker B of round 7)', () => {
  for (const [what, answer] of [['the complete draft', ex(null, 'Toni', 65000)], ['only payee and total', { kind: 'create_expense', fields: { vendor: 'Toni', amount: 65000 } }]]) {
    const o = run([{ say: 'Paid the Can Vell builder 650000 by transfer today', models: [ex('VELL', 'Builder', 650000)] },
      { say: 'No 65000, it was Toni, he is cheaper than the Jondal builder', models: [answer] }, { confirm: 1 }, { tap: 'Nou' }, { confirm: 1 }]);
    assert.equal(o.steps[0].said, '650,000 € for one invoice does not look right. What is the total?');
    asked(o.steps[1], what); asked(o.steps[2], what + ', Confirm');
    assert.equal(o.steps[3].cards.length, 1, what + ': ' + JSON.stringify(o.steps[3]));
    assert.ok(/Villa ?Can Vell Nou/.test(o.steps[3].cards[0]), what + ': ' + o.steps[3].cards[0]);
    assert.deepEqual(o.exps, [['Toni', 6500000, 'Nou']], what + ': written once, on the villa he tapped');
  }
});

test('after his tap of Nou, "300, it was Pedro, not the Jondal guy" to "How much was it?" keeps Nou, also in Spanish when the model translates the payee (checker B of round 7)', () => {
  for (const [what, first, words, answer, written] of [
    ['Pedro, the complete draft', 'Paid the Can Vell gardener by transfer today', '300, it was Pedro, not the Jondal guy', ex('NOU', 'Pedro', 300, garden), ['Pedro', 30000, 'Nou']],
    ['Pedro, only payee and amount', 'Paid the Can Vell gardener by transfer today', '300, it was Pedro, not the Jondal guy', { kind: 'create_expense', fields: { vendor: 'Pedro', amount: 300 } }, ['Pedro', 30000, 'Nou']],
    ['jardinero -> Gardener', 'Pagué al jardinero de Can Vell por transferencia hoy', '300, no el de Jondal', ex('NOU', 'Gardener', 300, garden), ['Gardener', 30000, 'Nou']]]) {
    const o = run([{ say: first, models: [ex('VELL', /Pagu/.test(first) ? 'Jardinero' : 'Gardener', undefined, garden)] }, { tap: 'Nou' }, { say: words, models: [answer] }, { confirm: 1 }]);
    asked(o.steps[0], what);
    assert.equal(o.steps[1].said, 'How much was it?', what);
    assert.equal(o.steps[2].cards.length, 1, what + ': ' + JSON.stringify(o.steps[2]));
    assert.ok(/Villa ?Can Vell Nou/.test(o.steps[2].cards[0]), what + ': his tap stays: ' + o.steps[2].cards[0]);
    assert.deepEqual(o.exps, [written], what);
  }
});

test('the rent asked first, then "it is the Wagners, they pay the same as the Joneses at Jondal": Can Vell\'s question is still asked, the stay goes where he taps (checker B of round 7)', () => {
  const stay = (h, guest, rent) => ({ kind: 'create_booking', fields: { house_id: h, guest_name: guest, arrival: '2027-07-10', departure: '2027-07-17', rent, source_channel: 'direct', agency_name: null } });
  const o = run([{ say: 'Book the Webers at Can Vell 10 to 17 July 2027 for 600000 direct', models: [stay('VELL', 'Webers', 600000)] },
    { say: 'Sorry, 60000, and it is the Wagners, they pay the same as the Joneses at Jondal', models: [stay(null, 'Wagners', 60000)] }, { tap: 'Nou' }, { confirm: 1 }]);
  assert.equal(o.steps[0].said, '600,000 € for one stay does not look right. What is the rent?');
  asked(o.steps[1], 'the Wagners');
  assert.equal(o.steps[2].cards.length, 1, JSON.stringify(o.steps[2]));
  assert.ok(/Villa ?Can Vell Nou/.test(o.steps[2].cards[0]), o.steps[2].cards[0]);
  assert.deepEqual(o.books, [['Wagners', 6000000, 'Nou']]);
});
