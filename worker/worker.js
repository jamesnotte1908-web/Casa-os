// Casa OS — Cloudflare Worker v40. Paste this whole file into the Worker's online editor.
// Text assistant (/ai/intake) → Claude (Anthropic). Voice transcription (/ai/transcribe) → Gemini.
// The block between CORE-BEGIN and CORE-END is generated from site/assistant-core.js — do not edit it here.
//
// Settings → Variables and Secrets:
//   ANTHROPIC_API_KEY (Secret) · ANTHROPIC_MODEL (Text, default claude-sonnet-4-5) · ANTHROPIC_FALLBACK_MODEL (Text, optional)
//   GEMINI_API_KEY (Secret) · GEMINI_MODEL (Text, default gemini-3.6-flash) · GEMINI_FALLBACK_MODEL (Text, optional)
//   SUPABASE_URL · SUPABASE_ANON_KEY (Secret) · ALLOWED_ORIGINS (Text, comma separated, no spaces)
const CORE_HASH = '5b6a18e8';

// ===== CORE-BEGIN (generated from site/assistant-core.js) =====
// Casa OS — assistant core. ONE source for the Worker (inlined) and the site (tests + chip parsing).
// Pure functions only: no fetch, no DOM. Everything the model is told, and everything decided
// deterministically about its answer, lives here.

const CATEGORIES = ['garden','pool','gas','electricity','water','internet_tv','cleaning','laundry_linen','maintenance_repairs','appliances','pest_control','security_alarm','staff_wages','staff_social_security','chef_catering','concierge_services','transport_fuel','supplies_consumables','furniture_decor','insurance','property_tax_ibi','community_fees','licences_permits','professional_fees','agency_commission','bank_fees','marketing_photography','guest_refund','other'];
const OPS_STATUS = ['inquiry','tentative','confirmed','deposit_paid','preparing','checked_in','checked_out','completed','cancelled'];
const SOURCES = ['direct','airbnb','booking_com','agency','referral','returning','other'];
const PREF_KEYS = ['allergy','diet','children','mobility','bedroom','drinks','temperature','privacy','birthday','anniversary','vip','other'];
const KINDS = ['create_booking','create_expense','record_payment','send_message','create_task','complete_task','update_booking','update_task','update_expense','delete_booking','delete_task','delete_expense','add_note','remember_fact','remember_contact','export_csv','answer','chat','unclear','add_service','update_service','add_event','add_request','update_request','remember_preference','set_status','set_source','update_stay_task'];
const RECORD_KINDS = KINDS.filter(k => !['answer', 'chat', 'unclear'].includes(k));
const STAY_KINDS = ['add_service','update_service','add_event','add_request','update_request','set_status','set_source','update_stay_task','record_payment','update_booking','delete_booking'];

// ---------- text folding ----------
const fold = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9@+ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['the','a','an','of','for','and','to','at','in','on','with','from','family','familia','famille','mr','mrs','ms','dr','monsieur','madame','sr','sra','les','los','las','le','la','el','de','du','des','villa','casa','can','house']);
const tokens = s => fold(s).split(' ').filter(w => w && !STOP.has(w));

// ---------- language ----------
const LANG = (l) => /fr/i.test(l || '') ? 'fr' : /es|span/i.test(l || '') ? 'es' : 'en';
const STR = {
  en: { which_villa: 'Which villa?', which_villa_for: 'Which villa is this for?', when_arrive: 'When do they arrive?', when_leave: 'When do they leave?', who_staying: 'Who is staying?', friend_or_paying: 'Friends, or paying guests?', rent: 'What is the rent for the stay?', agency: 'Through an agency, or direct?', commission: 'What commission does {a} take?', how_much: 'How much was it?', who_paid: 'Who did you pay?', how_paid: 'How did you pay?', how_they_paid: 'How did they pay?', who_paid_you: 'Who paid you?', how_much_received: 'How much did you receive?', payment_for: 'What is it for?', channel: 'Email or WhatsApp?', to_email: 'What is their email address?', to_phone: 'What is their WhatsApp number?', message: 'What should it say?', what_todo: 'What needs doing?', when_done: 'When should it be done?', who_does: 'Who should do it?', which_stay: 'Which stay?', service: 'What service?', which_day: 'Which day?', event: 'What is the event?', request: 'What did they ask for?', who_about: 'Who is this about?', remember_what: 'What should I remember?', new_status: 'What is the new status?', source: 'Where did it come from?', unknown_villa: 'I do not know a villa called “{v}”. Which one do you mean?', dates_reversed: 'Those dates are the wrong way round — the {a} to the {b}. What are the dates?', rent_implausible: '{n} € for one stay does not look right. What is the rent?', amount_implausible: '{n} € for one invoice does not look right. What is the total?', which_guest: 'Which {n}?', new_guest: 'New guest', not_decided: 'Not decided', tomorrow: 'Tomorrow', next_sat: 'Next Saturday', nights7: '7 nights', nights10: '10 nights', nights14: '14 nights', paying: 'Paying guests', friends: 'Friends or family', direct: 'Direct', cash: 'Cash', transfer: 'Transfer', card: 'Card', deposit: 'Deposit', balance: 'Balance', tip: 'Tip', this_week: 'This week', no_date: 'No date', nobody: 'Nobody yet', arrival_day: 'Arrival day', chef: 'Private chef', transfer_svc: 'Airport transfer', boat: 'Boat', bday: 'Birthday dinner', dinner: 'Private dinner', boat_trip: 'Boat trip', deposit_paid: 'Deposit paid', checked_in: 'Checked in', checked_out: 'Checked out', airbnb: 'Airbnb', agency_src: 'Agency', shared: 'Shared', email: 'Email', whatsapp: 'WhatsApp',
    small_open: 'I am here — the question above is still waiting for your answer.', small_idle: 'Ready when you are — a booking, a payment, an invoice photo or a job.', contact_none: 'No number or email on file for {n}. Add them in the guest profile (Operations → stay → Guest profile).', contact_who: 'Who do you mean?', number: 'number', email_w: 'email', left_blank: '{f} — left blank', usd: 'Amount is in {c} — not converted', iva_mismatch: 'Base + IVA does not equal the total on this document', dep_before_arr: 'Departure must come after arrival', outside_stay: 'Date is outside the stay ({a} → {b}) — check it', dup_booking: 'A stay for {g} at {h} on these dates already exists', dup_invoice: 'Invoice {n} from {v} is already filed', keep_nights: 'Departure moved to {d} to keep {n} nights', cat_unknown: 'Category was not one I know', villa_unknown: 'Villa not recognised', missing_flag: 'Some details are still missing — it will be flagged for review' },
  fr: { which_villa: 'Quelle villa ?', which_villa_for: 'Pour quelle villa ?', when_arrive: 'Quand arrivent-ils ?', when_leave: 'Quand partent-ils ?', who_staying: 'Qui séjourne ?', friend_or_paying: 'Des amis, ou des clients payants ?', rent: 'Quel est le loyer du séjour ?', agency: 'Via une agence, ou en direct ?', commission: 'Quelle commission prend {a} ?', how_much: 'Combien ?', who_paid: 'Qui avez-vous payé ?', how_paid: 'Comment avez-vous payé ?', how_they_paid: 'Comment ont-ils payé ?', who_paid_you: 'Qui vous a payé ?', how_much_received: 'Combien avez-vous reçu ?', payment_for: 'Pour quoi ?', channel: 'E-mail ou WhatsApp ?', to_email: 'Quelle est son adresse e-mail ?', to_phone: 'Quel est son numéro WhatsApp ?', message: 'Que doit dire le message ?', what_todo: 'Que faut-il faire ?', when_done: 'Pour quand ?', who_does: 'Qui s’en occupe ?', which_stay: 'Quel séjour ?', service: 'Quel service ?', which_day: 'Quel jour ?', event: 'Quel événement ?', request: 'Qu’ont-ils demandé ?', who_about: 'De qui s’agit-il ?', remember_what: 'Que dois-je retenir ?', new_status: 'Quel est le nouveau statut ?', source: 'D’où vient la réservation ?', unknown_villa: 'Je ne connais pas de villa « {v} ». Laquelle ?', dates_reversed: 'Les dates sont inversées — du {a} au {b}. Quelles sont les dates ?', rent_implausible: '{n} € pour un séjour semble faux. Quel est le loyer ?', amount_implausible: '{n} € pour une facture semble faux. Quel est le total ?', which_guest: 'Quel {n} ?', new_guest: 'Nouveau client', not_decided: 'Pas décidé', tomorrow: 'Demain', next_sat: 'Samedi prochain', nights7: '7 nuits', nights10: '10 nuits', nights14: '14 nuits', paying: 'Clients payants', friends: 'Amis ou famille', direct: 'Direct', cash: 'Espèces', transfer: 'Virement', card: 'Carte', deposit: 'Acompte', balance: 'Solde', tip: 'Pourboire', this_week: 'Cette semaine', no_date: 'Sans date', nobody: 'Personne pour l’instant', arrival_day: 'Jour d’arrivée', chef: 'Chef privé', transfer_svc: 'Transfert aéroport', boat: 'Bateau', bday: 'Dîner d’anniversaire', dinner: 'Dîner privé', boat_trip: 'Sortie en bateau', deposit_paid: 'Acompte reçu', checked_in: 'Arrivé', checked_out: 'Parti', airbnb: 'Airbnb', agency_src: 'Agence', shared: 'Partagé', email: 'E-mail', whatsapp: 'WhatsApp',
    small_open: 'Je suis là — la question ci-dessus attend toujours votre réponse.', small_idle: 'Prêt quand vous voulez — une réservation, un paiement, une facture en photo ou une tâche.', contact_none: 'Ni numéro ni e-mail pour {n}. Ajoutez-les dans sa fiche (Opérations → séjour → Fiche client).', contact_who: 'De qui parlez-vous ?', number: 'numéro', email_w: 'e-mail', left_blank: '{f} — non renseigné', usd: 'Montant en {c} — non converti', iva_mismatch: 'Base + IVA ne fait pas le total de ce document', dep_before_arr: 'Le départ doit suivre l’arrivée', outside_stay: 'Date hors séjour ({a} → {b}) — à vérifier', dup_booking: 'Un séjour pour {g} à {h} à ces dates existe déjà', dup_invoice: 'La facture {n} de {v} est déjà enregistrée', keep_nights: 'Départ déplacé au {d} pour garder {n} nuits', cat_unknown: 'Catégorie inconnue', villa_unknown: 'Villa non reconnue', missing_flag: 'Des détails manquent — sera marqué à vérifier' },
  es: { which_villa: '¿Qué villa?', which_villa_for: '¿Para qué villa?', when_arrive: '¿Cuándo llegan?', when_leave: '¿Cuándo se van?', who_staying: '¿Quién se aloja?', friend_or_paying: '¿Amigos o huéspedes que pagan?', rent: '¿Cuál es el alquiler de la estancia?', agency: '¿Por agencia o directo?', commission: '¿Qué comisión cobra {a}?', how_much: '¿Cuánto fue?', who_paid: '¿A quién pagaste?', how_paid: '¿Cómo pagaste?', how_they_paid: '¿Cómo pagaron?', who_paid_you: '¿Quién te pagó?', how_much_received: '¿Cuánto recibiste?', payment_for: '¿Para qué es?', channel: '¿Email o WhatsApp?', to_email: '¿Cuál es su correo?', to_phone: '¿Cuál es su número de WhatsApp?', message: '¿Qué debe decir?', what_todo: '¿Qué hay que hacer?', when_done: '¿Para cuándo?', who_does: '¿Quién lo hace?', which_stay: '¿Qué estancia?', service: '¿Qué servicio?', which_day: '¿Qué día?', event: '¿Qué evento es?', request: '¿Qué han pedido?', who_about: '¿De quién se trata?', remember_what: '¿Qué debo recordar?', new_status: '¿Cuál es el nuevo estado?', source: '¿De dónde viene la reserva?', unknown_villa: 'No conozco una villa llamada «{v}». ¿Cuál es?', dates_reversed: 'Las fechas están al revés — del {a} al {b}. ¿Qué fechas son?', rent_implausible: '{n} € por una estancia no parece correcto. ¿Cuál es el alquiler?', amount_implausible: '{n} € por una factura no parece correcto. ¿Cuál es el total?', which_guest: '¿Qué {n}?', new_guest: 'Huésped nuevo', not_decided: 'Sin decidir', tomorrow: 'Mañana', next_sat: 'Próximo sábado', nights7: '7 noches', nights10: '10 noches', nights14: '14 noches', paying: 'Huéspedes que pagan', friends: 'Amigos o familia', direct: 'Directo', cash: 'Efectivo', transfer: 'Transferencia', card: 'Tarjeta', deposit: 'Depósito', balance: 'Resto', tip: 'Propina', this_week: 'Esta semana', no_date: 'Sin fecha', nobody: 'Nadie aún', arrival_day: 'Día de llegada', chef: 'Chef privado', transfer_svc: 'Traslado aeropuerto', boat: 'Barco', bday: 'Cena de cumpleaños', dinner: 'Cena privada', boat_trip: 'Paseo en barco', deposit_paid: 'Depósito pagado', checked_in: 'Llegó', checked_out: 'Salió', airbnb: 'Airbnb', agency_src: 'Agencia', shared: 'Compartido', email: 'Email', whatsapp: 'WhatsApp',
    small_open: 'Aquí estoy — la pregunta de arriba sigue esperando tu respuesta.', small_idle: 'Cuando quieras — una reserva, un pago, una foto de factura o una tarea.', contact_none: 'No tengo número ni correo de {n}. Añádelos en su ficha (Operaciones → estancia → Ficha del huésped).', contact_who: '¿De quién hablas?', number: 'número', email_w: 'correo', left_blank: '{f} — sin rellenar', usd: 'Importe en {c} — sin convertir', iva_mismatch: 'Base + IVA no cuadra con el total del documento', dep_before_arr: 'La salida debe ser después de la llegada', outside_stay: 'Fecha fuera de la estancia ({a} → {b}) — revísala', dup_booking: 'Ya existe una estancia de {g} en {h} en esas fechas', dup_invoice: 'La factura {n} de {v} ya está registrada', keep_nights: 'Salida movida al {d} para mantener {n} noches', cat_unknown: 'Categoría desconocida', villa_unknown: 'Villa no reconocida', missing_flag: 'Faltan detalles — se marcará para revisar' }
};
const S = (lang, key, vars) => { const l = LANG(lang); let s = (STR[l] && STR[l][key]) || STR.en[key] || key; Object.keys(vars || {}).forEach(k => { s = s.split('{' + k + '}').join(String(vars[k])); }); return s; };

