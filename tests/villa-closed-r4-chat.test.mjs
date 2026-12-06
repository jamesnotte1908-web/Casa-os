// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 4, through the real chat screen and the
// real Worker /ai/intake (the assistant in use on live); only the model is played (tests/villa-closed-r4-chat-kit.mjs,
// one conversation per process). Checker B of round 3 found a guess (rule 2): once the closed villa's words were taken
// out, ANY open villa named anywhere in the message became the villa of a record he said was for the closed villa:
// named with a no ("not the Jondal one"), as a town ("he lives in Santa Eulalia"), as background ("the same family who
// stayed at Jondal last year"), or for ANOTHER record of the same message ("Paid the Can Vell gardener 300 and the Jondal
// pool man 200": both cards on Jondal), and Confirm wrote it there. Now he is asked which villa (the open villas as
// buttons). Round 5 (one rule: a closed villa in the message, he taps): every new record of such a message is asked, one
// after the other, and no open villa is taken from the words or the chat, not with "here" nor with "this villa". Each
// test fails before the change (the villa was simply taken, or on round 3 the open villa named elsewhere won).
// More conversations of round 5: tests/villa-closed-r5-chat.test.mjs.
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

test('two records in one message naming the closed villa: each is asked, one after the other, and goes where he taps (both orders)', () => {
  // (round 6: each question starts with its record's line, the first one too, so a tap is never meant for the other record)
  const line = { Gardener: '300 € → Gardener · garden', 'Pool man': '200 € → Pool man · pool' };
  for (const [sc, first, second] of [['twoGardenerFirst', /Gardener/, /Pool man/], ['twoPoolFirst', /Pool man/, /Gardener/]]) {
    const o = run(sc);
    assert.equal(o.first.said, line[first.source] + ': ' + closedQ('Can Vell'), sc + ': ' + JSON.stringify(o.first));
    assert.deepEqual(o.first.chips, ['Nou', 'Jondal'], sc + ': the open villas are the buttons');
    assert.deepEqual(o.first.cards, [], sc + ': no card before he taps');
    // the first record's card on the villa he tapped; the second record asked (never a card on a villa he did not tap)
    assert.ok(o.afterTap.cards.some(c => first.test(c)), sc + ': ' + o.afterTap.cards.join(' | '));
    assert.ok(!o.afterTap.cards.some(c => second.test(c)), sc + ': the second record is no card yet: ' + o.afterTap.cards.join(' | '));
    assert.equal(o.afterTap.said, line[second.source] + ': ' + closedQ('Can Vell'), sc + ': ' + o.afterTap.said);
    assert.deepEqual(o.afterTap.chips, ['Nou', 'Jondal'], sc);
    assert.deepEqual(o.exps, [['Gardener', 30000, 'open2'], ['Pool man', 20000, 'Jondal']], sc);
  }
});

test('an open villa named in passing, with a no, as a town or as background is not the villa: he is asked, nothing is written', () => {
  for (const [PAIR, W, closed, chips] of [
    ['vell', 'Paid the Can Vell gardener 300 by transfer today, not the Jondal one', 'Can Vell', ['Nou', 'Jondal']],
    ['vell', 'Paid the Can Vell gardener 300 by transfer today, same guy who does Jondal', 'Can Vell', ['Nou', 'Jondal']],
    ['santa', 'Paid the Gertrudis gardener 300 by transfer today, he lives in Santa Eulalia', 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']],
    ['santa', 'Paid the Gertrudis gardener 300 by transfer today, not the Jondal one', 'Finca Santa Gertrudis', ['Eulalia', 'Jondal']]]) {
    const o = run('passing', { PAIR, W });
    assert.equal(o.first.said, closedQ(closed), W);
    assert.deepEqual(o.first.chips, chips, W);
    assert.deepEqual(o.first.cards, [], W + ': no card to confirm');
    assert.deepEqual(o.exps, [], W + ': nothing written');
  }
  // a booking of 60,000 with the family's earlier villa as background: asked, then written on the villa he taps
  const o = run('booking');
  assert.equal(o.first.said, closedQ('Can Vell')); assert.deepEqual(o.first.cards, []);
  assert.deepEqual(o.books, [['Webers', 6000000, 'open2']]);
});

test('in Jondal\'s own chat: the closed villa\'s gardener is asked about, with "here" in any sense and with "this villa" (round 5)', () => {
  for (const W of ['Paid the Can Vell gardener 300, receipt here', 'Here: paid the Can Vell gardener 300 by transfer', 'Pagué 300 al jardinero de Can Vell, te dejo aquí la factura', 'Same gardener as at Can Vell, paid him 300 for the hedges of this villa']) {
    const o = run('jondalChat', { W });
    assert.deepEqual(o.first.cards, [], W + ': no card');
    assert.deepEqual(o.first.chips, ['Nou', 'Jondal'], W);
    assert.deepEqual(o.exps, [], W);
  }
});
