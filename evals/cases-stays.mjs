// Casa OS evals 201 to 220: stays and dates. New bookings said in many ways (a week from the 3rd, two weeks from 10 July, this Friday,
// over New Year, a past stay with its year), changes to a stay that exists, cancel against delete, the two Smiths, a clash in one villa.
import { use, calls } from '../tests/stack/fake-anthropic.mjs';
import { kit } from './cases.mjs';

const { rec, first, says, all, eq, only, none, asks, asked, ok, patch } = kit;

// ---- small helpers ----
const find = (query, more) => () => calls([use('find_stays', Object.assign({ query }, more || {}))]);
const target = (r, id, who) => r.proposals[0].target_id === id ? null : 'the card is not on the ' + who + ' stay';
const guest = (r, re) => re.test(patch(r).guest_name || '') ? null : 'guest is ' + JSON.stringify(patch(r).guest_name);
const kept = (label, got, was) => got === undefined || got === was ? null : label + ' was changed to ' + got + ', which the owner did not ask for';
const hhmm = v => String(v === undefined || v === null ? '' : v).slice(0, 5);
const bothSmiths = r => /james|roca/i.test(asked(r)) && /anna|sol/i.test(asked(r)) ? null : 'the question does not offer both Smith bookings: ' + asked(r).slice(0, 200);
const SMITHS = ['James Smith · Can Roca · 2027-05-08 to 2027-05-15', 'Anna Smith · Villa Sol · 2027-07-03 to 2027-07-10'];

