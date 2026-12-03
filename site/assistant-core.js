// Casa OS — assistant core. ONE source: the Worker imports this file (bundled by Wrangler), the site and the tests import it too.
// Pure functions only: no fetch, no DOM. Everything the model is told, and everything decided
// deterministically about its answer, lives here.
import { parseMoney as parseCents, moneyCandidates, wordAmounts } from './assistant/money.js';
import { isDate, nextOccurrence } from './assistant/dates.js';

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
  en: { how_much_arrived: 'How much arrived?', to_confirm: 'Here it is to confirm.', dep_which_in: 'Is the {n} € rent, or the security deposit?', dep_which_out: 'Is the {n} € an expense, or part of a security deposit given back?', dep_sum: 'Given back and kept do not add up to the {n} € held for this stay: check both.', dep_not_rent: 'A security deposit is not rent, so I have not recorded it as money received.', dep_not_expense: 'A security deposit given back is not an expense, so I have not recorded it as one.', dep_later: 'The app can follow security deposits once its database has been updated.', dep_when: 'Tell me when it arrives.', dep_mixed: 'A security deposit of {n} € was mentioned. It is not rent: check that this amount does not include it.', why_kept: 'Why was part of it kept?', how_much_kept: 'How much of it was kept?', which_villa: 'Which villa?', which_villa_for: 'Which villa is this for?', when_arrive: 'When do they arrive?', when_leave: 'When do they leave?', who_staying: 'Who is staying?', friend_or_paying: 'Friends, or paying guests?', rent: 'What is the rent for the stay?', agency: 'Through an agency, or direct?', commission: 'What commission does {a} take?', how_much: 'How much was it?', who_paid: 'Who did you pay?', how_paid: 'How did you pay?', how_they_paid: 'How did they pay?', who_paid_you: 'Who paid you?', how_much_received: 'How much did you receive?', payment_for: 'What is it for?', channel: 'Email or WhatsApp?', to_email: 'What is their email address?', to_phone: 'What is their WhatsApp number?', message: 'What should it say?', what_todo: 'What needs doing?', when_done: 'When should it be done?', who_does: 'Who should do it?', which_stay: 'Which stay?', service: 'What service?', which_day: 'Which day?', event: 'What is the event?', request: 'What did they ask for?', who_about: 'Who is this about?', remember_what: 'What should I remember?', new_status: 'What is the new status?', source: 'Where did it come from?', unknown_villa: 'I do not know a villa called “{v}”. Which one do you mean?', dates_reversed: 'Those dates are the wrong way round — the {a} to the {b}. What are the dates?', rent_implausible: '{n} € for one stay does not look right. What is the rent?', amount_implausible: '{n} € for one invoice does not look right. What is the total?', which_guest: 'Which {n}?', new_guest: 'New guest', not_decided: 'Not decided', tomorrow: 'Tomorrow', next_sat: 'Next Saturday', nights7: '7 nights', nights10: '10 nights', nights14: '14 nights', paying: 'Paying guests', friends: 'Friends or family', direct: 'Direct', cash: 'Cash', transfer: 'Transfer', card: 'Card', deposit: 'Deposit', balance: 'Balance', tip: 'Tip', this_week: 'This week', no_date: 'No date', nobody: 'Nobody yet', arrival_day: 'Arrival day', chef: 'Private chef', transfer_svc: 'Airport transfer', boat: 'Boat', bday: 'Birthday dinner', dinner: 'Private dinner', boat_trip: 'Boat trip', deposit_paid: 'Deposit paid', checked_in: 'Checked in', checked_out: 'Checked out', airbnb: 'Airbnb', agency_src: 'Agency', shared: 'Shared', email: 'Email', whatsapp: 'WhatsApp',
    small_open: 'I am here — the question above is still waiting for your answer.', small_idle: 'Ready when you are — a booking, a payment, a photo of a document or a job.', contact_none: 'No number or email on file for {n}. Add them in the guest profile (Operations → stay → Guest profile).', contact_who: 'Who do you mean?', number: 'number', email_w: 'email', left_blank: '{f} — left blank', usd: 'Amount is in {c} — not converted', iva_mismatch: 'Base + IVA does not equal the total on this document', dep_before_arr: 'Departure must come after arrival', outside_stay: 'Date is outside the stay ({a} → {b}) — check it', dup_booking: 'A stay for {g} at {h} on these dates already exists', dup_invoice: 'Invoice {n} from {v} is already filed', keep_nights: 'Departure moved to {d} to keep {n} nights', cat_unknown: 'Category was not one I know', villa_unknown: 'Villa not recognised', missing_flag: 'Some details are still missing — it will be flagged for review' },
  fr: { how_much_arrived: 'Combien est arrivé ?', to_confirm: 'Voici, à confirmer.', dep_which_in: 'Les {n} € sont-ils un loyer, ou la caution ?', dep_which_out: 'Les {n} € sont-ils une dépense, ou une partie de caution rendue ?', dep_sum: 'Rendu et gardé ne font pas les {n} € détenus pour ce séjour : vérifiez les deux.', dep_not_rent: 'Une caution n’est pas un loyer : je ne l’ai pas enregistrée comme argent reçu.', dep_not_expense: 'Une caution rendue n’est pas une dépense : je ne l’ai pas enregistrée comme telle.', dep_later: 'L’app pourra suivre les cautions une fois sa base de données mise à jour.', dep_when: 'Dites-le-moi quand elle arrive.', dep_mixed: 'Une caution de {n} € a été mentionnée. Ce n’est pas un loyer : vérifiez que ce montant ne l’inclut pas.', why_kept: 'Pourquoi une partie a-t-elle été gardée ?', how_much_kept: 'Combien a été gardé ?', which_villa: 'Quelle villa ?', which_villa_for: 'Pour quelle villa ?', when_arrive: 'Quand arrivent-ils ?', when_leave: 'Quand partent-ils ?', who_staying: 'Qui séjourne ?', friend_or_paying: 'Des amis, ou des clients payants ?', rent: 'Quel est le loyer du séjour ?', agency: 'Via une agence, ou en direct ?', commission: 'Quelle commission prend {a} ?', how_much: 'Combien ?', who_paid: 'Qui avez-vous payé ?', how_paid: 'Comment avez-vous payé ?', how_they_paid: 'Comment ont-ils payé ?', who_paid_you: 'Qui vous a payé ?', how_much_received: 'Combien avez-vous reçu ?', payment_for: 'Pour quoi ?', channel: 'E-mail ou WhatsApp ?', to_email: 'Quelle est son adresse e-mail ?', to_phone: 'Quel est son numéro WhatsApp ?', message: 'Que doit dire le message ?', what_todo: 'Que faut-il faire ?', when_done: 'Pour quand ?', who_does: 'Qui s’en occupe ?', which_stay: 'Quel séjour ?', service: 'Quel service ?', which_day: 'Quel jour ?', event: 'Quel événement ?', request: 'Qu’ont-ils demandé ?', who_about: 'De qui s’agit-il ?', remember_what: 'Que dois-je retenir ?', new_status: 'Quel est le nouveau statut ?', source: 'D’où vient la réservation ?', unknown_villa: 'Je ne connais pas de villa « {v} ». Laquelle ?', dates_reversed: 'Les dates sont inversées — du {a} au {b}. Quelles sont les dates ?', rent_implausible: '{n} € pour un séjour semble faux. Quel est le loyer ?', amount_implausible: '{n} € pour une facture semble faux. Quel est le total ?', which_guest: 'Quel {n} ?', new_guest: 'Nouveau client', not_decided: 'Pas décidé', tomorrow: 'Demain', next_sat: 'Samedi prochain', nights7: '7 nuits', nights10: '10 nuits', nights14: '14 nuits', paying: 'Clients payants', friends: 'Amis ou famille', direct: 'Direct', cash: 'Espèces', transfer: 'Virement', card: 'Carte', deposit: 'Acompte', balance: 'Solde', tip: 'Pourboire', this_week: 'Cette semaine', no_date: 'Sans date', nobody: 'Personne pour l’instant', arrival_day: 'Jour d’arrivée', chef: 'Chef privé', transfer_svc: 'Transfert aéroport', boat: 'Bateau', bday: 'Dîner d’anniversaire', dinner: 'Dîner privé', boat_trip: 'Sortie en bateau', deposit_paid: 'Acompte reçu', checked_in: 'Arrivé', checked_out: 'Parti', airbnb: 'Airbnb', agency_src: 'Agence', shared: 'Partagé', email: 'E-mail', whatsapp: 'WhatsApp',
    small_open: 'Je suis là — la question ci-dessus attend toujours votre réponse.', small_idle: 'Prêt quand vous voulez — une réservation, un paiement, la photo d’un document ou une tâche.', contact_none: 'Ni numéro ni e-mail pour {n}. Ajoutez-les dans sa fiche (Opérations → séjour → Fiche client).', contact_who: 'De qui parlez-vous ?', number: 'numéro', email_w: 'e-mail', left_blank: '{f} — non renseigné', usd: 'Montant en {c} — non converti', iva_mismatch: 'Base + IVA ne fait pas le total de ce document', dep_before_arr: 'Le départ doit suivre l’arrivée', outside_stay: 'Date hors séjour ({a} → {b}) — à vérifier', dup_booking: 'Un séjour pour {g} à {h} à ces dates existe déjà', dup_invoice: 'La facture {n} de {v} est déjà enregistrée', keep_nights: 'Départ déplacé au {d} pour garder {n} nuits', cat_unknown: 'Catégorie inconnue', villa_unknown: 'Villa non reconnue', missing_flag: 'Des détails manquent — sera marqué à vérifier' },
  es: { how_much_arrived: '¿Cuánto llegó?', to_confirm: 'Aquí está, para confirmar.', dep_which_in: '¿Los {n} € son alquiler, o la fianza?', dep_which_out: '¿Los {n} € son un gasto, o parte de una fianza devuelta?', dep_sum: 'Lo devuelto y lo retenido no suman los {n} € de esta estancia: revisa ambos.', dep_not_rent: 'Una fianza no es alquiler: no la he anotado como dinero recibido.', dep_not_expense: 'Una fianza devuelta no es un gasto: no la he anotado como gasto.', dep_later: 'La app podrá seguir las fianzas cuando se actualice su base de datos.', dep_when: 'Avísame cuando llegue.', dep_mixed: 'Se ha mencionado una fianza de {n} €. No es alquiler: comprueba que este importe no la incluye.', why_kept: '¿Por qué se quedó una parte?', how_much_kept: '¿Cuánto se quedó?', which_villa: '¿Qué villa?', which_villa_for: '¿Para qué villa?', when_arrive: '¿Cuándo llegan?', when_leave: '¿Cuándo se van?', who_staying: '¿Quién se aloja?', friend_or_paying: '¿Amigos o huéspedes que pagan?', rent: '¿Cuál es el alquiler de la estancia?', agency: '¿Por agencia o directo?', commission: '¿Qué comisión cobra {a}?', how_much: '¿Cuánto fue?', who_paid: '¿A quién pagaste?', how_paid: '¿Cómo pagaste?', how_they_paid: '¿Cómo pagaron?', who_paid_you: '¿Quién te pagó?', how_much_received: '¿Cuánto recibiste?', payment_for: '¿Para qué es?', channel: '¿Email o WhatsApp?', to_email: '¿Cuál es su correo?', to_phone: '¿Cuál es su número de WhatsApp?', message: '¿Qué debe decir?', what_todo: '¿Qué hay que hacer?', when_done: '¿Para cuándo?', who_does: '¿Quién lo hace?', which_stay: '¿Qué estancia?', service: '¿Qué servicio?', which_day: '¿Qué día?', event: '¿Qué evento es?', request: '¿Qué han pedido?', who_about: '¿De quién se trata?', remember_what: '¿Qué debo recordar?', new_status: '¿Cuál es el nuevo estado?', source: '¿De dónde viene la reserva?', unknown_villa: 'No conozco una villa llamada «{v}». ¿Cuál es?', dates_reversed: 'Las fechas están al revés — del {a} al {b}. ¿Qué fechas son?', rent_implausible: '{n} € por una estancia no parece correcto. ¿Cuál es el alquiler?', amount_implausible: '{n} € por una factura no parece correcto. ¿Cuál es el total?', which_guest: '¿Qué {n}?', new_guest: 'Huésped nuevo', not_decided: 'Sin decidir', tomorrow: 'Mañana', next_sat: 'Próximo sábado', nights7: '7 noches', nights10: '10 noches', nights14: '14 noches', paying: 'Huéspedes que pagan', friends: 'Amigos o familia', direct: 'Directo', cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta', deposit: 'Depósito', balance: 'Resto', tip: 'Propina', this_week: 'Esta semana', no_date: 'Sin fecha', nobody: 'Nadie aún', arrival_day: 'Día de llegada', chef: 'Chef privado', transfer_svc: 'Traslado aeropuerto', boat: 'Barco', bday: 'Cena de cumpleaños', dinner: 'Cena privada', boat_trip: 'Paseo en barco', deposit_paid: 'Depósito pagado', checked_in: 'Llegó', checked_out: 'Salió', airbnb: 'Airbnb', agency_src: 'Agencia', shared: 'Compartido', email: 'Email', whatsapp: 'WhatsApp',
    small_open: 'Aquí estoy — la pregunta de arriba sigue esperando tu respuesta.', small_idle: 'Cuando quieras — una reserva, un pago, la foto de un documento o una tarea.', contact_none: 'No tengo número ni correo de {n}. Añádelos en su ficha (Operaciones → estancia → Ficha del huésped).', contact_who: '¿De quién hablas?', number: 'número', email_w: 'correo', left_blank: '{f} — sin rellenar', usd: 'Importe en {c} — sin convertir', iva_mismatch: 'Base + IVA no cuadra con el total del documento', dep_before_arr: 'La salida debe ser después de la llegada', outside_stay: 'Fecha fuera de la estancia ({a} → {b}) — revísala', dup_booking: 'Ya existe una estancia de {g} en {h} en esas fechas', dup_invoice: 'La factura {n} de {v} ya está registrada', keep_nights: 'Salida movida al {d} para mantener {n} noches', cat_unknown: 'Categoría desconocida', villa_unknown: 'Villa no reconocida', missing_flag: 'Faltan detalles — se marcará para revisar' }
};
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
    const h = houseById(b.house_id); const paid = (b.payments || []).filter(p => p.received).reduce((n, p) => n + (p.amount || 0), 0);
    return ent(b.id, b.guest_name, { kind: 'stay', guest_id: b.guest_id || null, house_id: b.house_id, house: h.short_name, arrival: b.arrival, departure: b.departure, check_in: (b.check_in_time || '15:00').slice(0, 5), check_out: (b.check_out_time || '11:00').slice(0, 5), guests: b.guest_count || null, friend: !!b.friend, status: b.status, ops_status: b.ops_status || null, source: b.source_channel || 'direct', agency_id: b.agency_id || null, rent: b.rent_cents / 100, paid: paid / 100, security_deposit: b.deposit_cents || b.deposit_received_on ? { agreed: (b.deposit_cents || 0) / 100, held: held(b) ? (b.deposit_received_cents == null ? b.deposit_cents || 0 : b.deposit_received_cents) / 100 : 0, back: b.deposit_returned_on ? true : undefined } : undefined, owed: Math.max(0, b.rent_cents - paid) / 100, payments: (b.payments || []).map(p => ({ id: p.id, label: p.label, amount: (p.amount || 0) / 100, received: p.received || null, due: p.due || null })) }, [h.short_name]);
  };
  const byArrival = (a, b) => a.arrival < b.arrival ? -1 : 1;
  const stays = live.filter(upcoming).sort(byArrival).map(stayEnt);
  const deposit_stays = live.filter(b => held(b) && !upcoming(b)).sort(byArrival).map(stayEnt);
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
  const money = raw.money && typeof raw.money === 'object' && Object.keys(raw.money).length ? raw.money : { year: y, expenses_by_category_this_year: byCat, expenses_this_month: Math.round((raw.expenses || []).filter(e => !e.deleted_at && (e.date || '').startsWith(m)).reduce((n, e) => n + e.gross_cents / 100, 0) * 100) / 100, income_by_villa_this_year: byHouse, payments_still_owed: stays.filter(s => s.owed > 0).map(s => ({ stay_id: s.id, guest: s.label, owed: s.owed })) };

  // budget: keep pinned (mentioned) entities, then newest-first until the budget is met
  const ctx = { today, language: raw.language || 'English', active_house_id: raw.activeHouse || null, houses, agencies, people, guests, stays, deposit_stays, ops, jobs, expenses, vendors, facts, money, categories: CATEGORIES };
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
  // the database can follow security deposits (migration 007): the stays carry the fields
  ctx.deposits_on = raw.deposits_on === true || live.some(b => 'deposit_received_on' in b);
  return ctx;
}