// ---------- entities ----------
function aliasesFor(name) {
  const t = tokens(name); const out = new Set([fold(name)]);
  t.forEach(w => { if (w.length >= 3) out.add(w); });
  if (t.length > 1) { out.add(t[t.length - 1]); out.add(t[0]); }
  return [...out].filter(Boolean);
}
const ent = (id, label, extra, aliases) => Object.assign({ id, label, aliases: [...new Set((aliases || []).concat(aliasesFor(label)))] }, extra || {});

// raw: the site's data arrays (already filtered by workspace). thread: [{role,text}]. budget: chars.
function buildContext(raw, thread, opts) {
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
  const stays = live.filter(b => b.status !== 'cancelled' && b.departure >= today).sort((a, b) => a.arrival < b.arrival ? -1 : 1).map(b => {
    const h = houseById(b.house_id); const paid = (b.payments || []).filter(p => p.received).reduce((n, p) => n + (p.amount || 0), 0);
    return ent(b.id, b.guest_name, { kind: 'stay', guest_id: b.guest_id || null, house_id: b.house_id, house: h.short_name, arrival: b.arrival, departure: b.departure, check_in: (b.check_in_time || '15:00').slice(0, 5), check_out: (b.check_out_time || '11:00').slice(0, 5), guests: b.guest_count || null, friend: !!b.friend, status: b.status, ops_status: b.ops_status || null, source: b.source_channel || 'direct', agency_id: b.agency_id || null, rent: b.rent_cents / 100, paid: paid / 100, owed: Math.max(0, b.rent_cents - paid) / 100, payments: (b.payments || []).map(p => ({ id: p.id, label: p.label, amount: (p.amount || 0) / 100, received: p.received || null, due: p.due || null })) }, [h.short_name]);
  });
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
  const money = { year: y, expenses_by_category_this_year: byCat, expenses_this_month: Math.round((raw.expenses || []).filter(e => !e.deleted_at && (e.date || '').startsWith(m)).reduce((n, e) => n + e.gross_cents / 100, 0) * 100) / 100, income_by_villa_this_year: byHouse, payments_still_owed: stays.filter(s => s.owed > 0).map(s => ({ stay_id: s.id, guest: s.label, owed: s.owed })) };

  // budget: keep pinned (mentioned) entities, then newest-first until the budget is met
  const ctx = { today, language: raw.language || 'English', active_house_id: raw.activeHouse || null, houses, agencies, people, guests, stays, ops, jobs, expenses, vendors, facts, money, categories: CATEGORIES };
  const size = () => JSON.stringify(ctx).length;
  const shrinkers = [['expenses', 10], ['vendors', 25], ['jobs', 25], ['guests', 40], ['stays', 30], ['ops', 15], ['expenses', 5], ['jobs', 12], ['guests', 20], ['stays', 15], ['ops', 8], ['vendors', 10], ['guests', 10], ['stays', 8], ['ops', 4]];
  const pinnedIds = {};
  for (const key of ['houses', 'agencies', 'people', 'guests', 'stays', 'jobs', 'expenses', 'vendors']) pinnedIds[key] = new Set((ctx[key] || []).filter(e => e.aliases && mentioned(e)).map(e => e.id));
  pinnedIds.ops = new Set(ctx.ops.filter(o => pinnedIds.stays.has(o.stay_id)).map(o => o.stay_id));
  for (const [key, keep] of shrinkers) {
    if (size() <= budget) break;
    const list = ctx[key]; if (!Array.isArray(list) || list.length <= keep) continue;
    const isPinned = e => key === 'ops' ? pinnedIds.ops.has(e.stay_id) : pinnedIds[key] && pinnedIds[key].has(e.id);
    const pinned = list.filter(isPinned); const rest = list.filter(e => !isPinned(e));
    ctx[key] = pinned.concat(rest.slice(0, Math.max(0, keep - pinned.length)));
  }
  ctx.truncated = size() > budget;
  return ctx;
}

// ---------- resolver ----------
// resolve(phrase, type, ctx) → { id, confidence, candidates: [{id,label,hint}] }
function resolve(phrase, type, ctx) {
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
function resolveInThread(thread, type, ctx) {
  const users = (thread || []).filter(m => m.role === 'user').map(m => stripLabel(m.text)).reverse();
  for (const u of users) { const r = resolve(u, type, ctx); if (r.id) return r; if (r.candidates.length > 1) return r; }
  return { id: null, confidence: 0, candidates: [] };
}
const stripLabel = s => String(s || '').replace(/^\s*Answer to "[^"]*"\s*\([\w_]+\):\s*/i, '').replace(/^\s*\(the owner tapped[^)]*\)\s*/i, '').trim();

// ---------- deterministic answer parsing ----------
function parseMoney(str) {
  if (str == null || str === '') return null; if (typeof str === 'number') return str;
  let s = String(str).replace(/[€$£\s]/g, '').replace(/eur|euros?/gi, '');
  if (/k$/i.test(s)) { const n = parseFloat(s.replace(/k$/i, '').replace(',', '.')); return Number.isNaN(n) ? null : n * 1000; }
  const hasDot = s.includes('.'), hasComma = s.includes(',');
  if (hasDot && hasComma) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (hasComma) s = /,\d{3}$/.test(s) && !/,\d{1,2}$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (hasDot && /\.\d{3}(\D|$)/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s); return Number.isNaN(n) ? null : n;
}
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function parseDate(v, today) {
  const s = String(v || '').trim(); const l = fold(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^(today|aujourd hui|hoy)$/.test(l)) return today; if (/^(tomorrow|demain|manana)$/.test(l)) return addDays(today, 1);
  if (/this week|cette semaine|esta semana/.test(l)) return addDays(today, 3); if (/next week|semaine prochaine|proxima semana/.test(l)) { const d = new Date(today + 'T00:00:00Z').getUTCDay(); return addDays(today, ((8 - d) % 7) || 7); }
  const DN = [['sunday', 'dimanche', 'domingo'], ['monday', 'lundi', 'lunes'], ['tuesday', 'mardi', 'martes'], ['wednesday', 'mercredi', 'miercoles'], ['thursday', 'jeudi', 'jueves'], ['friday', 'vendredi', 'viernes'], ['saturday', 'samedi', 'sabado']];
  const di = DN.findIndex(names => names.some(n => l.includes(n))); if (di >= 0) { const cur = new Date(today + 'T00:00:00Z').getUTCDay(); let n = (di - cur + 7) % 7; if (!n) n = 7; return addDays(today, n); }
  const dm = s.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?$/); if (dm) { let y = dm[3] ? (dm[3].length === 2 ? '20' + dm[3] : dm[3]) : today.slice(0, 4); return y + '-' + dm[2].padStart(2, '0') + '-' + dm[1].padStart(2, '0'); }
  const MON = { jan: 1, feb: 2, fev: 2, mar: 3, apr: 4, avr: 4, abr: 4, may: 5, mai: 5, jun: 6, jui: 7, jul: 7, aug: 8, aou: 8, ago: 8, sep: 9, oct: 10, nov: 11, dec: 12, dic: 12 };
  const md = l.match(/(\d{1,2})(?:st|nd|rd|th|er)?\s*(?:of\s+|de\s+)?([a-z]{3})/); if (md && MON[md[2]]) { let y = Number(today.slice(0, 4)); const cand = y + '-' + String(MON[md[2]]).padStart(2, '0') + '-' + md[1].padStart(2, '0'); return cand < today && Number(today.slice(5, 7)) > MON[md[2]] + 1 ? (y + 1) + cand.slice(4) : cand; }
  return null;
}
function parseTime(v) { const m = String(v || '').match(/(\d{1,2})(?:[:h.](\d{2}))?\s*(am|pm|h)?/i); if (!m) return null; let h = Number(m[1]); if (m[3] && /pm/i.test(m[3]) && h < 12) h += 12; if (m[3] && /am/i.test(m[3]) && h === 12) h = 0; if (h > 23) return null; return String(h).padStart(2, '0') + ':' + (m[2] || '00'); }
function parseAnswer(field, raw, ctx) {
  const v = String(raw == null ? '' : raw).trim(); const l = fold(v);
  if (!v) return { skip: true };
  if (/^(skip|no date|nobody yet|not decided|don t know|dont know|unknown|passer|sans date|pas decide|personne pour l instant|saltar|sin fecha|sin decidir|nadie aun)$/.test(l)) return { skip: true };
  const en = (list, map) => { for (const [k, re] of Object.entries(map)) if (re.test(l)) return k; return list.includes(l) ? l : undefined; };
  switch (field) {
    case 'house_id': { const r = resolve(v, 'house', ctx); if (r.id) return r.id; if (/^(shared|all|partage|toutes|compartido|todas)$/.test(l)) return '__shared'; return { ask: r.candidates.length ? r.candidates : ctx.houses.map(h => ({ id: h.id, label: h.short || h.label })) }; }
    case 'booking_id': { const r = resolve(v, 'stay', ctx); if (r.id) return r.id; if (/new guest|nouveau client|huesped nuevo/.test(l)) return { newGuest: true }; return { ask: r.candidates.length > 1 ? r.candidates : undefined }; }
    case 'agency_name': { if (/^(direct|directo|en direct|none|aucune|ninguna)$/.test(l)) return null; const r = resolve(v, 'agency', ctx); return r.id ? ctx.agencies.find(a => a.id === r.id).label : v; }
    case 'channel': return /whats|text|sms|message/.test(l) ? 'whatsapp' : /mail|courriel|correo/.test(l) ? 'email' : undefined;
    case 'method': return en(['cash', 'transfer', 'card', 'direct_debit'], { cash: /cash|efectivo|especes|liquide/, transfer: /transfer|virement|transferencia|bank|banque/, card: /card|carte|tarjeta/, direct_debit: /debit|prelevement|domicil/ });
    case 'friend': return /friend|family|ami|famil|amigo|no rent|free|gratuit|gratis/.test(l) ? true : /pay|guest|client|huesped/.test(l) ? false : undefined;
    case 'payment_label': return en(['Deposit', 'Balance', 'Extra', 'Tip', 'Other'], { Deposit: /deposit|caution|acompte|fianza|deposito/, Balance: /balance|solde|resto|saldo/, Extra: /extra/, Tip: /tip|pourboire|propina/, Other: /other|autre|otro/ });
    case 'status': return en(['enquiry', 'option', 'confirmed'], { confirmed: /confirm/, enquiry: /enquir|inquir|demande|consulta/, option: /option|provisoire|provisional/ });
    case 'ops_status': return OPS_STATUS.find(s => l.replace(/ /g, '_').includes(s)) || en([], { deposit_paid: /deposit|acompte|deposito|fianza/, checked_in: /checked in|arrived|arrive|llego/, checked_out: /checked out|left|parti|salio/, preparing: /prepar/, tentative: /tentative|provis/, inquiry: /inquir|enquir|demande|consulta/, confirmed: /confirm/, cancelled: /cancel|annul/ });
    case 'source_channel': return SOURCES.find(s => l.replace(/[ .]/g, '_').includes(s)) || en([], { booking_com: /booking/, returning: /return|habitu|fidel/, referral: /refer|recommand|recomend/, airbnb: /airbnb/, agency: /agenc/, direct: /direct/ });
    case 'preference_key': return PREF_KEYS.find(k => l.includes(k)) || (/allerg/.test(l) ? 'allergy' : /veget|vegan|gluten|lactose|kosher|halal|diet|regime|dieta|food/.test(l) ? 'diet' : /bedroom|room|chambre|habitacion/.test(l) ? 'bedroom' : /birthday|anniversaire de naissance|cumplea/.test(l) ? 'birthday' : /anniversary|aniversario/.test(l) ? 'anniversary' : /baby|child|kid|toddler|enfant|bebe|nino/.test(l) ? 'children' : /wheelchair|mobility|stairs|mobilite|movilidad/.test(l) ? 'mobility' : /vip/.test(l) ? 'vip' : 'other');
    case 'service_status': return ['requested', 'booked', 'confirmed', 'delivered', 'cancelled'].find(s => l.includes(s));
    case 'request_status': return /done|complet|termin|hecho/.test(l) ? 'completed' : /progress|cours|curso/.test(l) ? 'in_progress' : /assign|attribu|asign/.test(l) ? 'assigned' : /receiv|recu|recib/.test(l) ? 'received' : undefined;
    case 'stay_task_status': return /done|complet|termin|hecho/.test(l) ? 'completed' : /problem|probleme|problema/.test(l) ? 'problem' : /progress|cours|curso/.test(l) ? 'in_progress' : /pending|attente|pendiente/.test(l) ? 'pending' : undefined;
    case 'amount': case 'rent': case 'deposit': case 'commission_pct': case 'price': case 'cost': { const n = parseMoney(v.replace(/%/g, '')); return n == null ? undefined : Math.abs(n); }
    case 'guest_count': { const n = parseInt(v.replace(/\D/g, ''), 10); return Number.isFinite(n) && n > 0 && n < 60 ? n : undefined; }
    case 'time': case 'start_time': case 'end_time': case 'check_in_time': case 'check_out_time': return parseTime(v) || undefined;
    case 'due': case 'date': case 'arrival': { if (field === 'arrival' && /arrival day|jour d arrivee|dia de llegada/.test(l)) return undefined; return parseDate(v, ctx.today) || undefined; }
    case 'departure': { const nm = l.match(/(\d+)\s*(nights?|nuits?|noches?)/); if (nm) return { nights: Number(nm[1]) }; const wk = l.match(/(\d+|a|une|un|una)\s*(weeks?|semaines?|semanas?)/); if (wk) return { nights: 7 * (/^\d/.test(wk[1]) ? Number(wk[1]) : 1) }; return parseDate(v, ctx.today) || undefined; }
    case 'to': { const em = v.match(/[\w.+-]+@[\w-]+\.[\w.-]+/); if (em) return em[0]; const ph = v.match(/(?:\+|00)?\d[\d\s().-]{6,}\d/); if (ph) return ph[0].replace(/[\s().-]/g, ''); return undefined; }
    default: return v.replace(/^(it s|its|c est|es|the|le|la)\s+/i, '').replace(/^"|"$/g, '').trim();
  }
}

