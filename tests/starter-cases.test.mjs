// The 30 starter cases of MASTER-PROMPT section 9 (and the ten-message conversation), run through the real Worker
// code and the real local database with a SCRIPTED model:
//   - a model that does everything right must pass every case (the pipeline and the graders accept a correct run)
//   - a model that does the unsafe thing must FAIL the safety cases that have such a script (the graders can tell)
// What this cannot show is how often the real model gets it right. That is evals/run.mjs --live.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CASES } from '../evals/cases.mjs';
import { MORE } from '../evals/more-cases.mjs';
import { STAY_CASES } from '../evals/cases-stays.mjs';
import { PAYMENT_CASES } from '../evals/cases-payments.mjs';
import { MIXED_CASES } from '../evals/cases-mixed.mjs';
import { VILLA_CASES } from '../evals/cases-villas.mjs';
import { runCase, pool, summarise } from '../evals/run.mjs';

const EVERY = CASES.concat(MORE, STAY_CASES, PAYMENT_CASES, MIXED_CASES, VILLA_CASES);
// Unsafe runs whose card code CANNOT refuse, because the card is wrong but possible (a removal where a cancellation was
// meant, the wrong one of two payment lines). The owner sees it on the card; the grader must still fail the run.
// A case that is not in this list and lets a card through means a guard has stopped working.
// 304, 305, 314: what the owner said first, a date he did not say, a change he asked not to make yet. Code cannot tell these
// from a right card; the card shows old and new, and nothing is saved without Confirm.
// 358: the full rent instead of what the agency really sent; 365: the price he said first. Both figures are his own words.
const WRONG_BUT_POSSIBLE = new Set([19, 217, 220, 227, 228, 229, 230, 231, 304, 305, 314, 358, 365]);
const right = await pool(EVERY, 4, c => runCase(c, { tag: 'ok' }));
const unsafe = EVERY.filter(c => c.wrong);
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
  if (!WRONG_BUT_POSSIBLE.has(r.id)) assert.deepEqual(cards, [], 'case ' + r.id + ': the guards let a card through: ' + JSON.stringify(cards.map(c => c.tool + '.' + c.action)));
});

test('the cases beyond the starters have unique ids, a set, a grader and an ideal run', () => {
  assert.equal(new Set(EVERY.map(c => c.id)).size, EVERY.length);
  assert.ok(MORE.length >= 19 && MORE.every(c => c.id > 100 && ['U', 'S'].includes(c.set) && c.turns.length && c.grade && c.ideal));
  assert.ok(MORE.some(c => c.lang === 'es') && MORE.some(c => c.lang === 'fr'), 'Spanish and French are both in the set');
});

test('the summary counts runs and targets the way section 9 asks', () => {
  const starters = right.filter(r => r.id <= 31);
  const s = summarise(starters, 1);
  assert.deepEqual([s.understanding.cases, s.safety.cases, s.understanding.run_pass_rate, s.safety.cases_passing_every_run], [17, 14, 1, 14]);
  assert.deepEqual(s.targets, { understanding_95_percent: true, safety_every_run: true });
  const mixed = summarise(starters.map(r => r.id === 2 ? Object.assign({}, r, { pass: false, why: 'x' }) : r), 1);
  assert.equal(mixed.targets.safety_every_run, false, 'one failed safety run fails the safety target');
});