// The stays a card of this kind may use. A security deposit may also be on a stay that left or was cancelled and still
// holds one (ctx.deposit_stays); every other kind sees only the stays to come.
export const forKind = (kind, ctx) => kind === 'security_deposit' && ctx && (ctx.deposit_stays || []).length ? Object.assign({}, ctx, { stays: ctx.stays.concat(ctx.deposit_stays) }) : ctx;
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
    case 'booking_id': { const r = resolve(v, 'stay', ctx); if (r.id) return r.id; if (/new guest|nouveau client|huesped nuevo/.test(l)) return { newGuest: true }; return { ask: r.candidates.length > 1 ? r.candidates : undefined }; }
    // only an agency he has, or "direct": anything else ("Gardener 120 cash") goes to the model, which tells a new agency
    // from a new expense. It used to become an agency called "Gardener 120 cash" with 15% of the rent.
    case 'agency_name': { if (/^(direct|directo|directa|en direct|none|no agency|aucune|ninguna|sin agencia)$/.test(l)) return null; const r = resolve(v, 'agency', ctx); return r.id ? ctx.agencies.find(a => a.id === r.id).label : undefined; }
    case 'channel': return /whats|text|sms|message/.test(l) ? 'whatsapp' : /mail|courriel|correo/.test(l) ? 'email' : undefined;
    case 'method': return en(['cash', 'transfer', 'card', 'direct_debit'], { cash: /cash|efectivo|especes|liquide/, transfer: /transfer|virement|transferencia|bank|banque/, card: /card|carte|tarjeta/, direct_debit: /debit|prelevement|domicil/ });
    case 'friend': return /friend|family|ami|famil|amigo|no rent|free|gratuit|gratis/.test(l) ? true : /pay|guest|client|huesped/.test(l) ? false : undefined;
    case 'payment_label': return en(['Deposit', 'Balance', 'Extra', 'Tip', 'Other'], { Deposit: /deposit|acompte|deposito|senal/, Balance: /balance|solde|resto|saldo/, Extra: /extra/, Tip: /tip|pourboire|propina/, Other: /other|autre|otro/ });
    case 'status': return en(['enquiry', 'option', 'confirmed'], { confirmed: /confirm/, enquiry: /enquir|inquir|demande|consulta/, option: /option|provisoire|provisional/ });
    case 'ops_status': return OPS_STATUS.find(s => l.replace(/ /g, '_').includes(s)) || en([], { deposit_paid: /deposit|acompte|deposito/, checked_in: /checked in|arrived|arrive|llego/, checked_out: /checked out|left|parti|salio/, preparing: /prepar/, tentative: /tentative|provis/, inquiry: /inquir|enquir|demande|consulta/, confirmed: /confirm/, cancelled: /cancel|annul/ });
    case 'source_channel': return SOURCES.find(s => l.replace(/[ .]/g, '_').includes(s)) || en([], { booking_com: /booking/, returning: /return|habitu|fidel/, referral: /refer|recommand|recomend/, airbnb: /airbnb/, agency: /agenc/, direct: /direct/ });
    case 'preference_key': return PREF_KEYS.find(k => l.includes(k)) || (/allerg/.test(l) ? 'allergy' : /veget|vegan|gluten|lactose|kosher|halal|diet|regime|dieta|food/.test(l) ? 'diet' : /bedroom|room|chambre|habitacion/.test(l) ? 'bedroom' : /birthday|anniversaire de naissance|cumplea/.test(l) ? 'birthday' : /anniversary|aniversario/.test(l) ? 'anniversary' : /baby|child|kid|toddler|enfant|bebe|nino/.test(l) ? 'children' : /wheelchair|mobility|stairs|mobilite|movilidad/.test(l) ? 'mobility' : /vip/.test(l) ? 'vip' : 'other');
    case 'service_status': return ['requested', 'booked', 'confirmed', 'delivered', 'cancelled'].find(s => l.includes(s));
    case 'request_status': return /done|complet|termin|hecho/.test(l) ? 'completed' : /progress|cours|curso/.test(l) ? 'in_progress' : /assign|attribu|asign/.test(l) ? 'assigned' : /receiv|recu|recib/.test(l) ? 'received' : undefined;
    case 'stay_task_status': return /done|complet|termin|hecho/.test(l) ? 'completed' : /problem|probleme|problema/.test(l) ? 'problem' : /progress|cours|curso/.test(l) ? 'in_progress' : /pending|attente|pendiente/.test(l) ? 'pending' : undefined;
    case 'amount': case 'rent': case 'deposit': case 'kept': case 'commission_pct': case 'price': case 'cost': { const n = parseMoney(v.replace(/%/g, '')); return n == null ? undefined : Math.abs(n); }
    case 'guest_count': { const n = parseInt(v.replace(/\D/g, ''), 10); return Number.isFinite(n) && n > 0 && n < 60 ? n : undefined; }
    case 'time': case 'start_time': case 'end_time': case 'check_in_time': case 'check_out_time': return parseTime(v) || undefined;
    case 'due': case 'date': case 'arrival': { if (field === 'arrival' && /arrival day|jour d arrivee|dia de llegada/.test(l)) return undefined; return parseDate(v, ctx.today, field === 'date' ? 'near' : 'future') || undefined; }
    case 'departure': { const nm = l.match(/(\d+)\s*(nights?|nuits?|noches?)/); if (nm) return { nights: Number(nm[1]) }; const wk = l.match(/(\d+|a|une|un|una)\s*(weeks?|semaines?|semanas?)/); if (wk) return { nights: 7 * (/^\d/.test(wk[1]) ? Number(wk[1]) : 1) }; return parseDate(v, ctx.today) || undefined; }
    case 'to': { const em = v.match(/[\w.+-]+@[\w-]+\.[\w.-]+/); if (em) return em[0]; const ph = v.match(/(?:\+|00)?\d[\d\s().-]{6,}\d/); if (ph) return ph[0].replace(/[\s().-]/g, ''); return undefined; }
    default: return v.replace(/^(it s|its|c est|es|the|le|la)\s+/i, '').replace(/^"|"$/g, '').trim();
  }
}

