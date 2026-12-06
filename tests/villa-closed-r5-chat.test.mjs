// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 5, through the real chat screen and the
// real Worker /ai/intake (the assistant in use on live); only the model is played (tests/villa-closed-r4-chat-kit.mjs,
// one conversation per process). Checker B of round 4 found a guess (rule 2): when he corrected the villa to the closed
// one ("Paid the gardener 300 for Jondal, sorry not Jondal but Can Vell", "no it was Can Vell", "or rather Can Vell",
// "Can Vell instead", "no perdón Can Vell", a booking "no I mean Can Vell") or said "the same for Can Vell" for a second
// record, the card went on Jondal, the open villa he had named first, and Confirm wrote it there. Round 5 has one rule:
// a new record whose message names a closed villa (or that the model put in one) asks "Which villa is this for?" with
// the open villas as buttons, every record of the message on its own, and nothing is written before he taps. His typed
// answer is read only when it is an open villa's name: "not Jondal" asks again. Each test fails before the change (on
// HEAD there is no closed villa: the record is simply filed; on round 4 it went on Jondal).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = fileURLToPath(new URL('./villa-closed-r4-chat-kit.mjs', import.meta.url));
const run = (sc, env) => {
  const r = spawnSync(process.execPath, [KIT, sc], { encoding: 'utf8', timeout: 90000, env: Object.assign({}, process.env, env || {}) });
  const line = String(r.stdout || '').split('\n').reverse().find(l => l.startsWith('RESULT '));
  assert.ok(line, sc + ' printed no result: ' + String(r.stdout || '').slice(-600) + String(r.stderr || '').slice(-600));
  const o = JSON.parse(line.slice(7)); assert.ok(!o.error, sc + ': ' + o.error); return o;
};
const closedQ = v => v + ' is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?';
const asked = (seen, what) => {
  assert.ok(seen.said.endsWith(closedQ('Can Vell')), what + ': ' + JSON.stringify(seen));
  assert.deepEqual(seen.chips, ['Nou', 'Jondal'], what + ': the open villas are the buttons');
  assert.deepEqual(seen.cards, [], what + ': no card before he taps');
};

test('he corrects the villa to the closed one: asked which villa, whatever villa the model gave; nothing is written', () => {
  for (const [W, H] of [
    ['Paid the gardener 300 for Jondal by transfer today, sorry not Jondal but Can Vell', 'JON'],
    ['Paid the gardener 300 for Jondal by transfer today, sorry not Jondal but Can Vell', 'VELL'],
    ['Paid the Jondal gardener 300 by transfer today, no it was Can Vell', 'JON'],
    ['Paid the Jondal gardener 300 by transfer today, or rather Can Vell', 'VELL'],
    ['Paid the Jondal gardener 300 by transfer today, Can Vell instead', 'JON'],
    ['Paid the Jondal gardener 300 by transfer today, no it was Can Vell', ''],
    ['Pagué 300 al jardinero de Jondal por transferencia hoy, no perdón Can Vell', 'JON'],
    ['Pagué 300 al jardinero de Jondal por transferencia hoy, no perdón Can Vell', 'VELL']]) {
    const o = run('one', { W, H });
    asked(o.first, W + ' / model ' + (H || 'none'));
    assert.deepEqual(o.exps, [], W + ': nothing written');
  }
});

test('a booking corrected to the closed villa: asked which villa, no booking written', () => {
  for (const [W, H] of [
    ['Book the Webers at Jondal 10 to 17 July 2027 for 60000 direct, sorry not Jondal but Can Vell', 'JON'],
    ['Book the Webers at Jondal 10 to 17 July 2027 for 60000 direct, sorry not Jondal but Can Vell', 'VELL'],
    ['Book the Webers at Jondal 10 to 17 July 2027 for 60000 direct, no I mean Can Vell', 'JON'],
    ['Book the Webers at Jondal 10 to 17 July 2027 for 60000 direct, no I mean Can Vell', 'VELL']]) {
    const o = run('oneBooking', { W, H });
    asked(o.first, W + ' / model ' + H);
    assert.deepEqual(o.books, [], W + ': no booking written');
  }
});

test('"the same for Can Vell": both records asked, one after the other, and each goes where he taps', () => {
  const o = run('twoSame', { W: 'Paid the gardener 300 for Jondal and the same for Can Vell, by transfer today', H1: 'JON', H2: 'VELL', TAPS: 'Jondal,Nou' });
  asked(o.first, 'the first record');
  // after the first tap: the first card on Jondal, the second record asked
  assert.equal(o.taps[0].cards.length, 1, JSON.stringify(o.taps[0]));
  asked(Object.assign({}, o.taps[0], { cards: [] }), 'the second record');
  assert.deepEqual(o.exps, [['Gardener', 30000, 'Jondal'], ['Gardener', 30000, 'open2']]);
});

test('his typed answer to the question: "not Jondal" asks again and writes nothing; "Nou" is Nou', () => {
  for (const [A, H] of [['not Jondal', 'JON'], ['not Jondal', '']]) {
    const o = run('answer', { A, H });
    asked(o.first, 'the gardener');
    assert.ok(o.second.said.endsWith('Which villa is this for?'), A + ': ' + JSON.stringify(o.second));
    assert.deepEqual(o.second.chips, ['Nou', 'Jondal'], A);
    assert.deepEqual(o.second.cards, [], A + ': never a Jondal card');
    assert.deepEqual(o.exps, [], A + ': nothing written');
  }
  const o = run('answer', { A: 'Nou', H: 'NOU' });
  assert.equal(o.second.cards.length, 1, JSON.stringify(o.second));
  assert.deepEqual(o.exps, [['Gardener', 30000, 'open2']]);
});