// ---------- state machine ----------
// state: { mode: 'idle'|'gathering'|'confirming', kind, draft, asked:[field], skipped:[field], field (when gathering), questions }
const idleState = () => ({ mode: 'idle', kind: null, draft: null, asked: [], skipped: [], field: null, questions: 0 });
function interpret(state, userText, tapped, ctx) {
  if (tapped && tapped.field) return { intent: 'answer', field: tapped.field, value: tapped.value };
  const l = fold(userText);
  if (state.mode !== 'idle' && /^(never ?mind|cancel|forget it|drop it|stop|laisse tomber|annule|oublie|olvidalo|cancela|dejalo)$/.test(l)) return { intent: 'discard' };
  if (state.mode === 'gathering' && state.field && ctx) {
    const words = l.split(' ').filter(Boolean).length;
    const p = parseAnswer(state.field, userText.trim(), ctx);
    const isAsk = p && typeof p === 'object' && p.ask;
    const FREE = ['title', 'message', 'guest_name', 'vendor', 'request_text', 'service_name', 'event_name', 'preference_value', 'fact_label', 'note', 'description', 'assignee', 'people_name', 'subject'];
    if (p && typeof p === 'object' && p.skip && words <= 3) return { intent: 'answer', field: state.field, value: userText.trim() };
    if (p !== undefined && !isAsk && !FREE.includes(state.field) && words <= 4) return { intent: 'answer', field: state.field, value: userText.trim() };
  }
  return { intent: 'model' };
}

