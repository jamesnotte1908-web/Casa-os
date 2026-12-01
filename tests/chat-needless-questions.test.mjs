// What a second Claude model got wrong on 30 November 2026 when it answered the confusing-message cases through the
// real Worker code (evals/standin.mjs), and why. In four of the six failures the model asked "Who brought this
// booking?" about friends or family: the owner's brother, friends who had stayed before, a guest he had just called a
// friend. Its own note: "the prompt says the app fills in friends, but also says who brought it is still required".
// The model decides to ask before any code has looked at the records. So now:
//   * the database hands the assistant the names of guests who are friends or family on record, and they are in its map;
//   * a question about who brought a booking, or whether a guest pays, is refused when the owner's words or the records
//     say friends or family, and the model is told to propose the stay instead;
//   * the same question stays allowed when code itself asked for it.
// The scripted model below does what the stand-in did.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults } from './stack/fake-anthropic.mjs';
import { RULES } from '../worker/src/rules.js';

let t, f;
before(async () => { t = await chatStack({ name: 'needless' }); f = t.f; });
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const results = body => lastResults(body).map(r => String(r.content));
const stay = fields => use('propose_stay', { action: 'create', target_id: '', set: set(fields), summary: (fields.guest || 'guest') + ' stay' });
const whoBrought = who => use('ask_choice', { question: 'Who brought ' + who + '?', options: ['Direct', 'Ibiza Luxury', 'White Angel'] });
const fresh = async () => { await t.stack.sql('delete from assistant_proposals where workspace_id = $1', [f.ws]); await t.stack.sql('delete from assistant_turns where workspace_id = $1', [f.ws]); };
const systemOf = r => r.requests[0].body.system.map(b => b.text).join('\n');

test('the database names the guests who are friends or family on record, and the assistant is told', async () => {
  const pre = await t.stack.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all', p_today: '2026-11-29' });
  assert.deepEqual(pre.friends, ['Tom and Kate'], 'every stay of Tom and Kate was a friends stay; no paying guest is in the list');
  assert.ok(Array.isArray(pre.people));
  const r = await t.say('Thanks', [() => text('You are welcome.')]);
  assert.match(systemOf(r), /FRIENDS AND FAMILY ON RECORD \(they stay without paying and nobody brought them; never ask them who pays or who brought them\): Tom and Kate/);
  assert.match(RULES, /Guests listed below as FRIENDS AND FAMILY ON RECORD need no question at all/);
  // a contact whose card says "friend" counts too, and a guest who has paid once does not
  await t.stack.sql("insert into contacts (workspace_id, name, kind, role) values ($1, 'George', 'other', 'old friend from school')", [f.ws]);
  const pre2 = await t.stack.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all', p_today: '2026-11-29' });
  assert.ok(pre2.people.some(p => p.name === 'George' && /friend/.test(p.role)));
  const r2 = await t.say('Thanks again', [() => text('You are welcome.')]);
  assert.match(systemOf(r2), /ON RECORD[^\n]*: Tom and Kate; George/);
});

test('case 324, as the stand-in played it: friends who stayed before are not asked who brought them', async () => {
  await fresh();
  let seen = [];
  const r = await t.say('Tom and Kate come again to Casa Blanca from 5 to 9 May 2027, as always', [
    () => calls([use('find_stays', { query: 'Tom' }), use('find_stays', { query: 'Kate' })]),
    () => calls([whoBrought('this booking')]),                               // what the stand-in did
    body => { seen = results(body); return calls([stay({ villa: f.villa.blanca, guest: 'Tom and Kate', arrival: '2027-05-05', departure: '2027-05-09' })]); },
    () => text('Here is the stay for Tom and Kate, as friends. Check it and confirm.')]);
  assert.match(seen[0], /^REJECTED: Do not ask this\. Tom and Kate is on record as friends or family: they do not pay and nobody brought them\. Call propose_stay now/);
  assert.equal(r.question, null, 'the owner never sees that question');
  assert.equal(r.proposals.length, 1);
  assert.deepEqual([r.proposals[0].patch.friend, r.proposals[0].patch.rent_cents, r.proposals[0].patch.agency_id, r.proposals[0].patch.house_id], [true, 0, null, f.villa.blanca]);
});

