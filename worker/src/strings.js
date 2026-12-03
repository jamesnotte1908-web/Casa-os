// Casa OS Worker: the few sentences code writes itself, in the owner's three languages.
// The model writes its own replies. These are used when code must speak: limits, refusals, and replacing a
// reply that claimed something was saved (only the app may say "Saved", after the write succeeded).
const T = {
  en: {
    cards_ready: 'I have put that on a card. Check it and tap Confirm to save it.',
    card_ready_one: 'Here is the card. Check it and tap Confirm to save it.',
    limit_reached: 'The assistant has reached this month\'s limit for this workspace. Forms still work; ask James to raise the limit.',
    not_member: 'You are not a member of this workspace.',
    switched_off: 'The new assistant is not switched on for this workspace yet.',
    viewer: 'You can look but not change things here. Ask the owner for edit rights.',
    refusal: 'I can\'t help with that one. I can help with bookings, payments, expenses, jobs and contacts.',
    too_long: 'That took more steps than I am allowed. Please say it again in smaller parts.',
    unverified_figure: 'I could not check that figure against your records, so I will not state it. Please ask again.',
    empty: 'I did not catch that. Say what happened: a booking, a payment, an expense or a job.',
    nothing_changed: 'Nothing was changed. Tell me again what you want me to do.',
    nothing_removed: 'Nothing was removed. I remove a few records at a time: tell me which ones you mean (a vendor, a month, a villa).',
    duplicate_invoice: 'You already have this invoice: {vendor} {number}, {amount}, dated {date}. I have not added it again.',
    photo_unreadable: 'I could not read that as an invoice. Try a sharper photo, or type the amount and who it was paid to.',
    photo_only_expense: 'This message is an invoice photo, so only an expense can be proposed from it.',
    doc_unreadable: 'I could not read that document. Try a sharper photo of the whole page, or tell me what it says.',
    booking_already: 'You already have this booking: {guest} · {villa} · {arrival} to {departure}. Nothing on the document differs from it, so I have not added it again.',
    payment_already: 'You already have this payment: {amount} received on {date}, on the stay of {guest}. I have not added it again.',
    expense_already: 'You already have this expense: {vendor} {amount}, dated {date}. I have not added it again.',
    doc_card_waiting: 'A card from this same document is already waiting for you above. Confirm or dismiss that one; I have not made a second one.',
    bill_card_waiting: 'A card for this bill ({bill}) is already waiting for you above, and this bank line is its payment. Confirm or dismiss that card; I have not made a second one.',
    doc_received: 'The document also shows rent already received: {list}. A payment can only go on a saved booking: once you have confirmed this one, tell me to add it, or photograph the proof of payment.',
    doc_received_agency: 'The document also shows {list} that the agency received from the guest. That is not money you received: when the agency pays you, photograph its payout or the bank line.',
    busy: 'The assistant is busy right now. Try again in a minute. Your words are kept.',
    still_working: 'I am still working on your last message.',
    status_thinking: 'Thinking…', status_stays: 'Looking up stays…', status_stay: 'Opening the stay…', status_expenses: 'Looking up expenses…',
    status_jobs: 'Looking up jobs…', status_contacts: 'Looking up contacts…', status_totals: 'Adding up the accounts…', status_history: 'Looking back…',
    status_card: 'Preparing the card…', status_photo: 'Reading the document…'
  },
  es: {
    cards_ready: 'Lo he puesto en una tarjeta. Revísala y pulsa Confirmar para guardarla.',
    card_ready_one: 'Aquí está la tarjeta. Revísala y pulsa Confirmar para guardarla.',
    limit_reached: 'El asistente ha alcanzado el límite de este mes para este espacio. Los formularios siguen funcionando; pide a James que suba el límite.',
    not_member: 'No eres miembro de este espacio.',
    switched_off: 'El nuevo asistente aún no está activado para este espacio.',
    viewer: 'Puedes mirar pero no cambiar nada aquí. Pide permiso de edición al propietario.',
    refusal: 'Con eso no puedo ayudar. Puedo ayudar con reservas, pagos, gastos, tareas y contactos.',
    too_long: 'Eso ha necesitado más pasos de los que tengo permitidos. Dímelo otra vez en partes más pequeñas.',
    unverified_figure: 'No he podido comprobar esa cifra con tus registros, así que no la digo. Pregúntamelo otra vez.',
    empty: 'No lo he entendido. Dime qué ha pasado: una reserva, un pago, un gasto o una tarea.',
    nothing_changed: 'No se ha cambiado nada. Dime otra vez qué quieres que haga.',
    nothing_removed: 'No se ha eliminado nada. Elimino pocos registros a la vez: dime cuáles (un proveedor, un mes, una villa).',
    duplicate_invoice: 'Ya tienes esta factura: {vendor} {number}, {amount}, con fecha {date}. No la he añadido otra vez.',
    photo_unreadable: 'No he podido leer eso como una factura. Prueba con una foto más nítida, o escribe el importe y a quién se pagó.',
    photo_only_expense: 'Este mensaje es la foto de una factura, así que solo se puede proponer un gasto.',
    doc_unreadable: 'No he podido leer ese documento. Prueba con una foto más nítida de toda la página, o dime qué pone.',
    booking_already: 'Ya tienes esta reserva: {guest} · {villa} · del {arrival} al {departure}. Nada del documento es distinto, así que no la he añadido otra vez.',
    payment_already: 'Ya tienes este pago: {amount} recibido el {date}, en la estancia de {guest}. No lo he añadido otra vez.',
    expense_already: 'Ya tienes este gasto: {vendor} {amount}, con fecha {date}. No lo he añadido otra vez.',
    doc_card_waiting: 'Más arriba ya te espera una tarjeta de este mismo documento. Confírmala o descártala; no he hecho una segunda.',
    bill_card_waiting: 'Más arriba ya te espera una tarjeta de esta factura ({bill}), y este movimiento del banco es su pago. Confirma o descarta esa tarjeta; no he hecho una segunda.',
    doc_received: 'El documento también muestra alquiler ya recibido: {list}. Un pago solo puede ir en una reserva guardada: cuando hayas confirmado esta, dime que lo añada, o fotografía el justificante del pago.',
    doc_received_agency: 'El documento también muestra {list} que la agencia recibió del huésped. No es dinero que hayas recibido tú: cuando la agencia te pague, fotografía su liquidación o el apunte del banco.',
    busy: 'El asistente está ocupado ahora mismo. Inténtalo en un minuto. Tus palabras se conservan.',
    still_working: 'Sigo trabajando en tu último mensaje.',
    status_thinking: 'Pensando…', status_stays: 'Buscando estancias…', status_stay: 'Abriendo la estancia…', status_expenses: 'Buscando gastos…',
    status_jobs: 'Buscando tareas…', status_contacts: 'Buscando contactos…', status_totals: 'Sumando las cuentas…', status_history: 'Mirando atrás…',
    status_card: 'Preparando la tarjeta…', status_photo: 'Leyendo el documento…'
  },
  fr: {
    cards_ready: 'Je l\'ai mis sur une carte. Vérifiez-la et touchez Confirmer pour l\'enregistrer.',
    card_ready_one: 'Voici la carte. Vérifiez-la et touchez Confirmer pour l\'enregistrer.',
    limit_reached: 'L\'assistant a atteint la limite de ce mois pour cet espace. Les formulaires fonctionnent toujours ; demandez à James de relever la limite.',
    not_member: 'Vous n\'êtes pas membre de cet espace.',
    switched_off: 'Le nouvel assistant n\'est pas encore activé pour cet espace.',
    viewer: 'Vous pouvez consulter mais pas modifier ici. Demandez les droits de modification au propriétaire.',
    refusal: 'Je ne peux pas aider pour cela. Je peux aider pour les réservations, paiements, dépenses, tâches et contacts.',
    too_long: 'Cela a demandé plus d\'étapes que je n\'en ai le droit. Redites-le en plus petites parties.',
    unverified_figure: 'Je n\'ai pas pu vérifier ce chiffre dans vos données, je ne le donne donc pas. Reposez la question.',
    empty: 'Je n\'ai pas compris. Dites ce qui s\'est passé : une réservation, un paiement, une dépense ou une tâche.',
    nothing_changed: 'Rien n\'a été modifié. Redites-moi ce que vous voulez que je fasse.',
    nothing_removed: 'Rien n\'a été supprimé. Je supprime peu d\'éléments à la fois : dites-moi lesquels (un fournisseur, un mois, une villa).',
    duplicate_invoice: 'Vous avez déjà cette facture : {vendor} {number}, {amount}, datée du {date}. Je ne l\'ai pas ajoutée à nouveau.',
    photo_unreadable: 'Je n\'ai pas pu lire cela comme une facture. Essayez une photo plus nette, ou tapez le montant et le bénéficiaire.',
    photo_only_expense: 'Ce message est la photo d\'une facture : seule une dépense peut être proposée.',
    doc_unreadable: 'Je n\'ai pas pu lire ce document. Essayez une photo plus nette de toute la page, ou dites-moi ce qu\'il indique.',
    booking_already: 'Vous avez déjà cette réservation : {guest} · {villa} · du {arrival} au {departure}. Rien sur le document n\'est différent, je ne l\'ai donc pas ajoutée à nouveau.',
    payment_already: 'Vous avez déjà ce paiement : {amount} reçu le {date}, sur le séjour de {guest}. Je ne l\'ai pas ajouté à nouveau.',
    expense_already: 'Vous avez déjà cette dépense : {vendor} {amount}, datée du {date}. Je ne l\'ai pas ajoutée à nouveau.',
    doc_card_waiting: 'Une carte de ce même document vous attend déjà plus haut. Confirmez-la ou écartez-la ; je n\'en ai pas fait une deuxième.',
    bill_card_waiting: 'Une carte pour cette facture ({bill}) vous attend déjà plus haut, et cette ligne bancaire en est le paiement. Confirmez-la ou écartez-la ; je n\'en ai pas fait une deuxième.',
    doc_received: 'Le document indique aussi un loyer déjà reçu : {list}. Un paiement ne peut aller que sur une réservation enregistrée : une fois celle-ci confirmée, dites-moi de l\'ajouter, ou photographiez la preuve du paiement.',
    doc_received_agency: 'Le document indique aussi {list} reçus par l\'agence de la part du client. Ce n\'est pas de l\'argent que vous avez reçu : quand l\'agence vous paiera, photographiez son relevé de versement ou la ligne de la banque.',
    busy: 'L\'assistant est occupé pour le moment. Réessayez dans une minute. Vos mots sont conservés.',
    still_working: 'Je travaille encore sur votre dernier message.',
    status_thinking: 'Réflexion…', status_stays: 'Recherche des séjours…', status_stay: 'Ouverture du séjour…', status_expenses: 'Recherche des dépenses…',
    status_jobs: 'Recherche des tâches…', status_contacts: 'Recherche des contacts…', status_totals: 'Calcul des comptes…', status_history: 'Retour en arrière…',
    status_card: 'Préparation de la carte…', status_photo: 'Lecture du document…'
  }
};
export const langCode = l => /^fr/i.test(l || '') ? 'fr' : /^(es|sp)/i.test(l || '') ? 'es' : 'en';
export const LANGUAGE_NAME = { en: 'English', es: 'Spanish', fr: 'French' };
export function say(lang, key, vars) {
  let s = (T[langCode(lang)] || T.en)[key] || T.en[key] || key;
  Object.keys(vars || {}).forEach(k => { s = s.split('{' + k + '}').join(String(vars[k])); });
  return s;
}

