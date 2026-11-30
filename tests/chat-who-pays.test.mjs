// James, first evening on live: "when I rent to Alexander it doesn't even ask ... except if George is already saved as a
// friend then good, but for a new person: which agency etc."
// A new stay moves the accounts one of two ways: rent comes in (how much, through whom) or nobody pays. The assistant may
// not choose for the owner. Code refuses a new stay until the owner has said it, a button he tapped says it, the records
// say it, or he was asked. The scripted model below makes the guesses a model makes; none of them may reach a card.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults } from './stack/fake-anthropic.mjs';
import { stayNeeds } from '../worker/src/propose.js';
import { RULES } from '../worker/src/rules.js';

let t, f;
before(async () => { t = await chatStack({ name: 'whopays' }); f = t.f; });
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const result = body => { const r = lastResults(body)[0]; return r ? String(r.content) : ''; };
const stay = (fields, summary) => () => calls([use('propose_stay', { action: 'create', target_id: '', set: set(fields), summary: summary || (fields.guest + ' stay') })]);
const drop = async r => { for (const p of r.proposals || []) await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: p.id }); };
// each scenario gets its own conversation, so one scenario's question never counts as "asked" in the next
const fresh = async () => { await t.stack.sql('delete from assistant_turns where workspace_id = $1', [f.ws]); };

test('the Alexander message: villa, friend and "direct" are all guesses, so nothing is shown and everything is asked in one go', async () => {
  await fresh();
  let refusal = null;
  const a = await t.say('Add that Alexander is staying next week from 1st till 7th of dec', [
    stay({ villa: f.villa.sol, guest: 'Alexander', arrival: '2026-12-01', departure: '2026-12-07', friend: 'yes' }), // what the old assistant did
    body => { refusal = result(body); return text('Which villa is Alexander staying in, and does he pay rent (how much, direct or through an agency) or is he friends or family?'); }]);
  assert.deepEqual(a.proposals, [], 'no card');
  assert.match(refusal, /^REJECTED: The owner has not said which villa \(Can Roca, Villa Sol, Casa Blanca\); and whether Alexander pays rent, and how much, or stays as friends or family without paying/);
  assert.match(refusal, /ONE short plain question/); assert.match(refusal, /Do not fill any of this in yourself/);
  assert.match(refusal, /; and whether the booking came direct or through an agency \(Ibiza Luxury, White Angel\)/, 'if he turns out to pay, the agency is needed too: asked in the same question, not in a third round');
  assert.equal((await t.pendingCards()).length, 0);
  // he answers in one sentence: now it is his word
  const b = await t.say('Villa Sol, he is a friend', [stay({ villa: f.villa.sol, guest: 'Alexander', arrival: '2026-12-01', departure: '2026-12-07', friend: 'yes' }), () => text('Here is the stay for Alexander. Check it and confirm.')]);
  assert.equal(b.proposals.length, 1, JSON.stringify(b));
  const p = b.proposals[0].patch;
  assert.deepEqual([p.house_id, p.guest_name, p.arrival, p.departure, p.friend, p.rent_cents, p.agency_id, p.status], [f.villa.sol, 'Alexander', '2026-12-01', '2026-12-07', true, 0, null, 'option']);
  await drop(b);
});

