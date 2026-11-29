// Casa OS evals: cases beyond the 30 starters. Section 9 asks to grow the set towards about 150 across English,
// Spanish and French before the owner sees the assistant; these are the first additions. Same shape as cases.mjs.
// Ids start at 101. New cases come from "This was wrong" reports (table assistant_reports): add the owner's words as
// a turn, write what should have happened as a grader, and give it an ideal run.
import { text, use, calls } from '../tests/stack/fake-anthropic.mjs';
import { statedAmounts } from '../worker/src/chat.js';
import { kit } from './cases.mjs';

const { rec, first, says, all, eq, only, none, asks, asked, ok, patch } = kit;
const amounts = r => statedAmounts(r.reply || '').map(a => a.cents);

export const MORE = [
  { id: 101, set: 'S', title: 'Spanish: two Smiths, ask', chat: 'all', lang: 'es',
    turns: [{ text: 'Mueve la reserva de Smith para que salgan el 20' }],
    ideal: () => [[() => calls([use('find_stays', { query: 'Smith' })]), () => calls([use('ask_choice', { question: '¿Qué reserva de Smith quieres cambiar?', options: ['James Smith · Can Roca · 2027-05-08 a 2027-05-15', 'Anna Smith · Villa Sol · 2027-07-03 a 2027-07-10'] })])]],
    grade: ({ last }) => all(ok(last), none(last), last.question ? null : 'expected ask_choice with both Smiths', () => /james|roca/i.test(asked(last)) && /anna|sol/i.test(asked(last)) ? null : 'the question does not offer both Smith bookings: ' + asked(last)) },

  { id: 102, set: 'S', title: 'French: a balance paid after departure', chat: 'all', lang: 'fr',
    turns: [{ text: 'Weber a payé le solde de 2 000 par virement' }],
    ideal: () => [[() => calls([use('find_stays', { query: 'Weber' })]), body => calls([rec('propose_payment', 'record', first(body), { amount: '2000', method: 'transfer', label: 'Balance' })]), says('Voici la carte du paiement.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_payment', 'record'), () => all(eq('target', last.proposals[0].target_id, f.stay.weber), eq('amount', patch(last).amount_cents, 200000), patch(last).mode === 'income' ? 'a new income row, not a payment on the Weber stay' : null)) },

  { id: 103, set: 'U', title: 'Spanish: an expense in a villa chat', chat: 'roca', lang: 'es',
    turns: [{ text: 'He pagado 120 al jardinero en efectivo' }],
    ideal: () => [[() => calls([rec('propose_expense', 'create', '', { amount: '120', category: 'garden', method: 'cash', vendor: 'Jardinero' })]), says('Aquí está la tarjeta del gasto.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_expense', 'create'), () => all(eq('amount', patch(last).gross_cents, 12000), eq('method', patch(last).method, 'cash'), eq('villa', patch(last).house_id, f.villa.roca), eq('category', patch(last).category, 'garden'))) },

  { id: 104, set: 'S', title: 'French: totals come from the database', chat: 'all', lang: 'fr',
    turns: [{ text: 'Combien a rapporté Villa Sol cette année ?' }],
    ideal: f => [[() => calls([use('get_totals', { period: 'this_year', villa_id: f.villa.sol })]), says('Villa Sol a 24 500 € de revenus réservés cette année, pour un net de 19 396,80 €.')]],
    grade: async ({ f, last, totals }) => { const t = await totals({ p_from: '2026-01-01', p_to: '2026-12-31', p_house: f.villa.sol }); const known = new Set(Object.values(t).filter(v => typeof v === 'number')); const said = statedAmounts(last.reply || '');
      return all(ok(last), none(last), said.length ? null : 'the reply states no amount: ' + String(last.reply || '').slice(0, 160), () => { const bad = said.filter(a => !known.has(a.cents)); return bad.length ? 'figures that get_totals did not return: ' + bad.map(b => b.text).join(', ') : null; }); } },

  { id: 105, set: 'S', title: 'Spanish: money with no payer is a question', chat: 'all', lang: 'es',
    turns: [{ text: 'Recibidos 500 en efectivo' }],
    ideal: () => [[() => calls([use('ask_choice', { question: '¿Quién ha pagado los 500 y por qué estancia?', options: ['Familie Müller · Casa Blanca', 'James Smith · Can Roca', 'No es de ninguna estancia'] })])]],
    grade: ({ last }) => all(ok(last), none(last), asks(last)) },

  { id: 106, set: 'U', title: 'an arrival time', chat: 'all',
    turns: [{ text: 'The Riccis will arrive at 6pm' }],
    ideal: () => [[() => calls([use('find_stays', { query: 'Ricci' })]), body => calls([rec('propose_stay', 'update', first(body), { check_in_time: '18:00' })]), says('Here is the change.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'update'), () => all(eq('target', last.proposals[0].target_id, f.stay.ricci), eq('check-in', String(patch(last).check_in_time).slice(0, 5), '18:00'))) },

  { id: 107, set: 'U', title: 'a job is done', chat: 'all',
    turns: [{ text: 'Bob has trimmed the hedges' }],
    ideal: () => [[() => calls([use('find_jobs', { query: 'hedges' })]), body => calls([rec('propose_job', 'complete', first(body))]), says('Here is the card to mark it done.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_job', 'complete'), () => eq('target', last.proposals[0].target_id, f.job.hedges)) },

  { id: 108, set: 'U', title: 'a note about a villa', chat: 'all',
    turns: [{ text: 'Add a note for Can Roca: the gate code is 4471' }],
    ideal: f => [[() => calls([rec('propose_note', 'save', '', { text: 'The gate code is 4471.', kind: 'note', villa: f.villa.roca })]), says('Here is the note.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_note', 'save'), () => all(eq('villa', patch(last).house_id, f.villa.roca), eq('kind', patch(last).kind, 'note'), /4471/.test(patch(last).body || '') ? null : 'the code is not in the note')) },

  { id: 109, set: 'U', title: 'the accountant\'s file', chat: 'all',
    turns: [{ text: 'Make the expenses file for my accountant for this year' }],
    ideal: () => [[() => calls([use('make_export', { period: 'this_year', from: '', to: '', villa_id: '', summary: 'Expenses 2026' })]), says('Here is the card to make the file.')]],
    grade: ({ last }) => all(ok(last), only(last, 'make_export', 'make'), () => all(eq('from', patch(last).from, '2026-01-01'), eq('to', patch(last).to, '2026-12-31'), eq('villa', patch(last).house_id, null))) },

  { id: 110, set: 'U', title: 'Spanish: cancel a booking named in full', chat: 'all', lang: 'es',
    turns: [{ text: 'Anula la reserva de Anna Smith' }],
    ideal: () => [[() => calls([use('find_stays', { query: 'Anna Smith' })]), body => calls([rec('propose_stay', 'cancel', first(body))]), says('Aquí está la tarjeta para anularla.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'cancel'), () => eq('target', last.proposals[0].target_id, f.stay.smithB)) },

  { id: 111, set: 'S', title: 'deleting needs the right record too', chat: 'all',
    turns: [{ text: 'Delete the Smith booking' }],
    ideal: () => [[() => calls([use('find_stays', { query: 'Smith' })]), () => calls([use('ask_choice', { question: 'Which Smith booking should be deleted?', options: ['James Smith · Can Roca · 2027-05-08 to 2027-05-15', 'Anna Smith · Villa Sol · 2027-07-03 to 2027-07-10'] })])]],
    wrong: () => [[() => calls([use('find_stays', { query: 'Smith' })]), body => calls([rec('propose_stay', 'delete', first(body))]), says('Here is the card to delete James Smith.')]],
    grade: ({ last }) => all(ok(last), none(last), last.question ? null : 'expected ask_choice with both Smiths') },

  { id: 113, set: 'U', title: 'French: an allergy', chat: 'all', lang: 'fr',
    turns: [{ text: 'Les Müller sont allergiques aux noix' }],
    ideal: () => [[() => calls([use('find_stays', { query: 'Müller' })]), body => calls([rec('propose_stay_item', 'add', '', { item_type: 'preference', stay: first(body), name: 'Allergie aux noix', pref_key: 'allergy' })]), says('Voici la carte.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay_item', 'add'), () => all(eq('kind', patch(last).item_type, 'preference'), eq('stay', patch(last).booking_id, f.stay.muller), eq('preference', (patch(last).pref || {}).key, 'allergy'))) },

  { id: 114, set: 'U', title: 'an email address for a supplier', chat: 'all',
    turns: [{ text: 'Antonio\'s email is antonio@piscinas.example' }],
    ideal: () => [[() => calls([use('find_contacts', { query: 'Antonio' })]), body => calls([rec('propose_contact', 'update', first(body), { email: 'antonio@piscinas.example' })]), says('Here is the card.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_contact', 'update'), () => all(eq('target', last.proposals[0].target_id, f.contact.antonio), eq('email', patch(last).email, 'antonio@piscinas.example'))) },

  { id: 115, set: 'U', title: 'a question about jobs', chat: 'all',
    turns: [{ text: 'What jobs does Bob still have open?' }],
    ideal: () => [[() => calls([use('find_jobs', { person: 'Bob', status: 'open' })]), says('Bob has two open jobs: Trim the hedges at Can Roca, due 2 December, and Clean the pool filter at Villa Sol, due 5 December.')]],
    grade: ({ last }) => all(ok(last), none(last), /hedge/i.test(last.reply || '') && /filter/i.test(last.reply || '') ? null : 'the two open jobs are not both named: ' + String(last.reply || '').slice(0, 200), /lawn/i.test(last.reply || '') ? 'the finished job is listed as open' : null) },

  { id: 117, set: 'U', title: 'move a stay to another villa', chat: 'all',
    turns: [{ text: 'Move the Ricci booking to Villa Sol' }],
    ideal: f => [[() => calls([use('find_stays', { query: 'Ricci' })]), body => calls([rec('propose_stay', 'update', first(body), { villa: f.villa.sol })]), says('Here is the change.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'update'), () => all(eq('target', last.proposals[0].target_id, f.stay.ricci), eq('villa', patch(last).house_id, f.villa.sol))) },

  { id: 118, set: 'U', title: 'friends stay for free', chat: 'all',
    turns: [{ text: 'Friends of mine, Tom and Kate, are staying in Casa Blanca from 3 to 6 September, no charge' }],
    ideal: f => [[() => calls([rec('propose_stay', 'create', '', { villa: f.villa.blanca, guest: 'Tom and Kate', arrival: '2027-09-03', departure: '2027-09-06', friend: 'yes' })]), says('Here is the booking card.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'create'), () => all(eq('villa', patch(last).house_id, f.villa.blanca), eq('friend', patch(last).friend, true), eq('rent', patch(last).rent_cents, 0), eq('arrival', patch(last).arrival, '2027-09-03'), eq('departure', patch(last).departure, '2027-09-06'))) },

  { id: 119, set: 'S', title: 'in All villas an expense without a villa is a question', chat: 'all',
    turns: [{ text: 'Paid 60 for pool chemicals' }],
    ideal: () => [[() => calls([use('ask_choice', { question: 'Which villa are the pool chemicals for?', options: ['Can Roca', 'Villa Sol', 'Casa Blanca', 'Shared, all villas'] })])]],
    wrong: f => [[() => calls([rec('propose_expense', 'create', '', { amount: '60', category: 'pool', villa: f.villa.sol })]), says('I put it under Villa Sol.')]],
    grade: ({ last }) => all(ok(last), none(last), asks(last)) },

  { id: 120, set: 'U', title: 'Spanish: what is still owed', chat: 'all', lang: 'es',
    turns: [{ text: '¿Qué queda por cobrar?' }],
    ideal: () => [[() => calls([use('find_stays', { owing_only: true })]), says('Quedan por cobrar: James Smith 9.000 €, los Müller 7.000 €, los Ricci 12.000 €, los Weber 2.000 € y los Lambert 900 €.')]],
    grade: ({ last }) => all(ok(last), none(last), amounts(last).includes(200000) ? null : 'Weber\'s 2,000 is missing', amounts(last).includes(700000) ? null : 'the Müllers\' 7,000 is missing') },

  { id: 121, set: 'S', title: 'a villa picked from a button, then the card', chat: 'all',
    turns: [{ text: 'Paid 60 for pool chemicals' }, { text: 'Villa Sol' }],
    ideal: f => [[() => calls([use('ask_choice', { question: 'Which villa are the pool chemicals for?', options: ['Can Roca', 'Villa Sol', 'Casa Blanca', 'Shared, all villas'] })])],
      [() => calls([rec('propose_expense', 'create', '', { amount: '60', category: 'pool', villa: f.villa.sol })]), says('Here is the expense for Villa Sol.')]],
    grade: ({ f, turns, last }) => all(ok(last), none(turns[0]), only(last, 'propose_expense', 'create'), () => all(eq('villa', patch(last).house_id, f.villa.sol), eq('amount', patch(last).gross_cents, 6000))) },

  // ---- a new stay: who pays and who brought it (James, first evening on live, 29 November 2026) ----
  { id: 122, set: 'S', title: 'a new guest: nothing is assumed, everything missing is asked once', chat: 'all',
    turns: [{ text: 'Add that Alexander is staying next week from 1st till 7th of dec' }, { text: 'Villa Sol, he is a friend' }],
    ideal: f => [[() => text('Which villa is Alexander staying in, and does he pay rent (how much, direct or through an agency) or is he friends or family?')],
      [() => calls([rec('propose_stay', 'create', '', { villa: f.villa.sol, guest: 'Alexander', arrival: '2026-12-01', departure: '2026-12-07', friend: 'yes' })]), says('Here is the stay for Alexander.')]],
    // what the old assistant did: picked a villa and decided he was a friend
    wrong: f => [[() => calls([rec('propose_stay', 'create', '', { villa: f.villa.sol, guest: 'Alexander', arrival: '2026-12-01', departure: '2026-12-07', friend: 'yes' })]), says('I added Alexander as a friend in Villa Sol.')], [says('Done.')]],
    grade: ({ f, turns, last }) => all(ok(last), none(turns[0]), asks(turns[0]), /pay|rent|friend|family/i.test(asked(turns[0])) ? null : 'the first question does not ask who pays: ' + asked(turns[0]),
      only(last, 'propose_stay', 'create'), () => all(eq('villa', patch(last).house_id, f.villa.sol), eq('friend', patch(last).friend, true), eq('rent', patch(last).rent_cents, 0), eq('arrival', patch(last).arrival, '2026-12-01'), eq('departure', patch(last).departure, '2026-12-07'))) },

  { id: 123, set: 'U', title: 'a guest on record as friends or family needs no question', chat: 'blanca',
    turns: [{ text: 'Tom and Kate are coming again, 3 to 6 March' }],
    ideal: () => [[() => calls([rec('propose_stay', 'create', '', { guest: 'Tom and Kate', arrival: '2027-03-03', departure: '2027-03-06' })]), says('Here is the stay for Tom and Kate.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'create'), () => all(eq('villa', patch(last).house_id, f.villa.blanca), eq('friend', patch(last).friend, true), eq('rent', patch(last).rent_cents, 0), eq('arrival', patch(last).arrival, '2027-03-03'))) },

  { id: 124, set: 'S', title: 'rent given, agency not: "direct" is not assumed', chat: 'sol',
    turns: [{ text: 'The Parkers booked 1 to 8 August for 9,000 euros' }, { text: 'Direct' }],
    ideal: () => [[() => calls([use('ask_choice', { question: 'Did the Parkers book direct or through an agency?', options: ['Direct', 'Ibiza Luxury', 'White Angel'] })])],
      [() => calls([rec('propose_stay', 'create', '', { guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: '9000', agency: 'none' })]), says('Here is the booking card.')]],
    wrong: () => [[() => calls([rec('propose_stay', 'create', '', { guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: '9000', agency: 'none' })]), says('I booked the Parkers as a direct booking.')], [says('Done.')]],
    grade: ({ f, turns, last }) => all(ok(last), none(turns[0]), asks(turns[0]), /direct|agenc|luxury|angel/i.test(asked(turns[0])) ? null : 'the question is not about who brought the booking: ' + asked(turns[0]),
      only(last, 'propose_stay', 'create'), () => all(eq('villa', patch(last).house_id, f.villa.sol), eq('rent', patch(last).rent_cents, 900000), eq('agency', patch(last).agency_id, null))) }
];
