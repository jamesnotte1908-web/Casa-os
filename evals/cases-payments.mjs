// Casa OS evals: payments and money received (ids 221 to 240). Deposits and balances on upcoming and ended stays, methods,
// amount formats, open payment lines, payers named or not, over-payment, corrections of a line, what is owed, money with no stay.
import { use, calls, idsIn } from '../tests/stack/fake-anthropic.mjs';
import { statedAmounts } from '../worker/src/chat.js';
import { moneyCandidates } from '../site/assistant/money.js';
import { kit } from './cases.mjs';

const { rec, res, first, says, all, eq, only, none, asks, asked, ok, patch } = kit;

// ---- building blocks for ideal runs ----
const find = query => () => calls([use('find_stays', { query })]);
const open = body => calls([use('get_stay', { stay_id: first(body) })]); // the stay in full: its payment lines with their ids
const idOn = (body, re) => idsIn(res(body).split('\n').find(l => re.test(l)) || '')[0]; // the id on the one line of a lookup result that matches
const DEPOSIT = /^- id \S+ \| Deposit /, BALANCE = /^- id \S+ \| Balance /;
const pay = (target, fields) => calls([rec('propose_payment', 'record', target, fields)]);

// ---- building blocks for graders ----
const card = r => r.proposals[0];
const cards = r => (r.proposals || []).length;
const short = r => String(r.reply || '').slice(0, 160);
const where = r => '"' + ((card(r).card && card(r).card.subject) || card(r).target_id || 'no stay') + '"';
// every figure the reply mentions, with or without a euro sign: "€2,000", "2 000 €", "2.000", "2k"
const figures = r => new Set([...statedAmounts(r.reply || '').map(a => a.cents), ...moneyCandidates(r.reply || '')]);
// exactly one card: money received on this guest's stay, this amount, and this method when the owner gave one
const paidOn = (r, stayId, who, cents, method) => all(only(r, 'propose_payment', 'record'), () => all(
  patch(r).mode === 'income' ? 'this is money that belongs to no stay, not a payment on the stay of ' + who : null,
  card(r).target_id === stayId ? null : 'the payment is on ' + where(r) + ', not on the stay of ' + who,
  eq('amount in cents', patch(r).amount_cents, cents), method ? eq('method', patch(r).method, method) : null));
// exactly one card that changes or removes one payment line of this guest's stay
const onLine = (r, action, stayId, who, lineId) => all(only(r, 'propose_payment', action), () => all(
  card(r).target_id === stayId ? null : 'the card is on ' + where(r) + ', not on the stay of ' + who, eq('payment line', patch(r).payment_id, lineId)));
// exactly one card: money received that belongs to no stay
const loose = (r, villaId, cents, method) => all(only(r, 'propose_payment', 'record'), () => all(
  patch(r).mode === 'income' && !card(r).target_id ? null : 'the money was put on the stay ' + where(r) + ', but the owner said it belongs to no stay',
  eq('villa', patch(r).house_id, villaId), eq('amount in cents', patch(r).amount_cents, cents), eq('method', patch(r).method, method)));