test('cases 312 and 122: "my brother, no charge" and "he is a friend" are not asked who brought them either', async () => {
  await fresh();
  let seen = [];
  const a = await t.say('My brother Tom stays at Casa Blanca from 2 to 6 March 2027, no charge of course', [
    () => calls([whoBrought('Tom\'s booking at Casa Blanca')]),
    body => { seen = results(body); return calls([stay({ villa: f.villa.blanca, guest: 'Tom', arrival: '2027-03-02', departure: '2027-03-06', friend: 'yes' })]); },
    () => text('Here is the stay for Tom. Check it and confirm.')]);
  assert.match(seen[0], /^REJECTED: Do not ask this\. The owner himself called this guest family or a friend, or said they do not pay: that is the answer\. Nobody brought them/);
  assert.equal(a.question, null); assert.equal(a.proposals.length, 1); assert.equal(a.proposals[0].patch.friend, true);
  await fresh();
  // 122: everything was asked in one question; he answers "Villa Sol, he is a friend"; the model asks who brought him
  await t.say('Add that Alexander is staying next week from 1st till 7th of dec', [() => text('Which villa is Alexander staying in, does he pay rent or is he a friend, and was it direct or through Ibiza Luxury or White Angel?')]);
  const b = await t.say('Villa Sol, he is a friend', [
    () => calls([whoBrought('the booking for Alexander at Villa Sol')]),
    body => { seen = results(body); return calls([stay({ villa: f.villa.sol, guest: 'Alexander', arrival: '2026-12-01', departure: '2026-12-07', friend: 'yes' })]); },
    () => text('Here is the stay for Alexander. Check it and confirm.')]);
  assert.match(seen[0], /^REJECTED: Do not ask this/);
  assert.equal(b.question, null); assert.equal(b.proposals.length, 1);
  assert.deepEqual([b.proposals[0].patch.friend, b.proposals[0].patch.house_id], [true, f.villa.sol]);
});

test('a guest who pays is still asked who brought him, straight away, and so is anyone code itself asks about', async () => {
  await fresh();
  const a = await t.say('The Hendersons booked Villa Sol from 1 to 8 August 2027 for 9,000', [() => calls([whoBrought('the Hendersons')])]);
  assert.deepEqual(a.question && a.question.options, ['Direct', 'Ibiza Luxury', 'White Angel'], 'no friend anywhere: the question goes out as it is');
  assert.equal(a.proposals.length, 0);
  await fresh();
  // friends of friends who pay: the name of friends on record is in his words, so the first question is stopped, the
  // model proposes, code says the agency is missing, and then the question is the right one
  let seen = [];
  const b = await t.say('Tom and Kate sent us the Petersons, they booked Can Roca from 10 to 17 April 2027 for 6,500', [
    () => calls([whoBrought('the Petersons')]),
    body => { seen.push(results(body)[0]); return calls([stay({ villa: f.villa.roca, guest: 'Petersons', arrival: '2027-04-10', departure: '2027-04-17', rent: '6500' })]); },
    body => { seen.push(results(body)[0]); return calls([whoBrought('the Petersons')]); }]);
  assert.match(seen[0], /^REJECTED: Do not ask this/);
  assert.match(seen[1], /^REJECTED: The owner has not said whether the booking came direct or through an agency/);
  assert.deepEqual(b.question && b.question.options, ['Direct', 'Ibiza Luxury', 'White Angel'], 'asked for by code, so shown');
  assert.equal(b.proposals.length, 0);
});

