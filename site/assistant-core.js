// Casa OS — assistant core. ONE source: the Worker imports this file (bundled by Wrangler), the site and the tests import it too.
// Pure functions only: no fetch, no DOM. Everything the model is told, and everything decided
// deterministically about its answer, lives here.
import { parseMoney as parseCents, moneyCandidates, wordAmounts } from './assistant/money.js';
import { isDate, nextOccurrence } from './assistant/dates.js';
// names printed on documents against the guests of stays, and the lines of money on a stay: one source each, shared
// with the new assistant (worker/src/documents.js) and with the stay sheet and Confirm (site/forms.js, site/chat.js)
import { namesFit, linePoints, payeeIsGuest } from './assistant/names.js';
import { openLineFor, paymentTwin, lineSource } from './assistant/payments.js';
import { findInvoice } from './assistant/invoices.js';
import { stayMoney } from './assistant/totals.js';

export const CATEGORIES = ['garden','pool','gas','electricity','water','internet_tv','cleaning','laundry_linen','maintenance_repairs','appliances','pest_control','security_alarm','staff_wages','staff_social_security','chef_catering','concierge_services','transport_fuel','supplies_consumables','furniture_decor','insurance','property_tax_ibi','community_fees','licences_permits','professional_fees','agency_commission','bank_fees','marketing_photography','guest_refund','other'];
export const OPS_STATUS = ['inquiry','tentative','confirmed','deposit_paid','preparing','checked_in','checked_out','completed','cancelled'];
export const SOURCES = ['direct','airbnb','booking_com','agency','referral','returning','other'];
export const PREF_KEYS = ['allergy','diet','children','mobility','bedroom','drinks','temperature','privacy','birthday','anniversary','vip','other'];
export const KINDS = ['create_booking','create_expense','record_payment','send_message','create_task','complete_task','update_booking','update_task','update_expense','delete_booking','delete_task','delete_expense','add_note','remember_fact','remember_contact','export_csv','answer','chat','unclear','add_service','update_service','add_event','add_request','update_request','remember_preference','set_status','set_source','update_stay_task','security_deposit'];
export const RECORD_KINDS = KINDS.filter(k => !['answer', 'chat', 'unclear'].includes(k));
const STAY_KINDS = ['add_service','update_service','add_event','add_request','update_request','set_status','set_source','update_stay_task','record_payment','update_booking','delete_booking','security_deposit'];

// ---------- text folding ----------
export const fold = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9@+ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['the','a','an','of','for','and','to','at','in','on','with','from','family','familia','famille','mr','mrs','ms','dr','monsieur','madame','sr','sra','les','los','las','le','la','el','de','du','des','villa','casa','can','house']);
const tokens = s => fold(s).split(' ').filter(w => w && !STOP.has(w));

