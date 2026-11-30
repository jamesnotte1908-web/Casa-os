// The year of a stay is the owner's. With no year, a day and month mean the NEXT such date; a model that books
// "28 December" a year later puts the income in the wrong year. When he did say a year, the dates must be in it.
// And an amount that happens to look like a year ("2027 euros") is never taken for one.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults } from './stack/fake-anthropic.mjs';

let t, f;
before(async () => { t = await chatStack({ name: 'year' }); f = t.f; });   // today is 29 November 2026
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const stay = fields => () => calls([use('propose_stay', { action: 'create', target_id: '', set: set(Object.assign({ agency: 'none' }, fields)), summary: fields.guest })]);
const tryIt = async (words, fields, chat) => {
  let refusal = null;
  const r = await t.say(words, [stay(fields), body => { const x = String(lastResults(body)[0].content); if (x.startsWith('REJECTED')) refusal = x; return text(refusal ? 'Which year do you mean?' : 'Here is the booking.'); }], { chat: chat || f.villa.sol });
  for (const p of r.proposals) await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: p.id });
  await t.stack.sql('delete from assistant_turns where workspace_id = $1', [f.ws]);
  return { cards: r.proposals, refusal };
};

test('no year said: a date a whole year after the next such date is refused, with the right date in the refusal', async () => {
  const late = await tryIt('Hendersons for new year, 28 dec to 4 jan, 14k, direct', { guest: 'Henderson', arrival: '2027-12-28', departure: '2028-01-04', rent: '14000' });
  assert.deepEqual(late.cards, []);
  assert.match(late.refusal, /^REJECTED: The owner gave no year\. A day and month without a year means the NEXT such date, which is 2026-12-28, not 2027-12-28/);
  const right = await tryIt('Hendersons for new year, 28 dec to 4 jan, 14k, direct', { guest: 'Henderson', arrival: '2026-12-28', departure: '2027-01-04', rent: '14000' });
  assert.equal(right.cards.length, 1); assert.equal(right.refusal, null);
  const june = await tryIt('The Lees, 12 to 19 June, 7000, direct', { guest: 'Lee', arrival: '2027-06-12', departure: '2027-06-19', rent: '7000' });
  assert.equal(june.cards.length, 1, 'next June is 2027: fine');
});

test('a year he said is the year that is used', async () => {
  const wrong = await tryIt('The Petersons come from 5 to 12 September 2028, 6000, direct', { guest: 'Peterson', arrival: '2027-09-05', departure: '2027-09-12', rent: '6000' });
  assert.deepEqual(wrong.cards, []); assert.match(wrong.refusal, /^REJECTED: The owner said 2028, but these dates are in 2027/);
  const right = await tryIt('The Petersons come from 5 to 12 September 2028, 6000, direct', { guest: 'Peterson', arrival: '2028-09-05', departure: '2028-09-12', rent: '6000' });
  assert.equal(right.cards.length, 1, 'two years ahead is fine when he says so');
  const across = await tryIt('The Novaks from 28 December to 4 January 2028, 9000, direct', { guest: 'Novak', arrival: '2027-12-28', departure: '2028-01-04', rent: '9000' });
  assert.equal(across.cards.length, 1, 'the year he gave is the year they leave: the arrival is the December before');
});

test('an amount that looks like a year is an amount', async () => {
  for (const words of ['The Parkers booked 1 to 8 August for 2027 euros, direct', 'The Parkers booked 1 to 8 August, €2027, direct', 'The Parkers booked 1 to 8 August, rent 2,027.00, direct', 'The Parkers booked 1 to 8 August for 2027 EUR direct']) {
    const r = await tryIt(words, { guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: '2027' });
    assert.equal(r.cards.length, 1, words + ' -> ' + r.refusal);
    assert.equal(r.cards[0].patch.rent_cents, 202700);
  }
  const k = await tryIt('The Parkers booked 1 to 8 August, 2028 euros, direct', { guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: '2028' });
  assert.equal(k.cards.length, 1, '"2028 euros" is not the year 2028: ' + k.refusal);
  const bare = await tryIt('The Parkers booked 1 to 8 August, rent 2028, direct', { guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: '2028' });
  assert.equal(bare.cards.length, 1, 'a bare 2028 that IS the rent on the card is the rent: ' + bare.refusal);
});

test('a change that keeps the stay in its year is never held up; one that moves it a year needs the year', async () => {
  const change = async (words, fields) => {
    let refusal = null, id = null;
    const r = await t.say(words, [() => calls([use('find_stays', { query: 'Müller' })]), body => { id = String(lastResults(body)[0].content).match(/[0-9a-f]{8}-[0-9a-f-]{27}/)[0]; return calls([use('propose_stay', { action: 'update', target_id: id, set: set(fields), summary: 'Müller' })]); },
      body => { const x = String(lastResults(body)[0].content); if (x.startsWith('REJECTED')) refusal = x; return text('ok'); }], { chat: f.villa.blanca });
    for (const p of r.proposals) await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: p.id });
    await t.stack.sql('delete from assistant_turns where workspace_id = $1', [f.ws]);
    return { cards: r.proposals, refusal };
  };
  const within = await change('The Müllers now leave on the 21st', { departure: '2027-06-21' });
  assert.equal(within.cards.length, 1, within.refusal);
  const moved = await change('Move the Müllers to 12 to 19 June', { arrival: '2028-06-12', departure: '2028-06-19' });
  assert.deepEqual(moved.cards, []); assert.match(moved.refusal, /The owner gave no year.*which is 2027-06-12, not 2028-06-12/);
});
