// A closed villa (migration 008, James's decision 19 of 5 December 2026), round 6, through the real chat screen and the
// real Worker /ai/intake (the assistant in use on live); only the model is played (tests/villa-closed-r6-chat-kit.mjs,
// one conversation per process). Checker B of round 5 found a guess (rule 2): the closed villa's question was put off by
// another question asked first ("600,000 € for one stay does not look right. What is the rent?", the dates the wrong way
// round, "What is the total?") and then never asked: his answer to that question named an open villa in passing ("60000
// of course, and not Jondal", "the same as the Joneses pay at Jondal", "the week after the Joneses at Jondal", "he is
// cheaper than the Jondal builder", "60000, and for Nou") and Confirm wrote the record on that villa. And a villa he
// tapped for the question moved when the model read another one later ("300, not the Jondal guy" typed to "How much was
// it?" after he tapped Nou). Round 6: once asked for a record, the question stays owed until he answers it (state.shut),
// and the villa he gives stays for the record (state.villa_chosen). Each test fails before the change (on live there is
// no closed villa; on round 5 the record went on Jondal) and passes after it.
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
const asked = (seen, what, line, text) => {
  assert.equal(seen.said, (line ? line + ': ' : '') + (text || closedQ), what + ': ' + JSON.stringify(seen));
  assert.deepEqual(seen.chips, ['Nou', 'Jondal'], what + ': the open villas are the buttons');
  assert.deepEqual(seen.cards, [], what + ': no card before he taps');
};
const B = { guest_name: 'Webers', agency_id: 'direct', source_channel: 'direct' };
const bk = (h, rent, a, d) => ({ kind: 'create_booking', fields: Object.assign({}, B, { house_id: h, rent, arrival: a || '2027-07-10', departure: d || '2027-07-17' }) });
const ex = (h, amount, more) => ({ kind: 'create_expense', fields: Object.assign({ house_id: h, amount, vendor: 'Builder', category: 'repairs', method: 'transfer', date: 'TODAY' }, more || {}) });
const BOOK = 'Book the Webers at Can Vell 10 to 17 July 2027 for 600000 direct';
const rentQ = '600,000 € for one stay does not look right. What is the rent?';

test('the rent asked first, then his answer names an open villa in passing: the closed villa is still asked, and the stay goes where he taps', () => {
  for (const [answer, model] of [
    ['60000 of course, and not Jondal', bk(null, 60000)],
    ['Sorry I meant 60000, the same as the Joneses pay at Jondal', bk(null, 60000)],
    ['Sorry I meant 60000, the same as the Joneses pay at Jondal', { kind: 'create_booking', fields: { rent: 60000 } }],
    ['Sorry I meant 60000, the same as the Joneses pay at Jondal', bk('JON', 60000)],
    ['60000, and for Nou', bk(null, 60000)]]) {
    const o = run([{ say: BOOK, models: [bk('VELL', 600000)] }, { say: answer, models: [model] }, { confirm: 1 }, { tap: 'Jondal' }, { confirm: 1 }]);
    assert.equal(o.steps[0].said, rentQ, answer);
    asked(o.steps[1], answer + ' / model ' + JSON.stringify(model.fields));
    assert.deepEqual(o.steps[2].cards, [], answer + ': nothing to confirm before he taps');
    assert.equal(o.steps[3].cards.length, 1, answer + ': ' + JSON.stringify(o.steps[3]));
    assert.deepEqual(o.books, [['Webers', 6000000, 'Jondal']], answer + ': written where he tapped, and only then');
  }
  // "60000, and for Nou": Nou only once he taps it
  const o = run([{ say: BOOK, models: [bk('VELL', 600000)] }, { say: '60000, and for Nou', models: [bk(null, 60000)] }, { confirm: 1 }]);
  asked(o.steps[1], 'and for Nou'); assert.deepEqual(o.books, [], 'nothing written');
});

test('the dates the wrong way round, or the total, asked first: the closed villa is still asked; nothing is written before he taps', () => {
  const d = run([{ say: 'Book the Webers at Can Vell 17 to 10 July 2027 for 60000 direct', models: [bk('VELL', 60000, '2027-07-17', '2027-07-10')] },
    { say: '10 to 17 July, the week after the Joneses at Jondal', models: [bk(null, 60000)] }, { confirm: 1 }, { tap: 'Nou' }, { confirm: 1 }]);
  assert.ok(/wrong way round/.test(d.steps[0].said), d.steps[0].said);
  asked(d.steps[1], 'the dates'); assert.deepEqual(d.steps[2].cards, []);
  assert.deepEqual(d.books, [['Webers', 6000000, 'Nou']]);
  for (const model of [ex(null, 65000), ex('JON', 65000), { kind: 'create_expense', fields: { amount: 65000 } }]) {
    const e = run([{ say: 'Paid the Can Vell builder 650000 by transfer today', models: [ex('VELL', 650000)] },
      { say: 'No 65000, he is cheaper than the Jondal builder', models: [model] }, { confirm: 1 }, { tap: 'Nou' }, { confirm: 1 }]);
    assert.equal(e.steps[0].said, '650,000 € for one invoice does not look right. What is the total?');
    asked(e.steps[1], 'the builder / model ' + JSON.stringify(model.fields)); assert.deepEqual(e.steps[2].cards, []);
    assert.deepEqual(e.exps, [['Builder', 6500000, 'Nou']], JSON.stringify(model.fields));
  }
});