// ---------- state machine ----------
// state: { mode: 'idle'|'gathering'|'confirming', kind, draft, asked:[field], skipped:[field], field (when gathering), questions }
export const idleState = () => ({ mode: 'idle', kind: null, draft: null, asked: [], skipped: [], field: null, questions: 0 });
export function interpret(state, userText, tapped, ctx) {
  if (tapped && tapped.field) return { intent: 'answer', field: tapped.field, value: tapped.value };
  const l = fold(userText); ctx = forKind(state.kind, ctx);
  if (state.mode !== 'idle' && /^(never ?mind|cancel|forget it|drop it|stop|laisse tomber|annule|oublie|olvidalo|cancela|dejalo)$/.test(l)) return { intent: 'discard' };
  if (state.mode === 'gathering' && state.field && ctx) {
    const words = l.split(' ').filter(Boolean).length;
    // "Why was part of it kept?": a short reply without figures is the reason ("the broken glass table"). Decided here; the
    // model filed it as an expense and the open deposit card was lost (review, 2 December 2026).
    if (state.field === 'kept_note' && words >= 1 && words <= 12 && !/\d/.test(userText) && !/\?\s*$/.test(userText) && !/^(hi|hello|hey|thanks|thank you|ok|okay|yes|no|hola|gracias|vale|si|merci|bonjour|salut|oui|non)$/.test(l)) return { intent: 'answer', field: 'kept_note', value: userText.trim() };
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
  const stays = () => (kind === 'security_deposit' ? ctx.stays.filter(s => depositFits(s, f.deposit_step)) : ctx.stays).slice(0, 3).map(s => ({ id: s.id, label: s.label + ' · ' + s.house }));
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
  opts = opts || {}; ctx = forKind(kind, ctx); const lang = ctx.language; const un = []; let ask = null;
  const num = k => typeof f[k] === 'number';
  if (f.category && !CATEGORIES.includes(f.category)) { f.category = 'other'; un.push(S(lang, 'cat_unknown')); }
  if (f.house_id && !ctx.houses.some(h => h.id === f.house_id)) { const r = resolve(f.house_id, 'house', ctx); if (r.id) f.house_id = r.id; else { const bad = String(f.house_id); f.house_id = null; ask = { field: 'house_id', text: S(lang, 'unknown_villa', { v: bad.replace(/[-_]/g, ' ') }), options: ctx.houses.map(h => ({ id: h.id, label: h.short || h.label })) }; } }
  if (kind === 'create_expense' && num('amount') && f.amount < 0) { kind = 'record_payment'; f.amount = Math.abs(f.amount); if (!f.guest_name && f.vendor) f.guest_name = f.vendor; }
  if (kind === 'record_payment' && num('amount')) f.amount = Math.abs(f.amount);
  if (num('amount') && f.amount > 500000 && !opts.allowLarge) { ask = ask || { field: 'amount', text: S(lang, 'amount_implausible', { n: f.amount }), options: [] }; f.amount = null; }
  if (kind === 'create_booking' && num('rent') && (f.rent > 500000 || f.rent < 0)) { ask = ask || { field: 'rent', text: S(lang, 'rent_implausible', { n: f.rent }), options: [] }; f.rent = null; }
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
  if (kind === 'create_expense' && f.invoice_number && f.vendor) { const dup = ctx.expenses.find(e => e.invoice && fold(e.invoice) === fold(f.invoice_number) && fold(e.vendor || '') === fold(f.vendor)); if (dup) un.push(S(lang, 'dup_invoice', { n: f.invoice_number, v: f.vendor })); }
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
const SECURITY_RE = /\b(?:security|damage|damages|breakage|breakages|refundable)\s+deposits?\b(?!\s+(?:box|boxes|safe))|\bdeposits?\s+(?:for|against)\s+(?:damages?|breakages?)\b|\bfian[cz]as?\b|\b(?:la|sa|leur|une|ma|notre|votre|the|their|his|her)\s+cautions?\b|\bcautions?\s+(?:de|of)\s+\d|\b\w*kaution\w*\b|\bwaarborg(?:som)?\b|\bborgsom\b|\b(?:de|die|hun|zijn|haar|onze|het)\s+borg\b|\bcauzion[ei]\b|\bdeposito cauzionale\b|\bdepots? de garantie\b|\bdeposito de (?:garantia|seguridad)\b|\b(?:the|their|his|her)\s+(?:security\s+)?bond\b/;
// a plain "deposit", counted as the security deposit only right after the app spoke of one ("Tell me when it arrives.")
const BARE_DEPOSIT_RE = /\b(?:deposits?|deposito|depot)\b/;
const KEPT_RE = /\b(?:kept|keep|keeping|keeps|retain(?:ed|ing)?|withh[eo]ld(?:ing)?|deduct(?:ed|ing)?|minus|less|garde|gardee?s?|garder|retenu|retenue|moins|quede|quedo|quedamos|retuve|retenid[oa]|descontad[oa]|menos|behalten|einbehalten|abzuglich|ingehouden|minder|trattenut[oaie])\b/;
const BACK_RE = /\b(?:gave|give|giving|given|gives|paid|pay|paying|sent|send|sending|transferred|wired)\b.{0,60}?\bback\b|\b(?:returned|return|returning|refunded|refund|refunding|reimbursed|rendu|rendue|rendre|rembourse|remboursee|rembourser|restitu\w*|devuelt[oa]|devolvi|devolvimos|devolver|devuelvo|zuruckgegeben|zuruckgezahlt|zuruckuberwiesen|terugbetaald|teruggegeven|teruggestort)\b/;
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
const NUMTOK = '\\d{1,3}(?:[ .,]\\d{3})+(?:[.,]\\d{1,2})?(?: ?k)?|\\d+(?:[.,]\\d{1,2})?(?: ?k)?';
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
// A money card from this message, when the owner spoke of a security deposit. euros: the card's amount; kind: the
// card's kind; opts.bare: a plain "deposit" counts (the app has just spoken of one). Returns
//   null                    the card is not about the deposit: it stays as it is
//   { other: euros }        the deposit is a different figure said beside it: the card stays, with a warning
//   { unsure: true }        it cannot be told whether this money is the deposit: the app asks (rule 2), never guesses
//   { step: 'due' }         the deposit is still to come: nothing to record
//   { step: 'received' }    it arrived
//   { step: 'returned', backEuros, keptEuros, keptNote }   it went back, all or in part (null = not said)
export function securityDepositRead(text, euros, kind, opts) {
  opts = opts || {};
  const isSec = p => SECURITY_RE.test(fold(p)) || (!!opts.bare && BARE_DEPOSIT_RE.test(fold(p)));
  const parts = clausesOf(text); const sec = parts.filter(isSec);
  if (!sec.length) return null;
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
  const figs = sec.flatMap(p => opts.bare && !SECURITY_RE.test(fold(p)) ? [] : depositFigures(p));
  const ret = () => {
    const keptPart = parts.find(keptIn);
    const why = keptPart ? fold(keptPart).match(/\b(?:for|por|pour|fur|voor|per)\s+(?:the |la |el |le |les |los |las |die |der |de |het |il |i )?([a-z][a-z ]{2,79})$/) : null;
    const keptNote = why ? why[1].trim() : null;
    if (keptHere) return { step: 'returned', backEuros: null, keptEuros: euros, keptNote };
    const keptSaid = keptPart ? [...centsIn(keptPart)].filter(x => x >= 100 && x !== c) : [];
    if (keptSaid.length) return { step: 'returned', backEuros: null, keptEuros: keptSaid[0] / 100, keptNote };
    return { step: 'returned', backEuros: c === null ? null : euros, keptEuros: c === null && !keptPart ? 0 : null, keptNote: null };
  };
  const step = () => back ? ret() : { step: 'received' };
  // money paid out with no word that the deposit went back is an expense (the glazier paid "out of the deposit")
  if (kind === 'create_expense' && !back) return figs.includes(c) ? { unsure: true } : null;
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
// written; only "I've/I have ..." was rewritten. A sentence with such a word and no negation or condition is replaced by
// a neutral one ("Nothing is saved until you tap Confirm." stays). A question is never a claim.
const SAVED_RE = /\b(?:saved|recorded|filed|logged|added|booked|done|stored|registered|noted|created|updated|sent)\b|\b(?:guardad[oa]s?|registrad[oa]s?|anotad[oa]s?|hecho|listo|(?:enregistr|not|ajout)é(?:e|es|s)?)(?![a-zàâçéèêëîïôûùüÿ])/i;
const NOT_CLAIM_RE = /\b(?:not|nothing|never|no|cannot|until|once|after|when|if|unless|pas|rien|jamais|nada|nunca|hasta|cuando)\b|n['’]t\b/i;
export function noSavedClaim(reply, lang) {
  let said = false;
  const out = String(reply || '').split(/(?<=[.!?])\s+/).filter(Boolean).map(p => { if (/\?\s*$/.test(p) || !SAVED_RE.test(p) || NOT_CLAIM_RE.test(p)) return p; const first = !said; said = true; return first ? S(lang, 'to_confirm') : null; }).filter(Boolean);
  return said ? out.join(' ') : String(reply || '');
}
const answerOnly = reply => ({ proposal: { kind: 'answer', reply, summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [] }, state: idleState() });

// ---------- post-model pipeline ----------
// Takes the model's proposal + state + ctx + thread; returns { proposal, state } ready for the client.
export function finalize(parsed, state, ctx, thread, opts) {
  opts = opts || {}; const lang = ctx.language;
  const merged = Object.assign({}, state.draft || {});
  const fresh = parsed.fields || {}; Object.keys(fresh).forEach(k => { if (has(fresh[k])) merged[k] = fresh[k]; });
  let kind = parsed.kind;
  const lastU = fold(stripLabel(([...(thread || [])].reverse().find(m => m.role === 'user') || {}).text || ''));
  const editVerb = /\b(move|change|update|switch|reschedule|instead|actually|not|no longer|cancel|remove|delete|deplace|modifie|cambia|mueve|reassign|assign)\b/.test(lastU);
  if (kind === 'update_booking' && !editVerb && /\b(coming|arriv|staying|stay|book|rent|from|for a week|nights?)\b/.test(lastU) && state.mode === 'idle') { kind = 'create_booking'; delete fresh.booking_id; }
  if (kind === 'update_task' && !editVerb && /\b(needs? to|must|has to|should|fix|clean|trim|repair|check|order|call)\b/.test(lastU) && state.mode === 'idle') { kind = 'create_task'; if (fresh.assignee && !/^[A-Za-z]/.test(String(fresh.assignee))) delete fresh.assignee; delete fresh.task_id; }
  if (kind === 'update_booking' && state.mode === 'idle' && fresh.booking_id) { const st0 = ctx.stays.find(s => s.id === fresh.booking_id); if (st0 && fresh.arrival && fresh.arrival !== st0.arrival && !editVerb) { kind = 'create_booking'; delete fresh.booking_id; } }
  if (state.mode !== 'idle' && state.kind && RECORD_KINDS.includes(kind) && kind !== state.kind && opts.intent !== 'new') kind = state.kind;
  if (kind === 'create_booking' && parsed.kind === 'update_booking') { const st0 = ctx.stays.find(s => s.id === merged.booking_id); if (st0 && !merged.guest_name) merged.guest_name = st0.label; delete merged.booking_id; }
  if (kind === 'create_task' && parsed.kind === 'update_task') { const t0 = ctx.jobs.find(j => j.id === merged.task_id); if (t0 && !merged.title) merged.title = t0.label; if (t0 && !merged.house_id) merged.house_id = ctx.houses.find(h => h.short === t0.house || h.label === t0.house) ? ctx.houses.find(h => h.short === t0.house || h.label === t0.house).id : merged.house_id; delete merged.task_id; }
  // A security deposit is never rent and never an expense: a payment or an expense card for one becomes a security
  // deposit card (or, before the database can follow deposits, a sentence that says why nothing was recorded).
  const rawU = stripLabel(([...(thread || [])].reverse().find(m => m.role === 'user') || {}).text || '');
  if ((kind === 'record_payment' || kind === 'create_expense') && opts.intent !== 'answer') {
    // right after the app spoke of a security deposit, a plain "deposit" is that one ("Tell me when it arrives.")
    const prevA = ([...(thread || [])].reverse().find((m, i, arr) => m.role !== 'user' && arr.slice(0, i).some(x => x.role === 'user')) || {}).text || '';
    const bare = SECURITY_RE.test(fold(prevA)) || /fianza|caution|security deposit/i.test(prevA);
    const docWords = opts.document ? ' ' + [parsed.summary, merged.description, merged.note].filter(Boolean).join('. ') : '';
    const toGuest = kind === 'create_expense' && !!merged.vendor && !!(resolve(String(merged.vendor), 'stay', forKind('security_deposit', ctx)).id || resolve(String(merged.vendor), 'guest', ctx).id);
    const sd = securityDepositRead(rawU + docWords, typeof merged.amount === 'number' ? merged.amount : null, kind, { bare, toGuest });
    if (sd && sd.other != null) parsed.__depositMixed = sd.other;
    else if (sd && sd.unsure) return answerOnly(S(lang, kind === 'create_expense' ? 'dep_which_out' : 'dep_which_in', { n: typeof merged.amount === 'number' ? Math.abs(merged.amount) : '?' }));
    else if (sd && sd.step) {
      const out = sd.step === 'returned';
      if (sd.step === 'due') return answerOnly(S(lang, 'dep_not_rent') + ' ' + S(lang, 'dep_when'));
      if (!ctx.deposits_on) return answerOnly(S(lang, out ? 'dep_not_expense' : 'dep_not_rent') + ' ' + S(lang, 'dep_later'));
      const amt0 = typeof merged.amount === 'number' ? Math.abs(merged.amount) : null, how0 = merged.method || null;
      const hold = /\b(?:card hold|hold on (?:the|his|her|their) card|pre ?auth\w*|retencion|empreinte|vorautoris\w*)\b/.test(fold(rawU));
      const keep = { booking_id: merged.booking_id || null, guest_name: kind === 'record_payment' ? (merged.guest_name || null) : (merged.guest_name || merged.vendor || null), house_id: merged.house_id || null, date: merged.date || null };
      Object.keys(merged).forEach(k => { delete merged[k]; });
      Object.assign(merged, keep, sd.step === 'received' ? { deposit_step: 'received', amount: amt0, method: hold ? 'card_hold' : how0 } : { deposit_step: 'returned', amount: sd.backEuros, kept: sd.keptEuros, kept_note: sd.keptNote || null });
      kind = 'security_deposit';
    }
  } else if (kind === 'security_deposit') {
    if (!['received', 'returned'].includes(merged.deposit_step)) merged.deposit_step = BACK_RE.test(fold(rawU)) || KEPT_RE.test(fold(rawU)) ? 'returned' : 'received';
    if (!ctx.deposits_on) return answerOnly(S(lang, merged.deposit_step === 'returned' ? 'dep_not_expense' : 'dep_not_rent') + ' ' + S(lang, 'dep_later'));
    // "gave the Smiths their security deposit back": all of it, nothing kept (only said in the first message)
    if (state.mode === 'idle' && merged.deposit_step === 'returned' && merged.kept == null && merged.amount == null && !KEPT_RE.test(fold(rawU))) merged.kept = 0;
  }
  if (kind === 'security_deposit') { if (typeof merged.amount === 'number') merged.amount = Math.abs(merged.amount); if (typeof merged.kept === 'number') merged.kept = Math.abs(merged.kept); }
  const sctx = forKind(kind, ctx);   // a security deposit may be on a stay that left or was cancelled; nothing else may
  // stays referenced by name → id, once, here
  if (STAY_KINDS.includes(kind) && merged.booking_id && !(opts.tapped && opts.tapped.field === 'booking_id')) { const r = resolveInThread(thread, 'stay', sctx); if (!r.id && r.candidates.length > 1 && r.candidates.some(cd => cd.id === merged.booking_id)) { merged.booking_id = null; parsed.__ask = { field: 'booking_id', text: S(lang, 'which_stay'), options: r.candidates.map(cd => ({ id: cd.id, label: cd.label + ' · ' + cd.hint })) }; } }
  if (STAY_KINDS.includes(kind) && !merged.booking_id) {
    // A deposit names its guest. A guest with no stay in the records takes no stay from the rest of the message and is
    // not put on the only stay: the Browns' deposit landed on the Smiths' stay (review, 2 December 2026). It asks.
    const named = kind === 'security_deposit' && has(merged.guest_name) ? resolve(String(merged.guest_name), 'stay', sctx) : null;
    const r = named || resolveInThread(thread, 'stay', sctx);
    const pool = kind === 'security_deposit' ? sctx.stays.filter(st => depositFits(st, merged.deposit_step)) : sctx.stays;
    if (r.id) { merged.booking_id = r.id; if (named && parsed.__ask && parsed.__ask.field === 'booking_id') delete parsed.__ask; }   // its own guest's name names one stay: nothing to ask
    else if (r.candidates.length > 1) parsed.__ask = { field: 'booking_id', text: S(lang, 'which_stay'), options: r.candidates.map(c => ({ id: c.id, label: c.label + ' · ' + c.hint })) }; else if (!named && pool.length === 1) merged.booking_id = pool[0].id;
  }
  // villa named anywhere in this conversation beats an inferred one
  if (['create_booking', 'create_expense', 'create_task', 'record_payment', 'add_note'].includes(kind)) { const r = resolveInThread(thread, 'house', ctx); if (r.id) merged.house_id = r.id; else if (!merged.house_id && ctx.active_house_id) merged.house_id = ctx.active_house_id; }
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
  if (kind === 'record_payment' && merged.booking_id) { const st = ctx.stays.find(s => s.id === merged.booking_id); if (st) { if (!has(merged.guest_name)) merged.guest_name = st.label; if (!has(merged.house_id)) merged.house_id = st.house_id; } }
  if (kind === 'create_booking' && merged.friend == null && Number(merged.rent) > 0) merged.friend = false;
  if (merged.assignee && ctx.people.some(p => p.id === merged.assignee)) merged.assignee = ctx.people.find(p => p.id === merged.assignee).label;
  if (merged.vendor && ctx.people.some(p => p.id === merged.vendor)) merged.vendor = ctx.people.find(p => p.id === merged.vendor).label;
  const v = validate(kind, merged, ctx, opts);
  kind = v.kind;
  if (parsed.__depositMixed != null) v.unresolved.push(S(lang, 'dep_mixed', { n: parsed.__depositMixed }));
  if (parsed.__depositSum != null) v.unresolved.push(S(lang, 'dep_sum', { n: parsed.__depositSum }));
  const nextState = { mode: 'gathering', kind, draft: v.fields, asked: (state.asked || []).slice(), skipped: (state.skipped || []).slice(), field: null, questions: state.questions || 0 };
  // "Through an agency, or direct?" is answered by a contract between the owner and the guest (a document, source
  // direct and no agency printed), or by the owner's own word "direct". A spoken booking is NOT direct because he named
  // no agency: then the question stays.
  if (kind === 'create_booking' && !has(v.fields.agency_name) && v.fields.friend !== true && ['direct', 'referral', 'returning'].includes(v.fields.source_channel)) {
    const said = fold((thread || []).filter(m => m.role === 'user').slice(-2).map(m => m.text || '').join(' '));
    if (opts.document || /\b(direct\w*|directo|directa|no agency|without (an? )?agency|sin agencia|sans agence|privately|referr\w+|returning)\b/.test(said)) { if (!nextState.asked.includes('agency_name')) nextState.asked.push('agency_name'); }
  }
  let question = parsed.__ask || v.ask || null;
  if (!question) {
    const modelQ = parsed.question && parsed.question.field && !has(v.fields[parsed.question.field]) && !nextState.asked.includes(parsed.question.field) ? parsed.question : null;
    question = nextQuestion(kind, v.fields, nextState, ctx) || (modelQ && requiredFor(kind, v.fields, ctx).some(r => r[0] === modelQ.field) ? modelQ : null);
  }
  if (question && nextState.questions >= 6) { question = null; v.unresolved.push(S(lang, 'missing_flag')); }
  const done = !question;
  if (question) { nextState.field = question.field; nextState.lastQuestion = question.text; nextState.asked.push(question.field); nextState.questions += 1; }
  else nextState.mode = 'confirming';
  // never claim to have saved (rule 6): "I've saved" becomes "I am preparing"; any other sentence that says it is saved,
  // recorded, filed, logged, added, booked or done becomes a neutral one
  let reply = noSavedClaim(String(parsed.reply || '').replace(/\b(I['’]?ve|I have|have) (sent|saved|added|created|recorded|booked)\b/i, 'I am preparing'), lang);
  // the question goes to the end; what came before it stays ("The total is under a stain, I cannot read it." used to be
  // replaced by "How much was it?" alone, so he did not learn why he was asked)
  if (question && (!reply || /\?\s*$/.test(reply))) { const before = reply.replace(/[^.!?]*\?\s*$/, '').trim(); reply = before && before !== reply ? before + ' ' + question.text : question.text; }
  const proposal = { kind, reply, summary: parsed.summary || '', done, confidence: parsed.confidence == null ? 0.8 : parsed.confidence, question: question ? { text: question.text, field: question.field, options: (question.options || []).slice(0, 3) } : null, fields: v.fields, field_sources: Array.isArray(parsed.field_sources) ? parsed.field_sources : [], unresolved: v.unresolved };
  return { proposal, state: nextState };
}
// apply a tapped/typed answer deterministically; returns null when the answer needs the model
export function applyAnswer(state, field, raw, ctx) {
  ctx = forKind(state.kind, ctx);
  const r = parseAnswer(field, raw, ctx);
  const s = { mode: state.mode, kind: state.kind, draft: Object.assign({}, state.draft || {}), asked: (state.asked || []).slice(), skipped: (state.skipped || []).slice(), field: null, questions: state.questions || 0 };
  if (r && r.skip) { s.skipped.push(field); return { state: s, ask: null }; }
  if (r === undefined) return null;
  if (r && r.ask) { s.field = field; return { state: s, ask: { field, text: field === 'house_id' ? S(ctx.language, 'unknown_villa', { v: raw }) : S(ctx.language, 'which_stay'), options: r.ask } }; }
  if (r && r.newGuest) { s.kind = 'create_booking'; s.draft = { guest_name: null }; return { state: s, ask: null }; }
  if (r && r.nights != null) { if (s.draft.arrival) s.draft.departure = addDays(s.draft.arrival, r.nights); else s.draft.nights = r.nights; return { state: s, ask: null }; }
  if (field === 'house_id' && r === '__shared') { s.draft.house_id = null; s.skipped.push('house_id'); return { state: s, ask: null }; }
  s.draft[field] = r;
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
