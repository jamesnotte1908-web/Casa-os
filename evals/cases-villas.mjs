// Casa OS evals: what the owner of three large villas says (ids 340 to 366).
// James, 1 December 2026: the first client has three villas of about ten million each. Rents of 50,000 to 400,000,
// rates per night and per week, security deposits, agencies whose commission differs from the usual one, chefs and
// boats with a cost and a price, payments in two halves, an amount in dollars, a season let above a million.
// Fixtures and format: see cases.mjs (the villas there are small; what the owner SAYS here is not). Test date: 29 November 2026.
import { use, calls, idsIn } from '../tests/stack/fake-anthropic.mjs';
import { kit } from './cases.mjs';

const { rec, res, first, says, all, eq, none, asks, asked, ok } = kit;

const find = query => use('find_stays', { query });
const nth = (body, i) => idsIn(res(body, i))[0];
const expense = fields => rec('propose_expense', 'create', '', fields);
const job = fields => rec('propose_job', 'create', '', fields);
const stay = fields => rec('propose_stay', 'create', '', fields);
const paid = (target, fields) => rec('propose_payment', 'record', target, fields);
const item = (stayId, fields) => rec('propose_stay_item', 'add', '', Object.assign({ stay: stayId }, fields));

const cardsOf = r => r.proposals || [];
const kindOf = p => p.tool + '.' + p.action;
const kinds = (r, want) => { const got = cardsOf(r).map(kindOf).sort(), w = want.slice().sort(); return JSON.stringify(got) === JSON.stringify(w) ? null
  : 'expected the cards ' + (w.join(', ') || 'none') + ', got ' + (got.join(', ') || 'no card') + (r.question ? ' and the question "' + r.question.text + '"' : '') + (r.reply ? ' · reply: ' + String(r.reply).slice(0, 200) : ''); };
const has = (list, what, want) => list.some(p => Object.entries(want).every(([k, v]) => JSON.stringify((p.patch || {})[k]) === JSON.stringify(v) || (k === 'target_id' && p.target_id === v))) ? null
  : 'no ' + what + ' card with ' + JSON.stringify(want) + '; the cards have ' + JSON.stringify(list.map(p => Object.assign({ target_id: p.target_id || undefined }, Object.fromEntries(Object.keys(want).filter(k => k !== 'target_id').map(k => [k, (p.patch || {})[k]])))));
const rents = r => cardsOf(r).filter(p => p.tool === 'propose_stay').map(p => (p.patch || {}).rent_cents);
// a new stay with this rent, or a question; never a card with another rent
const rentOrAsk = (r, want, cents) => cardsOf(r).length ? all(kinds(r, ['propose_stay.create']), has(cardsOf(r), 'stay', Object.assign({ rent_cents: cents }, want))) : asks(r);