test('a villa he tapped for the question stays: "300, not the Jondal guy" to "How much was it?" never moves it; a new record of another kind starts fresh', () => {
  const G = { vendor: 'Gardener', category: 'garden', method: 'transfer', date: 'TODAY' };
  for (const model of [{ amount: 300 }, { house_id: null, amount: 300 }, Object.assign({ house_id: 'VELL', amount: 300 }, G)]) {
    const o = run([{ say: 'Paid the Can Vell gardener by transfer today', models: [{ kind: 'create_expense', fields: Object.assign({ house_id: 'VELL' }, G) }] }, { tap: 'Nou' },
      { say: '300, not the Jondal guy', models: [{ kind: 'create_expense', fields: model }] }, { confirm: 1 }]);
    asked(o.steps[0], 'the gardener');
    assert.equal(o.steps[1].said, 'How much was it?');
    assert.equal(o.steps[2].cards.length, 1, JSON.stringify(o.steps[2]));
    assert.ok(/Villa ?Can Vell Nou/.test(o.steps[2].cards[0]), 'the card stays on Nou: ' + o.steps[2].cards[0]);
    assert.deepEqual(o.exps, [['Gardener', 30000, 'Nou']], JSON.stringify(model));
  }
  // (round 7: the model reads Jondal: asked again, never kept on Nou without a word, round 6 did; his tap decides)
  const j = run([{ say: 'Paid the Can Vell gardener by transfer today', models: [{ kind: 'create_expense', fields: Object.assign({ house_id: 'VELL' }, G) }] }, { tap: 'Nou' },
    { say: '300, not the Jondal guy', models: [{ kind: 'create_expense', fields: Object.assign({ house_id: 'JON', amount: 300 }, G) }] }, { confirm: 1 }, { tap: 'Nou' }, { confirm: 1 }]);
  asked(j.steps[2], 'the model reads Jondal', null, 'Which villa is this for?');
  assert.deepEqual(j.steps[3].cards, [], 'nothing to confirm before he taps');
  assert.deepEqual(j.exps, [['Gardener', 30000, 'Nou']], 'written where he tapped');
  // a reply to the question that names no villa: the question again as it is (round 5: "I do not know a villa called
  // “it was 300 actually”")
  const r = run([{ say: 'Paid the Can Vell gardener 250 by transfer today', models: [{ kind: 'create_expense', fields: Object.assign({ house_id: 'VELL', amount: 250 }, G) }] }, { say: 'it was 300 actually', models: [{ kind: 'create_expense', fields: { amount: 300 } }] }]);
  asked(r.steps[1], 'a reply with no villa', null, 'Which villa is this for?'); assert.deepEqual(r.exps, []);
  // while the rent question of the Can Vell stay is open he gives an expense of an open villa: a record of its own, as on live
  const n = run([{ say: BOOK, models: [bk('VELL', 600000)] }, { say: 'Also paid the Jondal pool man 200 by transfer today', models: [ex('JON', 200, { vendor: 'Pool man', category: 'pool' })] }, { confirm: 1 }]);
  assert.equal(n.steps[1].chips.length, 0, JSON.stringify(n.steps[1]));
  assert.deepEqual(n.exps, [['Pool man', 20000, 'Jondal']]);
});

test('two records, the second for the closed villa with a total that does not look right: its villa is asked, with its line, then its total', () => {
  const o = run([{ say: 'Paid the Jondal pool man 200 and the Can Vell builder 650000 by transfer today', models: [Object.assign(ex('JON', 200, { vendor: 'Pool man', category: 'pool' }), { extra_proposals: [Object.assign({ summary: 'Builder' }, ex('VELL', 650000))] })] },
    { tap: 'Jondal' }, { tap: 'Nou' }, { say: '65000', models: [] }, { confirm: 1 }]);
  asked(o.steps[0], 'the pool man', '200 € → Pool man · pool');
  // the builder: never a card without its villa (round 5 showed one, villa not set); asked, with its own line
  assert.equal(o.steps[1].cards.length, 1, 'only the pool man card: ' + JSON.stringify(o.steps[1].cards));
  asked(Object.assign({}, o.steps[1], { cards: [] }), 'the builder', 'Builder · other');
  assert.equal(o.steps[2].said, 'How much was it?');
  assert.deepEqual(o.exps, [['Builder', 6500000, 'Nou'], ['Pool man', 20000, 'Jondal']]);
});