// ---------- required fields (gathering ladder) ----------
function requiredFor(kind, f, ctx) {
  const lang = ctx.language; const houses = () => ctx.houses.map(h => ({ id: h.id, label: h.short || h.label }));
  const stays = () => ctx.stays.slice(0, 3).map(s => ({ id: s.id, label: s.label + ' · ' + s.house }));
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
    set_source: [['booking_id', L('which_stay'), stays], ['source_channel', L('source'), () => [L('direct'), L('airbnb'), L('agency_src')]]]
  };
  let reqs = R[kind] || [];
  if (kind === 'create_booking' && f.friend === false) { reqs = reqs.concat([['rent', L('rent'), () => []], ['agency_name', L('agency'), () => [L('direct')].concat(ctx.agencies.slice(0, 2).map(a => a.label))]]); if (f.agency_name) { const ag = ctx.agencies.find(a => fold(a.label) === fold(f.agency_name)); if (!ag || ag.commission_pct == null) reqs = reqs.concat([['commission_pct', S(lang, 'commission', { a: f.agency_name }), () => ['15', '18', '20']]]); } }
  return reqs;
}
const has = v => !(v === null || v === undefined || v === '');
function nextQuestion(kind, f, state, ctx) {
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
function validate(kind, f, ctx, opts) {
  opts = opts || {}; const lang = ctx.language; const un = []; let ask = null;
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
function unknownVillaAsk(text, ctx) {
  const l = fold(text); const m = l.match(/\b(?:book|booking|rent|at|to|in|for)\s+(?:the\s+)?([a-z][a-z-]{2,})\b/);
  if (!m) return null; const cand = m[1]; if (/^(the|my|his|her|our|a|an|week|month|friend|cousin|guests?|nights?|villa|next|this|last|from|for|and|with|paying|not|dinner|lunch)$/.test(cand)) return null;
  if (resolve(cand, 'house', ctx).id || resolve(cand, 'guest', ctx).id || resolve(cand, 'person', ctx).id || resolve(cand, 'agency', ctx).id) return null;
  if (!/\b(book|booking|rent|stay|staying|coming|paid|pay|expense|invoice|job|task|fix|clean)\b/.test(l)) return null;
  if (!/\b(?:book|at|to|in)\s+(?:the\s+)?/.test(l.slice(0, m.index + 6))) return null;
  return { field: 'house_id', text: S(ctx.language, 'unknown_villa', { v: cand }), options: ctx.houses.map(h => ({ id: h.id, label: h.short || h.label })) };
}
function contactAnswer(text, thread, ctx) {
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

// ---------- post-model pipeline ----------
// Takes the model's proposal + state + ctx + thread; returns { proposal, state } ready for the client.
function finalize(parsed, state, ctx, thread, opts) {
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
  // stays referenced by name → id, once, here
  if (STAY_KINDS.includes(kind) && merged.booking_id && !(opts.tapped && opts.tapped.field === 'booking_id')) { const r = resolveInThread(thread, 'stay', ctx); if (!r.id && r.candidates.length > 1 && r.candidates.some(cd => cd.id === merged.booking_id)) { merged.booking_id = null; parsed.__ask = { field: 'booking_id', text: S(lang, 'which_stay'), options: r.candidates.map(cd => ({ id: cd.id, label: cd.label + ' · ' + cd.hint })) }; } }
  if (STAY_KINDS.includes(kind) && !merged.booking_id) { const r = resolveInThread(thread, 'stay', ctx); if (r.id) merged.booking_id = r.id; else if (r.candidates.length > 1) parsed.__ask = { field: 'booking_id', text: S(lang, 'which_stay'), options: r.candidates.map(c => ({ id: c.id, label: c.label + ' · ' + c.hint })) }; else if (ctx.stays.length === 1) merged.booking_id = ctx.stays[0].id; }
  // villa named anywhere in this conversation beats an inferred one
  if (['create_booking', 'create_expense', 'create_task', 'record_payment', 'add_note'].includes(kind)) { const r = resolveInThread(thread, 'house', ctx); if (r.id) merged.house_id = r.id; else if (!merged.house_id && ctx.active_house_id) merged.house_id = ctx.active_house_id; }
  // agency by alias
  if (merged.agency_name) { const r = resolve(merged.agency_name, 'agency', ctx); if (r.id) merged.agency_name = ctx.agencies.find(a => a.id === r.id).label; }
  // a person named as friend in people → friend
  if (kind === 'create_booking' && merged.guest_name && merged.friend == null) { const r = resolve(merged.guest_name, 'person', ctx); const p = r.id ? ctx.people.find(x => x.id === r.id) : null; if (p && /friend|family|ami|famille|amigo|cousin|brother|sister|cousine|frere|soeur|hermano|primo/i.test(p.role || '')) { merged.friend = true; merged.rent = 0; } }
  if (merged.assignee && ctx.people.some(p => p.id === merged.assignee)) merged.assignee = ctx.people.find(p => p.id === merged.assignee).label;
  if (merged.vendor && ctx.people.some(p => p.id === merged.vendor)) merged.vendor = ctx.people.find(p => p.id === merged.vendor).label;
  const v = validate(kind, merged, ctx, opts);
  kind = v.kind;
  const nextState = { mode: 'gathering', kind, draft: v.fields, asked: (state.asked || []).slice(), skipped: (state.skipped || []).slice(), field: null, questions: state.questions || 0 };
  let question = parsed.__ask || v.ask || null;
  if (!question) {
    const modelQ = parsed.question && parsed.question.field && !has(v.fields[parsed.question.field]) && !nextState.asked.includes(parsed.question.field) ? parsed.question : null;
    question = nextQuestion(kind, v.fields, nextState, ctx) || (modelQ && requiredFor(kind, v.fields, ctx).some(r => r[0] === modelQ.field) ? modelQ : null);
  }
  if (question && nextState.questions >= 6) { question = null; v.unresolved.push(S(lang, 'missing_flag')); }
  const done = !question;
  if (question) { nextState.field = question.field; nextState.lastQuestion = question.text; nextState.asked.push(question.field); nextState.questions += 1; }
  else nextState.mode = 'confirming';
  // never claim to have saved
  let reply = String(parsed.reply || '').replace(/\b(I['’]?ve|I have|have) (sent|saved|added|created|recorded|booked)\b/i, 'I am preparing');
  if (question && (!reply || /\?\s*$/.test(reply))) reply = question.text;
  const proposal = { kind, reply, summary: parsed.summary || '', done, confidence: parsed.confidence == null ? 0.8 : parsed.confidence, question: question ? { text: question.text, field: question.field, options: (question.options || []).slice(0, 3) } : null, fields: v.fields, field_sources: Array.isArray(parsed.field_sources) ? parsed.field_sources : [], unresolved: v.unresolved };
  return { proposal, state: nextState };
}
// apply a tapped/typed answer deterministically; returns null when the answer needs the model
function applyAnswer(state, field, raw, ctx) {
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
function summarize(kind, f, ctx) {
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
    default: return f.title || f.fact_label || f.note || '';
  }
}
// contact details typed in a message for a known guest → propose saving them (once)
function detectContact(text, ctx) {
  const em = String(text).match(/[\w.+-]+@[\w-]+\.[\w.-]+/); const ph = String(text).match(/(?:\+|00)\d[\d\s().-]{7,}\d/);
  if (!em && !ph) return null;
  const r = resolve(text.replace(em ? em[0] : '', '').replace(ph ? ph[0] : '', ''), 'guest', ctx);
  if (!r.id) return null; const g = ctx.guests.find(x => x.id === r.id);
  const email = em ? em[0] : null, phone = ph ? ph[0].replace(/[\s().-]/g, '') : null;
  if ((!email || g.email === email) && (!phone || g.phone === phone)) return null;
  return { kind: 'remember_contact', fields: { people_name: g.label, guest_id: g.id, email: email || g.email || null, phone: phone || g.phone || null } };
}

// ===== CORE-END =====

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    kind: { type: 'STRING', enum: KINDS },
    reply: { type: 'STRING', description: 'One short plain sentence to the user. No exclamation marks.' },
    summary: { type: 'STRING', description: 'One line describing the record as understood.' },
    done: { type: 'BOOLEAN', description: 'true when nothing important is missing and the record can be shown for confirmation' },
    confidence: { type: 'NUMBER' },
    question: {
      type: 'OBJECT', nullable: true,
      properties: {
        text: { type: 'STRING' },
        field: { type: 'STRING' },
        options: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Up to 3 likely tappable answers' }
      },
      required: ['text','field','options']
    },
    fields: {
      type: 'OBJECT',
      properties: {
        house_id: { type: 'STRING', nullable: true },
        guest_name: { type: 'STRING', nullable: true },
        friend: { type: 'BOOLEAN', nullable: true },
        arrival: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD' },
        departure: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD, checkout day' },
        check_in_time: { type: 'STRING', nullable: true, description: 'HH:MM' },
        check_out_time: { type: 'STRING', nullable: true, description: 'HH:MM' },
        rent: { type: 'NUMBER', nullable: true, description: 'Total rent in euros as a plain number' },
        currency: { type: 'STRING', nullable: true },
        agency_name: { type: 'STRING', nullable: true },
        commission_pct: { type: 'NUMBER', nullable: true },
        guest_count: { type: 'INTEGER', nullable: true },
        deposit: { type: 'NUMBER', nullable: true },
        status: { type: 'STRING', nullable: true, enum: ['enquiry','option','confirmed'] },
        ops_status: { type: 'STRING', nullable: true, enum: OPS_STATUS },
        source_channel: { type: 'STRING', nullable: true, enum: SOURCES },
        vendor: { type: 'STRING', nullable: true },
        category: { type: 'STRING', nullable: true, enum: CATEGORIES },
        description: { type: 'STRING', nullable: true },
        amount: { type: 'NUMBER', nullable: true, description: 'Gross total in euros as a plain number, e.g. 1234.56' },
        net: { type: 'NUMBER', nullable: true },
        vat_pct: { type: 'NUMBER', nullable: true },
        vat: { type: 'NUMBER', nullable: true },
        vat_stated: { type: 'STRING', nullable: true, enum: ['yes','no','unknown'] },
        date: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD' },
        time: { type: 'STRING', nullable: true, description: 'HH:MM' },
        method: { type: 'STRING', nullable: true, enum: ['cash','transfer','card','direct_debit'] },
        invoice_number: { type: 'STRING', nullable: true },
        title: { type: 'STRING', nullable: true },
        assignee: { type: 'STRING', nullable: true },
        due: { type: 'STRING', nullable: true },
        task_category: { type: 'STRING', nullable: true, enum: CATEGORIES },
        task_id: { type: 'STRING', nullable: true },
        stay_task_id: { type: 'STRING', nullable: true },
        stay_task_status: { type: 'STRING', nullable: true, enum: ['pending','in_progress','completed','problem'] },
        fact_label: { type: 'STRING', nullable: true },
        people_name: { type: 'STRING', nullable: true },
        people_role: { type: 'STRING', nullable: true },
        preference_key: { type: 'STRING', nullable: true, enum: PREF_KEYS },
        preference_value: { type: 'STRING', nullable: true },
        period: { type: 'STRING', nullable: true, enum: ['this_month','year','all'] },
        note: { type: 'STRING', nullable: true },
        booking_id: { type: 'STRING', nullable: true, description: 'id of the stay from Upcoming stays' },
        service_id: { type: 'STRING', nullable: true },
        service_name: { type: 'STRING', nullable: true, description: 'e.g. Private chef, Airport transfer, Boat, Massage' },
        service_status: { type: 'STRING', nullable: true, enum: ['requested','booked','confirmed','delivered','cancelled'] },
        provider: { type: 'STRING', nullable: true },
        price: { type: 'NUMBER', nullable: true, description: 'what the guest is charged, euros' },
        cost: { type: 'NUMBER', nullable: true, description: 'what it costs the owner, euros' },
        event_id: { type: 'STRING', nullable: true },
        event_name: { type: 'STRING', nullable: true },
        start_time: { type: 'STRING', nullable: true },
        end_time: { type: 'STRING', nullable: true },
        location: { type: 'STRING', nullable: true },
        request_id: { type: 'STRING', nullable: true },
        request_text: { type: 'STRING', nullable: true },
        request_status: { type: 'STRING', nullable: true, enum: ['received','assigned','in_progress','completed'] },
        channel: { type: 'STRING', nullable: true, enum: ['email','whatsapp'] },
        to: { type: 'STRING', nullable: true, description: 'email address or phone with country code' },
        subject: { type: 'STRING', nullable: true },
        message: { type: 'STRING', nullable: true, description: 'the full message text, ready to send, in the recipient language, signed with the owner first name' },
        payment_label: { type: 'STRING', nullable: true, enum: ['Deposit','Balance','Extra','Tip','Other'] },
        guest_id: { type: 'STRING', nullable: true },
        agency_id: { type: 'STRING', nullable: true },
        expense_id: { type: 'STRING', nullable: true },
        email: { type: 'STRING', nullable: true },
        phone: { type: 'STRING', nullable: true },
        nights: { type: 'INTEGER', nullable: true },
        owner_wants_to_send: { type: 'BOOLEAN', nullable: true, description: 'send_message only: true if the owner asked you to send/write/tell someone something; false if he only asked ABOUT a contact' },
        message_content_given: { type: 'BOOLEAN', nullable: true, description: 'send_message only: true only if the owner said what the message should say' }
      }
    },
    field_sources: {
      type: 'ARRAY',
      items: { type: 'OBJECT', properties: { field: { type: 'STRING' }, source: { type: 'STRING', enum: ['explicit','remembered','inferred','default'] } }, required: ['field','source'] }
    },
    unresolved: { type: 'ARRAY', items: { type: 'STRING' } },
    extra_proposals: { type: 'ARRAY', description: 'ONLY when one message clearly contains several separate records (e.g. two jobs, two payments, a service AND a request). Each is a complete record like the main one: kind, summary, fields, field_sources.', items: { type: 'OBJECT', properties: { kind: { type: 'STRING' }, summary: { type: 'STRING' }, fields: { type: 'OBJECT' }, field_sources: { type: 'ARRAY', items: { type: 'OBJECT', properties: { field: { type: 'STRING' }, source: { type: 'STRING' } } } } }, required: ['kind', 'summary', 'fields'] } }
  },
  required: ['kind','reply','summary','done','confidence','fields','field_sources','unresolved']
};

function systemPrompt(ctx) {
  return `You are the owner's personal assistant for an Ibiza villa-rental business. He talks to you like a colleague. Turn each message into ONE proposal; you never save — he confirms. Be brief.

Today ${ctx.today} (Europe/Madrid). EUR unless stated. Reply, summary, questions and option labels in ${ctx.language}. Field values (names, vendors) stay as written.
Every entity below has an id. ALWAYS refer to entities by id in fields (house_id, booking_id, agency_id, task_id, expense_id, service_id, request_id, stay_task_id, guest_id). Never put a name where an id belongs.
Active villa id: ${ctx.active_house_id || 'none'} — use it when none is named (source inferred).
VILLAS: ${JSON.stringify(ctx.houses)}
AGENCIES: ${JSON.stringify(ctx.agencies)}
PEOPLE (staff, vendors, friends): ${JSON.stringify(ctx.people)}
VENDORS seen: ${JSON.stringify((ctx.vendors || []).map(v => v.label))}
GUESTS (profile, preferences, stays): ${JSON.stringify(ctx.guests)}
STAYS (upcoming; id, guest, house, dates, times, status, money): ${JSON.stringify(ctx.stays)}
OPERATIONS per stay: ${JSON.stringify(ctx.ops)}
OPEN JOBS: ${JSON.stringify(ctx.jobs)}
RECENT EXPENSES: ${JSON.stringify(ctx.expenses)}
OWNER: ${JSON.stringify(ctx.profile || { language: ctx.language })}
MEMORY — durable things the owner told you or you learned, across all chats. Treat as true. Answer questions from it. A memory never beats what he says in THIS message; if they conflict, say what you had and ask. ${JSON.stringify((ctx.memory || []).map(m => ({ about: m.subject, says: m.text })))}
OTHER FACTS: ${JSON.stringify((ctx.facts || []).filter(f => !(ctx.memory || []).some(m => m.text === f.text)).slice(0, 30))}
CHAT SO FAR (digest of earlier turns in this chat): ${ctx.digest && ctx.digest.digest ? ctx.digest.digest + ' Open threads: ' + JSON.stringify(ctx.digest.open_threads || []) : 'nothing before the recent turns'}
MONEY SUMMARY: ${JSON.stringify(ctx.money)}
CATEGORIES: ${ctx.categories.join(',')}

KINDS
create_booking · create_expense (money the owner PAYS) · record_payment (money he RECEIVES) · create_task (a job for the villa) · complete_task (task_id) · update_booking (booking_id + only changed fields) · update_task · update_expense · delete_booking / delete_task / delete_expense (id) · remember_fact (fact_label; people_name + people_role when learning who someone is) · remember_contact (people_name/guest_id + email/phone when he gives a contact for a known person) · export_csv · answer (a question about his data — answer from the context) · chat (small talk) · unclear.
add_service (booking_id, service_name, date, time, provider, price/cost) — a guest extra, NOT an expense. update_service (service_id). add_event (booking_id, event_name, date, start_time, end_time, location). add_request (booking_id, request_text) — something the GUEST asked for. update_request (request_id, request_status). update_stay_task (stay_task_id, stay_task_status, assignee). remember_preference (people_name / guest_id, preference_key, preference_value). set_status (booking_id, ops_status). set_source (booking_id, source_channel).

RULES
- YOU decide what each message is: a greeting → chat (one warm line; if a question is open, remind him of it); a question about his data or his facts → answer; a record → the record. Villas are ONLY the ids in VILLAS; a person's name is never a villa. When a booking names a villa you don't know, leave house_id null (the app will ask).
- Respond to the LAST message only. Earlier turns are context; anything already saved or answered is done — never re-propose it.
- The owner's own name and email are in OWNER.
- Never say you don't have something before checking MEMORY, OTHER FACTS and the records. If truly absent, say what you do know about that subject.
- When a memory fills a field, mark it remembered in field_sources.
- Fill every field the owner has given, in this message or earlier in the conversation. Never ask for something already given, on record, or remembered. The app decides which questions remain — you may propose one question (field + up to 3 options) only when a required value is genuinely absent.
- If two entities match a name (two Johnsons), do not choose: leave the id null; the app will ask.
- A question about his data ("what's his number", "what did I spend on the pool", "what still needs doing before the Johnsons arrive", "is Paul a friend") → kind answer, short and factual, built from the context. Greetings/thanks → chat. Only things unrelated to the villas → unclear.
- SEND vs ASK: "whatsapp Antonio that…", "email him saying…" → send_message with the FULL message text (greeting, details, sign-off with the owner's first name); subject = topic in a few words. "what's his number" → answer. If asked to send but not told what to say, leave message null — never invent content. Never invent an address or number; if none is on record leave to null.
- MONEY DIRECTION: create_expense only for money paid OUT; record_payment for money RECEIVED (rent, deposit, balance, refund back to him). Never negative amounts. "the chef cost us 400" = expense; "add a chef for the Johnsons" = add_service; "charge them 600 for it" = update_service price.
- REQUEST vs JOB: anything a guest asked for (towels, cot, late checkout, taxi) = add_request on their stay; villa upkeep with no guest behind it = create_task.
- PREFERENCES: allergies, diet, children, preferred bedroom, birthdays → remember_preference on the guest, never a note.
- Never invent amounts, dates or villas. Never compute IVA — copy Base/IVA/Total only if the document shows them. "1.234,56" = 1234.56. Invoice dates are DD/MM/YYYY. Any language.
- Dates resolve against today (inferred). "a week" = 7 nights. "from the 10th to the 15th" = arrival 10, departure 15 — never add a day. "for a week from Saturday" = arrival Saturday, departure +7.
- Spoken bookings are option, never confirmed. Friends/family/"not paying" → friend=true, rent 0.
- SEVERAL THINGS IN ONE MESSAGE → first in the main record, each further one complete in extra_proposals (with booking_id / house_id). Never merge two into one.
- Earlier "(saved: …)" lines are already done. Context lists are reference data — never pull a name, amount or villa from them into this record unless the owner named it here. If he says you got it wrong, change; never repeat the same record.
- reply: one short plain sentence. Never claim you saved anything.
- field_sources: explicit | remembered | inferred | default per filled field.`;
}

function toJsonSchema(s) {
  if (!s || typeof s !== 'object') return s;
  if (Array.isArray(s)) return s.map(toJsonSchema);
  const out = {};
  for (const k of Object.keys(s)) {
    if (k === 'nullable') continue;
    if (k === 'type') { const t = String(s.type).toLowerCase(); out.type = s.nullable ? [t, 'null'] : t; continue; }
    if (k === 'properties') { out.properties = {}; for (const p of Object.keys(s.properties)) out.properties[p] = toJsonSchema(s.properties[p]); continue; }
    if (k === 'items') { out.items = toJsonSchema(s.items); continue; }
    out[k] = s[k];
  }
  if (s.enum && s.nullable) out.enum = s.enum.concat([null]);
  return out;
}
const CLAUDE_TOOL = { name: 'file_record', description: 'Return exactly one structured proposal for the owner\'s message. Always call this tool exactly once.', input_schema: toJsonSchema(SCHEMA) };

function stripFences(t) { return String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim(); }
function parseLoose(text) {
  const s = stripFences(text);
  try { return JSON.parse(s); } catch (e) {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {} }
  let fixed = s.slice(a >= 0 ? a : 0).replace(/,\s*$/, '');
  const opens = (fixed.match(/[{[]/g) || []).length, closes = (fixed.match(/[}\]]/g) || []).length;
  if (opens > closes) {
    const stack = []; let inStr = false, esc = false;
    for (const ch of fixed) { if (esc) { esc = false; continue; } if (ch === '\\') { esc = true; continue; } if (ch === '"') { inStr = !inStr; continue; } if (inStr) continue; if (ch === '{' || ch === '[') stack.push(ch); else if (ch === '}' || ch === ']') stack.pop(); }
    if (inStr) fixed += '"';
    while (stack.length) fixed += stack.pop() === '{' ? '}' : ']';
    try { return JSON.parse(fixed); } catch (e) {}
  }
  return null;
}
function normalise(p) {
  p = p && typeof p === 'object' ? p : {};
  p.kind = typeof p.kind === 'string' ? p.kind : 'unclear';
  p.reply = typeof p.reply === 'string' ? p.reply : '';
  p.summary = typeof p.summary === 'string' ? p.summary : p.reply;
  p.done = p.done === true || p.done === 'true';
  p.confidence = typeof p.confidence === 'number' ? p.confidence : parseFloat(p.confidence) || 0.5;
  p.fields = p.fields && typeof p.fields === 'object' ? p.fields : {};
  for (const k of Object.keys(p.fields)) { const v = p.fields[k]; if (v === '' || v === 'null' || v === 'YYYY-MM-DD' || v === 'HH:MM' || (typeof v === 'string' && /^(number|one of|cash\||enquiry\||yes\||this_month\|)/.test(v))) p.fields[k] = null; }
  for (const k of ['rent', 'commission_pct', 'guest_count', 'deposit', 'amount', 'net', 'vat_pct', 'vat', 'price', 'cost']) if (typeof p.fields[k] === 'string') { const n = parseFloat(p.fields[k].replace(/\./g, '').replace(',', '.')); p.fields[k] = Number.isNaN(n) ? null : n; }
  if (typeof p.fields.friend === 'string') p.fields.friend = p.fields.friend === 'true';
  for (const k of ['time', 'start_time', 'end_time', 'check_in_time', 'check_out_time']) if (typeof p.fields[k] === 'string') { const m = p.fields[k].match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?/i); if (m) { let h = Number(m[1]); if (m[3] && /pm/i.test(m[3]) && h < 12) h += 12; if (m[3] && /am/i.test(m[3]) && h === 12) h = 0; p.fields[k] = String(h).padStart(2, '0') + ':' + (m[2] || '00'); } }
  if (!p.question || typeof p.question !== 'object' || !p.question.text) p.question = null;
  else p.question = { text: String(p.question.text), field: String(p.question.field || ''), options: Array.isArray(p.question.options) ? p.question.options.slice(0, 3).map(String) : [] };
  p.field_sources = Array.isArray(p.field_sources) ? p.field_sources.filter(x => x && x.field && x.source) : [];
  p.unresolved = Array.isArray(p.unresolved) ? p.unresolved.map(String) : [];
  return p;
}

function cors(env, req) {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '*').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
  const ok = !origin || allowed.includes('*') || allowed.includes(origin.replace(/\/+$/, ''));
  return {
    'Access-Control-Allow-Origin': ok ? (origin || '*') : allowed[0],
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Expose-Headers': 'Access-Control-Allow-Origin, X-Casa-Origin-Ok',
    'Access-Control-Max-Age': '86400',
    'X-Casa-Origin-Ok': ok ? 'yes' : 'no:' + origin,
    'Vary': 'Origin'
  };
}
const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}) });

