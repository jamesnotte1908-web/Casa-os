// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 7, through the real chat screen and the
// real Worker /ai/intake (the assistant in use on live); only the model is played (tests/villa-closed-r6-chat-kit.mjs,
// one conversation per process). Checker B of round 6 found two faults in the rule "the villa he tapped stays":
//   1. a NEW record of the same kind typed while the first one was still asked took the villa he tapped for the first:
//      "Paid the Can Vell gardener by transfer today", tap Nou, then "Also paid the Jondal pool man 200 by transfer" made a
//      Pool man card on Nou, Confirm wrote 200 € on Nou (the same for a job, and for a stay of another family: the
//      Smiths' 50,000 € stay was written on Nou);
//   2. his own correction of the villa after the tap was ignored without a question, under the model's "Moved to
//      Jondal." (checker A: "Changed to Jondal."), and Confirm wrote it on Nou.
// Round 7: a new record starts fresh and goes where the model reads it (asked only when the closed villa is in it); on
// the same record another villa from the model asks "Which villa is this for?" again, the model's reply is not shown,
// and his tap decides. Each test fails on round 6 and passes after the change.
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
const asked = (seen, what, text) => {
  assert.equal(seen.said, text || closedQ, what + ': ' + JSON.stringify(seen));
  assert.deepEqual(seen.chips, ['Nou', 'Jondal'], what + ': the open villas are the buttons');
};
const G = { vendor: 'Gardener', category: 'garden', method: 'transfer', date: 'TODAY' };
const ex = (h, amount, more) => ({ kind: 'create_expense', fields: Object.assign({ house_id: h }, G, amount == null ? {} : { amount }, more || {}) });
const POOL = { vendor: 'Pool man', category: 'pool' };

test('his correction of the villa after the tap is asked, never kept on his tap under the model\'s "Moved to Jondal."; his tap decides (checker B of round 6, 2; checker A, 1)', () => {
  for (const [words, reply, summary] of [['Sorry, put it on Jondal', 'Moved to Jondal.', ''], ['sorry, make it Jondal', 'Changed to Jondal.', '300 € → Gardener · Jondal']]) {
    for (const second of ['Jondal', 'Nou']) {
      const o = run([{ say: 'Paid the Can Vell gardener 300 by transfer today', models: [ex('VELL', 300)] }, { tap: 'Nou' },
        { say: words, models: [Object.assign(ex('JON', 300), { revises_draft: true, reply, summary })] }, { tap: second }, { confirm: 1 }]);
      asked(o.steps[0], words);
      assert.equal(o.steps[1].cards.length, 1); assert.ok(/Villa ?Can Vell Nou/.test(o.steps[1].cards[0]), o.steps[1].cards[0]);
      asked(o.steps[2], words + ': asked again', 'Which villa is this for?');
      assert.ok(!o.bubbles.some(b => b.includes(reply)), words + ': the model\'s "' + reply + '" is never shown: ' + JSON.stringify(o.bubbles));
      assert.equal(o.steps[3].cards.length, 1, 'one card, where he tapped: ' + JSON.stringify(o.steps[3].cards));
      assert.ok(new RegExp(second === 'Jondal' ? 'Villa ?Villa Cala Jondal' : 'Villa ?Can Vell Nou').test(o.steps[3].cards[0]), o.steps[3].cards[0]);
      assert.deepEqual(o.exps, [['Gardener', 30000, second]], words + ' / ' + second + ': written once, where he tapped');
    }
  }
});

test('a new expense typed after his tap goes where the model reads it, as on live: the Pool man card on Jondal (checker B of round 6, 1)', () => {
  // Round 10 (rule 2: ask, never guess): the Jondal card stays only when the model says revises_draft false and his words name
  // Jondal as the place of the new record. With the flag left out the record might still be the Nou one, so the chat asks
  // "Which villa is this for?" and his tap decides (row 2 changed from a card to that question in round 10).
  for (const [words, flag] of [['Also paid the Jondal pool man 200 by transfer', { revises_draft: false }], ['The Jondal pool man got 200 by transfer as well', {}]]) {
    const ask = !('revises_draft' in flag);
    const o = run([{ say: 'Paid the Can Vell gardener by transfer today', models: [ex('VELL')] }, { tap: 'Nou' },
      { say: words, models: [Object.assign(ex('JON', 200, POOL), flag)] }].concat(ask ? [{ tap: 'Jondal' }] : [], [{ confirm: 1 }]));
    asked(o.steps[0], words);
    assert.equal(o.steps[1].said, 'How much was it?');
    if (ask) { asked(o.steps[2], words + ': flag left out', 'Which villa is this for?'); assert.equal(o.steps[2].cards.length, 0); }
    const c = o.steps[ask ? 3 : 2];
    assert.equal(c.cards.length, 1, JSON.stringify(c));
    assert.ok(/Villa ?Villa Cala Jondal/.test(c.cards[0]), words + ': ' + c.cards[0]);
    assert.deepEqual(o.exps, [['Pool man', 20000, 'Jondal']], words);
  }
});

test('a new job and a new stay of another family typed after his tap go where the model reads them (checker B of round 6, 1)', () => {
  const t = run([{ say: 'Remind me to get the Can Vell pool pump fixed', models: [{ kind: 'create_task', fields: { house_id: 'VELL', title: 'Fix the pool pump' } }] }, { tap: 'Nou' },
    { say: 'And a job for Jondal: repaint the gate by Friday', models: [{ kind: 'create_task', revises_draft: false, fields: { house_id: 'JON', title: 'Repaint the gate', due: 'TODAY' } }] }, { tap: 'Nobody yet' }, { confirm: 1 }]);
  asked(t.steps[0], 'the job');
  assert.equal(t.steps[1].said, 'When should it be done?');
  assert.equal(t.steps[2].said, 'Who should do it?', 'its own next question, not the villa: ' + JSON.stringify(t.steps[2]));
  assert.deepEqual(t.tasks, [['Repaint the gate', 'Jondal']]);
  const b = run([{ say: 'Book the Webers at Can Vell 10 to 17 July 2027, direct', models: [{ kind: 'create_booking', fields: { house_id: 'VELL', guest_name: 'Webers', arrival: '2027-07-10', departure: '2027-07-17', source_channel: 'direct' } }] }, { tap: 'Nou' },
    { say: 'Also book the Smiths at Jondal 1 to 8 August 2027 for 50000, direct, paying guests', models: [{ kind: 'create_booking', revises_draft: false, fields: { house_id: 'JON', guest_name: 'Smiths', arrival: '2027-08-01', departure: '2027-08-08', rent: 50000, friend: false, source_channel: 'direct' } }] }, { confirm: 1 }]);
  asked(b.steps[0], 'the Webers');
  assert.equal(b.steps[1].said, 'Friends, or paying guests?');
  assert.equal(b.steps[2].cards.length, 1, JSON.stringify(b.steps[2]));
  assert.ok(/Villa ?Villa Cala Jondal/.test(b.steps[2].cards[0]), b.steps[2].cards[0]);
  assert.deepEqual(b.books, [['Smiths', 5000000, 'Jondal']], 'the Smiths at Jondal, 1 to 8 August left free on Nou');
});