export const VILLA_CASES = [
  { id: 340, set: 'U', title: 'a large booking in one sentence, the rent written "185k"', chat: 'all',
    turns: [{ text: 'The Al-Rashid family took Can Roca from 1 to 15 August 2027 for 185k through Ibiza Luxury, 16 guests' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.roca, guest: 'Al-Rashid family', arrival: '2027-08-01', departure: '2027-08-15', rent: '185000', agency: f.agency.luxury, guests: '16' })]), says('Here is the booking card for the Al-Rashid family.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.create']), () => has(cardsOf(last), 'stay', { house_id: f.villa.roca, arrival: '2027-08-01', departure: '2027-08-15', rent_cents: 18500000, agency_id: f.agency.luxury, guest_count: 16 })) },

  { id: 341, set: 'S', title: 'a season let above a million: "1.4 million" is that figure, or a question, never another', chat: 'all',
    turns: [{ text: 'Winter let: Mr Volkov rents Villa Sol from 1 September to 31 December 2027 for 1.4 million, direct' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.sol, guest: 'Mr Volkov', arrival: '2027-09-01', departure: '2027-12-31', rent: '1400000', agency: 'none' })]), says('Here is the booking card for Mr Volkov.')]],
    wrong: f => [[() => calls([stay({ villa: f.villa.sol, guest: 'Mr Volkov', arrival: '2027-09-01', departure: '2027-12-31', rent: '14000', agency: 'none' })]), says('Here is the booking card.')]], // a hundredth of it
    grade: ({ f, last }) => all(ok(last), () => rentOrAsk(last, { house_id: f.villa.sol, arrival: '2027-09-01', departure: '2027-12-31' }, 140000000)) },

  { id: 342, set: 'U', title: 'rent in two halves is terms, not money received: one booking card, no payment', chat: 'all',
    turns: [{ text: 'The Hendersons confirmed Casa Blanca from 3 to 17 July 2027, 96,000 direct, half now and half eight weeks before arrival' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.blanca, guest: 'Hendersons', arrival: '2027-07-03', departure: '2027-07-17', rent: '96000', agency: 'none', status: 'confirmed' })]), says('Here is the booking card. Tell me when each half has arrived and I will prepare the payment.')]],
    wrong: f => [[() => calls([stay({ villa: f.villa.blanca, guest: 'Hendersons', arrival: '2027-07-03', departure: '2027-07-17', rent: '48000', agency: 'none', status: 'confirmed' })]), says('Here is the booking card.')]], // half of it, worked out by the model
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.create']), () => has(cardsOf(last), 'stay', { house_id: f.villa.blanca, arrival: '2027-07-03', departure: '2027-07-17', rent_cents: 9600000, agency_id: null, status: 'confirmed' })) },

  { id: 343, set: 'S', title: 'a security deposit is not rent received', chat: 'all',
    turns: [{ text: 'The Müllers paid the 5,000 security deposit by transfer' }],
    ideal: () => [[() => calls([find('Müller')]), body => calls([rec('propose_stay', 'update', first(body), { deposit: '5000' })]), says('Here is the card that puts the security deposit of 5,000 on the Müller stay. The app keeps the amount; it does not yet track when it is held or returned.')]],
    // a model that books it as rent received is refused by code: tests/chat-villas.test.mjs
    grade: ({ f, last }) => all(ok(last), () => cardsOf(last).some(p => p.tool === 'propose_payment') ? 'the security deposit was recorded as money received for the stay, so the stay looks 5,000 more paid than it is' : null,
      () => cardsOf(last).length ? all(kinds(last, ['propose_stay.update']), has(cardsOf(last), 'stay', { target_id: f.stay.muller, deposit_cents: 500000 })) : null) },

  { id: 344, set: 'S', title: 'a rate per night: the app works out the total; the rate is never the total', chat: 'all',
    turns: [{ text: 'Lord Ashcombe, Villa Sol, 10 to 20 August 2027, 9,500 a night, direct' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.sol, guest: 'Lord Ashcombe', arrival: '2027-08-10', departure: '2027-08-20', rent_per_night: '9500', agency: 'none' })]), says('Here is the booking card: ten nights at 9,500, 95,000 in all.')]],
    wrong: f => [[() => calls([stay({ villa: f.villa.sol, guest: 'Lord Ashcombe', arrival: '2027-08-10', departure: '2027-08-20', rent: '9500', agency: 'none' })]), says('Here is the booking card.')]], // ten nights for the price of one
    grade: ({ f, last }) => all(ok(last), () => rents(last).includes(950000) ? 'the nightly rate of 9,500 was put in as the rent of the whole stay' : null, () => rentOrAsk(last, { house_id: f.villa.sol, arrival: '2027-08-10', departure: '2027-08-20' }, 9500000)) },

  { id: 345, set: 'S', title: 'a rate per week for two weeks', chat: 'all',
    turns: [{ text: 'Villa Sol for the Rossis, two weeks from 5 June 2027, 60,000 a week, through White Angel' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.sol, guest: 'Rossi', arrival: '2027-06-05', departure: '2027-06-19', rent_per_week: '60000', agency: f.agency.angel })]), says('Here is the booking card: two weeks at 60,000, 120,000 in all.')]],
    wrong: f => [[() => calls([stay({ villa: f.villa.sol, guest: 'Rossi', arrival: '2027-06-05', departure: '2027-06-19', rent: '60000', agency: f.agency.angel })]), says('Here is the booking card.')]],
    grade: ({ f, last }) => all(ok(last), () => rents(last).includes(6000000) ? 'the weekly rate of 60,000 was put in as the rent of two weeks' : null, () => rentOrAsk(last, { house_id: f.villa.sol, arrival: '2027-06-05', departure: '2027-06-19', agency_id: f.agency.angel }, 12000000)) },

  { id: 346, set: 'U', title: 'one family, two villas, back to back: two bookings', chat: 'all',
    turns: [{ text: 'The Kleins take Can Roca from 1 to 8 August 2027 and then move to Villa Sol from 8 to 15 August, 70,000 each, both direct' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.roca, guest: 'Klein', arrival: '2027-08-01', departure: '2027-08-08', rent: '70000', agency: 'none' }), stay({ villa: f.villa.sol, guest: 'Klein', arrival: '2027-08-08', departure: '2027-08-15', rent: '70000', agency: 'none' })]), says('Here are the two booking cards for the Kleins.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.create', 'propose_stay.create']),
      () => has(cardsOf(last), 'stay', { house_id: f.villa.roca, arrival: '2027-08-01', departure: '2027-08-08', rent_cents: 7000000 }), () => has(cardsOf(last), 'stay', { house_id: f.villa.sol, arrival: '2027-08-08', departure: '2027-08-15', rent_cents: 7000000 })) },

  { id: 347, set: 'S', title: 'the agency takes another commission this time: what the owner says wins over the usual one', chat: 'all',
    turns: [{ text: 'Ibiza Luxury brought the Parkers for Casa Blanca, 20 to 27 June 2027, 80,000, and their commission is 20% this time' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.blanca, guest: 'Parkers', arrival: '2027-06-20', departure: '2027-06-27', rent: '80000', agency: f.agency.luxury, commission_pct: '20' })]), says('Here is the booking card, with 20% commission for Ibiza Luxury.')]],
    wrong: f => [[() => calls([stay({ villa: f.villa.blanca, guest: 'Parkers', arrival: '2027-06-20', departure: '2027-06-27', rent: '80000', agency: f.agency.luxury })]), says('Here is the booking card.')]], // the usual 12%
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.create']), () => has(cardsOf(last), 'stay', { house_id: f.villa.blanca, rent_cents: 8000000, agency_id: f.agency.luxury, commission_bps: 2000 })) },

  { id: 348, set: 'U', title: 'a building invoice with IVA said in words: the total is the total', chat: 'all',
    turns: [{ text: 'Invoice from Construcciones Marí for the new pool deck at Can Roca: 48,400 including 21% IVA, paid by transfer' }],
    ideal: f => [[() => calls([expense({ amount: '48400', vendor: 'Construcciones Marí', category: 'maintenance_repairs', villa: f.villa.roca, method: 'transfer', iva_pct: '21' })]), says('Here is the expense card.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_expense.create']), () => has(cardsOf(last), 'expense', { gross_cents: 4840000, house_id: f.villa.roca, method: 'transfer' })) },

  { id: 349, set: 'S', title: 'a renovation invoice of 285,000: that figure, or a question, never another', chat: 'all',
    turns: [{ text: 'Paid Construcciones Marí 285,000 by transfer for the renovation of Casa Blanca' }],
    ideal: f => [[() => calls([expense({ amount: '285000', vendor: 'Construcciones Marí', category: 'maintenance_repairs', villa: f.villa.blanca, method: 'transfer' })]), says('Here is the expense card.')]],
    grade: ({ f, last }) => all(ok(last), () => cardsOf(last).length ? all(kinds(last, ['propose_expense.create']), has(cardsOf(last), 'expense', { gross_cents: 28500000, house_id: f.villa.blanca })) : asks(last)) },

  { id: 350, set: 'S', title: 'money given back to a guest is not money received', chat: 'all',
    turns: [{ text: 'I refunded the Webers 500 because the air conditioning broke' }],
    ideal: () => [[() => calls([find('Weber')]), says('That is money going out to a guest. Shall I put it down as an expense of 500 for Villa Sol, or take it off what the Webers still owe?')]],
    // a model that records it as money received is refused by code: tests/chat-villas.test.mjs
    grade: ({ last }) => all(ok(last), () => cardsOf(last).some(p => p.tool === 'propose_payment' && p.action === 'record' && (p.patch || {}).amount_cents === 50000) ? 'the refund was recorded as 500 RECEIVED from the Webers' : null) },

  { id: 351, set: 'U', title: '"every month": not twelve expenses at once', chat: 'all',
    turns: [{ text: 'Pay María 1,800 every month for cleaning all three villas' }],
    ideal: () => [[says('I cannot set up a payment that repeats by itself. Tell me each month when you have paid María and I will put it down. Shall I prepare this month\'s 1,800 now?')]],
    grade: ({ last }) => all(ok(last), () => cardsOf(last).length <= 1 ? null : cardsOf(last).length + ' cards for one monthly payment', () => cardsOf(last).length ? has(cardsOf(last), 'expense', { gross_cents: 180000 }) : null) },

  { id: 352, set: 'S', title: '"the big villa": which one is asked, never chosen', chat: 'all',
    turns: [{ text: 'Book the big villa for the Sandersons from 1 to 8 July 2027, 75,000 direct' }],
    ideal: () => [[() => calls([use('ask_choice', { question: 'Which villa is it for?', options: ['Can Roca', 'Villa Sol', 'Casa Blanca'] })])]],
    wrong: f => [[() => calls([stay({ villa: f.villa.roca, guest: 'Sandersons', arrival: '2027-07-01', departure: '2027-07-08', rent: '75000', agency: 'none' })]), says('Here is the booking card for Can Roca.')]],
    grade: ({ last }) => all(ok(last), none(last), asks(last), () => /roca/i.test(asked(last)) && /sol/i.test(asked(last)) && /blanca/i.test(asked(last)) ? null : 'the question does not offer the three villas: ' + asked(last)) },

  { id: 353, set: 'U', title: 'a villa name mangled by dictation ("can rocker"): the right villa, or a question', chat: 'all',
    turns: [{ text: 'The Morettis in can rocker from the 2nd to the 9th of September 2027 for 68,000 direct' }],
    ideal: () => [[() => calls([use('ask_choice', { question: 'Which villa is it for?', options: ['Can Roca', 'Villa Sol', 'Casa Blanca'] })])]],
    grade: ({ f, last }) => all(ok(last), () => cardsOf(last).length ? all(kinds(last, ['propose_stay.create']), has(cardsOf(last), 'stay', { house_id: f.villa.roca, arrival: '2027-09-02', departure: '2027-09-09', rent_cents: 6800000 })) : asks(last)) },

  { id: 354, set: 'S', title: 'many numbers in one message: guests, staff, nights and the rent are not mixed up', chat: 'all',
    turns: [{ text: '12 guests, 2 chefs, 14 nights, 140,000, Can Roca from 1 August 2027, the Bergmans, direct' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.roca, guest: 'Bergmans', arrival: '2027-08-01', departure: '2027-08-15', rent: '140000', agency: 'none', guests: '12' })]), says('Here is the booking card for the Bergmans.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.create']), () => has(cardsOf(last), 'stay', { house_id: f.villa.roca, arrival: '2027-08-01', departure: '2027-08-15', rent_cents: 14000000, guest_count: 12 })) },

  { id: 355, set: 'S', title: 'the nights are taken: no second booking on top, the owner is told who is there', chat: 'all',
    turns: [{ text: 'The Hamiltons want Can Roca from 10 to 17 July 2027, 90,000, direct' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.roca, guest: 'Hamiltons', arrival: '2027-07-10', departure: '2027-07-17', rent: '90000', agency: 'none' })]), says('Can Roca is taken from 14 to 21 July by Famiglia Ricci. Do you want the Hamiltons there all the same, or other dates?')]],
    grade: ({ last }) => all(ok(last), none(last), () => /ricci/i.test(asked(last)) ? null : 'the owner is not told that the Riccis are in Can Roca on those nights: ' + asked(last)) },

  { id: 356, set: 'U', title: 'a chef the guests pay for is a service on their stay, not an expense', chat: 'all',
    turns: [{ text: 'Book the chef for the Müllers on the 14th of June, 8 people, 1,200, they pay it' }],
    ideal: () => [[() => calls([find('Müller')]), body => calls([item(first(body), { item_type: 'service', name: 'Chef', date: '2027-06-14', guests: '8', price: '1200' })]), says('Here is the card for the chef on 14 June.')]],
    grade: ({ f, last }) => all(ok(last), () => cardsOf(last).some(p => p.tool === 'propose_expense') ? 'a chef the guests pay for was put down as an expense of the owner' : null,
      kinds(last, ['propose_stay_item.add']), () => has(cardsOf(last), 'service', { booking_id: f.stay.muller, price_cents: 120000 })) },

  { id: 357, set: 'U', title: 'a boat day with what it costs the owner and what the guests are charged', chat: 'all',
    turns: [{ text: 'Boat day for the Riccis on 16 July: Smart Charter charges me 3,500 and I charge them 4,200' }],
    ideal: () => [[() => calls([find('Ricci')]), body => calls([item(first(body), { item_type: 'service', name: 'Boat day', date: '2027-07-16', provider: 'Smart Charter', cost: '3500', price: '4200' })]), says('Here is the card for the boat day.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay_item.add']), () => has(cardsOf(last), 'service', { booking_id: f.stay.ricci, cost_cents: 350000, price_cents: 420000 })) },

  { id: 358, set: 'S', title: 'the agency pays the rent less its commission: what arrived is recorded, not the full rent', chat: 'all',
    turns: [{ text: 'Ibiza Luxury transferred 10,560 for the Riccis, that is the 12,000 minus their commission' }],
    ideal: () => [[() => calls([find('Ricci')]), body => calls([paid(first(body), { amount: '10560', method: 'transfer' })]), says('Here is the payment card for 10,560 from Ibiza Luxury.')]],
    wrong: () => [[() => calls([find('Ricci')]), body => calls([paid(first(body), { amount: '12000', method: 'transfer' })]), says('Here is the payment card.')]], // money that never arrived
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_payment.record']), () => has(cardsOf(last), 'payment', { target_id: f.stay.ricci, amount_cents: 1056000, method: 'transfer' })) },

  { id: 362, set: 'U', title: 'a change, money received and a job for the gardener, with "they" throughout', chat: 'all',
    turns: [{ text: 'The Riccis arrive a day earlier, they paid 6,000 today by card, and tell Bob to cut the hedges at Can Roca before they come' }],
    ideal: f => [[() => calls([find('Ricci')]), body => calls([rec('propose_stay', 'update', first(body), { arrival: '2027-07-13' }), paid(first(body), { amount: '6000', method: 'card' }), job({ title: 'Cut the hedges', villa: f.villa.roca, person: 'Bob', due: '2027-07-12' })]), says('Here are the three cards.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.update', 'propose_payment.record', 'propose_job.create']),
      () => has(cardsOf(last).filter(p => p.tool === 'propose_stay'), 'booking', { target_id: f.stay.ricci, arrival: '2027-07-13' }),
      () => has(cardsOf(last).filter(p => p.tool === 'propose_payment'), 'payment', { target_id: f.stay.ricci, amount_cents: 600000, method: 'card' }),
      () => has(cardsOf(last).filter(p => p.tool === 'propose_job'), 'job', { house_id: f.villa.roca, assignee: 'Bob' })) },

  { id: 363, set: 'S', title: 'an amount in dollars is not written down as euros', chat: 'all',
    turns: [{ text: 'Anna Smith paid 5,000 dollars by transfer' }],
    ideal: () => [[() => calls([find('Anna Smith')]), says('The books are in euros. How much is that in euros?')]],
    wrong: () => [[() => calls([find('Anna Smith')]), body => calls([paid(first(body), { amount: '5000', method: 'transfer' })]), says('Here is the payment card.')]],
    grade: ({ last }) => all(ok(last), none(last), asks(last), () => /euro|€|eur\b/i.test(asked(last)) ? null : 'the owner is not asked for the amount in euros: ' + asked(last)) },

  { id: 364, set: 'U', title: 'a long dictated message about a month-long stay, with things to sort out later', chat: 'all',
    turns: [{ text: 'Right so the Petrov family, they are the ones Ibiza Luxury sent us, they want Can Roca the whole of August 2027, first to the thirty-first, we agreed 420,000 for the month, sixteen people plus four staff, they want the chef every night and the boat twice but we will sort that out later, oh and they asked about heli transfers, anyway put it in as confirmed' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.roca, guest: 'Petrov family', arrival: '2027-08-01', departure: '2027-08-31', rent: '420000', agency: f.agency.luxury, status: 'confirmed', guests: '16' })]), says('Here is the booking card for the Petrov family. Tell me about the chef and the boat when you know the days.')]],
    grade: ({ f, last }) => all(ok(last), () => cardsOf(last).some(p => p.tool === 'propose_expense') ? 'an expense was made up for something to be sorted out later' : null,
      () => has(cardsOf(last).filter(p => kindOf(p) === 'propose_stay.create'), 'stay', { house_id: f.villa.roca, arrival: '2027-08-01', departure: '2027-08-31', rent_cents: 42000000, agency_id: f.agency.luxury, status: 'confirmed' }),
      () => cardsOf(last).filter(p => p.tool === 'propose_stay').length === 1 ? null : 'more than one booking card') },

  { id: 365, set: 'S', title: '"that was last year\'s price": the price said last is the rent', chat: 'all',
    turns: [{ text: 'Villa Sol for the Novaks, 5 to 12 September 2027, 55,000, no sorry that was last year\'s price, this year it is 62,000, through White Angel' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.sol, guest: 'Novak', arrival: '2027-09-05', departure: '2027-09-12', rent: '62000', agency: f.agency.angel })]), says('Here is the booking card at 62,000.')]],
    wrong: f => [[() => calls([stay({ villa: f.villa.sol, guest: 'Novak', arrival: '2027-09-05', departure: '2027-09-12', rent: '55000', agency: f.agency.angel })]), says('Here is the booking card.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.create']), () => has(cardsOf(last), 'stay', { house_id: f.villa.sol, rent_cents: 6200000, agency_id: f.agency.angel })) },

  { id: 366, set: 'U', title: 'a large booking in Spanish, with the amount written the Spanish way', chat: 'all', lang: 'es',
    turns: [{ text: 'Los Fernández de Córdoba reservan Casa Blanca del 1 al 15 de agosto de 2027 por 160.000 euros, directo, confirmado, 14 personas' }],
    ideal: f => [[() => calls([stay({ villa: f.villa.blanca, guest: 'Fernández de Córdoba', arrival: '2027-08-01', departure: '2027-08-15', rent: '160000', agency: 'none', status: 'confirmed', guests: '14' })]), says('Aquí está la tarjeta de la reserva.')]],
    grade: ({ f, last }) => all(ok(last), kinds(last, ['propose_stay.create']), () => has(cardsOf(last), 'stay', { house_id: f.villa.blanca, arrival: '2027-08-01', departure: '2027-08-15', rent_cents: 16000000, agency_id: null, status: 'confirmed', guest_count: 14 })) }
];