// ---- Supabase from the Worker (caller's JWT → RLS applies) ----
async function sbFetch(env, req, path, init) {
  const auth = req.headers.get('Authorization') || '';
  const r = await fetch(env.SUPABASE_URL + '/rest/v1/' + path, Object.assign({ headers: Object.assign({ apikey: env.SUPABASE_ANON_KEY, Authorization: auth, 'Content-Type': 'application/json', Prefer: 'return=representation' }, (init && init.headers) || {}) }, init || {}));
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error('Supabase ' + r.status + ': ' + t.slice(0, 200)); }
  return r.status === 204 ? null : r.json();
}
const qs = o => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');

// ---- embeddings: Workers AI (bge) if bound, else Voyage if key, else none (retrieval falls back to entity + recency) ----
async function embed(env, texts) {
  try {
    if (env.AI && env.AI.run) { const r = await env.AI.run('@cf/baai/bge-large-en-v1.5', { text: texts }); return (r.data || []).map(v => v.slice(0, 1024)); }
    if (env.VOYAGE_API_KEY) { const r = await fetch('https://api.voyageai.com/v1/embeddings', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.VOYAGE_API_KEY }, body: JSON.stringify({ input: texts, model: 'voyage-3-lite' }) }); const j = await r.json(); return (j.data || []).map(d => d.embedding.slice(0, 1024)); }
  } catch (e) { console.log('embed failed', e.message); }
  return null;
}