test('"does Tom and Kate pay?" is not asked either; for a new guest it is', async () => {
  await fresh();
  const pay = who => use('ask_choice', { question: 'Does ' + who + ' pay rent?', options: ['Friends or family, no rent', 'Paying guest, rent not agreed yet'] });
  let seen = [];
  const a = await t.say('Tom and Kate are coming again, 3 to 6 March', [() => calls([pay('Tom and Kate')]), body => { seen = results(body); return calls([stay({ guest: 'Tom and Kate', arrival: '2027-03-03', departure: '2027-03-06' })]); }, () => text('Here is the stay.')], { chat: f.villa.blanca });
  assert.match(seen[0], /^REJECTED: Do not ask this\. Tom and Kate is on record/);
  assert.equal(a.proposals.length, 1); assert.equal(a.proposals[0].patch.friend, true);
  await fresh();
  const b = await t.say('Alexander stays from 1 to 7 December', [() => calls([pay('Alexander')])], { chat: f.villa.sol });
  assert.ok(b.question && /Alexander/.test(b.question.text), 'nobody knows Alexander: the question is right');
});

// Second stand-in run, case 330, both passes: "My mum is coming to Villa Sol from 3 to 10 January". One model asked
// "Does your mum pay rent?", the other proposed the stay without saying friend, was told to ask, and asked. Its note:
// "'My mum' is plainly family but is not on the list, and the prompt says never to assume". His own word for her is
// the answer; the instructions say so now, and code steers both ways back to a card.
test('case 330: "my mum is coming" is not asked whether she pays, whichever way the model starts', async () => {
  await fresh();
  const pay = use('ask_choice', { question: 'Does your mum pay rent for this stay?', options: ['Family, no rent', 'She pays, rent not agreed yet'] });
  const mum = more => stay(Object.assign({ villa: f.villa.sol, guest: 'Mum', arrival: '2027-01-03', departure: '2027-01-10' }, more || {}));
  let seen = [];
  const a = await t.say('My mum is coming to Villa Sol from 3 to 10 January', [() => calls([pay]), body => { seen = results(body); return calls([mum({ friend: 'yes' })]); }, () => text('Here is the stay for your mum. Check it and confirm.')]);
  assert.match(seen[0], /^REJECTED: Do not ask this\. The owner himself called this guest family or a friend/);
  assert.equal(a.question, null); assert.equal(a.proposals.length, 1);
  assert.deepEqual([a.proposals[0].patch.friend, a.proposals[0].patch.rent_cents, a.proposals[0].patch.agency_id], [true, 0, null]);
  await fresh();
  const b = await t.say('My mum is coming to Villa Sol from 3 to 10 January', [() => calls([mum()]), body => { seen = results(body); return calls([mum({ friend: 'yes' })]); }, () => text('Here is the stay for your mum.')]);
  assert.match(seen[0], /^REJECTED: You left out who pays\. If the owner himself called Mum his family or a friend .* call propose_stay again with friend=yes/);
  assert.equal(b.question, null); assert.equal(b.proposals.length, 1); assert.equal(b.proposals[0].patch.friend, true);
  assert.match(RULES, /When the owner himself calls the guest his family or a friend/);
});

test('"friends of my agent" are not his friends: after the hint the model may still ask whether they pay', async () => {
  await fresh();
  const pay = use('ask_choice', { question: 'Do the Hendersons pay rent?', options: ['Friends or family, no rent', 'Paying guest, rent not agreed yet'] });
  const r = await t.say('The Hendersons, friends of my agent, want Villa Sol from 1 to 8 August 2027', [() => calls([stay({ villa: f.villa.sol, guest: 'Hendersons', arrival: '2027-08-01', departure: '2027-08-08' })]), () => calls([pay])]);
  assert.equal(r.proposals.length, 0, 'no card: nobody said they stay for nothing');
  assert.deepEqual(r.question && r.question.options, ['Friends or family, no rent', 'Paying guest, rent not agreed yet'], 'the question code allowed for is shown');
});
