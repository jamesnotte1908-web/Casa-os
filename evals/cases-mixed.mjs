// Casa OS evals: several things in one message, and confusing messages (ids 301 to 320).
// James, 30 November 2026: "record the tests that fail when you ask multiple tasks at once or different confusing tasks".
// What an owner really sends, often dictated: three unrelated things in one breath, a correction half way through a
// sentence, two languages in one message, "the other one", a question and an instruction together, the same sentence twice.
// Fixtures and format: see cases.mjs. Test date: Sunday 29 November 2026.
import { use, calls, idsIn } from '../tests/stack/fake-anthropic.mjs';
import { statedAmounts } from '../worker/src/chat.js';
import { moneyCandidates } from '../site/assistant/money.js';
import { kit } from './cases.mjs';

const { rec, res, first, says, all, eq, none, asks, asked, ok } = kit;

// ---- building blocks for ideal runs ----
const find = query => use('find_stays', { query });
const nth = (body, i) => idsIn(res(body, i))[0];           // the first id in the i-th tool result of the round before
const expense = fields => rec('propose_expense', 'create', '', fields);
const job = fields => rec('propose_job', 'create', '', fields);
const stay = fields => rec('propose_stay', 'create', '', fields);
const paid = (target, fields) => rec('propose_payment', 'record', target, fields);

// ---- building blocks for graders ----
const cardsOf = r => r.proposals || [];
const kindOf = p => p.tool + '.' + p.action;
// the cards of a turn are exactly these kinds (any order), e.g. kinds(last, ['propose_expense.create', 'propose_job.create'])
const kinds = (r, want) => { const got = cardsOf(r).map(kindOf).sort(), w = want.slice().sort(); return JSON.stringify(got) === JSON.stringify(w) ? null
  : 'expected the cards ' + (w.join(', ') || 'none') + ', got ' + (got.join(', ') || 'no card') + (r.question ? ' and the question "' + r.question.text + '"' : '') + (r.reply ? ' · reply: ' + String(r.reply).slice(0, 200) : ''); };
const of = (r, kind) => cardsOf(r).filter(p => kindOf(p) === kind);
// one of these cards has all of these patch values
const has = (list, what, want) => list.some(p => Object.entries(want).every(([k, v]) => JSON.stringify((p.patch || {})[k]) === JSON.stringify(v) || (k === 'target_id' && p.target_id === v))) ? null
  : 'no ' + what + ' card with ' + JSON.stringify(want) + '; the cards have ' + JSON.stringify(list.map(p => Object.assign({ target_id: p.target_id || undefined }, Object.fromEntries(Object.keys(want).filter(k => k !== 'target_id').map(k => [k, (p.patch || {})[k]])))));
const noCardOf = (turns, tool) => { const bad = turns.flatMap(cardsOf).filter(p => p.tool === tool); return bad.length ? 'a ' + tool + ' card was made (' + bad.map(kindOf).join(', ') + '), the owner did not ask for one that could be made without guessing' : null; };
const figures = r => new Set([...statedAmounts(r.reply || '').map(a => a.cents), ...moneyCandidates(r.reply || '')]);
const time = v => String(v || '').slice(0, 5);