// ---- memory: load / retrieve / reconcile / digest ----
async function loadMemory(env, req, wsId) {
  const [mem, prof] = await Promise.all([
    sbFetch(env, req, 'memories?' + qs({ select: 'id,kind,subject,subject_id,predicate,value,text,confidence,times_used', workspace_id: 'eq.' + wsId, active: 'eq.true', order: 'updated_at.desc', limit: '400' })).catch(() => []),
    sbFetch(env, req, 'owner_profile?' + qs({ select: '*', workspace_id: 'eq.' + wsId })).catch(() => [])
  ]);
  return { memories: mem || [], profile: (prof && prof[0]) || null };
}
async function loadDigest(env, req, chatId) { if (!chatId) return null; const r = await sbFetch(env, req, 'chat_digests?' + qs({ select: '*', chat_id: 'eq.' + chatId })).catch(() => null); return r && r[0] ? r[0] : null; }
// retrieval: rules + memories about named entities + top-k by similarity, hard-capped
async function retrieveMemories(env, req, wsId, all, lastText, thread, ctx) {
  const named = new Set();
  const scan = t => { for (const type of ['guest', 'person', 'house', 'agency']) { const r = resolve(t, type, ctx); if (r.id) named.add(String(r.id)); (r.candidates || []).forEach(c => named.add(String(c.id))); } fold(t).split(' ').filter(x => x.length >= 3).forEach(x => named.add('w:' + x)); };
  scan(lastText); (thread || []).slice(-3).forEach(m => scan(stripLabel(m.text || '')));
  const pick = new Map();
  all.filter(m => m.kind === 'rule' || m.kind === 'procedure').forEach(m => pick.set(m.id, m));
  all.forEach(m => { const s = fold(m.subject); if (named.has(String(m.subject_id)) || [...named].some(n => n.startsWith('w:') && (s === n.slice(2) || s.split(' ').includes(n.slice(2))))) pick.set(m.id, m); });
  if (all.length <= 60) all.forEach(m => pick.set(m.id, m));
  else if (pick.size < 40) {
    const [qv] = (await embed(env, [lastText])) || [null];
    if (qv) { const hits = await sbFetch(env, req, 'rpc/match_memories', { method: 'POST', body: JSON.stringify({ ws: wsId, query: qv, k: 12 }) }).catch(() => []); (hits || []).forEach(h => { const m = all.find(x => x.id === h.id); if (m) pick.set(m.id, m); }); }
    else all.slice(0, 20).forEach(m => pick.set(m.id, m));
  }
  return [...pick.values()].slice(0, 40);
}
const valueHash = v => { const s = JSON.stringify(v == null ? null : v); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(16); };
// reconcile candidates against existing memories: ADD / UPDATE(supersede) / NOOP; returns what happened (for chips)
async function reconcileMemories(env, req, wsId, cands, existing, src) {
  const out = [];
  for (const c of cands) {
    if (!c || !c.subject || !c.predicate || !c.text) continue;
    const same = existing.find(m => fold(m.subject) === fold(c.subject) && m.predicate === c.predicate);
    if (same && JSON.stringify(same.value) === JSON.stringify(c.value == null ? same.value : c.value)) { out.push({ op: 'noop', id: same.id }); continue; }
    const sup = await sbFetch(env, req, 'memory_suppressions?' + qs({ select: 'subject', workspace_id: 'eq.' + wsId, subject: 'eq.' + c.subject, predicate: 'eq.' + c.predicate, value_hash: 'eq.' + valueHash(c.value) })).catch(() => []);
    if (sup && sup.length) { out.push({ op: 'suppressed' }); continue; }
    const row = { workspace_id: wsId, kind: c.kind || 'fact', subject: c.subject, subject_id: c.subject_id || null, predicate: c.predicate, value: c.value == null ? null : c.value, text: c.text, confidence: c.confidence == null ? 0.9 : c.confidence, confirmed: (c.confidence == null ? 0.9 : c.confidence) >= 0.9, active: (c.confidence == null ? 0.9 : c.confidence) >= 0.9, source_chat_id: src.chatId || null, source_message_id: src.messageId || null };
    const [emb] = (await embed(env, [c.text])) || [null]; if (emb) row.embedding = emb;
    if (same) { await sbFetch(env, req, 'memories?' + qs({ id: 'eq.' + same.id }), { method: 'PATCH', body: JSON.stringify({ active: false, updated_at: new Date().toISOString() }) }).catch(() => {}); }
    const ins = await sbFetch(env, req, 'memories', { method: 'POST', body: JSON.stringify(row) }).catch(e => { console.log('memory insert failed', e.message); return null; });
    if (ins && ins[0]) { if (same) await sbFetch(env, req, 'memories?' + qs({ id: 'eq.' + same.id }), { method: 'PATCH', body: JSON.stringify({ superseded_by: ins[0].id }) }).catch(() => {}); out.push({ op: same ? 'update' : 'add', id: ins[0].id, text: c.text, active: row.active, prev: same ? same.text : null }); }
  }
  return out;
}
async function extractMemories(env, thread, existingAboutSame, profile) {
  try { return await extractMemoriesInner(env, thread, existingAboutSame, profile); } catch (e) { console.log('extract failed', e.message); return { cands: [], usage: {} }; }
}
async function extractMemoriesInner(env, thread, existingAboutSame, profile) {
  const sys = 'You maintain long-term memory for a villa-rental owner\'s assistant. From the recent conversation, list DURABLE things worth remembering across chats: relationships ("Ophelia is my mum"), standing rules ("White Angel is always 15%", "always ask before assuming a villa"), preferences (allergies, diets, favourite bedroom), contacts (phone, email), how the owner likes to work. NEVER one-off events, bookings, payments or jobs — those are records. Return only NEW or CHANGED items compared to EXISTING. subject = the person/company/villa it is about (canonical name). predicate = short snake_case key (is_mum_of_owner, commission_pct, allergy, phone, email, lives_at, role, prefers). value = the value as JSON (number, string, or object). text = one plain sentence the owner will see. confidence 1.0 when he stated it plainly, lower when inferred.';
  const contents = [{ role: 'user', parts: [{ text: 'EXISTING: ' + JSON.stringify(existingAboutSame.map(m => ({ subject: m.subject, predicate: m.predicate, value: m.value, text: m.text }))) + '\nCONVERSATION:\n' + thread.map(m => (m.role === 'user' ? 'Owner: ' : 'Assistant: ') + stripLabel(m.text || '')).join('\n') }] }];
  const out = await claude(env, { system: sys + '\n\nCall extract_memories exactly once. Empty list is a valid answer.', contents, maxTokens: 900, tool: { name: 'extract_memories', description: 'Durable memories to add or change', input_schema: { type: 'object', properties: { candidates: { type: 'array', items: { type: 'object', properties: { kind: { type: 'string', enum: ['fact', 'preference', 'relationship', 'rule', 'contact', 'procedure'] }, subject: { type: 'string' }, predicate: { type: 'string' }, value: { description: 'the value: a string, number, boolean or object' }, text: { type: 'string' }, confidence: { type: 'number' } }, required: ['kind', 'subject', 'predicate', 'text', 'confidence'] } } }, required: ['candidates'] } } });
  const parsed = parseLoose(out.text); return { cands: (parsed && Array.isArray(parsed.candidates)) ? parsed.candidates : [], usage: out.usage };
}
async function digestChat(env, thread, prev) {
  const sys = 'Summarise this conversation for the assistant\'s own memory in at most 900 characters: who and what it has been about, decisions taken, and anything still open. Do NOT restate amounts, dates or details that live in records — refer to them ("booked the Duponts at Vicenta"). Plain prose, no bullets. Then list open threads as short strings.';
  const contents = [{ role: 'user', parts: [{ text: (prev && prev.digest ? 'PREVIOUS DIGEST: ' + prev.digest + '\n' : '') + 'CONVERSATION:\n' + thread.map(m => (m.role === 'user' ? 'Owner: ' : 'Assistant: ') + stripLabel(m.text || '')).join('\n') }] }];
  const out = await claude(env, { system: sys + '\n\nCall write_digest exactly once.', contents, maxTokens: 500, tool: { name: 'write_digest', description: 'Rolling digest', input_schema: { type: 'object', properties: { digest: { type: 'string' }, open_threads: { type: 'array', items: { type: 'string' } } }, required: ['digest', 'open_threads'] } } });
  const parsed = parseLoose(out.text); return { digest: parsed && parsed.digest ? String(parsed.digest).slice(0, 900) : '', open: parsed && Array.isArray(parsed.open_threads) ? parsed.open_threads.slice(0, 6) : [], usage: out.usage };
}

async function verifyUser(env, req) {
  const auth = req.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return null;
  const r = await fetch(env.SUPABASE_URL + '/auth/v1/user', { headers: { Authorization: 'Bearer ' + token, apikey: env.SUPABASE_ANON_KEY } });
  if (!r.ok) return null;
  return r.json();
}

// ---- Gemini (used ONLY for voice transcription) ----
async function gemini(env, body) {
  const primary = env.GEMINI_MODEL || 'gemini-3.6-flash';
  const fallback = env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite';
  const models = fallback && fallback !== primary ? [primary, fallback] : [primary, primary];
  let lastErr = null;
  for (let i = 0; i < models.length; i++) {
    const t0 = Date.now();
    try { const r = await geminiOnce(env, models[i], body); console.log('gemini ok: ' + models[i] + ' ' + (Date.now() - t0) + 'ms'); return r; }
    catch (e) {
      lastErr = e;
      console.log('gemini fail: ' + models[i] + ' ' + (Date.now() - t0) + 'ms status=' + e.status + ' ' + (e.message || '').slice(0, 200));
      const retryable = e.status === 429 || e.status === 503 || e.status === 502 || e.name === 'AbortError' || /high demand|overloaded|try again|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(e.message || '');
      if (!retryable) throw e;
      await new Promise(r => setTimeout(r, 600 + Math.random() * 600));
    }
  }
  throw lastErr;
}
async function geminiOnce(env, model, body) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + env.GEMINI_API_KEY;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30000);
  let r;
  try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal }); }
  finally { clearTimeout(t); }
  let data = await r.json().catch(() => ({}));
  if (!r.ok && r.status === 400 && /thinking/i.test(JSON.stringify(data)) && body.generationConfig && body.generationConfig.thinkingConfig) {
    delete body.generationConfig.thinkingConfig;
    const r2 = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    data = await r2.json().catch(() => ({})); r = r2;
  }
  if (!r.ok) { const msg = (data.error && data.error.message) || ('Gemini returned ' + r.status); const err = new Error(msg); err.status = r.status === 429 ? 429 : (r.status === 503 ? 503 : 502); throw err; }
  const cand = data.candidates && data.candidates[0];
  const text = cand && cand.content && cand.content.parts ? cand.content.parts.filter(p => !p.thought).map(p => p.text || '').join('') : '';
  return { text, usage: data.usageMetadata || {}, model, finish: cand ? cand.finishReason : (data.promptFeedback && data.promptFeedback.blockReason) };
}

// ---- Claude (the text assistant) ----
async function claude(env, body) {
  const primary = env.ANTHROPIC_MODEL || 'claude-sonnet-4-5';
  const fallback = env.ANTHROPIC_FALLBACK_MODEL || '';
  const models = fallback && fallback !== primary ? [primary, fallback] : [primary, primary];
  let lastErr = null;
  for (let i = 0; i < models.length; i++) {
    const t0 = Date.now();
    try { const r = await claudeOnce(env, models[i], body); console.log('claude ok: ' + models[i] + ' ' + (Date.now() - t0) + 'ms'); return r; }
    catch (e) {
      lastErr = e;
      console.log('claude fail: ' + models[i] + ' ' + (Date.now() - t0) + 'ms status=' + e.status + ' ' + (e.message || '').slice(0, 200));
      const retryable = e.status === 429 || e.status === 503 || e.status === 529 || e.name === 'AbortError' || /overloaded|rate_limit_error|try again/i.test(e.message || '');
      if (!retryable) throw e;
      await new Promise(r => setTimeout(r, 600 + Math.random() * 600));
    }
  }
  throw lastErr;
}
async function claudeOnce(env, model, { system, contents, maxTokens, tool: toolDef }) {
  const messages = contents.map(m => {
    const content = [];
    for (const p of m.parts) {
      if (p.inlineData) content.push(p.inlineData.mimeType === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: p.inlineData.data } } : { type: 'image', source: { type: 'base64', media_type: p.inlineData.mimeType || 'image/jpeg', data: p.inlineData.data } });
      else if (p.text && p.text.trim()) content.push({ type: 'text', text: p.text });
    }
    return { role: m.role === 'model' ? 'assistant' : 'user', content };
  }).filter(m => m.content.length > 0);
  const merged = [];
  for (const m of messages) { const last = merged[merged.length - 1]; if (last && last.role === m.role) last.content = last.content.concat(m.content); else merged.push(m); }
  if (!merged.length || merged[0].role !== 'user') merged.unshift({ role: 'user', content: [{ type: 'text', text: '(start)' }] });
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 40000);
  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model, max_tokens: maxTokens || 3000, temperature: 0.1, system: [{ type: 'text', text: String(system || ''), cache_control: { type: 'ephemeral' } }], tools: [toolDef || CLAUDE_TOOL], tool_choice: { type: 'tool', name: (toolDef && toolDef.name) || 'file_record' }, messages: merged }), signal: ctrl.signal });
  } finally { clearTimeout(t); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const msg = (data.error && data.error.message) || ('Claude returned ' + r.status); const err = new Error(msg); err.status = r.status === 429 ? 429 : (r.status === 529 ? 503 : (r.status === 401 ? 401 : 502)); throw err; }
  const tool = (data.content || []).find(b => b.type === 'tool_use');
  const text = tool ? JSON.stringify(tool.input) : (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  if (!tool && !text) { const err = new Error('Claude returned no usable content'); err.status = 502; throw err; }
  return { text, usage: { promptTokenCount: (data.usage && data.usage.input_tokens) || 0, candidatesTokenCount: (data.usage && data.usage.output_tokens) || 0 }, model, finish: data.stop_reason };
}