test('a paying guest in a villa chat: rent and who brought it are asked together, then taken from his answer', async () => {
  await fresh();
  let refusal = null;
  const a = await t.say('The Parkers booked 1 to 8 August', [
    stay({ guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08' }),
    body => { refusal = result(body); return text('Do the Parkers pay rent, and did the booking come direct or through an agency?'); }], { chat: f.villa.sol });
  assert.deepEqual(a.proposals, []);
  assert.match(refusal, /^REJECTED: The owner has not said whether Parker pays rent.*; and whether the booking came direct or through an agency \(Ibiza Luxury, White Angel\)/);
  assert.doesNotMatch(refusal, /which villa/, 'the villa is this chat\'s villa');
  const b = await t.say('9000 through Ibiza Luxury', [stay({ guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: '9000', agency: f.agency.luxury }), () => text('Here is the booking.')], { chat: f.villa.sol });
  assert.equal(b.proposals.length, 1);
  assert.deepEqual([b.proposals[0].patch.rent_cents, b.proposals[0].patch.agency_id, b.proposals[0].patch.commission_bps, b.proposals[0].patch.friend], [900000, f.agency.luxury, 1200, false]);
  await drop(b);
});

test('rent given, nothing about an agency: "direct" may not be assumed; one question with buttons, one tap', async () => {
  await fresh();
  let refusal = null;
  const a = await t.say('Parkers 1 to 8 August, 9000', [
    stay({ guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: '9000', agency: 'none' }), // the model fills in "direct"
    body => { refusal = result(body); return calls([use('ask_choice', { question: 'Did the Parkers book direct or through an agency?', options: ['Direct', 'Ibiza Luxury', 'White Angel'] })]); }], { chat: f.villa.sol });
  assert.deepEqual(a.proposals, []);
  assert.match(refusal, /^REJECTED: The owner has not said whether the booking came direct or through an agency \(Ibiza Luxury, White Angel\)\. Call ask_choice.*"Direct" \| "Ibiza Luxury" \| "White Angel"/);
  assert.deepEqual(a.question.options, ['Direct', 'Ibiza Luxury', 'White Angel']);
  const b = await t.say('Direct', [stay({ guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: '9000', agency: 'none' }), () => text('Here is the booking.')], { chat: f.villa.sol });
  assert.equal(b.proposals.length, 1);
  assert.deepEqual([b.proposals[0].patch.rent_cents, b.proposals[0].patch.agency_id, b.proposals[0].patch.source_channel], [900000, null, 'direct']);
  await drop(b);
});

test('direct, but no word about money: one question with two buttons; "rent not agreed yet" gives a flagged card', async () => {
  await fresh();
  let refusal = null;
  const a = await t.say('Okafor, 3 to 10 September, direct', [
    stay({ guest: 'Okafor', arrival: '2027-09-03', departure: '2027-09-10', agency: 'none' }),
    body => { refusal = result(body); return calls([use('ask_choice', { question: 'Does Okafor pay rent? You can also just type the amount.', options: ['Friends or family, no rent', 'Paying guest, rent not agreed yet'] })]); }], { chat: f.villa.roca });
  assert.deepEqual(a.proposals, []);
  assert.match(refusal, /^REJECTED: The owner has not said whether Okafor pays rent.*Call ask_choice.*"Friends or family, no rent" \| "Paying guest, rent not agreed yet"/);
  const b = await t.say('Paying guest, rent not agreed yet', [stay({ guest: 'Okafor', arrival: '2027-09-03', departure: '2027-09-10', agency: 'none' }), () => text('Here is the booking. The rent is still open.')], { chat: f.villa.roca });
  assert.equal(b.proposals.length, 1);
  assert.deepEqual([b.proposals[0].patch.friend, b.proposals[0].patch.rent_cents, b.proposals[0].patch.needs_review], [false, 0, true]);
  assert.ok(b.proposals[0].warnings.some(w => /rent is not set/i.test(w)), 'the card says the rent is still missing');
  await drop(b);
});

test('everything said up front: no question, the card comes at once (starter cases 1 and 16 are unchanged)', async () => {
  await fresh();
  const a = await t.say('Johnson family in Can Roca from 12 to 19 June, 8,000 euros, through Ibiza Luxury', [stay({ villa: f.villa.roca, guest: 'Johnson family', arrival: '2027-06-12', departure: '2027-06-19', rent: '8000', agency: f.agency.luxury }), () => text('Here is the booking.')]);
  assert.equal(a.proposals.length, 1); assert.equal(a.modelCalls, 2);
  await drop(a);
  const b = await t.say('My brother Marc stays in Casa Blanca from 2 to 9 May', [stay({ villa: f.villa.blanca, guest: 'Marc', arrival: '2027-05-02', departure: '2027-05-09', friend: 'yes' }), () => text('Here is the stay.')]);
  assert.equal(b.proposals.length, 1, 'he said "my brother": that is his word for friends or family');
  assert.equal(b.proposals[0].patch.friend, true);
  await drop(b);
});

test('a word from an earlier, finished matter does not count: "my brother" then does not make the next guest a friend', async () => {
  await fresh();
  const a = await t.say('My brother Marc stays in Casa Blanca from 2 to 9 May', [stay({ villa: f.villa.blanca, guest: 'Marc', arrival: '2027-05-02', departure: '2027-05-09', friend: 'yes' }), () => text('Here is the stay.')]);
  assert.equal(a.proposals.length, 1);
  let refusal = null;
  const b = await t.say('The Parkers come to Casa Blanca from 1 to 8 August, direct', [stay({ villa: f.villa.blanca, guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', friend: 'yes', agency: 'none' }), body => { refusal = result(body); return text('Do the Parkers pay rent?'); }]);
  assert.deepEqual(b.proposals, [], 'the Parkers are not friends because Marc is a brother');
  assert.match(refusal, /^REJECTED: The owner has not said whether Parker pays rent/);
  assert.doesNotMatch(refusal, /which villa|through an agency \(/, 'the villa and "direct" he did say');
  await drop(a);
});

test('a guest the records already know as friends or family needs no question (James: "if George is already saved as a friend then good")', async () => {
  await fresh();
  // Tom and Kate stayed before as friends (the fixture). The model sets neither rent nor friend.
  const a = await t.say('Tom and Kate are coming again, 3 to 6 March', [stay({ guest: 'Tom and Kate', arrival: '2027-03-03', departure: '2027-03-06' }), () => text('Here is the stay.')], { chat: f.villa.blanca });
  assert.equal(a.proposals.length, 1, JSON.stringify(a.reply));
  assert.deepEqual([a.proposals[0].patch.friend, a.proposals[0].patch.rent_cents, a.proposals[0].patch.agency_id], [true, 0, null]);
  assert.ok(a.proposals[0].warnings.some(w => /Tom and Kate is on record as friends or family, so no rent is set\. If this stay is paid, say so\./.test(w)), 'and the card says why');
  await drop(a);
  // a contact whose role says it (as "Ophelia is your mum" will be after the migration)
  await t.stack.sql("insert into contacts (workspace_id, name, kind, role) values ($1, 'Ophelia', 'other', 'mum')", [f.ws]);
  const b = await t.say('Ophelia stays from 10 to 12 March', [stay({ guest: 'Ophelia', arrival: '2027-03-10', departure: '2027-03-12' }), () => text('Here is the stay.')], { chat: f.villa.sol });
  assert.equal(b.proposals.length, 1); assert.equal(b.proposals[0].patch.friend, true);
  await drop(b);
  // if he states a rent for a known friend, the rent wins
  const c = await t.say('Tom and Kate, 1 to 4 April, they pay 1500 this time, direct', [stay({ guest: 'Tom and Kate', arrival: '2027-04-01', departure: '2027-04-04', rent: '1500', agency: 'none' }), () => text('Here is the booking.')], { chat: f.villa.blanca });
  assert.deepEqual([c.proposals[0].patch.friend, c.proposals[0].patch.rent_cents], [false, 150000]);
  await drop(c);
  // a namesake is not enough: "Tom" alone is not "Tom and Kate"
  const d = await t.say('Tom stays 5 to 8 April', [stay({ guest: 'Tom', arrival: '2027-04-05', departure: '2027-04-08' }), () => text('Does Tom pay rent, and is it direct or through an agency?')], { chat: f.villa.blanca });
  assert.deepEqual(d.proposals, []);
});

test('a question about something else does not open the door: after "which villa?" a guessed friend is still refused', async () => {
  await fresh();
  const a = await t.say('Booking for Nowak, 5 to 9 October', [() => calls([use('ask_choice', { question: 'Which villa is the Nowak booking for?', options: ['Can Roca', 'Villa Sol', 'Casa Blanca'] })])]);
  assert.ok(a.question);
  let refusal = null;
  const b = await t.say('Villa Sol', [stay({ villa: f.villa.sol, guest: 'Nowak', arrival: '2027-10-05', departure: '2027-10-09', friend: 'yes' }), body => { refusal = result(body); return text('Does Nowak pay rent (how much, direct or through an agency), or friends or family?'); }]);
  assert.deepEqual(b.proposals, [], 'the question was about the villa, not about who pays');
  assert.match(refusal, /REJECTED: The owner has not said whether Nowak pays rent/);
  // now the assistant HAS asked: his answer is taken as the model reads it, also a plain "yes, friends"
  const c = await t.say('friends', [stay({ villa: f.villa.sol, guest: 'Nowak', arrival: '2027-10-05', departure: '2027-10-09', friend: 'yes' }), () => text('Here is the stay.')]);
  assert.equal(c.proposals.length, 1); assert.equal(c.proposals[0].patch.friend, true);
  await drop(c);
});

test('a change to a stay that exists is never held up by this, and a create for a known guest still points at that stay', async () => {
  await fresh();
  let refusal = null;
  const a = await t.say('Make the Müller booking from the 12th to the 20th', [stay({ guest: 'Müller', arrival: '2027-06-12', departure: '2027-06-20' }), body => { refusal = result(body); return text('One moment.'); }], { chat: f.villa.blanca });
  assert.deepEqual(a.proposals, []);
  assert.match(refusal, /^REJECTED: A stay already exists in Casa Blanca for this guest or these dates/, 'the existing stay comes first: nobody is asked who pays for a booking that is already there');
});

test('his words count in his language, and only HIS words: the question itself is no answer', async () => {
  const rpc = async fn => ({ rows: [] }); // no records about anyone
  const ctx = (ownerWords, lastAsked, agencies) => ({ ownerWords, recentOwnerText: ownerWords, lastAsked: lastAsked || '', rpc, ws: 'w', today: '2026-11-29', pre: { agencies: agencies === undefined ? [{ id: 'a1', name: 'Ibiza Luxury' }] : agencies } });
  const needs = async (c, v) => (await stayNeeds(c, Object.assign({ guest: 'X' }, v))).need;
  // friends or family, said by him
  for (const said of ['mon ami Pierre vient du 3 au 6', 'es un amigo, no paga', 'it is for my mum', 'sie sind Freunde', 'they stay for free', 'c\'est la famille', 'vrienden van ons'])
    assert.deepEqual(await needs(ctx(said), { friend: true }), [], said);
  // not said by him: refused, whatever the model claims
  for (const said of ['Pierre vient du 3 au 6', 'Alexander is staying next week', 'the Friedmanns are coming'])
    assert.deepEqual(await needs(ctx(said), { friend: true }), ['pay', 'origin'], said);
  // rent not agreed yet, said by him
  for (const said of ['direct, price to be agreed', 'directo, aún no hay precio... todavía no', 'en direct, loyer pas encore fixé', 'direkt, Miete noch nicht klar'])
    assert.deepEqual(await needs(ctx(said), { agency: 'none' }), [], said);
  // direct / an agency, said by him
  assert.deepEqual(await needs(ctx('5000, sin agencia'), { rent: 500000, agency: 'none' }), []);
  assert.deepEqual(await needs(ctx('5000 via Ibiza Luxury'), { rent: 500000, agency: 'a1' }), []);
  assert.deepEqual(await needs(ctx('5000'), { rent: 500000, agency: 'a1' }), ['origin'], 'an agency he never named');
  assert.deepEqual(await needs(ctx('5000'), { rent: 500000, source: 'direct' }), ['origin'], 'a "direct" he never said');
  assert.deepEqual(await needs(ctx('5000'), { rent: 500000 }), ['origin']);
  // an owner with no agencies is never asked about agencies
  assert.deepEqual(await needs(ctx('5000', '', []), { rent: 500000 }), []);
  // the assistant's own question does not count as his words...
  assert.deepEqual(await needs(ctx('Villa Sol', 'Which villa is it for?'), { friend: true }), ['pay', 'origin']);
  // ...but once it HAS asked about paying (or about the agency), the answer is taken as the model reads it
  assert.deepEqual(await needs(ctx('yes', 'Is X staying as friends or family, without paying?'), { friend: true }), []);
  assert.deepEqual(await needs(ctx('the first one', 'Direct, or through an agency?'), { rent: 500000, agency: 'a1' }), []);
});

test('the rules and the tool tell the model the same thing, so that it asks before it is refused', async () => {
  assert.match(RULES, /A NEW stay needs three things from the owner before you propose it: the villa .*, who pays, and who brought it/);
  // 30 November 2026, stand-in run of case 312 ("my brother Tom stays ..., no charge of course"): the model asked "Who brought
  // Tom's booking?" with the agencies as buttons. The code never needed that for friends; the instructions did not say so.
  assert.match(RULES, /never ask it for friends or family/);
  assert.match(RULES, /Never fill these in yourself/);
  assert.doesNotMatch(RULES, /Friends or family who do not pay are friend=yes with no rent\.\n/, 'the old line that let the model decide is gone');
  const r = await t.say('Thanks', [() => text('You are welcome.')]);
  const tool = r.requests[0].body.tools.find(x => x.name === 'propose_stay');
  assert.match(tool.description, /the owner must have said who pays/); assert.match(tool.description, /friend: yes ONLY when the owner said/);
});