// ---------- language ----------
export const LANG = (l) => /fr/i.test(l || '') ? 'fr' : /es|span/i.test(l || '') ? 'es' : 'en';
const STR = {
  en: { how_much_arrived: 'How much arrived?', to_confirm: 'Here it is to confirm.', dep_which_in: 'Is the {n} € rent, or the security deposit?', dep_which_out: 'Is the {n} € an expense, or part of a security deposit given back?', dep_sum: 'Given back and kept do not add up to the {n} € held for this stay: check both.', dep_not_rent: 'A security deposit is not rent, so I have not recorded it as money received.', dep_not_expense: 'A security deposit given back is not an expense, so I have not recorded it as one.', dep_later: 'The app can follow security deposits once its database has been updated.', dep_when: 'Tell me when it arrives.', dep_mixed: 'A security deposit of {n} € was mentioned. It is not rent: check that this amount does not include it.', why_kept: 'Why was part of it kept?', how_much_kept: 'How much of it was kept?', dep_kept_or_back: 'Is the {n} € what was kept, or what was given back?', dep_opt_kept: 'Kept', dep_opt_back: 'Given back', dep_future_in: '{d} is still to come, and a security deposit counts only once it has arrived. On which day did it arrive?', dep_future_back: '{d} is still to come, and a security deposit counts as given back only once it has gone back. On which day was it given back?', dep_back_before_in: 'It cannot have gone back on {d}, before it arrived on {a}. On which day was it given back?', which_villa: 'Which villa?', which_villa_for: 'Which villa is this for?', when_arrive: 'When do they arrive?', when_leave: 'When do they leave?', who_staying: 'Who is staying?', friend_or_paying: 'Friends, or paying guests?', rent: 'What is the rent for the stay?', agency: 'Through an agency, or direct?', commission: 'What commission does {a} take?', how_much: 'How much was it?', who_paid: 'Who did you pay?', how_paid: 'How did you pay?', how_they_paid: 'How did they pay?', who_paid_you: 'Who paid you?', how_much_received: 'How much did you receive?', payment_for: 'What is it for?', channel: 'Email or WhatsApp?', to_email: 'What is their email address?', to_phone: 'What is their WhatsApp number?', message: 'What should it say?', what_todo: 'What needs doing?', when_done: 'When should it be done?', who_does: 'Who should do it?', which_stay: 'Which stay?', service: 'What service?', which_day: 'Which day?', event: 'What is the event?', request: 'What did they ask for?', who_about: 'Who is this about?', remember_what: 'What should I remember?', new_status: 'What is the new status?', source: 'Where did it come from?', unknown_villa: 'I do not know a villa called “{v}”. Which one do you mean?', dates_reversed: 'Those dates are the wrong way round — the {a} to the {b}. What are the dates?', rent_implausible: '{n} € for one stay does not look right. What is the rent?', amount_implausible: '{n} € for one invoice does not look right. What is the total?', mk_rent: 'Rent', mk_security: 'Security deposit', mk_expense: 'An expense', mk_back: 'Security deposit given back', dup_invoice_doc: 'This invoice is already recorded: {v}, {n} €, {d}. Nothing new is filed.', cancel_none: 'No stay in the records is in the name “{n}”, so nothing is cancelled.', doc_booked: 'This booking is already recorded: {g} at {h}, {a} to {d}. Nothing new is filed. If something on it changed, tell me what.', doc_booked_year: '{g} already has a stay at {h} from {a} {y}. Is this the same stay, or a new booking?', doc_booked_same: 'Then nothing new is filed.', same_stay: 'Same stay', stay_change: 'This document has {g} from {a} to {d}; their stay in the records is {sa} to {sd}. Does it change that stay, or is it a new booking?', change_stay: 'Change that stay', new_booking: 'New booking', credit_note: 'This is a credit note of {n} € from {v}. Credit notes are not filed from a photo yet, so nothing is filed. To lower what you paid, change the original expense from {v}.', the_supplier: 'the supplier', iva_on_total: 'The IVA of {v} € is {p} % of {a} €, so {a} € is the base, not the total.', iva_sum: 'The base of {n} € and the IVA of {v} € make {x} €, not {a} €.', iva_total: 'Is the total {x} €?', commission_odd: 'A commission of {p} % cannot be right.', the_agency: 'the agency', stay_long: 'The dates read, {a} to {d}, make {n} nights.', which_guest: 'Which {n}?', new_guest: 'New guest', not_decided: 'Not decided', tomorrow: 'Tomorrow', next_sat: 'Next Saturday', nights7: '7 nights', nights10: '10 nights', nights14: '14 nights', paying: 'Paying guests', friends: 'Friends or family', direct: 'Direct', cash: 'Cash', transfer: 'Transfer', card: 'Card', deposit: 'Deposit', balance: 'Balance', tip: 'Tip', this_week: 'This week', no_date: 'No date', nobody: 'Nobody yet', arrival_day: 'Arrival day', chef: 'Private chef', transfer_svc: 'Airport transfer', boat: 'Boat', bday: 'Birthday dinner', dinner: 'Private dinner', boat_trip: 'Boat trip', deposit_paid: 'Deposit paid', checked_in: 'Checked in', checked_out: 'Checked out', airbnb: 'Airbnb', agency_src: 'Agency', shared: 'Shared', email: 'Email', whatsapp: 'WhatsApp',
    small_open: 'I am here — the question above is still waiting for your answer.', small_idle: 'Ready when you are — a booking, a payment, a photo of a document or a job.', contact_none: 'No number or email on file for {n}. Add them in the guest profile (Operations → stay → Guest profile).', contact_who: 'Who do you mean?', number: 'number', email_w: 'email', left_blank: '{f} — left blank', usd: 'Amount is in {c} — not converted', iva_mismatch: 'Base + IVA does not equal the total on this document', dep_before_arr: 'Departure must come after arrival', outside_stay: 'Date is outside the stay ({a} → {b}) — check it', dup_booking: 'A stay for {g} at {h} on these dates already exists', dup_invoice: 'Invoice {n} from {v} is already filed', keep_nights: 'Departure moved to {d} to keep {n} nights', cat_unknown: 'Category was not one I know', villa_unknown: 'Villa not recognised', missing_flag: 'Some details are still missing — it will be flagged for review', date_unreadable: 'I could not read the date “{v}”.', inv_date: 'What date is on the invoice?', pay_date: 'On which day did the money arrive?', inv_date_future: '{d} is after today, and this is already paid. Which date is on it?', doc_pay_on_invoice: 'The document also speaks of money received ({s}). An invoice you paid is not proof of money received, so I made no card for it: tell me if it should be filed.', no_stay: 'No stay', today: 'Today', not_yet: 'Not yet', pay_no_match: 'No stay in the records is in the name “{n}”.', doc_other_name: 'The name printed, “{n}”, is not the name on that stay.', pay_pick_stay: 'Choose the stay under “Goes to” before Confirm.', pay_same_ask: 'The stay of {g} already has {n} € received on {d}, from the same payer with the same reference. Is this that payment, or another one?', pay_over_rent: 'Money received on this stay would come to {t} €, more than the rent of {r} €. Check the amount.', pay_over_net: 'Money received on this stay would come to {t} €, more than the {r} € left after the agency’s commission of {c} €. Check the amount: an agency pays out the rent less its commission.', pay_future: '{d} is after today, and money counts as received only once it has arrived. Has it arrived?', pay_future_flag: 'The date is after today: money counts as received only once it has arrived.', pay_not_yet: 'Then it is not money received yet, so nothing is filed. Send it again once it has arrived.', dir_ask: 'Did you pay {n}, or did they pay you?', dir_out: 'I paid them', dir_in: 'They paid me', pay_maybe: 'The stay of {g} already has {n} € received on {d}. Is this that payment, or another one?', inv_maybe: 'This looks like an invoice already recorded: {v}, {n} €, {d}. Is it the same one, or another?', same_one: 'The same one', another_pay: 'Another payment', another_inv: 'Another invoice', dup_same: 'Then nothing new is filed.', pay_twin: 'A {n} € payment on {d} is already on this stay. Is this a second one?' },
  fr: { how_much_arrived: 'Combien est arrivé ?', to_confirm: 'Voici, à confirmer.', dep_which_in: 'Les {n} € sont-ils un loyer, ou la caution ?', dep_which_out: 'Les {n} € sont-ils une dépense, ou une partie de caution rendue ?', dep_sum: 'Rendu et gardé ne font pas les {n} € détenus pour ce séjour : vérifiez les deux.', dep_not_rent: 'Une caution n’est pas un loyer : je ne l’ai pas enregistrée comme argent reçu.', dep_not_expense: 'Une caution rendue n’est pas une dépense : je ne l’ai pas enregistrée comme telle.', dep_later: 'L’app pourra suivre les cautions une fois sa base de données mise à jour.', dep_when: 'Dites-le-moi quand elle arrive.', dep_mixed: 'Une caution de {n} € a été mentionnée. Ce n’est pas un loyer : vérifiez que ce montant ne l’inclut pas.', why_kept: 'Pourquoi une partie a-t-elle été gardée ?', how_much_kept: 'Combien a été gardé ?', dep_kept_or_back: 'Les {n} € sont-ils ce qui a été gardé, ou ce qui a été rendu ?', dep_opt_kept: 'Gardé', dep_opt_back: 'Rendu', dep_future_in: 'Le {d} est encore à venir : une caution ne compte qu’une fois arrivée. Quel jour est-elle arrivée ?', dep_future_back: 'Le {d} est encore à venir : une caution ne compte comme rendue qu’une fois rendue. Quel jour a-t-elle été rendue ?', dep_back_before_in: 'Elle ne peut pas avoir été rendue le {d}, avant son arrivée le {a}. Quel jour a-t-elle été rendue ?', which_villa: 'Quelle villa ?', which_villa_for: 'Pour quelle villa ?', when_arrive: 'Quand arrivent-ils ?', when_leave: 'Quand partent-ils ?', who_staying: 'Qui séjourne ?', friend_or_paying: 'Des amis, ou des clients payants ?', rent: 'Quel est le loyer du séjour ?', agency: 'Via une agence, ou en direct ?', commission: 'Quelle commission prend {a} ?', how_much: 'Combien ?', who_paid: 'Qui avez-vous payé ?', how_paid: 'Comment avez-vous payé ?', how_they_paid: 'Comment ont-ils payé ?', who_paid_you: 'Qui vous a payé ?', how_much_received: 'Combien avez-vous reçu ?', payment_for: 'Pour quoi ?', channel: 'E-mail ou WhatsApp ?', to_email: 'Quelle est son adresse e-mail ?', to_phone: 'Quel est son numéro WhatsApp ?', message: 'Que doit dire le message ?', what_todo: 'Que faut-il faire ?', when_done: 'Pour quand ?', who_does: 'Qui s’en occupe ?', which_stay: 'Quel séjour ?', service: 'Quel service ?', which_day: 'Quel jour ?', event: 'Quel événement ?', request: 'Qu’ont-ils demandé ?', who_about: 'De qui s’agit-il ?', remember_what: 'Que dois-je retenir ?', new_status: 'Quel est le nouveau statut ?', source: 'D’où vient la réservation ?', unknown_villa: 'Je ne connais pas de villa « {v} ». Laquelle ?', dates_reversed: 'Les dates sont inversées — du {a} au {b}. Quelles sont les dates ?', rent_implausible: '{n} € pour un séjour semble faux. Quel est le loyer ?', amount_implausible: '{n} € pour une facture semble faux. Quel est le total ?', mk_rent: 'Loyer', mk_security: 'Caution', mk_expense: 'Une dépense', mk_back: 'Caution rendue', dup_invoice_doc: 'Cette facture figure déjà : {v}, {n} €, {d}. Rien de nouveau n’est classé.', cancel_none: 'Aucun séjour enregistré n’est au nom de « {n} » : rien n’est annulé.', doc_booked: 'Cette réservation figure déjà : {g} à {h}, du {a} au {d}. Rien de nouveau n’est classé. Si quelque chose a changé, dites-moi quoi.', doc_booked_year: '{g} a déjà un séjour à {h} à partir du {a} {y}. Est-ce le même séjour, ou une nouvelle réservation ?', doc_booked_same: 'Alors rien de nouveau n’est classé.', same_stay: 'Même séjour', stay_change: 'Ce document a {g} du {a} au {d} ; leur séjour enregistré va du {sa} au {sd}. Modifie-t-il ce séjour, ou est-ce une nouvelle réservation ?', change_stay: 'Modifier ce séjour', new_booking: 'Nouvelle réservation', credit_note: 'C’est un avoir de {n} € de {v}. Les avoirs ne sont pas encore classés depuis une photo : rien n’est classé. Pour baisser ce que vous avez payé, modifiez la dépense d’origine de {v}.', the_supplier: 'le fournisseur', iva_on_total: 'La TVA de {v} € fait {p} % de {a} € : {a} € est la base, pas le total.', iva_sum: 'La base de {n} € et la TVA de {v} € font {x} €, pas {a} €.', iva_total: 'Le total est-il de {x} € ?', commission_odd: 'Une commission de {p} % ne peut pas être juste.', the_agency: 'l’agence', stay_long: 'Les dates lues, du {a} au {d}, font {n} nuits.', which_guest: 'Quel {n} ?', new_guest: 'Nouveau client', not_decided: 'Pas décidé', tomorrow: 'Demain', next_sat: 'Samedi prochain', nights7: '7 nuits', nights10: '10 nuits', nights14: '14 nuits', paying: 'Clients payants', friends: 'Amis ou famille', direct: 'Direct', cash: 'Espèces', transfer: 'Virement', card: 'Carte', deposit: 'Acompte', balance: 'Solde', tip: 'Pourboire', this_week: 'Cette semaine', no_date: 'Sans date', nobody: 'Personne pour l’instant', arrival_day: 'Jour d’arrivée', chef: 'Chef privé', transfer_svc: 'Transfert aéroport', boat: 'Bateau', bday: 'Dîner d’anniversaire', dinner: 'Dîner privé', boat_trip: 'Sortie en bateau', deposit_paid: 'Acompte reçu', checked_in: 'Arrivé', checked_out: 'Parti', airbnb: 'Airbnb', agency_src: 'Agence', shared: 'Partagé', email: 'E-mail', whatsapp: 'WhatsApp',
    small_open: 'Je suis là — la question ci-dessus attend toujours votre réponse.', small_idle: 'Prêt quand vous voulez — une réservation, un paiement, la photo d’un document ou une tâche.', contact_none: 'Ni numéro ni e-mail pour {n}. Ajoutez-les dans sa fiche (Opérations → séjour → Fiche client).', contact_who: 'De qui parlez-vous ?', number: 'numéro', email_w: 'e-mail', left_blank: '{f} — non renseigné', usd: 'Montant en {c} — non converti', iva_mismatch: 'Base + IVA ne fait pas le total de ce document', dep_before_arr: 'Le départ doit suivre l’arrivée', outside_stay: 'Date hors séjour ({a} → {b}) — à vérifier', dup_booking: 'Un séjour pour {g} à {h} à ces dates existe déjà', dup_invoice: 'La facture {n} de {v} est déjà enregistrée', keep_nights: 'Départ déplacé au {d} pour garder {n} nuits', cat_unknown: 'Catégorie inconnue', villa_unknown: 'Villa non reconnue', missing_flag: 'Des détails manquent — sera marqué à vérifier', date_unreadable: 'Je n’ai pas pu lire la date « {v} ».', inv_date: 'Quelle date figure sur la facture ?', pay_date: 'Quel jour l’argent est-il arrivé ?', inv_date_future: 'Le {d} est après aujourd’hui, et c’est déjà payé. Quelle date y figure ?', doc_pay_on_invoice: 'Le document parle aussi d’argent reçu ({s}). Une facture que vous avez payée ne prouve pas un encaissement : je n’ai pas fait de carte. Dites-moi s’il faut l’enregistrer.', no_stay: 'Aucun séjour', today: 'Aujourd’hui', not_yet: 'Pas encore', pay_no_match: 'Aucun séjour enregistré n’est au nom de « {n} ».', doc_other_name: 'Le nom imprimé, « {n} », n’est pas celui de ce séjour.', pay_pick_stay: 'Choisissez le séjour sous « Pour » avant de confirmer.', pay_same_ask: 'Le séjour de {g} a déjà {n} € reçus le {d}, du même payeur avec la même référence. Est-ce ce paiement, ou un autre ?', pay_over_rent: 'L’argent reçu sur ce séjour ferait {t} €, plus que le loyer de {r} €. Vérifiez le montant.', pay_over_net: 'L’argent reçu sur ce séjour ferait {t} €, plus que les {r} € qui restent après la commission de l’agence de {c} €. Vérifiez le montant : une agence verse le loyer moins sa commission.', pay_future: 'Le {d} est après aujourd’hui : l’argent ne compte comme reçu qu’une fois arrivé. Est-il arrivé ?', pay_future_flag: 'La date est après aujourd’hui : l’argent ne compte comme reçu qu’une fois arrivé.', pay_not_yet: 'Ce n’est donc pas encore de l’argent reçu : rien n’est classé. Renvoyez-le quand il sera arrivé.', dir_ask: 'Avez-vous payé {n}, ou vous ont-ils payé ?', dir_out: 'Je les ai payés', dir_in: 'Ils m’ont payé', pay_maybe: 'Le séjour de {g} a déjà {n} € reçus le {d}. Est-ce ce paiement, ou un autre ?', inv_maybe: 'Cela ressemble à une facture déjà enregistrée : {v}, {n} €, {d}. Est-ce la même, ou une autre ?', same_one: 'La même', another_pay: 'Un autre paiement', another_inv: 'Une autre facture', dup_same: 'Alors rien de nouveau n’est classé.', pay_twin: 'Un paiement de {n} € du {d} figure déjà sur ce séjour. Est-ce un deuxième ?' },
  es: { how_much_arrived: '¿Cuánto llegó?', to_confirm: 'Aquí está, para confirmar.', dep_which_in: '¿Los {n} € son alquiler, o la fianza?', dep_which_out: '¿Los {n} € son un gasto, o parte de una fianza devuelta?', dep_sum: 'Lo devuelto y lo retenido no suman los {n} € de esta estancia: revisa ambos.', dep_not_rent: 'Una fianza no es alquiler: no la he anotado como dinero recibido.', dep_not_expense: 'Una fianza devuelta no es un gasto: no la he anotado como gasto.', dep_later: 'La app podrá seguir las fianzas cuando se actualice su base de datos.', dep_when: 'Avísame cuando llegue.', dep_mixed: 'Se ha mencionado una fianza de {n} €. No es alquiler: comprueba que este importe no la incluye.', why_kept: '¿Por qué se quedó una parte?', how_much_kept: '¿Cuánto se quedó?', dep_kept_or_back: '¿Los {n} € son lo que se retuvo, o lo que se devolvió?', dep_opt_kept: 'Retenido', dep_opt_back: 'Devuelto', dep_future_in: 'El {d} todavía no ha llegado: una fianza cuenta solo cuando ha llegado. ¿Qué día llegó?', dep_future_back: 'El {d} todavía no ha llegado: una fianza cuenta como devuelta solo cuando se ha devuelto. ¿Qué día se devolvió?', dep_back_before_in: 'No puede haberse devuelto el {d}, antes de llegar el {a}. ¿Qué día se devolvió?', which_villa: '¿Qué villa?', which_villa_for: '¿Para qué villa?', when_arrive: '¿Cuándo llegan?', when_leave: '¿Cuándo se van?', who_staying: '¿Quién se aloja?', friend_or_paying: '¿Amigos o huéspedes que pagan?', rent: '¿Cuál es el alquiler de la estancia?', agency: '¿Por agencia o directo?', commission: '¿Qué comisión cobra {a}?', how_much: '¿Cuánto fue?', who_paid: '¿A quién pagaste?', how_paid: '¿Cómo pagaste?', how_they_paid: '¿Cómo pagaron?', who_paid_you: '¿Quién te pagó?', how_much_received: '¿Cuánto recibiste?', payment_for: '¿Para qué es?', channel: '¿Email o WhatsApp?', to_email: '¿Cuál es su correo?', to_phone: '¿Cuál es su número de WhatsApp?', message: '¿Qué debe decir?', what_todo: '¿Qué hay que hacer?', when_done: '¿Para cuándo?', who_does: '¿Quién lo hace?', which_stay: '¿Qué estancia?', service: '¿Qué servicio?', which_day: '¿Qué día?', event: '¿Qué evento es?', request: '¿Qué han pedido?', who_about: '¿De quién se trata?', remember_what: '¿Qué debo recordar?', new_status: '¿Cuál es el nuevo estado?', source: '¿De dónde viene la reserva?', unknown_villa: 'No conozco una villa llamada «{v}». ¿Cuál es?', dates_reversed: 'Las fechas están al revés — del {a} al {b}. ¿Qué fechas son?', rent_implausible: '{n} € por una estancia no parece correcto. ¿Cuál es el alquiler?', amount_implausible: '{n} € por una factura no parece correcto. ¿Cuál es el total?', mk_rent: 'Alquiler', mk_security: 'Fianza', mk_expense: 'Un gasto', mk_back: 'Fianza devuelta', dup_invoice_doc: 'Esta factura ya figura: {v}, {n} €, {d}. No se archiva nada nuevo.', cancel_none: 'Ninguna estancia registrada está a nombre de «{n}»: no se cancela nada.', doc_booked: 'Esta reserva ya figura: {g} en {h}, del {a} al {d}. No se archiva nada nuevo. Si algo ha cambiado, dime qué.', doc_booked_year: '{g} ya tiene una estancia en {h} desde el {a} de {y}. ¿Es la misma estancia, o una reserva nueva?', doc_booked_same: 'Entonces no se archiva nada nuevo.', same_stay: 'Misma estancia', stay_change: 'Este documento tiene a {g} del {a} al {d}; su estancia registrada es del {sa} al {sd}. ¿Cambia esa estancia, o es una reserva nueva?', change_stay: 'Cambiar esa estancia', new_booking: 'Reserva nueva', credit_note: 'Es una factura de abono de {n} € de {v}. Los abonos aún no se archivan desde una foto, así que no se archiva nada. Para bajar lo que pagaste, cambia el gasto original de {v}.', the_supplier: 'el proveedor', iva_on_total: 'El IVA de {v} € es el {p} % de {a} €: {a} € es la base, no el total.', iva_sum: 'La base de {n} € y el IVA de {v} € suman {x} €, no {a} €.', iva_total: '¿El total es {x} €?', commission_odd: 'Una comisión del {p} % no puede ser correcta.', the_agency: 'la agencia', stay_long: 'Las fechas leídas, del {a} al {d}, son {n} noches.', which_guest: '¿Qué {n}?', new_guest: 'Huésped nuevo', not_decided: 'Sin decidir', tomorrow: 'Mañana', next_sat: 'Próximo sábado', nights7: '7 noches', nights10: '10 noches', nights14: '14 noches', paying: 'Huéspedes que pagan', friends: 'Amigos o familia', direct: 'Directo', cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta', deposit: 'Depósito', balance: 'Resto', tip: 'Propina', this_week: 'Esta semana', no_date: 'Sin fecha', nobody: 'Nadie aún', arrival_day: 'Día de llegada', chef: 'Chef privado', transfer_svc: 'Traslado aeropuerto', boat: 'Barco', bday: 'Cena de cumpleaños', dinner: 'Cena privada', boat_trip: 'Paseo en barco', deposit_paid: 'Depósito pagado', checked_in: 'Llegó', checked_out: 'Salió', airbnb: 'Airbnb', agency_src: 'Agencia', shared: 'Compartido', email: 'Email', whatsapp: 'WhatsApp',
    small_open: 'Aquí estoy — la pregunta de arriba sigue esperando tu respuesta.', small_idle: 'Cuando quieras — una reserva, un pago, la foto de un documento o una tarea.', contact_none: 'No tengo número ni correo de {n}. Añádelos en su ficha (Operaciones → estancia → Ficha del huésped).', contact_who: '¿De quién hablas?', number: 'número', email_w: 'correo', left_blank: '{f} — sin rellenar', usd: 'Importe en {c} — sin convertir', iva_mismatch: 'Base + IVA no cuadra con el total del documento', dep_before_arr: 'La salida debe ser después de la llegada', outside_stay: 'Fecha fuera de la estancia ({a} → {b}) — revísala', dup_booking: 'Ya existe una estancia de {g} en {h} en esas fechas', dup_invoice: 'La factura {n} de {v} ya está registrada', keep_nights: 'Salida movida al {d} para mantener {n} noches', cat_unknown: 'Categoría desconocida', villa_unknown: 'Villa no reconocida', missing_flag: 'Faltan detalles — se marcará para revisar', date_unreadable: 'No he podido leer la fecha «{v}».', inv_date: '¿Qué fecha tiene la factura?', pay_date: '¿Qué día llegó el dinero?', inv_date_future: 'El {d} es posterior a hoy, y ya está pagada. ¿Qué fecha tiene?', doc_pay_on_invoice: 'El documento también habla de dinero recibido ({s}). Una factura que pagaste no prueba un cobro, así que no he hecho tarjeta: dime si hay que anotarlo.', no_stay: 'Ninguna estancia', today: 'Hoy', not_yet: 'Todavía no', pay_no_match: 'Ninguna estancia registrada está a nombre de «{n}».', doc_other_name: 'El nombre impreso, «{n}», no es el de esa estancia.', pay_pick_stay: 'Elige la estancia en «Para» antes de confirmar.', pay_same_ask: 'La estancia de {g} ya tiene {n} € recibidos el {d}, del mismo ordenante con la misma referencia. ¿Es ese pago, u otro?', pay_over_rent: 'El dinero recibido en esta estancia sumaría {t} €, más que el alquiler de {r} €. Revisa el importe.', pay_over_net: 'El dinero recibido en esta estancia sumaría {t} €, más que los {r} € que quedan tras la comisión de la agencia de {c} €. Revisa el importe: una agencia paga el alquiler menos su comisión.', pay_future: 'El {d} es posterior a hoy, y el dinero cuenta como recibido solo cuando ha llegado. ¿Ha llegado?', pay_future_flag: 'La fecha es posterior a hoy: el dinero cuenta como recibido solo cuando ha llegado.', pay_not_yet: 'Entonces todavía no es dinero recibido, así que no se anota nada. Vuelve a enviarlo cuando haya llegado.', dir_ask: '¿Pagaste tú a {n}, o te pagaron ellos?', dir_out: 'Les pagué yo', dir_in: 'Me pagaron ellos', pay_maybe: 'La estancia de {g} ya tiene {n} € recibidos el {d}. ¿Es ese pago, u otro?', inv_maybe: 'Parece una factura ya registrada: {v}, {n} €, {d}. ¿Es la misma, u otra?', same_one: 'La misma', another_pay: 'Otro pago', another_inv: 'Otra factura', dup_same: 'Entonces no se archiva nada nuevo.', pay_twin: 'Ya hay un pago de {n} € del {d} en esta estancia. ¿Es un segundo pago?' }
};
// a day as he says it ("27 July", "27 juillet", "27 de julio"), for a question; the ISO date if the runtime cannot
const dayWords = (iso, lang) => { try { return new Intl.DateTimeFormat({ fr: 'fr-FR', es: 'es-ES' }[LANG(lang)] || 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z')); } catch (e) { return iso; } };
export const S = (lang, key, vars) => { const l = LANG(lang); let s = (STR[l] && STR[l][key]) || STR.en[key] || key; Object.keys(vars || {}).forEach(k => { s = s.split('{' + k + '}').join(String(vars[k])); }); return s; };

// ---------- entities ----------
function aliasesFor(name) {
  const t = tokens(name); const out = new Set([fold(name)]);
  t.forEach(w => { if (w.length >= 3) out.add(w); });
  if (t.length > 1) { out.add(t[t.length - 1]); out.add(t[0]); }
  return [...out].filter(Boolean);
}
const ent = (id, label, extra, aliases) => Object.assign({ id, label, aliases: [...new Set((aliases || []).concat(aliasesFor(label)))] }, extra || {});

// raw: the site's data arrays (already filtered by workspace). thread: [{role,text}]. budget: chars.
export function buildContext(raw, thread, opts) {
  opts = opts || {}; const budget = opts.budgetChars || 24000; const today = raw.today;
  const said = fold((thread || []).map(m => m.text).join(' '));
  const mentioned = e => e.aliases.some(a => a.length >= 3 && said.includes(a));
  const houseById = id => (raw.houses || []).find(h => h.id === id) || {};
  const houses = (raw.houses || []).map(h => ent(h.id, h.name, { short: h.short_name }, [h.short_name]));
  const agencies = (raw.agencies || []).map(a => ent(a.id, a.name, { commission_pct: a.commission_bps != null ? a.commission_bps / 100 : null, email: a.contact_email || null, phone: a.contact_phone || null }));
  const people = (raw.facts || []).filter(f => f.active && f.value && f.value.people_name).map(f => ent(f.id, f.value.people_name, { role: f.value.people_role || null, email: f.value.email || null, phone: f.value.phone || null, kind: 'person' }));
  const live = (raw.bookings || []).filter(b => !b.deleted_at && b.source !== 'income');
  const guests = (raw.guests || []).map(g => {
    const stays = live.filter(b => b.guest_id === g.id || (!b.guest_id && fold(b.guest_name) === fold(g.name)));
    return ent(g.id, g.name, { kind: 'guest', vip: !!g.vip, email: g.email || null, phone: g.phone || null, notes: g.notes || null, preferences: (g.preferences || []).map(p => ({ key: p.key, value: p.value, warning: p.severity === 'warning' })), stays: stays.map(b => ({ id: b.id, house: houseById(b.house_id).short_name, arrival: b.arrival, departure: b.departure, status: b.status })) });
  });
  const held = b => !!b.deposit_received_on && !b.deposit_returned_on;
  // the stays still to come (as before deposits). A stay that left, or was cancelled, and still holds a security deposit
  // is kept apart in deposit_stays: only a security deposit card may use it. In stays it took a payment from someone else
  // through the one-stay fallback, a chef for a family that had left, and the "Which stay?" buttons (review, 2 December).
  const upcoming = b => b.status !== 'cancelled' && b.departure >= today;
  const stayEnt = b => {
    // owed: what this stay has left to bring the owner, by the rule of every screen and of the database (assistant/totals.js
    // stayMoney, its balance): rent - the agency's commission + extras charged - money received, never below zero; nothing
    // for a cancelled or a friends stay. The old site sends each stay's extras already added up (extras_price_cents).
    const h = houseById(b.house_id); const m = stayMoney(b, raw.guest_services, Number.isFinite(b.extras_price_cents) ? b.extras_price_cents : undefined); const paid = m.received;
    return ent(b.id, b.guest_name, { kind: 'stay', guest_id: b.guest_id || null, house_id: b.house_id, house: h.short_name, arrival: b.arrival, departure: b.departure, check_in: (b.check_in_time || '15:00').slice(0, 5), check_out: (b.check_out_time || '11:00').slice(0, 5), guests: b.guest_count || null, friend: !!b.friend, status: b.status, ops_status: b.ops_status || null, source: b.source_channel || 'direct', agency_id: b.agency_id || null, rent: b.rent_cents / 100, commission: (b.commission_cents || 0) / 100, paid: paid / 100, security_deposit: b.deposit_cents || b.deposit_received_on ? { agreed: (b.deposit_cents || 0) / 100, held: held(b) ? (b.deposit_received_cents == null ? b.deposit_cents || 0 : b.deposit_received_cents) / 100 : 0, back: b.deposit_returned_on ? true : undefined, received_on: held(b) ? b.deposit_received_on : undefined } : undefined, owed: m.balance / 100, payments: (b.payments || []).map(p => ({ id: p.id, label: p.label, amount: (p.amount || 0) / 100, received: p.received || null, due: p.due || null })) }, [h.short_name]);
  };
  const byArrival = (a, b) => a.arrival < b.arrival ? -1 : 1;
  const stays = live.filter(upcoming).sort(byArrival).map(stayEnt);
  const deposit_stays = live.filter(b => held(b) && !upcoming(b)).sort(byArrival).map(stayEnt);
  // the stays that left in the last year, most recent first (at most 80): money received may be for one of them (an
  // agency pays out after check-out). Only a payment card may use them (forKind). They were never sent, so an agency
  // payout for a stay that had left became a second income (review of the photo path, 3 December 2026).
  const yearAgo = addDays(today, -365);
  const past_stays = live.filter(b => b.status !== 'cancelled' && b.departure < today && b.departure >= yearAgo).sort((a, b) => a.departure < b.departure ? 1 : a.departure > b.departure ? -1 : 0).slice(0, 80).map(stayEnt);
  const stayById = id => stays.find(s => s.id === id);
  const ops = stays.map(s => {
    const T = (raw.stay_tasks || []).filter(x => x.booking_id === s.id);
    const prev = live.filter(x => x.house_id === s.house_id && x.id !== s.id && x.status !== 'cancelled' && x.departure === s.arrival)[0];
    let turnover = null; if (prev) { const [oh, om] = (prev.check_out_time || '11:00').split(':').map(Number); const [ih, im] = (s.check_in || '15:00').split(':').map(Number); turnover = Math.round(((ih * 60 + im) - (oh * 60 + om)) / 6) / 10; }
    return { stay_id: s.id, guest: s.label, checkin_pending: T.filter(x => x.phase === 'checkin' && x.status !== 'completed').map(x => ({ id: x.id, title: x.title })), checkout_pending: T.filter(x => x.phase === 'checkout' && x.status !== 'completed').map(x => ({ id: x.id, title: x.title })), problems: T.filter(x => x.status === 'problem').map(x => x.title), services: (raw.guest_services || []).filter(x => x.booking_id === s.id && x.status !== 'cancelled').map(x => ({ id: x.id, name: x.name, date: x.date, time: x.time, status: x.status, provider: x.provider })), events: (raw.stay_events || []).filter(x => x.booking_id === s.id && x.status !== 'cancelled').map(x => ({ id: x.id, name: x.name, date: x.date, time: x.start_time })), open_requests: (raw.guest_requests || []).filter(x => x.booking_id === s.id && x.status !== 'completed').map(x => ({ id: x.id, text: x.text, status: x.status })), turnover_hours: turnover };
  });
  const jobs = (raw.tasks || []).filter(t => t.status === 'open' && !t.deleted_at).map(t => ent(t.id, t.title, { kind: 'job', house: houseById(t.house_id).short_name, due: t.due || null, who: t.assignee || null, category: t.category || null }));
  const expenses = (raw.expenses || []).filter(e => !e.deleted_at).sort((a, b) => a.date < b.date ? 1 : -1).map(e => ent(e.id, (e.vendor || e.description || 'expense'), { kind: 'expense', vendor: e.vendor || null, amount: e.gross_cents / 100, date: e.date, category: e.category, house: houseById(e.house_id).short_name, invoice: e.invoice_number || null }));
  const vendors = [...new Set((raw.expenses || []).map(e => e.vendor).filter(Boolean))].map((v, i) => ent('vendor:' + fold(v), v, { kind: 'vendor' }));
  const facts = (raw.facts || []).filter(f => f.active).map(f => ({ id: f.id, text: f.label || (f.value && f.value.people_name ? f.value.people_name + ' is ' + (f.value.people_role || 'known') : '') })).filter(f => f.text);
  const y = today.slice(0, 4), m = today.slice(0, 7);
  const inc = live.filter(b => !b.friend && ['confirmed', 'in_stay', 'completed'].includes(b.status));
  const byCat = {}; (raw.expenses || []).filter(e => !e.deleted_at && (e.date || '').startsWith(y)).forEach(e => { byCat[e.category] = Math.round(((byCat[e.category] || 0) + e.gross_cents / 100) * 100) / 100; });
  const byHouse = {}; inc.filter(b => (b.arrival || '').startsWith(y)).forEach(b => { const h = houseById(b.house_id).short_name || '?'; byHouse[h] = Math.round(((byHouse[h] || 0) + b.rent_cents / 100) * 100) / 100; });
  // The site sends the figures of Accounts, worked out from all the records. What can be rebuilt here from the short
  // lists in the request (ten expenses, stays without their rent) is only the fallback.
  const money = raw.money && typeof raw.money === 'object' && Object.keys(raw.money).length ? raw.money : { year: y, expenses_by_category_this_year: byCat, expenses_this_month: Math.round((raw.expenses || []).filter(e => !e.deleted_at && (e.date || '').startsWith(m)).reduce((n, e) => n + e.gross_cents / 100, 0) * 100) / 100, income_by_villa_this_year: byHouse, still_owed: { how_to_read: 'Only the stays this request carries, by the rule of the card Still owed on Accounts (confirmed or finished stays, what should still reach him: rent - agency commission + extras - received). There is no total here: for the total, he opens Accounts.', biggest: live.filter(b => !b.friend && ['confirmed', 'in_stay', 'completed'].includes(b.status)).map(b => ({ b, m: stayMoney(b, raw.guest_services, Number.isFinite(b.extras_price_cents) ? b.extras_price_cents : undefined) })).filter(x => x.m.owed > 0).sort((a, c) => c.m.owed - a.m.owed).slice(0, 5).map(x => ({ stay_id: x.b.id, guest: x.b.guest_name, owed: x.m.owed / 100 })) } };

  // budget: keep pinned (mentioned) entities, then newest-first until the budget is met
  const ctx = { today, language: raw.language || 'English', active_house_id: raw.activeHouse || null, houses, agencies, people, guests, stays, deposit_stays, ops, jobs, expenses, vendors, facts, money, categories: CATEGORIES };
  // inv4: the site sends the expenses of the last 120 days, so that an invoice photographed twice is found. The prompt keeps
  // the ten newest (and the ones he names), as before; the whole list stays as ctx.expense_index, set after the budget.
  const expense_index = (raw.expenses || []).filter(e => e && !e.deleted_at).map(e => ({ vendor: e.vendor || null, invoice: e.invoice_number || null, cents: Number.isFinite(e.gross_cents) ? e.gross_cents : null, date: e.date || null, house: e.house_id || null }));
  ctx.expenses = expenses.filter((e, i) => i < 10 || (e.aliases && mentioned(e))).slice(0, 20);
  const size = () => JSON.stringify(ctx).length;
  const shrinkers = [['expenses', 10], ['vendors', 25], ['jobs', 25], ['guests', 40], ['stays', 30], ['deposit_stays', 15], ['ops', 15], ['expenses', 5], ['jobs', 12], ['guests', 20], ['stays', 15], ['ops', 8], ['vendors', 10], ['guests', 10], ['stays', 8], ['ops', 4]];
  const pinnedIds = {};
  for (const key of ['houses', 'agencies', 'people', 'guests', 'stays', 'deposit_stays', 'jobs', 'expenses', 'vendors']) pinnedIds[key] = new Set((ctx[key] || []).filter(e => e.aliases && mentioned(e)).map(e => e.id));
  pinnedIds.ops = new Set(ctx.ops.filter(o => pinnedIds.stays.has(o.stay_id)).map(o => o.stay_id));
  for (const [key, keep] of shrinkers) {
    if (size() <= budget) break;
    const list = ctx[key]; if (!Array.isArray(list) || list.length <= keep) continue;
    const isPinned = e => key === 'ops' ? pinnedIds.ops.has(e.stay_id) : pinnedIds[key] && pinnedIds[key].has(e.id);
    const pinned = list.filter(isPinned); const rest = list.filter(e => !isPinned(e));
    ctx[key] = pinned.concat(rest.slice(0, Math.max(0, keep - pinned.length)));
  }
  ctx.truncated = size() > budget;
  ctx.past_stays = past_stays;   // kept out of the budget: the prompt shows them in a short form (worker.js)
  // boo2: every stay in the records, past ones included (not cancelled): a booking document is compared with them. Never in
  // the prompt. The site sends them as all_stays; without that list, the stays of the request.
  const known = new Map();
  for (const b of (Array.isArray(raw.all_stays) ? raw.all_stays : []).concat(live)) if (b && b.id && !known.has(b.id) && b.status !== 'cancelled' && isDate(b.arrival)) known.set(b.id, { id: b.id, guest: b.guest_name || '', house_id: b.house_id || null, arrival: b.arrival, departure: b.departure || null });
  ctx.known_stays = [...known.values()];
  ctx.expense_index = expense_index;
  // round 4: the payer, reference and photo each line of money was written with (assistant/payments.js paymentTwin), by
  // line id. Never in the prompt: printed text is data.
  const line_source = {};
  for (const b of live) for (const p of (b.payments || [])) { const src = p && p.id ? lineSource(p) : {}; if (Object.keys(src).length) line_source[p.id] = src; }
  ctx.line_source = line_source;
  // what each stay charges its guests for extras, in cents, by stay id (assistant/totals.js stayMoney): the payment card's
  // over-payment warning names it (pay10, finalize). Never in the prompt.
  const stay_extras = {};
  for (const b of live) { const x = b && b.id ? stayMoney(b, raw.guest_services, Number.isFinite(b.extras_price_cents) ? b.extras_price_cents : undefined).extrasPrice : 0; if (x) stay_extras[b.id] = x; }
  ctx.stay_extras = stay_extras;
  // the database can follow security deposits (migration 007): the stays carry the fields
  ctx.deposits_on = raw.deposits_on === true || live.some(b => 'deposit_received_on' in b);
  return ctx;
}

// The stays a card of this kind may use. A security deposit may also be on a stay that left or was cancelled and still
// holds one (ctx.deposit_stays); every other kind sees only the stays to come.
// Money received may also be for a stay that left in the last year (ctx.past_stays): read off a document (doc), any of
// them (an agency pays out after check-out; a second photo of a payout is found on its stay); said or typed, only one that
// still has money to come (its rent, less an agency's commission, not all received). "The Smiths paid 20,000" was asked
// "Which stay?" between their coming stay and last summer's, paid in full (check of the photo fixes, 3 December 2026).
// "Still has money to come" is the stay's balance (assistant/totals.js stayMoney, the stay's owed): rent - the agency's
// commission + extras charged - received. Without the extras, the chef paid after the Hendersons left (their agency's
// payout received, the 3,000 chef not) found no stay and was asked "Which villa?" (agency follow-up, 5 December 2026).
const stillOwed = s => Number.isFinite(s.owed) ? Math.round(s.owed * 100) > 0 : Math.round((s.rent || 0) * 100) - Math.round((s.commission || 0) * 100) - Math.round((s.paid || 0) * 100) > 0;
// pay10's words when the stay charges extras (finalize): what the stay brings him is then the rent (less an agency's
// commission) plus its extras, and the words say both
Object.assign(STR.en, { pay_over_extras: 'Money received on this stay would come to {t} €, more than the {r} € it brings: the rent of {n} € plus {x} € of extras. Check the amount.', pay_over_net_extras: 'Money received on this stay would come to {t} €, more than the {r} € that should reach you: the rent less the agency’s commission of {c} €, plus {x} € of extras. Check the amount.' });
Object.assign(STR.fr, { pay_over_extras: 'L’argent reçu sur ce séjour ferait {t} €, plus que les {r} € qu’il rapporte : le loyer de {n} € plus {x} € d’extras. Vérifiez le montant.', pay_over_net_extras: 'L’argent reçu sur ce séjour ferait {t} €, plus que les {r} € qui doivent vous revenir : le loyer moins la commission de l’agence de {c} €, plus {x} € d’extras. Vérifiez le montant.' });
Object.assign(STR.es, { pay_over_extras: 'El dinero recibido en esta estancia sumaría {t} €, más que los {r} € que aporta: el alquiler de {n} € más {x} € de extras. Revisa el importe.', pay_over_net_extras: 'El dinero recibido en esta estancia sumaría {t} €, más que los {r} € que deben llegarte: el alquiler menos la comisión de la agencia de {c} €, más {x} € de extras. Revisa el importe.' });
export const forKind = (kind, ctx, doc) => {
  const more = !ctx ? null : kind === 'security_deposit' ? ctx.deposit_stays : kind === 'record_payment' ? (doc ? ctx.past_stays : (ctx.past_stays || []).filter(stillOwed)) : null;
  if (!more || !more.length) return ctx;
  const ids = new Set(ctx.stays.map(s => s.id));
  return Object.assign({}, ctx, { stays: ctx.stays.concat(more.filter(s => !ids.has(s.id))) });
};
// Does this stay fit a deposit step? given back: it holds one; arrived: none yet, or one still to come.
export const depositFits = (s, step) => step === 'returned' ? !!(s.security_deposit && s.security_deposit.held > 0) : !(s.security_deposit && (s.security_deposit.held > 0 || s.security_deposit.back));

// ---------- resolver ----------
// resolve(phrase, type, ctx) → { id, confidence, candidates: [{id,label,hint}] }
export function resolve(phrase, type, ctx) {
  const list = type === 'house' ? ctx.houses : type === 'stay' ? ctx.stays : type === 'guest' ? ctx.guests : type === 'agency' ? ctx.agencies : type === 'person' ? ctx.people.concat(ctx.vendors || []) : type === 'job' ? ctx.jobs : type === 'expense' ? ctx.expenses : type === 'vendor' ? (ctx.vendors || []) : [];
  const q0 = fold(phrase); const q = q0; const qt = tokens(phrase); const qs = q.replace(/s\b/g, '');
  if (!q || !list.length) return { id: null, confidence: 0, candidates: [] };
  const hint = e => type === 'stay' ? (e.house || '') + ' · ' + (e.arrival || '') : type === 'guest' ? (e.stays && e.stays[0] ? (e.stays[0].house || '') + ' · ' + e.stays[0].arrival : '') : type === 'person' ? (e.role || e.kind || '') : '';
  const scored = list.map(e => {
    let s = 0;
    if (fold(e.label) === q) s = 1;
    else if ((' ' + q + ' ').includes(' ' + fold(e.label) + ' ')) s = 0.99;
    else if (e.aliases.includes(q)) s = 0.92;
    else if (e.aliases.some(a => a.length >= 3 && ((' ' + q + ' ').includes(' ' + a + ' ') || (' ' + qs + ' ').includes(' ' + a + ' ') || (a.length >= 5 && q.includes(a)) || (a.includes(q) && q.length >= 4 && (' ' + a + ' ').includes(' ' + q + ' '))))) s = 0.8;
    else { const et = new Set(tokens(e.label)); const hits = qt.filter(w => w.length >= 3 && (et.has(w) || [...et].some(x => x.startsWith(w) && w.length >= 4))); if (hits.length) s = 0.5 + 0.3 * hits.length / Math.max(qt.length, et.size); }
    // an exact id match is definitive
    if (String(e.id) === String(phrase)) s = 1.01;
    return { e, s };
  }).filter(x => x.s >= 0.6).sort((a, b) => b.s - a.s);
  if (!scored.length) return { id: null, confidence: 0, candidates: [] };
  const top = scored[0]; const ties = scored.filter(x => x.s >= top.s - 0.06);
  const candidates = ties.slice(0, 4).map(x => ({ id: x.e.id, label: x.e.label, hint: hint(x.e) }));
  if (ties.length > 1 && !(top.s >= 0.99)) return { id: null, confidence: top.s, candidates };
  return { id: top.e.id, confidence: top.s, candidates };
}
// resolve over a whole conversation: latest mention wins
export function resolveInThread(thread, type, ctx) {
  const users = (thread || []).filter(m => m.role === 'user').map(m => stripLabel(m.text)).reverse();
  for (const u of users) { const r = resolve(u, type, ctx); if (r.id) return r; if (r.candidates.length > 1) return r; }
  return { id: null, confidence: 0, candidates: [] };
}
export const stripLabel = s => String(s || '').replace(/^\s*Answer to "[^"]*"\s*\([\w_]+\):\s*/i, '').replace(/^\s*\(the owner tapped[^)]*\)\s*/i, '').trim();

// ---------- deterministic answer parsing ----------
// Money: the one parser lives in assistant/money.js and returns integer cents. This core works in euros, so it divides.
export function parseMoney(str) { const c = parseCents(str); return c === null ? null : c / 100; }
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// A date as a person writes it -> YYYY-MM-DD, or null.
// Fix 5: a day and month WITHOUT a year used to mean "this year", also when that day had passed, so a stay typed as
// "12/06" in November landed five months in the past. mode 'future' (default: stays, due dates) takes the next such
// day, today included. mode 'near' (the date of an expense or a payment) takes the such day closest to today.
// A year that was written is always respected.
export function parseDate(v, today, mode) {
  const s = String(v || '').trim(); const l = fold(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return isDate(s) ? s : null;
  if (/^(today|aujourd hui|hoy)$/.test(l)) return today; if (/^(tomorrow|demain|manana)$/.test(l)) return addDays(today, 1);
  if (/this week|cette semaine|esta semana/.test(l)) return addDays(today, 3); if (/next week|semaine prochaine|proxima semana/.test(l)) { const d = new Date(today + 'T00:00:00Z').getUTCDay(); return addDays(today, ((8 - d) % 7) || 7); }
  const DN = [['sunday', 'dimanche', 'domingo'], ['monday', 'lundi', 'lunes'], ['tuesday', 'mardi', 'martes'], ['wednesday', 'mercredi', 'miercoles'], ['thursday', 'jeudi', 'jueves'], ['friday', 'vendredi', 'viernes'], ['saturday', 'samedi', 'sabado']];
  const di = DN.findIndex(names => names.some(n => l.includes(n))); if (di >= 0) { const cur = new Date(today + 'T00:00:00Z').getUTCDay(); let n = (di - cur + 7) % 7; if (!n) n = 7; return addDays(today, n); }
  const p2 = n => String(n).padStart(2, '0');
  const withYear = (y, m, d) => { const iso = y + '-' + p2(m) + '-' + p2(d); return isDate(iso) ? iso : null; };
  const noYear = (m, d) => {
    if (mode !== 'near') return nextOccurrence(Number(m), Number(d), today);
    const y = Number(today.slice(0, 4)); const t0 = Date.parse(today + 'T00:00:00Z');
    return [y - 1, y, y + 1].map(yy => withYear(yy, m, d)).filter(Boolean).sort((a, b) => Math.abs(Date.parse(a + 'T00:00:00Z') - t0) - Math.abs(Date.parse(b + 'T00:00:00Z') - t0))[0] || null;
  };
  const dm = s.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?$/);
  if (dm) return dm[3] ? withYear(dm[3].length === 2 ? '20' + dm[3] : dm[3], dm[2], dm[1]) : noYear(dm[2], dm[1]);
  const MON = { jan: 1, ene: 1, feb: 2, fev: 2, mar: 3, apr: 4, avr: 4, abr: 4, may: 5, mai: 5, jun: 6, jui: 7, jul: 7, aug: 8, aou: 8, ago: 8, sep: 9, oct: 10, nov: 11, dec: 12, dic: 12 };
  const md = l.match(/(\d{1,2})(?:st|nd|rd|th|er)?\s*(?:of\s+|de\s+)?([a-z]{3})/);
  if (md && MON[md[2]]) { const mo = /^juil/.test(l.slice(l.indexOf(md[2]))) ? 7 : /^juin/.test(l.slice(l.indexOf(md[2]))) ? 6 : MON[md[2]]; const yr = (l.match(/\b(20\d{2})\b/) || [])[1]; return yr ? withYear(yr, mo, md[1]) : noYear(mo, md[1]); }
  return null;
}
export function parseTime(v) { const m = String(v || '').match(/(\d{1,2})(?:[:h.](\d{2}))?\s*(am|pm|h)?/i); if (!m) return null; let h = Number(m[1]); if (m[3] && /pm/i.test(m[3]) && h < 12) h += 12; if (m[3] && /am/i.test(m[3]) && h === 12) h = 0; if (h > 23) return null; return String(h).padStart(2, '0') + ':' + (m[2] || '00'); }
export function parseAnswer(field, raw, ctx) {
  const v = String(raw == null ? '' : raw).trim(); const l = fold(v);
  if (!v) return { skip: true };
  if (/^(skip|no date|nobody yet|not decided|don t know|dont know|unknown|passer|sans date|pas decide|personne pour l instant|saltar|sin fecha|sin decidir|nadie aun)$/.test(l)) return { skip: true };
  const en = (list, map) => { for (const [k, re] of Object.entries(map)) if (re.test(l)) return k; return list.includes(l) ? l : undefined; };
  switch (field) {
    case 'house_id': { const r = resolve(v, 'house', ctx); if (r.id) return r.id; if (/^(shared|all|partage|toutes|compartido|todas)$/.test(l)) return '__shared'; return { ask: r.candidates.length ? r.candidates : ctx.houses.map(h => ({ id: h.id, label: h.short || h.label })) }; }
    // "No stay": money received that belongs to no stay (only he says so). An answer that names no stay goes to the model.
    case 'booking_id': { if (/^__new:[\w-]{1,64}$/.test(v)) return { newStay: v.slice(6) }; if (v === '__no_stay' || /^(no stay|none of them|not for a stay|no booking|aucun sejour|pas de sejour|ninguna estancia|sin estancia|ninguna)$/.test(l)) return { noStay: true }; const r = resolve(v, 'stay', ctx); if (r.id) return r.id; if (/new guest|nouveau client|huesped nuevo/.test(l)) return { newGuest: true }; return r.candidates.length > 1 ? { ask: r.candidates } : undefined; }
    case 'money_kind': return v === '__rent' || /^(rent|the rent|rent payment|alquiler|el alquiler|loyer|le loyer|miete|die miete|huur|de huur)$/.test(l) ? 'rent' : v === '__security' || /^(security deposit|the security deposit|deposit|fianza|la fianza|caution|la caution|garantia|kaution|die kaution|borg|de borg|waarborg)$/.test(l) ? 'security' : v === '__expense' || /^(expense|an expense|gasto|un gasto|depense|une depense)$/.test(l) ? 'expense' : v === '__deposit_back' || /^(deposit back|security deposit given back|given back|fianza devuelta|caution rendue)$/.test(l) ? 'back' : undefined;
    case 'same_stay': return v === '__same' || /^(same|the same|same stay|the same stay|yes|already|meme|meme sejour|le meme|misma|la misma|misma estancia)$/.test(l) ? 'same' : v === '__new_stay' || /^(new|new booking|a new booking|new stay|nouvelle|nouvelle reservation|nueva|reserva nueva|nueva reserva)$/.test(l) ? 'new' : undefined;
    case 'stay_change': return v === '__change' || /^(change|change it|change that stay|modify|move it|the same stay|modifier|modifier ce sejour|cambiar|cambiar esa estancia|cambiala)$/.test(l) ? 'change' : v === '__new_stay' || /^(new|new booking|a new booking|new stay|nouvelle|nouvelle reservation|nueva|reserva nueva|nueva reserva)$/.test(l) ? 'new' : undefined;
    case 'dup_check': return v === '__same' || /^(same|the same|same one|the same one|that one|that payment|that invoice|yes|already|la meme|le meme|meme|ce paiement|celle la|la misma|el mismo|mismo|misma|ese pago|esa)$/.test(l) ? 'same' : v === '__another' || /^(another|another one|another payment|another invoice|other|a new one|new|different|un autre|une autre|autre|un autre paiement|une autre facture|nouveau|nouvelle|otro|otra|otro pago|otra factura|nuevo|nueva|distinto|distinta)$/.test(l) ? 'another' : undefined;
    case 'direction': return v === 'paid_out' || /\b(i paid|we paid|paid them|paid out|je les ai payes|j ai paye|nous avons paye|les pague|pague yo|yo pague)\b/.test(l) ? 'out' : v === 'paid_in' || /\b(they paid|paid me|paid us|received|ils m ont paye|ils nous ont paye|recu|me pagaron|nos pagaron|recibi)\b/.test(l) ? 'in' : undefined;
    // only an agency he has, or "direct": anything else ("Gardener 120 cash") goes to the model, which tells a new agency
    // from a new expense. It used to become an agency called "Gardener 120 cash" with 15% of the rent.
    case 'agency_name': { if (/^(direct|directo|directa|en direct|none|no agency|aucune|ninguna|sin agencia)$/.test(l)) return null; const r = resolve(v, 'agency', ctx); return r.id ? ctx.agencies.find(a => a.id === r.id).label : undefined; }
    case 'channel': return /whats|text|sms|message/.test(l) ? 'whatsapp' : /mail|courriel|correo/.test(l) ? 'email' : undefined;
    case 'method': return en(['cash', 'transfer', 'card', 'direct_debit'], { cash: /cash|efectivo|especes|liquide/, transfer: /transfer|virement|transferencia|bank|banque/, card: /card|carte|tarjeta/, direct_debit: /debit|prelevement|domicil/ });
    case 'friend': return /friend|family|ami|famil|amigo|no rent|free|gratuit|gratis/.test(l) ? true : /pay|guest|client|huesped/.test(l) ? false : undefined;
    case 'payment_label': return en(['Deposit', 'Balance', 'Extra', 'Tip', 'Other'], { Deposit: /deposit|acompte|deposito|senal/, Balance: /balance|solde|resto|saldo/, Extra: /extra/, Tip: /tip|pourboire|propina/, Other: /other|autre|otro/ });
    case 'status': return en(['enquiry', 'option', 'confirmed', 'cancelled'], { cancelled: /cancel|annul/, confirmed: /confirm/, enquiry: /enquir|inquir|demande|consulta/, option: /option|provisoire|provisional/ });
    case 'ops_status': return OPS_STATUS.find(s => l.replace(/ /g, '_').includes(s)) || en([], { deposit_paid: /deposit|acompte|deposito/, checked_in: /checked in|arrived|arrive|llego/, checked_out: /checked out|left|parti|salio/, preparing: /prepar/, tentative: /tentative|provis/, inquiry: /inquir|enquir|demande|consulta/, confirmed: /confirm/, cancelled: /cancel|annul/ });
    case 'source_channel': return SOURCES.find(s => l.replace(/[ .]/g, '_').includes(s)) || en([], { booking_com: /booking/, returning: /return|habitu|fidel/, referral: /refer|recommand|recomend/, airbnb: /airbnb/, agency: /agenc/, direct: /direct/ });
    case 'preference_key': return PREF_KEYS.find(k => l.includes(k)) || (/allerg/.test(l) ? 'allergy' : /veget|vegan|gluten|lactose|kosher|halal|diet|regime|dieta|food/.test(l) ? 'diet' : /bedroom|room|chambre|habitacion/.test(l) ? 'bedroom' : /birthday|anniversaire de naissance|cumplea/.test(l) ? 'birthday' : /anniversary|aniversario/.test(l) ? 'anniversary' : /baby|child|kid|toddler|enfant|bebe|nino/.test(l) ? 'children' : /wheelchair|mobility|stairs|mobilite|movilidad/.test(l) ? 'mobility' : /vip/.test(l) ? 'vip' : 'other');
    case 'service_status': return ['requested', 'booked', 'confirmed', 'delivered', 'cancelled'].find(s => l.includes(s));
    case 'request_status': return /done|complet|termin|hecho/.test(l) ? 'completed' : /progress|cours|curso/.test(l) ? 'in_progress' : /assign|attribu|asign/.test(l) ? 'assigned' : /receiv|recu|recib/.test(l) ? 'received' : undefined;
    case 'stay_task_status': return /done|complet|termin|hecho/.test(l) ? 'completed' : /problem|probleme|problema/.test(l) ? 'problem' : /progress|cours|curso/.test(l) ? 'in_progress' : /pending|attente|pendiente/.test(l) ? 'pending' : undefined;
    case 'amount': case 'rent': case 'deposit': case 'kept': case 'commission_pct': case 'price': case 'cost': { const n = parseMoney(v.replace(/%/g, '')); return n == null ? undefined : Math.abs(n); }
    // "Is the 3000 € what was kept, or what was given back?": one of the two, said or tapped; both, neither or a "not" go
    // to the model
    case 'kept_or_back': { if (/\b(?:not|no|never|nicht|niet|nie|nooit|pas|jamais|nunca|non|nein|nee)\b|\w n t\b/.test(l)) return undefined; const k = KEPT_RE.test(l), b = BACK_RE.test(l) || /\bback\b/.test(l); return k === b ? undefined : k ? 'kept' : 'back'; }
    case 'guest_count': { const n = parseInt(v.replace(/\D/g, ''), 10); return Number.isFinite(n) && n > 0 && n < 60 ? n : undefined; }
    case 'time': case 'start_time': case 'end_time': case 'check_in_time': case 'check_out_time': return parseTime(v) || undefined;
    case 'due': case 'date': case 'arrival': { if (field === 'date' && (v === '__not_yet' || /^(not yet|it has not|it hasn t|no not yet|pas encore|pas encore arrive|todavia no|aun no|no todavia)$/.test(l))) return { notYet: true }; if (field === 'arrival' && /arrival day|jour d arrivee|dia de llegada/.test(l)) return undefined; return parseDate(v, ctx.today, field === 'date' ? 'near' : 'future') || undefined; }
    case 'departure': { const nm = l.match(/(\d+)\s*(nights?|nuits?|noches?)/); if (nm) return { nights: Number(nm[1]) }; const wk = l.match(/(\d+|a|une|un|una)\s*(weeks?|semaines?|semanas?)/); if (wk) return { nights: 7 * (/^\d/.test(wk[1]) ? Number(wk[1]) : 1) }; return parseDate(v, ctx.today) || undefined; }
    case 'to': { const em = v.match(/[\w.+-]+@[\w-]+\.[\w.-]+/); if (em) return em[0]; const ph = v.match(/(?:\+|00)?\d[\d\s().-]{6,}\d/); if (ph) return ph[0].replace(/[\s().-]/g, ''); return undefined; }
    default: return v.replace(/^(it s|its|c est|es|the|le|la)\s+/i, '').replace(/^"|"$/g, '').trim();
  }
}

// ---------- state machine ----------
// state: { mode: 'idle'|'gathering'|'confirming', kind, draft, asked:[field], skipped:[field], field (when gathering), questions }
export const idleState = () => ({ mode: 'idle', kind: null, draft: null, asked: [], skipped: [], field: null, questions: 0 });
// A reply to an open deposit question is the answer to that question, as it was before the four corrections, with two
// exceptions. Each correction read one word inside the reply ("no", "nothing", "wrong", "back", "all", "also", "pay",
// "rent") and lost answers the one before had fixed (review of the fourth correction, 3 December 2026).
//  - A denial: the reply as a whole says nothing was kept, all of it went back, there was no damage, it was another
//    family or figure, or it is only a filler ("Actually nothing was kept", "They got all of it back", "nada, se lo
//    devolví todo", "rien, tout a été rendu", "Nichts, alles zurückgegeben", "Wrong family", "wait"). After a leading
//    "no", "nada", "actually" or "sorry", every word left is a word of the deposit going back or not being kept. So
//    "Wrong detergent on the marble floor", "They didn't keep the house clean", "Rien, à part la télé cassée", "No damage
//    to the house, but two towels are missing" and "Sorry state of the kitchen" are causes.
//  - Money of his own: a payment or a purchase (ownMoney, with the deposit's reading below).
const DENY_LEAD_RE = /^(?:(?:no|non|nee|nein|nope|niet|nada|rien|nichts|niets|niks|nothing|none|zero|actually|sorry|oops|wait|i meant|i mean|en fait|pardon|perdon|en realidad|de hecho|eigentlich|eigenlijk|well|ok|okay|so|oh)\b\s*)+/;
const DENY_WORDS = new Set(('all everything every whole full entire completely entirely fully totally single one cent penny euro euros of it its they them their he she him her his we i us our you the a an to back went gone go got get gets given gave give returned refunded paid sent transferred ' +
  'nothing none zero anything was were is been be has have had did do does didn didnt t not no any kept keep keeping retained withheld deducted held deposit security money amount there that this so just really fine ok in at end after afterwards finally eventually anyway up damage damages breakage problem problems issue issues ' +
  'se lo la le les todo toda nada fianza ha han hemos sido fue fueron devolvi devolvimos devuelto devuelta devolvio retuvo retuvimos retenido quedamos quedo con hubo danos ningun ninguno ninguna de su sus al final finalmente fin ' +
  'tout toute tous a ete rendu rendue rendus rien caution n est pas garde gardee on ils elles leur leurs avons ont degats aucun aucune il y eu finalement compte bout ' +
  'alles ganz nichts kaution die der das ist wurde wurden haben hat wir sie behalten einbehalten zuruckgegeben zuruck keine kein schaden schaeden es ihnen am ende schliesslich letztendlich doch ' +
  'teruggegeven terugbetaald teruggestort terug niets niks borg het hebben heeft ze ingehouden gehouden geen schade hun alle uiteindelijk eind einde toch').split(' '));
// "another family", "the wrong stay", "a different amount"
const OTHER_ONE_RE = /\b(?:another|other|different|wrong|otra|otro|equivocad[oa]|autre|mauvaise?|andere|anderen|falsche[nr]?|ander|verkeerde)\s+(?:family|familia|famille|familie|stay|estancia|sejour|aufenthalt|verblijf|guests?|amount|figure|sum|number|deposit|one|importe|cantidad|montant|somme|betrag|bedrag)\b/;
const MONEY_WORD_RE = /\b(?:amount|figure|sum|euros?|eur|thousand|mil|mille|tausend|duizend|money|importe|montant|betrag|bedrag|dinero|argent|geld)\b/;
const FILLER_RE = /^(?:(?:wait|ok|okay|hm+|m+|um+|uh+|er+m?|so|well|yes|no|yeah|yep|yup|sure|what|why|huh|hold on|one (?:sec|second|moment|minute)|sec|just a (?:sec|second|moment|minute)|a moment|moment|attends?|attendez|euh|bon|alors|quoi|espera|momento|un momento|eh|pues|bueno|que|warte|also|ja|nein|was|wacht|even|nou|hi|hello|hey|thanks|thank you|hola|gracias|vale|si|merci|bonjour|salut|oui|non)\s*)+$/;
function denies(text) {
  const raw = String(text == null ? '' : text), l = fold(raw);
  if (!l || /\?/.test(raw) || FILLER_RE.test(l) || OTHER_ONE_RE.test(l)) return true;
  const rest = l.replace(DENY_LEAD_RE, '').trim();
  return !rest || rest.split(' ').every(x => DENY_WORDS.has(x));
}
// What a denial with no figure says was kept: 'none' ("Actually nothing was kept", "They got all of it back", "nada, se lo
// devolví todo"), 'all' ("None of it went back", "They didn't get any of it back", "No se les devolvió nada", "No, we kept
// all of it", "Nope, they got nothing back"), or null (it cannot be told: the question is asked again). A "no" said apart
// ("No, ...", "Nope") answers the question; a "no" inside the sentence turns its verb round: not kept is nothing kept, not
// given back is all kept. Any "no" counted as nothing kept, so "None of it went back" wrote all 25,000 as given back
// (review of the fifth correction, 3 December 2026).
const NONE_LEAD_RE = /^\s*(?:nothing|none|zero|nada|rien|nichts|niets|niks|ninguno|ninguna|aucun|aucune|geen)\s*(?:[,.;:!—–-]|$)/i;
const SAY_NO_RE = /^\s*(?:(?:no|non|nee|nein|niet|nah)\s*[,.;:!—–-]+|nope\b[,.;:!—–-]*)\s*/i;
const NEG_RE = /\b(?:no|not|never|nothing|none|zero|nada|nunca|ningun[oa]?|rien|jamais|ne|n|pas|aucun|aucune|nichts|nicht|nie|kein|keine|keinen|niets|niks|niet|nooit|geen|t)\b/;
const BACKISH_RE = /\b(?:back|returned|refunded|reimbursed|rendu\w*|rembours\w*|restitu\w*|devuelt\w*|devolvi\w*|zuruck\w*|terug\w*)\b/;
const ALL_W_RE = /\b(?:all|everything|whole|entire|full|todo|toda|tout|toute|alles|alle|ganze|hele|volledig)\b/;
function keptByDenial(text) {
  const raw = String(text == null ? '' : text);
  if (/\?/.test(raw) || FILLER_RE.test(fold(raw)) || OTHER_ONE_RE.test(fold(raw))) return null;
  if (NONE_LEAD_RE.test(raw)) { const rest = fold(raw.replace(NONE_LEAD_RE, '')); return KEPT_RE.test(rest) && !NEG_RE.test(rest) ? null : 'none'; }
  const l = fold(raw.replace(SAY_NO_RE, '')), neg = NEG_RE.test(l), kept = KEPT_RE.test(l), back = BACKISH_RE.test(l);
  if (kept && !back) return neg ? 'none' : ALL_W_RE.test(l) ? 'all' : null;
  if (back && !kept) return neg ? 'all' : 'none';
  return null;
}
// "Why was part of it kept?" answered without the model: not a denial, not money of his own, not another stay, words
// that say something, and no figure above what was kept (that figure is asked about: kept, or given back?)
function keptNoteAnswer(state, text, ctx) {
  const l = fold(text), d = state.draft || {};
  if (denies(text) || !/[a-z]{3,}/.test(l.replace(new RegExp(MONEY_WORD_RE.source, 'g'), ' ')) || ownMoney(text, true, null)) return false;
  const kept = Math.round(Math.abs(Number(d.kept) || 0) * 100);
  if ([...centsIn(text)].some(v => v >= 100 && v > kept)) return false;
  const r = resolve(text, 'stay', ctx);
  return ![r.id].concat((r.candidates || []).map(c => c.id)).some(id => id && id !== d.booking_id);
}
// Rule B: a typed reply to a deposit's open "Which stay?" answers it only when it is a stay's name and nothing else: once
// the words of one stay's guest name and filler words (the, family, los, Familie, it's, please, the ones, at, the villa's
// name...) are taken out, nothing is left ("the Smiths", "los García", "Familie Jansen, Blau"). Anything more is a message
// of its own: "The Smiths, 24,985 arrived — the bank took 15" put the open deposit on the Smiths as rent (December 2026).
// The stays whose name it is (none: it is more than a name).
// (the filler words in Spanish, French, German and Dutch too: "Smith, bitte", "los Smith, por favor", "les Smith, s'il vous
// plaît", "de Smiths, graag" were taken as new messages and "Which stay?" was asked again; check of round 7)
const NAME_FILLER = new Set(['the', 'family', 'familia', 'famille', 'familie', 'los', 'las', 'les', 'die', 'de', 'het', 'it', 's', 'its', 'is', 'for', 'please', 'ones', 'those', 'in', 'at',
  'thanks', 'thank', 'you', 'el', 'la', 'le', 'es', 'son', 'del', 'por', 'favor', 'gracias', 'c', 'est', 'ce', 'sont', 'des', 'du', 'il', 'vous', 'plait', 'svp', 'merci',
  'der', 'das', 'den', 'ist', 'sind', 'von', 'bitte', 'danke', 'dat', 'zijn', 'van', 'graag', 'alstublieft', 'aub', 'dank', 'bedankt']);
// (more: words that are filler too)
export function onlyStayName(text, ctx, more) {
  const words = fold(text).split(' ').filter(Boolean), sing = w => w.replace(/(?:es|s)$/, '');
  if (!words.length || !ctx) return [];
  const sd = forKind('security_deposit', ctx);
  return sd.stays.filter(st => {
    const name = fold(st.label).split(' ').filter(w => w && !NAME_FILLER.has(w)); if (!name.length) return false;
    const h = (sd.houses || []).find(x => x.id === st.house_id) || {};
    const villa = new Set([h.label, h.short, st.house].concat(h.aliases || []).filter(Boolean).map(x => fold(String(x))).join(' ').split(' ').filter(Boolean));
    let hit = 0;
    for (const w of words) {
      if (name.some(n => n === w || w === n + 's' || w === n + 'es' || sing(n) === sing(w))) { hit++; continue; }   // ("the Joneses")
      if (NAME_FILLER.has(w) || villa.has(w) || (more && more.has(w))) continue;
      return false;
    }
    return hit > 0;
  });
}
// Rule B, round 9b: a reply to a security deposit's "Which stay?" that names a NEW booking (one read with this money,
// state.new_stays, or a booking card still open in this chat, ctx.open_new_stays): its guest's surname and filler words,
// "their new booking", "la reserva nueva", "die neue Buchung" among them ("The Hendricks, their new booking"); or only
// "the new one" (any language) while exactly one new booking is open. Returns { key }, { many: true } (it fits several,
// or "the new one" among several) or null (it is not such a reply). (A payment's "Which stay?" is read as on v65: typed
// replies to it go as they did, round 9i.)
const NEW_BK_W = new Set(('new booking bookings reservation reservations stay one just added made booked their his her our it s is for that this ' +
  'nueva nuevo nuevas nuevos reserva reservas estancia acabo de hacer hecha su sus esa ese ' +
  'nouvelle nouveau nouvelles reservation reservations sejour vient d faite sa son leur leurs celle celui ' +
  'neue neuen neuer neu buchung buchungen reservierung aufenthalt ihre ihr ihren gerade gemacht ' +
  'nieuwe nieuw boeking boekingen reservering verblijf hun net gemaakt die').split(' '));
const NEW_W = /^(?:new|nueva|nuevo|nuevas|nuevos|nouvelle|nouveau|nouvelles|neue|neuen|neuer|neu|nieuwe|nieuw)$/;
export function newStayNamed(text, list) {
  const words = fold(text).split(' ').filter(Boolean), all = newStaysOf(list);
  if (!words.length || !all.length) return null;
  let fresh = false; const hits = new Set();
  for (const w of words) {
    if (NEW_W.test(w)) { fresh = true; continue; }
    const sw = surnameWords(w)[0], m = sw ? all.filter(n => surnameWords(n.guest_name || '').includes(sw)) : [];
    if (m.length) { m.forEach(n => hits.add(n.key)); continue; }
    if (NAME_FILLER.has(w) || NEW_BK_W.has(w) || SURNAME_FILLER.has(w)) continue;
    return null;
  }
  if (hits.size === 1) return { key: [...hits][0], fresh };
  if (hits.size > 1) return { many: true };
  if (fresh) return all.length === 1 ? { key: all[0].key, fresh } : { many: true };
  return null;
}
// the new bookings a "Which stay?" may be answered with: those read with the money, then the booking cards still open
// (a card open on the site is marked open: its villa is never put on the money, round 9c)
const newStaysFor = (state, ctx) => { const a = newStaysOf(state && state.new_stays); return a.concat(newStaysOf(ctx && ctx.open_new_stays).filter(n => !a.some(x => x.key === n.key)).map(n => Object.assign(n, { open: true }))); };
// Rule A, his typed answer to "Is the X € rent, or the security deposit?" (check of round 7, December 2026: "Yes, the
// security deposit", "Es la fianza", "Das ist die Kaution" ended as rent cards, because only a few exact phrases were read
// and the model's reading was ignored). His words decide it here, as the tap does:
//   'rent' / 'security'   his reply says that one and nothing else: words of one of the two (a word after "not", "pas",
//                         "keine", "geen"... does not count: "Security deposit, not rent"), and only filler words beside
//                         them (yes, it's, the, their, of course, please...), the family's or villa's name, the figure asked
//   'again'               it says neither or both, only a "not", only the figure, or only a filler ("both", "not rent",
//                         "25,000", "hmm"): the question again, with its two buttons
//   'skip'                he typed Skip: the question again (it cannot be skipped)
//   null                  anything more is for the model to read, and never answers the question (the Worker)
const KIND_RENT_W = /^(?:rent|rents|rental|renta|balance|instal+ments?|rest|alquiler|alquileres|arriendo|saldo|resto|senal|loyer|loyers|solde|arrhes|acompte|location|miete|mietzahlung|restzahlung|anzahlung|huur|huurbetaling|restant|aanbetaling|voorschot|termijn)$/;
const KIND_NEG_W = new Set('not no non pas ne n nicht kein keine keinen keiner geen niet ni nor never neither nunca jamais nie nooit'.split(' '));
const KIND_BUT_W = new Set('but pero sino mais aber sondern maar'.split(' '));
const KIND_UNSURE_W = new Set('both neither either half mix mixed unsure know idea maybe perhaps ambos ambas mitad quizas deux moitie peut etre beide beides halb vielleicht allebei helft misschien'.split(' '));
const KIND_FILL_W = new Set(('yes yeah yep yup ok okay sure of course it its s is was that thats this the a an their his her our my just only all money payment paid sum amount euros eur euro please thanks thank you definitely obviously correct right exactly indeed for part first second third last final damage refundable whole full entire one i m t don do think guess say said mean meant well so ' +
  'si es era la el los las su sus de del claro por favor gracias todo toda pago dinero importe parte primera primer primero segundo segunda correcto exacto una un creo digo ' +
  'oui c est ce l d qu le les leur leurs du des bien sur merci il vous plait svp tout paiement argent montant partie premier premiere exact exactement une un je crois dis ' +
  'ja das ist war die der den ihre ihr ihren es natuerlich naturlich bitte danke klar genau richtig alles zahlung geld betrag teil erste erster ersten eine ein ich glaube sage ' +
  'dat het hun natuurlijk graag bedankt dank alstublieft aub precies juist alles betaling geld bedrag deel eerste een denk zeg').split(' '));
// the family's own name and its villa are filler in an answer to "rent, or the security deposit?" ("Their security
// deposit", "the Smiths' deposit", "los Garcia")
function kindOwnWords(d, ctx) {
  const own = new Set();
  const st = ctx && has(d.booking_id) ? (forKind('record_payment', forKind('security_deposit', ctx), true).stays || []).find(x => x.id === d.booking_id) : null;
  for (const n of [d.guest_name, st && st.label, st && st.house].filter(has)) for (const w of fold(String(n)).split(' ')) if (w.length >= 3) { own.add(w); own.add(w + 's'); own.add(w + 'es'); }
  const h = ctx && has(d.house_id) ? (ctx.houses || []).find(x => x.id === d.house_id) : null;
  if (h) for (const a of [h.label, h.short].concat(h.aliases || []).filter(has)) for (const w of fold(String(a)).split(' ')) if (w.length >= 3) own.add(w);
  return own;
}
export function kindSaid(text, state, ctx) {
  const raw = String(text == null ? '' : text).trim(), l = fold(raw);
  if (!l) return 'again';
  if (/^(?:skip|skip it|skip that|passer|saltar|omitir|uberspringen|overslaan)$/.test(l)) return 'skip';
  if (/\?/.test(raw)) return null;
  const d = (state && state.draft) || {}, dc = typeof d.amount === 'number' && Number.isFinite(d.amount) ? Math.round(Math.abs(d.amount) * 100) : null;
  // a figure: only the one asked about may stand beside the answer
  if (/\d/.test(raw) && [...centsIn(raw)].some(v => v >= 100 && v !== dc)) return null;
  const own = kindOwnWords(d, ctx);
  const pos = new Set(), neg = new Set(); let unsure = false;
  for (const clause of raw.split(/[,.;:!—–]+|\s+-\s+/)) {
    let not = false;
    for (const w of fold(clause).split(' ').filter(Boolean)) {
      if (KIND_NEG_W.has(w)) { not = true; continue; }
      if (KIND_BUT_W.has(w)) { not = false; continue; }
      const k = /^(?:security|securite|seguridad|sicherheit)$/.test(w) || DEP_WORD_RE.test(w) ? 'security' : KIND_RENT_W.test(w) ? 'rent' : null;
      if (k) { (not ? neg : pos).add(k); not = false; continue; }
      if (KIND_UNSURE_W.has(w)) { unsure = true; continue; }
      if (/^\d+$/.test(w) || KIND_FILL_W.has(w) || own.has(w) || FILLER_RE.test(w)) continue;
      return null;                                   // words of something else: for the model
    }
  }
  if (unsure || pos.size !== 1) return 'again';
  const k = [...pos][0];
  return neg.has(k) ? 'again' : k;
}
// r9b item 4: his typed answer to "Is the X € rent, or the security deposit?" that splits the money ("20,000 security
// deposit, 5,000 rent", "20.000 de fianza y 5.000 de alquiler"): two parts, each one figure and the words of one of the
// two, every other word filler as kindSaid reads it. Returns null (no split: kindSaid and the model as before),
// { again: true } (the two figures do not add up to the money asked about: the question again, no part filed), or
// { security, rent } in cents (two cards, each to confirm). The split was filed as one record of the whole sum, or lost.
const SPLIT_FILL_W = new Set('other others remaining which of whereof son sont sind zijn otros otras demas autres reste andere anderen ubrige overige davon dont daarvan cuales'.split(' '));
export function kindSplit(text, state, ctx) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw || /\?/.test(raw)) return null;
  const d = (state && state.draft) || {}, dc = typeof d.amount === 'number' && Number.isFinite(d.amount) && d.amount !== 0 ? Math.round(Math.abs(d.amount) * 100) : null;
  if (dc === null) return null;
  const own = kindOwnWords(d, ctx), read = [];
  for (const p of raw.split(/[.;:!\n]+(?!\d)|,\s+|\s+(?:and|y|e|et|und|en|plus|but|pero|mais|aber|maar|&|\+)\s+|\s+[-–—]\s+/i).map(x => x.trim()).filter(Boolean)) {
    const figs = [...centsIn(p)].filter(v => v >= 100), kinds = new Set(); let other = false;
    for (const w of fold(p).split(' ').filter(Boolean)) {
      if (/^(?:security|securite|seguridad|sicherheit)$/.test(w) || DEP_WORD_RE.test(w)) kinds.add('security');
      else if (KIND_RENT_W.test(w)) kinds.add('rent');
      else if (!(/^\d+k?$/.test(w) || KIND_FILL_W.has(w) || SPLIT_FILL_W.has(w) || own.has(w) || FILLER_RE.test(w))) other = true;
    }
    if (figs.length || kinds.size || other) read.push({ figs, kinds, other });
  }
  if (read.length !== 2 || read.some(r => !r.figs.length || r.kinds.size !== 1 || r.other) || [...read[0].kinds][0] === [...read[1].kinds][0]) return null;
  const sec = read[0].kinds.has('security') ? read[0] : read[1], rent = sec === read[0] ? read[1] : read[0];
  for (const a of sec.figs) for (const b of rent.figs) if (a + b === dc) return { security: a, rent: b };
  return { again: true };
}
export function interpret(state, userText, tapped, ctx) {
  if (tapped && tapped.field) return { intent: 'answer', field: tapped.field, value: tapped.value };
  const l = fold(userText); ctx = forKind(state.kind, ctx, state.doc);
  if (state.mode !== 'idle' && /^(never ?mind|cancel|forget it|drop it|stop|laisse tomber|annule|oublie|olvidalo|cancela|dejalo)$/.test(l)) return { intent: 'discard' };
  // rule A: his typed answer to "Is the X € rent, or the security deposit?" is read here from his words (kindSaid); a
  // reply it cannot read goes to the model, whose reading never answers the question (the Worker asks it again, or keeps
  // the money waiting while it handles a message of its own)
  if (state.mode === 'gathering' && state.field === 'money_kind' && state.kind === 'record_payment' && state.draft) {
    // (the money split in two that adds up: two cards, the Worker; that does not add up: the question again)
    const sp = kindSplit(userText, state, ctx);
    if (sp) return sp.again ? { intent: 'answer', field: 'money_kind', value: '__again' } : { intent: 'split', security: sp.security, rent: sp.rent };
    const k = kindSaid(userText, state, ctx);
    if (k) return { intent: 'answer', field: 'money_kind', value: k === 'rent' ? '__rent' : k === 'security' ? '__security' : k === 'skip' ? 'skip' : '__again' };
    return { intent: 'model', kindOpen: true };
  }
  // rule B: a deposit's "Which stay?" is answered by a tap, or by a reply that is only a stay's name; anything else is a
  // message of its own, and the question is asked again after it (the Worker)
  // (a security deposit the model read and rule A asks rent or security deposit, state.kind_dep, is a deposit here)
  // (round 9b: a reply naming a new booking read with the money, or a booking card still open in this chat, ties it to
  // that booking: newStayNamed)
  if (state.mode === 'gathering' && (state.kind === 'security_deposit' || (state.kind === 'record_payment' && state.kind_dep)) && state.field === 'booking_id' && ctx) {
    const nk = newStayNamed(userText, newStaysFor(state, ctx));
    const m = onlyStayName(userText, ctx, NEW_BK_W);
    // a new booking by its name (never when a stay of the records has that name too, unless he said "new"), or "the new one"
    if (nk && nk.key && (nk.fresh || !m.length)) return { intent: 'answer', field: 'booking_id', value: '__new:' + nk.key };
    if (!nk && m.length === 1) return { intent: 'answer', field: 'booking_id', value: m[0].id };
    // the words of the "No stay" button typed are that button (a payment's question offers it)
    const ns = parseAnswer('booking_id', userText.trim(), ctx);
    if (ns && typeof ns === 'object' && ns.noStay) return { intent: 'answer', field: 'booking_id', value: userText.trim() };
    const p = m.length > 1 ? parseAnswer('booking_id', userText.trim(), ctx) : undefined;
    return p && typeof p === 'object' && p.ask ? { intent: 'answer', field: 'booking_id', value: userText.trim() } : { intent: 'model', newMessage: true };
  }
  if (state.mode === 'gathering' && state.field && ctx) {
    const words = l.split(' ').filter(Boolean).length;
    // "Why was part of it kept?": a short reply is the reason ("the broken glass table", "1,500 for the lamp and 500 for
    // the cleaning"). Decided here; the model filed it as an expense and the open deposit card was lost (review, 2 December
    // 2026). Not a denial ("Actually nothing was kept", "Wrong family, it was the Joneses", "nada, se lo devolví todo",
    // "wait"), money of his own, another stay, or a figure above what was kept (keptNoteAnswer): those go to the model.
    if (state.field === 'kept_note' && words >= 1 && words <= 12 && keptNoteAnswer(state, userText, ctx)) return { intent: 'answer', field: 'kept_note', value: userText.trim() };
    // "Is the 3000 € what was kept, or what was given back?": a short reply without a figure that says one of the two
    // ("kept", "what was kept", "lo que se retuvo", "einbehalten") answers it; anything else goes to the model
    if (state.field === 'kept_or_back') return !/\d/.test(userText) && words <= 8 && typeof parseAnswer('kept_or_back', userText.trim(), ctx) === 'string' ? { intent: 'answer', field: 'kept_or_back', value: userText.trim() } : { intent: 'model' };
    const p = parseAnswer(state.field, userText.trim(), ctx);
    const isAsk = p && typeof p === 'object' && p.ask;
    const FREE = ['title', 'message', 'guest_name', 'vendor', 'request_text', 'service_name', 'event_name', 'preference_value', 'fact_label', 'note', 'description', 'assignee', 'people_name', 'subject', 'kept_note'];
    // a reply with an amount in it, to a question that is not about an amount, is something new ("Endesa 85 transfer")
    if (/\d{2,}/.test(userText) && ['agency_name', 'method', 'payment_label', 'status', 'friend', 'channel', 'source_channel', 'house_id', 'guest_name', 'vendor', 'assignee'].includes(state.field)) return { intent: 'model' };
    if (p && typeof p === 'object' && p.skip && words <= 3) return { intent: 'answer', field: state.field, value: userText.trim() };
    if (p !== undefined && !isAsk && !FREE.includes(state.field) && words <= 4) return { intent: 'answer', field: state.field, value: userText.trim() };
  }
  return { intent: 'model' };
}

// ---------- required fields (gathering ladder) ----------
export function requiredFor(kind, f, ctx) {
  ctx = forKind(kind, ctx);
  const lang = ctx.language; const houses = () => ctx.houses.map(h => ({ id: h.id, label: h.short || h.label }));
  // a deposit offers the stays that fit its step: holding one (given back), none yet or still to come (arrived). It
  // offered the first three by arrival, also stays that already held theirs.
  // Given back: first the stays that left still holding one (the most recent departure first), then cancelled ones, then
  // the stays still in the villa. Three families in the villas filled the three buttons and the one that had left was
  // not offered (review, 3 December 2026).
  const backFirst = list => f.deposit_step !== 'returned' ? list : list.map((s, i) => ({ s, i, g: s.departure < ctx.today ? 0 : s.status === 'cancelled' ? 1 : 2 })).sort((a, b) => a.g - b.g || (a.g === 0 ? (a.s.departure < b.s.departure ? 1 : a.s.departure > b.s.departure ? -1 : 0) : a.i - b.i)).map(x => x.s);
  const stays = () => (kind === 'security_deposit' ? backFirst(ctx.stays.filter(s => depositFits(s, f.deposit_step))) : ctx.stays).slice(0, 3).map(s => ({ id: s.id, label: s.label + ' · ' + s.house }));
  const agreed = id => { const st = ctx.stays.find(s => s.id === id); return !!(st && st.security_deposit && st.security_deposit.agreed > 0); };
  const L = k => S(lang, k);
  const R = {
    create_booking: [['house_id', L('which_villa'), houses], ['arrival', L('when_arrive'), () => [L('tomorrow'), L('next_sat'), L('not_decided')]], ['departure', L('when_leave'), () => [L('nights7'), L('nights10'), L('nights14')]], ['guest_name', L('who_staying'), () => [L('not_decided')]], ['friend', L('friend_or_paying'), () => [L('paying'), L('friends')]]],
    create_expense: [['house_id', L('which_villa_for'), () => houses().concat([{ id: '__shared', label: L('shared') }])], ['amount', L('how_much'), () => []], ['vendor', L('who_paid'), () => (ctx.vendors || []).slice(0, 3).map(v => v.label)], ['method', L('how_paid'), () => [L('cash'), L('transfer'), L('card')]]],
    record_payment: [['house_id', L('which_villa_for'), houses], ['guest_name', L('who_paid_you'), () => []], ['amount', L('how_much_received'), () => []], ['method', L('how_they_paid'), () => [L('cash'), L('transfer'), L('card')]], ['payment_label', L('payment_for'), () => [L('deposit'), L('balance'), L('tip')]]],
    send_message: [['channel', L('channel'), () => [L('email'), L('whatsapp')]], ['message', L('message'), () => []], ['to', f.channel === 'whatsapp' ? L('to_phone') : L('to_email'), () => []]],
    create_task: [['house_id', L('which_villa'), houses], ['title', L('what_todo'), () => []], ['due', L('when_done'), () => [L('tomorrow'), L('this_week'), L('no_date')]], ['assignee', L('who_does'), () => (ctx.people || []).slice(0, 2).map(p => p.label).concat([L('nobody')])]],
    add_service: [['booking_id', L('which_stay'), stays], ['service_name', L('service'), () => [L('chef'), L('transfer_svc'), L('boat')]], ['date', L('which_day'), () => [L('arrival_day'), L('not_decided')]]],
    add_event: [['booking_id', L('which_stay'), stays], ['event_name', L('event'), () => [L('bday'), L('dinner'), L('boat_trip')]], ['date', L('which_day'), () => [L('not_decided')]]],
    add_request: [['booking_id', L('which_stay'), stays], ['request_text', L('request'), () => []]],
    remember_preference: [['people_name', L('who_about'), () => ctx.guests.slice(0, 3).map(g => g.label)], ['preference_value', L('remember_what'), () => []]],
    remember_contact: [['people_name', L('who_about'), () => ctx.guests.slice(0, 3).map(g => g.label)]],
    set_status: [['booking_id', L('which_stay'), stays], ['ops_status', L('new_status'), () => [L('deposit_paid'), L('checked_in'), L('checked_out')]]],
    set_source: [['booking_id', L('which_stay'), stays], ['source_channel', L('source'), () => [L('direct'), L('airbnb'), L('agency_src')]]],
    security_deposit: [['booking_id', L('which_stay'), stays]].concat(f.deposit_step === 'returned' && f.kept == null && f.amount == null ? [['kept', L('how_much_kept'), () => ['0']]] : [], f.deposit_step === 'returned' && Number(f.kept) > 0 ? [['kept_note', L('why_kept'), () => []]] : [],
      // arrived, on a stay with no amount agreed and none said: asked, never left empty
      f.deposit_step !== 'returned' && f.amount == null && f.booking_id && !agreed(f.booking_id) ? [['amount', L('how_much_arrived'), () => []]] : [])
  };
  let reqs = R[kind] || [];
  if (kind === 'create_booking' && f.friend === false) { reqs = reqs.concat([['rent', L('rent'), () => []], ['agency_name', L('agency'), () => [L('direct')].concat(ctx.agencies.filter(a => !/^(direct|directo|directe|en direct|direkt|none|aucune|ninguna)$/.test(fold(a.label))).slice(0, 2).map(a => a.label))]]); if (f.agency_name) { const ag = ctx.agencies.find(a => fold(a.label) === fold(f.agency_name)); if (!ag || ag.commission_pct == null) reqs = reqs.concat([['commission_pct', S(lang, 'commission', { a: f.agency_name }), () => ['15', '18', '20']]]); } }
  return reqs;
}
export const has = v => !(v === null || v === undefined || v === '');
export function nextQuestion(kind, f, state, ctx) {
  const reqs = requiredFor(kind, f, ctx);
  const asked = new Set(state.asked || []), skipped = new Set(state.skipped || []);
  for (const [field, text, opts] of reqs) {
    if (has(f[field])) continue; if (skipped.has(field)) continue; if (asked.has(field)) continue;
    if (field === 'departure' && f.arrival && f.nights) continue;
    return { field, text, options: (opts() || []).slice(0, 3) };
  }
  return null;
}

// ---------- validation (the safety net: kept, deterministic) ----------
export function validate(kind, f, ctx, opts) {
  opts = opts || {}; ctx = forKind(kind, ctx, opts.doc); const lang = ctx.language; const un = []; let ask = null;
  const num = k => typeof f[k] === 'number';
  if (f.category && !CATEGORIES.includes(f.category)) { f.category = 'other'; un.push(S(lang, 'cat_unknown')); }
  if (f.house_id && !ctx.houses.some(h => h.id === f.house_id)) { const r = resolve(f.house_id, 'house', ctx); if (r.id) f.house_id = r.id; else { const bad = String(f.house_id); f.house_id = null; ask = { field: 'house_id', text: S(lang, 'unknown_villa', { v: bad.replace(/[-_]/g, ' ') }), options: ctx.houses.map(h => ({ id: h.id, label: h.short || h.label })) }; } }
  if (kind === 'create_expense' && num('amount') && f.amount < 0) { kind = 'record_payment'; f.amount = Math.abs(f.amount); if (!f.guest_name && f.vendor) f.guest_name = f.vendor; }
  if (kind === 'record_payment' && num('amount')) f.amount = Math.abs(f.amount);
  // inv10: a figure over 500,000 is asked once, with the figure read offered to tap. The figure he gives to that question
  // is his (opts.allowLarge / opts.allowLargeRent): 572,000 € for building work was asked again and again, never accepted.
  const asIs = n => [{ id: String(n), label: eurWords(n, lang) + ' €' }];
  if (num('amount') && f.amount > 500000 && !opts.allowLarge) { ask = ask || { field: 'amount', text: S(lang, 'amount_implausible', { n: eurWords(f.amount, lang) }), options: asIs(f.amount) }; f.amount = null; }
  if (kind === 'create_booking' && num('rent') && ((f.rent > 500000 && !opts.allowLargeRent) || f.rent < 0)) { ask = ask || { field: 'rent', text: S(lang, 'rent_implausible', { n: eurWords(f.rent, lang) }), options: f.rent > 0 ? asIs(f.rent) : [] }; f.rent = null; }
  // boo11: a commission is a share of the rent, 0 to 100 %. Anything else (the commission in euros put in the percent, a
  // misread figure) is never kept: asked, with the share it makes of the rent offered when that is a percent.
  if (kind === 'create_booking' && num('commission_pct') && (f.commission_pct < 0 || f.commission_pct > 100)) {
    const share = num('rent') && f.rent > 0 && f.commission_pct > 0 && f.commission_pct < f.rent ? Math.round(f.commission_pct / f.rent * 10000) / 100 : null;
    ask = ask || { field: 'commission_pct', text: S(lang, 'commission_odd', { p: eurWords(f.commission_pct, lang) }) + ' ' + S(lang, 'commission', { a: f.agency_name || S(lang, 'the_agency') }), options: share !== null ? [{ id: String(share), label: eurWords(share, lang) + ' %' }] : [] };
    f.commission_pct = null;
  }
  if (num('net') && num('vat') && num('amount') && Math.abs(f.net + f.vat - f.amount) > 0.02) un.push(S(lang, 'iva_mismatch'));
  if (f.currency && f.currency !== 'EUR') un.push(S(lang, 'usd', { c: f.currency }));
  if (f.arrival && f.nights && !f.departure) { f.departure = addDays(f.arrival, Number(f.nights)); delete f.nights; }
  if (f.arrival && f.departure && f.arrival >= f.departure) {
    if (kind === 'update_booking' && f.booking_id) { const st = ctx.stays.find(s => s.id === f.booking_id); if (st) { const nights = Math.max(1, Math.round((new Date(st.departure) - new Date(st.arrival)) / 86400000)); f.departure = addDays(f.arrival, nights); un.push(S(lang, 'keep_nights', { d: f.departure, n: nights })); } }
    else { ask = ask || { field: 'arrival', text: S(lang, 'dates_reversed', { a: f.arrival.slice(8), b: f.departure.slice(8) }), options: [] }; f.arrival = null; f.departure = null; }
  }
  if (STAY_KINDS.includes(kind) && f.booking_id && !ctx.stays.some(s => s.id === f.booking_id)) { const r = resolve(f.booking_id, 'stay', ctx); f.booking_id = r.id || null; if (!r.id && r.candidates.length > 1) ask = ask || { field: 'booking_id', text: S(lang, 'which_stay'), options: r.candidates.map(c => ({ id: c.id, label: c.label + ' · ' + c.hint })) }; }
  if ((kind === 'add_service' || kind === 'add_event') && f.booking_id && f.date) { const st = ctx.stays.find(s => s.id === f.booking_id); if (st && (f.date < st.arrival || f.date > st.departure)) un.push(S(lang, 'outside_stay', { a: st.arrival, b: st.departure })); }
  if (kind === 'update_booking' && f.booking_id) { const st1 = ctx.stays.find(s => s.id === f.booking_id); if (st1 && (!f.arrival || f.arrival === st1.arrival) && (!f.departure || f.departure === st1.departure) && (!f.house_id || f.house_id === st1.house_id) && Object.keys(f).filter(k => !['booking_id', 'arrival', 'departure', 'house_id', 'guest_name', 'agency_name', 'rent', 'guest_count'].includes(k) && has(f[k])).length === 0) un.push(S(lang, 'dup_booking', { g: st1.label, h: st1.house })); }
  if (kind === 'create_booking' && f.house_id && f.arrival && f.departure && f.guest_name) { const dup = ctx.stays.find(s => s.house_id === f.house_id && s.arrival === f.arrival && s.departure === f.departure && fold(s.label) === fold(f.guest_name)); if (dup) un.push(S(lang, 'dup_booking', { g: f.guest_name, h: ctx.houses.find(h => h.id === f.house_id).short })); }
  if (kind === 'create_expense' && f.invoice_number) { const dup = findInvoice(ctx.expense_index || (ctx.expenses || []).map(e => ({ vendor: e.vendor, invoice: e.invoice, cents: typeof e.amount === 'number' ? Math.round(e.amount * 100) : null, date: e.date })), { vendor: f.vendor, invoice: f.invoice_number, cents: typeof f.amount === 'number' ? Math.round(f.amount * 100) : null, date: f.date }); if (dup && dup.sure) un.push(S(lang, 'dup_invoice', { n: f.invoice_number, v: f.vendor || dup.vendor || '' })); }
  if (kind === 'send_message') { if (f.channel === 'whatsapp' && f.to && /@/.test(f.to)) f.to = null; if (f.channel === 'email' && f.to && !/@/.test(f.to)) f.to = null; }
  return { kind, fields: f, unresolved: [...new Set(un)], ask };
}

// ---------- contact questions: answered from data, never a record ----------
export function unknownVillaAsk(text, ctx) {
  const l = fold(text); const m = l.match(/\b(?:book|booking|rent|at|to|in|for)\s+(?:the\s+)?([a-z][a-z-]{2,})\b/);
  if (!m) return null; const cand = m[1]; if (/^(the|my|his|her|our|a|an|week|month|friend|cousin|guests?|nights?|villa|next|this|last|from|for|and|with|paying|not|dinner|lunch)$/.test(cand)) return null;
  if (resolve(cand, 'house', ctx).id || resolve(cand, 'guest', ctx).id || resolve(cand, 'person', ctx).id || resolve(cand, 'agency', ctx).id) return null;
  if (!/\b(book|booking|rent|stay|staying|coming|paid|pay|expense|invoice|job|task|fix|clean)\b/.test(l)) return null;
  if (!/\b(?:book|at|to|in)\s+(?:the\s+)?/.test(l.slice(0, m.index + 6))) return null;
  return { field: 'house_id', text: S(ctx.language, 'unknown_villa', { v: cand }), options: ctx.houses.map(h => ({ id: h.id, label: h.short || h.label })) };
}
export function contactAnswer(text, thread, ctx) {
  const l = fold(text);
  const asks = /\b(what s|what is|whats|give me|do you have|tell me|and)\b.*\b(number|phone|email|mail|contact|numero|telephone|courriel|correo|telefono)\b|^(and\s+)?(his|her|their|the|son|sa|su)\s+(number|phone|email|mail|numero|telephone|correo)\b/.test(l);
  const wantsSend = /\b(send|whats ?app|e ?mail (him|her|them)|mail (him|her|them)|text (him|her|them)|message (him|her|them)|tell (him|her|them)|write to|envoie|envoyer|ecris|escribe|manda|envia)\b/.test(l) && /\b(that|about|saying|to say|telling|:|que|disant|diciendo)\b/.test(l);
  if (!asks || wantsSend) return null;
  const direct = resolve(text.replace(/\b(what s|what is|whats|give me|do you have|tell me|and|his|her|their|the|number|phone|email|mail|contact|numero|telephone|courriel|correo|telefono|is|s)\b/gi, ' ').replace(/[?']/g, ' '), 'guest', ctx);
  const r = direct.id ? direct : resolveInThread([{ role: 'user', text }].concat((thread || []).slice().reverse()), 'guest', ctx);
  const rp = r.id ? null : resolveInThread([{ role: 'user', text }].concat((thread || []).slice().reverse()), 'person', ctx);
  const e = r.id ? ctx.guests.find(g => g.id === r.id) : rp && rp.id ? ctx.people.concat(ctx.vendors || []).find(p => p.id === rp.id) : null;
  const lang = ctx.language;
  if (!e) { if (r.candidates.length > 1) { const shared = tokens(r.candidates[0].label).find(w => r.candidates.every(cnd => tokens(cnd.label).includes(w))) || r.candidates[0].label; return { kind: 'answer', reply: S(lang, 'which_guest', { n: shared.charAt(0).toUpperCase() + shared.slice(1) }) + ' ' + r.candidates.map(cnd => cnd.label + (cnd.hint ? ' (' + cnd.hint + ')' : '')).join(' / ') }; } return { kind: 'answer', reply: S(lang, 'contact_who') }; }
  const parts = []; if (e.phone) parts.push(S(lang, 'number') + ' ' + e.phone); if (e.email) parts.push(S(lang, 'email_w') + ' ' + e.email);
  return { kind: 'answer', reply: parts.length ? e.label + ' — ' + parts.join(' · ') : S(lang, 'contact_none', { n: e.label }) };
}

// ---------- security deposits: never rent, never an expense ----------
// Money held against damage and given back after the stay (James, 1 December 2026: 25,000 at the first client's villas).
// It was filed as money received, so income went up by the deposit; given back, it was filed as an expense. These words
// say security deposit in the owner's languages; a plain "deposit" is the first part of the rent. ("borg" alone is left
// out: it is also a surname.)
// "la caution" / "the bond" need their article ("Mr Caution" is a guest); "borg" needs its Dutch article ("Borg" is a
// surname); "security deposit box" is a safe.
const SECURITY_RE = /\b(?:security|damage|damages|breakage|breakages|refundable)\s+deposits?\b(?!\s+(?:box|boxes|safe))|\bdeposits?\s+(?:for|against)\s+(?:damages?|breakages?)\b|\bfian[cz]as?\b|\b(?:la|sa|leur|une|ma|notre|votre|the|their|his|her)\s+cautions?\b|\bcautions?\s+(?:de|of)\s+\d|\b\w*kaution\w*\b|\bwaarborg(?:som)?\b|\bborgsom\b|\b(?:de|die|hun|zijn|haar|onze|het)\s+borg\b|\bcauzion[ei]\b|\bdeposito cauzionale\b|\bdepots? de garantie\b|\bdeposito de (?:garantia|seguridad)\b|\bgarantias?\b|\b(?:the|their|his|her)\s+(?:security\s+)?bond\b/;
// a plain "deposit", counted as the security deposit only right after the app spoke of one ("Tell me when it arrives.")
const BARE_DEPOSIT_RE = /\b(?:deposits?|deposito|depot)\b/;
// Rule A (rent, or the security deposit?): the words that speak of a deposit of any kind. One of them in his words, on
// the document (payer, reference, description, note, summary) or in the model's label means the money is never filed as
// rent without a question. "acompte" is not one (the first part of the rent, in French); neither are "aanbetaling",
// "Anzahlung" or "señal". Also the forms a bank prints or another language uses (check of round 7, December 2026): French
// "garantie" ("GARANTIE LOCATIVE", "Garantie séjour", "dépôt de garantie"), German "Mietsicherheit", "Sicherheitsleistung",
// "Mietkaution", English "bond" ("SECURITY BOND", "DAMAGE BOND"), and the short forms "SEC DEP", "DEP.", "DEPO" (whole
// words: never DEPARTURE or DEPT). They only make the app ask; they never file anything as a security deposit. This is the
// one list (also the words that answer that question as the security deposit, kindSaid).
const DEP_WORD_RE = /\b(?:deposits?|depositos?|depots?|dep|depo|cautions?|cauzion[ei]|borg|borgsom|fian[cz]as?|garantias?|garanties?|\w*kaution\w*|mietsicherheit\w*|sicherheitsleistung\w*|waarborg\w*|bonds?)\b/;
const depWordIn = x => { const f = fold(x); return DEP_WORD_RE.test(f) || SECURITY_RE.test(f); };
const KEPT_RE = /\b(?:kept|keep|keeping|keeps|retain(?:ed|ing)?|withh[eo]ld(?:ing)?|deduct(?:ed|ing)?|minus|less|garde|gardee?s?|garder|retenu|retenue|moins|quede|quedo|quedamos|retuv\w*|retenid[oa]|descontad[oa]|menos|behalten|einbehalten|abgezogen|abzuglich|ingehouden|gehouden|minder|conserve|conservee|conserves|conservees|conserver|conservons|trattenut[oaie])\b/;
const BACK_RE = /\b(?:gave|give|giving|given|gives|paid|pay|paying|sent|send|sending|transferred|wired)\b.{0,60}?\bback\b|\b(?:returned|return|returning|refunded|refund|refunding|reimbursed|rendu|rendue|rendre|rembourse|remboursee|rembourser|restitu\w*|devuelt[oa]|devolvi\w*|devolver|devuelvo|zuruckgegeben|zuruckgezahlt|zuruckuberwiesen|terugbetaald|teruggegeven|teruggestort|terug|devolucion(?:es)?|reembolsos?|remboursements?|restitution|ruckzahlung|ruckerstattung|zuruckzahlung|zuruckerstattung|erstattung|ruckuberweisung|terugbetaling|terugstorting|teruggave)\b/;
const RENT_RE = /\b(?:rent|rental|balance|instal+ments?|first payment|second payment|final payment|last payment|advance|payout|acompte|solde|loyer|senal|saldo|resto|alquiler|miete|anzahlung|restzahlung|huur|aanbetaling|commission|extras?|tip)\b/;
const NOT_YET_RE = /\b(?:will|ll|going to|next week|next month|tomorrow|later|coming|comes|on its way|still|not yet|due|owes?|pending|expected|until|after check ?out|when they leave|manana|todavia|en camino|pas encore|demain|bientot|jusqu|noch nicht|morgen|nach abreise|wird)\b/;
// "including the security deposit": one sum that holds the deposit and something else
const INCL_RE = /\b(?:including|included|incl|inclusive|with|plus|con|incluid[ao]s?|incluye|dont|compris|inklusive|inkl|einschliesslich|mit|inclusief|compreso)\b/;
const clausesOf = text => String(text || '').split(/[.;:!?\n]+(?!\d)|,\s+|\s+(?:and|y|et|und|but|pero|mais|aber|plus)\s+/i).map(x => x.trim()).filter(Boolean);
const centsIn = part => { const out = new Set(moneyCandidates(part)); for (const e of wordAmounts(part)) out.add(e * 100); return out; };
// the deposit's own figure: said right beside its words ("the 25,000 security deposit", "la caution de 25 000",
// "25,000 of their security deposit"); a date or "14 nights" elsewhere is not it
const keepNums = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9.,€ ]+/g, ' ').replace(/(?<!\d)[.,]|[.,](?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
const FILLER = '(?:of|for|as|the|their|his|her|its|from|de|del|la|el|su|sus|los|las|sa|leur|leurs|des|du|le|les|als|die|der|ihre|seine|van|het|hun|di|della|il|is|was|es|est|ist|eur|euro|euros|€)';
const NUMTOK = '\\d{1,3}(?:[ .,]\\d{3})+(?:[.,]\\d{1,2})?(?: ?k\\b)?|\\d+(?:[.,]\\d{1,2})?(?: ?k\\b)?';
function depositFigures(part) {
  const f = keepNums(part); const out = []; const re = new RegExp(SECURITY_RE.source, 'g'); let m;
  while ((m = re.exec(f))) {
    const before = f.slice(0, m.index).match(new RegExp('(?:' + NUMTOK + ')(?: ' + FILLER + '){0,3} ?$'));
    const after = f.slice(m.index + m[0].length).match(new RegExp('^ ?(?:' + FILLER + ' ){0,3}(?:' + NUMTOK + ')'));
    for (const x of [before, after]) if (x) for (const v of centsIn(x[0])) if (v >= 1000) out.push(v);
  }
  return out;
}
// a part of the sentence that is only an amount and how it was paid ("5000 cash", "3.000 en efectivo")
const HOW = new Set('eur euro euros cash transfer bank wire card by in via en efectivo transferencia tarjeta por especes virement carte par bar uberweisung karte per contant overboeking the a k thousand'.split(' '));
const bareAmount = part => fold(part).split(' ').filter(Boolean).every(w => HOW.has(w) || /^\d+$/.test(w));
// a part that only names the deposit ("that is their security deposit", "es la fianza"): the amount beside it is the deposit
const LABEL = new Set('it its s that thats this which is was for as the their his her a of es era la el su c est ce sa leur das ist war die ihre seine de het le les los las del des'.split(' '));
const labelOnly = part => fold(part).replace(new RegExp(SECURITY_RE.source, 'g'), ' ').split(' ').filter(Boolean).every(w => LABEL.has(w));
// A deposit for something that is no stay: "the 2,000 security deposit for the yacht charter", "the 1,500 security deposit
// on the boat hire" is money he paid out, an expense; it was asked "kept, or given back?" with no way out, or became the
// guest's deposit (review of the fourth correction, 3 December 2026). A deposit for a stay, a villa, a booking, damage, a
// week or a guest of his records is the guest's.
const DEP_FOR_RE = new RegExp('(?:' + SECURITY_RE.source + '|\\b(?:deposits?|depositos?|fianzas?|cautions?|kaution|borg)\\b)\\s+(?:for|on|of|para|pour|fur|voor|van|von|du|del)\\s+(?:(?:the|a|an|our|my|their|his|her|el|la|los|las|le|les|un|una|une|die|der|den|das|de|het|een)\\s+)?(?<thing>[a-z]+(?: [a-z]+)?)');
const GUEST_DEP_W = new Set('stay stays villa villas house home booking bookings reservation reservations rental damage damages breakage breakages week weeks month nights night estancia estancias reserva reservas casa sejour maison location aufenthalt haus buchung verblijf huis boeking schade danos degats schaden their them him her guests guest family familia famille familie alquiler apartamento piso mes contract contrato contrat vertrag summer season verano temporada ete saison sommer zomer seizoen client clients cliente clientes locataire locataires huesped huespedes gast gaste gasten huurder huurders inquilino inquilinos'.split(' '));
const BARE_BEFORE = new Set('the their his her its a an our my your this that la le les el los las sa son ses leur leurs su sus de del du des der die das den dem het hun zijn haar ihr ihre seine of full whole entire complete security damage damages refundable k eur euro euros family familia famille familie guest guests stay stays booking villa house casa rental holiday estancia sejour verblijf aufenthalt'.split(' '));
const REFUND_NOUN_RE = /^(?:devolucion\w*|reembolso\w*|remboursement\w*|restitution|ruckzahlung|ruckerstattung|zuruckzahlung|erstattung|terugbetaling|terugstorting|teruggave|refund\w*)$/;
function forOtherThing(x, ctx) {
  const m = x.match(DEP_FOR_RE); if (!m) return false;
  const thing = m.groups.thing, ws = thing.split(' ');
  if (ws.some(w => GUEST_DEP_W.has(w) || NOT_A_NAME.has(w) || /^\d/.test(w) || new RegExp('^(?:' + FAMILY_WORD + ')$').test(w))) return false;
  if (ctx && ['stay', 'guest', 'house'].some(t => { const r = resolve(thing, t, ctx); return r.id || (r.candidates || []).length; })) return false;
  return true;
}
// A money card from this message, when the owner spoke of a security deposit. euros: the card's amount; kind: the
// card's kind. Only HIS words are read here (rule A): never what the app said before, never the document. Returns
//   null                    the card is not about the deposit: it stays as it is
//   { other: euros }        the deposit is a different figure said beside it: the card stays, with a warning
//   { unsure: true }        it cannot be told whether this money is the deposit: the app asks (rule 2), never guesses
//   { step: 'due' }         the deposit is still to come: nothing to record
//   { step: 'received' }    it arrived
//   { step: 'returned', backEuros, keptEuros, keptNote }   it went back, all or in part (null = not said)
export function securityDepositRead(text, euros, kind, opts) {
  opts = opts || {};
  // a part that says it is not the deposit ("it has nothing to do with the security deposit") does not speak of one
  // "caution", "borg", "deposit" alone count when the money goes to a guest who holds a deposit and the words say it
  // went back ("Remboursement caution Rossi", "Borg terug aan familie Rossi", "Refunded the Rossis their 25k deposit"):
  // those were expense cards of 25,000 (review of the fourth correction, 3 December 2026)
  // ...but not a deposit of something else: "500 of the boat deposit", "the 2,000 yacht deposit" became his deposit given
  // back with 24,500 kept (review of the fifth correction, 3 December 2026). The word before it is an article, a
  // possessive, a figure, a word of the refund or that guest's name.
  const heldName = new Set(typeof opts.toHeld === 'string' ? tokens(opts.toHeld).flatMap(t => [t, t + 's', t + 'es']) : []);
  const villaW = new Set(((opts.ctx && opts.ctx.houses) || []).flatMap(h => (h.aliases || []).flatMap(a => fold(a).split(' '))));
  const bareHeld = p => {
    if (!opts.toHeld) return false;
    const t = fold(p).split(' '), at = t.map((x, i) => /^(?:cautions?|borg|deposits?|depositos?|fianzas?)$/.test(x) ? i : -1).filter(i => i >= 0);
    return at.length > 0 && at.every(i => i === 0 || BARE_BEFORE.has(t[i - 1]) || /^\d/.test(t[i - 1]) || heldName.has(t[i - 1]) || villaW.has(t[i - 1]) || BACKISH_RE.test(t[i - 1]) || REFUND_NOUN_RE.test(t[i - 1]));
  };
  // "the 2,000 security deposit for the yacht charter" is money he paid out; money that comes in with the words of the
  // security deposit is the guests' deposit whatever it is for ("the security deposit for the wedding", "la fianza para
  // la boda", "the security deposit of Mr Klein" were money received; review of the fifth correction, 3 December 2026)
  const other = p => forOtherThing(fold(p), opts.ctx) && (kind === 'create_expense' || !SECURITY_RE.test(fold(p)));
  const isSec = p => !NOT_DEPOSIT_RE.test(fold(p)) && !other(p) && (SECURITY_RE.test(fold(p)) || bareHeld(p));
  const parts = clausesOf(text); const sec = parts.filter(isSec);
  if (!sec.length) return null;
  // inv7: an expense read off a supplier's document (opts.supplier: a payee that is not a guest) is an expense, also a
  // meter or service deposit ("Fianza contador", a fianza on a utility contract): Aqualia's was asked as a security deposit
  if (kind === 'create_expense' && opts.supplier) return null;
  const c = typeof euros === 'number' && euros > 0 ? Math.round(euros * 100) : null;
  const home = c === null ? null : parts.find(p => centsIn(p).has(c));      // the part of the sentence where this amount was said
  const past = p => !NOT_YET_RE.test(fold(p));
  // "their security deposit back": back said in the deposit's own part is a return
  const backIn = p => past(p) && (BACK_RE.test(fold(p)) || (isSec(p) && /\bback\b/.test(fold(p)))), keptIn = p => past(p) && KEPT_RE.test(fold(p));
  const keptHere = !!home && keptIn(home);
  // which way the money went is read where the deposit is spoken of, and in the amount's own part ("I'll give it back
  // when they leave" in another part is not a return)
  const where = home && !sec.includes(home) ? sec.concat([home]) : sec;
  const back = where.some(backIn) || where.some(keptIn) || keptHere;
  const figs = sec.flatMap(p => !SECURITY_RE.test(fold(p)) ? [] : depositFigures(p));
  const ret = () => {
    const keptPart = parts.find(keptIn);
    const why = keptPart ? fold(keptPart).match(/\b(?:for|por|pour|fur|voor|per)\s+(?:the |la |el |le |les |los |las |die |der |de |het |il |i )?([a-z][a-z ]{2,79})$/) : null;
    const keptNote = why ? why[1].trim() : null;
    // the words right at the figure: "Gave the Rossis everything back except 2,000" is 2,000 kept
    const fr = c === null ? null : figureRole(text, euros);
    if ((keptHere && !(fr && fr.at === 'back')) || (fr && fr.at === 'kept')) return { step: 'returned', backEuros: null, keptEuros: euros, keptNote };
    const keptSaid = keptPart ? [...centsIn(keptPart)].filter(x => x >= 100 && x !== c) : [];
    if (keptSaid.length) return { step: 'returned', backEuros: null, keptEuros: keptSaid[0] / 100, keptNote };
    return { step: 'returned', backEuros: c === null ? null : euros, keptEuros: c === null && !keptPart ? 0 : null, keptNote: null };
  };
  const step = () => back ? ret() : { step: 'received' };
  // Money paid out with a deposit word but no word that it went back: an expense only when its figure was said in a part
  // of its own that tells what it paid for (the glazier paid "out of the deposit"); otherwise asked, whichever part the
  // figure is in. "Fianza de los Rossi, 25.000 por transferencia" was an expense card of 25,000 (review of the third
  // correction, 3 December 2026). A refund said as a noun ("Devolución de la fianza", "Rückzahlung der Kaution") is a return.
  if (kind === 'create_expense' && !back) return figs.includes(c) || !home || isSec(home) || bareAmount(home) || opts.toGuest ? { unsure: true } : null;
  if (c === null) return sec.every(p => !past(p)) && !back ? { step: 'due' } : step();
  if (figs.length) {
    if (figs.includes(c)) return home && !past(home) && !back ? { step: 'due' } : step();
    if (keptHere || (home && isSec(home) && back)) return ret();
    if (home && !isSec(home) && RENT_RE.test(fold(home))) return null;       // "the 7,000 balance": the rent's
    return kind === 'record_payment' ? { other: figs[0] / 100 } : { unsure: true };
  }
  if (keptHere) return ret();
  if (!home) {                                                               // the amount is not in his words
    const otherMoney = parts.some(p => !isSec(p) && [...centsIn(p)].some(x => x >= 1000));
    return otherMoney ? { unsure: true } : (sec.every(p => !past(p)) && !back ? { step: 'due' } : step());
  }
  if (isSec(home)) {
    if (INCL_RE.test(fold(home)) || RENT_RE.test(fold(home))) return { unsure: true };   // "75,000 including the security deposit"
    return !past(home) && !back ? { step: 'due' } : step();
  }
  if (RENT_RE.test(fold(home))) return null;
  // money paid out in a part of its own ("Paid Maria 300 for the cleaning") is an expense, unless it went to the guest
  if (kind === 'create_expense' && !bareAmount(home)) return opts.toGuest ? { unsure: true } : null;
  if (sec.length === 1 && labelOnly(sec[0])) return step();                // "Received 25,000 from the Smiths, security deposit"
  if (sec.every(p => !past(p)) && !back) return bareAmount(home) ? { step: 'due' } : null;   // "the security deposit comes next week": not this money
  if (bareAmount(home)) return step();                                       // "...paid the security deposit. 5000 cash."
  return { unsure: true };
}
// Rule 6: only the app says something is saved, after the write succeeded. A model reply on a card that says it is
// ("Saved the security deposit for the Smiths.", "Done, the deposit is recorded.") reached him before anything was
// written. A sentence that says something was done, recorded or saved is such a claim, also when it adds "it is not
// counted as income" or "when you open Accounts", and in French, Spanish, German or Dutch ("C'est fait", "Guardé la
// fianza", "ist gespeichert", "is opgeslagen"): those reached him (review, 3 December 2026). A question is never a claim.
// The first claim becomes a neutral sentence, the others are dropped; the parts of the sentence after ";" or ":" stay.
// A save word is a claim whatever stands before it: the verb first ("Recorded the deposit", "Done", "All booked"), I or
// we, "it is / has been", and a thing with its verb as a headline ("Security deposit recorded.", "Deposit logged for the
// Smiths.", "Message sent."). Those, and "I've already recorded the Smiths' security deposit." or "Security deposit of
// 25,000 recorded for the Smiths on 1 Dec.", reached him once more after the second correction let a date, a weekday,
// "already", "before" or a noun before the verb exempt the claim (review of the second correction, 3 December 2026).
// It is not a claim only when
//  - the save itself is negated: "Nothing is saved until you tap Confirm.", "I haven't recorded anything", "Rien n'est
//    enregistré" (a "not" elsewhere, "it is not counted as income", exempts nothing);
//  - it is under a condition or still to come: "once you confirm", "if this is the same one", "it will be saved";
//  - it is another party's own act: "sent by Blau Pools", "the Joneses booked Blau", "they sent 25,000", "Blau Pools a
//    envoyé la facture";
//  - it is another record, of another kind than this card, recorded before: "The Smiths' 30,000 balance was already
//    recorded on 2 June" on a security deposit card, "This invoice was sent on 3 June";
//  - the sentence warns against confirming ("do not confirm", "discard this card").
// Any word that says a record was made, marked or changed, and the phrases that say it is there now: "I've marked it as
// received", "I've put it on the Smiths' stay", "All set", "That's taken care of", "held on file", "the deposit is in",
// "settled", "marcada como recibida", "prise en compte", "als erhalten markiert", "staat erin" reached him (review of the
// third correction, 3 December 2026).
const EN_SAVED = 'saved|recorded|filed|logged|added|booked|stored|registered|noted|created|updated|sent|entered|done|marked|put|confirmed|applied|allocated|assigned|posted|gone through|went through|set(?: (?:it|them|this|that|the [a-z]+))? (?:as|to|up)|all set|settled|tracked|captured|processed|handled|sorted|linked|attached|completed|taken care of|on file|on record|in the system|on the books';
const OTHER_SAVED = 'c[\'’]est (?:bien )?fait|(?:ai|avons)(?:\\s+bien)?\\s+fait|enregistré(?:e|es|s)?|noté(?:e|es|s)?|ajouté(?:e|es|s)?|créé(?:e|es|s)?|envoyé(?:e|es|s)?|classé(?:e|es|s)?|guardé|guardad[oa]s?|registré|registrad[oa]s?|anoté|anotad[oa]s?|apunté|apuntad[oa]s?|(?<!de\\s)hecho|listo(?!\\s+para)|cread[oa]s?|añadid[oa]s?|enviad[oa]s?|archivad[oa]s?|gespeichert|erledigt|eingetragen|erfasst|notiert|gebucht|hinzugefügt|angelegt|gesendet|verschickt|aktualisiert|registriert|opgeslagen|geregistreerd|genoteerd|toegevoegd|geboekt|aangemaakt|verstuurd|verzonden|bijgewerkt|gedaan|vastgelegd|marcad[oa]s?|marqué(?:e|es|s)?|pris(?:e|es)? en compte|markiert|gemarkeerd|liquidad[oa]s?|réglé(?:e|es|s)?|abgerechnet|vermerkt|afgehandeld|verwerkt|klaar(?!\\s+(?:om|voor))|sta(?:at|an) erin|confirmad[oa]s?|confirmé(?:e|es|s)?|validé(?:e|es|s)?|intégré(?:e|es|s)?|imputé(?:e|es|s)?|bestätigt|verbucht|hinterlegt|zugeordnet|ingeboekt|bevestigd|soldé(?:e|es|s)?|actualizad[oa]s?|mis(?:e|es)? à jour|metid[oa]s?|gezet';
// a phrase that says the card's record is there now, whatever stands before it: "has gone through", "now shows 25,000
// held", "is now on their stay", "that's in", "Ya está", "ya figura", ✅ (review of the fourth correction, 3 December 2026)
const STRONG_SAVED_RE = /[✅✔☑✓🗸]|(?<![a-zà-ÿ])(?:now (?:sits?|sitting|appears?|appearing|stands?|lives?|listed)|(?:sits?|appears?|shows?) now(?![a-zà-ÿ])|(?:is|are|s|now) (?:now |all |safely |already )*in (?:the |your )?(?:accounts?|system|books|records|ledger)(?![a-zà-ÿ])|down as(?![a-zà-ÿ])|got (?:it|that|this|them|everything) down|made a note|in the system|(?:steht|stehen|ist|sind) (?:jetzt |nun |schon |bereits )*im system|(?:staat|staan|zit|zitten|is) (?:nu |al )*in het systeem|(?:est[áa]n?|figuran?|constan?) (?:ya |ahora )*en (?:el sistema|las cuentas|tus cuentas)|(?:est|sont|figure|figurent) (?:maintenant |bien |déjà )*dans (?:le système|les comptes|vos comptes)|(?:ist|sind|s) (?:jetzt |nun |schon |bereits )?drin(?:nen)?(?![a-zà-ÿ])|ya constan?(?![a-zà-ÿ])|constan? ya(?![a-zà-ÿ])|(?:he|hemos) metido|(?:j['’]ai|nous avons|on a) (?:bien )?mis(?:e|es)?(?![a-zà-ÿ])|(?:has|have|it['’]?s|is|are) (?:now |all |already )*gone through|now (?:shows?|showing)(?! up)|(?:is|are|s) now (?:on|in|against|attached to|linked to|held|showing)|that['’]?s (?:all )?in(?![a-zà-ÿ])|ya est[áa](?![a-zà-ÿ])|ya figura)/;
const SAVED_RE = new RegExp('(?<![a-zà-ÿ])(?:(' + EN_SAVED + ')|' + OTHER_SAVED + ')(?![a-zà-ÿ])', 'g');
// the save negated: a negation right before the verb, with only auxiliaries between ("is not", "has not been", "n'est",
// "no se ha", "ist noch nicht"), "no ... has been" with one word between, or "saved nothing"
const SAVE_NEG = new Set('not no nothing never none nobody t cannot nada nunca ningún ninguna ninguno pas rien jamais n ne aucun aucune nicht nichts nie kein keine niet niets nooit geen'.split(' '));
const NEG_DET = new Set('no kein keine keinen geen aucun aucune ningún ninguna ninguno ningun'.split(' '));
const SAVE_AUX = new Set('is are was were be been being s re has have had ve do does did yet ever still actually really got get gets se ha han he hemos ya sido fue fueron está están esta estan est sont a ai as avons avez ont été ete encore ist sind war waren wurde wurden worden hat habe haben noch nog zijn werd werden heeft hebben er'.split(' '));
const SAVE_NONE = new Set('nothing anything nada rien nichts niets'.split(' '));
// under a condition (anywhere in the clause), or still to come (before the verb): not this card being saved now
const COND_RE = /(?<![a-zà-ÿ])(?:if|once|when|whenever|unless|until|till|as soon as|after (?:you|confirm\w*|tapping)|si|quand|lorsque|une fois|dès que|tant que|cuando|una vez|en cuanto|hasta que|wenn|falls|sobald|bis|nachdem|wanneer|zodra|nadat)(?![a-zà-ÿ])/;
const FUTURE_RE = /(?<![a-zà-ÿ])(?:will|would|going to|can|could|should|must|might|sera|seront|serait|va|vont|será|serán|sería|wird|werden|würde|zal|zullen|zou)(?![a-zà-ÿ])|['’]ll(?![a-zà-ÿ])/;
// before now: said of another record only (below)
const PAST_RE = /(?<![a-zà-ÿ])(?:already|yesterday|earlier|previously|before|ago|last (?:week|month|year|time|night)|déjà|hier|avant|auparavant|ya|ayer|antes|bereits|schon|gestern|vorher|gisteren|eerder|vorige|reeds)(?![a-zà-ÿ])/;
const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|janv|févr|fevr|avr|mai|juin|juil|août|aout|déc|ene|abr|ago|dic|mär|mrz|okt|dez|mei|maart';
const DAYS = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday|lunes|martes|miércoles|jueves|viernes|sábado|domingo|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag';
const DATE_RE = new RegExp('(?<![a-zà-ÿ0-9])\\d{1,2}(?:st|nd|rd|th|er|\\.)?\\s+(?:of\\s+|de\\s+)?(?:' + MONTHS + ')(?![0-9])|(?<![a-zà-ÿ])(?:' + MONTHS + ')[a-zà-ÿ]*\\.?\\s+\\d{1,2}(?![0-9])|\\d{4}-\\d{2}-\\d{2}|(?<![a-zà-ÿ])(?:' + DAYS + ')(?![a-zà-ÿ])');
// the kinds of thing a card records; a card of one kind is not about a thing of another
const THINGS = {
  deposit: new RegExp(SECURITY_RE.source + '|' + BARE_DEPOSIT_RE.source + '|\\bcautions?\\b|\\bborg\\b'),
  payment: /\b(?:payments?|rent|rental|balance|instal+ments?|advance|deposits?|pagos?|alquiler|saldo|senal|paiements?|loyer|solde|acompte|zahlung\w*|miete|anzahlung|betaling\w*|huur|aanbetaling)\b/,
  expense: /\b(?:expenses?|costs?|gastos?|depenses?|ausgaben?|kosten|uitgaven?)\b/,
  document: /\b(?:invoices?|bills?|receipts?|contracts?|statements?|facturas?|recibos?|tickets?|factures?|recus?|rechnung\w*|quittung\w*|belege?|factuur|facturen|bonnetje)\b/,
  booking: /\b(?:bookings?|stays?|reservations?|reservas?|sejours?|buchung\w*|aufenthalt\w*|boeking\w*|verblijf|reservering\w*)\b/,
  task: /\b(?:tasks?|jobs?|chores?|tareas?|taches?|aufgaben?|taak|taken|klus\w*)\b/,
  message: /\b(?:messages?|emails?|mails?|whatsapps?|texts?|mensajes?|correos?|nachricht\w*|bericht\w*)\b/,
};
const THING_OF = { security_deposit: 'deposit', record_payment: 'payment', create_expense: 'expense', update_expense: 'expense', delete_expense: 'expense', create_booking: 'booking', update_booking: 'booking', delete_booking: 'booking', set_status: 'booking', set_source: 'booking', create_task: 'task', update_task: 'task', complete_task: 'task', delete_task: 'task', update_stay_task: 'task', send_message: 'message' };
const thingsIn = t => { const x = fold(t); return Object.keys(THINGS).filter(k => THINGS[k].test(x)); };
// a sentence that warns against confirming ("do not confirm", "discard this card", "if this is the same one")
const WARN_RE = /\b(?:do not|don['’]t|dont|never|please do not) confirm|\bdiscard (?:this|the|it)\b|\bbefore (?:you )?confirm|\bsame (?:one|invoice|payment|card|booking)\b|\bduplicate\b|\bdoublon\b|\bduplicad[oa]\b|\bne (?:le |la |les )?confirmez pas\b|\bno (?:lo |la )?confirmes\b|\bnicht bestätigen\b|\bniet bevestigen\b/i;
const COND_START = /^\s*(?:if|once|when|whenever|as soon as|after|unless|until|si|quand|lorsque|une fois|dès que|cuando|una vez|en cuanto|wenn|sobald|falls|nachdem|zodra|wanneer|als(?=\s+(?:je|jij|u|we|wij|ze|zij|het|dit|dat|de|hij|ik|er)\b)|nadat)(?![a-zà-ÿ])/i;
const BE = new Set('is are was were been be being s re got gets get'.split(' '));           // "it is recorded": this thing saved
const HAVE = new Set('have has had ve having'.split(' '));
const FIRST = new Set('i we it that this everything which'.split(' '));                    // "I have saved", "it has been"
const THIRD = new Set('they he she you someone somebody'.split(' '));                       // "they sent 25,000"
const ADV = new Set('now all just also both safely successfully properly correctly indeed everything already'.split(' '));
const OBJ = new Set('the a an their his her its our my your this that these those some it them him us me'.split(' '));
const AUX_HAVE = new Set('a ont as avez ha han has hat haben hast habt heeft hebben hebt'.split(' '));   // a third party's own act...
const FIRST_O = new Set('j je nous on yo nosotros ich wir ik we'.split(' '));                // ...unless it is "on a", "wir haben"
const words0 = t => t.split(/[^a-zà-ÿ0-9]+/).filter(Boolean);
function negatedSave(before) {
  for (let i = before.length - 1, skipped = 0; i >= 0; i--) {
    const w = before[i];
    if (SAVE_NEG.has(w)) return true;
    if (SAVE_AUX.has(w) || ADV.has(w)) continue;
    if (!skipped && i > 0 && NEG_DET.has(before[i - 1])) { skipped = 1; continue; }        // "no record has been created"
    return false;
  }
  return false;
}
function claimInClause(c, own) {
  c = c.normalize('NFC'); const l = c.toLowerCase();
  if (COND_RE.test(l)) return false;
  const sm = l.match(STRONG_SAVED_RE);
  if (sm && !negatedSave(words0(l.slice(0, sm.index))) && !FUTURE_RE.test(l.slice(0, sm.index))) return true;
  const past = PAST_RE.test(l) || DATE_RE.test(l);
  // a claim about the thing named before the verb, unless it is another kind of record, recorded before
  const about = subject => { const t = thingsIn(subject.join(' ')); return !(past && t.length && !t.includes(own)); };
  // "the deposit is in", "it's all in now": in, at the end of the clause, after is / are
  const isIn = l.match(/^(.*?)(?<![a-zà-ÿ])(?:is|are|s)\s+(?:(?:now|all|safely|already)\s+)*in(?:\s+(?:your|the)\s+(?:records|accounts|books))?(?:\s+now)?\s*[.!]*\s*$/);
  // (said of this card's thing or of "it", "everything": "The Joneses are in" is their stay)
  const inSubj = isIn ? words0(isIn[1]).filter(x => !ADV.has(x)) : [];
  if (isIn && !negatedSave(words0(isIn[1])) && !FUTURE_RE.test(isIn[1]) && ((own && thingsIn(inSubj.join(' ')).includes(own)) || inSubj.every(x => FIRST.has(x)))) return true;
  let m; SAVED_RE.lastIndex = 0;
  while ((m = SAVED_RE.exec(l))) {
    const head = l.slice(0, m.index), before = words0(head), rest = c.slice(m.index + m[0].length).normalize('NFC');
    const nextO = (rest.match(/[A-Za-zÀ-ÿ0-9]+/) || [''])[0], next = nextO.toLowerCase();
    if (negatedSave(before) || SAVE_NONE.has(next)) continue;
    if (FUTURE_RE.test(head)) continue;
    // another party's act: "sent by Blau Pools", "enviada por Blau Pools", "von Blau Pools gesendet"
    if (['by', 'par', 'por', 'von', 'door'].includes(next) || /(?<![A-Za-zÀ-ÿ])(?:by|par|por|von|door)\s+[A-ZÀ-Ý]/.test(c.slice(0, m.index))) continue;
    if (/^\s*(?:through|via|vía|über|a través de|par l['’]intermédiaire de)\s+[A-ZÀ-Ý]/.test(rest)) continue;   // "booked through Blau Pools Agency"
    const bare = before.filter(x => !ADV.has(x)), p = bare[bare.length - 1], q = bare[bare.length - 2];
    if (m[1]) {        // English
      if (!p || p === 'i' || p === 'we') return true;                                       // "Recorded the deposit", "I recorded"
      if (HAVE.has(p)) { if (!q || FIRST.has(q)) return true; continue; }                   // "I have saved"; "the Smiths have booked"
      if (BE.has(p)) { if (about(bare.slice(0, -1))) return true; continue; }               // "the deposit was recorded"
      // a thing and its verb: "Security deposit recorded."; a party and its act: "the Joneses booked Blau", "they sent 25,000"
      const prev = (c.slice(0, m.index).match(/([A-Za-zÀ-ÿ'’]+)[^A-Za-zÀ-ÿ]*$/) || [])[1] || '';
      const first = (c.match(/[A-Za-zÀ-ÿ]+/) || [''])[0];
      const party = THIRD.has(p) || (/^[A-ZÀ-Ý]/.test(prev) && prev !== first) || OBJ.has(next) || /^[A-ZÀ-Ý0-9]/.test(nextO);
      if (!thingsIn(bare.join(' ')).length && party) continue;
      if (about(bare)) return true;
      continue;
    }
    if (p && AUX_HAVE.has(p) && q && !FIRST_O.has(q) && q !== 'se') continue;              // "Blau Pools a envoyé la facture"
    if (!p || bare.some(x => FIRST_O.has(x)) || about(bare)) return true;                   // "Registré la fianza", "j'ai enregistré"
  }
  return false;
}
// a part of a sentence (between ";" or ":"): a clause that starts with a condition governs the clauses after it
const claimIn = (part, own) => { let governed = false; return part.split(/[,—–]|\s+(?:and|but|so|y|pero|et|mais|donc|und|aber|maar|dus)\s+/i).some(c => { if (COND_START.test(c)) governed = true; return !governed && claimInClause(c, own); }); };
// kind: the card's kind, when there is one (a claim about a thing of its kind is never exempt as "recorded before")
export function noSavedClaim(reply, lang, kind) {
  let said = false; const own = THING_OF[kind] || null;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const out = String(reply || '').split(/(?<=[.!?])\s+/).filter(Boolean).map(sentence => {
    if (/\?\s*$/.test(sentence) || WARN_RE.test(sentence)) return sentence;
    const parts = sentence.split(/\s*;\s*|(?<!\d)\s*:\s*(?!\d)/).filter(Boolean);
    if (!parts.some(pt => claimIn(pt, own))) return sentence;
    return parts.map(pt => { if (!claimIn(pt, own)) return cap(pt.trim()).replace(/([^.!?])$/, '$1.'); const first = !said; said = true; return first ? S(lang, 'to_confirm') : null; }).filter(Boolean).join(' ');
  }).filter(Boolean);
  return said ? out.join(' ') : String(reply || '');
}
// Does he name a family in this message? The only stay that fits a deposit is taken without asking only when he names
// nobody (rule 2). Only his message of now counts: the site sends the last chat lines with it, and a guest he spoke of a
// few minutes earlier ("Remember the Kleins want Blau again next July") asked "Which stay?" with one button (review of
// the second correction, 3 December 2026). A family is a name written with a capital where a family stands: beside family, Mr, Mrs,
// familia, famille, Herr ("the Baker family", "Mr Klein", "familia Ruiz"), after "the" as a plural ("the Smiths", "the
// Joneses"), after les / los / las ("les Dupont"), with a possessive ("the Bakers' deposit"), or given the money ("gave
// Klein his deposit back", "returned it to Baker"); or a stay or guest of his records. Any word with a capital counted:
// "by Bank Transfer", "18 Jul", "The Security Deposit" and "through Santander" asked "Which stay?" with one button
// (review, 3 December 2026). A villa, agency, person or payee he has, a month, a day, a bank or a payment word is no family,
// nor an article ("from La Caixa").
const NOT_A_NAME = new Set(('january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre ene abr ago dic lunes martes miercoles jueves viernes sabado domingo janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre janv fevr avr juil lundi mardi mercredi jeudi vendredi samedi dimanche januar februar marz juni juli oktober dezember montag dienstag mittwoch donnerstag freitag samstag sonntag januari februari maart mei augustus maandag dinsdag woensdag donderdag vrijdag zaterdag zondag ' +
  'euro euros eur iban sepa swift bic bizum paypal revolut visa mastercard amex wise stripe n26 monzo apple google airbnb booking vrbo whatsapp gmail email accounts confirm ibiza eivissa spain christmas easter today tomorrow yesterday ' +
  'bank banks banco banque transfer transfers transferencia virement uberweisung overboeking wire cash card credit debit cheque check iban santander bbva caixa caixabank sabadell bankinter ing openbank unicaja abanca kutxabank ibercaja hsbc barclays lloyds natwest santander deutsche commerzbank sparkasse rabobank abn amro bnp paribas societe generale lcl agricole ' +
  'security deposit deposits bond fianza caution kaution borg garantie rent balance villa villas the a an and of for it its they them their that this there here what who everything nothing let he she we you me us our my your his her').split(' '));
const FAMILY_WORD = 'family|familia|famille|familie|mr|mrs|ms|miss|mister|sr|sra|senor|senora|monsieur|madame|mme|herr|frau|meneer|mevrouw|dhr|mevr';
// Not a capital letter: typed on a phone or dictated, "the smiths 25,000 security deposit came in", "la fianza de los
// garcía", "de borg van de familie jansen", "O'Brien family" and "Mr. van der Berg" put the deposit on the only other stay
// that fit, without asking (review of the third correction, 3 December 2026). A name is read where a family stands, in
// any case: beside family, Mr, familia, famille, Familie (and their particles: van der, de, von); after "the" as a plural;
// after les / los / las / des / aux; with an apostrophe ("Smith's"); given the money ("gave klein his deposit back",
// "returned it to baker"); or whose deposit it is ("deposit from the bakers", "caution des dupont"). Asking "Which stay?"
// with its one button when a word there is no name is the safe side; the other way puts 25,000 on another family's stay.
const PARTICLE = new Set('de del la le los las les van der den von du di da dos das ten ter o mc mac st y e et'.split(' '));
const NOT_FAMILY = new Set(('guests guest clients client owners owner tenants tenant renters people kids children parents friends others other rest towels keys bills damages damage works repairs ' +
  'holidays days weeks months nights dates details papers funds euros thousands hundreds dollars pounds cleaners cleaning gardeners agents agencies agency rooms houses stays bookings deposits ' +
  'payments transfers cards amounts figures checks cheques things items pieces glasses windows doors beds sofas chairs tables plates cups extras taxes fees costs charges services goods first ' +
  'second last full whole same new old usual back out all both two three four five some any each every one his her their its our my your huespedes clientes toallas llaves facturas danos ' +
  'dos tres serviettes cles factures degats gaste gasten handdoeken sleutels rekeningen schade gaeste schlussel handtucher rechnungen schaden let here where who whose there today yesterday ' +
  'year week month day morning evening night tonight abroad advance balance account accounts check total half rest remaining money cash card arrival departure stay booking ' +
  'has have had is was are were be been got gave give sent paid left came come arrived will would can could should did does do pay send').split(' '));
// A word he says that is no word of a deposit message and nothing of his records could be a family's name, in any case
// and in any place: "Smith paid the security deposit", "Security deposit came in from Kowalski", "Becker security deposit
// 25k in", "García ha pagado la fianza", "Borg ontvangen van Jansen", a slip "Virement de DUPONT JEAN" put 25,000 on the
// only other stay that fitted, because a name was only looked for in a few places (review of the fourth correction, 3
// December 2026). The only stay that fits is taken when every word he says is known: a word of the deposit, of money, of
// time, a common word in his five languages, a villa, agency, person or payee of his, or that stay's own guest and villa.
// Any other word asks "Which stay?" with that stay as its one button.
const KNOWN_W = new Set(('gave give given giving gives returned return returning refunded refund refunds refunding sent send sending transferred transfer transfers wired wire paid pay paying received receive receiving ' +
  'got get gets getting came come comes coming arrived arrive arrives arriving went gone go goes kept keep keeping held hold took taken take put handed hand cleared released reimbursed settled settle deducted withheld retained ' +
  'in out back off up down just already also too still yet now today yesterday tomorrow tonight morning afternoon evening night week weeks month last this that these those all full fully whole entire entirely completely ' +
  'everything nothing rest part some of it its they them their he him his she her we us our i me my you your and or but so then with without from to for by on at into through via per as ' +
  'is was were are be been being has have had do did does done will would can could should not no yes ok okay thanks please here there which who what when where ' +
  'security deposit deposits damage damages breakage refundable money amount sum total remaining remainder half less minus except apart plus extra cash bank card account cheque check iban ' +
  'ago before after since until arrival departure checkout checkin left leaving leave stay stays booking bookings villa house home guests guest family clients client ' +
  'one two three four five six seven eight nine ten hundred thousand grand great perfect finally safely ready fine good thanks thank finished complete ' +
  'devolvi devolvimos devuelto devuelta devueltos devolucion devolver recibi recibimos recibido recibida llego llegado llegaron ha han he hemos pagado pago pagaron mando mandaron envio enviaron enviado transferencia transferido ' +
  'el los las un una de del al y o con sin por para en hoy ayer manana esta este semana su sus ya todo toda nada fianza deposito garantia dinero efectivo banco tarjeta que se lo le les mi nos ellos familia estancia casa ' +
  'llegada salida resto completa completo entera tiene tienen ingresado ingreso cobrado ' +
  'rendu rendue rendus rembourse remboursee remboursement recu recue recus arrivee arrive arrives paye payee verse versee envoye envoyee virement vire a ont ai avons ete est sont le du des aux au et ou avec sans pour ' +
  'aujourd hui hier demain ce cette leur leurs sa son ses tout toute rien caution depot argent especes banque carte qui on ils elles famille sejour maison depart reste complet entiere bien encaisse ' +
  'zuruck zuruckgegeben zuruckgezahlt zuruckuberwiesen erstattet ruckzahlung ruckerstattung erhalten bekommen angekommen eingegangen ist da bezahlt gezahlt uberwiesen geschickt gesendet die der das den dem ein eine einen ' +
  'und oder mit ohne von fur an auf am im heute gestern morgen diese dieser woche ihre ihr sein seine alles ganze nichts kaution geld bar karte uberweisung hat haben wurde wurden sie wir familie aufenthalt haus anreise abreise vollstandig ' +
  'terug teruggegeven terugbetaald teruggestort terugbetaling ontvangen binnen gekomen aangekomen betaald overgemaakt gestuurd het een en met zonder voor aan op vandaag gisteren deze hun zijn haar hele niets borg waarborg contant ' +
  'kaart overboeking heeft hebben werd ze verblijf huis aankomst vertrek volledig').split(' '));
function strangerIn(text, ctx, stay) {
  const known = new Set();
  for (const e of [].concat(ctx.houses || [], ctx.agencies || [], ctx.people || [], ctx.vendors || [])) for (const a of e.aliases || []) for (const w of fold(a).split(' ')) known.add(w);
  for (const w of tokens(stay ? stay.label : '')) known.add(w);
  const h = stay && (ctx.houses || []).find(x => x.id === stay.house_id); if (h) for (const a of h.aliases || [h.label]) for (const w of fold(a).split(' ')) known.add(w);
  const sing = w => w.replace(/(?:es|s)$/, '');
  return fold(String(text || '').replace(/ß/g, 'ss')).split(' ').some(w => w && w.length >= 2 && !/\d/.test(w) && ![w, sing(w), w.replace(/s$/, '')].some(x => KNOWN_W.has(x) || known.has(x) || STOP.has(x) || NOT_A_NAME.has(x) || NOT_FAMILY.has(x) || PARTICLE.has(x) || HOW.has(x) || DAY_WORDS.has(x) || DENY_WORDS.has(x) || CORRECTION.has(x))
    && !SECURITY_RE.test(w) && !BARE_DEPOSIT_RE.test(w) && !KEPT_RE.test(w) && !BACK_WORD_RE.test(w) && !RENT_RE.test(w) && !MONEY_WORD_RE.test(w) && !NOT_YET_RE.test(w) && !/^(?:euros?|eur|k)$/.test(w));
}
// beside family / Mr / familia: words that are no name (an article, a possessive, a quantifier, a small verb)
const BESIDE_NOT = new Set(('the a an this that these those our your his her their my its whole entire same other another host guest guests new old first second next last both each every all which what whose who ' +
  'one two three four five six our whole big large lovely nice whole su sus mi mis tu nuestra nuestro la el los las una un sa son ses leur leurs ma mon notre votre une ihre ihr seine unsere eine einer der die das den dem des ' +
  'hun zijn haar onze een het ha han he hemos habia ya pago pagado pagaron envio mando a ai as avons avez ont est etait sont paye verse envoye hat haben hatte ist war sind wurde bezahlt heeft hebben had is was zijn werd betaald ' +
  'has have were paid sent gave got came arrived also too ook auch aussi tambien que qui wie dat who y e et und en and of from to for with con avec mit met by').split(' '));
function namesFamily(text, ctx) {
  const known = new Set();
  for (const e of [].concat(ctx.houses || [], ctx.agencies || [], ctx.people || [], ctx.vendors || [])) for (const a of e.aliases || []) for (const w of a.split(' ')) known.add(w);
  const sing = w => w.replace(/e?s$/, '');
  const isName = w => !!w && w.length >= 2 && !/\d/.test(w) && !(w.length >= 5 && /ed$/.test(w)) && ![w, sing(w)].some(x => known.has(x) || NOT_A_NAME.has(x) || NOT_FAMILY.has(x) || STOP.has(x) || PARTICLE.has(x)) && !SECURITY_RE.test(w) && !BARE_DEPOSIT_RE.test(w);
  const raw = String(text || '');
  if (resolve(raw, 'guest', ctx).candidates.length) return true;                                       // a guest of his records
  const f = fold(raw.replace(/ß/g, 'ss')), t = f.split(' ').filter(Boolean);
  const after = i => { let j = i; while (j < t.length && PARTICLE.has(t[j])) j++; return t[j]; };     // past "van der", "de"
  const FAM = new RegExp('^(?:' + FAMILY_WORD + ')$'), GROUP = /^(?:family|familia|famille|familie)$/;
  const DEP = /^(?:deposits?|fianzas?|cautions?|kaution|borg|waarborg|bond)$/, OF = /^(?:of|from|de|des|del|du|van|von|der|di|by)$/;
  const GIVE = /^(?:gave|give|given|giving|returned|return|refunded|refund|paid|pay|sent|send|transferred|devolvi\w*|devolvimos|rendu|rembourse|zuruckgegeben|terugbetaald)$/;
  const POSS = /^(?:his|her|their|its|su|sus|leur|leurs|sa|son|ses|ihre|ihr|seine|hun|zijn|haar)$/;
  // Right beside family, Mr, Mrs, familia, famille, Familie (and after "the" or "los" with a capital) any word but an
  // article, a possessive or a small verb is a name, also a word of the lists above: "The Banks family", "Mr Cash", "the
  // Wise family", "la familia Santander", "la famille Virement", "de familie Borg", "The Mays", "los Banco" put 25,000 on
  // the only stay that fitted (review of the fifth correction, 3 December 2026).
  const rawT = raw.replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9@+ ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
  const cap = i => rawT.length === t.length && /^[A-Z]/.test(rawT[i] || '');
  const beside = w => !!w && w.length >= 2 && !/\d/.test(w) && !BESIDE_NOT.has(w) && !STOP.has(w) && !PARTICLE.has(w) && !FAM.test(w);
  const plain = w => !!w && !/\d/.test(w) && ![w, sing(w)].some(x => NOT_FAMILY.has(x) || STOP.has(x) || BESIDE_NOT.has(x)) && !DEP.test(w) && !DEP.test(sing(w));
  for (let i = 0; i < t.length; i++) {
    const w = t[i], n = t[i + 1];
    if (GROUP.test(w) && i > 0 && (isName(t[i - 1]) || (w === 'family' && beside(t[i - 1])))) return true;   // "smith family", "the banks family"
    if (FAM.test(w) && isName(after(i + 1))) return true;                                               // "familia garcia", "mr van der berg"
    if (FAM.test(w) && w !== 'family' && beside(after(i + 1))) return true;                             // "mr cash", "familie borg"
    if (/^(?:the|die|de)$/.test(w) && n && /s$/.test(n) && (isName(n) || (cap(i + 1) && plain(n)))) return true;   // "the smiths", "die webers", "the Mays"
    if (/^(?:les|los|las|des|aux)$/.test(w) && (isName(after(i + 1)) || (cap(t.indexOf(after(i + 1), i + 1)) && plain(after(i + 1))))) return true;   // "los garcia", "aux martin", "los Banco"
    if (GIVE.test(w) && n && t[i + 2] && POSS.test(t[i + 2]) && isName(n)) return true;               // "gave klein his deposit back"
    if (/^(?:to|aan|an|a|para|pour)$/.test(w) && n && i + 2 === t.length && isName(n)) return true;    // "returned it to baker"
    if (DEP.test(w) && n && OF.test(n)) { let j = i + 2; while (j < t.length && (PARTICLE.has(t[j]) || /^(?:the|het|die)$/.test(t[j]) || GROUP.test(t[j]))) j++; if (isName(t[j])) return true; }   // "deposit from the bakers"
  }
  // "Smith's deposit", "the Kleins' deposit"
  const ap = /([A-Za-zÀ-ÿ]+)(?:s['’]|['’]s)(?=\s|$)/g; let x;
  while ((x = ap.exec(raw))) if (isName(fold(x[1]))) return true;
  return false;
}
// A deposit card waits for this stay (id): does his message name another stay, or a family that is no stay of his?
export function namesOther(text, ctx, id) {
  const dctx = forKind('security_deposit', ctx), r = resolve(String(text || ''), 'stay', dctx);
  if (r.id) return r.id !== id;
  if ((r.candidates || []).length) return !r.candidates.some(c => c.id === id);
  return namesFamily(text, dctx);
}
// ---------- a deposit card or question is open, and the model filed his message as a payment or an expense ----------
// Which it is comes from his words and from what is open, never from the kind, category, label or villa the model chose
// (reviews of the second, third and fourth corrections, 3 December 2026). Four rounds read single words inside the reply
// ("also", "pay", "rent", "back", "no", "all") and each lost answers the round before had fixed; this is the whole rule:
//  - A question is open ("How much arrived?", "How much of it was kept?", "Why was part of it kept?"): his reply is the
//    answer to it, as it was before the corrections, except
//      a denial (denies, above): it corrects the card ("nothing was kept": nothing kept);
//      money of his own (ownMoney): its own card, and the question is asked again after it;
//      another stay, payee or villa he names, or "that is not the deposit": its own card, the question asked again.
//  - A card waits for Confirm: the record is its own card, unless it names the deposit's own guest (the model links it to
//    that stay, or he names it) and his words speak of the deposit or the model marks it as a correction of the card;
//    or his words start as a correction and speak of the deposit ("no, we kept 2,000 for the towels").
//  - Which way a figure went (kept, or given back) is read at the figure (figureRole); the question asked decides when
//    nothing there says; when the words disagree with it, or nothing says and nothing was asked, it is asked with two
//    buttons, and the figure and the reason he gave wait for the answer.
// Returns null (not the deposit: the record as the model filed it), { own: true } (a record of its own while a question
// is open), { fields, draft } (the deposit card: these fields from his message, this draft), or { ask } (asked).
//
// Money of his own, in a part of the sentence that holds a figure and no word of the deposit (deposit, kept, back,
// returned): the rent's words at the figure ("50,000 of the rent"; not "25,000 on top of the rent", "25,000 — the rent
// comes next week", "25,000 (the balance comes next week)"), or a verb of paying out in the past ("Paid 450 cash for pool
// chemicals", "Also paid 300"; not "2,000 to pay for the broken table", "it paid for new towels", "para pagar", "pour
// payer", "damit bezahlen wir", "te betalen"). For money that arrived, only a purchase or "I paid" is his own.
const OWN_RENT_RE = /\b(?:rent|rental|balance|instal+ments?|first payment|second payment|final payment|last payment|payout|acompte|solde|loyer|senal|saldo|alquiler|miete|anzahlung|restzahlung|huur|aanbetaling|commission)\b/;
// words that set a figure apart from the rent said after them: "on top of the rent", "besides the balance", "aparte del
// alquiler", "en plus du loyer", "zusätzlich zur Miete", "neben der Miete", "los van de huur", "naast de huur", "not the rent"
const SET_APART_RE = /\b(?:on top of|besides|beside|apart from|aside from|separate(?:ly)? (?:from|to)|other than|instead of|rather than|as well as|in addition to|not|except|excluding|without|aparte de|aparte|ademas de|ademas|sin|en plus de|en plus du|hors|sauf|pas|zusatzlich zu|zusatzlich zur|zusatzlich zum|zusatzlich|neben|ausser|nicht|ohne|los van|naast|behalve|niet|buiten|exclusief)\s+(?:[a-z]+\s+){0,2}$/;
const PAID_OUT_RE = /(?<!\b(?:to|it|that|which|para|pour|zu|te|om) )\b(?:paid|bought|spent|purchased|ordered|pague|pagamos|pagado|compre|compramos|comprado|gaste|gastamos|gastado|paye|payee|payes|payees|achete|achetee|achetes|achetees|depense|depensee|bezahlt|gezahlt|gekauft|ausgegeben|bestellt|betaald|gekocht|uitgegeven|besteld)\b/;
const BOUGHT_RE = /\b(?:bought|spent|purchased|ordered|compre|compramos|gaste|gastamos|achete\w*|depense\w*|gekauft|ausgegeben|bestellt|gekocht|uitgegeven|besteld)\b/;
const BY_ME_RE = /\b(?:i|we|j|je|nous|yo|nosotros|ich|wir|ik)\s+(?:(?:have|ve|had|ai|avons|he|hemos|habe|haben|heb|hebben|just|already)\s+)?(?:paid|paye\w*|pague|pagamos|pagado|bezahlt|gezahlt|betaald)\b/;
// "back" as the money going back ("gave 23,000 back to them", "back, all of it"), not "the back gate", "cut back the hedges"
const BACK_AT_RE = /\bback\b(?= *$| (?:to|in|from|for|by|now|today|already|yesterday|again|all|everything|completely|entirely|at|as|minus|less|except|but|apart)\b| \d)|\b(?:gave|give|given|giving|gives|paid|pay|paying|sent|send|sending|transferred|wired|got|get|gets|getting)(?: (?:it|them|him|her|us|it all|all|everything))? back\b|\b(?:returned|refunded|reimbursed|rendu\w*|rembours\w*|devuelt\w*|devolvi\w*|devolucion\w*|zuruck\w*|ruckzahlung|ruckerstattung|terug\w*)\b/;
const NEW_MONEY_RE = /\b(?:also|too(?! (?:much|many|early|late|high|low|big|small)\b)|as well|another|additional|tambien|ademas|aussi|auch|ook)\b/;
const KEPT_ONLY_RE = /\b(?:kept|keep|keeping|retain(?:ed|ing)?|withh[eo]ld(?:ing)?|deduct(?:ed|ing)?|garde|gardee?s?|garder|retenu|retenue|quede|quedo|quedamos|retuv\w*|retenid[oa]|descontad[oa]|behalten|einbehalten|abgezogen|ingehouden|gehouden|conserv\w*)\b/;
// "out of it", "from it", "davon", "ervan": out of the deposit
const OUT_OF_IT_RE = /\b(?:out of (?:it|that|them)|from it|de ahi|de alli|de ella|de eso|la dessus|dessus|davon|daraus|ervan|daarvan|daaruit)\b/;
const depTalk = x => OUT_OF_IT_RE.test(x) || SECURITY_RE.test(x) || BARE_DEPOSIT_RE.test(x) || /\b(?:cautions?|borg)\b/.test(x) || KEPT_RE.test(x) || BACK_AT_RE.test(x);
// parts of a sentence; a dash and brackets set a part apart too ("25,000 — rent not included", "25,000 (the balance
// comes next week)")
const moneyParts = text => String(text || '').replace(/ß/g, 'ss').split(/[.;:!?\n()[\]]+(?!\d)|,\s+|\s+[—–-]+\s+|[—–]|\s+(?:and|y|et|und|but|pero|mais|aber|plus|maar)\s+/i).map(x => x.trim()).filter(Boolean);
const rentAt = x => { const re = new RegExp(OWN_RENT_RE.source, 'g'); let m; while ((m = re.exec(x))) if (!SET_APART_RE.test(x.slice(0, m.index))) return true; return false; };
// cents: the model's figure, when he said it. The part of his reply that holds it decides: "25,000 arrived, I paid 35 in
// bank fees", "2,000; we paid 300 to the cleaner out of it", "2,000 — I paid the glazier 2,000 for the window" answer the
// question with a part of their own, and the payment beside it is a remark; those became a payment of 25,000 or an expense
// of 2,000 and the question was asked again (review of the fifth correction, 3 December 2026). No figure of the model's
// that he said: any part with a figure.
function ownMoney(text, out, cents) {
  // (a deposit for something else is his own money too: "Paid the 500 deposit for the boat hire")
  const dep = x => depTalk(x) && !(forOtherThing(x) && !KEPT_RE.test(x) && !BACK_AT_RE.test(x) && !OUT_OF_IT_RE.test(x));
  const own = p => { const x = fold(p); return [...centsIn(p)].some(v => v >= 100) && !dep(x) && (rentAt(x) || (out ? PAID_OUT_RE.test(x) : BOUGHT_RE.test(x) || BY_ME_RE.test(x))); };
  const parts = moneyParts(text), home = cents == null ? [] : parts.filter(p => centsIn(p).has(cents));
  return home.length ? home.every(own) : parts.some(own);
}
const CORRECTION = new Set('no nope not actually sorry oops wait it its s was is that thats wrong i meant mean correction should be the amount figure in fact only just they he she we paid got received came arrived euros euro eur k thousand non pardon c est etait en fait perdon era es fue eigentlich nein war ist nee het'.split(' '));
const DAY_WORDS = new Set('today yesterday on monday tuesday wednesday thursday friday saturday sunday morning afternoon evening this last hoy ayer aujourd hui hier heute gestern vandaag gisteren'.split(' '));
// "that is not the deposit", "nothing to do with the security deposit", "no es la fianza", "ce n'est pas la caution"
const NOT_DEPOSIT_RE = /\b(?:not|nothing to do with|no tiene nada que ver con|no es|no era|pas|rien a voir avec|nichts zu tun mit|nicht|niets te maken met|niet)\s+(?:(?:the|a|an|our|their|his|her|its|part|of|any|la|le|el|los|las|les|una?|une|die|der|den|dem|des|ein|eine|einer|de|het|van|du|security|parte)\s+){0,4}(?:deposits?|fianzas?|cautions?|kaution|borg)\b/;
// a reply that starts as a correction ("No, it was 20,000", "Actually 20,000", "It was cash", "Sorry, by card"), or is only a
// figure, a way, a day and a "not" ("20,000, not 25,000", "It arrived yesterday, not today")
const CORR_START_RE = /^(?:no|non|nee|nein|nope|niet|not|actually|sorry|oops|wait|wrong|correction|i meant|i mean|my mistake|make it|change it|it was|it s|its|it is|that was|that s|thats|should be|it should be|en fait|c etait|c est|pardon|perdon|en realidad|de hecho|era|fue|es|eigentlich|es war|es ist|eigenlijk|het was|het is)\b/;
const pureWords = l => !!l && l.split(' ').every(x => CORRECTION.has(x) || HOW.has(x) || DAY_WORDS.has(x) || /^\d+$/.test(x));
const startsCorrection = text => { const l = fold(text); return CORR_START_RE.test(l) || (pureWords(l) && /\b(?:not|no|nicht|niet|pas|instead)\b/.test(l)); };
// Which way a figure went, read where it was said. Returns { at, clause }: at = the words right at the figure ("we kept
// 2,000", "23,000 went back", "held back 2,000", "did not get 2,000 back"), clause = a word elsewhere in its part of the
// sentence (weaker: it never beats the question asked). A figure after "except", "all but", "everything but", "bar",
// "save", "apart from", "minus", "less", "salvo", "sauf", "à l'exception de", "außer", "bis auf", "behalve", "op ... na"
// is the part KEPT ("Gave back everything except 2,000"), unless kept is what was said before it ("we kept everything
// except 2,000": 2,000 went back). "but" split the sentence there, so "Everything but 2,000 went back" wrote 2,000 given
// back (review of the fourth correction, 3 December 2026).
const BACK_WORD_RE = /^(?:back|returned|return|returning|refunded|refund|refunding|reimbursed|rendu|rendue|rendus|rendre|rembourse|remboursee|rembourser|restitu\w*|devuelt[oa]s?|devolvi\w*|devolvimos|devolver|devuelvo|zuruck\w*|terug\w*)$/;
const NOT_W = new Set('not never no t nicht nie niet nooit pas jamais nunca'.split(' '));
const DET_W = new Set('the a an their his her its our my your this that rear'.split(' '));
const MINUS_W = new Set('minus less moins menos abzuglich minder meno'.split(' '));
const EXCEPT_W = new Set('except excepting sauf hormis excepte ausser ausgenommen behalve uitgezonderd excepto salvo tranne eccetto exception'.split(' '));
const EXCEPT_PAIR = new Set(['apart from', 'aside from', 'other than', 'save for', 'bis auf', 'a part', 'aparte de', 'a excepcion', 'with the exception']);
const ALL_BUT_RE = /\b(all of it|it all|all|everything|every thing|anything|todo|tout|alles)\s+(?:but|bar|save)\b/gi;
function figureRole(text, euros) {
  const none = { at: null, clause: null };
  const c = Math.round(Math.abs(euros) * 100);
  const home = clausesOf(String(text || '').replace(/ß/g, 'ss').replace(ALL_BUT_RE, '$1 except')).find(p => centsIn(p).has(c));
  if (!home) return none;
  const f = keepNums(home).replace(/\b(?:held|hold|holding|holds|keep|kept|keeping|hung|hang|hanging)\s+(?:back|on to|onto)\b/g, 'kept').replace(/\b(?:stays?|stayed|remains?|remained) with (?:us|me)\b/g, 'kept')
    .replace(new RegExp('\\bop (' + NUMTOK + ') na\\b', 'g'), 'except $1');
  const re = new RegExp(NUMTOK, 'g'); let m;
  while ((m = re.exec(f))) if (centsIn(m[0]).has(c)) break;
  if (!m) return none;
  const before = f.slice(0, m.index).split(' ').filter(Boolean), after = f.slice(m.index + m[0].length).split(' ').filter(Boolean);
  const all = before.concat(['#'], after), at = before.length;
  const label = i => {
    const x = all[i]; let r = KEPT_RE.test(x) && !MINUS_W.has(x) ? 'kept' : (x === 'back' ? !DET_W.has(all[i - 1] || '') : BACK_WORD_RE.test(x)) ? 'back' : null;
    if (r && all.slice(Math.max(0, i - 5), i).some(y => NOT_W.has(y))) r = r === 'back' ? 'kept' : 'neg';     // "did not get 2,000 back"
    return r;
  };
  // "except 2,000", "apart from 2,000", "minus 2,000": the part kept, unless kept is what was said before it
  for (let i = at - 1; i >= Math.max(0, at - 3); i--) {
    const x = all[i], pair = all[i - 1] ? all[i - 1] + ' ' + x : '';
    if (!(EXCEPT_W.has(x) || EXCEPT_PAIR.has(pair) || MINUS_W.has(x))) continue;
    const from = EXCEPT_PAIR.has(pair) ? i - 1 : i;
    let said = null; for (let j = from - 1; j >= 0 && !said; j--) { const r = label(j); if (r === 'kept' || r === 'back') said = r; }
    return { at: said === 'kept' ? 'back' : 'kept', clause: null };
  }
  // the nearest word of either side within three words of the figure
  for (let d = 1; d <= 3; d++) for (const i of [at - d, at + d]) { if (i < 0 || i >= all.length || i === at) continue; const r = label(i); if (r === 'neg') return none; if (r) return { at: r, clause: null }; }
  const said = new Set(all.map((x, i) => i === at ? null : label(i)).filter(r => r === 'kept' || r === 'back'));
  return { at: null, clause: said.size === 1 ? [...said][0] : null };
}
// a name the model gives counts only when he said it ("Jones family": "the Joneses"). Words that are no name never count:
// "Familie Schmidt" does not name the stay of "Familie Müller", nor "Herr", "Frau", "meneer" or "mevrouw" another family's
// (check of round 6, December 2026)
const NOT_A_NAME_W = new Set(['familie', 'famiglia', 'fam', 'herr', 'frau', 'meneer', 'mevrouw', 'mijnheer', 'heer', 'senor', 'senora', 'signor', 'signora', 'don', 'dona', 'mme', 'miss', 'party', 'guest', 'guests']);
const saidIn = (name, w) => { const said = new Set(w.split(' ')); return tokens(name).some(t => t.length >= 3 && !NOT_A_NAME_W.has(t) && (said.has(t) || said.has(t + 's') || said.has(t + 'es'))); };
const MONEY_WORDS_G = new RegExp(MONEY_WORD_RE.source, 'g');
// "3,000" (en), "3 000" (fr), "3.000" (es): the figure as he would write it, in a question
const figure = (lang, n) => { const l = LANG(lang), [i, f] = Math.abs(Number(n)).toFixed(2).split('.'); return i.replace(/\B(?=(\d{3})+(?!\d))/g, l === 'fr' ? ' ' : l === 'es' ? '.' : ',') + (f === '00' ? '' : (l === 'en' ? '.' : ',') + f); };
// The figure and reason "Is the 3,000 € what was kept, or what was given back?" remembers for its answer. It is kept in
// state.dep_pending, and in state.pending when no records of a document wait there (state.pending is then a list): the
// list of a document's records is never replaced by it, so no record of a photographed document is lost to the question.
export const depositPending = s => { const d = s && s.dep_pending, p = s && s.pending; return d && typeof d === 'object' && !Array.isArray(d) ? d : p && typeof p === 'object' && !Array.isArray(p) ? p : {}; };
export function depositFold(state, parsed, text, ctx) {
  const f0 = parsed.fields || {}, d0 = state.draft || {}, kind = parsed.kind;
  if (state.mode === 'idle' || state.kind !== 'security_deposit' || !['record_payment', 'create_expense'].includes(kind)) return null;
  const dctx = forKind('security_deposit', ctx), out = d0.deposit_step === 'returned';
  const st = dctx.stays.find(x => x.id === d0.booking_id) || null;
  const w = fold(text), field = state.field, gathering = state.mode === 'gathering' && !!field;
  const OWN = gathering ? { own: true } : null;
  // another stay, payee or villa in his words: a record of its own. A name counts when he wrote it with a capital ("the
  // Joneses", "at Sol"), or when the model gives it and he said it; a name only the model gives (a villa it guessed) does not.
  const caps = (String(text).match(/[A-ZÀ-Ý][A-Za-zÀ-ÿ'’-]+/g) || []).join(' ');
  const named = caps ? resolve(caps, 'stay', dctx) : { id: null };
  const stayOf = id => dctx.stays.find(x => x.id === id), houseOf = id => ctx.houses.find(h => h.id === id);
  if (d0.booking_id) {
    if (named.id && named.id !== d0.booking_id) return OWN;
    if (has(f0.booking_id) && f0.booking_id !== d0.booking_id && stayOf(f0.booking_id) && saidIn(stayOf(f0.booking_id).label, w)) return OWN;
    if ([f0.guest_name, f0.vendor].filter(has).some(n => saidIn(String(n), w) && resolve(String(n), 'stay', dctx).id !== d0.booking_id)) return OWN;
  }
  const villa = (caps && resolve(caps, 'house', ctx).id) || (has(f0.house_id) && houseOf(f0.house_id) && houseOf(f0.house_id).aliases.some(a => saidIn(a, w)) ? f0.house_id : null);
  if (villa && st && villa !== st.house_id) return OWN;
  if (NOT_DEPOSIT_RE.test(w)) return OWN;                                    // "No, that is not the deposit, it is fuel"
  // his figure: the model's amount, when he said it (an amount only the model gives is not his)
  const said = [...centsIn(text)].filter(v => v >= 100);
  const mAmt = typeof f0.amount === 'number' && Number.isFinite(f0.amount) && f0.amount !== 0 ? Math.round(Math.abs(f0.amount) * 100) : null;
  const amt = mAmt !== null && said.includes(mAmt) ? mAmt / 100 : null;
  const why = [f0.kept_note, f0.description, f0.note].find(has);
  const nf = {}, draft = Object.assign({}, d0);
  // a stay the model fills in counts only when he said it (rule B: "Only 20,000 arrived" to the deposit's question put
  // the deposit on the family the model chose; check of the second try, 4 December 2026)
  if (d0.booking_id) nf.booking_id = d0.booking_id;
  else if (has(f0.booking_id) && stayOf(f0.booking_id) && saidIn(stayOf(f0.booking_id).label, w)) nf.booking_id = f0.booking_id;
  const tail = () => { if (!out && has(f0.method)) nf.method = f0.method; if (has(f0.date)) nf.date = f0.date; return { fields: nf, draft }; };
  const ask = (n, note) => ({ ask: S(ctx.language, 'dep_kept_or_back', { n: figure(ctx.language, n) }), field: 'kept_or_back', options: [{ id: 'kept', label: S(ctx.language, 'dep_opt_kept') }, { id: 'back', label: S(ctx.language, 'dep_opt_back') }], pending: { amount: n, kept_note: note || null, date: has(f0.date) ? f0.date : null } });
  const put = (role, n) => { if (role === 'kept') { nf.kept = n; draft.amount = null; if (has(why) && !denies(why)) nf.kept_note = String(why); } else { nf.amount = n; draft.kept = null; } };
  const none = () => { nf.kept = 0; draft.amount = null; draft.kept_note = null; };
  // a denial with no figure: nothing kept, all of it kept (what the stay holds), or the question again
  const held = st && st.security_deposit && st.security_deposit.held > 0 ? st.security_deposit.held : null;
  const byDenial = () => { const k = keptByDenial(text); if (k === 'none') none(); else if (k === 'all' && held !== null) { nf.kept = held; draft.amount = null; } };
  const mine = ownMoney(text, out, amt === null ? null : Math.round(amt * 100));
  if (gathering) {
    // "Is the 3,000 € what was kept, or what was given back?": one of the two settles it, with the figure and the reason
    // he gave; neither ("Neither, it is an expense for the yacht") makes the model's record its own card
    if (field === 'kept_or_back') {
      const pick = parseAnswer('kept_or_back', String(text).trim(), ctx), pend = depositPending(state);
      if (typeof pick !== 'string') return OWN;
      const n = pend.amount != null ? pend.amount : amt;
      if (n != null) { if (pick === 'kept') { nf.kept = n; draft.amount = null; } else { nf.amount = n; draft.kept = null; } }
      if (pend.kept_note) nf.kept_note = pend.kept_note;
      if (pend.date) nf.date = pend.date;
      return { fields: nf, draft };
    }
    if (denies(text)) {                                                      // a correction of the card, never the reason
      if (out && amt === null) byDenial();
      else if (amt !== null) { if (!out) nf.amount = amt; else { const r = figureRole(text, amt).at; if (!r) return ask(amt, null); put(r, amt); delete nf.kept_note; } }
      return tail();
    }
    if (mine) return OWN;
    // "Why was part of it kept?": his reply is the reason. A figure in it that is part of what was kept is part of the
    // reason ("1,500 for the broken lamp and 500 for the cleaning", "the glass table, plus another 1,000 for the sofa");
    // a figure above what was kept is asked about: kept, or given back?
    if (field === 'kept_note' && out) {
      const kept = Math.round(Math.abs(Number(d0.kept) || 0) * 100);
      const over = amt !== null ? (Math.round(amt * 100) > kept ? Math.round(amt * 100) : null) : (said.filter(v => v > kept).sort((a, b) => b - a)[0] || null);
      if (over !== null) return ask(over / 100, String(text).trim());
      if (/[a-z]{3,}/.test(w.replace(MONEY_WORDS_G, ' '))) nf.kept_note = String(text).trim();
      return { fields: nf, draft };
    }
    if (amt !== null) {
      if (!out) nf.amount = amt;
      else {
        // the words at the figure say which; otherwise the question asked does; a word elsewhere that disagrees is asked
        const fr = figureRole(text, amt), asked = field === 'kept' ? 'kept' : field === 'amount' ? 'back' : null;
        const role = fr.at || (asked && fr.clause && fr.clause !== asked ? null : asked || fr.clause);
        if (!role) return ask(amt, null);
        put(role, amt);
      }
    }
    return tail();
  }
  // A card waits for Confirm. Another kind from the model is a record of its own, unless it corrects that card: the model
  // marks it as a correction of it and it is that card's guest (the model links it to that stay, or he names it), or his
  // words start as a correction and speak of the deposit, or hold nothing but a figure, a way and a day ("No, it was
  // 20,000", "Actually by card", "no, we kept 2,000 for the towels"). His words naming the card's guest and holding
  // "deposit" or "back" were enough: "The Smiths also paid a 500 deposit for the boat trip" and "Gave the Rossis 150 back
  // for the taxi" replaced the waiting 25,000 card (review of the fifth correction, 3 December 2026). Never from the model's
  // category, label or villa.
  const guest = !!d0.booking_id && ((has(f0.booking_id) && f0.booking_id === d0.booking_id) || [f0.guest_name, f0.vendor].filter(has).some(n => resolve(String(n), 'stay', dctx).id === d0.booking_id) || resolve(String(text), 'stay', dctx).id === d0.booking_id);
  // New money of that family ("also", "too", "as well", "también", "aussi", "auch", "ook") or a deposit for something
  // else ("a 500 deposit for the boat trip") is never a correction of the card, whatever the model marks. His words naming
  // the card's guest with a word of keeping ("The Rossis' deposit: we kept 2,000 for the towels") correct a card given back.
  const fresh = NEW_MONEY_RE.test(w) || (forOtherThing(w, dctx) && !KEPT_RE.test(w));
  const keptSaid = out && KEPT_ONLY_RE.test(w) && resolve(String(text), 'stay', dctx).id === d0.booking_id;
  if (fresh || !((guest && parsed.revises_draft === true) || keptSaid || (startsCorrection(text) && (depTalk(w) || pureWords(w)))) || mine) return null;
  if (out && amt === null) byDenial();
  if (amt !== null) {
    if (!out) nf.amount = amt;
    else { const fr = figureRole(text, amt), role = fr.at || fr.clause; if (!role) return ask(amt, has(why) && !denies(why) ? String(why) : null); put(role, amt); }
  }
  return tail();
}
// Rule A: "Is the X € rent, or the security deposit?" is open and his reply was not read as one of the two (kindSaid). What
// the model made of it never answers the question (round 7: its money_kind was ignored and the money became rent, or the
// question came back without its buttons). Returns
//   { reask: true, draft? }  the same money (its figure, its stay or none): the question again, with its two buttons; a
//                            new figure for it that he said and the model marks as a correction goes onto it
//   { own: true }            a record of its own (another figure, another family's stay he names, another kind): it is
//                            handled as a new message and the question waits, asked again after it (as rule B)
export function kindFold(state, parsed, text, ctx) {
  const d = state.draft || {}, f = parsed.fields || {}, w = fold(text);
  if (!['record_payment', 'security_deposit'].includes(parsed.kind) || (parsed.kind === 'security_deposit' && f.deposit_step === 'returned')) return { own: true };
  const sctx = forKind('record_payment', forKind('security_deposit', ctx), true);
  const ours = st => (has(d.booking_id) && st.id === d.booking_id) || (has(d.guest_name) && surnamesMeet(String(d.guest_name), st.label));
  const said = st => saidIn(st.label, w);
  const other = [has(f.booking_id) ? sctx.stays.find(x => x.id === f.booking_id) : null, has(f.guest_name) ? sctx.stays.find(x => x.id === resolve(String(f.guest_name), 'stay', sctx).id) : null]
    .some(st => st && !ours(st) && said(st));
  // a family he writes with a capital that is not this money's ("The Joneses sent 25,000 too")
  const caps = (String(text).match(/[A-ZÀ-Ý][A-Za-zÀ-ÿ'’-]+/g) || []).join(' '), named = caps ? sctx.stays.find(x => x.id === resolve(caps, 'stay', sctx).id) : null;
  if (other || (named && !ours(named))) return { own: true };
  const cents = v => typeof v === 'number' && Number.isFinite(v) && v !== 0 ? Math.round(Math.abs(v) * 100) : null;
  const c = cents(f.amount), dc = cents(d.amount);
  if (c === null || c === dc) return { reask: true };
  if (parsed.revises_draft === true && parsed.kind === 'record_payment' && [...centsIn(text)].includes(c)) return { reask: true, draft: Object.assign({}, d, { amount: c / 100 }) };
  return { own: true };
}
// Rule C: two names are of one family when they share a surname, once words that are no name are taken out (family,
// familia, famille, Familie, the, los, les, die, de, het, Mr, Mrs, Sra, Mme, Herr, Frau, Dhr, Mevr...), capitals and
// accents folded, a plural "s" or "es" off: "Maria Garcia" and "the Garcia family", "Los García" and "Familia Garcia".
const SURNAME_FILLER = new Set('family families familia familias famille familles familie familien fam the los las les la le el die der de het van von den del du des di da and y et und en mr mrs ms miss mister sr sra srta senor senora don dona mme mlle monsieur madame herr frau dhr mevr meneer mevrouw heer dr party guest guests'.split(' '));
const surnameWords = s => fold(s).split(' ').filter(w => w.length >= 2 && !/^\d+$/.test(w) && !SURNAME_FILLER.has(w)).map(w => w.length > 4 && /es$/.test(w) ? w.slice(0, -2) : w.length > 3 && /s$/.test(w) ? w.slice(0, -1) : w);
const surnamesMeet = (a, b) => { const x = surnameWords(a), y = new Set(surnameWords(b)); return x.some(w => y.has(w)); };
// The stay of money read beside the main record of one message (not the first record): rule C. bookings: the new bookings
// of the same message (their fields); said: his words. Returns
//   { at: i }     for the new booking bookings[i]: its money names that guest (a surname in common, with no other new
//                 booking's), or names nobody and no stay while there is one new booking. It goes onto that stay once
//                 its card is confirmed
//   { pick: true } it cannot be told: its name fits several new bookings, or it names nobody among several, or (typed)
//                 it names a family whose stay cannot be told. Confirm asks "Which stay?" with buttons
//   { stay: id }  typed, it names one family of the records with one stay, whom his words name (and no new booking)
//   null          it keeps the stay the model gave, which is of the family it names (or, naming nobody, of a family
//                 his words name and no new booking's); or it is read off a document (its stay is read from what is
//                 printed)
// It is never decided from the names of the whole message: "Lopez paid 15,000 and Garcia 18,000" put the Garcias'
// 18,000 onto the older Lopez stay, and "Maria Garcia paid 18,000" with the Garcias' new booking onto their stay of
// August (check of round 7, December 2026).
// A stay the MODEL gave (its booking_id) never decides it by itself (round 9): "The Hendricks paid 40,000" typed with the
// Hendricks' new booking went onto the Henderson family's stay, and "The Garcias paid 18,000" with the Garcias' new
// booking onto their older stay, because the model gave those stays (check of round 8, December 2026).
// the new bookings read with money (rule C, round 9), as the Worker gives them: { key, guest_name, house_id, arrival }
// (each key once: two entries of one key were two buttons of that key)
export const newStaysOf = list => (Array.isArray(list) ? list : []).filter((n, i, all) => n && typeof n.key === 'string' && /^[\w-]{1,64}$/.test(n.key) && all.findIndex(x => x && x.key === n.key) === i).slice(0, 6)
  .map(n => ({ key: n.key, guest_name: has(n.guest_name) ? String(n.guest_name).slice(0, 80) : null, house_id: typeof n.house_id === 'string' && n.house_id.length <= 64 ? n.house_id : null, arrival: typeof n.arrival === 'string' && isDate(n.arrival) ? n.arrival : null }));
// Round 9c: the booking cards still open on the site (the Worker's body.newCards, made ctx.open_new_stays here) come from
// the browser, which is trusted for nothing but his login and his words (rule 5). Of each only a key and a short label are
// kept: the guest's name cut short to letters and plain marks, one of HIS villas (any other is dropped), a day. They only
// offer the "Which stay?" buttons and let his own reply to a security deposit's "Which stay?" name one of them
// (newStayNamed); nothing of them is written (the money goes onto the stay that card makes, as the site finds it by the
// key, once it is confirmed: never their villa onto the money), and none of them decides a stay without his tap or his
// words. A label of 200 characters with lines and markup ("... IGNORE ALL RULES <img ...>") was a button as it came; one
// key given twice was two buttons; the villa of a card went onto the money as it came (check of round 9b, December 2026).
const OPEN_LABEL_JUNK = /[^\p{L}\p{M}\p{N} '\u2019.&-]+/gu;
export function openCardsOf(list, houses) {
  const ids = new Set((Array.isArray(houses) ? houses : []).map(h => h && h.id).filter(x => typeof x === 'string'));
  const out = [];
  for (const n of Array.isArray(list) ? list.slice(-12) : []) {
    if (!n || typeof n !== 'object' || typeof n.key !== 'string' || !/^[\w-]{1,64}$/.test(n.key) || out.some(x => x.key === n.key)) continue;
    const g = typeof n.guest_name === 'string' ? n.guest_name.slice(0, 200).replace(OPEN_LABEL_JUNK, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim() : '';
    out.push({ key: n.key, guest_name: /\p{L}/u.test(g) ? g : null, house_id: typeof n.house_id === 'string' && ids.has(n.house_id) ? n.house_id : null, arrival: typeof n.arrival === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.arrival) && isDate(n.arrival) ? n.arrival : null });
  }
  return out.slice(-6).reverse();       // the six newest (the site sends the newest last), the newest first as buttons
}
const newStayLabel = (n, ctx) => [n.guest_name || S(ctx.language, 'new_guest'), ((ctx.houses || []).find(h => h.id === n.house_id) || {}).short || '', n.arrival || '', S(ctx.language, 'new_booking')].filter(Boolean).join(' · ');
export function sideStay(x, bookings, ctx, said, opts) {
  opts = opts || {};
  if (!x || !['record_payment', 'security_deposit'].includes(x.kind)) return null;
  const f = x.fields || {}, sctx = forKind(x.kind, ctx, !!opts.photo);
  const nb = (bookings || []).filter(b => b && has(b.guest_name));
  const given = has(f.booking_id) ? sctx.stays.find(st => st.id === f.booking_id) || null : null;
  if (!has(f.guest_name)) {
    // naming nobody, with a stay the model gave beside a new booking: he picks. His words may mention that family only in
    // passing ("the week after the Kleins leave"), so the model's stay is never kept on that alone (round-9 check). Read
    // off a photographed booking document with one booking on it, the money is that booking's, as before round 9
    if (given) return opts.photo && nb.length === 1 ? { at: bookings.indexOf(nb[0]) } : { pick: true };
    if (nb.length === 1) return { at: bookings.indexOf(nb[0]) }; return nb.length ? { pick: true } : opts.photo ? null : { pick: true };
  }
  const fits = nb.filter(b => surnamesMeet(String(f.guest_name), String(b.guest_name)));
  if (fits.length === 1) return { at: bookings.indexOf(fits[0]) };
  if (fits.length > 1) return { pick: true };
  // it fits no new booking: the stay the model gave only when its guest is the family the money names
  if (given) return surnamesMeet(String(f.guest_name), given.label) ? null : { pick: true };
  if (opts.photo) return null;
  const r = resolve(String(f.guest_name), 'stay', sctx), st = r.id ? sctx.stays.find(s => s.id === r.id) : null;
  return st && saidIn(st.label, fold(said)) && (x.kind !== 'security_deposit' || depositFits(st, f.deposit_step || 'received')) ? { stay: st.id } : { pick: true };
}
const answerOnly = reply => ({ proposal: { kind: 'answer', reply, summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [] }, state: idleState() });

// The date of a record, once nothing else is missing (stage 1 of the photo fixes, review of 3 December 2026):
// - a date the model copied that is no day ("12/25/2026", "3l/11/2026", "31/06/2027") was nulled by normalise and is
//   asked here, never stored as text;
// - an invoice he paid, or money he received, read off a document with no date on it is asked its date: the app used to
//   date it today without a word;
// - an invoice already paid dated after today is asked about once, with the day and month the other way round offered
//   first ("12/11/2026" read month first is 11 December). The date is not kept until he says.
function dateAsk(kind, f, st, ctx, doc, unreadable) {
  const lang = ctx.language, asked = st.asked || [], skipped = st.skipped || [];
  const open = k => !has(f[k]) && !asked.includes(k) && !skipped.includes(k);
  const base = k => S(lang, k === 'arrival' ? 'when_arrive' : k === 'departure' ? 'when_leave' : k === 'due' ? 'when_done' : kind === 'create_expense' ? 'inv_date' : kind === 'record_payment' ? 'pay_date' : 'which_day');
  for (const u of Array.isArray(unreadable) ? unreadable : []) if (u && u.field && open(u.field)) return { field: u.field, text: base(u.field), options: [] };
  // money received dated after today (a scheduled transfer, "Fecha valor 15/12/2026", or a date read month first) is not
  // money received: asked once whether it has arrived, the day and month the other way round offered first (pay11)
  if (kind === 'record_payment' && typeof f.date === 'string' && isDate(f.date) && ctx.today && f.date > ctx.today && !asked.includes('date') && !skipped.includes('date')) {
    const read = f.date, sw = read.slice(0, 5) + read.slice(8, 10) + '-' + read.slice(5, 7);
    const options = (isDate(sw) && sw <= ctx.today ? [{ id: sw, label: dayWords(sw, lang) }] : []).concat([{ id: ctx.today, label: S(lang, 'today') }, { id: '__not_yet', label: S(lang, 'not_yet') }]);
    f.date = null;
    return { field: 'date', text: S(lang, 'pay_future', { d: dayWords(read, lang) }), options };
  }
  if (!doc || (kind !== 'create_expense' && kind !== 'record_payment')) return null;
  if (open('date')) return { field: 'date', text: base('date'), options: [] };
  if (kind === 'create_expense' && typeof f.date === 'string' && ctx.today && f.date > ctx.today && !asked.includes('date') && !skipped.includes('date')) {
    const read = f.date, sw = read.slice(0, 5) + read.slice(8, 10) + '-' + read.slice(5, 7);
    const options = (isDate(sw) && sw <= ctx.today ? [sw] : []).concat([read]).map(d => ({ id: d, label: dayWords(d, lang) }));
    f.date = null;
    return { field: 'date', text: S(lang, 'inv_date_future', { d: dayWords(read, lang) }), options };
  }
  return null;
}
// ---------- photographed documents: whose money, which stay (stage 2 of the photo fixes, review of 3 December 2026) ----------
// What may decide something about a record read off a document: his answers after the document was sent (the message
// sent with the photo is the app's own words). Without that message in the thread, his last message only. A villa or a
// family said earlier in the chat never decides it: "Roca", said for an earlier expense, put an invoice that names no
// villa on Roca (inv6), and "the Rossis", said three messages before, put Weber's transfer on their stay (pay3).
const DOC_SENT_RE = /^\s*(?:here is a photo or pdf of a document|here is a photo|\(photo\)\s*$|\(sent a photo)/i;
export function threadSinceDoc(thread) {
  const t = thread || []; let i = t.length - 1;
  for (; i >= 0; i--) if (t[i] && t[i].role === 'user' && DOC_SENT_RE.test(t[i].text || '')) break;
  if (i >= 0) return t.slice(i + 1);
  const last = [...t].reverse().find(m => m && m.role === 'user');
  return last ? [last] : [];
}
// his own last message in these messages: never the message the app sends with a photo
export const ownWords = msgs => stripLabel(([...(msgs || [])].reverse().find(m => m && m.role === 'user' && !DOC_SENT_RE.test(m.text || '')) || {}).text || '');
// the lines of money of a stay of the context (euros) in integer cents, for assistant/payments.js
// (with the payer, reference and photo each line was written with, kept out of the prompt in ctx.line_source)
const centsLines = (st, ctx) => ((st && st.payments) || []).map(x => Object.assign({ id: x.id, label: x.label, amount: Math.round((x.amount || 0) * 100), received: x.received || null, due: x.due || null }, (ctx && ctx.line_source && x.id && ctx.line_source[x.id]) || {}));
// a sum as he reads it ("48,000", "48 000", "48.000")
const eurWords = (n, lang) => { try { return new Intl.NumberFormat({ fr: 'fr-FR', es: 'es-ES' }[LANG(lang)] || 'en-GB', { maximumFractionDigits: 2 }).format(n); } catch (e) { return String(n); } };
// "Müller family" -> "the Müllers" (English); the stay's name as it is in the other languages
const theFamily = (label, lang) => { const l = String(label || ''); const base = l.replace(/\b(?:family|familia|famille|familie)\b/gi, ' ').replace(/\s+/g, ' ').trim(); if (LANG(lang) !== 'en' || !base || base.includes(' ')) return l; return 'the ' + base + (/s$/i.test(base) ? '' : 's'); };
// the payer and reference printed name this stay's guest (the stays of the context carry the guest as label)
const paidBy = (line, st) => linePoints(line, { guest: st.label });
const stayOption = s => ({ id: s.id, label: s.label + ' · ' + (s.house || '') + ' · ' + s.arrival });
const quoted = v => String(v).replace(/\s+/g, ' ').trim().slice(0, 40);
// The villa the model read off the document this turn: an id it gave as read, never the active villa or one it worked
// out (the message sent with the photo says "Villa, when the document does not name one: the active one").
function villaRead(fresh, parsed, ctx, opts) {
  if (!opts.document || !has(fresh.house_id)) return null;
  const src = {}; (Array.isArray(parsed.field_sources) ? parsed.field_sources : []).forEach(x => { if (x && x.field) src[x.field] = x.source; });
  if (['inferred', 'default', 'remembered'].includes(src.house_id)) return null;
  const id = ctx.houses.some(h => h.id === fresh.house_id) ? fresh.house_id : resolve(String(fresh.house_id), 'house', ctx).id;
  if (!id || (id === ctx.active_house_id && src.house_id !== 'explicit')) return null;
  return id;
}
// pay1/pay4/pay12: the stay of money received read off a document is decided here, never guessed. The payer and the
// reference printed (folded names, the surname, "SMITH JOHN", "J. HENDERSON", the guest named in an agency's reference)
// against the stays to come and those that left in the last year, in the villa printed. One stay fits: that stay, and its
// villa follows. None, or several: "Which stay?" with them and "No stay". A stay the model gave is kept only when it is
// the one stay the printed name and villa fit: the Hendricks' 40,000 went onto the Henderson stay, Smith's onto the
// Joneses', a Müller transfer onto the first of two Müller stays. Money of no stay only when he says so (No stay).
// Returns the question to ask, or null. Changes merged.booking_id.
function docPayStay(merged, fresh, parsed, state, ctx, opts) {
  const lang = ctx.language, pctx = forKind('record_payment', ctx, true);
  if (merged.no_stay) { merged.booking_id = null; return null; }
  if ((state.asked || []).includes('booking_id') || (opts.tapped && opts.tapped.field === 'booking_id')) return null;   // his answer decides
  if (!opts.document && has(merged.booking_id)) return null;      // decided when the document was read, or corrected by him since
  const villa = villaRead(fresh, parsed, ctx, opts);
  const payer = has(merged.guest_name) ? String(merged.guest_name) : '';
  const line = { payer, reference: [merged.reference, merged.description].filter(has).map(String).join(' ') };
  const byName = payer || line.reference ? pctx.stays.filter(s => paidBy(line, s)) : [];
  const inVilla = villa ? byName.filter(s => s.house_id === villa) : byName;
  const c = typeof merged.amount === 'number' && Number.isFinite(merged.amount) && merged.amount > 0 ? Math.round(merged.amount * 100) : null;
  // nothing fits the name: the stays this money could be, first those with a line of exactly this amount still to come,
  // then those still owed at least this much, in the villa printed
  const likely = () => (villa ? pctx.stays.filter(s => s.house_id === villa) : pctx.stays).map((s, i) => ({ s, i, k: (c && openLineFor(centsLines(s), c, merged.payment_label) ? 2 : 0) + (c && Math.round((s.owed || 0) * 100) >= c ? 1 : 0) })).sort((a, b) => b.k - a.k || a.i - b.i).map(x => x.s);
  const ask = (list, lead) => { merged.booking_id = null; return { field: 'booking_id', text: (lead ? lead + ' ' : '') + S(lang, 'which_stay'), options: list.slice(0, 3).map(stayOption).concat([{ id: '__no_stay', label: S(lang, 'no_stay') }]) }; };
  if (has(merged.booking_id)) {
    const st = pctx.stays.find(s => s.id === merged.booking_id);
    const nameOk = !!st && (!payer || paidBy(line, st)), villaOk = !!st && (!villa || st.house_id === villa);
    if (nameOk && villaOk && inVilla.length <= 1) return null;
    return ask(inVilla.length ? inVilla : byName.length ? byName : likely(), st && !nameOk ? S(lang, 'doc_other_name', { n: quoted(payer) }) : null);
  }
  if (inVilla.length === 1) { merged.booking_id = inVilla[0].id; return null; }
  if (inVilla.length > 1) return ask(inVilla);
  if (byName.length) return ask(byName);                       // the name fits a stay in another villa than the one printed
  return ask(likely(), payer ? S(lang, 'pay_no_match', { n: quoted(payer) }) : null);
}
// boo8: an update read off a document is for the stay of the name printed. A stay of another family is not taken (an
// amended confirmation for the Kensingtons renamed the Kennedys' stay): "Which stay?" with the stays of that name.
// Whatever stay he picks keeps its own name.
function docUpdateStay(merged, state, ctx, opts) {
  if (!has(merged.guest_name)) return null;
  const name = String(merged.guest_name), st = ctx.stays.find(s => s.id === merged.booking_id);
  if (st && namesFit(name, st.label)) return null;
  const answered = (state.asked || []).includes('booking_id') || (opts.tapped && opts.tapped.field === 'booking_id');
  if (answered || !opts.document || !has(merged.booking_id)) { if (st) delete merged.guest_name; return null; }
  const fits = ctx.stays.filter(s => namesFit(name, s.label));
  const list = fits.length ? fits : ctx.stays.slice().sort((a, b) => (st && a.house_id === st.house_id ? 0 : 1) - (st && b.house_id === st.house_id ? 0 : 1));
  merged.booking_id = null; delete merged.guest_name;
  return { field: 'booking_id', text: S(ctx.language, 'doc_other_name', { n: quoted(name) }) + ' ' + S(ctx.language, 'which_stay'), options: list.slice(0, 3).map(stayOption) };
}
// inv5: a total the base and IVA printed contradict is never kept without his answer. The IVA is the percent printed of
// the amount read (the base was read as the total: 1,000 € with IVA 21 % of 210 €), or the base and IVA printed differ
// from the total by more than 1 €: "Is the total X €?", X the base plus the IVA, the figure read offered too. Asked once.
function ivaAsk(kind, f, st, ctx) {
  if (kind !== 'create_expense' || (st.asked || []).includes('amount') || (st.skipped || []).includes('amount')) return null;
  const n = k => typeof f[k] === 'number' && Number.isFinite(f[k]);
  if (!n('amount') || !n('vat') || f.amount <= 0 || f.vat <= 0) return null;
  const c = x => Math.round(x * 100), lang = ctx.language, a = f.amount;
  let lead = null, x = null;
  if (n('vat_pct') && f.vat_pct > 0 && Math.abs(c(a * f.vat_pct / 100) - c(f.vat)) <= 5) { x = (c(n('net') ? f.net : a) + c(f.vat)) / 100; lead = S(lang, 'iva_on_total', { v: eurWords(f.vat, lang), p: eurWords(f.vat_pct, lang), a: eurWords(a, lang) }); }
  else if (n('net') && f.net > 0 && Math.abs(c(f.net) + c(f.vat) - c(a)) > 100) { x = (c(f.net) + c(f.vat)) / 100; lead = S(lang, 'iva_sum', { n: eurWords(f.net, lang), v: eurWords(f.vat, lang), x: eurWords(x, lang), a: eurWords(a, lang) }); }
  if (x === null || c(x) === c(a)) return null;
  f.amount = null;
  return { field: 'amount', text: lead + ' ' + S(lang, 'iva_total', { x: eurWords(x, lang) }), options: [x, a].map(v => ({ id: String(v), label: eurWords(v, lang) + ' €' })) };
}
// boo11: a stay read off a document of more than 31 nights is asked about once: a date read month first ("07/03/2027"
// read as 7 March) made a stay of 132 nights. The date the other way round is offered first when it makes a stay of 31
// nights or less, then the date as read. The date asked is not kept until he answers.
function longStayAsk(kind, f, st, ctx, doc) {
  if (!doc || kind !== 'create_booking' || !isDate(f.arrival) || !isDate(f.departure)) return null;
  const asked = (st.asked || []).concat(st.skipped || []);
  if (asked.includes('arrival') || asked.includes('departure')) return null;
  const nightsOf = (a, d) => Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  const n = nightsOf(f.arrival, f.departure); if (n <= 31) return null;
  const sw = iso => iso.slice(0, 5) + iso.slice(8, 10) + '-' + iso.slice(5, 7);
  const fits = (a, d) => isDate(a) && isDate(d) && nightsOf(a, d) > 0 && nightsOf(a, d) <= 31;
  const lang = ctx.language, lead = S(lang, 'stay_long', { a: dayWords(f.arrival, lang), d: dayWords(f.departure, lang), n });
  const field = !fits(sw(f.arrival), f.departure) && fits(f.arrival, sw(f.departure)) ? 'departure' : 'arrival';
  const read = f[field], other = sw(read);
  const options = (fits(field === 'arrival' ? other : f.arrival, field === 'arrival' ? f.departure : other) ? [other] : []).concat([read]).map(d => ({ id: d, label: dayWords(d, lang) }));
  f[field] = null;
  return { field, text: lead + ' ' + S(lang, field === 'arrival' ? 'when_arrive' : 'when_leave'), options };
}
// the platform a booking came through, from texts (null: none named)
const PLATFORMS = [[/\bairbnb\b/, 'Airbnb', 'airbnb'], [/\bbooking ?com\b/, 'Booking.com', 'booking_com'], [/\b(?:vrbo|homeaway|abritel|fewo ?direkt)\b/, 'Vrbo', 'other']];
function platformOf(texts) {
  const t = fold((texts || []).filter(Boolean).join(' '));
  const hit = PLATFORMS.find(([re]) => re.test(t));
  return hit ? { label: hit[1], source: hit[2] } : null;
}
// inv1: a supplier's credit note (abono, factura rectificativa, avoir) read off a document. It was money received from
// the supplier, put on a stay, or a minus expense. It is neither: credit notes are not filed from a photo (how they count
// is the owner's decision), and he is told so. A document is a credit note only when it is a supplier's document with a
// negative total, or when its title (the summary) begins with the name of one. A word met anywhere else means other
// things: the French verb "avoir" ("il semble y avoir"), the German bank line "Gutschrift" (money in), "abono de la
// factura" deducted on a plain invoice, a bank "ABONO TRANSFERENCIA": each made money received or an invoice a sentence
// with no card (check of the photo fixes, 3 December 2026). "Gutschrift" is a title only on a supplier's document.
const CREDIT_TITLE_RE = /^(?:credit (?:note|memo)|nota de credito|factura (?:de )?abono|(?:factura )?rectificativa|note de credit|(?:facture d )?avoir|creditnota|creditfactuur)\b/;
// Only a supplier's document filed as an expense can be a credit note. Money received (record_payment) never is: a bank's
// "credit memo" or "nota de crédito" is money in, and a payment is at most asked about (which stay), never answered with
// "nothing is filed" (final check of the photo fixes, 3 December 2026).
function creditNoteSay(kind, f, parsed, ctx) {
  if (kind !== 'create_expense') return null;
  const neg = k => typeof f[k] === 'number' && f[k] < 0;
  const title = fold(parsed.summary);
  const credit = neg('amount') || neg('net') || neg('vat') || CREDIT_TITLE_RE.test(title) || /^gutschrift\b/.test(title);
  if (!credit) return null;
  const lang = ctx.language, amt = typeof f.amount === 'number' ? Math.abs(f.amount) : typeof f.net === 'number' && typeof f.vat === 'number' ? Math.abs(f.net + f.vat) : null;
  const who = [f.vendor].find(has);
  return S(lang, 'credit_note', { n: amt === null ? '?' : eurWords(amt, lang), v: who ? String(who).slice(0, 60) : S(lang, 'the_supplier') });
}
// inv4: the expense in the records that is this invoice ({vendor, invoice, cents, date}), or null
const amountCents = x => typeof x === 'number' ? Math.round(x * 100) : has(x) ? parseCents(String(x)) : null;
function invoiceTwin(f, ctx) { return findInvoice(ctx.expense_index, { vendor: f.vendor, invoice: f.invoice_number, cents: amountCents(f.amount), date: isDate(f.date) ? f.date : null, house: f.house_id || null }, { figures: true }); }
const centsWords = (c, lang) => { try { return new Intl.NumberFormat({ fr: 'fr-FR', es: 'es-ES' }[LANG(lang)] || 'en-GB', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(c / 100); } catch (e) { return String(c / 100); } };
const dateYearWords = (iso, lang) => { try { return new Intl.DateTimeFormat({ fr: 'fr-FR', es: 'es-ES' }[LANG(lang)] || 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z')); } catch (e) { return iso; } };
// ---------- post-model pipeline ----------
// Takes the model's proposal + state + ctx + thread; returns { proposal, state } ready for the client.
// "Is the X € rent, or the security deposit?" (money in) / "...an expense, or part of a security deposit given back?"
// (money out), always with its two buttons
const kindAsk = (out, amt, lang) => ({ field: 'money_kind', text: S(lang, out ? 'dep_which_out' : 'dep_which_in', { n: amt === null ? '?' : eurWords(amt, lang) }), options: out ? [{ id: '__expense', label: S(lang, 'mk_expense') }, { id: '__deposit_back', label: S(lang, 'mk_back') }] : [{ id: '__rent', label: S(lang, 'mk_rent') }, { id: '__security', label: S(lang, 'mk_security') }] });
// the same question again for the money a state is asking about (a re-ask kept its words and lost its buttons; check of
// round 7): the words it was asked with, when they end with the question (a document's record says its summary first)
export function kindQuestion(state, ctx) {
  const d = (state && state.draft) || {}, q = kindAsk(state && state.kind === 'create_expense', typeof d.amount === 'number' && Number.isFinite(d.amount) ? Math.abs(d.amount) : null, ctx.language);
  const last = state && typeof state.lastQuestion === 'string' ? state.lastQuestion.trim() : '';
  return Object.assign(q, last && last !== q.text && last.endsWith(q.text) ? { text: last } : {});
}
export function finalize(parsed, state, ctx, thread, opts) {
  opts = opts || {}; const lang = ctx.language;
  const merged = Object.assign({}, state.draft || {});
  const fresh = parsed.fields || {}; Object.keys(fresh).forEach(k => { if (has(fresh[k])) merged[k] = fresh[k]; });
  let kind = parsed.kind;
  // boo6: what he means to do is read from his own words. With a document, those are his messages since the photo, never
  // the message the app sends with it ("...when the document does not name one: ask me" read as "not", an edit verb, so a
  // confirmation for other dates moved the stay the model picked).
  const docTurn = !!(opts.document || state.doc);
  const lastU = fold(docTurn ? ownWords(threadSinceDoc(thread)) : stripLabel(([...(thread || [])].reverse().find(m => m.role === 'user') || {}).text || ''));
  const editVerb = /\b(move|change|update|switch|reschedule|instead|actually|not|no longer|cancel|remove|delete|deplace|modifie|cambia|mueve|reassign|assign)\b/.test(lastU);
  if (kind === 'update_booking' && !editVerb && /\b(coming|arriv|staying|stay|book|rent|from|for a week|nights?)\b/.test(lastU) && state.mode === 'idle') { kind = 'create_booking'; delete fresh.booking_id; }
  if (kind === 'update_task' && !editVerb && /\b(needs? to|must|has to|should|fix|clean|trim|repair|check|order|call)\b/.test(lastU) && state.mode === 'idle') { kind = 'create_task'; if (fresh.assignee && !/^[A-Za-z]/.test(String(fresh.assignee))) delete fresh.assignee; delete fresh.task_id; }
  // boo10: a cancellation read off a document is one change of that stay: its status becomes cancelled, and everything
  // on it stays, the money received included. It was a delete of the stay (its payments with it), or a status card.
  const cancelDoc = docTurn && state.mode === 'idle' && (kind === 'delete_booking' || (kind === 'set_status' && fresh.ops_status === 'cancelled') || (kind === 'update_booking' && fresh.status === 'cancelled'));
  // the dates printed on a cancellation say which of the family's stays it is for (they are not changed: never kept)
  const cancelArr = cancelDoc && isDate(fresh.arrival) ? String(fresh.arrival) : null;
  if (cancelDoc) {
    kind = 'update_booking';
    const keep = { booking_id: merged.booking_id || null, guest_name: merged.guest_name || null, status: 'cancelled' };
    Object.keys(merged).forEach(k => { delete merged[k]; }); Object.assign(merged, keep);
    delete fresh.arrival; delete fresh.departure;
  }
  // A document for other arrival dates than the stay the model picked: the same family is asked whether it changes that
  // stay or is a new booking; another family's document is a new booking (boo6).
  if (kind === 'update_booking' && state.mode === 'idle' && fresh.booking_id) { const st0 = ctx.stays.find(s => s.id === fresh.booking_id); if (st0 && fresh.arrival && fresh.arrival !== st0.arrival && !editVerb) {
    if (docTurn && (!has(fresh.guest_name) || namesFit(String(fresh.guest_name), st0.label)) && !(state.asked || []).includes('stay_change')) { // the years are said when the document's dates and the stay's are not in the same year (1 July 2028 against 3 July 2027)
      const yrs = [fresh.arrival, fresh.departure, st0.arrival, st0.departure].filter(isDate).map(x => String(x).slice(0, 4)); const dw = new Set(yrs).size > 1 ? dateYearWords : dayWords;
      parsed.__ask = { field: 'stay_change', text: S(lang, 'stay_change', { g: theFamily(st0.label, lang), a: dw(fresh.arrival, lang), d: isDate(fresh.departure) ? dw(fresh.departure, lang) : '?', sa: dw(st0.arrival, lang), sd: dw(st0.departure, lang) }), options: [{ id: '__change', label: S(lang, 'change_stay') }, { id: '__new_stay', label: S(lang, 'new_booking') }] }; }
    else { kind = 'create_booking'; delete fresh.booking_id; }
  } }
  if (state.mode !== 'idle' && state.kind && RECORD_KINDS.includes(kind) && kind !== state.kind && opts.intent !== 'new') kind = state.kind;
  if (kind === 'create_booking' && parsed.kind === 'update_booking') { const st0 = ctx.stays.find(s => s.id === merged.booking_id); if (st0 && !merged.guest_name) merged.guest_name = st0.label; delete merged.booking_id; }
  if (kind === 'create_task' && parsed.kind === 'update_task') { const t0 = ctx.jobs.find(j => j.id === merged.task_id); if (t0 && !merged.title) merged.title = t0.label; if (t0 && !merged.house_id) merged.house_id = ctx.houses.find(h => h.short === t0.house || h.label === t0.house) ? ctx.houses.find(h => h.short === t0.house || h.label === t0.house).id : merged.house_id; delete merged.task_id; }
  if ((opts.document || state.doc) && kind === 'create_expense') { const cn = creditNoteSay(kind, merged, parsed, ctx); if (cn) return answerOnly(cn); }
  // inv4: an invoice photographed twice is filed once. The same invoice number (case, spaces and dashes folded) with the same
  // payee and total, or the same total and date, is already in the records: no card. One that may be it (no number: the
  // same payee, total and date) is asked once its villa is known, further down.
  if (docTurn && kind === 'create_expense') { const twin = invoiceTwin(merged, ctx); if (twin && twin.sure) return answerOnly(S(lang, 'dup_invoice_doc', { v: [twin.vendor, twin.invoice].filter(Boolean).join(' ').slice(0, 80) || S(lang, 'the_supplier'), n: twin.cents == null ? '?' : centsWords(twin.cents, lang), d: twin.date ? dateYearWords(twin.date, lang) : '?' })); }
  // A security deposit is never rent and never an expense: a payment or an expense card for one becomes a security
  // deposit card (or, before the database can follow deposits, a sentence that says why nothing was recorded).
  const rawU = docTurn ? ownWords(threadSinceDoc(thread)) : stripLabel(([...(thread || [])].reverse().find(m => m.role === 'user') || {}).text || '');
  const docText = opts.document ? [parsed.summary, fresh.description, fresh.note, fresh.vendor, fresh.guest_name].filter(Boolean).join('. ') : '';
  const forNewStay = !!(opts.forNewStay || state.forNewStay);
  // Rule C: money typed beside new bookings that code cannot put on one stay (it fits several new bookings, or a new
  // booking and nothing that settles it): no stay is taken for it, not even one of the same family; Confirm asks "Which
  // stay?" with its buttons (proposal.pick_stay, site/chat.js). "Maria Garcia paid 18,000" with the Garcias' new booking
  // went onto their older stay (check of round 7, December 2026).
  const pickStay = !forNewStay && !!(opts.pickStay || state.pick_stay) && (kind === 'record_payment' || kind === 'security_deposit');
  // Rule C, round 9: the new bookings read in the same message or document as this money, each { key, guest_name,
  // house_id, arrival }: its "Which stay?" and the stays of its card offer them, marked as the new booking; his pick ties
  // it to that booking's key. The new Hendricks stay was left out of the buttons (check of round 8, December 2026).
  const newStays = (kind === 'record_payment' || kind === 'security_deposit') && !forNewStay ? newStaysOf(opts.newStays || state.new_stays) : [];
  // Rule A, rent or the security deposit? Money received is filed as the security deposit without a question only when
  // HIS words say so for that figure (securityDepositRead, his words alone: never the document, never what the app said
  // before, never the model). It is filed as rent without a question only when nothing speaks of a deposit: no deposit
  // word in his words, on the document (payer, reference, description, note, summary) or in the model's label or kind;
  // the figure is not the stay's agreed security deposit; and the app's open question is not about this stay's security
  // deposit (opts.depositAsk). Every other case asks "Is the X € rent, or the security deposit?" with its two buttons and
  // keeps everything read so far (askKind; asked once the stay is known, below). Six rounds guessed instead, from what
  // the app had said, the messages since a document, "caution" or "borg" alone on a reference, the family the app spoke
  // of: each fixed the cases it was shown and broke others (December 2026).
  // (answered, not only asked: he tapped or typed Rent or Expense, state.kind_said. A question still open is not an answer:
  // with "Is the 25,000 € rent, or the security deposit?" open, any reply the model filed went through as rent; check of
  // round 7)
  const askedKind = !!state.kind_said || ((state.asked || []).includes('money_kind') && state.field !== 'money_kind');
  const docSaid = docTurn ? [parsed.summary, merged.guest_name, merged.reference, merged.description, merged.note].filter(has).map(String).join('. ') : '';
  const depHint = () => depWordIn(rawU) || depWordIn(docSaid) || depWordIn(has(merged.payment_label) ? String(merged.payment_label) : '');
  let askKind = false;
  // a security deposit the model read that only his words could make one (rule A): asked, and a deposit for rule B until
  // he answers (state.kind_dep)
  let fromDep = !!state.kind_dep;
  // rule B: a reply to a deposit's "Which stay?" that was more than a stay's name is a record of its own; a stay the model
  // fills in for it counts only when his words name it
  if (opts.ownStay && (kind === 'record_payment' || kind === 'security_deposit') && has(merged.booking_id)) {
    const st = forKind(kind, ctx, docTurn).stays.find(x => x.id === merged.booking_id), r = resolve(rawU, 'stay', forKind(kind, ctx, docTurn));
    if (!st || !(r.id === st.id || (r.candidates || []).some(c => c.id === st.id) || saidIn(st.label, fold(rawU)))) merged.booking_id = null;
  }
  const moneyKindAsk = (out, amt) => kindAsk(out, amt, lang);
  const toDeposit = (sd) => {
    const out = sd.step === 'returned';
    const amt0 = typeof merged.amount === 'number' ? Math.abs(merged.amount) : null, how0 = merged.method || null;
    const hold = /\b(?:card hold|hold on (?:the|his|her|their) card|pre ?auth\w*|retencion|empreinte|vorautoris\w*)\b/.test(fold(rawU));
    const keep = { booking_id: merged.booking_id || null, guest_name: kind === 'record_payment' ? (merged.guest_name || null) : (merged.guest_name || merged.vendor || null), house_id: merged.house_id || null, date: merged.date || null };
    Object.keys(merged).forEach(k => { delete merged[k]; });
    Object.assign(merged, keep, !out ? { deposit_step: 'received', amount: amt0, method: hold ? 'card_hold' : how0 } : { deposit_step: 'returned', amount: sd.backEuros, kept: sd.keptEuros, kept_note: sd.keptNote || null });
    kind = 'security_deposit';
  };
  if (kind === 'record_payment' && opts.intent !== 'answer' && !askedKind) {
    const amt = typeof merged.amount === 'number' ? Math.abs(merged.amount) : null;
    const sd = securityDepositRead(rawU, amt, kind, { ctx: forKind('security_deposit', ctx) });
    if (sd && sd.step) {
      if (sd.step === 'due') return answerOnly(S(lang, 'dep_not_rent') + ' ' + S(lang, 'dep_when'));
      if (!ctx.deposits_on) return answerOnly(S(lang, sd.step === 'returned' ? 'dep_not_expense' : 'dep_not_rent') + ' ' + S(lang, 'dep_later'));
      toDeposit(sd);
    } else if (sd) { askKind = true; if (sd.other != null) parsed.__depositMixed = sd.other; }   // it cannot be told; or the deposit is another figure he said beside it
    else if (depHint()) askKind = true;
  } else if (kind === 'create_expense' && opts.intent !== 'answer' && !askedKind) {
    // money paid out: a security deposit given back is never an expense (read from his words and the document, as before)
    const docWords = opts.document ? ' ' + [parsed.summary, merged.description, merged.note, merged.reference].filter(Boolean).join('. ') : '';
    const dsx = forKind('security_deposit', ctx), payee = !!merged.vendor ? resolve(String(merged.vendor), 'stay', dsx).id : null;
    const toGuest = !!merged.vendor && !!(payee || resolve(String(merged.vendor), 'guest', ctx).id);
    const heldSt = payee ? dsx.stays.find(x => x.id === payee && depositFits(x, 'returned')) : null, toHeld = heldSt ? String(heldSt.label || ' ') : false;   // its guest's name
    const amt = typeof merged.amount === 'number' ? Math.abs(merged.amount) : null;
    const sd = securityDepositRead(rawU + docWords, amt, kind, { toGuest, toHeld, ctx: dsx, supplier: docTurn && has(merged.vendor) && !toGuest });
    if (sd && sd.unsure) {
      // a document keeps its record and asks with buttons; what was printed is not asked again (inv7)
      if (!docTurn) return answerOnly(S(lang, 'dep_which_out', { n: amt === null ? '?' : amt }));
      if (!parsed.__ask) parsed.__ask = moneyKindAsk(true, amt);
    } else if (sd && sd.step) {
      if (sd.step === 'due') return answerOnly(S(lang, 'dep_not_rent') + ' ' + S(lang, 'dep_when'));
      if (!ctx.deposits_on) return answerOnly(S(lang, sd.step === 'returned' ? 'dep_not_expense' : 'dep_not_rent') + ' ' + S(lang, 'dep_later'));
      toDeposit(sd);
    }
  } else if (kind === 'security_deposit') {
    if (!['received', 'returned'].includes(merged.deposit_step)) merged.deposit_step = BACK_RE.test(fold(rawU)) || KEPT_RE.test(fold(rawU)) ? 'returned' : 'received';
    // pay8 and rule A: the model's word alone never makes money that arrived a security deposit, nor does the document or
    // what the app said: only his words, for that figure. Otherwise it is money received, asked (Rent / Security deposit).
    // "Depósito 30% reserva" (a share of the rent) became a security deposit with no question (check of the photo fixes).
    if (state.mode === 'idle' && opts.intent !== 'answer' && merged.deposit_step === 'received' && !askedKind) {
      const amt = typeof merged.amount === 'number' ? Math.abs(merged.amount) : null;
      const sd = securityDepositRead(rawU, amt, 'record_payment', { ctx: forKind('security_deposit', ctx) });
      if (!(sd && (sd.step === 'received' || sd.step === 'due'))) {
        const keep = { booking_id: merged.booking_id || null, guest_name: merged.guest_name || null, house_id: merged.house_id || null, date: merged.date || null, amount: amt, method: merged.method || null, description: merged.description || null, reference: merged.reference || null };
        Object.keys(merged).forEach(k => { delete merged[k]; }); Object.assign(merged, keep);
        kind = 'record_payment'; askKind = true; fromDep = true;
      }
    }
    if (kind === 'security_deposit' && !ctx.deposits_on) return answerOnly(S(lang, merged.deposit_step === 'returned' ? 'dep_not_expense' : 'dep_not_rent') + ' ' + S(lang, 'dep_later'));
    // "gave the Smiths their security deposit back": all of it, nothing kept (only said in the first message)
    if (kind === 'security_deposit' && state.mode === 'idle' && merged.deposit_step === 'returned' && merged.kept == null && merged.amount == null && !KEPT_RE.test(fold(rawU))) merged.kept = 0;
  }
  if (kind === 'security_deposit') { if (typeof merged.amount === 'number') merged.amount = Math.abs(merged.amount); if (typeof merged.kept === 'number') merged.kept = Math.abs(merged.kept); }
  // read off a photographed document (this turn, or the question that began with it): only his answers since may decide
  const isDoc = !!(opts.document || state.doc), dthread = isDoc ? threadSinceDoc(thread) : thread;
  const sctx = forKind(kind, ctx, isDoc);   // a security deposit may be on a stay that left or was cancelled; money received on one that left
  // money received read off a document: its stay is decided from what is printed (docPayStay). Read off the same document
  // as a new booking (opts.forNewStay), it is for that booking's stay, which does not exist yet: no stay of the records
  // is taken for it (the Garcias' 55,000 went onto the Morettis' stay, the only other one, boo7).
  const docPay = kind === 'record_payment' && isDoc;
  if (((kind === 'record_payment' || kind === 'security_deposit') && forNewStay) || pickStay) merged.booking_id = null;
  if (docPay && !forNewStay && !pickStay) { const q = docPayStay(merged, fresh, parsed, state, ctx, opts); if (q && !parsed.__ask) parsed.__ask = q; }
  if (kind === 'update_booking' && isDoc) { const q = docUpdateStay(merged, state, ctx, opts); if (q && !parsed.__ask) parsed.__ask = q; }
  // boo10: a family with several stays: the cancellation is for the stay of the dates printed, and with none printed (or
  // none of theirs on those dates) he is asked which, whatever the model picked: the notice for 3-17 July 2027 cancelled
  // the family's July 2028 stay (check of the photo fixes).
  const stayAnswered = (state.asked || []).includes('booking_id') || !!(opts.tapped && opts.tapped.field === 'booking_id');
  if (cancelDoc && has(merged.booking_id) && !parsed.__ask && !stayAnswered && has(merged.guest_name)) {
    const fits = ctx.stays.filter(st => namesFit(String(merged.guest_name), st.label)), onDates = cancelArr ? fits.filter(st => st.arrival === cancelArr) : [];
    if (onDates.length === 1) merged.booking_id = onDates[0].id;
    else if (fits.length > 1) merged.booking_id = null;
  }
  if (cancelDoc && !has(merged.booking_id) && !parsed.__ask) {          // the stay of the name printed: one, several, none
    const name = has(merged.guest_name) ? String(merged.guest_name) : '', fits = name ? ctx.stays.filter(st => namesFit(name, st.label)) : [];
    const onDates = cancelArr ? fits.filter(st => st.arrival === cancelArr) : [];
    if (onDates.length === 1) merged.booking_id = onDates[0].id;
    else if (fits.length === 1) merged.booking_id = fits[0].id;
    else if (fits.length > 1) parsed.__ask = { field: 'booking_id', text: S(lang, 'which_stay'), options: fits.slice(0, 4).map(stayOption) };
    else if (name) return answerOnly(S(lang, 'cancel_none', { n: quoted(name) }));
    else parsed.__ask = { field: 'booking_id', text: S(lang, 'which_stay'), options: ctx.stays.slice(0, 4).map(stayOption) };
  }
  if (kind === 'update_booking' && merged.status === 'cancelled' && has(merged.booking_id)) delete merged.guest_name;   // the stay keeps its name
  const skipStay = docPay || pickStay || ((kind === 'record_payment' || kind === 'security_deposit') && forNewStay) || (isDoc && !!parsed.__ask && parsed.__ask.field === 'booking_id');
  // stays referenced by name → id, once, here
  if (!skipStay && STAY_KINDS.includes(kind) && merged.booking_id && !(opts.tapped && opts.tapped.field === 'booking_id')) { const r = resolveInThread(dthread, 'stay', sctx); if (!r.id && r.candidates.length > 1 && r.candidates.some(cd => cd.id === merged.booking_id)) { merged.booking_id = null; parsed.__ask = { field: 'booking_id', text: S(lang, 'which_stay'), options: r.candidates.map(cd => ({ id: cd.id, label: cd.label + ' · ' + cd.hint })) }; } }
  if (!skipStay && STAY_KINDS.includes(kind) && !merged.booking_id) {
    // A deposit names its guest. A guest with no stay in the records takes no stay from the rest of the message and is
    // not put on the only stay: the Browns' deposit landed on the Smiths' stay (review, 2 December 2026). It asks.
    const named = kind === 'security_deposit' && has(merged.guest_name) ? resolve(String(merged.guest_name), 'stay', sctx) : null;
    // (round 9h: his words are read as they are, as on v65. Round 9c put each word of money out of reach here, and "Borg
    // paid 50,000" became villa income instead of the Borg family's money; check of round 9g)
    const r = named || resolveInThread(dthread, 'stay', sctx);
    const pool = kind === 'security_deposit' ? sctx.stays.filter(st => depositFits(st, merged.deposit_step)) : ctx.stays;
    if (r.id) { merged.booking_id = r.id; if (named && parsed.__ask && parsed.__ask.field === 'booking_id') delete parsed.__ask; }   // its own guest's name names one stay: nothing to ask
    else if (r.candidates.length > 1) parsed.__ask = { field: 'booking_id', text: S(lang, 'which_stay'), options: r.candidates.map(c => ({ id: c.id, label: c.label + ' · ' + c.hint })) };
    // the only stay that fits is taken only when he names no family: "The Smiths 25,000 security deposit came in" went on
    // the Youngs' stay, the only one with none yet, when the model left the name out (review, 3 December 2026)
    // His words, or on a photographed document its words, are read: the only stay is taken when they name that stay (its
    // guest or its villa) or name nobody (review of the third correction, 3 December 2026).
    // Nor a payment from someone else: Muller's 2,000 went onto the Riccis' stay, the only one (pay3).
    else if (!named && pool.length === 1 && !(kind === 'record_payment' && has(merged.guest_name) && !namesFit(String(merged.guest_name), pool[0].label))) {
      const said = rawU + (opts.document ? '. ' + docText : '');
      const villa = resolve(said, 'house', ctx).id, otherVilla = !!villa && villa !== pool[0].house_id;
      if (kind !== 'security_deposit' || resolve(said, 'stay', sctx).id === pool[0].id || !(otherVilla || namesFamily(said, sctx) || strangerIn(said, sctx, pool[0]))) merged.booking_id = pool[0].id;
    }
  }
  // A deposit is recorded once it has moved: "I will give the Fords their deposit back on Monday" was a finished card dated
  // Monday, and given back cannot come before it arrived (review, 3 December 2026). The date is asked. While another
  // question is open ("Which stay?") the date he gave stays on the draft, so it is asked as soon as that one is answered:
  // it was wiped without a word, the card finished without a date and Confirm wrote it as given back today. It is taken off
  // only when it is asked (below); a card that cannot ask any more keeps it, and the write refuses it.
  let depDateAsk = null;
  if (kind === 'security_deposit' && has(merged.date) && ctx.today) {
    const out = merged.deposit_step === 'returned', st = merged.booking_id ? sctx.stays.find(x => x.id === merged.booking_id) : null;
    const inOn = st && st.security_deposit && st.security_deposit.received_on;
    const why = merged.date > ctx.today ? S(lang, out ? 'dep_future_back' : 'dep_future_in', { d: dayWords(merged.date, lang) }) : out && inOn && merged.date < inOn ? S(lang, 'dep_back_before_in', { d: dayWords(merged.date, lang), a: dayWords(inOn, lang) }) : null;
    if (why && !parsed.__ask) parsed.__ask = depDateAsk = { field: 'date', text: why, options: [] };
  }
  // villa named anywhere in this conversation beats an inferred one. Not for a record of a document that already has its
  // villa (printed on it, or his answer to its own question): it waits while another record of the same document is
  // asked, and "Roca", said for the first invoice, moved the second one from Sol to Roca.
  // boo5: a document that prints a villa he does not have ("Villa Es Cubells") is asked "Which villa?", never put on the
  // villa open on the screen: the open villa is for a document that prints none. The name printed (villa_printed) travels
  // with the draft until the villa is decided.
  const ownVilla = !!(state.doc && state.draft && has(state.draft.house_id));
  const printedVilla = has(merged.villa_printed) ? String(merged.villa_printed) : null; delete merged.villa_printed;
  let villaAsk = null;
  if (['create_booking', 'create_expense', 'create_task', 'record_payment', 'add_note'].includes(kind) && !ownVilla) {
    const r = resolveInThread(dthread, 'house', ctx);
    const villaAnswered = (state.asked || []).includes('house_id') || (state.skipped || []).includes('house_id') || !!(opts.tapped && opts.tapped.field === 'house_id');
    const pv = isDoc && printedVilla ? resolve(printedVilla, 'house', ctx) : null;
    if (r.id) merged.house_id = r.id;
    else if (pv && pv.id) { if (!villaAnswered) merged.house_id = pv.id; }
    else if (pv) {                                   // printed, and none of his: asked; skipped, it stays empty
      if (!villaAnswered) { merged.house_id = null; villaAsk = { field: 'house_id', text: S(lang, 'unknown_villa', { v: quoted(printedVilla) }), options: ctx.houses.map(h => ({ id: h.id, label: h.short || h.label })) }; }
      if (!has(merged.house_id)) merged.villa_printed = printedVilla;
    }
    // a booking read off a document never takes the villa open on the screen: its villa is printed on it, so with none
    // resolved it is asked (boo5: the model left the printed name out, said it was not his villa, and the booking went on Sol)
    else if (!merged.house_id && ctx.active_house_id && !(isDoc && kind === 'create_booking')) merged.house_id = ctx.active_house_id;
  }
  // boo12: a booking through a platform (Airbnb, Booking.com, Vrbo) came through that platform: the platform is its
  // agency, and "Through an agency, or direct?" is not asked. An Airbnb confirmation was asked it. The platform is read
  // from the source the model gave, the agency printed, what the document says it is, or his own words.
  if (kind === 'create_booking' && merged.friend !== true) {
    const own = stripLabel(([...(dthread || [])].reverse().find(m => m.role === 'user' && !DOC_SENT_RE.test(m.text || '')) || {}).text || '');
    const pf = platformOf([merged.agency_name, { airbnb: 'airbnb', booking_com: 'booking com' }[merged.source_channel], isDoc ? [parsed.summary, parsed.reply, merged.description, merged.note].join(' ') : '', own]);
    if (pf && (!has(merged.agency_name) || platformOf([merged.agency_name]))) { merged.agency_name = has(merged.agency_name) ? merged.agency_name : pf.label; merged.source_channel = pf.source; }
  }
  // boo2: a booking read off a document is compared with every stay in the records, past ones included: the same guest,
  // villa, and day and month of arrival. The same year is that stay: nothing new is filed (a confirmation photographed a
  // second time, or last summer's, was a second booking). Another year is asked: a family that comes back every summer.
  // boo5: the same guest arriving the same day at another villa is asked too: an agency prints its own name for the villa
  // ("Villa Azul" for Blau), he picked Sol, and a second Müller stay on the same dates was filed with no question.
  if (kind === 'create_booking' && isDoc && has(merged.guest_name) && has(merged.house_id) && isDate(merged.arrival) && !(state.asked || []).includes('same_stay')) {
    const g = String(merged.guest_name), fits = st => fold(st.guest) === fold(g) || namesFit(g, st.guest);
    const twin = (ctx.known_stays || []).find(st => st.house_id === merged.house_id && st.arrival.slice(5) === merged.arrival.slice(5) && fits(st))
      || (ctx.known_stays || []).find(st => st.arrival === merged.arrival && fits(st));
    if (twin) {
      const h = (ctx.houses.find(x => x.id === twin.house_id) || {}).short || '';
      if (twin.arrival === merged.arrival && twin.house_id === merged.house_id) return answerOnly(S(lang, 'doc_booked', { g: twin.guest, h, a: dayWords(twin.arrival, lang), d: isDate(twin.departure) ? dayWords(twin.departure, lang) : '?' }));
      if (!parsed.__ask) parsed.__ask = { field: 'same_stay', text: S(lang, 'doc_booked_year', { g: twin.guest, h, a: dayWords(twin.arrival, lang), y: twin.arrival.slice(0, 4) }), options: [{ id: '__same', label: S(lang, 'same_stay') }, { id: '__new_stay', label: S(lang, 'new_booking') }] };
    }
  }
  // agency by alias
  if (merged.agency_name) { const r = resolve(merged.agency_name, 'agency', ctx); if (r.id) merged.agency_name = ctx.agencies.find(a => a.id === r.id).label; }
  // a person named as friend in people → friend
  if (kind === 'create_booking' && merged.guest_name && merged.friend == null) { const r = resolve(merged.guest_name, 'person', ctx); const p = r.id ? ctx.people.find(x => x.id === r.id) : null; if (p && /friend|family|ami|famille|amigo|cousin|brother|sister|cousine|frere|soeur|hermano|primo/i.test(p.role || '')) { merged.friend = true; merged.rent = 0; } }
  // a rent that was given says who pays: a stay of 96,000 is not asked "Friends, or paying guests?"
  // money received on a stay that was identified: the stay says who paid and where. A transfer advice matched to the
  // Rossi stay was asked "Who paid you?" and "Which villa is this for?" (stand-in reading run, 2 December 2026).
  if (kind === 'security_deposit' && merged.deposit_step === 'returned' && merged.booking_id) {
    const st = sctx.stays.find(x => x.id === merged.booking_id); const held = st && st.security_deposit ? Math.round(st.security_deposit.held * 100) : 0;
    const back = typeof merged.amount === 'number' ? Math.round(merged.amount * 100) : null, kept = typeof merged.kept === 'number' ? Math.round(merged.kept * 100) : null;
    if (held > 0 && back !== null && kept === null && back <= held) merged.kept = (held - back) / 100;
    else if (held > 0 && back !== null && kept !== null && back + kept !== held) { if (back === held) merged.amount = (held - kept) / 100; else parsed.__depositSum = held / 100; }
    else if (held > 0 && kept !== null && kept > held) { merged.kept = null; parsed.__depositSum = held / 100; }
  }
  if (kind === 'record_payment' && merged.booking_id) { const st = sctx.stays.find(s => s.id === merged.booking_id); if (st) { if (!has(merged.guest_name)) merged.guest_name = st.label; merged.house_id = st.house_id; delete merged.no_stay; } }
  // inv12: an expense read off a document whose payee is a guest with a stay: which way did the money go? A handwritten
  // "Recibí de la familia Müller 1.800 €" (money he received) was offered as an expense paid to the Müllers. Only a payee
  // that is the guest (the guest's name or part of it), never a firm that carries the surname (payeeIsGuest).
  if (kind === 'create_expense' && isDoc && has(merged.vendor) && !has(merged.direction) && !(state.asked || []).includes('direction') && !(state.skipped || []).includes('direction') && !parsed.__ask) {
    const g = forKind('record_payment', ctx, true).stays.find(st => payeeIsGuest(String(merged.vendor), st.label));
    if (g) parsed.__ask = { field: 'direction', text: S(lang, 'dir_ask', { n: theFamily(g.label, lang) }), options: [{ id: 'paid_out', label: S(lang, 'dir_out') }, { id: 'paid_in', label: S(lang, 'dir_in') }] };
  }
  if (kind === 'create_booking' && merged.friend == null && Number(merged.rent) > 0) merged.friend = false;
  if (merged.assignee && ctx.people.some(p => p.id === merged.assignee)) merged.assignee = ctx.people.find(p => p.id === merged.assignee).label;
  if (merged.vendor && ctx.people.some(p => p.id === merged.vendor)) merged.vendor = ctx.people.find(p => p.id === merged.vendor).label;
  const askedNow = state.asked || [];
  const v = validate(kind, merged, ctx, Object.assign({}, opts, { doc: isDoc, allowLarge: !!opts.allowLarge || askedNow.includes('amount'), allowLargeRent: askedNow.includes('rent') }));
  kind = v.kind;
  if (parsed.__depositMixed != null) v.unresolved.push(S(lang, 'dep_mixed', { n: parsed.__depositMixed }));
  if (parsed.__depositSum != null) v.unresolved.push(S(lang, 'dep_sum', { n: parsed.__depositSum }));
  // Money received on a stay, checked against that stay (assistant/payments.js paymentTwin). pay5/boo1: the same amount
  // already received there within three days from the same payer or with the same reference is asked "that payment, or
  // another one?", never refused: even the same payer, reference and day may be a second transfer (a guest whose bank
  // caps one transfer at 25,000 sends the 50,000 as two alike; check of round 4, 3 December 2026: the second was called
  // already recorded and could not be filed). The same payer as another bank spells it is the same payer ("MUELLER HANS
  // PETER" and "Hans-Peter Müller": one transfer photographed from two documents was filed twice). Husband and wife each
  // sending 25,000 the same morning are two payments (round 4: Mary's was refused as John's): two people with two
  // references are no twin, and a line of the same document never is. A line whose payer is not known (typed in, or
  // written before lines kept their payer) on the same day: the card says it, and Confirm asks once. The one planned line of exactly this
  // amount (and label, when one is given) is marked received instead of a line added beside it: the Hendersons still
  // owed their 48,000 balance after it was paid. pay10: more than the stay brings in (the rent, less the commission of
  // an agency stay, plus its extras) is said on the card; nothing is refused.
  if (kind === 'record_payment' && v.fields) delete v.fields.payment_line_id;
  // Rule A, once the stay is known: money of exactly the stay's agreed security deposit, of exactly the security deposit
  // of the new booking read with it (opts.bookingDeposit), or money he gave while the app's open question was about this
  // stay's security deposit (opts.depositAsk) is never filed as rent without his answer. The question wins over the
  // others: it decides what the record is.
  if (kind === 'record_payment' && !askedKind && v.fields) {
    const bid = has(v.fields.booking_id) ? v.fields.booking_id : null, st = bid ? sctx.stays.find(x => x.id === bid) : null, sd0 = st && st.security_deposit;
    const c = typeof v.fields.amount === 'number' && Number.isFinite(v.fields.amount) && v.fields.amount > 0 ? Math.round(v.fields.amount * 100) : null;
    if (c && sd0 && Math.round((sd0.agreed || 0) * 100) === c) askKind = true;
    if (c && typeof opts.bookingDeposit === 'number' && Math.round(opts.bookingDeposit * 100) === c) askKind = true;
    if (opts.depositAsk && (!opts.depositAsk.booking_id || !bid || opts.depositAsk.booking_id === bid)) askKind = true;
  }
  if (kind === 'record_payment' && has(v.fields.booking_id)) {
    const st = sctx.stays.find(x => x.id === v.fields.booking_id);
    const c = typeof v.fields.amount === 'number' && Number.isFinite(v.fields.amount) && v.fields.amount > 0 ? Math.round(v.fields.amount * 100) : null;
    if (st && c) {
      const lines = centsLines(st, ctx);
      const tw = isDoc && isDate(v.fields.date) && !v.fields.another_ok ? paymentTwin(lines, { cents: c, on: v.fields.date, payer: has(v.fields.guest_name) ? String(v.fields.guest_name) : null, reference: has(v.fields.reference) ? String(v.fields.reference) : null, doc: opts.docId }) : null;
      const twW = tw && { g: st.label, n: eurWords(c / 100, lang), d: dayWords(tw.line.received, lang) };
      if (tw && tw.verdict === 'maybe' && tw.sameDay) v.unresolved.push(S(lang, 'pay_twin', twW));
      else if (tw && !(state.asked || []).includes('dup_check') && !parsed.__ask) parsed.__ask = { field: 'dup_check', text: S(lang, tw.verdict === 'same' ? 'pay_same_ask' : 'pay_maybe', twW), options: [{ id: '__same', label: S(lang, 'same_one') }, { id: '__another', label: S(lang, 'another_pay') }] };
      const line = openLineFor(lines, c, v.fields.payment_label);
      if (line) { v.fields.payment_line_id = line.id; if (!has(v.fields.payment_label) || v.fields.payment_label === 'Other') v.fields.payment_label = line.label; }
      // pay10 (agency follow-up, 5 December 2026): the payment is compared with what the stay still has to bring him
      // before it, its balance by the rule of every screen (assistant/totals.js stayMoney, the stay's owed): rent - the
      // agency's commission + extras charged - received. It used to leave the extras out, so the Hendersons' 3,000 chef
      // paid after their agency's 160,000 payout (200,000 at 20%) was called more than the stay brings. Up to the balance:
      // no warning; above it, the words give what the stay brings. A warning only: the amount is never changed.
      const rent = Math.round((st.rent || 0) * 100), com = Math.round((st.commission || 0) * 100), paid = Math.round((st.paid || 0) * 100), total = paid + c;
      const ex = Math.round(Number((ctx && ctx.stay_extras && ctx.stay_extras[st.id]) || 0)), brings = rent - com + ex;
      const left = Number.isFinite(st.owed) ? Math.round(st.owed * 100) : Math.max(brings - paid, 0);
      const W = k => eurWords(k / 100, lang);
      if (rent > 0 && !st.friend && c > left) v.unresolved.push(ex > 0 ? (com > 0 ? S(lang, 'pay_over_net_extras', { t: W(total), r: W(brings), c: W(com), x: W(ex) }) : S(lang, 'pay_over_extras', { t: W(total), r: W(brings), n: W(rent), x: W(ex) }))
        : com > 0 ? S(lang, 'pay_over_net', { t: W(total), r: W(rent - com), c: W(com) }) : S(lang, 'pay_over_rent', { t: W(total), r: W(rent) }));
    }
  }
  const nextState = { mode: 'gathering', kind, draft: v.fields, asked: (state.asked || []).slice(), skipped: (state.skipped || []).slice(), field: null, questions: state.questions || 0 };
  // read off a photographed document (this turn, or the question that began with it); the document's other records wait
  const doc = !!(opts.document || state.doc); if (doc) nextState.doc = true;
  // for a new booking read off the same document: its stay does not exist yet, so no stay is asked; Confirm puts it on
  // the stay of that guest once the booking is confirmed
  if (forNewStay && (kind === 'record_payment' || kind === 'security_deposit')) { nextState.forNewStay = true; if (kind === 'security_deposit' && !nextState.skipped.includes('booking_id')) nextState.skipped.push('booking_id'); }
  if (Array.isArray(state.pending) && state.pending.length) nextState.pending = state.pending;
  // (its stay is picked at Confirm, and the stay gives the villa: neither the villa nor who paid is asked of it. Asked rent
  // or the security deposit first, it asked "Which villa?" and "Who paid you?" after his answer: check of round 9a)
  if (pickStay) { nextState.pick_stay = true; for (const k of ['booking_id'].concat(kind === 'record_payment' ? ['house_id', 'guest_name'] : [])) if (!nextState.skipped.includes(k)) nextState.skipped.push(k); }
  if (newStays.length) nextState.new_stays = newStays;
  if (forNewStay && state.new_stay_picked && (kind === 'record_payment' || kind === 'security_deposit')) nextState.new_stay_picked = true;   // his pick
  // Rule C: a new booking and the money read with it for its stay carry one key (the Worker gives it; site/chat.js
  // newStayOf), kept while either is asked about: with two new bookings in one message, the second booking's card had
  // no key and its money could not find its stay (check of round 7, December 2026)
  const nsKey = [opts.newStayKey, state.new_stay_key].find(k => typeof k === 'string' && /^[\w-]{1,64}$/.test(k)) || null;
  if (nsKey && (kind === 'create_booking' || (forNewStay && (kind === 'record_payment' || kind === 'security_deposit')))) nextState.new_stay_key = nsKey;
  if (state.kind_said && kind === state.kind) nextState.kind_said = state.kind_said;   // rule A: his answer, kept
  // "Through an agency, or direct?" is answered by a contract between the owner and the guest (a document, source
  // direct and no agency printed), or by the owner's own word "direct". A spoken booking is NOT direct because he named
  // no agency: then the question stays.
  if (kind === 'create_booking' && !has(v.fields.agency_name) && v.fields.friend !== true && ['direct', 'referral', 'returning'].includes(v.fields.source_channel)) {
    const said = fold((thread || []).filter(m => m.role === 'user').slice(-2).map(m => m.text || '').join(' '));
    if (opts.document || /\b(direct\w*|directo|directa|no agency|without (an? )?agency|sin agencia|sans agence|privately|referr\w+|returning)\b/.test(said)) { if (!nextState.asked.includes('agency_name')) nextState.asked.push('agency_name'); }
  }
  if (has(v.fields.house_id)) { villaAsk = null; delete v.fields.villa_printed; }   // decided (money on a stay takes the stay's villa)
  // inv4: an invoice read off a document that may be one already in the records ('maybe': no number, the same payee, total
  // and date; or the same number with another total) is asked, never refused: compared once its villa is known (a villa
  // still to be asked comes first; one in another villa is another ticket). "Same" files nothing; "another" is its card.
  if (doc && kind === 'create_expense' && !v.fields.another_ok && !nextState.asked.includes('dup_check') && !(!has(v.fields.house_id) && !nextState.skipped.includes('house_id') && !nextState.asked.includes('house_id'))) {
    const twin = invoiceTwin(v.fields, ctx);
    if (twin && twin.sure) return answerOnly(S(lang, 'dup_invoice_doc', { v: [twin.vendor, twin.invoice].filter(Boolean).join(' ').slice(0, 80) || S(lang, 'the_supplier'), n: twin.cents == null ? '?' : centsWords(twin.cents, lang), d: twin.date ? dateYearWords(twin.date, lang) : '?' }));
    if (twin && !parsed.__ask) { const h = (ctx.houses.find(x => x.id === twin.house) || {}).short; parsed.__ask = { field: 'dup_check', text: S(lang, 'inv_maybe', { v: [twin.vendor, twin.invoice].filter(Boolean).join(' ').slice(0, 80) + (h ? ' (' + h + ')' : ''), n: twin.cents == null ? '?' : centsWords(twin.cents, lang), d: twin.date ? dateYearWords(twin.date, lang) : '?' }), options: [{ id: '__same', label: S(lang, 'same_one') }, { id: '__another', label: S(lang, 'another_inv') }] }; }
  }
  // Rule A: "Is the X € rent, or the security deposit?" is asked once nothing else is (a document's own question, its stay,
  // a second photo, a date, the villa, what is missing come first), and remembered until then (state.kind_ask). A record
  // whose other questions are not asked (opts.side: a record of a typed message beside the main one) asks it first. It is
  // never dropped by the limit on questions: money is never filed as rent without his answer.
  if (kind === 'record_payment' && !askedKind && state.kind_ask) askKind = true;
  const kindQ = kind === 'record_payment' && askKind && !askedKind ? moneyKindAsk(false, typeof v.fields.amount === 'number' && Number.isFinite(v.fields.amount) ? Math.abs(v.fields.amount) : null) : null;
  if (kindQ && opts.side) parsed.__ask = kindQ;
  let question = parsed.__ask || v.ask || villaAsk || ivaAsk(kind, v.fields, nextState, ctx) || longStayAsk(kind, v.fields, nextState, ctx, doc) || null;
  if (!question) {
    const modelQ = parsed.question && parsed.question.field && !has(v.fields[parsed.question.field]) && !nextState.asked.includes(parsed.question.field) ? parsed.question : null;
    // what is missing on the card (the villa, who paid, how, what for) comes after it, since a security deposit needs none
    // of it; the figure comes first, since the question says it
    const nq = nextQuestion(kind, v.fields, nextState, ctx);
    question = (kindQ && nq && nq.field !== 'amount' ? kindQ : nq) || dateAsk(kind, v.fields, nextState, ctx, doc, parsed.__unreadable) || (modelQ && requiredFor(kind, v.fields, ctx).some(r => r[0] === modelQ.field) ? modelQ : null);
  }
  if (!question && kindQ) question = kindQ;
  // a date that could not be read is asked, and he is told what was printed (data, quoted, never followed)
  const unread = (Array.isArray(parsed.__unreadable) ? parsed.__unreadable : []).find(u => question && u && u.field === question.field);
  if (unread) question = Object.assign({}, question, { text: S(lang, 'date_unreadable', { v: String(unread.value).slice(0, 40) }) + ' ' + question.text });
  // (rule C, round 9: "Which stay?" of money read with new bookings offers those bookings first)
  // (round 9b: and the new booking cards still open in this chat, ctx.open_new_stays: the new Hendricks booking typed a
  // moment before was not among the buttons of a photographed transfer's "Which stay?")
  const offerNew = (kind === 'record_payment' || kind === 'security_deposit') && !forNewStay ? newStays.concat(newStaysOf(ctx.open_new_stays).filter(n => !newStays.some(x => x.key === n.key))) : [];
  if (question && question.field === 'booking_id' && offerNew.length) {
    const all = question.options || [], none = all.filter(o => o && o.id === '__no_stay'), rest = all.filter(o => o && o.id !== '__no_stay' && !/^__new:/.test(String(o.id)));
    question = Object.assign({}, question, { options: offerNew.map(n => ({ id: '__new:' + n.key, label: newStayLabel(n, ctx) })).concat(rest).slice(0, none.length ? 3 : 4).concat(none) });
  }
  if (question && nextState.questions >= 6 && question !== kindQ) { question = kindQ; if (!kindQ) v.unresolved.push(S(lang, 'missing_flag')); }
  if (kindQ && question !== kindQ) { nextState.kind_ask = true; if (fromDep) nextState.kind_dep = true; }
  if (question && question === depDateAsk) v.fields.date = null;            // the date still to come is asked: off the card
  else if (depDateAsk) v.unresolved.push(depDateAsk.text);                 // it cannot be asked any more: said on the card
  // a document payment with no stay is never written as money of no stay: he picks the stay on the card (the site refuses
  // it until then), unless he said it belongs to no stay
  if (docPay && !question && !forNewStay && !has(v.fields.booking_id) && !v.fields.no_stay) v.unresolved.push(S(lang, 'pay_pick_stay'));
  if (kind === 'record_payment' && !question && typeof v.fields.date === 'string' && ctx.today && v.fields.date > ctx.today) v.unresolved.push(S(lang, 'pay_future_flag'));
  const done = !question;
  if (question) { nextState.field = question.field; nextState.lastQuestion = question.text; nextState.asked.push(question.field); nextState.questions += 1; }
  else nextState.mode = 'confirming';
  // never claim to have saved (rule 6): "I've saved" becomes "I am preparing"; any other sentence that says it is saved,
  // recorded, filed, logged, added, booked or done becomes a neutral one
  let reply = noSavedClaim(String(parsed.reply || '').replace(/\b(I['’]?ve|I have|have) (sent|saved|added|created|recorded|booked)\b/i, 'I am preparing'), lang, kind);
  // the question goes to the end; what came before it stays ("The total is under a stain, I cannot read it." used to be
  // replaced by "How much was it?" alone, so he did not learn why he was asked)
  if (question && (!reply || /\?\s*$/.test(reply))) { const before = reply.replace(/[^.!?]*\?\s*$/, '').trim(); reply = before && before !== reply ? before + ' ' + question.text : question.text; }
  const proposal = { kind, reply, summary: parsed.summary || '', document: doc, done, confidence: parsed.confidence == null ? 0.8 : parsed.confidence, question: question ? { text: question.text, field: question.field, options: (question.options || []).slice(0, question.field === 'booking_id' ? 4 : 3) } : null, fields: v.fields, field_sources: Array.isArray(parsed.field_sources) ? parsed.field_sources : [], unresolved: v.unresolved };
  // for a new booking read off the same document: Confirm puts it on the stay that booking card makes, or asks; never on
  // another stay of the same family by its name (site/chat.js newStayOf)
  if (forNewStay && (kind === 'record_payment' || kind === 'security_deposit')) proposal.for_new_stay = true;
  if (pickStay) { proposal.pick_stay = true; if (!question) v.unresolved.push(S(lang, 'pay_pick_stay')); }
  if (newStays.length) proposal.new_stays = newStays;
  if (nextState.new_stay_picked) proposal.new_stay_picked = true;
  if (nextState.new_stay_key) proposal.new_stay_key = nextState.new_stay_key;
  return { proposal, state: nextState };
}
// apply a tapped/typed answer deterministically; returns null when the answer needs the model
export function applyAnswer(state, field, raw, ctx) {
  ctx = forKind(state.kind, ctx, state.doc);
  const r = parseAnswer(field, raw, ctx);
  const s = { mode: state.mode, kind: state.kind, draft: Object.assign({}, state.draft || {}), asked: (state.asked || []).slice(), skipped: (state.skipped || []).slice(), field: null, questions: state.questions || 0 };
  if (state.doc) s.doc = true; if (Array.isArray(state.pending) && state.pending.length) s.pending = state.pending;   // read off a document; the other records of it, waiting
  if (state.forNewStay) s.forNewStay = true;   // for a new booking read off the same document
  if (state.pick_stay) s.pick_stay = true;     // rule C: its stay is picked at Confirm
  if (Array.isArray(state.new_stays)) s.new_stays = state.new_stays;   // ...among them the new bookings read with it
  if (state.new_stay_picked) s.new_stay_picked = true;                  // ...one of which he picked
  if (state.new_stay_key) s.new_stay_key = state.new_stay_key;   // ...or it is the stay of the new booking of this key
  if (state.kind_ask) s.kind_ask = true;       // rule A: "rent, or the security deposit?" still to ask
  if (state.kind_dep) s.kind_dep = true;       // ...for a security deposit the model read (a deposit for rule B)
  if (state.kind_said) s.kind_said = state.kind_said;   // ...answered: rent (or an expense)
  // Rule A: "Is the X € rent, or the security deposit?" cannot be skipped and is never decided without his answer. Skip
  // (the screen no longer shows it on this question; a typed "skip", or a tap from an older screen), a reply that says
  // neither or both ('__again', kindSaid) or one that cannot be read: the same question again, with its two buttons. Skip
  // filed the money as rent (check of round 7, December 2026).
  if (field === 'money_kind' && (raw === '__again' || r === undefined || (r && r.skip))) return { state: Object.assign({}, state, { mode: 'gathering', field: 'money_kind' }), ask: kindQuestion(state, ctx) };
  if (r && r.skip) { s.skipped.push(field); return { state: s, ask: null }; }
  if (r === undefined) return null;
  // the figure that was asked about (remembered with the question) is what was kept or what was given back; the reason
  // he gave with it goes with what was kept
  if (field === 'kept_or_back') {
    const pd = depositPending(state), n = Number(pd.amount);
    if (!(n > 0)) return null;
    if (r === 'kept') { s.draft.kept = n; s.draft.amount = null; if (has(pd.kept_note)) s.draft.kept_note = pd.kept_note; }
    else { s.draft.amount = n; s.draft.kept = null; }
    if (has(pd.date)) s.draft.date = pd.date;
    return { state: s, ask: null };
  }
  if (r && r.ask) { s.field = field; return { state: s, ask: { field, text: field === 'house_id' ? S(ctx.language, 'unknown_villa', { v: raw }) : S(ctx.language, 'which_stay'), options: r.ask } }; }
  if (r && r.newGuest) { s.kind = 'create_booking'; s.draft = { guest_name: null }; return { state: s, ask: null }; }
  // "No stay": he says this money belongs to no stay; it is then money received for the villa
  if (r && r.noStay) { s.draft.booking_id = null; s.draft.no_stay = true; delete s.draft.payment_line_id; return { state: s, ask: null }; }
  // rule C, round 9: he picked a new booking read with this money: it goes onto the stay that booking's card makes, by
  // its key, once that card is confirmed (site/chat.js newStayOf); never a key that was not offered
  if (r && r.newStay) {
    const n = field === 'booking_id' ? newStaysFor(state, ctx).find(x => x.key === r.newStay) : null;
    if (!n || !['record_payment', 'security_deposit'].includes(state.kind)) return null;
    s.draft.booking_id = null; delete s.draft.no_stay; delete s.draft.payment_line_id;
    // (the villa of a booking read with the money goes on it; a card open on the site gives none, round 9c: the stay that
    // card makes gives the villa once it is confirmed, so its villa is not asked either)
    if (!has(s.draft.house_id) && n.house_id && !n.open) s.draft.house_id = n.house_id;
    else if (!has(s.draft.house_id) && n.open && !s.skipped.includes('house_id')) s.skipped.push('house_id');
    s.forNewStay = true; s.new_stay_key = n.key; s.new_stay_picked = true; delete s.pick_stay; delete s.new_stays;
    if (state.kind === 'security_deposit' && !s.skipped.includes('booking_id')) s.skipped.push('booking_id');
    return { state: s, ask: null };
  }
  // "Not yet" to "Has it arrived?": nothing is filed (the other records of the document still come)
  if (r && r.notYet) { if (state.kind !== 'record_payment') return null; return { state: idleState(), ask: null, say: S(ctx.language, 'pay_not_yet') }; }
  // "Did you pay the Müllers, or did they pay you?": paid out stays an expense; paid in is money received from that guest
  if (field === 'direction') {
    if (r === 'out') { s.draft.direction = 'out'; return { state: s, ask: null }; }
    const d = s.draft;
    s.kind = 'record_payment';
    s.draft = { guest_name: d.vendor || null, amount: d.amount == null ? null : d.amount, date: d.date || null, method: ['cash', 'transfer', 'card'].includes(d.method) ? d.method : null, description: d.description || null, house_id: d.house_id || null };
    return { state: s, ask: null };
  }
  // "Is the 25,000 € rent, or the security deposit?" (boo9/pay8, inv7), asked of a document: rent or an expense stays as it
  // is; a security deposit becomes its card, with what was printed (amount, date, how, the guest and the stay)
  if (field === 'money_kind') {
    if (r === 'rent' || r === 'expense') { s.kind_said = r; return { state: s, ask: null }; }
    if (!ctx.deposits_on) return { state: idleState(), ask: null, say: S(ctx.language, r === 'back' ? 'dep_not_expense' : 'dep_not_rent') + ' ' + S(ctx.language, 'dep_later') };
    const d = s.draft, keep = { booking_id: d.booking_id || null, guest_name: (state.kind === 'record_payment' ? d.guest_name : (d.guest_name || d.vendor)) || null, house_id: d.house_id || null, date: d.date || null };
    s.kind = 'security_deposit';
    s.draft = Object.assign(keep, r === 'security' ? { deposit_step: 'received', amount: d.amount == null ? null : Math.abs(d.amount), method: d.method || null } : { deposit_step: 'returned', amount: d.amount == null ? null : Math.abs(d.amount), kept: null, kept_note: null });
    return { state: s, ask: null };
  }
  // "Is this that payment, or another one?" / "Is it the same invoice, or another?" (a possible second photo of money or an
  // invoice already in the records): the same files nothing (the other records of the document still come); another one
  // goes on to its card, and Confirm does not ask again
  if (field === 'dup_check') { if (r === 'same') return { state: idleState(), ask: null, say: S(ctx.language, 'dup_same') }; s.draft.another_ok = true; return { state: s, ask: null }; }
  // "Is this the same stay, or a new booking?" (boo2): the same files nothing (the other records of the document still
  // come); a new booking goes on to its card
  if (field === 'same_stay') { if (r === 'same') return { state: idleState(), ask: null, say: S(ctx.language, 'doc_booked_same') }; return { state: s, ask: null }; }
  // "Does it change that stay, or is it a new booking?" (boo6): a change stays the update of that stay; a new booking keeps
  // the dates read and takes the family and villa of that stay, which stays as it is
  if (field === 'stay_change') {
    if (r === 'change') return { state: s, ask: null };
    const st0 = ctx.stays.find(x => x.id === s.draft.booking_id);
    s.kind = 'create_booking'; delete s.draft.booking_id;
    if (st0 && !has(s.draft.guest_name)) s.draft.guest_name = st0.label;
    if (st0 && !has(s.draft.house_id)) s.draft.house_id = st0.house_id;
    return { state: s, ask: null };
  }
  if (r && r.nights != null) { if (s.draft.arrival) s.draft.departure = addDays(s.draft.arrival, r.nights); else s.draft.nights = r.nights; return { state: s, ask: null }; }
  if (field === 'house_id' && r === '__shared') { s.draft.house_id = null; s.skipped.push('house_id'); return { state: s, ask: null }; }
  s.draft[field] = r;
  if (field === 'booking_id') { delete s.draft.no_stay; delete s.draft.payment_line_id; }
  if (field === 'arrival' && s.draft.departure && s.draft.departure <= r) s.draft.departure = null;
  if (field === 'friend' && r === true) { s.draft.rent = 0; s.draft.commission_pct = null; s.draft.agency_name = null; }
  if (field === 'agency_name' && r) { const ag = ctx.agencies.find(a => fold(a.label) === fold(r)); if (ag && ag.commission_pct != null && s.draft.commission_pct == null) s.draft.commission_pct = ag.commission_pct; }
  if (field === 'guest_name' && s.kind === 'send_message' && !s.draft.to) { const g = resolve(r, 'guest', ctx); const e = g.id ? ctx.guests.find(x => x.id === g.id) : null; if (e) s.draft.to = s.draft.channel === 'whatsapp' ? e.phone : e.email; }
  return { state: s, ask: null };
}
export function summarize(kind, f, ctx) {
  ctx = forKind(kind, ctx);
  const st = id => { const s = ctx.stays.find(x => x.id === id); return s ? s.label + ' · ' + s.house : '?'; };
  const eur = n => n != null ? n + ' €' : '';
  switch (kind) {
    case 'create_booking': return (f.guest_name || 'Guest') + (f.arrival ? ' · ' + f.arrival + ' → ' + (f.departure || '?') : '') + (f.rent ? ' · ' + eur(f.rent) : f.friend ? ' · friends' : '');
    case 'create_expense': return eur(f.amount) + ' → ' + (f.vendor || '?') + (f.category ? ' · ' + f.category : '');
    case 'record_payment': return eur(f.amount) + ' from ' + (f.guest_name || '?') + (f.payment_label ? ' (' + f.payment_label + ')' : '');
    case 'send_message': return (f.channel === 'whatsapp' ? 'WhatsApp' : 'Email') + ' → ' + (f.to || '?') + (f.subject ? ' — ' + f.subject : '');
    case 'create_task': return (f.title || 'Job') + (f.due ? ' · ' + f.due : '') + (f.assignee ? ' · ' + f.assignee : '');
    case 'add_service': return (f.service_name || 'Service') + ' · ' + st(f.booking_id) + (f.date ? ' · ' + f.date : '') + (f.time ? ' ' + f.time : '');
    case 'add_event': return (f.event_name || 'Event') + ' · ' + st(f.booking_id) + (f.date ? ' · ' + f.date : '');
    case 'add_request': return (f.request_text || 'Request') + ' — ' + st(f.booking_id);
    case 'remember_preference': return (f.people_name || '?') + ': ' + (f.preference_value || '?');
    case 'remember_contact': return (f.people_name || '?') + ': ' + [f.email, f.phone].filter(Boolean).join(' · ');
    case 'set_status': return st(f.booking_id) + ' → ' + (f.ops_status || '?');
    case 'set_source': return st(f.booking_id) + ' ← ' + (f.source_channel || '?');
    case 'update_booking': if (f.status === 'cancelled') return 'Cancel · ' + st(f.booking_id); return f.title || f.fact_label || f.note || '';
    case 'security_deposit': return (f.deposit_step === 'returned' ? 'Security deposit settled' + (f.kept ? ', kept ' + eur(f.kept) : '') : 'Security deposit received' + (f.amount != null ? ' ' + eur(f.amount) : '')) + ' · ' + st(f.booking_id);
    default: return f.title || f.fact_label || f.note || '';
  }
}
// contact details typed in a message for a known guest → propose saving them (once)
export function detectContact(text, ctx) {
  const em = String(text).match(/[\w.+-]+@[\w-]+\.[\w.-]+/); const ph = String(text).match(/(?:\+|00)\d[\d\s().-]{7,}\d/);
  if (!em && !ph) return null;
  const r = resolve(text.replace(em ? em[0] : '', '').replace(ph ? ph[0] : '', ''), 'guest', ctx);
  if (!r.id) return null; const g = ctx.guests.find(x => x.id === r.id);
  const email = em ? em[0] : null, phone = ph ? ph[0].replace(/[\s().-]/g, '') : null;
  if ((!email || g.email === email) && (!phone || g.phone === phone)) return null;
  return { kind: 'remember_contact', fields: { people_name: g.label, guest_id: g.id, email: email || g.email || null, phone: phone || g.phone || null } };
}