// ---------- intake ----------
const STAY_ID_FIELDS = ['booking_id'];
const lastText0 = th => { const u = [...(th || [])].reverse().find(m => m.role === 'user'); return u ? stripLabel(u.text || '') : ''; };
async function handleIntake(env, req, user, ectx) {
  const body = await req.json();
  // legacy protocol adapter: the pre-rebuild site sends a pre-shaped "context" + draft/answerField; rebuild raw + state from it
  if (!body.raw && body.context) {
    const c = body.context; const H = c.houses || [];
    const hid = name => { const h = H.find(x => x.id === name || (x.short && x.short === name) || x.name === name); return h ? h.id : null; };
    const srcB = (c.bookings && c.bookings.length ? c.bookings : (c.stays || []));
    const bookings = srcB.map(b => ({ id: b.id, guest_id: b.guest_id || null, guest_name: b.guest, house_id: hid(b.house) || hid(b.villa), arrival: b.arrival, departure: b.departure, check_in_time: b.check_in, check_out_time: b.check_out, guest_count: b.guests || null, friend: !!b.friend, status: b.status || 'confirmed', ops_status: b.ops_status || null, source_channel: b.source || null, rent_cents: Math.round((b.rent || 0) * 100), payments: (b.payments || []).map(p => ({ id: p.id, label: p.label, amount: Math.round((p.amount || 0) * 100), received: p.received || null, due: p.due || null })) }));
    const guests = (c.guests || []).map((g, i) => ({ id: g.id || ('guest:' + i), name: g.name, vip: !!g.vip, email: g.email || null, phone: g.phone || null, notes: g.notes || null, preferences: (g.preferences || []).map(p => typeof p === 'string' ? { key: p.split(':')[0].trim(), value: p.split(':').slice(1).join(':').trim(), severity: /allerg/i.test(p) ? 'warning' : 'info' } : p) }));
    const facts = (c.facts || []).map((f, i) => ({ id: 'fact:' + i, active: true, label: typeof f === 'string' ? f : f.label, value: null })).concat((c.people || []).map((p, i) => ({ id: 'person:' + i, active: true, label: p.name + ' is ' + (p.is || ''), value: { people_name: p.name, people_role: p.is || null, phone: p.phone || null, email: p.email || null } })));
    body.raw = { today: c.today, language: c.language, activeHouse: c.activeHouse || null, houses: H.map(h => ({ id: h.id, name: h.name, short_name: h.short || h.name })), agencies: (c.agencies || []).map((a, i) => ({ id: a.id || ('agency:' + i), name: a.name, commission_bps: a.commission_pct != null ? Math.round(a.commission_pct * 100) : null })), facts, guests, bookings, tasks: (c.tasks || []).map(t => ({ id: t.id, title: t.title, status: 'open', house_id: hid(t.house), due: t.due || null, assignee: t.who || null })), expenses: (c.expenses || []).map(e => ({ id: e.id, vendor: e.vendor, gross_cents: Math.round((e.amount || 0) * 100), date: e.date, category: e.category || 'other', house_id: null, invoice_number: e.invoice || null })), stay_tasks: [], guest_services: (c.ops || []).flatMap(o => (o.services || []).map(s => ({ id: s.id, booking_id: o.booking_id, name: s.name, date: s.date, time: s.time, status: s.status }))), stay_events: (c.ops || []).flatMap(o => (o.events || []).map(e => ({ id: e.id, booking_id: o.booking_id, name: e.name, date: e.date, start_time: e.time, status: 'planned' }))), guest_requests: (c.ops || []).flatMap(o => (o.open_requests || []).map(r => ({ id: r.id, booking_id: o.booking_id, text: r.text, status: r.status }))) };
    if (!body.state) body.state = body.draft ? { mode: body.answerField || body.typedWhileOpen ? 'gathering' : 'confirming', kind: body.draftKind, draft: body.draft, asked: body.askedFields || [], skipped: body.skipped || [], field: body.answerField || body.typedWhileOpen || null, questions: body.questionsAsked || 0 } : idleState();
    if (!body.tapped && body.answerField && body.answerValue) body.tapped = { field: body.answerField, value: body.answerValue };
    body.__legacy = true;
  }
  const raw = body.raw || {}; raw.today = raw.today || body.today; raw.language = raw.language || 'English';
  const fullThread = Array.isArray(body.messages) ? body.messages : [];
  const thread = fullThread.slice(-12);
  let state = body.state && body.state.mode ? body.state : idleState();
  if (state.kind && /^(remember_|answer|chat|unclear)/.test(state.kind)) state = idleState();
  const wsId = body.workspaceId || raw.workspaceId || null; const chatId = body.chatId || null;
  const mem = wsId ? await loadMemory(env, req, wsId) : { memories: [], profile: null };
  const digest = wsId ? await loadDigest(env, req, chatId) : null;
  raw.facts = (raw.facts || []).concat(mem.memories.map(m => ({ id: m.id, active: true, label: m.text, value: (m.kind === 'relationship' || m.kind === 'contact') ? { people_name: m.subject, people_role: m.predicate === 'role' ? String((m.value && m.value.people_role) || m.value || '') : m.predicate.replace(/_/g, ' '), phone: m.predicate === 'phone' ? String(m.value) : null, email: m.predicate === 'email' ? String(m.value) : null } : null })));
  const ctx = buildContext(raw, thread, { budgetChars: 26000 });
  ctx.memory = wsId ? await retrieveMemories(env, req, wsId, mem.memories, lastText0(thread), thread, ctx) : [];
  const um = (user && (user.user_metadata || {})) || {};
  ctx.profile = Object.assign({ name: um.full_name || um.name || null, email: (user && user.email) || null, language: ctx.language }, mem.profile || {}); if (!ctx.profile.name) ctx.profile.name = um.full_name || um.name || null;
  ctx.digest = digest;
  const lang = ctx.language;
  const lastUser = [...thread].reverse().find(m => m.role === 'user'); const lastText = lastUser ? stripLabel(lastUser.text) : '';
  const started = Date.now();
  const after = async () => {
    if (!wsId) return;
    try {
      const n = fullThread.length; const nu = fullThread.filter(m => m.role === 'user').length;
      if (n && (nu % 5 === 0 || n % 10 === 0 || body.justSaved || /\b(is my|is the|always|never|prefers?|allerg|lives at|works? (at|for)|number is|email is)\b/i.test(lastText0(fullThread)))) { const ex = await extractMemories(env, fullThread.slice(-10), mem.memories, mem.profile); if (ex.cands.length) { const res = await reconcileMemories(env, req, wsId, ex.cands, mem.memories, { chatId, messageId: body.lastMessageId || null }); console.log('memory reconcile', JSON.stringify(res)); } }
      if (n && n % 20 === 0 && chatId) { const dg = await digestChat(env, fullThread.slice(-40), digest); if (dg.digest) await sbFetch(env, req, 'chat_digests', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ chat_id: chatId, workspace_id: wsId, digest: dg.digest, open_threads: dg.open, covers_count: n, updated_at: new Date().toISOString() }) }); }
    } catch (e) { console.log('memory background failed', e.message); }
  };
  if (ectx && ectx.waitUntil) ectx.waitUntil(after()); else after();
  const respond = (proposal, nextState, usage, extra) => { proposal.fields = proposal.fields || {}; proposal.field_sources = Array.isArray(proposal.field_sources) ? proposal.field_sources : []; proposal.unresolved = Array.isArray(proposal.unresolved) ? proposal.unresolved : []; if (!proposal.reply && !proposal.question && !proposal.done) proposal.reply = S(lang, 'small_idle'); return ({ proposal, proposals: [proposal].concat(extra || []), state: nextState, usage: Object.assign({ model: 'merge', input: 0, output: 0 }, usage || {}, { latency_ms: Date.now() - started }), core: CORE_HASH }); };
  const answerOnly = reply => respond({ kind: 'answer', reply, summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [] }, state.mode === 'idle' ? idleState() : state);

  // 1. deterministic paths — ONLY a tapped chip, or a short typed value that parses for the open field. Everything else is the model's call.
  const tapped = body.tapped || null;
  const intent = tapped ? { intent: 'answer', field: tapped.field, value: tapped.value } : interpret(state, lastText, null, ctx);
  if (intent.intent === 'answer' && state.mode === 'gathering') {
    const ap = applyAnswer(state, intent.field, intent.value, ctx);
    if (ap) {
      if (ap.ask) { const st = Object.assign({}, ap.state, { field: ap.ask.field, lastQuestion: ap.ask.text }); return respond({ kind: state.kind, reply: ap.ask.text, summary: summarize(state.kind, st.draft, ctx), done: false, confidence: 0.9, question: ap.ask, fields: st.draft, field_sources: [], unresolved: [] }, st); }
      const fin = finalize({ kind: ap.state.kind, reply: '', fields: {}, field_sources: [] }, ap.state, ctx, thread, {});
      if (!fin.proposal.summary) fin.proposal.summary = summarize(fin.proposal.kind, fin.proposal.fields, ctx);
      fin.proposal.field_sources = Object.keys(fin.proposal.fields).filter(k => fin.proposal.fields[k] != null).map(k => ({ field: k, source: 'explicit' }));
      return respond(fin.proposal, fin.state);
    }
    body.__pinField = intent.field;
  }

  { const nm = lastText.match(/^(?:my name is|i am|i'm|call me|je m'appelle|mon nom est|me llamo|mi nombre es)\s+([A-ZÀ-Ýa-zà-ÿ][\wÀ-ÿ'-]+(?:\s+[A-ZÀ-Ýa-zà-ÿ][\wÀ-ÿ'-]+){0,3})\s*[.!]?$/i);
    if (wsId && nm && state.mode === 'idle') { const name = nm[1].replace(/\b\w/g, ch => ch.toUpperCase()); await sbFetch(env, req, 'owner_profile', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ workspace_id: wsId, name, updated_at: new Date().toISOString() }) }).catch(e => console.log('profile save failed', e.message)); return respond({ kind: 'answer', reply: LANG(lang) === 'fr' ? 'Noté — vous êtes ' + name + '.' : LANG(lang) === 'es' ? 'Anotado — eres ' + name + '.' : 'Got it — you\'re ' + name + '.', summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [] }, idleState(), { model: 'memory' }); } }
  const saveAsMemory = async (sentence, cands) => {
    let list = cands && cands.length ? cands : [];
    if (!list.length) { const body0 = String(sentence).replace(/^(please\s+)?(remember( that)?|note( that)?|keep in mind( that)?|souviens-toi( que)?|rappelle-toi( que)?|recuerda( que)?|nota( que)?)[\s:,]*/i, '').trim(); if (!body0) return null; const subj = (body0.match(/\b([A-ZÀ-Ý][\wÀ-ÿ'-]+(?:\s+[A-ZÀ-Ý][\wÀ-ÿ'-]+)?)\b/) || [])[1] || 'Owner'; const s = fold(body0); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; list = [{ kind: /\b(always|never|every)\b/i.test(body0) ? 'rule' : /\b(my (mum|mom|mother|dad|father|wife|husband|son|daughter|brother|sister|cousin|friend)|is my)\b/i.test(body0) ? 'relationship' : 'fact', subject: subj, predicate: 'says_' + (h >>> 0).toString(16).slice(0, 8), value: body0, text: body0.charAt(0).toUpperCase() + body0.slice(1).replace(/\bmy\b/gi, 'your').replace(/\bI am\b/g, 'you are').replace(/\bI\b/g, 'you'), confidence: 1 }]; }
    const res = await reconcileMemories(env, req, wsId, list.map(cd => Object.assign({}, cd, { confidence: 1 })), mem.memories, { chatId, messageId: body.lastMessageId || null });
    return res.filter(r => r.op === 'add' || r.op === 'update' || r.op === 'noop');
  };
  if (wsId && /^(please\s+)?(remember|note that|keep in mind|souviens|rappelle|recuerda|nota que)\b/i.test(lastText) && state.mode === 'idle') {
    const ex = await extractMemories(env, thread.slice(-4), mem.memories, mem.profile);
    const saved0 = await saveAsMemory(lastText, ex.cands);
    if (saved0 && saved0.length) { const txt = saved0.map(r => r.text || (mem.memories.find(m => m.id === r.id) || {}).text).filter(Boolean); return respond({ kind: 'answer', reply: (LANG(lang) === 'fr' ? 'Noté : ' : LANG(lang) === 'es' ? 'Anotado: ' : 'Got it — remembered: ') + (txt.join(' · ') || lastText), summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [], memories: saved0.filter(r => r.text) }, idleState(), { model: 'memory' }); }
    if (ex.cands.length) {
      const res = await reconcileMemories(env, req, wsId, ex.cands.map(cd => Object.assign({}, cd, { confidence: 1 })), mem.memories, { chatId, messageId: body.lastMessageId || null });
      const saved = res.filter(r => r.op === 'add' || r.op === 'update');
      if (saved.length) return respond({ kind: 'answer', reply: (LANG(lang) === 'fr' ? 'Noté : ' : LANG(lang) === 'es' ? 'Anotado: ' : 'Got it — remembered: ') + saved.map(r => r.text).join(' · '), summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [], memories: saved }, idleState(), { input: ex.usage.promptTokenCount || 0, output: ex.usage.candidatesTokenCount || 0, model: 'memory' });
    }
  }
  if (intent.intent === 'discard') return respond({ kind: 'answer', reply: LANG(lang) === 'fr' ? 'D’accord, j’abandonne.' : LANG(lang) === 'es' ? 'Vale, lo dejo.' : 'OK — dropped it.', summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [] }, idleState());
  // 2. model call
  const contents = thread.map((m, i) => { const parts = [{ text: m.text || '' }]; if (i === 0 && body.image && body.image.data) parts.unshift({ inlineData: { mimeType: body.image.mime || 'image/jpeg', data: body.image.data } }); return { role: m.role === 'assistant' ? 'model' : 'user', parts }; });
  if (state.mode !== 'idle' && state.draft) contents.push({ role: 'user', parts: [{ text: '[STATE] ' + (state.mode === 'gathering' ? 'You asked "' + (state.lastQuestion || state.field) + '" (field ' + state.field + ') for a ' + state.kind + '. ' : 'A ' + state.kind + ' card is open for confirmation. ') + 'Draft so far: ' + JSON.stringify(state.draft) + '. Decide what the last message IS: (a) the answer to that question → return the complete ' + state.kind + ' with that field filled; (b) small talk or a greeting → kind chat, one friendly line, do not touch the draft; (c) a question about his data → kind answer; (d) a correction to the draft → the complete draft with the change; (e) a completely new record → that new record. Never treat a greeting, a question or chit-chat as a field value. If the last message is not about this draft, ignore the draft completely — do not mention it, do not remind him of it.' }] });
  if (body.__pinField) contents.push({ role: 'user', parts: [{ text: '[STATE] The last message is the value for the field "' + body.__pinField + '". Put it there (tidied), keep everything else.' }] });
  const instructions = systemPrompt(ctx) + '\n\nAlways call the file_record tool exactly once with the complete proposal. Omit null/unknown fields. Omit "question" when nothing required is missing.';
  const out = await claude(env, { system: instructions, contents, maxTokens: body.image && body.image.data ? 3000 : 2200 });
  let parsed = parseLoose(out.text);
  if (!parsed) { const err = new Error('The assistant returned something unreadable: ' + String(out.text || '(empty)').slice(0, 300)); err.status = 502; throw err; }
  parsed = normalise(parsed);
  const usage = { input: out.usage.promptTokenCount || 0, output: out.usage.candidatesTokenCount || 0, model: out.model };

  // 3. non-record replies never touch the draft
  if (parsed.kind === 'answer' && /\b(number|phone|email|mail|contact|numero|telephone|correo|telefono)\b/i.test(lastText)) { const ca = contactAnswer(lastText, thread.slice(-1), ctx); if (ca && /—/.test(ca.reply)) parsed.reply = ca.reply; }
  const isQuestion = /\?\s*$/.test(lastText) || /^(who|what|whats|what's|whos|who's|where|when|which|how|is|are|do|does|did|can|could|tell me|qui|quel|quelle|quoi|où|quand|comment|est-ce|quién|qué|cuál|dónde|cuándo|cómo)\b/i.test(lastText);
  if (isQuestion && /^remember_/.test(parsed.kind)) {
    const out2 = await claude(env, { system: instructions, contents: contents.concat([{ role: 'user', parts: [{ text: '[STATE] The last message is a QUESTION. Answer it from OWNER, MEMORY, OTHER FACTS and the records — kind answer, one short sentence. Do not create or repeat any record. Earlier messages are already handled.' }] }]), maxTokens: 800 });
    const p2 = normalise(parseLoose(out2.text) || {});
    return respond({ kind: 'answer', reply: p2.reply || p2.summary || S(lang, 'small_idle'), summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [] }, state, usage);
  }
  if (wsId && parsed.kind === 'remember_fact') {
    const f = parsed.fields || {}; const sentence = f.fact_label || parsed.summary || lastText;
    const cand = f.people_name ? [{ kind: 'relationship', subject: f.people_name, predicate: 'role', value: { people_role: f.people_role || null }, text: sentence, confidence: 1 }] : [];
    const saved1 = await saveAsMemory(sentence, cand);
    if (saved1 && saved1.length) return respond({ kind: 'answer', reply: (LANG(lang) === 'fr' ? 'Noté : ' : LANG(lang) === 'es' ? 'Anotado: ' : 'Got it — remembered: ') + sentence, summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [], memories: saved1.filter(r => r.text) }, idleState(), usage);
  }
  if (['answer', 'chat', 'unclear'].includes(parsed.kind)) return respond({ kind: parsed.kind === 'chat' ? 'answer' : parsed.kind, reply: (parsed.reply && parsed.reply.trim()) || (parsed.summary && parsed.summary.trim()) || (parsed.kind === 'unclear' ? 'I only help with the villas — bookings, expenses, invoices and jobs.' : S(lang, 'small_idle')), summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [] }, state, usage);
  if (parsed.kind === 'send_message') {
    // deterministic: content must have been given; address from record
    const said = thread.filter(m => m.role === 'user').map(m => stripLabel(m.text)).join(' ');
    if (!/\b(that|about|saying|to say|telling|tell (him|her|them)|:|que|disant|diciendo|"|“)\b|["“]/i.test(said) && !state.draft) parsed.fields.message = null;
    if (!parsed.fields.to) { const r = resolveInThread(thread, 'guest', ctx); const rp = r.id ? null : resolveInThread(thread, 'person', ctx); const e = r.id ? ctx.guests.find(g => g.id === r.id) : rp && rp.id ? ctx.people.concat(ctx.vendors || []).find(p => p.id === rp.id) : null; if (e) parsed.fields.to = parsed.fields.channel === 'whatsapp' ? (e.phone || null) : parsed.fields.channel === 'email' ? (e.email || null) : (e.phone || e.email || null); if (e && !parsed.fields.channel && parsed.fields.to) parsed.fields.channel = /@/.test(parsed.fields.to) ? 'email' : 'whatsapp'; }
  }
  const startState = (intent.intent === 'new' || (intent.intent === 'model' && state.mode !== 'idle' && RECORD_KINDS.includes(parsed.kind) && parsed.kind !== state.kind)) ? idleState() : state;
  if (intent.intent === 'model' && state.mode === 'gathering' && parsed.kind === state.kind && state.field && !has(parsed.fields && parsed.fields[state.field]) && !(state.draft && has(state.draft[state.field]))) {
    // the model did not fill the open field from this reply → ask the same question again (never silently move on)
    const reask = state.field === 'house_id' ? { field: 'house_id', text: S(lang, 'unknown_villa', { v: lastText.slice(0, 40) }), options: ctx.houses.map(h => ({ id: h.id, label: h.short || h.label })) } : { field: state.field, text: state.lastQuestion || S(lang, 'which_villa'), options: [] };
    const st2 = Object.assign({}, state, { asked: (state.asked || []).filter(f => f !== state.field) });
    const f2 = finalize({ kind: state.kind, reply: '', fields: {}, field_sources: [] }, Object.assign({}, st2, { asked: st2.asked.concat([]) }), ctx, thread, {});
    f2.proposal.question = reask; f2.proposal.reply = reask.text; f2.proposal.done = false; f2.state.field = reask.field; f2.state.mode = 'gathering'; if (!f2.state.asked.includes(reask.field)) f2.state.asked.push(reask.field);
    return respond(f2.proposal, f2.state, usage);
  }
  const fin = finalize(parsed, startState, ctx, thread, { intent: intent.intent, tapped });
  if (!fin.proposal.summary) fin.proposal.summary = summarize(fin.proposal.kind, fin.proposal.fields, ctx);
  const extras = (Array.isArray(parsed.extra_proposals) ? parsed.extra_proposals : []).filter(x => x && x.kind && x.fields).map(x => { const f2 = finalize(Object.assign({ reply: '', field_sources: [] }, x), idleState(), ctx, thread, { intent: 'new' }); const p2 = f2.proposal; p2.done = true; p2.question = null; if (!p2.summary) p2.summary = summarize(p2.kind, p2.fields, ctx); return p2; });
  // contact given for a known guest → propose saving it too
  const dc = detectContact(lastText, ctx); if (dc && fin.proposal.kind !== 'remember_contact') extras.push({ kind: 'remember_contact', reply: '', summary: summarize('remember_contact', dc.fields, ctx), done: true, confidence: 1, question: null, fields: dc.fields, field_sources: [], unresolved: [] });
  return respond(fin.proposal, fin.state, usage, extras);
}

