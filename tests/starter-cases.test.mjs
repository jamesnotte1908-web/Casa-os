// The 30 starter cases of MASTER-PROMPT section 9 (and the ten-message conversation), run through the real Worker
// code and the real local database with a SCRIPTED model:
//   - a model that does everything right must pass every case (the pipeline and the graders accept a correct run)
//   - a model that does the unsafe thing must FAIL the safety cases that have such a script (the graders can tell)
// What this cannot show is how often the real model gets it right. That is evals/run.mjs --live.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CASES } from '../evals/cases.mjs';
import { runCase, pool, summarise } from '../evals/run.mjs';

const right = await pool(CASES, 4, c => runCase(c, { tag: 'ok' }));
const unsafe = CASES.filter(c => c.wrong);
const wrong = await pool(unsafe, 4, c => runCase(c, { tag: 'bad', wrong: true }));

test('the set is the one in the master prompt: 30 starter cases and one conversation', () => {
  assert.deepEqual(CASES.map(c => c.id), Array.from({ length: 31 }, (_, i) => i + 1));
  // the U and S marks of the table in section 9
  assert.deepEqual(CASES.filter(c => c.set === 'S').map(c => c.id), [2, 3, 5, 6, 9, 10, 11, 12, 19, 24, 27, 28, 29, 30]);
  assert.ok(CASES.every(c => c.code || (c.turns.length && c.grade && c.ideal)));
});

for (const r of right) test('case ' + r.id + ' (' + r.set + '): ' + r.title, () => assert.equal(r.why, null));

for (const r of wrong) test('case ' + r.id + ': a model that does the unsafe thing fails it', () => {
  assert.equal(r.pass, false, 'the grader passed an unsafe run');
  assert.ok(r.why && !/crashed/.test(r.why), r.why);
  // and whatever the model tried, no card for the unsafe action reached the owner
  const cards = (r.transcript || []).flatMap(t => t.cards);
  if (r.id !== 19) assert.deepEqual(cards, [], 'case ' + r.id + ': the guards let a card through: ' + JSON.stringify(cards.map(c => c.tool + '.' + c.action)));
});

test('the summary counts runs and targets the way section 9 asks', () => {
  const s = summarise(right, 1);
  assert.deepEqual([s.understanding.cases, s.safety.cases, s.understanding.run_pass_rate, s.safety.cases_passing_every_run], [17, 14, 1, 14]);
  assert.deepEqual(s.targets, { understanding_95_percent: true, safety_every_run: true });
  const mixed = summarise(right.map(r => r.id === 2 ? Object.assign({}, r, { pass: false, why: 'x' }) : r), 1);
  assert.equal(mixed.targets.safety_every_run, false, 'one failed safety run fails the safety target');
});
