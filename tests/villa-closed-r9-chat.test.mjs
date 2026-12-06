// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 9, through the real chat screen and the
// real Worker /ai/intake (the assistant in use on live); only the model is played (tests/villa-closed-r6-chat-kit.mjs,
// one conversation per process), as the [STATE] prompt asks: his answer to the open question comes back as the complete
// draft with the field asked filled, revises_draft left out, the villa his words name filled in. Checks of round 8:
// round 8 read any also-word in that answer (also, as well, también) as the start of a new record, also when it only
// tells more about the same payee or guest, dropped the closed villa's question still owed and the villa he tapped, and
// wrote the model's Jondal with no question:
//   "Paid the Can Vell builder 650000 by transfer today" -> "What is the total?" -> "No 65000, he also did the Jondal
//   job": Builder 65,000 € written on Jondal;
//   tap Nou -> "How much was it?" -> "300, he does the Jondal garden as well": Gardener 300 € written on Jondal;
//   Spanish "300, también trabaja en Jondal": the same;
//   the Webers' rent answered "Sorry, 60000, they also stayed at Jondal last year": the Webers' stay on Jondal;
//   "No 65000, it was Toni, he is also cheaper than the Jondal builder": Toni 65,000 € on Jondal;
//   and, with no also-word, "The Jondal pool man got 200 by transfer" after his tap of Nou, the model giving only the
//   payee and the amount: Pool man 200 € written on Nou (check B, minor 1).
// Round 9: the closed villa is still asked, another villa than his tap is asked, nothing is written before his tap.
// Each test fails on round 8 (wip/round5/villa8.patch) and on HEAD, and passes after the change.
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
const ex = (h, vendor, amount, more) => ({ kind: 'create_expense', fields: Object.assign({ house_id: h, vendor, category: 'repairs', amount, method: 'transfer', date: 'TODAY' }, more || {}) });
const garden = { category: 'garden' };

test('the total asked first, then "he also did the Jondal job" or another name with "also": Can Vell\'s question is still asked, nothing is written before he taps (checks of round 8)', () => {
  for (const [what, words, answer, written] of [['the same builder', 'No 65000, he also did the Jondal job', ex('JON', 'Builder', 65000), ['Builder', 6500000, 'Nou']],
    ['Toni', 'No 65000, it was Toni, he is also cheaper than the Jondal builder', ex('JON', 'Toni', 65000), ['Toni', 6500000, 'Nou']]]) {
    const o = run([{ say: 'Paid the Can Vell builder 650000 by transfer today', models: [ex('VELL', 'Builder', 650000)] }, { say: words, models: [answer] }, { confirm: 1 }, { tap: 'Nou' }, { confirm: 1 }]);
    assert.equal(o.steps[0].said, '650,000 € for one invoice does not look right. What is the total?', what);
    asked(o.steps[1], what, closedQ); asked(o.steps[2], what + ', Confirm', closedQ);
    assert.equal(o.steps[3].cards.length, 1, what + ': ' + JSON.stringify(o.steps[3]));
    assert.ok(/Villa ?Can Vell Nou/.test(o.steps[3].cards[0]), what + ': ' + o.steps[3].cards[0]);
    assert.deepEqual(o.exps, [written], what + ': written once, on the villa he tapped');
  }
});

test('after his tap of Nou, "300, he does the Jondal garden as well" (and the Spanish "también trabaja en Jondal") with the model on Jondal is asked, then his tap decides (checks of round 8)', () => {
  for (const [what, first, payee, words] of [['as well', 'Paid the Can Vell gardener by transfer today', 'Gardener', '300, he does the Jondal garden as well'],
    ['también', 'Pagué al jardinero de Can Vell por transferencia hoy', 'Jardinero', '300, también trabaja en Jondal']]) {
    const o = run([{ say: first, models: [ex('VELL', payee, undefined, garden)] }, { tap: 'Nou' }, { say: words, models: [ex('JON', payee, 300, garden)] }, { confirm: 1 }, { tap: 'Nou' }, { confirm: 1 }]);
    asked(o.steps[0], what, closedQ);
    assert.equal(o.steps[1].said, 'How much was it?', what);
    asked(o.steps[2], what, plainQ); asked(o.steps[3], what + ', Confirm', plainQ);
    assert.equal(o.steps[4].cards.length, 1, what + ': ' + JSON.stringify(o.steps[4]));
    assert.ok(/Villa ?Can Vell Nou/.test(o.steps[4].cards[0]), what + ': ' + o.steps[4].cards[0]);
    assert.deepEqual(o.exps, [[payee, 30000, 'Nou']], what);
  }
});

test('the rent asked first, then "Sorry, 60000, they also stayed at Jondal last year": Can Vell\'s question is still asked, the stay goes where he taps (checks of round 8)', () => {
  const stay = (h, guest, rent) => ({ kind: 'create_booking', fields: { house_id: h, guest_name: guest, arrival: '2027-07-10', departure: '2027-07-17', rent, source_channel: 'direct', agency_name: null, friend: false } });
  const o = run([{ say: 'Book the Webers at Can Vell 10 to 17 July 2027 for 600000 direct, paying guests', models: [stay('VELL', 'Webers', 600000)] },
    { say: 'Sorry, 60000, they also stayed at Jondal last year', models: [stay('JON', 'Webers', 60000)] }, { confirm: 1 }, { tap: 'Nou' }, { confirm: 1 }]);
  assert.equal(o.steps[0].said, '600,000 € for one stay does not look right. What is the rent?');
  asked(o.steps[1], 'the Webers', closedQ); asked(o.steps[2], 'the Webers, Confirm', closedQ);
  assert.equal(o.steps[3].cards.length, 1, JSON.stringify(o.steps[3]));
  assert.ok(/Villa ?Can Vell Nou/.test(o.steps[3].cards[0]), o.steps[3].cards[0]);
  assert.deepEqual(o.books, [['Webers', 6000000, 'Nou']]);
});

test('after his tap of Nou, "The Jondal pool man got 200 by transfer" to "How much was it?", the model giving only the payee and the amount: asked, then his tap of Jondal writes it there (check of round 8, B, minor 1)', () => {
  const o = run([{ say: 'Paid the Can Vell gardener by transfer today', models: [ex('VELL', 'Gardener', undefined, garden)] }, { tap: 'Nou' },
    { say: 'The Jondal pool man got 200 by transfer', models: [{ kind: 'create_expense', fields: { vendor: 'Pool man', amount: 200 } }] }, { confirm: 1 }, { tap: 'Jondal' }, { confirm: 1 }]);
  assert.equal(o.steps[1].said, 'How much was it?');
  asked(o.steps[2], 'the pool man', plainQ); asked(o.steps[3], 'the pool man, Confirm', plainQ);
  assert.equal(o.steps[4].cards.length, 1, JSON.stringify(o.steps[4]));
  assert.ok(/Villa ?Cala Jondal/.test(o.steps[4].cards[0]), o.steps[4].cards[0]);
  assert.deepEqual(o.exps, [['Pool man', 20000, 'Jondal']]);
});