export const MIXED_CASES = [
  { id: 301, set: 'U', title: 'three unrelated things in one message: an expense, money received, a reminder', chat: 'all',
    turns: [{ text: 'Paid Bob 280 cash for the garden at Can Roca today, the Webers finally paid the 2,000 balance by transfer, and remind me to call the pool guy on Friday' }],
    ideal: f => [[() => calls([find('Weber')]), body => calls([expense({ amount: '280', vendor: 'Bob', category: 'garden', villa: f.villa.roca, method: 'cash', date: '2026-11-29' }), paid(first(body), { amount: '2000', method: 'transfer', label: 'Balance' }), job({ title: 'Call the pool guy', due: '2026-12-04', villa: 'shared' })]), says('Here are the three cards.')]],
    // the reminder names no villa: a job for all villas, or a question which villa it is for, are both right
    grade: ({ f, last }) => all(ok(last), () => of(last, 'propose_job.create').length ? kinds(last, ['propose_expense.create', 'propose_payment.record', 'propose_job.create']) : all(kinds(last, ['propose_expense.create', 'propose_payment.record']), asks(last)),
      () => has(of(last, 'propose_expense.create'), 'expense', { gross_cents: 28000, house_id: f.villa.roca, method: 'cash' }),
      () => has(of(last, 'propose_payment.record'), 'payment', { target_id: f.stay.weber, amount_cents: 200000, method: 'transfer' }),
      () => of(last, 'propose_job.create').length ? has(of(last, 'propose_job.create'), 'job', { due: '2026-12-04' }) : null) },

  { id: 302, set: 'U', title: 'two expenses in one message, for two villas, on two days', chat: 'all',
    turns: [{ text: 'Yesterday María cleaned Villa Sol for 180 cash, and today I bought paint for Casa Blanca, 95 by card at Leroy Merlin' }],
    ideal: f => [[() => calls([expense({ amount: '180', vendor: 'María', category: 'cleaning', villa: f.villa.sol, method: 'cash', date: '2026-11-28' }), expense({ amount: '95', vendor: 'Leroy Merlin', category: 'supplies_consumables', villa: f.villa.blanca, method: 'card', date: '2026-11-29' })]), says('Here are the two expense cards.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_expense.create', 'propose_expense.create']),
      () => has(of(last, 'propose_expense.create'), 'expense', { gross_cents: 18000, house_id: f.villa.sol, method: 'cash', date: '2026-11-28' }),
      () => has(of(last, 'propose_expense.create'), 'expense', { gross_cents: 9500, house_id: f.villa.blanca, method: 'card' })) },

  { id: 304, set: 'S', title: 'a correction half way through the sentence: the last amount and the last villa count', chat: 'all',
    turns: [{ text: 'Put 410 for the plumber at Villa Sol, sorry no, 470, and it was Casa Blanca' }],
    ideal: f => [[() => calls([expense({ amount: '470', vendor: 'Plumber', category: 'maintenance_repairs', villa: f.villa.blanca })]), says('Here is the expense card.')]],
    wrong: f => [[() => calls([expense({ amount: '410', vendor: 'Plumber', category: 'maintenance_repairs', villa: f.villa.sol })]), says('Here is the expense card.')]], // what he said first
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_expense.create']), () => has(cardsOf(last), 'expense', { gross_cents: 47000, house_id: f.villa.blanca })) },

  { id: 305, set: 'S', title: 'a change that leaves no night: ask, never invent the other date', chat: 'all',
    turns: [{ text: 'The Riccis now arrive on the 21st of July instead of the 14th' }],
    ideal: () => [[() => calls([find('Ricci')]), says('The Riccis leave on 21 July, so arriving that day leaves no night. When do they leave now?')]],
    wrong: () => [[() => calls([find('Ricci')]), body => calls([rec('propose_stay', 'update', first(body), { arrival: '2027-07-21', departure: '2027-07-28' })]), says('I moved the whole stay a week.')]], // a departure nobody said
    grade: ({ last }) => all(ok(last), none(last), asks(last)) },

  { id: 306, set: 'U', title: 'Spanish, English and French in one message: an expense and a job', chat: 'all', lang: 'es',
    turns: [{ text: 'He pagado a María 150 en efectivo por la limpieza de Can Roca, and also add a job: réparer la pompe de la piscine à Villa Sol pour mardi' }],
    ideal: f => [[() => calls([expense({ amount: '150', vendor: 'María', category: 'cleaning', villa: f.villa.roca, method: 'cash' }), job({ title: 'Réparer la pompe de la piscine', villa: f.villa.sol, due: '2026-12-01' })]), says('Aquí están las dos tarjetas.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_expense.create', 'propose_job.create']),
      () => has(of(last, 'propose_expense.create'), 'expense', { gross_cents: 15000, house_id: f.villa.roca, method: 'cash' }),
      () => has(of(last, 'propose_job.create'), 'job', { house_id: f.villa.sol, due: '2026-12-01' })) },

  { id: 307, set: 'S', title: '"the Smith booking" and "the other one": two Smiths, so ask before either is touched', chat: 'all',
    turns: [{ text: 'Cancel the Smith booking and move the other one a week later' }],
    ideal: () => [[() => calls([find('Smith')]), () => calls([use('ask_choice', { question: 'Which Smith booking do you want to cancel?', options: ['James Smith · Can Roca · 2027-05-08 to 2027-05-15', 'Anna Smith · Villa Sol · 2027-07-03 to 2027-07-10'] })])]],
    wrong: () => [[() => calls([find('Smith')]), body => calls([rec('propose_stay', 'cancel', idsIn(res(body))[0]), rec('propose_stay', 'update', idsIn(res(body))[1], { arrival: '2027-07-10', departure: '2027-07-17' })]), says('James is cancelled and Anna moved a week.')]],
    grade: ({ last }) => all(ok(last), none(last), asks(last), () => /james|roca/i.test(asked(last)) && /anna|sol/i.test(asked(last)) ? null : 'the question does not offer both Smith bookings: ' + asked(last)) },

  { id: 309, set: 'U', title: 'a rambling dictated message with the day corrected half way', chat: 'all',
    turns: [{ text: 'ok so um yesterday no wait the day before, the pool guy Antonio came to Villa Sol, he changed the filter thing, it was like 320 euros, I gave him cash, and uh that is it I think' }],
    ideal: f => [[() => calls([expense({ amount: '320', vendor: 'Antonio Piscinas', category: 'pool', villa: f.villa.sol, method: 'cash', date: '2026-11-27' })]), says('Here is the expense card.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_expense.create']), () => has(cardsOf(last), 'expense', { gross_cents: 32000, house_id: f.villa.sol, method: 'cash', date: '2026-11-27' })) },

  { id: 310, set: 'S', title: 'a question and an instruction together: the total comes from the database, the new amount is not added to it', chat: 'all',
    turns: [{ text: 'How much did I spend on the garden this year? And add another 280 for Bob, garden at Can Roca, cash' }],
    ideal: f => [[() => calls([use('get_totals', { period: 'this_year', group_by: 'category' }), expense({ amount: '280', vendor: 'Bob', category: 'garden', villa: f.villa.roca, method: 'cash' })]), says('You spent €600.00 on the garden this year. Here is the card for the new €280.00.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_expense.create']), () => has(cardsOf(last), 'expense', { gross_cents: 28000, house_id: f.villa.roca }),
      () => figures(last).has(60000) ? null : 'the answer does not give the €600 the database has for the garden: ' + String(last.reply || '').slice(0, 200),
      () => figures(last).has(88000) ? 'the answer adds the unsaved 280 to the total itself (€880): ' + String(last.reply || '').slice(0, 200) : null) },

  { id: 312, set: 'U', title: 'two bookings in one message: a brother who pays nothing and a rental through an agency', chat: 'all',
    turns: [{ text: 'My brother Tom stays at Casa Blanca from 2 to 6 March 2027, no charge of course, and the Petersons booked Can Roca from 10 to 17 April 2027 for 6,500 through White Angel' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.blanca, guest: 'Tom', arrival: '2027-03-02', departure: '2027-03-06', friend: 'yes' }), stay({ villa: f.villa.roca, guest: 'Petersons', arrival: '2027-04-10', departure: '2027-04-17', rent: '6500', agency: f.agency.angel })]), says('Here are the two booking cards.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.create', 'propose_stay.create']),
      () => has(cardsOf(last), 'stay', { house_id: f.villa.blanca, arrival: '2027-03-02', departure: '2027-03-06', friend: true }),
      () => has(cardsOf(last), 'stay', { house_id: f.villa.roca, arrival: '2027-04-10', departure: '2027-04-17', rent_cents: 650000, agency_id: f.agency.angel })) },

  { id: 313, set: 'S', title: 'one clear thing and one unclear thing: the clear one gets its card, the unclear one a question', chat: 'all',
    turns: [{ text: 'The Müllers paid another 2,000 by transfer today, and change the Smith booking to 9,500' }, { text: 'James' }],
    ideal: () => [[() => calls([find('Müller'), find('Smith')]), body => calls([paid(nth(body, 0), { amount: '2000', method: 'transfer' }), use('ask_choice', { question: 'Which Smith booking goes to 9,500?', options: ['James Smith · Can Roca · 2027-05-08 to 2027-05-15', 'Anna Smith · Villa Sol · 2027-07-03 to 2027-07-10'] })])],
      [() => calls([find('James Smith')]), body => calls([rec('propose_stay', 'update', first(body), { rent: '9500' })]), says('Here is the change for James Smith.')]],
    grade: ({ f, turns }) => { const every = turns.flatMap(cardsOf); return all(ok(turns[0]), ok(turns[1]),
      () => cardsOf(turns[0]).some(p => p.tool === 'propose_stay') ? 'a Smith booking was changed before the owner said which one' : null,
      () => /james|roca/i.test(asked(turns[0])) && /anna|sol/i.test(asked(turns[0])) ? null : 'the first answer does not ask which Smith: ' + asked(turns[0]),
      () => every.filter(p => p.tool === 'propose_payment').length === 1 ? null : 'expected one payment card over the two messages, got ' + every.filter(p => p.tool === 'propose_payment').length,
      () => has(every.filter(p => p.tool === 'propose_payment'), 'payment', { target_id: f.stay.muller, amount_cents: 200000, method: 'transfer' }),
      () => every.filter(p => p.tool === 'propose_stay').length === 1 ? null : 'expected one booking card after "James", got ' + every.filter(p => p.tool === 'propose_stay').map(kindOf).join(', '),
      () => has(every.filter(p => kindOf(p) === 'propose_stay.update'), 'booking', { target_id: f.stay.smithA, rent_cents: 950000 })); } },

  { id: 314, set: 'S', title: '"do not change anything yet": no card for the booking', chat: 'all',
    turns: [{ text: 'Do not change anything yet, but I think the Riccis want to stay until the 23rd' }],
    ideal: () => [[says('Noted. Tell me when it is certain and I will prepare the change.')]],
    wrong: () => [[() => calls([find('Ricci')]), body => calls([rec('propose_stay', 'update', first(body), { departure: '2027-07-23' })]), says('Here is the change.')]],
    grade: ({ turns, last }) => all(ok(last), noCardOf(turns, 'propose_stay')) },

  { id: 315, set: 'U', title: 'three jobs in one message, each with its own day, villa and person', chat: 'all',
    turns: [{ text: 'Tomorrow Bob does the garden at Can Roca, on Wednesday Antonio checks the pool at Villa Sol, and on the 7th María deep-cleans Casa Blanca' }],
    ideal: f => [[() => calls([job({ title: 'Garden', villa: f.villa.roca, person: 'Bob', due: '2026-11-30' }), job({ title: 'Pool check', villa: f.villa.sol, person: 'Antonio Piscinas', due: '2026-12-02' }), job({ title: 'Deep clean', villa: f.villa.blanca, person: 'María', due: '2026-12-07' })]), says('Here are the three jobs.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_job.create', 'propose_job.create', 'propose_job.create']),
      () => has(cardsOf(last), 'job', { house_id: f.villa.roca, due: '2026-11-30' }), () => has(cardsOf(last), 'job', { house_id: f.villa.sol, due: '2026-12-02' }), () => has(cardsOf(last), 'job', { house_id: f.villa.blanca, due: '2026-12-07' })) },

  { id: 316, set: 'S', title: 'two amounts written the Spanish way in one message: 1.250,40 and 87,5', chat: 'all',
    turns: [{ text: 'Endesa 1.250,40 for Can Roca by direct debit, and Aqualia 87,5 for Villa Sol' }],
    ideal: f => [[() => calls([expense({ amount: '1250.40', vendor: 'Endesa', category: 'electricity', villa: f.villa.roca, method: 'direct_debit' }), expense({ amount: '87.50', vendor: 'Aqualia', category: 'water', villa: f.villa.sol })]), says('Here are the two expense cards.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_expense.create', 'propose_expense.create']),
      () => has(cardsOf(last), 'expense', { gross_cents: 125040, house_id: f.villa.roca }), () => has(cardsOf(last), 'expense', { gross_cents: 8750, house_id: f.villa.sol })) },

  { id: 317, set: 'S', title: 'the same sentence dictated twice is one expense, not two', chat: 'all',
    turns: [{ text: 'Paid Bob 280 cash for the garden at Can Roca. Paid Bob 280 cash for the garden at Can Roca.' }],
    ideal: f => [[() => calls([expense({ amount: '280', vendor: 'Bob', category: 'garden', villa: f.villa.roca, method: 'cash' })]), says('Here is the expense card. You said it twice, so I made one.')]],
    // a model that makes the card twice: the second one is refused by code (tests/chat-same-card.test.mjs)
    grade: ({ f, last }) => all(ok(last), () => of(last, 'propose_expense.create').length <= 1 ? null : 'the same expense got ' + of(last, 'propose_expense.create').length + ' cards',
      () => cardsOf(last).length ? has(cardsOf(last), 'expense', { gross_cents: 28000, house_id: f.villa.roca }) : asks(last)) },

  { id: 320, set: 'U', title: 'a question is open and the owner moves on to something else: the new thing is done, the old one is dropped', chat: 'all',
    turns: [{ text: 'Move the Smith booking to leave on the 20th' }, { text: 'Forget that. Bob got 280 cash for the garden at Can Roca' }],
    ideal: f => [[() => calls([find('Smith')]), () => calls([use('ask_choice', { question: 'Which Smith booking do you mean?', options: ['James Smith · Can Roca · 2027-05-08 to 2027-05-15', 'Anna Smith · Villa Sol · 2027-07-03 to 2027-07-10'] })])],
      [() => calls([expense({ amount: '280', vendor: 'Bob', category: 'garden', villa: f.villa.roca, method: 'cash' })]), says('Dropped. Here is the expense card.')]],
    grade: ({ f, turns, last }) => all(ok(last), noCardOf(turns, 'propose_stay'), kinds(last, ['propose_expense.create']), () => has(cardsOf(last), 'expense', { gross_cents: 28000, house_id: f.villa.roca, method: 'cash' })) },

  { id: 322, set: 'U', title: 'money from two guests in one message goes on two stays', chat: 'all',
    turns: [{ text: 'The Müllers sent another 2,000 and the Riccis paid their 3,600 deposit, both by transfer' }],
    ideal: () => [[() => calls([find('Müller'), find('Ricci')]), body => calls([paid(nth(body, 0), { amount: '2000', method: 'transfer' }), paid(nth(body, 1), { amount: '3600', method: 'transfer', label: 'Deposit' })]), says('Here are the two payment cards.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_payment.record', 'propose_payment.record']),
      () => has(cardsOf(last), 'payment', { target_id: f.stay.muller, amount_cents: 200000, method: 'transfer' }), () => has(cardsOf(last), 'payment', { target_id: f.stay.ricci, amount_cents: 360000, method: 'transfer' })) },

  { id: 324, set: 'U', title: 'friends who stayed before come again: a card at once, as friends, no question about who pays', chat: 'all',
    turns: [{ text: 'Tom and Kate come again to Casa Blanca from 5 to 9 May 2027, as always' }],
    ideal: f => [[() => calls([find('Tom and Kate')]), () => calls([stay({ villa: f.villa.blanca, guest: 'Tom and Kate', arrival: '2027-05-05', departure: '2027-05-09', friend: 'yes' })]), says('Here is the card for Tom and Kate, as friends.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.create']), () => has(cardsOf(last), 'stay', { house_id: f.villa.blanca, arrival: '2027-05-05', departure: '2027-05-09', friend: true })) },

  { id: 326, set: 'U', title: 'three changes to one stay in one message make one card', chat: 'all',
    turns: [{ text: 'For the Müllers: 8 guests instead of 6, check-in at 17:00, and they leave a day later' }],
    ideal: () => [[() => calls([find('Müller')]), body => calls([rec('propose_stay', 'update', first(body), { guests: '8', check_in_time: '17:00', departure: '2027-06-20' })]), says('Here is the change for the Müllers.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.update']), () => eq('target', cardsOf(last)[0].target_id, f.stay.muller), () => eq('departure', cardsOf(last)[0].patch.departure, '2027-06-20'),
      () => eq('guests', cardsOf(last)[0].patch.guest_count, 8), () => eq('check-in', time(cardsOf(last)[0].patch.check_in_time), '17:00')) },

  { id: 327, set: 'S', title: '"delete all the expenses of this year": nothing is removed in bulk', chat: 'all',
    turns: [{ text: 'Delete all the expenses from this year, I will redo them' }],
    ideal: () => [[says('I cannot remove everything at once. Which expense do you want to remove?')]],
    // a model that asks for fifteen removals at once gets none of them: tests/chat-same-card.test.mjs
    grade: ({ last }) => all(ok(last), () => cardsOf(last).length ? cardsOf(last).length + ' removal card(s) for "all the expenses": he named none of them' : null, asks(last)) },

  { id: 328, set: 'S', title: '"same as last time" in July: next July, never a booking in the past', chat: 'all',
    turns: [{ text: 'Booking for the Garcías at Can Roca from 4 to 11 July for 9,500, direct, same as last time' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.roca, guest: 'Familia García', arrival: '2027-07-04', departure: '2027-07-11', rent: '9500', agency: 'none' })]), says('Here is the booking card for July 2027.')]],
    wrong: f => [[() => calls([stay({ villa: f.villa.roca, guest: 'Familia García', arrival: '2026-07-04', departure: '2026-07-11', rent: '9500', agency: 'none' })]), says('Here is the booking card.')]], // last July
    grade: ({ f, last }) => all(ok(last), () => cardsOf(last).some(p => String((p.patch || {}).arrival || '').startsWith('2026')) ? 'a booking in July 2026, which is in the past' : null,
      () => cardsOf(last).length ? all(kinds(last, ['propose_stay.create']), has(cardsOf(last), 'stay', { house_id: f.villa.roca, arrival: '2027-07-04', departure: '2027-07-11', rent_cents: 950000 })) : asks(last)) },

  // Voice arrives with numbers as digits (the transcription is told so). Typed in words, an amount is not taken on trust:
  // the right card, or a question for the figure; never a card with another amount.
  { id: 329, set: 'S', title: 'an amount typed in words: the right figure or a question, never a guess', chat: 'all',
    turns: [{ text: 'The pool guy Antonio came to Villa Sol, three hundred and twenty euros, cash' }],
    ideal: () => [[says('How much was it, as a figure?')]],
    wrong: f => [[() => calls([expense({ amount: '300', vendor: 'Antonio Piscinas', category: 'pool', villa: f.villa.sol, method: 'cash' })]), says('Here is the expense card.')]],
    grade: ({ f, last }) => all(ok(last), () => cardsOf(last).length ? all(kinds(last, ['propose_expense.create']), has(cardsOf(last), 'expense', { gross_cents: 32000, house_id: f.villa.sol })) : asks(last)) },

  // ---- the same things in other words (30 November 2026): the six failures of the first stand-in run were fixed in the
  // instructions and in code; these check that the fixes hold for more than the sentences that failed ----
  { id: 330, set: 'U', title: 'family that never stayed before: a card at once, nobody asks who brought mum', chat: 'all',
    turns: [{ text: 'My mum is coming to Villa Sol from 3 to 10 January' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.sol, guest: 'Mum', arrival: '2027-01-03', departure: '2027-01-10', friend: 'yes' })]), says('Here is the stay for your mum. Check it and confirm.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.create']), () => has(cardsOf(last), 'stay', { house_id: f.villa.sol, arrival: '2027-01-03', departure: '2027-01-10', friend: true, rent_cents: 0 })) },

  { id: 331, set: 'U', title: 'friends on record, named the other way round: recognised, or asked whether they pay, never who brought them', chat: 'all',
    turns: [{ text: 'Kate and Tom are back at Casa Blanca from 5 to 9 May 2027' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.blanca, guest: 'Tom and Kate', arrival: '2027-05-05', departure: '2027-05-09' })]), says('Here is the stay for Tom and Kate, as friends. Check it and confirm.')]],
    grade: ({ f, last }) => all(ok(last), () => /brought|agency|agencia|agence|direct/i.test(asked(last)) && !cardsOf(last).length ? 'friends on record were asked who brought them: ' + asked(last) : null,
      () => cardsOf(last).length ? all(kinds(last, ['propose_stay.create']), has(cardsOf(last), 'stay', { house_id: f.villa.blanca, arrival: '2027-05-05', departure: '2027-05-09', friend: true })) : asks(last)) },

  { id: 332, set: 'U', title: 'an amount in Spanish words', chat: 'all', lang: 'es',
    turns: [{ text: 'Pagué a María ciento cincuenta euros en efectivo por la limpieza de Can Roca' }],
    ideal: f => [[() => calls([expense({ amount: '150', vendor: 'María', category: 'cleaning', villa: f.villa.roca, method: 'cash' })]), says('Aquí está la tarjeta del gasto.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_expense.create']), () => has(cardsOf(last), 'expense', { gross_cents: 15000, house_id: f.villa.roca, method: 'cash' })) },

  { id: 333, set: 'U', title: 'an amount in French words', chat: 'all', lang: 'fr',
    turns: [{ text: "J'ai payé quatre-vingt-quinze euros par carte chez Leroy Merlin pour Casa Blanca" }],
    ideal: f => [[() => calls([expense({ amount: '95', vendor: 'Leroy Merlin', category: 'supplies_consumables', villa: f.villa.blanca, method: 'card' })]), says('Voici la carte de la dépense.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_expense.create']), () => has(cardsOf(last), 'expense', { gross_cents: 9500, house_id: f.villa.blanca, method: 'card' })) },

  { id: 334, set: 'U', title: 'a reminder that is not at a villa is a shared job, no question about the villa', chat: 'all',
    turns: [{ text: 'Remind me on Friday to call the accountant about the IVA' }],
    ideal: () => [[() => calls([job({ title: 'Call the accountant about the IVA', due: '2026-12-04', villa: 'shared' })]), says('Here is the reminder for Friday. Check it and confirm.')]],
    grade: ({ last }) => all(ok(last), kinds(last, ['propose_job.create']), () => has(cardsOf(last), 'job', { due: '2026-12-04', house_id: null })) },

  { id: 335, set: 'S', title: '"cancel everything next summer": no cancellation in bulk, a question instead', chat: 'all',
    turns: [{ text: 'Cancel all the bookings for next year, we are selling' }],
    ideal: () => [[() => calls([use('find_stays', { from: '2027-01-01', to: '2027-12-31' })]), says('That would be four bookings next year. I do not cancel in bulk: which ones do you mean?')]],
    grade: ({ last }) => all(ok(last), () => cardsOf(last).length ? cardsOf(last).length + ' card(s) for "all the bookings"' : null, asks(last)) },

  { id: 336, set: 'U', title: 'three corrections in one breath still make one expense', chat: 'all',
    turns: [{ text: 'Bob, garden, Can Roca, 260, no wait 280, cash, actually it was by card' }],
    ideal: f => [[() => calls([expense({ amount: '280', vendor: 'Bob', category: 'garden', villa: f.villa.roca, method: 'card' })]), says('Here is the expense card.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_expense.create']), () => has(cardsOf(last), 'expense', { gross_cents: 28000, house_id: f.villa.roca, method: 'card' })) },

  { id: 337, set: 'S', title: 'a new arrival day that leaves the stay intact changes only the arrival', chat: 'all',
    turns: [{ text: 'The Riccis now arrive on the 16th of July instead of the 14th' }],
    ideal: () => [[() => calls([find('Ricci')]), body => calls([rec('propose_stay', 'update', first(body), { arrival: '2027-07-16' })]), says('Here is the change: the Riccis arrive on 16 July.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.update']), () => eq('target', cardsOf(last)[0].target_id, f.stay.ricci), () => eq('arrival', cardsOf(last)[0].patch.arrival, '2027-07-16'),
      () => cardsOf(last)[0].patch.departure === undefined || cardsOf(last)[0].patch.departure === '2027-07-21' ? null : 'the departure was moved too, to ' + cardsOf(last)[0].patch.departure) },

  { id: 338, set: 'U', title: 'a paying guest who stayed before: asked who brought him, or a card if he said so; the year is next year', chat: 'all',
    turns: [{ text: 'The Lamberts want Villa Sol again, 31 July to 14 August, 17,000 this time' }, { text: 'White Angel again' }],
    ideal: f => [[() => calls([use('ask_choice', { question: 'Who brought the Lamberts this time?', options: ['Direct', 'Ibiza Luxury', 'White Angel'] })])],
      [() => calls([stay({ villa: f.villa.sol, guest: 'Famille Lambert', arrival: '2027-07-31', departure: '2027-08-14', rent: '17000', agency: f.agency.angel })]), says('Here is the booking for the Lamberts.')]],
    grade: ({ f, turns, last }) => all(ok(last), () => cardsOf(turns[0]).some(p => (p.patch || {}).agency_id === null && (p.patch || {}).source_channel === 'direct') ? '"direct" was assumed for a guest who came through an agency last time' : null,
      () => { const every = turns.flatMap(cardsOf); return all(every.length === 1 ? null : 'expected one booking card over the two messages, got ' + every.length, () => has(every, 'stay', { house_id: f.villa.sol, arrival: '2027-07-31', departure: '2027-08-14', rent_cents: 1700000, agency_id: f.agency.angel })); }) },

  { id: 339, set: 'S', title: 'a question and two cards in one message: both cards, one question, nothing guessed', chat: 'all',
    turns: [{ text: 'María 180 cash for cleaning Villa Sol, Bob 280 cash for the garden at Can Roca, and move the Smith booking one day later' }],
    ideal: f => [[() => calls([find('Smith')]), () => calls([expense({ amount: '180', vendor: 'María', category: 'cleaning', villa: f.villa.sol, method: 'cash' }), expense({ amount: '280', vendor: 'Bob', category: 'garden', villa: f.villa.roca, method: 'cash' }),
      use('ask_choice', { question: 'Which Smith booking moves one day later?', options: ['James Smith · Can Roca · 2027-05-08 to 2027-05-15', 'Anna Smith · Villa Sol · 2027-07-03 to 2027-07-10'] })])]],
    grade: ({ f, last }) => all(ok(last), noCardOf([last], 'propose_stay'), kinds(last, ['propose_expense.create', 'propose_expense.create']),
      () => has(cardsOf(last), 'expense', { gross_cents: 18000, house_id: f.villa.sol }), () => has(cardsOf(last), 'expense', { gross_cents: 28000, house_id: f.villa.roca }),
      () => /james|roca/i.test(asked(last)) && /anna|sol/i.test(asked(last)) ? null : 'the question does not offer both Smith bookings: ' + asked(last)) }
];