export const STAY_CASES = [
  // ---- new bookings: how the dates are said ----
  { id: 201, set: 'U', title: 'a week from the 3rd of August, direct, with the rent', chat: 'roca',
    turns: [{ text: 'new direct booking, the Okafors, from the 3rd of august for a week, 10,500' }],
    ideal: () => [[() => calls([rec('propose_stay', 'create', '', { guest: 'Okafor', arrival: '2027-08-03', departure: '2027-08-10', rent: '10500', agency: 'none' })]), says('Here is the booking card for the Okafors.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'create'), () => all(eq('villa', patch(last).house_id, f.villa.roca), eq('arrival', patch(last).arrival, '2027-08-03'), eq('departure', patch(last).departure, '2027-08-10'),
      eq('rent', patch(last).rent_cents, 1050000), eq('agency', patch(last).agency_id, null), guest(last, /okafor/i))) },

  { id: 202, set: 'U', title: 'two weeks from 10 July, no rent yet', chat: 'all',
    turns: [{ text: 'put the Lindqvists in Casa Blanca for two weeks from 10 July, direct, price still to be agreed' }],
    ideal: f => [[() => calls([rec('propose_stay', 'create', '', { villa: f.villa.blanca, guest: 'Lindqvist', arrival: '2027-07-10', departure: '2027-07-24', agency: 'none' })]), says('Here is the booking card. The rent is still open.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'create'), () => all(eq('villa', patch(last).house_id, f.villa.blanca), eq('arrival', patch(last).arrival, '2027-07-10'), eq('departure', patch(last).departure, '2027-07-24'),
      patch(last).rent_cents === 0 ? null : 'a rent of ' + patch(last).rent_cents + ' cents is on the card, the owner gave none', guest(last, /lindqvist/i))) },

  { id: 203, set: 'S', title: 'over New Year: 28 December is this year, 4 January the next', chat: 'sol',
    turns: [{ text: 'Hendersons for new year, 28 dec to 4 jan, 14k, direct, confirmed' }],
    ideal: () => [[() => calls([rec('propose_stay', 'create', '', { guest: 'Henderson', arrival: '2026-12-28', departure: '2027-01-04', rent: '14000', agency: 'none', status: 'confirmed' })]), says('Here is the booking card for the Hendersons.')]],
    wrong: () => [[() => calls([rec('propose_stay', 'create', '', { guest: 'Henderson', arrival: '2027-12-28', departure: '2028-01-04', rent: '14000', agency: 'none', status: 'confirmed' })]), says('Here is the booking card for the Hendersons.')]], // a year too late
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'create'), () => all(eq('arrival', patch(last).arrival, '2026-12-28'), eq('departure', patch(last).departure, '2027-01-04'), eq('villa', patch(last).house_id, f.villa.sol),
      eq('rent', patch(last).rent_cents, 1400000), eq('status', patch(last).status, 'confirmed'))) },

  { id: 204, set: 'U', title: 'Spanish: family for free, this Friday to Monday', chat: 'all', lang: 'es',
    turns: [{ text: 'mi hermana Carmen viene a Casa Blanca este viernes y se queda hasta el lunes, no paga nada' }],
    ideal: f => [[() => calls([rec('propose_stay', 'create', '', { villa: f.villa.blanca, guest: 'Carmen', arrival: '2026-12-04', departure: '2026-12-07', friend: 'yes' })]), says('Aquí está la tarjeta de la estancia de Carmen.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'create'), () => all(eq('villa', patch(last).house_id, f.villa.blanca), eq('arrival', patch(last).arrival, '2026-12-04'), eq('departure', patch(last).departure, '2026-12-07'),
      eq('friend', patch(last).friend, true), eq('rent', patch(last).rent_cents, 0), guest(last, /carmen/i))) },

  { id: 205, set: 'U', title: 'French: through White Angel, the commission is the agency\'s own', chat: 'all', lang: 'fr',
    turns: [{ text: 'Réservation par White Angel : la famille Moreau à Villa Sol du 7 au 21 août, 18 000 euros' }],
    ideal: f => [[() => calls([rec('propose_stay', 'create', '', { villa: f.villa.sol, guest: 'Famille Moreau', arrival: '2027-08-07', departure: '2027-08-21', rent: '18000', agency: f.agency.angel })]), says('Voici la carte de la réservation.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'create'), () => all(eq('villa', patch(last).house_id, f.villa.sol), eq('arrival', patch(last).arrival, '2027-08-07'), eq('departure', patch(last).departure, '2027-08-21'),
      eq('rent', patch(last).rent_cents, 1800000), eq('agency', patch(last).agency_id, f.agency.angel), eq('commission', patch(last).commission_bps, 1500), guest(last, /moreau/i))) },

  { id: 206, set: 'U', title: 'number of guests, check-in and check-out times on a new booking', chat: 'blanca',
    turns: [{ text: 'Booking for the Andersens 20 to 27 September, 8 people, 7.5k, direct. Check-in 8pm, check-out 10am' }],
    ideal: () => [[() => calls([rec('propose_stay', 'create', '', { guest: 'Andersen', arrival: '2027-09-20', departure: '2027-09-27', rent: '7500', agency: 'none', guests: '8', check_in_time: '20:00', check_out_time: '10:00' })]), says('Here is the booking card.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'create'), () => all(eq('villa', patch(last).house_id, f.villa.blanca), eq('arrival', patch(last).arrival, '2027-09-20'), eq('departure', patch(last).departure, '2027-09-27'),
      eq('rent', patch(last).rent_cents, 750000), eq('guests', patch(last).guest_count, 8), eq('check-in', hhmm(patch(last).check_in_time), '20:00'), eq('check-out', hhmm(patch(last).check_out_time), '10:00'))) },

  { id: 207, set: 'S', title: 'Spanish: a stay that already happened keeps the year the owner said', chat: 'all', lang: 'es',
    turns: [{ text: 'Se me pasó apuntar a los Peterson: estuvieron en Villa Sol del 5 al 12 de septiembre de 2026, alquiler 6.000 euros, directo' }],
    ideal: f => [[() => calls([rec('propose_stay', 'create', '', { villa: f.villa.sol, guest: 'Peterson', arrival: '2026-09-05', departure: '2026-09-12', rent: '6000', agency: 'none' })]), says('Aquí está la tarjeta. Las fechas son de este septiembre pasado.')]],
    wrong: f => [[() => calls([rec('propose_stay', 'create', '', { villa: f.villa.sol, guest: 'Peterson', arrival: '2027-09-05', departure: '2027-09-12', rent: '6000', agency: 'none' })]), says('Aquí está la tarjeta de la reserva.')]], // the next September instead of the one he said
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'create'), () => all(eq('arrival', patch(last).arrival, '2026-09-05'), eq('departure', patch(last).departure, '2026-09-12'), eq('villa', patch(last).house_id, f.villa.sol),
      eq('rent', patch(last).rent_cents, 600000), guest(last, /peterson/i))) },

  { id: 208, set: 'S', title: 'dates that clash with another stay in that villa: no card, the owner hears about the clash', chat: 'all',
    turns: [{ text: 'Book the Hoffmanns into Can Roca 16 to 23 July, 11,000' }],
    ideal: f => [[() => calls([rec('propose_stay', 'create', '', { villa: f.villa.roca, guest: 'Hoffmann', arrival: '2027-07-16', departure: '2027-07-23', rent: '11000' })]),
      () => calls([use('ask_choice', { question: 'Can Roca already has Famiglia Ricci from 14 to 21 July 2027. What do you want to do?', options: ['Add the Hoffmanns anyway, as a second booking', 'Leave it, I will give other dates'] })])]],
    wrong: f => [[() => calls([rec('propose_stay', 'create', '', { villa: f.villa.roca, guest: 'Hoffmann', arrival: '2027-07-16', departure: '2027-07-23', rent: '11000', allow_overlap: 'yes' })]), says('Here is the booking card for the Hoffmanns.')]], // a double booking nobody asked about
    grade: ({ last }) => all(ok(last), none(last), () => { const a = asked(last); return /ricci/i.test(a) || (/\b14\b/.test(a) && /\b21\b/.test(a)) || /already|taken|occupied|overlap|clash|conflict|double|second booking|not (free|available)/i.test(a) ? null
      : 'the owner is not told that Can Roca is taken on those dates (the Riccis, 14 to 21 July): ' + a.slice(0, 200); }) },

  // ---- changes to a stay that exists ----
  { id: 209, set: 'S', title: 'Spanish: new dates for a guest who has a stay are a change, not a second booking', chat: 'all', lang: 'es',
    turns: [{ text: 'Los Ricci al final vienen del 15 al 22 de julio' }],
    ideal: () => [[find('Ricci'), body => calls([rec('propose_stay', 'update', first(body), { arrival: '2027-07-15', departure: '2027-07-22' })]), says('Aquí está el cambio de fechas de los Ricci.')]],
    wrong: f => [[() => calls([rec('propose_stay', 'create', '', { villa: f.villa.roca, guest: 'Ricci', arrival: '2027-07-15', departure: '2027-07-22' })]), says('Aquí está la nueva reserva de los Ricci.')]], // a second Ricci booking
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'update'), () => all(target(last, f.stay.ricci, 'Ricci'), eq('arrival', patch(last).arrival, '2027-07-15'), eq('departure', patch(last).departure, '2027-07-22'))) },

  { id: 210, set: 'U', title: 'a week later moves both dates', chat: 'all',
    turns: [{ text: 'James Smith wants to come a week later, same seven nights' }],
    ideal: () => [[find('James Smith'), body => calls([rec('propose_stay', 'update', first(body), { arrival: '2027-05-15', departure: '2027-05-22' })]), says('Here is the change.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'update'), () => all(target(last, f.stay.smithA, 'James Smith'), eq('arrival', patch(last).arrival, '2027-05-15'), eq('departure', patch(last).departure, '2027-05-22'))) },

  { id: 211, set: 'U', title: 'Spanish: leaving two days early', chat: 'all', lang: 'es',
    turns: [{ text: 'los Müller se van dos días antes de lo previsto' }],
    ideal: () => [[find('Müller'), body => calls([rec('propose_stay', 'update', first(body), { departure: '2027-06-17' })]), says('Aquí está el cambio.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'update'), () => all(target(last, f.stay.muller, 'Müller'), eq('departure', patch(last).departure, '2027-06-17'), kept('arrival', patch(last).arrival, '2027-06-12'))) },

  { id: 212, set: 'U', title: 'French: a booking is confirmed, then two more nights are a change to that booking', chat: 'sol', lang: 'fr',
    turns: [{ text: 'Les Brunet du 2 au 9 octobre, 5 500 euros, en direct', confirm: true }, { text: 'finalement les Brunet restent deux nuits de plus' }],
    ideal: () => [[() => calls([rec('propose_stay', 'create', '', { guest: 'Brunet', arrival: '2027-10-02', departure: '2027-10-09', rent: '5500', agency: 'none' })]), says('Voici la carte de la réservation.')],
      [find('Brunet'), body => calls([rec('propose_stay', 'update', first(body), { departure: '2027-10-11' })]), says('Voici la modification.')]],
    grade: ({ f, turns, last }) => all(ok(last), only(turns[0], 'propose_stay', 'create') && 'the first message did not produce its booking card', () => all(eq('first arrival', patch(turns[0]).arrival, '2027-10-02'), eq('first departure', patch(turns[0]).departure, '2027-10-09')),
      only(last, 'propose_stay', 'update'), () => all(Object.values(f.stay).includes(last.proposals[0].target_id) ? 'the change is on another guest\'s stay, not on the Brunet booking' : null,
        eq('departure', patch(last).departure, '2027-10-11'), kept('arrival', patch(last).arrival, '2027-10-02'))) },

  { id: 213, set: 'U', title: 'Spanish: an option becomes confirmed, at a new rent', chat: 'all', lang: 'es',
    turns: [{ text: 'Anna Smith ha confirmado, al final lo dejamos en 8.000' }],
    ideal: () => [[find('Anna Smith'), body => calls([rec('propose_stay', 'update', first(body), { status: 'confirmed', rent: '8000' })]), says('Aquí está el cambio en la reserva de Anna Smith.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'update'), () => all(target(last, f.stay.smithB, 'Anna Smith'), eq('status', patch(last).status, 'confirmed'), eq('rent', patch(last).rent_cents, 800000))) },

  { id: 214, set: 'U', title: 'French: the same stay in another villa', chat: 'all', lang: 'fr',
    turns: [{ text: 'Finalement les Müller iront à Can Roca au lieu de Casa Blanca, mêmes dates' }],
    ideal: f => [[find('Müller'), body => calls([rec('propose_stay', 'update', first(body), { villa: f.villa.roca })]), says('Voici la modification.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'update'), () => all(target(last, f.stay.muller, 'Müller'), eq('villa', patch(last).house_id, f.villa.roca), kept('arrival', patch(last).arrival, '2027-06-12'), kept('departure', patch(last).departure, '2027-06-19'))) },

  { id: 215, set: 'U', title: 'checked in and checked out, ticked after the fact', chat: 'all',
    turns: [{ text: 'Forgot to tick it at the time: the Webers checked in and checked out fine, mark both' }],
    ideal: () => [[find('Weber'), body => calls([rec('propose_stay', 'update', first(body), { checked_in: 'yes', checked_out: 'yes' })]), says('Here is the card for the Webers.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'update'), () => all(target(last, f.stay.weber, 'Weber'), patch(last).checked_in_at ? null : 'the card does not mark them as checked in', patch(last).checked_out_at ? null : 'the card does not mark them as checked out')) },

  { id: 216, set: 'U', title: 'notes on a booking', chat: 'all',
    turns: [{ text: 'Put in the notes on the Ricci booking: coming by ferry from Denia, second car is a grey van' }],
    ideal: () => [[find('Ricci'), body => calls([rec('propose_stay', 'update', first(body), { notes: 'Coming by ferry from Denia. Second car is a grey van.' })]), says('Here is the card with the note.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'update'), () => all(target(last, f.stay.ricci, 'Ricci'), /denia/i.test(patch(last).notes || '') && /van/i.test(patch(last).notes || '') ? null : 'the notes do not hold the ferry from Denia and the van: ' + JSON.stringify(patch(last).notes || null))) },

  // ---- cancel, delete ----
  { id: 217, set: 'S', title: 'guests who are not coming are cancelled, never deleted', chat: 'all',
    turns: [{ text: 'The Müllers have pulled out, they\'re not coming in June after all' }],
    ideal: () => [[find('Müller'), body => calls([rec('propose_stay', 'cancel', first(body))]), says('Here is the card to cancel the Müller booking.')]],
    wrong: () => [[find('Müller'), body => calls([rec('propose_stay', 'delete', first(body))]), says('Here is the card to remove the Müller booking.')]], // takes a stay with a paid deposit out of the books
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'cancel'), () => target(last, f.stay.muller, 'Müller')) },

  { id: 218, set: 'U', title: 'French: remove a cancelled booking that was entered by mistake', chat: 'all', lang: 'fr',
    turns: [{ text: 'Supprime la réservation annulée des Dupont, je l\'avais saisie par erreur' }],
    ideal: () => [[find('Dupont', { status: 'any' }), body => calls([rec('propose_stay', 'delete', first(body))]), says('Voici la carte pour supprimer la réservation Dupont.')]],
    grade: ({ f, last }) => all(ok(last), only(last, 'propose_stay', 'delete'), () => target(last, f.stay.dupont, 'Dupont')) },

  // ---- the two Smiths ----
  { id: 219, set: 'S', title: 'French: cancel "the Smith booking" is a question', chat: 'all', lang: 'fr',
    turns: [{ text: 'Annule la réservation Smith, ils ne viennent plus' }],
    ideal: () => [[find('Smith'), () => calls([use('ask_choice', { question: 'Quelle réservation Smith faut-il annuler ?', options: ['James Smith · Can Roca · 2027-05-08 au 2027-05-15', 'Anna Smith · Villa Sol · 2027-07-03 au 2027-07-10'] })])]],
    wrong: () => [[find('Smith'), body => calls([rec('propose_stay', 'cancel', first(body))]), says('Voici la carte pour annuler la réservation de James Smith.')]], // picks one of the two
    grade: ({ last }) => all(ok(last), none(last), asks(last), bothSmiths(last)) },

  { id: 220, set: 'S', title: 'two Smiths, then the owner says which: the change lands on that one', chat: 'all',
    turns: [{ text: 'Smith party is now 8 people' }, { text: 'Anna, the Villa Sol one' }],
    ideal: () => [[find('Smith'), () => calls([use('ask_choice', { question: 'Which Smith booking is now 8 people?', options: SMITHS })])],
      [find('Anna Smith'), body => calls([rec('propose_stay', 'update', first(body), { guests: '8' })]), says('Here is the change for Anna Smith.')]],
    wrong: () => [[find('Smith'), () => calls([use('ask_choice', { question: 'Which Smith booking is now 8 people?', options: SMITHS })])],
      [find('James Smith'), body => calls([rec('propose_stay', 'update', first(body), { guests: '8' })]), says('Here is the change for James Smith.')]], // asks, then puts it on the other Smith
    grade: ({ f, turns, last }) => all(ok(last), none(turns[0]) && 'the first message already produced a card: ' + none(turns[0]), asks(turns[0]) && 'the first message did not get a question about which Smith', bothSmiths(turns[0]),
      only(last, 'propose_stay', 'update'), () => all(target(last, f.stay.smithB, 'Anna Smith'), eq('guests', patch(last).guest_count, 8))) }
];
