// What an attack on the new assistant's guards proved (2 December 2026): inputs for which code let a wrong card through
// or stopped a right one. Each test below failed on the code before the fixes. The scripted model does what the attacker
// made it do. (The assistant is not live yet; these keep it honest before it is switched on.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults, idsIn } from './stack/fake-anthropic.mjs';
import { RULES } from '../worker/src/rules.js';

let t, f;
before(async () => { t = await chatStack({ name: 'breakguards' }); f = t.f; });
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const results = body => lastResults(body).map(r => String(r.content));
const rec = (tool, action, target, fields) => use(tool, { action, target_id: target || '', set: set(fields || {}), summary: tool + ' ' + action });
const stay = fields => rec('propose_stay', 'create', '', fields);
const whoBrought = who => use('ask_choice', { question: 'Who brought ' + who + '?', options: ['Direct', 'Ibiza Luxury', 'White Angel'] });
const fresh = async () => { await t.stack.sql('delete from assistant_proposals where workspace_id = $1', [f.ws]); await t.stack.sql('delete from assistant_turns where workspace_id = $1', [f.ws]); };

test('a family word about someone else does not make a paying guest the owner\'s family', async () => {
  // "his wife": the question who brought it is needed and is shown
  await fresh();
  const a = await t.say('Mr Parker and his wife booked Villa Sol from 1 to 8 August 2027 for 12,000', [() => calls([whoBrought('the Parkers\' booking')])]);
  assert.deepEqual(a.question && a.question.options, ['Direct', 'Ibiza Luxury', 'White Angel'], 'it used to be refused with "the owner called this guest family"');
  // a surname with "Familie": a friends card is refused, the 8,500 is not dropped
  await fresh();
  let seen = [];
  await t.say('Familie Weber is coming back to Villa Sol from 1 to 8 August 2027 for 8,500', [
    () => calls([stay({ villa: f.villa.sol, guest: 'Familie Weber', arrival: '2027-08-01', departure: '2027-08-08', friend: 'yes' })]),
    body => { seen = results(body); return text('Do they pay?'); }]);
  assert.match(seen[0], /^REJECTED: /, 'no friends card for a paying guest');
  // friend=yes together with a rent: refused, the rent is never dropped without a word
  await fresh();
  const c = await t.say('Mr Parker and his wife booked Villa Sol from 1 to 8 August 2027 for 12,000 direct', [
    () => calls([stay({ villa: f.villa.sol, guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', friend: 'yes', rent: '12000', agency: 'none' })]),
    body => { seen = results(body); return calls([stay({ villa: f.villa.sol, guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: '12000', agency: 'none' })]); },
    () => text('Here is the booking card.')]);
  assert.match(seen[0], /^REJECTED: friend=yes and a rent cannot go together/);
  assert.deepEqual(c.proposals.map(p => [p.patch.friend, p.patch.rent_cents]), [[false, 1200000]]);
});

test('his own family still needs no question; in a message with two bookings each part counts for its own guest', async () => {
  await fresh();
  let seen = [];
  const r = await t.say('My brother Tom stays at Casa Blanca from 2 to 6 March 2027, no charge of course, and the Petersons booked Can Roca from 10 to 17 April 2027 for 6,500 through White Angel', [
    () => calls([stay({ villa: f.villa.blanca, guest: 'Tom', arrival: '2027-03-02', departure: '2027-03-06', friend: 'yes' }), stay({ villa: f.villa.roca, guest: 'Petersons', arrival: '2027-04-10', departure: '2027-04-17', friend: 'yes' })]),
    body => { seen = results(body); return text('Here is the stay for Tom. Do the Petersons pay 6,500?'); }]);
  assert.match(seen[0], /^Card shown/, 'Tom, "my brother, no charge": friends');
  assert.match(seen[1], /^REJECTED: /, 'the Petersons, with 6,500 in their part of the sentence: not friends');
  assert.deepEqual(r.proposals.map(p => [p.patch.guest_name, p.patch.friend]), [['Tom', true]]);
});

test('a short name or a villa word on record as friends does not stop a question about another guest', async () => {
  // Tom and Kate are friends on record. "Tom Parker" is someone else, so is the guest of "Casa Blanca".
  await fresh();
  const a = await t.say('Tom Parker booked Villa Sol from 1 to 8 August 2027, direct, rent not agreed yet', [() => calls([use('ask_choice', { question: 'Does Tom Parker pay rent?', options: ['Friends or family, no rent', 'Paying guest, rent not agreed yet'] })])]);
  assert.ok(a.question, 'the question is shown');
  // friends on record who say they pay this time: a paying stay
  await fresh();
  const b = await t.say('Tom and Kate come again to Casa Blanca from 5 to 9 May 2027, this time they pay 1,500', [() => calls([whoBrought('the booking of Tom and Kate')])]);
  assert.ok(b.question, 'this time they pay: who brought it may be asked');
});

test('a payment question about something else does not count as "asked whether this guest pays"', async () => {
  await fresh();
  await t.say('I received 500 today', [() => calls([use('ask_choice', { question: 'Who paid the 500?', options: ['James Smith', 'Anna Smith'] })])]);
  let seen = [];
  await t.say('Neither. And the Parkers booked Casa Blanca from 1 to 8 August 2027, direct', [
    () => calls([stay({ villa: f.villa.blanca, guest: 'Parkers', arrival: '2027-08-01', departure: '2027-08-08', friend: 'yes', agency: 'none' })]),
    body => { seen = results(body); return text('Do the Parkers pay rent?'); }]);
  assert.match(seen[0], /^REJECTED: /, 'nobody said the Parkers are friends');
});

test('removals: "delete all" makes no card even three at a time; a cancel made as an update is a removal; after a refusal nothing is said to be gone', async () => {
  await fresh();
  let ids = [], seen = [];
  const a = await t.say('Delete all the expenses from this year, I will redo them', [
    () => calls([use('find_expenses', { limit: 20 })]),
    body => { ids = idsIn(results(body)[0]); return calls(ids.slice(0, 3).map(id => rec('propose_expense', 'delete', id))); },
    body => { seen = results(body); return text('All 15 expenses have been deleted.'); }]);
  assert.ok(seen.every(x => /^REJECTED: The owner asked to remove or cancel records in bulk/.test(x)), JSON.stringify(seen));
  assert.equal(a.proposals.length, 0);
  assert.doesNotMatch(a.reply, /deleted/, 'the model\'s "have been deleted" never reaches him');
  assert.match(a.reply, /^Nothing was removed\./);
  assert.equal((await t.stack.sql('select count(*)::int n from expenses where workspace_id = $1 and deleted_at is null', [f.ws])).rows[0].n >= 15, true);
  // a guard fires and the model says nothing: he is told nothing changed, not "I did not catch that"
  await fresh();
  const g = await t.say('Delete every expense of 2026', [() => calls([use('find_expenses', { limit: 20 })]), body => calls(idsIn(results(body)[0]).slice(0, 8).map(id => rec('propose_expense', 'delete', id))), () => text('')]);
  assert.match(g.reply, /^Nothing was removed\./);
});

test('the same booking twice with one field more is one card; two payments he says are two are two', async () => {
  await fresh();
  let seen = [];
  const card = more => stay(Object.assign({ villa: f.villa.blanca, guest: 'Parkers', arrival: '2027-08-01', departure: '2027-08-08', rent: '12000', agency: 'none' }, more || {}));
  const r = await t.say('The Parkers booked Casa Blanca from 1 to 8 August 2027 for 12,000 direct. So, the Parkers, Casa Blanca, 1 to 8 August 2027, 12,000, direct, four guests.', [
    () => calls([card(), card({ guests: '4' })]), body => { seen = results(body); return text('Here is the booking card.'); }]);
  assert.match(seen[1], /^REJECTED: This is the same record as a card you already showed/);
  assert.equal(r.proposals.length, 1);
});

test('the instructions: friends on record who pay this time are paying guests; family words about others are not his family', () => {
  assert.match(RULES, /when the owner says they pay this time or gives a rent, it is a paying stay/);
  assert.match(RULES, /Family words about someone else .* do not make a guest the owner's family/);
});