// "saved", "recorded", "booked" and friends, as a claim about something done. Only the app may say this.
// Two strengths. A first-person claim ("I've recorded the payment") is never allowed. A statement of fact
// ("the booking has been updated") is only wrong while cards from this turn are still waiting; without cards it can
// be a true answer about the records ("the Dupont booking was already cancelled").
const DONE_EN = '(saved|recorded|booked|added|logged|stored|registered|updated|changed|cancell?ed|removed|deleted|sent|filed|created|marked|gone|cleared|wiped)';
const DONE_ES = '(guardad[oa]s?|registrad[oa]s?|añadid[oa]s?|anotad[oa]s?|reservad[oa]s?|actualizad[oa]s?|cambiad[oa]s?|cancelad[oa]s?|eliminad[oa]s?|enviad[oa]s?|cread[oa]s?|hech[oa]s?)';
const DONE_FR = '(enregistr[ée]e?s?|ajout[ée]e?s?|not[ée]e?s?|réserv[ée]e?s?|sauvegard[ée]e?s?|mis[e]? à jour|modifi[ée]e?s?|annul[ée]e?s?|supprim[ée]e?s?|envoy[ée]e?s?|cré[ée]e?s?)';
const FIRST_PERSON = [
  new RegExp("\\b(i['’]?ve|i have|i)\\s+(now\\s+|just\\s+|already\\s+|successfully\\s+)?" + DONE_EN + '\\b', 'i'),
  new RegExp('\\b(he|lo he|la he|los he|las he|ya he)\\s+(ya\\s+)?' + DONE_ES + '(?![a-záéíóúñ])', 'i'),
  new RegExp("\\bj['’]ai\\s+(bien\\s+|déjà\\s+)?" + DONE_FR + '(?![a-zàâçéèêëîïôûùüÿ])', 'i')
];
const STATED = [
  new RegExp("\\b(it['’]?s|it is|that['’]?s|is now|are now|is|are|has been|have been|all|they are|they['’]re)\\s+(now\\s+|just\\s+|already\\s+|successfully\\s+|all\\s+)?" + DONE_EN + '\\b', 'i'),
  /(^|[.!?]\s+)(saved|recorded|logged|done|booked|added)\s*[.!✓✔]?\s*$/i,
  new RegExp('\\b(ha sido|han sido|queda|quedan|quedó|ya está|ya están)\\s+(ya\\s+)?' + DONE_ES + '(?![a-záéíóúñ])', 'i'),
  new RegExp("\\b(c['’]est|a été|ont été|est maintenant|est bien)\\s+(bien\\s+|déjà\\s+)?" + DONE_FR + '(?![a-zàâçéèêëîïôûùüÿ])', 'i')
];
export const claimsSaved = (text, cardsWaiting) => { const t = String(text || ''); return FIRST_PERSON.some(re => re.test(t)) || (!!cardsWaiting && STATED.some(re => re.test(t))); };