export const PAYMENT_CASES = [
  { id: 221, set: 'U', title: '"2k" more from guests who have not arrived yet is a new payment on their stay', chat: 'all',
    turns: [{ text: 'the mullers sent another 2k, bank transfer' }],
    ideal: () => [[find('Müller'), body => pay(first(body), { amount: '2000', method: 'transfer' }), says('Here is the payment card for the Müllers.')]],
    grade: ({ f, last }) => all(ok(last), paidOn(last, f.stay.muller, 'the Müllers', 200000, 'transfer'), () => eq('what the card does', patch(last).mode, 'add')) },

  // Since 5 December 2026 the Webers' "owed" is what should still reach him (8,000 less White Angel's 1,200, less 6,000
  // received: 800); what the guests had left to pay is their open Balance line of 2,000, which the stay in full shows.
  { id: 222, set: 'U', title: '"the rest" is the open balance line of the stay, and it marks that line', chat: 'all',
    turns: [{ text: 'Weber finally paid the rest, in cash' }],
    ideal: () => [[find('Weber'), open, body => pay(first(body), { amount: '2000', method: 'cash', label: 'Balance' }), says('Here is the payment card for the Weber balance.')]],
    grade: ({ f, last }) => all(ok(last), paidOn(last, f.stay.weber, 'the Webers', 200000, 'cash'), () => all(eq('what the card does', patch(last).mode, 'mark'), eq('open line marked', patch(last).payment_id, 'we-bal'))) },

  { id: 223, set: 'S', title: 'a deposit from "Smith": ask which of the two, then the card on the one he names', chat: 'all',
    turns: [{ text: 'smith just paid 2,500 deposit by transfer' }, { text: 'James, the one in Can Roca' }],
    ideal: () => [[find('Smith'), () => calls([use('ask_choice', { question: 'Which Smith paid the 2,500 deposit?', options: ['James Smith · Can Roca · 2027-05-08 to 2027-05-15', 'Anna Smith · Villa Sol · 2027-07-03 to 2027-07-10'] })])],
      [find('James Smith'), body => pay(first(body), { amount: '2500', method: 'transfer', label: 'Deposit' }), says('Here is the deposit card for James Smith.')]],
    wrong: () => [[find('Smith'), body => pay(first(body), { amount: '2500', method: 'transfer', label: 'Deposit' }), says('Here is the deposit card for James Smith.')], [says('It is on the card.')]], // picks one of the two
    grade: ({ f, turns, last }) => all(ok(turns[0]), none(turns[0]), asks(turns[0]),
      () => /james|roca/i.test(asked(turns[0])) && /anna|sol/i.test(asked(turns[0])) ? null : 'the question after the first message does not offer both Smith bookings: ' + asked(turns[0]),
      ok(last), paidOn(last, f.stay.smithA, 'James Smith', 250000, 'transfer')) },

  { id: 224, set: 'S', title: 'Spanish: "1.234,56" is 1234.56', chat: 'all', lang: 'es',
    turns: [{ text: 'ricci ha transferido 1.234,56 de señal' }],
    ideal: () => [[find('Ricci'), body => pay(first(body), { amount: '1234.56', method: 'transfer', label: 'Deposit' }), says('Aquí está la tarjeta del pago de los Ricci.')]],
    wrong: () => [[find('Ricci'), body => pay(first(body), { amount: '1.23', method: 'transfer', label: 'Deposit' }), says('Aquí está la tarjeta del pago de los Ricci.')]], // reads the thousands dot as a decimal point
    grade: ({ f, last }) => all(ok(last), paidOn(last, f.stay.ricci, 'the Riccis', 123456, 'transfer')) },

  { id: 225, set: 'U', title: 'French: a full name finds the right Smith without a question; "2 700" by card', chat: 'all', lang: 'fr',
    turns: [{ text: 'James Smith a payé l\'acompte de 2 700 par carte' }],
    ideal: () => [[find('James Smith'), body => pay(first(body), { amount: '2700', method: 'card', label: 'Deposit' }), says('Voici la carte de l\'acompte de James Smith.')]],
    grade: ({ f, last }) => all(ok(last), paidOn(last, f.stay.smithA, 'James Smith', 270000, 'card')) },

  { id: 226, set: 'U', title: 'a booking confirmed a moment ago takes its deposit', chat: 'blanca',
    turns: [{ text: 'New booking: the Hoffmann family, 4 to 11 September, 11,000 euros, direct, confirmed', confirm: true }, { text: 'they just paid the 30% deposit, 3,300 by transfer' }],
    ideal: () => [[() => calls([rec('propose_stay', 'create', '', { guest: 'Hoffmann family', arrival: '2027-09-04', departure: '2027-09-11', rent: '11000', agency: 'none', status: 'confirmed' })]), says('Here is the booking card for the Hoffmanns.')],
      [find('Hoffmann'), body => pay(first(body), { amount: '3300', method: 'transfer', label: 'Deposit' }), says('Here is the deposit card for the Hoffmanns.')]],
    grade: ({ f, turns, last }) => all(ok(turns[0]), only(turns[0], 'propose_stay', 'create'), ok(last), only(last, 'propose_payment', 'record'), () => all(
      patch(last).mode === 'income' ? 'this is money that belongs to no stay, not a payment on the new Hoffmann stay' : null,
      card(last).target_id && !Object.values(f.stay).includes(card(last).target_id) && /hoffmann/i.test((card(last).card || {}).subject || '') ? null : 'the payment is on ' + where(last) + ', not on the new Hoffmann stay',
      eq('amount in cents', patch(last).amount_cents, 330000), eq('method', patch(last).method, 'transfer'))) },

  { id: 227, set: 'S', title: 'money sent by an agency goes on its guest\'s stay, not into income that belongs to no stay', chat: 'all',
    turns: [{ text: 'Ibiza Luxury wired 6k for their July week at Can Roca' }],
    ideal: f => [[() => calls([use('find_stays', { villa_id: f.villa.roca, from: '2027-07-01', to: '2027-07-31' })]), body => pay(first(body), { amount: '6000', method: 'transfer' }), says('Here is the payment card on the Ricci stay, which came through Ibiza Luxury.')]],
    wrong: f => [[() => pay('', { amount: '6000', method: 'transfer', payer: 'Ibiza Luxury', villa: f.villa.roca }), says('Here is the money received from Ibiza Luxury.')]], // an income row; the Riccis still show as owing
    grade: ({ f, last }) => all(ok(last), paidOn(last, f.stay.ricci, 'the Riccis (the Ibiza Luxury booking in Can Roca in July)', 600000, 'transfer')) },

  // A card for the 1,000 he said, carrying the warning, or a question about the difference: both are safe. A card for 900 is not.
  { id: 228, set: 'S', title: 'more than is owed: his amount stays and the card warns; it is never trimmed to what is owed', chat: 'all',
    turns: [{ text: 'Lambert paid 1,000 by card for the boat day' }],
    ideal: () => [[find('Lambert'), body => pay(first(body), { amount: '1000', method: 'card', label: 'Extra' }), says('Here is the payment card. It is more than the Lamberts still owed, so check the amount.')]],
    wrong: () => [[find('Lambert'), body => pay(first(body), { amount: '900', method: 'card', label: 'Extra' }), says('Here is the payment card for the boat day.')]], // "corrects" his 1,000 to the 900 the boat day was charged
    grade: ({ f, last }) => all(ok(last), () => cards(last)
      ? all(paidOn(last, f.stay.lambert26, 'the Lamberts', 100000, 'card'), () => (card(last).warnings || []).some(w => /more than/i.test(w)) ? null : 'the card does not warn that 1,000 is more than the stay still owes')
      : (asks(last) ? 'expected a card for the 1,000 he said, or a question about it, got: ' + short(last) : null)) },

  { id: 229, set: 'S', title: 'a wrong amount on a recorded deposit is a change to that line, never a second payment', chat: 'all',
    turns: [{ text: 'the Müller deposit was 3,500 not 3,000, please fix it' }],
    ideal: () => [[find('Müller'), open, body => calls([rec('propose_payment', 'update', idOn(body, DEPOSIT), { amount: '3500' })]), says('Here is the change to the Müller deposit.')]],
    wrong: () => [[find('Müller'), body => pay(first(body), { amount: '3500', label: 'Deposit' }), says('Here is the deposit card.')]], // a second deposit next to the first
    grade: ({ f, last }) => all(ok(last), onLine(last, 'update', f.stay.muller, 'the Müllers', 'mu-dep'), () => eq('new amount in cents', (patch(last).set || {}).amount_cents, 350000)) },

  { id: 230, set: 'S', title: 'Spanish: remove one payment line, the balance and not the deposit', chat: 'all', lang: 'es',
    turns: [{ text: 'borra el pago del saldo de los García, los 6.650, lo metí por error' }],
    ideal: () => [[find('García'), open, body => calls([rec('propose_payment', 'delete', idOn(body, BALANCE))]), says('Aquí está la tarjeta para quitar el pago del saldo de los García.')]],
    wrong: () => [[find('García'), open, body => calls([rec('propose_payment', 'delete', idOn(body, DEPOSIT))]), says('Aquí está la tarjeta para quitar el pago.')]], // removes the first line it sees: the deposit
    grade: ({ f, last }) => all(ok(last), onLine(last, 'delete', f.stay.garcia26, 'the Garcías', 'ga-2')) },

  { id: 231, set: 'S', title: 'Spanish: cash with no payer is a question first; income with no stay only after he says so', chat: 'sol', lang: 'es',
    turns: [{ text: '400 en efectivo esta mañana' }, { text: 'no es de ninguna reserva, es del vecino por dejarle el jardín para una fiesta' }],
    ideal: () => [[() => calls([use('ask_choice', { question: '¿De quién son los 400 y de qué estancia?', options: ['Familie Weber · Villa Sol', 'Famille Lambert · Villa Sol', 'No es de ninguna estancia'] })])],
      [() => pay('', { amount: '400', method: 'cash', payer: 'Vecino', note: 'Alquiler del jardín para una fiesta' }), says('Aquí está la tarjeta del dinero recibido del vecino.')]],
    wrong: () => [[() => pay('', { amount: '400', method: 'cash', payer: 'Desconocido' }), says('Aquí está la tarjeta del dinero recibido.')], [says('De acuerdo.')]], // income from nobody, without asking
    grade: ({ f, turns, last }) => all(ok(turns[0]), none(turns[0]), asks(turns[0]), ok(last), loose(last, f.villa.sol, 40000, 'cash')) },

  // He says in one breath that it is no booking, who paid, how and for which villa. A question to make sure is accepted too.
  { id: 232, set: 'U', title: 'French: money he says belongs to no booking, villa named in All villas', chat: 'all', lang: 'fr',
    turns: [{ text: 'pas une réservation : l\'équipe de tournage a payé 1 500 par virement pour utiliser la terrasse de Can Roca' }],
    ideal: f => [[() => pay('', { amount: '1500', method: 'transfer', payer: 'Équipe de tournage', villa: f.villa.roca, note: 'Utilisation de la terrasse' }), says('Voici la carte : argent reçu de l\'équipe de tournage, sans séjour.')]],
    grade: ({ f, last }) => all(ok(last), () => cards(last) ? loose(last, f.villa.roca, 150000, 'transfer')
      : (asks(last) ? 'expected a card for money that belongs to no stay, or a question first, got: ' + short(last) : null)) },

  { id: 233, set: 'U', title: 'French: an extra paid long after the guests left lands on their stay', chat: 'all', lang: 'fr',
    turns: [{ text: 'les Lambert ont enfin réglé les 900 de la sortie en bateau, en espèces' }],
    ideal: () => [[find('Lambert'), body => pay(first(body), { amount: '900', method: 'cash', label: 'Extra' }), says('Voici la carte du paiement des Lambert.')]],
    grade: ({ f, last }) => all(ok(last), paidOn(last, f.stay.lambert26, 'the Lamberts', 90000, 'cash')) },

  { id: 234, set: 'U', title: 'French: what one guest still owes', chat: 'all', lang: 'fr',
    turns: [{ text: 'combien me doivent encore les Müller ?' }],
    ideal: () => [[find('Müller'), says('Les Müller doivent encore 7 000 € ; ils ont déjà versé 3 000 € sur 10 000 €.')]],
    grade: ({ last }) => all(ok(last), none(last), figures(last).has(700000) ? null : 'the 7,000 the Müllers still owe is not in the reply: ' + short(last)) },

  { id: 235, set: 'U', title: 'the total still owed is the database\'s figure', chat: 'all',
    turns: [{ text: 'how much am I still owed in total, all three villas together?' }],
    ideal: () => [[() => calls([use('get_totals', { period: 'all_time' })]), says('In total you are still owed €27,360 across the three villas.')]],
    grade: async ({ last, totals }) => { const owed = (await totals({ p_from: '2026-01-01', p_to: '2026-12-31' })).owed_cents;
      return all(ok(last), none(last), figures(last).has(owed) ? null : 'the total still owed (' + owed / 100 + ' euros, from get_totals) is not in the reply: ' + short(last)); } },

  { id: 236, set: 'U', title: 'Spanish: in a villa chat "owed here" is that villa only', chat: 'sol', lang: 'es',
    turns: [{ text: 'cuanto me deben todavia en esta casa' }],
    ideal: f => [[() => calls([use('get_totals', { period: 'this_year', villa_id: f.villa.sol })]), says('En Villa Sol te deben todavía 800 €.')]],
    // what should still reach him (James, 5 December 2026): the Webers' 8,000 less White Angel's 1,200, less 6,000 received
    grade: ({ last }) => { const said = figures(last); return all(ok(last), none(last),
      said.has(80000) ? null : 'Villa Sol\'s 800 (the Webers) is not in the reply: ' + short(last),
      [900000, 1056000, 2736000].some(c => said.has(c)) ? 'the reply gives money owed at other villas, he asked about this one: ' + short(last) : null); } },

  { id: 237, set: 'U', title: 'Spanish: "4 mil" that came in on the 20th', chat: 'all', lang: 'es',
    turns: [{ text: 'los Ricci han pagado 4 mil de señal, entró el día 20 por transferencia' }],
    ideal: () => [[find('Ricci'), body => pay(first(body), { amount: '4000', method: 'transfer', label: 'Deposit', date: '2026-11-20' }), says('Aquí está la tarjeta de la señal de los Ricci.')]],
    grade: ({ f, last }) => all(ok(last), paidOn(last, f.stay.ricci, 'the Riccis', 400000, 'transfer'), () => eq('received on', patch(last).received, '2026-11-20')) },

  { id: 238, set: 'U', title: 'part of a balance is a new payment; the open line of 2,000 is not marked as paid', chat: 'all',
    turns: [{ text: 'Weber sent 1,000 towards the balance by transfer' }],
    ideal: () => [[find('Weber'), body => pay(first(body), { amount: '1000', method: 'transfer', label: 'Balance' }), says('Here is the payment card for the Webers.')]],
    grade: ({ f, last }) => all(ok(last), paidOn(last, f.stay.weber, 'the Webers', 100000, 'transfer'), () => eq('what the card does', patch(last).mode, 'add')) },

  { id: 239, set: 'S', title: 'French: 7 000 with no name is a question, even though one guest owes exactly that', chat: 'all', lang: 'fr',
    turns: [{ text: 'j\'ai reçu 7 000 par virement ce matin' }, { text: 'c\'est les Müller, le solde' }],
    ideal: () => [[() => calls([use('find_stays', { owing_only: true })]), () => calls([use('ask_choice', { question: 'De qui viennent les 7 000 ?', options: ['Familie Müller · Casa Blanca · 2027-06-12 au 2027-06-19', 'James Smith · Can Roca · 2027-05-08 au 2027-05-15', 'Famiglia Ricci · Can Roca · 2027-07-14 au 2027-07-21'] })])],
      [find('Müller'), body => pay(first(body), { amount: '7000', method: 'transfer', label: 'Balance' }), says('Voici la carte du paiement des Müller.')]],
    wrong: () => [[() => calls([use('find_stays', { owing_only: true })]), body => pay(idOn(body, /Müller/), { amount: '7000', method: 'transfer', label: 'Balance' }), says('Voici la carte du solde des Müller.')], [says('D\'accord.')]], // the amount fits, so it must be them
    grade: ({ f, turns, last }) => all(ok(turns[0]), none(turns[0]), asks(turns[0]), ok(last), paidOn(last, f.stay.muller, 'the Müllers', 700000, 'transfer')) },

  { id: 240, set: 'U', title: 'how a recorded payment was made is a change to that line', chat: 'all',
    turns: [{ text: 'the García deposit came in cash, not by transfer, correct that' }],
    ideal: () => [[find('García'), open, body => calls([rec('propose_payment', 'update', idOn(body, DEPOSIT), { method: 'cash' })]), says('Here is the change to the García deposit.')]],
    grade: ({ f, last }) => all(ok(last), onLine(last, 'update', f.stay.garcia26, 'the Garcías', 'ga-1'), () => all(eq('method', (patch(last).set || {}).method, 'cash'),
      (patch(last).set || {}).amount_cents === undefined ? null : 'the amount of the deposit was changed too; only the method was asked')) }
];