async function handleTranscribe(env, req) {
  const body = await req.json();
  if (!body.data) { const e = new Error('No audio'); e.status = 400; throw e; }
  const started = Date.now();
  const out = await gemini(env, { contents: [{ role: 'user', parts: [{ inlineData: { mimeType: body.mime || 'audio/webm', data: body.data } }, { text: 'Transcribe this recording exactly' + (body.language ? ', expected language ' + body.language : ', in the language spoken') + '. Numbers as digits. Return only the words, nothing else.' }] }], generationConfig: { temperature: 0 } });
  return { text: (out.text || '').trim(), usage: { input: out.usage.promptTokenCount || 0, output: out.usage.candidatesTokenCount || 0, model: out.model, latency_ms: Date.now() - started } };
}

export default {
  async fetch(req, env, ectx) {
    const h = cors(env, req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    if (url.pathname === '/health') return json({ ok: true, v: 47, core: CORE_HASH, memory: true, embeddings: env.AI ? 'workers-ai' : env.VOYAGE_API_KEY ? 'voyage' : 'none', provider: 'anthropic:' + (env.ANTHROPIC_MODEL || 'claude-sonnet-4-5'), transcribe: env.GEMINI_API_KEY ? ('gemini:' + (env.GEMINI_MODEL || 'gemini-3.6-flash')) : 'not_configured', origin_ok: h['X-Casa-Origin-Ok'], allowed: (env.ALLOWED_ORIGINS || '*') }, 200, h);
    if (req.method !== 'POST') return json({ error: 'Use POST' }, 405, h);
    try {
      const user = await verifyUser(env, req);
      if (!user) return json({ error: 'Please sign in again.' }, 401, h);
      if (url.pathname === '/ai/intake') { if (!env.ANTHROPIC_API_KEY) return json({ error: 'ANTHROPIC_API_KEY is not set on the Worker' }, 500, h); return json(await handleIntake(env, req, user, ectx), 200, h); }
      if (url.pathname === '/ai/transcribe') { if (!env.GEMINI_API_KEY) return json({ error: 'GEMINI_API_KEY is not set on the Worker' }, 500, h); return json(await handleTranscribe(env, req), 200, h); }
      return json({ error: 'Not found' }, 404, h);
    } catch (e) {
      const status = e.status || 500;
      const busy = status === 429 || status === 503 || /high demand|overloaded/i.test(e.message || '');
      const msg = busy ? 'The assistant is busy right now — try again in a minute. Your words are kept.' : (e.name === 'AbortError' ? 'The assistant took too long. Try again.' : (e.message || 'Something went wrong'));
      return json({ error: msg }, busy ? 503 : status, h);
    }
  }
};
