// Two guards that came out of the confusing-message cases of 30 November 2026 (evals/cases-mixed.mjs):
//   * a sentence dictated twice ("Paid Bob 280 cash ... Paid Bob 280 cash ...") must not become two expenses:
//     a card that is exactly a card already shown for the same message is refused;
//   * "delete all the expenses of this year" must not become a wall of removal cards: at most three for one message.
// Both are refused in code, whatever the model does.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults, idsIn } from './stack/fake-anthropic.mjs';
import { LIMITS } from '../site/assistant/constants.js';

let t, f;
before(async () => { t = await chatStack({ name: 'samecard' }); f = t.f; });
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const rec = (tool, action, target, fields, summary) => use(tool, { action, target_id: target || '', set: set(fields || {}), summary: summary || (tool + ' ' + action) });
const results = body => lastResults(body).map(r => String(r.content));

test('the same expense twice in one message: one card, the second call is refused', async () => {
  const bob = { amount: '280', vendor: 'Bob', category: 'garden', villa: f.villa.roca, method: 'cash' };
  let seen = [];
  const r = await t.say('Paid Bob 280 cash for the garden at Can Roca. Paid Bob 280 cash for the garden at Can Roca.',
    [() => calls([rec('propose_expense', 'create', '', bob), rec('propose_expense', 'create', '', bob)]), body => { seen = results(body); return text('Here is the expense card.'); }]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.proposals.map(p => p.tool + '.' + p.action), ['propose_expense.create']);
  assert.match(seen[0], /^Card shown/); assert.match(seen[1], /^REJECTED: This is exactly the card you already showed/);
  assert.equal((await t.pendingCards()).length, 1, 'one card is waiting in the database, not two');
});

test('two different expenses to the same person in one message are two cards', async () => {
  const r = await t.say('Paid María 150 cash for cleaning at Can Roca and 180 cash for cleaning at Villa Sol',
    [() => calls([rec('propose_expense', 'create', '', { amount: '150', vendor: 'María', category: 'cleaning', villa: f.villa.roca, method: 'cash' }), rec('propose_expense', 'create', '', { amount: '180', vendor: 'María', category: 'cleaning', villa: f.villa.sol, method: 'cash' })]), () => text('Here are the two cards.')]);
  assert.deepEqual(r.proposals.map(p => p.patch.gross_cents).sort(), [15000, 18000]);
});

test('"delete all the expenses": many removals in one answer make no card at all, and the model is told to ask', async () => {
  // what the stand-in model did on 30 November 2026: it listed the year's expenses and asked for fifteen removals at once.
  // The first three used to get through, and it told the owner "I made cards for the three newest": three he never named.
  let seen = [];
  const r = await t.say('Delete all the expenses from this year, I will redo them',
    [() => calls([use('find_expenses', { limit: 20 })]), body => calls(idsIn(results(body)[0]).slice(0, 8).map(id => rec('propose_expense', 'delete', id))), body => { seen = results(body); return text('That would be 15 expenses. Which ones do you mean?'); }]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.proposals, [], 'no removal card');
  assert.equal(seen.length, 8);
  assert.ok(seen.every(x => /^REJECTED: 8 removals at once\. None of them was made\. Never remove or cancel records in bulk/.test(x)), JSON.stringify(seen.map(x => x.slice(0, 50))));
  assert.equal((await t.pendingCards()).filter(c => c.action === 'delete').length, 0);
});

test('up to ' + LIMITS.maxRemovalsPerMessage + ' removals the owner named are made; a fourth for the same message is refused', async () => {
  let seen = [], ids = [];
  const r = await t.say('Remove the two Endesa bills and the Movistar one, and the Aqualia one too',
    [() => calls([use('find_expenses', { limit: 20 })]), body => { ids = idsIn(results(body)[0]); return calls(ids.slice(0, 3).map(id => rec('propose_expense', 'delete', id))); },
      () => calls([rec('propose_expense', 'delete', ids[3])]), body => { seen = results(body); return text('Three removal cards are ready. Tell me the fourth again after these.'); }]);
  assert.equal(r.proposals.length, LIMITS.maxRemovalsPerMessage);
  assert.ok(r.proposals.every(p => p.action === 'delete'));
  assert.match(seen[0], /^REJECTED: That is more than 3 removals/);
});
