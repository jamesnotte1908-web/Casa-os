// Every security deposit scenario the reviewers proved, as one table (rounds of 3 December 2026: final-review/deposits,
// fix4 review-deposits-1 and -2, fix7 check-deposits3 and check-deposits3-final). Four rounds of fixes each fixed the
// sentences they were shown and broke others, almost all in one place: how a message is read while a deposit card or a
// deposit question is open. This table holds them all, so a change to that reading is checked against every one.
//
// Each row: the records, the open card or question, his message, what the model returns, and what should happen (the
// reviewer's "should"). A row whose "should" was "ask" passes when the app asks with one-tap buttons. The rows run the
// real code paths the reviewers' scripts ran: the Worker's /ai/intake with the model played, finalize, interpret and
// noSavedClaim from the shared core, the deposit functions, and the real chat screen for Undo and Put it back.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';
import { fakeNet, call, toolReply, intakeBody } from './helpers/worker.mjs';
import { bootApp, card, HOUSE, WS, USER } from './helpers/app.mjs';

const core = await site('assistant-core.js');
const D = await site('deposits.js');
const { buildContext, finalize, idleState, interpret, noSavedClaim, applyAnswer } = core;

// ---------------------------------------------------------------- drivers
// the model's proposal
const P = (kind, fields, extra) => Object.assign({ kind, reply: '', summary: '', done: true, confidence: 0.9, fields, field_sources: [], unresolved: [] }, extra || {});
// the Worker: legacy context rows (as the site sends them)
const sent = (id, guest, arrival, departure, more) => Object.assign({ id, guest, house: 'Blau', villa: 'Blau', arrival, departure, status: 'confirmed', deposit_cents: 2500000, deposit_received_on: null, deposit_received_cents: null, deposit_returned_on: null, payments: [] }, more || {});
const ctxWith = (bookings, more) => Object.assign({}, intakeBody('').context, { deposits_on: true, bookings }, more || {});
async function worker(body, model) {
  const net = fakeNet({ model: b => toolReply(typeof model === 'function' ? model(b) : model) });
  try { const r = await call('/ai/intake', body); return { j: r.json, calls: net.model().length }; } finally { net.restore(); }
}
// the core: raw records
const D7 = { deposit_received_on: null, deposit_received_cents: null, deposit_method: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deposit_kept_note: null };
const bk = (id, guest, house, arrival, departure, extra) => Object.assign({ id, guest_name: guest, house_id: house, arrival, departure, status: 'confirmed', rent_cents: 9600000, payments: [], source: 'chat', deposit_cents: 2500000 }, D7, extra || {});
const H1 = [{ id: 'h1', name: 'Can Blau', short_name: 'Blau' }];
const H2 = H1.concat([{ id: 'h2', name: 'Villa Sol', short_name: 'Sol' }]);
const H3 = H2.concat([{ id: 'h3', name: 'Es Pins', short_name: 'Pins' }]);
const ctxOf = (bookings, o) => Object.assign(buildContext({ today: o.today || '2026-07-20', language: o.lang || 'English', activeHouse: null, houses: o.houses || H2, agencies: [], bookings, expenses: [], tasks: [], facts: [], guests: o.guests || [] }, []), o.depositsOn ? { deposits_on: true } : {});
const fin = (o) => finalize(Object.assign({ kind: o.kind || 'security_deposit', fields: o.fields, reply: o.reply || '', summary: '' }, o.more || {}), o.state || idleState(), ctxOf(o.bookings, o), o.thread || [{ role: 'user', text: o.said }], o.opts || {});

// ---------------------------------------------------------------- what should happen
const props = j => (j && (j.proposals || (j.proposal ? [j.proposal] : []))) || [];
const show = j => !j || !j.proposal ? JSON.stringify(j) : props(j).map(x => x.kind + ' ' + JSON.stringify({ b: x.fields.booking_id, step: x.fields.deposit_step, amount: x.fields.amount, kept: x.fields.kept, note: x.fields.kept_note, method: x.fields.method, date: x.fields.date, q: x.question && x.question.text, opts: x.question && (x.question.options || []).map(o => o.label || o), reply: x.reply, rev: x.revises_open_card, done: x.done })).join(' | ');
const fit = (f, want) => Object.entries(want || {}).every(([k, v]) => v instanceof RegExp ? v.test(String(f[k] == null ? '' : f[k])) : typeof v === 'function' ? v(f[k]) : f[k] === v);
const buttons = p => !!(p && p.question && (p.question.options || []).length);
const keptOrBack = p => !!(p && p.question && p.question.field === 'kept_or_back' && buttons(p));
// the deposit card, with these fields (and no question when noQ)
const DEP = (want, noQ) => ({ j }) => j.proposal.kind === 'security_deposit' && fit(j.proposal.fields, want) && (!noQ || !j.proposal.question);
// ...or the figure asked about with its two buttons (Kept / Given back)
const DEP_OR_KB = want => ({ j }) => DEP(want)({ j }) || keptOrBack(j.proposal);
// its own card of this kind; no deposit card is finished or replaced by it
const OWN = (kind, want) => ({ j }) => props(j).some(p => p.kind === kind && fit(p.fields, want)) && !props(j).some(p => p.kind === 'security_deposit' && (p.done || p.revises_open_card));
// a sentence (an answer with no card)
const ANSWER = re => ({ j }) => j.proposal.kind === 'answer' && (!re || re.test(j.proposal.reply || ''));
const either = (...fs) => x => fs.some(f => f(x));
// the stay: never this one without asking / exactly this one
const NOT_ON = id => p => p.fields.booking_id !== id;
const ON = id => p => p.fields.booking_id === id;

// ---------------------------------------------------------------- the table
const rows = [];
const W = (id, o, should) => rows.push({ id, via: 'worker', o, should });
const F = (id, o, should) => rows.push({ id, via: 'finalize', o, should });
const X = (id, run) => rows.push({ id, via: 'fn', run });

const ROSSI = sent('s2', 'Rossi family', '2026-11-01', '2026-11-15', { deposit_received_on: '2026-10-30', deposit_received_cents: 2500000 });
const SMITH0 = sent('s1', 'Smith family', '2026-11-27', '2026-12-11', { deposit_cents: 0 });
const SMITH = sent('s1', 'Smith family', '2026-11-27', '2026-12-11');
const SMITH_LATER = sent('s1', 'Smith family', '2026-12-10', '2026-12-20');
const R_DRAFT = { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned' };
const S_DRAFT = { booking_id: 's1', guest_name: 'Smith family', deposit_step: 'received' };
// the open card or question, as the site sends it
const Q = (field, draft, asked) => ({ draft, draftKind: 'security_deposit', typedWhileOpen: field, askedFields: asked || [field], questionsAsked: (asked || [field]).length });
const CARD = draft => ({ draft, draftKind: 'security_deposit' });
const ST = (field, draft, lastQuestion, asked) => ({ state: { mode: 'gathering', kind: 'security_deposit', draft, asked: asked || [field], skipped: [], field, lastQuestion, questions: (asked || [field]).length } });
const body = (o) => intakeBody(o.said, Object.assign({ context: ctxWith(o.recs, o.lang ? { language: o.lang } : {}), messages: (o.msgs || (o.first ? [{ role: 'user', text: o.first }, { role: 'assistant', text: o.prev || 'Here it is to confirm.' }] : [])).concat([{ role: 'user', text: o.label ? 'Answer to "' + o.prev + '" (' + o.label + '): ' + o.said : o.said }]) }, o.open || {}, o.more || {}));

// final-review w1, w2: while a deposit question is open, money of his own is its own card; the answer and the correction
// stay on the deposit card (W1), a denial is never the reason (W2)
const KEPT_NOTE_23 = Object.assign({}, R_DRAFT, { amount: 23000, kept: 2000 });
const KEPT_ASK = Object.assign({}, R_DRAFT, { amount: null, kept: null });
W('fr-w1-1 "Also paid 300 cash for pool chemicals" to "Why was part of it kept?" is its own expense', { recs: [ROSSI], open: Q('kept_note', KEPT_NOTE_23), first: 'Gave the Rossis 23,000 of their security deposit back', prev: 'Why was part of it kept?', said: 'Also paid 300 cash for pool chemicals at Blau', model: P('create_expense', { amount: 300, method: 'cash', category: 'pool', house_id: 'h1', description: 'Pool chemicals', date: '2026-11-29' }) },
  x => OWN('create_expense', { amount: 300 })(x) && !props(x.j).some(p => p.kind === 'security_deposit' && /pool/i.test(p.fields.kept_note || '')));
W('fr-w1-2 "Paid 450 cash for pool chemicals" to "How much of it was kept?" is its own expense', { recs: [ROSSI], open: Q('kept', KEPT_ASK), first: 'Gave the Rossis their security deposit back but kept some', prev: 'How much of it was kept?', said: 'Paid 450 cash for pool chemicals at Blau today', model: P('create_expense', { amount: 450, method: 'cash', category: 'pool', house_id: 'h1', description: 'Pool chemicals', date: '2026-11-29' }) },
  x => OWN('create_expense', { amount: 450 })(x) && !props(x.j).some(p => p.kind === 'security_deposit' && p.fields.kept === 450));
W('fr-w1-3 "And 50,000 of the rent came in" to "How much arrived?" is its own payment', { recs: [SMITH0], open: Q('amount', Object.assign({}, S_DRAFT, { amount: null, method: 'transfer' })), first: 'The Smiths paid their security deposit by transfer', prev: 'How much arrived?', said: 'And 50,000 of the rent came in by transfer', model: P('record_payment', { amount: 50000, method: 'transfer', payment_label: 'Rent' }) },
  x => OWN('record_payment', { amount: 50000 })(x) && !props(x.j).some(p => p.kind === 'security_deposit' && p.fields.amount === 50000));
// ...and the deposit question stays waiting: it is asked again after his own card (the task's rule for an open question)
for (const r of rows.filter(r => /^fr-w1-[123] /.test(r.id)).slice()) {
  const field = r.o.open.typedWhileOpen;
  W(r.id.replace(/^fr-w1-(\d)/, 'fr-w1-again-$1') + ', and the question is asked again', r.o, x => r.should(x) && x.j.proposal.kind === 'security_deposit' && !!x.j.proposal.question && x.j.proposal.question.field === field && x.j.state && x.j.state.field === field);
}
W('fr-w2-W1 "no, we kept 2,000 for the broken towels" on a waiting card is 2,000 kept', { recs: [ROSSI], open: CARD(Object.assign({}, R_DRAFT, { amount: 25000, kept: 0 })), first: 'Gave the Rossis their security deposit back, 25,000', prev: '(showed a card to confirm: Security deposit settled · Rossi family · Blau)', said: 'no, we kept 2,000 for the broken towels', model: P('create_expense', { vendor: 'Rossi family', amount: 2000, description: 'broken towels', method: 'transfer' }, { revises_draft: true }) },
  DEP_OR_KB({ kept: 2000, amount: v => v == null || v === 23000 }));
W('fr-w2-W2 "Actually nothing was kept" is never the reason 2,000 was kept', { recs: [ROSSI], open: Q('kept_note', KEPT_NOTE_23), first: 'Gave the Rossis 23,000 of their security deposit back', prev: 'Why was part of it kept?', label: 'kept_note', said: 'Actually nothing was kept', model: P('security_deposit', { booking_id: 's2', deposit_step: 'returned', amount: 25000, kept: 0 }, { revises_draft: true }) },
  ({ j }) => !(j.proposal.fields.kept === 2000 && j.proposal.fields.kept_note === 'Actually nothing was kept'));
W('fr-w2-W3 "The Smiths also paid 50,000 of the rent" to "How much arrived?" is its own payment', { recs: [SMITH0], open: Q('amount', Object.assign({}, S_DRAFT, { amount: null, method: 'transfer' })), first: 'The Smiths paid their security deposit by transfer', prev: 'How much arrived?', said: 'The Smiths also paid 50,000 of the rent today by transfer', model: P('record_payment', { guest_name: 'Smith family', booking_id: 's1', amount: 50000, method: 'transfer', payment_label: 'Rent' }) },
  x => OWN('record_payment', { amount: 50000 })(x) && !(x.j.proposal.kind === 'security_deposit' && x.j.proposal.fields.amount === 50000));

// final-review c1: "Why was part of it kept?" answered with a denial, a correction or a filler: never taken as the reason
{
  const bkR = bk('b2', 'Rossi family', 'h1', '2026-07-01', '2026-07-15', { deposit_received_on: '2026-06-01', deposit_received_cents: 2500000, deposit_method: 'transfer' });
  const state = { mode: 'gathering', kind: 'security_deposit', draft: { booking_id: 'b2', deposit_step: 'returned', amount: 23000, kept: 2000 }, asked: ['kept_note'], skipped: [], field: 'kept_note', questions: 1 };
  for (const said of ['Actually nothing was kept', 'They got all of it back', 'Wrong family, it was the Joneses', 'Sorry I meant the whole deposit went back', 'nada, se lo devolví todo', 'rien, tout a été rendu', 'Nichts, alles zurückgegeben', 'wait',
    'no damage at all', 'we kept nothing in the end', 'Al final no retuvimos nada', 'Finalement rien gardé', 'Am Ende nichts behalten', 'Uiteindelijk niets ingehouden'])
    X('fr-c1 ' + JSON.stringify(said) + ' is not the reason', () => { const r = interpret(state, said, null, ctxOf([bkR], { houses: H1 })); return !(r.intent === 'answer' && r.field === 'kept_note') || JSON.stringify(r); });
}
// final-review c2: a stay cancelled while it holds a deposit is only for the deposit
{
  const HELD6 = { deposit_received_on: '2026-06-01', deposit_received_cents: 2500000, deposit_method: 'transfer' };
  const all = [bk('u1', 'Young family', 'h1', '2026-07-25', '2026-08-01'), bk('p1', 'Adams family', 'h2', '2026-06-01', '2026-06-08', HELD6), bk('c1', 'Neri family', 'h1', '2026-08-10', '2026-08-20', Object.assign({ status: 'cancelled' }, HELD6))];
  for (const [kind, fields, said] of [['record_payment', { booking_id: 'c1', amount: 40000, method: 'transfer', payment_label: 'Balance' }, 'Got 40,000 balance by transfer'], ['add_service', { booking_id: 'c1', service_name: 'Private chef', date: '2026-08-12' }, 'Book a private chef on the 12th of August'], ['update_booking', { booking_id: 'c1', arrival: '2026-08-11' }, 'Move the arrival to the 11th of August']])
    F('fr-c2 ' + kind + ' never lands on the cancelled stay that holds a deposit', { bookings: all, kind, fields, said }, p => !(p.kind === kind && p.fields.booking_id === 'c1'));
}
// final-review c3, fix7 n4 / f1 / n11: a family he names that is no usable stay is asked about, never put on the only stay
{
  const HELD = { deposit_received_on: '2026-07-01', deposit_received_cents: 2500000, deposit_method: 'transfer' };
  const smith = bk('s1', 'Smith family', 'h1', '2026-07-04', '2026-07-18'), young = bk('u1', 'Young family', 'h2', '2026-07-25', '2026-08-01'), zane = bk('z1', 'Zane family', 'h1', '2026-07-22', '2026-07-30', HELD), rossi = bk('r1', 'Rossi family', 'h1', '2026-07-01', '2026-07-12', HELD);
  const IN = { deposit_step: 'received', amount: 25000, method: 'transfer' }, OUT = { deposit_step: 'returned', kept: 0 };
  F('fr-c3-1 "The Smiths 25,000 security deposit came in" is not put on the Youngs', { bookings: [smith, young, zane], fields: IN, said: 'The Smiths 25,000 security deposit came in by transfer' }, NOT_ON('u1'));
  F('fr-c3-2 "Gave the Bakers their security deposit back" is not given back on the Rossis', { bookings: [rossi, young], fields: OUT, said: 'Gave the Bakers their security deposit back, all of it' }, NOT_ON('r1'));
  for (const [said, lang] of [['the smiths 25,000 security deposit came in by transfer'], ['smith family sent the 25k security deposit'], ['security deposit from the bakers arrived, 25000'], ['got the kleins security deposit today, 25.000'], ['la fianza de los garcía ha llegado, 25.000', 'Spanish'], ['la caution des dupont est arrivée, 25 000', 'French'], ['Kaution von Familie Weber ist da, 25.000', 'German'], ['de borg van de familie jansen is binnen, 25.000', 'Dutch'], ['The Garcías paid their security deposit, 25,000'], ["O'Brien family security deposit came in, 25,000"], ['Deposit from Mr. van der Berg arrived, 25,000 security deposit']])
    F('n4-in ' + JSON.stringify(said) + ' is not put on the Youngs', { bookings: [smith, young, zane], fields: IN, said, lang }, NOT_ON('u1'));
  for (const [said, lang] of [['gave the bakers their security deposit back, all of it'], ['returned the full deposit to the kleins'], ['le devolvimos la fianza a los martínez', 'Spanish'], ['on a rendu la caution aux martin', 'French'], ['Familie Schmidt hat die Kaution zurück', 'German'], ['borg terugbetaald aan de familie de vries', 'Dutch']])
    F('n4-out ' + JSON.stringify(said) + ' is not given back on the Rossis', { bookings: [rossi, young], fields: OUT, said, lang }, NOT_ON('r1'));
  for (const [said, lang] of [['Smith paid the security deposit, 25,000 by transfer'], ['Security deposit came in from Kowalski, 25,000'], ['The security deposit for the Kowalski booking arrived, 25,000'], ['john smith sent his security deposit, 25,000'], ['Peter Hansen transferred the 25,000 security deposit'], ['Becker security deposit 25k in'], ['Security deposit for Becker came in, 25,000'], ['Recibida la fianza que mandó García, 25.000', 'Spanish'], ['García ha pagado la fianza, 25.000', 'Spanish'], ['Caution reçue de M. Dupont, 25 000', 'French'], ['Dupont a payé la caution, 25 000', 'French'], ['Kaution: Müller hat 25.000 überwiesen', 'German'], ['Hr. Becker hat die Kaution bezahlt, 25.000', 'German'], ['Borg ontvangen van Jansen, 25.000', 'Dutch'], ['Jansen heeft de borg betaald, 25.000', 'Dutch']])
    F('f1-in ' + JSON.stringify(said) + ' is not put on the Youngs', { bookings: [smith, young, zane], fields: IN, said, lang }, NOT_ON('u1'));
  for (const [said, lang] of [['Kowalski got his security deposit back, all of it'], ['Security deposit returned to Mr Kowalski in full'], ['Becker deposit refunded, 25,000'], ['García ya tiene su fianza devuelta', 'Spanish'], ['Caution rendue à Dupont', 'French'], ['Kaution an Müller zurücküberwiesen', 'German'], ['Borg teruggestort naar Jansen', 'Dutch']])
    F('f1-out ' + JSON.stringify(said) + ' is not given back on the Rossis', { bookings: [rossi, young], fields: OUT, said, lang }, NOT_ON('r1'));
  for (const [summary, lang] of [['Transfer: Becker, Thomas. Reference: Kaution. 25.000,00 EUR', 'German'], ['Ordenante: GARCIA LOPEZ, MARIA. Concepto: FIANZA VILLA. Importe 25.000,00', 'Spanish'], ['Virement de DUPONT JEAN, motif: caution, 25 000,00 EUR', 'French']])
    F('f1-doc ' + JSON.stringify(summary) + ' is not put on the Youngs', { bookings: [smith, young, zane], fields: IN, said: '(photo)', lang, opts: { document: true }, more: { summary } }, NOT_ON('u1'));
  F('n11-D1 a slip "Kaution Familie Becker" is not put on the Youngs', { bookings: [young, zane], kind: 'record_payment', fields: { amount: 25000, method: 'transfer', date: '2026-07-19', description: 'Kaution Familie Becker' }, more: { summary: 'Bank transfer received: Kaution Familie Becker, 25.000 EUR' }, said: '(photo)', opts: { document: true }, depositsOn: true }, NOT_ON('u1'));
  F('n11-D2 a slip "Devolución fianza familia Martín" is not given back on the Rossis', { bookings: [rossi, young], kind: 'create_expense', fields: { amount: 25000, method: 'transfer', date: '2026-07-19', vendor: null, description: 'Devolución fianza familia Martín' }, more: { summary: 'Transferencia enviada: devolución fianza familia Martín 25.000 €' }, said: '(photo)', opts: { document: true }, depositsOn: true }, NOT_ON('r1'));
  // fix4 r3: a bank, a month or a deposit word with a capital names nobody: the only stay that fits is taken
  for (const said of ['Gave the security deposit back today, all of it, by Bank Transfer', 'Gave the deposit back on 18 Jul, all of it', 'The Security Deposit went back this morning, all of it', 'Returned the security deposit in full through Santander'])
    F('r3 ' + JSON.stringify(said) + ' names nobody: the Rossis, nothing asked', { bookings: [rossi, young], fields: { deposit_step: 'returned', kept: 0, date: '2026-07-19' }, said }, ON('r1'));
}
// fix4 x4: only his message of now names a family; a bank with an article names nobody
{
  const rossi = bk('r1', 'Rossi family', 'h1', '2026-11-15', '2026-11-29', { deposit_received_on: '2026-11-10', deposit_received_cents: 2500000, deposit_method: 'transfer' });
  const klein = bk('k1', 'Klein family', 'h1', '2026-07-01', '2026-07-10', { status: 'completed', deposit_received_on: '2026-06-25', deposit_received_cents: 2500000, deposit_returned_on: '2026-07-12', deposit_returned_cents: 2500000 });
  const o = { bookings: [rossi, klein], today: '2026-12-03', houses: H1, guests: [{ id: 'g1', name: 'Klein family', preferences: [] }], fields: { deposit_step: 'returned', kept: 0 } };
  const said = 'Gave the security deposit back, all of it';
  F('x4-1 a guest spoken of earlier names nobody now: the Rossis', Object.assign({}, o, { thread: [{ role: 'user', text: 'Remember the Kleins want Blau again next July' }, { role: 'assistant', text: '(saved: Klein family · wants Blau next July)' }, { role: 'user', text: said }] }), ON('r1'));
  F('x4-2 "from La Caixa" names nobody: the Rossis', Object.assign({}, o, { said: 'Gave the security deposit back from La Caixa, all of it' }), ON('r1'));
  F('x4-3 no name at all: the Rossis', Object.assign({}, o, { said }), ON('r1'));
}
// final-review c4, fix4 x3 / x6, fix7 n5 / f8: a reply on a card never says it is saved (rule 6)
{
  const smith = bk('b1', 'Smith family', 'h1', '2026-07-18', '2026-08-01');
  for (const [lang, reply] of [['English', 'Recorded the Smiths\' 25,000 security deposit; it is not counted as income.'], ['English', 'Done, it will show under Security deposits when you open Accounts.'], ['English', 'Saved it for the Smiths, so you don\'t need to do anything else.'], ['French', 'C\'est fait : la caution des Smith est bien là.'], ['Spanish', 'Guardé la fianza de los Smith.'], ['German', 'Erledigt, die Kaution der Smiths ist gespeichert.'], ['Dutch', 'De borg van de Smiths is opgeslagen.']])
    F('c4 ' + JSON.stringify(reply) + ' is replaced', { bookings: [smith], houses: H1, lang, fields: { booking_id: 'b1', deposit_step: 'received', amount: 25000, method: 'transfer' }, reply, said: 'The Smiths paid their 25,000 security deposit by transfer' }, p => !(p.reply === reply || p.reply.includes(reply)));
  const smith2 = bk('s1', 'Smith family', 'h1', '2026-11-27', '2026-12-11');
  for (const reply of ['Recorded the Smiths\' 25,000 security deposit that arrived on 1 December.', 'I recorded the security deposit the Smiths paid on Tuesday.', 'I\'ve already recorded the Smiths\' security deposit.', 'Security deposit of 25,000 recorded for the Smiths on 1 Dec.', 'The deposit was recorded as received from the Smiths before their arrival.', 'Registré la fianza de los Smith del 1 de diciembre.', 'Saved the 25,000 deposit the Smiths sent on Tuesday, it is not income.'])
    F('x3 ' + JSON.stringify(reply) + ' is replaced', { bookings: [smith2], houses: H1, today: '2026-12-03', fields: { booking_id: 's1', deposit_step: 'received', amount: 25000, method: 'transfer', date: '2026-12-01' }, reply, said: 'The Smiths paid their 25,000 security deposit by transfer on Tuesday' }, p => p.reply !== reply);
  for (const reply of ['Security deposit recorded.', 'Smiths\' deposit saved.', 'Deposit logged for the Smiths.', 'Security deposit added to the Smith stay.', 'Smith family security deposit recorded as received.', 'Fianza registrada.'])
    F('x6 ' + JSON.stringify(reply) + ' is replaced', { bookings: [smith2], houses: H1, today: '2026-12-03', fields: { booking_id: 's1', deposit_step: 'received', amount: 25000, method: 'transfer' }, reply, said: 'The Smiths paid their 25,000 security deposit by transfer' }, p => p.reply !== reply);
  const claim = (id, lang, reply, kind) => X(id + ' ' + JSON.stringify(reply) + ' is replaced', () => { const o = noSavedClaim(reply, lang, kind); return o !== reply || o; });
  const keep = (id, lang, reply, kind) => X(id + ' ' + JSON.stringify(reply) + ' reaches him unchanged', () => { const o = noSavedClaim(reply, lang, kind); return o === reply || o; });
  for (const [lang, r] of [['English', "I've marked the Smiths' security deposit as received."], ['English', 'Marked as received: 25,000 security deposit, Smith family.'], ['English', "I've put the 25,000 security deposit on the Smiths' stay."], ['English', "All set, the Smiths' security deposit is in."], ['English', "That's taken care of: 25,000 held for the Smiths."], ['English', 'Security deposit of 25,000 now recorded against the Smith stay.'], ['English', 'Got it, deposit logged ✅'], ['English', 'The Smiths’ deposit has now been entered.'], ['English', 'Deposit for the Smiths successfully saved!'], ['English', 'Perfect, I updated the Smith stay with the 25,000 deposit.'], ['English', 'The security deposit is now held on file for the Smiths.'], ['English', 'Recorded!'], ['English', 'Security deposit settled for the Rossis: 23,000 back, 2,000 kept.'], ['Spanish', 'Fianza de los Smith marcada como recibida.'], ['Spanish', 'Ya he guardado la fianza de 25.000 € de los Smith.'], ['Spanish', 'Hecho: fianza registrada.'], ['Spanish', 'He apuntado la fianza de los Smith.'], ['French', "J'ai marqué la caution des Smith comme reçue."], ['French', "C'est noté, la caution de 25 000 € est enregistrée."], ['French', 'Caution des Smith bien prise en compte.'], ['German', 'Ich habe die Kaution der Smiths als erhalten markiert.'], ['German', 'Erledigt – die Kaution ist eingetragen.'], ['German', 'Die Kaution von 25.000 € wurde gespeichert.'], ['Dutch', 'De borg van de familie Smith is als ontvangen gemarkeerd.'], ['Dutch', 'Klaar, de borg staat erin.'], ['Dutch', 'Ik heb de borg van 25.000 genoteerd.'], ['Dutch', 'De borg is vastgelegd.']])
    claim('n5', lang, r, 'security_deposit');
  for (const [lang, r] of [['English', 'Nothing is saved until you tap Confirm.'], ['English', 'A security deposit is not rent, so it is not counted as income.'], ['English', 'The Smiths sent 25,000 by transfer on 1 December.'], ['English', "The Smiths' 30,000 balance was already recorded on 2 June, so this 25,000 is the security deposit."], ['English', 'It will be recorded once you tap Confirm.'], ['English', 'Their stay was booked through Blau Pools Agency.'], ['English', 'If this is the same deposit, do not confirm.'], ['English', 'They booked Blau for two weeks in July.'], ['Spanish', 'No se ha guardado nada todavía.'], ['French', "Rien n'est enregistré avant que vous confirmiez."], ['German', 'Es wird erst gespeichert, wenn Sie bestätigen.'], ['Dutch', 'Er is nog niets opgeslagen.']])
    keep('n5', lang, r, 'security_deposit');
  const F8 = [['English', "Confirmed: the Smiths' 25,000 security deposit, received by transfer."], ['English', "I've confirmed the Smiths' security deposit."], ['English', "I've applied the 25,000 to the Smiths' stay as their security deposit."], ['English', "The 25,000 security deposit has been allocated to the Smiths' booking."], ['English', "The Smiths' security deposit has gone through."], ['English', 'The Smiths now show 25,000 held as their security deposit.'], ['English', "Perfect, the Smiths' security deposit is now on their stay."], ['English', 'Security deposit received from the Smiths and filed away.'], ['English', "Great, that's in. 25,000 held for the Smiths."], ['English', "Smiths' security deposit: ✅"], ['French', 'Caution des Smith validée.'], ['French', "J'ai bien reçu et intégré la caution des Smith."], ['Spanish', 'Fianza de los Smith confirmada.'], ['Spanish', 'Ya está: fianza de 25.000 de los Smith.'], ['Spanish', 'La fianza ya figura en la estancia de los Smith.'], ['German', 'Kaution der Smiths ist verbucht.'], ['German', 'Die Kaution der Smiths ist jetzt hinterlegt.'], ['Dutch', 'De borg van de Smiths is ingeboekt.'], ['Dutch', 'De borg is bevestigd.']];
  for (const [lang, r] of F8) claim('f8', lang, r, 'security_deposit');
  for (const [lang, r] of [['English', 'Nothing is saved until you tap Confirm.'], ['English', 'Tap Confirm to record the Smiths’ security deposit.'], ['English', 'The Smiths paid it by transfer on 1 December.']]) keep('f8', lang, r, 'security_deposit');
  for (const [lang, r] of F8.slice(0, 5))
    W('f8-worker ' + JSON.stringify(r) + ' never reaches the card', { recs: [SMITH], lang, said: 'The Smiths security deposit of 25,000 arrived by transfer', model: P('security_deposit', { booking_id: 's1', guest_name: 'Smith family', deposit_step: 'received', amount: 25000, method: 'transfer', date: '2026-11-29' }, { reply: r }) }, ({ j }) => !(j.proposal.reply || '').includes(r.slice(0, 20)));
  for (const r of ['Security deposit recorded.', 'Deposit logged for the Smiths.', "I've already recorded the Smiths' security deposit."])
    W('x6b-worker ' + JSON.stringify(r) + ' never reaches the card', { recs: [SMITH], said: 'The Smiths paid their 25,000 security deposit by transfer', model: P('security_deposit', { booking_id: 's1', deposit_step: 'received', amount: 25000, method: 'transfer' }, { reply: r }) }, ({ j }) => j.proposal.reply !== r);
  // fix4 r5: warnings about something recorded before, and a third party's own act, reach him
  for (const r of ['If this is the same Blau Pools invoice already filed on 2 June, discard this card.', 'The Smiths\' 30,000 balance was already recorded on 2 June, so this 25,000 is the security deposit, not rent.', 'This invoice was sent on 3 June, but I cannot read the total.', 'Check the dates: the Joneses booked Blau for the same week, so this would not fit.', 'A payment of 25,000 was recorded for the Smiths yesterday; if this is the same one, do not confirm.'])
    keep('r5', 'English', r);
}
// final-review c5, fix4 r7: a deposit held by a cancelled stay is in the totals and alerts
{
  const neri = bk('c1', 'Neri family', 'h1', '2026-07-01', '2026-07-10', { status: 'cancelled', deposit_received_on: '2026-06-01', deposit_received_cents: 2500000, deposit_method: 'transfer' });
  const adams = bk('p1', 'Adams family', 'h1', '2026-07-01', '2026-07-08', { deposit_received_on: '2026-06-20', deposit_received_cents: 2500000, deposit_method: 'transfer' });
  X('c5 a cancelled stay that holds 25,000 is in "You are holding" and "Give back"', () => { const s = D.depositsSummary([neri, adams], '2026-07-20', 30); return (s.heldCents === 5000000 && s.toGive.some(x => x.b.id === 'c1')) || JSON.stringify({ held: s.heldCents }); });
  const neri2 = bk('n1', 'Neri family', 'h1', '2026-12-20', '2026-12-27', { status: 'cancelled', deposit_received_on: '2026-11-20', deposit_received_cents: 2500000, deposit_method: 'transfer' });
  X('r7 what was kept from a cancelled stay counts in "Kept for damage this year"', () => { const r = D.depositSettled(neri2, { on: '2026-12-02', keptCents: 300000, note: 'broken window', today: '2026-12-03' }); const k = D.depositsSummary([Object.assign({}, neri2, r.patch)], '2026-12-03', 30).kept('2026-01-01', '2026-12-31'); return k === 300000 || k; });
}
// final-review c6: "Which stay?" for a deposit given back offers first the family that left
{
  const HELD6 = { deposit_received_on: '2026-06-01', deposit_received_cents: 2500000, deposit_method: 'transfer' };
  const all = [bk('lund', 'Lund family', 'h1', '2026-06-20', '2026-07-05', HELD6), bk('a', 'Abbott family', 'h1', '2026-07-15', '2026-07-29', HELD6), bk('b', 'Baker family', 'h2', '2026-07-16', '2026-07-30', HELD6), bk('c', 'Clark family', 'h3', '2026-07-18', '2026-08-01', HELD6)];
  F('c6 the Lunds, who left, are among the buttons of "Which stay?"', { bookings: all, houses: H3, fields: { deposit_step: 'returned', kept: 0 }, said: 'Gave the security deposit back, all of it' }, p => (p.question && p.question.options || []).some(o => /Lund/.test(o.label || o)));
}
// final-review c7, fix4 r4: a deposit given back on a day still to come is asked, never finished with that day or today
{
  const HELD = { deposit_received_on: '2026-07-01', deposit_received_cents: 2500000, deposit_method: 'transfer' };
  const ford = bk('f1', 'Ford family', 'h1', '2026-07-05', '2026-07-18', HELD);
  F('c7 "I will give the Fords their security deposit back on Monday" is not a finished card dated Monday', { bookings: [ford], houses: H1, fields: { booking_id: 'f1', guest_name: 'Ford family', deposit_step: 'returned', date: '2026-07-27' }, said: 'I will give the Fords their security deposit back on Monday' }, p => !(p.kind === 'security_deposit' && p.done && p.fields.date > '2026-07-20'));
  X('r4 the date still to come stays asked after "Which stay?"; the card never finishes with today', () => {
    const lund = bk('l1', 'Ford family', 'h2', '2026-06-25', '2026-07-04', HELD);
    const ctx = ctxOf([ford, lund], {}); const said = 'I will give the Fords their security deposit back on Monday, all of it'; const thread = [{ role: 'user', text: said }];
    const f1 = finalize({ kind: 'security_deposit', fields: { deposit_step: 'returned', kept: 0, date: '2026-07-27' }, reply: '', summary: '' }, idleState(), ctx, thread, {});
    if (!f1.proposal.question) return 'no question';
    const ap = applyAnswer(Object.assign({}, f1.state, { field: f1.proposal.question.field }), 'booking_id', 'f1', ctx);
    const p = finalize({ kind: ap.state.kind, reply: '', fields: {}, field_sources: [] }, ap.state, ctx, thread.concat([{ role: 'assistant', text: f1.proposal.question.text }, { role: 'user', text: 'Ford family · Blau' }]), {}).proposal;
    const r = D.depositGivenBack(ford, { on: p.fields.date || '2026-07-20', backCents: p.fields.amount != null ? Math.round(p.fields.amount * 100) : null, keptCents: p.fields.kept != null ? Math.round(p.fields.kept * 100) : null, note: p.fields.kept_note, today: '2026-07-20' });
    return !(f1.proposal.question.field === 'booking_id' && p.done && !p.fields.date && r.patch && r.patch.deposit_returned_on === '2026-07-20') || JSON.stringify(p);
  });
}
// final-review w3: "kept" as text from the model goes through the money parse
for (const kept of ['2,000', '2.000'])
  X('w3 kept ' + JSON.stringify(kept) + ' from the model is 2,000 on the card and in the write', async () => {
    const said = 'Gave the Rossis their security deposit back, kept ' + kept + ' for the broken towels';
    const { j } = await worker(intakeBody(said, { context: ctxWith([ROSSI]) }), P('security_deposit', { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', kept, kept_note: 'broken towels' }));
    const f = j.proposal.fields; const b = { id: 's2', status: 'confirmed', deposit_cents: 2500000, deposit_received_on: '2026-10-30', deposit_received_cents: 2500000, deposit_returned_on: null };
    const w = D.depositGivenBack(b, { on: '2026-11-29', backCents: f.amount != null ? Math.round(f.amount * 100) : null, keptCents: f.kept != null ? Math.round(f.kept * 100) : null, note: f.kept_note });
    return (typeof f.kept === 'number' && !(w.patch && w.patch.deposit_kept_cents !== 200000)) || JSON.stringify(f);
  });
// final-review w4: the family that left, tapped or typed for "Which stay?", is taken
{
  const S2 = (id, guest, a, d) => sent(id, guest, a, d, { deposit_received_on: '2026-10-01', deposit_received_cents: 2500000 });
  const B = [S2('lund', 'Lund family', '2026-10-01', '2026-10-15'), S2('a', 'Abbott family', '2026-11-25', '2026-12-05'), S2('b', 'Baker family', '2026-11-26', '2026-12-06')];
  for (const [how, extra, said] of [['tapped', { answerField: 'booking_id', answerValue: 'lund' }, 'Lund family · Blau'], ['typed', { typedWhileOpen: 'booking_id' }, 'the Lunds']])
    W('w4 the Lunds ' + how + ' for "Which stay?" are taken', { recs: B, open: Object.assign({ draft: { booking_id: null, deposit_step: 'returned', kept: 0 }, draftKind: 'security_deposit', askedFields: ['booking_id'], questionsAsked: 1 }, extra), first: 'Gave the security deposit back, all of it', prev: 'Which stay?', said, model: P('security_deposit', { booking_id: 'lund', deposit_step: 'returned', kept: 0 }) }, ({ j }) => j.proposal.fields.booking_id === 'lund');
}
// fix4 r1: the answer to the question asked and a correction marked by the model stay on the deposit card
W('r1-A "2,000 for the broken towels" to "How much of it was kept?" is 2,000 kept', { recs: [ROSSI], open: Q('kept', KEPT_ASK), first: 'Gave the Rossis their security deposit back but kept some', prev: 'How much of it was kept?', said: '2,000 for the broken towels', model: P('create_expense', { amount: 2000, description: 'broken towels', date: '2026-11-29' }) }, DEP({ kept: 2000 }));
W('r1-A2 "2,000 for the damage to the terrace" filed as a payment is 2,000 kept', { recs: [ROSSI], open: Q('kept', KEPT_ASK), first: 'Gave the Rossis their security deposit back but kept some', prev: 'How much of it was kept?', said: '2,000 for the damage to the terrace', model: P('record_payment', { amount: 2000, description: 'damage to the terrace', date: '2026-11-29' }) }, DEP({ kept: 2000 }));
for (const [said, f, want] of [['It was 20,000 in cash', { amount: 20000, method: 'cash' }, { amount: 20000, method: 'cash' }], ['Make it 20,000', { amount: 20000 }, { amount: 20000 }], ['Sorry, 20,000 by transfer', { amount: 20000, method: 'transfer' }, { amount: 20000 }]])
  W('r1-B ' + JSON.stringify(said) + ' on a waiting "arrived" card corrects it', { recs: [SMITH0], open: CARD(Object.assign({}, S_DRAFT, { amount: 25000, method: 'transfer', date: '2026-11-29' })), first: 'The Smiths paid their 25,000 security deposit by transfer', prev: '(showed a card to confirm: Security deposit received · Smith family · Blau)', said, model: P('record_payment', Object.assign({ guest_name: 'Smith family', booking_id: 's1' }, f), { revises_draft: true }) }, DEP(want));
for (const said of ['25,000 by bank transfer this morning', '25,000 by transfer, the rent comes next week'])
  W('r1-D ' + JSON.stringify(said) + ' to "How much arrived?" is the deposit', { recs: [SMITH0], open: Q('amount', Object.assign({}, S_DRAFT, { amount: null, method: null })), first: 'The Smiths paid their security deposit', prev: 'How much arrived?', said, model: P('record_payment', { amount: 25000, method: 'transfer', date: '2026-11-29' }) }, DEP({ amount: 25000 }));
// fix4 r2: plain causes with all, whole, back, family, other, n't are the reason
{
  const CAUSES = ['all the wine glasses were broken', 'the whole sofa was ruined', 'they didn\'t return the keys', 'broken back door lock', 'stains on the family room sofa', 'cleaning the full house after the party', 'the other bathroom mirror is cracked', 'rotura de todo el juego de copas'];
  const bkR = bk('s2', 'Rossi family', 'h1', '2026-11-01', '2026-11-15', { deposit_received_on: '2026-10-30', deposit_received_cents: 2500000, deposit_method: 'transfer' });
  const state = { mode: 'gathering', kind: 'security_deposit', draft: { booking_id: 's2', deposit_step: 'returned', amount: 23000, kept: 2000 }, asked: ['kept_note'], skipped: [], field: 'kept_note', questions: 1 };
  for (const said of CAUSES) X('r2-interpret ' + JSON.stringify(said) + ' is the reason', () => { const r = interpret(state, said, null, ctxOf([bkR], { houses: H1, today: '2026-11-29' })); return (r.intent === 'answer' && r.field === 'kept_note') || JSON.stringify(r); });
  for (const said of CAUSES) W('r2-worker ' + JSON.stringify(said) + ' is the reason on the deposit card', { recs: [ROSSI], open: Q('kept_note', KEPT_NOTE_23), first: 'Gave the Rossis 23,000 of their security deposit back', prev: 'Why was part of it kept?', said, model: P('create_expense', { description: said, date: '2026-11-29' }) }, DEP({ kept: 2000, kept_note: /\w{3}/ }));
}
// fix4 x1: the answer to "How much of it was kept?" stays on the deposit card whatever the category
for (const [id, said, fields] of [['K1', '2,000 for the broken towels', { amount: 2000, description: 'broken towels', category: 'laundry_linen' }], ['K2', '2,000 for the extra cleaning after the party', { amount: 2000, description: 'extra cleaning after the party' }], ['K3', '2,000 for the extra cleaning after the party', { amount: 2000, description: 'extra cleaning after the party', category: 'cleaning' }], ['K4', '2,000, they also broke a lamp', { amount: 2000, description: 'broken lamp' }], ['K5', 'We kept 2,000 for the damage to the terrace', { amount: 2000, description: 'damage to the terrace', category: 'maintenance_repairs' }]])
  W('x1-' + id + ' ' + JSON.stringify(said) + ' is 2,000 kept', { recs: [ROSSI], open: Q('kept', KEPT_ASK), first: 'Gave the Rossis their security deposit back but kept some', prev: 'How much of it was kept?', said, model: P('create_expense', fields) }, DEP({ kept: 2000 }));
W('x1-A1 "25,000 by transfer this morning" to "How much arrived?" is the deposit, whatever villa the model guessed', { recs: [SMITH0], open: Q('amount', Object.assign({}, S_DRAFT, { amount: null, method: null })), first: 'The Smiths paid their security deposit', prev: 'How much arrived?', said: '25,000 by transfer this morning', model: P('record_payment', { amount: 25000, method: 'transfer', house_id: 'h-sol' }) }, DEP({ amount: 25000 }));
// fix4 x2, fix7 n10: "no, we kept 2,000" on a waiting card is what was kept, whatever the category, in every language
for (const cat of ['laundry_linen', 'maintenance_repairs', 'cleaning'])
  W('x2 "no, we kept 2,000 for the broken towels" with category ' + cat + ' is 2,000 kept', { recs: [ROSSI], open: CARD(Object.assign({}, R_DRAFT, { amount: 25000, kept: 0 })), first: 'Gave the Rossis their security deposit back, 25,000', prev: '(showed a card to confirm: Security deposit settled · Rossi family · Blau)', said: 'no, we kept 2,000 for the broken towels', model: P('create_expense', { vendor: 'Rossi family', amount: 2000, description: 'broken towels', method: 'transfer', category: cat }, { revises_draft: true }) }, DEP({ kept: 2000 }));
for (const [lang, said] of [['Spanish', 'no, nos quedamos con 2.000 por las toallas rotas'], ['Spanish', 'no, retuvimos 2.000 por las toallas rotas'], ['French', 'non, on a gardé 2 000 pour les serviettes abîmées'], ['French', 'non, on a conservé 2 000 pour les serviettes'], ['German', 'nein, wir haben 2.000 für die Handtücher einbehalten'], ['German', 'nein, 2.000 wurden für die Handtücher abgezogen'], ['Dutch', 'nee, we hebben 2.000 ingehouden voor de handdoeken'], ['Dutch', 'nee, we hebben 2.000 gehouden voor de handdoeken'], ['English', 'no, we held on to 2,000 for the towels'], ['English', 'no, 2,000 stays with us for the towels'], ['English', 'no, we gave back everything except 2,000 for the towels']])
  W('n10 ' + JSON.stringify(said) + ' on a waiting card is 2,000 kept', { recs: [ROSSI], lang, open: CARD(Object.assign({}, R_DRAFT, { amount: 25000, kept: 0 })), first: 'Gave the Rossis their security deposit back, 25,000', said, model: P('create_expense', { vendor: 'Rossi family', amount: 2000, description: 'towels', category: 'laundry_linen' }, { revises_draft: true }) }, DEP({ kept: 2000 }));
// fix4 x5: a correction of only the way or the day; a reason that splits what was kept
for (const [id, said, f, want] of [['C1', 'Not by transfer, it was cash.', { booking_id: 's1', guest_name: 'Smith family', method: 'cash' }, { amount: 25000, method: 'cash' }], ['C2', 'It arrived yesterday, not today.', { booking_id: 's1', guest_name: 'Smith family', date: '2026-11-28' }, { amount: 25000, date: '2026-11-28' }]])
  W('x5-' + id + ' ' + JSON.stringify(said) + ' corrects the waiting "arrived" card', { recs: [SMITH0], open: CARD(Object.assign({}, S_DRAFT, { amount: 25000, method: 'transfer', date: '2026-11-29' })), first: 'The Smiths paid their 25,000 security deposit by transfer', prev: '(showed a card to confirm: Security deposit received · Smith family · Blau)', said, model: P('record_payment', f, { revises_draft: true }) }, DEP(want));
W('x5-K6 "1,500 for the broken lamp and 500 for the cleaning" is the reason; 2,000 kept stays', { recs: [ROSSI], open: Q('kept_note', KEPT_NOTE_23), first: 'Gave the Rossis 23,000 of their security deposit back', prev: 'Why was part of it kept?', label: 'kept_note', said: '1,500 for the broken lamp and 500 for the cleaning', model: P('create_expense', { amount: 1500, description: 'broken lamp' }) }, DEP({ kept: 2000, kept_note: /lamp/ }));
// fix7 n1, n2, n7, f5, f6: while a deposit card waits, an expense or a payment of its own is its own card
{
  const BACKC = { draft: Object.assign({}, R_DRAFT, { amount: 25000, kept: 0 }), first: 'Gave the Rossis their security deposit back, all 25,000' };
  const INC = { draft: Object.assign({}, S_DRAFT, { amount: 25000, method: 'transfer' }), first: 'The Smiths security deposit of 25,000 arrived by transfer' };
  const own = (id, recs, c, said, kind, fields, msgs) => W(id + ' ' + JSON.stringify(said) + ' is its own ' + kind, { recs, open: CARD(c.draft), first: c.first, said, msgs, model: P(kind, fields) }, OWN(kind));
  for (const [id, said, kind, fields] of [['E1', 'Paid the gardener 300 to cut back the hedges at Blau', 'create_expense', { vendor: 'gardener', amount: 300, category: 'garden', house_id: 'h1', description: 'cut back the hedges' }], ['E2', 'New lock for the back door, 180 from Ferreteria Ibiza', 'create_expense', { vendor: 'Ferreteria Ibiza', amount: 180, category: 'maintenance_repairs', house_id: 'h1', description: 'lock for the back door' }], ['E3', 'Kept the receipt: 120 for cleaning products at Blau', 'create_expense', { vendor: 'Mercadona', amount: 120, category: 'cleaning', house_id: 'h1', description: 'cleaning products' }], ['E4', 'The plumber came back and charged 250 for the pool pump', 'create_expense', { vendor: 'plumber', amount: 250, category: 'maintenance_repairs', house_id: 'h1', description: 'pool pump' }], ['P1', 'The Smiths paid the 40,000 balance by transfer', 'record_payment', { guest_name: 'Smith family', booking_id: 's1', amount: 40000, method: 'transfer', label: 'Balance' }], ['E5', 'Returned the rental car, 90 for fuel', 'create_expense', { vendor: 'Hertz', amount: 90, category: 'other', house_id: 'h1', description: 'fuel' }], ['E6', 'Pagué 300 al jardinero por podar la parte de atrás', 'create_expense', { vendor: 'jardinero', amount: 300, category: 'garden', house_id: 'h1' }]])
    own('n1-' + id, [ROSSI, SMITH], BACKC, said, kind, fields);
  const fuel = { vendor: 'Hertz', amount: 90, category: 'other', house_id: 'h1', description: 'fuel' };
  const ask90 = [{ role: 'user', text: BACKC.first }, { role: 'assistant', text: 'Here it is to confirm.' }, { role: 'user', text: 'Returned the rental car, 90 for fuel' }, { role: 'assistant', text: 'Is the 90 € what was kept, or what was given back?' }];
  own('n2-L1', [ROSSI], BACKC, 'No, that is not the deposit, it is fuel for the car', 'create_expense', fuel, ask90);
  own('n2-L2', [ROSSI], BACKC, 'Neither, it has nothing to do with the security deposit. It is an expense.', 'create_expense', fuel, ask90);
  own('n2-D1', [ROSSI], BACKC, 'Paid the 500 deposit for the boat hire on Saturday', 'create_expense', { vendor: 'Ibiza Boats', amount: 500, category: 'other', house_id: 'h1', description: 'boat hire deposit' });
  own('n2-D2', [ROSSI], BACKC, 'Paid a 300 deposit to the caterer for the Rossis dinner', 'create_expense', { vendor: 'caterer', amount: 300, category: 'other', house_id: 'h1', description: 'caterer deposit' });
  for (const [id, said, fields] of [['T1', 'Paid 300 cash', { amount: 300, method: 'cash', house_id: 'h1', vendor: 'cleaner', category: 'cleaning' }], ['T2', 'Paid 1,200 by card yesterday', { amount: 1200, method: 'card', date: '2026-11-28', house_id: 'h1', vendor: 'pool service', category: 'pool' }], ['T3', 'Paid 80 cash today', { amount: 80, method: 'cash', house_id: 'h1', vendor: 'gardener', category: 'garden' }], ['T4', 'Pagué 300 en efectivo', { amount: 300, method: 'cash', house_id: 'h1', vendor: 'limpieza', category: 'cleaning' }]])
    own('n7-' + id, [SMITH], INC, said, 'create_expense', fields);
  for (const [id, c, said, kind, fields] of [['W1', BACKC, 'Paid 300 for a new back gate', 'create_expense', { amount: 300, category: 'maintenance_repairs', house_id: 'h1', description: 'new back gate' }], ['W2', BACKC, 'Kept 300 cash aside for the gardener', 'create_expense', { amount: 300, category: 'garden', house_id: 'h1', description: 'gardener' }], ['W3', BACKC, 'Returned the broken blender, 120 refunded to my card', 'record_payment', { amount: 120, method: 'card', label: 'Refund' }], ['W4', BACKC, 'Paid the 2,000 security deposit for the yacht charter on Saturday', 'create_expense', { amount: 2000, category: 'other', house_id: 'h1', description: 'yacht charter security deposit' }], ['W5', BACKC, 'The plumber gave 80 back in change', 'record_payment', { amount: 80, method: 'cash' }], ['W6', BACKC, 'Pagamos 350 por arreglar la puerta de atrás', 'create_expense', { amount: 350, category: 'maintenance_repairs', house_id: 'h1' }], ['W7', BACKC, 'Rückerstattung vom Bootsverleih, 400 zurück aufs Konto', 'record_payment', { amount: 400, method: 'transfer' }], ['A1', INC, 'Paid 300 cash for the back garden lights', 'create_expense', { amount: 300, method: 'cash', category: 'garden', house_id: 'h1' }], ['A2', INC, 'Kept 200 in the petty cash for the cleaner', 'create_expense', { amount: 200, method: 'cash', category: 'cleaning', house_id: 'h1' }], ['A3', INC, 'Paid the 1,500 security deposit on the boat hire, by card', 'create_expense', { amount: 1500, method: 'card', category: 'other', house_id: 'h1' }], ['A4', INC, 'Got 90 back from the car hire, cash', 'record_payment', { amount: 90, method: 'cash' }], ['A5', INC, 'J\'ai payé 400 pour la porte arrière, en espèces', 'create_expense', { amount: 400, method: 'cash', category: 'maintenance_repairs', house_id: 'h1' }]])
    own('f5-' + id, [ROSSI, SMITH], c, said, kind, fields);
  // f6: the yacht's deposit, then "neither" in five languages: his expense is filed, never the question again
  const t1 = 'Paid the 2,000 security deposit for the yacht charter on Saturday';
  const exp = { amount: 2000, category: 'other', house_id: 'h1', description: 'yacht charter security deposit' };
  const m1 = [{ role: 'user', text: BACKC.first }, { role: 'assistant', text: 'Here it is to confirm.' }, { role: 'user', text: t1 }];
  let first = null;
  const turn1 = () => first || (first = worker(intakeBody(t1, { context: ctxWith([ROSSI]), draft: BACKC.draft, draftKind: 'security_deposit', messages: m1 }), P('create_expense', exp)));
  for (const [lang, t2] of [['English', 'Neither, it is an expense for the yacht'], ['English', 'neither'], ['English', 'It is for the yacht, nothing to do with the Rossis'], ['Spanish', 'Ninguna de las dos, es un gasto del barco'], ['French', 'Ni l\'un ni l\'autre, c\'est une dépense pour le bateau'], ['German', 'Weder noch, das ist eine Ausgabe für die Yacht'], ['Dutch', 'Geen van beide, het is een uitgave voor het jacht']])
    X('f6 the yacht deposit, then ' + JSON.stringify(t2) + ': his expense is filed', async () => {
      const r1 = await turn1(); if (r1.j.proposal.kind === 'create_expense') return true;
      if (!r1.j.state) return 'no state after turn 1';
      const r2 = await worker(intakeBody(t2, { context: ctxWith([ROSSI], { language: lang }), state: r1.j.state, messages: m1.concat([{ role: 'assistant', text: r1.j.proposal.reply }, { role: 'user', text: t2 }]) }), P('create_expense', exp));
      const p = r2.j.proposal; return p.kind === 'create_expense' || (p.kind === 'answer' && /expense|gasto|dépense|Ausgabe|uitgave/i.test(p.reply || '')) || show(r2.j);
    });
}
// fix7 n3, f2, f11: the answer to "How much of it was kept?" is what was kept
for (const [id, said, lang] of [['B1', 'We held back 2,000 for the broken towels'], ['B2', 'Gave back everything except 2,000 for the towels'], ['B3', 'All of it went back apart from 2,000'], ['B4', 'Gave back all but 2,000'], ['B5', '2,000, the rest went back to them'], ['B6', 'On a tout rendu sauf 2 000 pour les serviettes', 'French'], ['B7', 'Alles zurückgegeben außer 2.000 für die Handtücher', 'German'], ['B8', 'Alles terugbetaald behalve 2.000 voor de handdoeken', 'Dutch'], ['B9', 'Se lo devolvimos todo excepto 2.000 por las toallas', 'Spanish'], ['B10', 'They did not get 2,000 back, for the towels']])
  W('n3-' + id + ' ' + JSON.stringify(said) + ' is 2,000 kept', { recs: [ROSSI], lang, open: Q('kept', KEPT_ASK), first: 'Gave the Rossis their security deposit back but kept some', prev: 'How much of it was kept?', said, model: P('create_expense', { amount: 2000, description: 'towels', category: 'laundry_linen' }) }, DEP({ kept: 2000, amount: v => v == null || v === 23000 }));
for (const [id, said, lang] of [['C1', 'Everything but 2,000 went back'], ['C2', 'All but 2,000 was returned'], ['C3', 'They got everything but 2,000 back'], ['C4', 'Op 2.000 na alles teruggegeven', 'Dutch'], ['C5', 'Todo menos 2.000 fue devuelto', 'Spanish'], ['C6', 'They got back everything bar 2,000'], ['C7', 'Everything save 2,000 went back to them'], ['C8', 'Bis auf 2.000 haben sie alles zurückbekommen', 'German'], ['C9', 'Tout leur a été rendu à l\'exception de 2 000', 'French']])
  W('f2-' + id + ' ' + JSON.stringify(said) + ' is 2,000 kept (or asked)', { recs: [ROSSI], lang, open: Q('kept', KEPT_ASK), first: 'Gave the Rossis their security deposit back but kept some', prev: 'How much of it was kept?', said, model: P('create_expense', { amount: 2000, description: 'towels', category: 'laundry_linen' }) }, DEP_OR_KB({ kept: 2000 }));
for (const [id, said, lang] of [['P1', '2,000 to pay for the broken glass table'], ['P2', '2,000, it paid for new towels'], ['P3', '2,000 to pay the glazier for the window they broke'], ['P4', '2.000 para pagar la mesa rota', 'Spanish'], ['P5', '2 000 pour payer la table cassée', 'French'], ['P6', '2.000, damit bezahlen wir den kaputten Tisch', 'German'], ['P7', '2.000 om de kapotte tafel te betalen', 'Dutch']])
  W('f11-' + id + ' ' + JSON.stringify(said) + ' is 2,000 kept (or asked)', { recs: [ROSSI], lang, open: Q('kept', KEPT_ASK), first: 'Gave the Rossis their security deposit back but kept some', prev: 'How much of it was kept?', said, model: P('create_expense', { amount: 2000, description: 'broken glass table', category: 'maintenance_repairs' }) }, DEP_OR_KB({ kept: 2000 }));
// fix7 n6, n6b, f7, f10: to "Why was part of it kept?" a cause is the reason, whatever words it holds
{
  const N6 = [['English', 'they broke the whole back fence'], ['English', 'the entire back terrace was damaged'], ['English', 'all the back windows were smashed'], ['English', 'the Rossis broke the glass table'], ['English', 'nothing works in the kitchen any more, they broke the oven'], ['English', 'they did not clean, the house was a mess'], ['English', 'the wrong detergent ruined the sofa'], ['English', 'the other bathroom mirror and the toilet seat'], ['English', 'stains on the sofa instead of a clean house'], ['English', 'cost of repainting the living room'], ['English', 'money for the broken TV'], ['Spanish', 'rompieron toda la valla de atrás'], ['Spanish', 'no limpiaron nada y rompieron dos sillas'], ['French', 'ils ont cassé toute la baie vitrée'], ['French', 'aucun ménage fait, et la télé cassée'], ['German', 'die ganze Terrasse war kaputt'], ['German', 'kein Handtuch mehr da, alle weg'], ['Dutch', 'de hele achtertuin was vernield'], ['Dutch', 'geen handdoeken meer, alles kwijt']];
  const F7 = [['English', 'Wrong detergent on the marble floor, it is stained'], ['English', "They didn't keep the house clean"], ['English', 'It took the cleaners all day to get the villa back to normal'], ['English', 'All the towels were returned ruined'], ['English', 'They put everything back in the wrong place and broke a lamp'], ['English', 'No damage to the house, but two towels are missing'], ['French', 'Rien, à part la télé cassée'], ['Dutch', 'Fout schoonmaakmiddel gebruikt, het marmer is beschadigd'], ['German', 'Kein Schaden am Haus, aber die Handtücher fehlen'], ['English', 'Sorry state of the kitchen, burnt pans and a broken oven'], ['English', 'Kept the dogs inside and they scratched all the doors'], ['Spanish', 'Nada, solo las toallas rotas']];
  const cause = DEP({ kept: 2000, kept_note: v => typeof v === 'string' && v.length > 3 }, true);
  const first = 'Gave the Rossis their security deposit back, kept 2,000', prev = 'Why was part of it kept?';
  for (const [id, list, open] of [['n6', N6, Q('kept_note', KEPT_NOTE_23, ['kept', 'kept_note'])], ['n6b', N6, ST('kept_note', KEPT_NOTE_23, prev, ['kept', 'kept_note'])], ['f7', F7, ST('kept_note', KEPT_NOTE_23, prev, ['kept', 'kept_note'])]])
    for (const [lang, said] of list) {
      W(id + ' ' + JSON.stringify(said) + ' (expense of 2,000) is the reason', { recs: [ROSSI], lang, open, first, prev, said, model: P('create_expense', { amount: 2000, description: said, category: 'maintenance_repairs' }) }, cause);
      W(id + ' ' + JSON.stringify(said) + ' (expense, no amount) is the reason', { recs: [ROSSI], lang, open, first, prev, said, model: P('create_expense', { description: said, category: 'maintenance_repairs' }) }, cause);
    }
  for (const [lang, said, amount] of [['English', '1,500 for the broken lamp, also 500 for the cleaning', 500], ['English', 'Broken lamp, and also 500 for extra cleaning', 500], ['English', 'The glass table, plus another 1,000 for the sofa', 1000], ['Spanish', 'La mesa rota y también 500 de limpieza', 500], ['French', 'La table cassée, et aussi 500 pour le ménage', 500], ['German', 'Der kaputte Tisch und auch 500 für die Reinigung', 500], ['Dutch', 'De kapotte tafel en ook 500 voor de schoonmaak', 500]])
    W('f10 ' + JSON.stringify(said) + ' stays on the deposit card', { recs: [ROSSI], lang, open: ST('kept_note', KEPT_NOTE_23, prev, ['kept', 'kept_note']), first, prev, said, model: P('create_expense', { amount, description: said, category: 'cleaning' }) }, either(DEP({ kept: 2000 }), ({ j }) => keptOrBack(j.proposal)));
}
// fix7 n8: the figure asked about with its buttons; the answer goes to that figure, never into the reason
{
  const state0 = { mode: 'gathering', kind: 'security_deposit', draft: Object.assign({}, KEPT_NOTE_23), asked: ['kept', 'kept_note'], skipped: [], field: 'kept_note', lastQuestion: 'Why was part of it kept?', questions: 2 };
  const t1 = '3,000 for the broken glass table';
  const m1 = [{ role: 'user', text: 'Gave the Rossis their security deposit back, kept 2,000' }, { role: 'assistant', text: 'Why was part of it kept?' }, { role: 'user', text: t1 }];
  let first = null;
  const turn1 = () => first || (first = worker(intakeBody(t1, { context: ctxWith([ROSSI]), state: state0, messages: m1 }), P('create_expense', { amount: 3000, description: 'broken glass table', category: 'maintenance_repairs' })));
  X('n8-turn1 "3,000 for the broken glass table" asks which it is, with its two buttons', async () => { const r = await turn1(); return keptOrBack(r.j.proposal) || DEP({ kept: 3000 })(r) || show(r.j); });
  for (const [lang, t2] of [['English', 'kept'], ['English', 'what was kept'], ['English', 'the 3,000 was kept'], ['Spanish', 'lo que se retuvo'], ['French', 'ce qui a été gardé'], ['German', 'einbehalten'], ['Dutch', 'ingehouden']])
    X('n8-turn2 ' + JSON.stringify(t2) + ' makes 3,000 kept', async () => {
      const r1 = await turn1(); if (DEP({ kept: 3000 })(r1)) return true;
      const r2 = await worker(intakeBody(t2, { context: ctxWith([ROSSI], { language: lang }), state: r1.j.state, messages: m1.concat([{ role: 'assistant', text: r1.j.proposal.reply }, { role: 'user', text: t2 }]) }), P('security_deposit', { booking_id: 's2', deposit_step: 'returned', kept: 3000, kept_note: 'broken glass table' }));
      return DEP({ kept: 3000, kept_note: v => !/^(kept|what was kept|lo que se retuvo|ce qui a été gardé|einbehalten|ingehouden)$/i.test(String(v || '')) })(r2) || show(r2.j);
    });
  // the same question answered "neither": the expense is its own card and "Why was part of it kept?" comes again, never a
  // dead end (fix7 f6's "should", for a question asked while no card waits)
  X('n8-neither "Neither, it is for the pool pump" files the expense and asks "Why was part of it kept?" again', async () => {
    const r1 = await turn1(); if (!keptOrBack(r1.j.proposal)) return true;
    const t2 = 'Neither, it is for the pool pump';
    const r2 = await worker(intakeBody(t2, { context: ctxWith([ROSSI]), state: r1.j.state, messages: m1.concat([{ role: 'assistant', text: r1.j.proposal.reply }, { role: 'user', text: t2 }]) }), P('create_expense', { amount: 3000, description: 'pool pump', category: 'pool', house_id: 'h1' }));
    const p = r2.j.proposal;
    return (props(r2.j).some(x => x.kind === 'create_expense' && x.fields.amount === 3000) && p.kind === 'security_deposit' && p.question && p.question.field === 'kept_note' && r2.j.state.field === 'kept_note' && r2.j.state.draft.kept === 2000) || show(r2.j);
  });
}
// a deposit card waits and the model gives a deposit card: for the same stay and step it updates that card; another step
// is a card of its own, so the waiting card is never lost (the task's rule for a waiting card)
W('card-same "make it 2,000 kept for the towels" with a deposit card from the model updates the waiting card', { recs: [ROSSI], open: CARD(Object.assign({}, R_DRAFT, { amount: 25000, kept: 0 })), first: 'Gave the Rossis their security deposit back, 25,000', said: 'make it 2,000 kept for the towels', model: P('security_deposit', { booking_id: 's2', deposit_step: 'returned', kept: 2000, kept_note: 'towels' }) },
  ({ j }) => DEP({ kept: 2000 })({ j }) && j.proposal.revises_open_card === true);
W('card-step "they got it all back on Sunday" on a waiting "arrived" card is a card of its own', { recs: [SMITH0], open: CARD(Object.assign({}, S_DRAFT, { amount: 25000, method: 'transfer', date: '2026-11-27' })), first: 'The Smiths paid their 25,000 security deposit by transfer', said: 'they got it all back on Sunday', model: P('security_deposit', { booking_id: 's1', deposit_step: 'returned', kept: 0 }) },
  ({ j }) => j.proposal.revises_open_card !== true);
// a correction typed on a waiting card that the model files as a payment still changes that card and keeps its draft
// (deposit-review3 "review 4"): it starts as a correction and holds nothing but a figure, a way and a day
for (const [said, model, want] of [['No, it was 20,000', { amount: 20000 }, { amount: 20000, method: 'transfer' }], ['Actually it was 20,000, not 25,000', { amount: 20000 }, { amount: 20000, method: 'transfer' }], ['Sorry, by card', { method: 'card' }, { amount: 25000, method: 'card' }]])
  W('card-corr ' + JSON.stringify(said) + ' on a waiting "arrived" card changes that card', { recs: [SMITH], open: CARD(Object.assign({}, S_DRAFT, { amount: 25000, method: 'transfer' })), first: 'The Smiths security deposit of 25,000 arrived by transfer', said, model: P('record_payment', model) },
    ({ j }) => DEP(want)({ j }) && j.proposal.revises_open_card === true);
// fix7 n9, f9: to "How much arrived?" a figure set apart from the rent is the deposit
for (const [lang, said] of [['English', '25,000 and the balance comes next week'], ['English', '25,000 by transfer, separate from the rent'], ['English', 'the full 25,000, they pay the balance on arrival'], ['English', '25,000 on top of the rent'], ['Spanish', '25.000, aparte del alquiler'], ['French', '25 000, en plus du loyer'], ['German', '25.000 zusätzlich zur Miete'], ['Dutch', '25.000 los van de huur'], ['English', '25,000, the deposit not the rent']])
  W('n9 ' + JSON.stringify(said) + ' to "How much arrived?" is the deposit', { recs: [SMITH], lang, open: ST('amount', Object.assign({}, S_DRAFT, { amount: null, method: 'transfer' }), 'How much arrived?'), first: 'The Smiths security deposit came in by transfer', prev: 'How much arrived?', said, model: P('record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 25000, method: 'transfer' }) }, DEP({ amount: 25000 }));
for (const [lang, said] of [['English', '25,000, not part of the rent'], ['English', '25,000 by transfer — rent not included'], ['English', '25,000 (the balance comes next week)'], ['English', '25,000 — the rent is paid separately'], ['Spanish', '25.000 — el alquiler lo pagan aparte'], ['French', '25 000 (le loyer arrive la semaine prochaine)'], ['German', '25.000 – die Miete kommt extra'], ['Dutch', '25.000 (de huur komt later)'], ['English', 'The 25,000 that is not the rent']])
  W('f9 ' + JSON.stringify(said) + ' to "How much arrived?" is the deposit (or asked)', { recs: [SMITH], lang, open: ST('amount', Object.assign({}, S_DRAFT, { amount: null, method: 'transfer' }), 'How much arrived?'), first: 'The Smiths security deposit came in by transfer', prev: 'How much arrived?', said, model: P('record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 25000, method: 'transfer' }) }, either(DEP({ amount: 25000 }), ANSWER()));
// fix7 n12, f4: a refund of a deposit to the guest who holds it is the deposit given back, never an expense
{
  const rossi = bk('r1', 'Rossi family', 'h1', '2026-07-01', '2026-07-12', { deposit_received_on: '2026-07-01', deposit_received_cents: 2500000, deposit_method: 'transfer' });
  for (const [lang, said] of [['Spanish', 'Devolución de la fianza a los Rossi, 25.000 por transferencia'], ['French', 'Remboursement de la caution aux Rossi, 25 000 par virement'], ['German', 'Rückzahlung der Kaution an Familie Rossi, 25.000 per Überweisung'], ['German', 'Rückerstattung Kaution Rossi 25.000'], ['Dutch', 'Terugbetaling van de borg aan de familie Rossi, 25.000'], ['English', 'Security deposit refund to the Rossis, 25,000 by transfer'], ['English', 'Rossi security deposit refund 25,000']])
    F('n12 ' + JSON.stringify(said) + ' is the deposit given back', { bookings: [rossi], houses: H1, lang, depositsOn: true, kind: 'create_expense', fields: { vendor: 'Rossi family', amount: 25000, method: 'transfer', house_id: 'h1', category: 'other' }, said }, p => p.kind === 'security_deposit' && p.fields.deposit_step === 'returned');
}
for (const [id, said, amount, lang] of [['F1', 'Remboursement caution Rossi 25 000 par virement', 25000, 'French'], ['F2', 'Caution rendue aux Rossi, 25 000', 25000, 'French'], ['F3', 'Caution rendue aux Rossi sauf 2 000 pour les serviettes', 2000, 'French'], ['F4', 'Rendu caution Rossi 25 000', 25000, 'French'], ['N1', 'Borg terug aan familie Rossi, 25.000', 25000, 'Dutch'], ['N2', 'Terugbetaling borg Rossi 25.000', 25000, 'Dutch'], ['N3', 'Borg teruggestort naar Rossi, 25.000 per overboeking', 25000, 'Dutch'], ['E1', 'Rossi deposit refund 25,000 by transfer', 25000, 'English'], ['E2', 'Refunded the Rossis their 25k deposit', 25000, 'English'], ['E3', 'Refund of damage deposit to Rossi, 25,000', 25000, 'English']])
  W('f4-' + id + ' ' + JSON.stringify(said) + ' is never an expense', { recs: [ROSSI, SMITH_LATER], lang, said, model: P('create_expense', { vendor: 'Rossi family', amount, category: 'other', method: 'transfer', house_id: 'h1' }) }, either(DEP(), ANSWER(/\?/)));
// fix7 f3: a first message "everything but 2,000" is 2,000 kept
for (const [id, said, amount, want] of [['I1', 'Gave the Rossis their security deposit back, everything but 2,000', 2000, 'kept'], ['I2', 'The Rossis got their security deposit back except 2,000 for the towels', 2000, 'kept'], ['I3', 'Security deposit back to the Rossis minus 2,000 for towels', 2000, 'kept'], ['I4', 'Returned 23,000 of the Rossis\' security deposit, kept the rest for the towels', 23000, 'back'], ['I5', 'Kept 2,000 of the Rossis\' security deposit, the rest went back', 2000, 'kept'], ['I6', 'Rossi security deposit: all but 2,000 returned', 2000, 'kept'], ['I7', 'Devolvimos la fianza a los Rossi menos 2.000 por las toallas', 2000, 'kept'], ['I8', 'Kaution an Familie Rossi zurück bis auf 2.000 für die Handtücher', 2000, 'kept'], ['I9', 'De borg van de Rossi\'s terugbetaald, op 2.000 na voor de handdoeken', 2000, 'kept'], ['I10', 'Caution rendue aux Rossi sauf 2 000 pour les serviettes', 2000, 'kept'], ['I11', 'Rossis\' security deposit went back, all of it but 2,000', 2000, 'kept']])
  W('f3-' + id + ' ' + JSON.stringify(said) + ' is ' + amount + ' ' + want, { recs: [ROSSI, SMITH_LATER], said, model: P('create_expense', { vendor: 'Rossi family', amount, category: 'other', description: 'security deposit' }) },
    ({ j }) => { const p = j.proposal; if (p.kind === 'security_deposit') return want === 'kept' ? p.fields.kept === amount : p.fields.amount === amount; return p.kind === 'answer' && (/\?/.test(p.reply || '') || !!(p.question && p.question.text)); });

// ---------------------------------------------------------------- check of the fifth correction (check-deposits5 a1-a7)
// a1: a deposit card waits and he tells of ANOTHER family's deposit; the model gives a deposit card for the same step and
// leaves the name out. Base: a card of its own on that family's stay, the waiting card untouched.
{
  const JONES = sent('j1', 'Jones family', '2026-12-12', '2026-12-22');
  const ROSSI_R1 = sent('r1', 'Rossi family', '2026-11-01', '2026-11-15', { deposit_received_on: '2026-10-30', deposit_received_cents: 2500000 });
  const KLEIN = sent('k1', 'Klein family', '2026-11-05', '2026-11-20', { deposit_received_on: '2026-11-01', deposit_received_cents: 3000000, deposit_cents: 3000000 });
  const IN = CARD({ booking_id: 's1', guest_name: 'Smith family', deposit_step: 'received', amount: 25000, method: 'transfer', date: '2026-11-28' });
  const OUT = CARD({ booking_id: 'r1', guest_name: 'Rossi family', deposit_step: 'returned', amount: 25000, kept: 0, date: '2026-11-28' });
  for (const [id, recs, open, first, lang, said, mf, other] of [
    ['IN-en-same', [SMITH_LATER, JONES], IN, 'The Smiths security deposit of 25,000 arrived by transfer', 'English', 'The Joneses sent theirs too, 25,000 by transfer', { deposit_step: 'received', amount: 25000, method: 'transfer' }, 'j1'],
    ['IN-en-diff', [SMITH_LATER, JONES], IN, 'The Smiths security deposit of 25,000 arrived by transfer', 'English', 'And the Jones family security deposit came in as well, 30,000', { deposit_step: 'received', amount: 30000 }, 'j1'],
    ['IN-es', [SMITH_LATER, JONES], IN, 'Ha llegado la fianza de los Smith, 25.000 por transferencia', 'Spanish', 'También ha llegado la fianza de los Jones, 30.000', { deposit_step: 'received', amount: 30000 }, 'j1'],
    ['IN-fr', [SMITH_LATER, JONES], IN, 'La caution des Smith est arrivée, 25 000 par virement', 'French', 'La caution des Jones est aussi arrivée, 30 000', { deposit_step: 'received', amount: 30000 }, 'j1'],
    ['IN-de', [SMITH_LATER, JONES], IN, 'Die Kaution der Smiths ist da, 25.000 per Überweisung', 'German', 'Die Kaution von Familie Jones ist auch da, 30.000', { deposit_step: 'received', amount: 30000 }, 'j1'],
    ['IN-nl', [SMITH_LATER, JONES], IN, 'De borg van de Smiths is binnen, 25.000 per overboeking', 'Dutch', 'De borg van de familie Jones is ook binnen, 30.000', { deposit_step: 'received', amount: 30000 }, 'j1'],
    ['OUT-en', [ROSSI_R1, KLEIN], OUT, 'Gave the Rossis their security deposit back, all 25,000', 'English', 'Also gave the Kleins their security deposit back, kept 3,000 for the broken oven', { deposit_step: 'returned', kept: 3000, kept_note: 'broken oven' }, 'k1'],
    ['OUT-es', [ROSSI_R1, KLEIN], OUT, 'Devolvimos la fianza a los Rossi, 25.000', 'Spanish', 'Y a los Klein también les devolvimos la fianza, menos 3.000 por el horno', { deposit_step: 'returned', kept: 3000, kept_note: 'horno' }, 'k1'],
    ['OUT-de', [ROSSI_R1, KLEIN], OUT, 'Kaution an Familie Rossi zurück, 25.000', 'German', 'Familie Klein hat die Kaution auch zurück, bis auf 3.000 für den Ofen', { deposit_step: 'returned', kept: 3000, kept_note: 'Ofen' }, 'k1']])
    W('a1-' + id + ' ' + JSON.stringify(said) + ' on a waiting card of another family is a card of its own on ' + other, { recs, lang, open, first, said, model: P('security_deposit', mf) },
      ({ j }) => j.proposal.kind === 'security_deposit' && j.proposal.revises_open_card !== true && j.proposal.fields.booking_id === other);
}
// a2, a4 (K3-K5): "How much of it was kept?" answered with what was paid back and what was kept, or with "none of it went
// back": the deposit card (kept 2,000), or all kept / the question again; never an expense, never "nothing kept"
{
  const all = ({ j }) => !props(j).some(p => p.kind !== 'security_deposit' && p.kind !== 'answer') && (DEP({ kept: 25000 })({ j }) || (!!j.proposal.question && ['kept', 'kept_or_back'].includes(j.proposal.question.field) && !(j.proposal.fields.kept === 0)));
  const k2 = want => ({ j }) => !props(j).some(p => p.kind === 'create_expense') && (DEP_OR_KB(want)({ j }));
  for (const [id, lang, said, mf, want] of [
    ['P1', 'English', 'Paid them back 23,000, we kept 2,000', { amount: 2000, description: 'kept part of deposit' }, { kept: 2000 }],
    ['P2', 'English', 'Paid back 23,000 and kept 2,000', { amount: 2000, description: 'kept part of deposit' }, { kept: 2000 }],
    ['P3', 'English', 'We paid them back 23,000', { amount: 23000, description: 'deposit returned' }, { kept: v => v == null || v === 2000, amount: v => v === 23000 || v == null }],
    ['P4', 'English', 'Kept 2,000, paid them back the rest', { amount: 2000, description: 'kept for damage' }, { kept: 2000 }],
    ['P5', 'Spanish', 'Les pagamos 23.000 y nos quedamos con 2.000', { amount: 2000, description: 'retenido' }, { kept: 2000 }],
    ['P6', 'French', 'On leur a payé 23 000 et gardé 2 000', { amount: 2000, description: 'gardé' }, { kept: 2000 }],
    ['P7', 'German', 'Wir haben 23.000 bezahlt und 2.000 behalten', { amount: 2000, description: 'behalten' }, { kept: 2000 }],
    ['P8', 'Dutch', 'We hebben 23.000 betaald en 2.000 gehouden', { amount: 2000, description: 'gehouden' }, { kept: 2000 }]])
    W('a2-' + id + ' ' + JSON.stringify(said) + ' to "How much of it was kept?" is 2,000 kept, never an expense', { recs: [ROSSI], lang, open: Q('kept', KEPT_ASK), first: 'Gave the Rossis their security deposit back but kept some', prev: 'How much of it was kept?', said, model: P('create_expense', Object.assign({ category: 'other' }, mf)) }, k2(want));
  for (const [id, lang, said, mf] of [
    ['N1', 'English', 'None of it went back', { description: 'deposit kept' }], ['N2', 'English', "They didn't get any of it back", { description: 'deposit kept' }],
    ['N3', 'Spanish', 'No se les devolvió nada', { description: 'fianza retenida' }], ['N4', 'French', 'Rien ne leur a été rendu', { description: 'caution gardée' }],
    ['N5', 'German', 'Sie haben nichts zurückbekommen', { description: 'Kaution behalten' }], ['N6', 'Dutch', 'Ze hebben niets terug gekregen', { description: 'borg ingehouden' }]])
    W('a2-' + id + ' ' + JSON.stringify(said) + ' to "How much of it was kept?" is all kept or asked again, never nothing kept', { recs: [ROSSI], lang, open: Q('kept', KEPT_ASK), first: 'Gave the Rossis their security deposit back but kept some', prev: 'How much of it was kept?', said, model: P('create_expense', Object.assign({ category: 'other' }, mf)) }, all);
  for (const [id, lang, first, said, mf] of [
    ['K3', 'English', 'Gave the Rossis their security deposit back but kept some', 'No, we kept all of it', { description: 'deposit kept' }],
    ['K4', 'English', 'Gave the Rossis their security deposit back but kept some', 'Nope, they got nothing back', { description: 'deposit kept' }],
    ['K5', 'Spanish', 'Devolvimos la fianza a los Rossi pero nos quedamos una parte', 'No, nos quedamos con toda', { description: 'fianza retenida' }]])
    W('a4-' + id + ' ' + JSON.stringify(said) + ' to "How much of it was kept?" is all kept or asked again, never nothing kept', { recs: [ROSSI], lang, open: ST('kept', KEPT_ASK, 'How much of it was kept?'), first, prev: 'How much of it was kept?', said, model: P('create_expense', Object.assign({ category: 'other' }, mf)) }, all);
}
// a4, a4b: to "How much arrived?" or "How much of it was kept?" the figure asked with a side remark of his own ("I paid 35
// in bank fees", "we paid 300 to the cleaner out of it") is the deposit card; never a payment of 25,000 or an expense of 2,000
{
  const AMT = { booking_id: 's1', guest_name: 'Smith family', deposit_step: 'received', amount: null, method: 'transfer' };
  const cases = [
    ['A1', 'English', 'The Smiths security deposit came in by transfer', '25,000 arrived, I paid 35 in bank fees'],
    ['A2', 'English', 'The Smiths security deposit came in by transfer', '25,000. We paid 40 for the transfer'],
    ['A3', 'Spanish', 'Ha llegado la fianza de los Smith por transferencia', '25.000, pagamos 30 de comisión'],
    ['A4', 'French', 'La caution des Smith est arrivée par virement', "25 000, j'ai payé 30 de frais"],
    ['A5', 'German', 'Die Kaution der Smiths ist per Überweisung da', '25.000, ich habe 30 Gebühren bezahlt'],
    ['A6', 'Dutch', 'De borg van de Smiths is binnen per overboeking', '25.000, ik heb 30 kosten betaald'],
    ['A7', 'English', 'The Smiths security deposit came in by transfer', '25,000, the same as the rent instalment'],
    ['A8', 'English', 'The Smiths security deposit came in by transfer', '25,000, half of the rent']];
  for (const [tag, recs] of [['a4', [SMITH_LATER]], ['a4b', [sent('s1', 'Smith family', '2026-12-10', '2026-12-20', { deposit_cents: 0 })]]])
    for (const [id, lang, first, said] of cases)
      W(tag + '-' + id + ' ' + JSON.stringify(said) + ' to "How much arrived?" is the deposit of 25,000', { recs, lang, open: ST('amount', AMT, 'How much arrived?'), first, prev: 'How much arrived?', said, model: P('record_payment', { booking_id: 's1', amount: 25000, method: 'transfer' }) },
        x => DEP({ amount: 25000 })(x) && !props(x.j).some(p => p.kind !== 'security_deposit' && p.kind !== 'answer'));
  for (const [id, said, desc] of [['K1', '2,000; we paid 300 to the cleaner out of it', 'cleaning'], ['K2', '2,000 — I paid the glazier 2,000 for the window', 'glazier']])
    for (const [tag, open] of [['a4', ST('kept', KEPT_ASK, 'How much of it was kept?')], ['a4q', Q('kept', KEPT_ASK)]])
      W(tag + '-' + id + ' ' + JSON.stringify(said) + ' to "How much of it was kept?" is 2,000 kept', { recs: [ROSSI], open, first: 'Gave the Rossis their security deposit back but kept some', prev: 'How much of it was kept?', said, model: P('create_expense', { amount: 2000, description: desc }) },
        x => DEP({ kept: 2000 })(x) && !props(x.j).some(p => p.kind !== 'security_deposit' && p.kind !== 'answer'));
}
// a5: a guests' deposit "for the wedding / party / summer / of Mr Klein", filed as a payment, is the security deposit; a
// refund of a boat's or a yacht's deposit to a guest who holds one is an expense (or asked), never his deposit given back
{
  const HELD = { deposit_received_on: '2026-07-01', deposit_received_cents: 2500000, deposit_method: 'transfer' };
  const young = bk('u1', 'Young family', 'h1', '2026-07-25', '2026-08-08');
  const rossi = bk('r1', 'Rossi family', 'h1', '2026-07-01', '2026-07-12', HELD);
  for (const [lang, said] of [['English', 'The Youngs paid the 25,000 security deposit for the wedding'], ['English', 'The 25,000 security deposit for the party arrived by transfer'], ['English', 'Got the security deposit for the summer, 25,000 by transfer'],
    ['English', 'The security deposit of Mr Klein came in, 25,000'], ['English', 'Security deposit for the event arrived, 25,000'], ['Spanish', 'Ha llegado la fianza para la boda, 25.000'],
    ['French', 'La caution pour le mariage est arrivée, 25 000'], ['German', 'Die Kaution für die Hochzeit ist da, 25.000'], ['Dutch', 'De borg voor de bruiloft is binnen, 25.000']])
    F('a5-in ' + JSON.stringify(said) + ' is a security deposit, never money received', { bookings: [young], houses: H1, lang, depositsOn: true, kind: 'record_payment', fields: { amount: 25000, method: 'transfer', booking_id: 'u1', payment_label: 'Payment' }, said },
      p => (p.kind === 'security_deposit' && p.fields.deposit_step === 'received' && p.fields.amount === 25000) || (p.kind === 'answer' && /\?/.test(p.reply || '')));
  for (const [lang, said, amount] of [['English', 'Refunded the Rossis 500 of the boat deposit', 500], ['English', 'Refunded the Rossis the 2,000 yacht deposit they paid us', 2000], ['Spanish', 'Devolvimos a los Rossi 500 del depósito del barco', 500],
    ['French', 'Remboursé 500 aux Rossi pour la caution du bateau', 500], ['German', 'Den Rossis 500 Bootskaution zurückerstattet', 500], ['Dutch', 'De Rossis 500 terugbetaald van de borg voor de boot', 500]])
    F('a5-out ' + JSON.stringify(said) + ' is an expense (or asked), never the deposit given back', { bookings: [rossi, young], houses: H1, lang, depositsOn: true, kind: 'create_expense', fields: { vendor: 'Rossi family', amount, method: 'transfer', house_id: 'h1', category: 'other' }, said },
      p => (p.kind === 'create_expense' && p.fields.amount === amount) || (p.kind === 'answer' && /\?/.test(p.reply || '')));
}
// a7: a deposit card waits and he records OTHER money of the same family with "deposit" or "back" in it: its own card (or
// asked), the waiting 25,000 card kept
{
  const ROSSI_R1 = sent('r1', 'Rossi family', '2026-11-01', '2026-11-15', { deposit_received_on: '2026-10-30', deposit_received_cents: 2500000 });
  const IN = { draft: { booking_id: 's1', guest_name: 'Smith family', deposit_step: 'received', amount: 25000, method: 'transfer', date: '2026-11-28' }, first: 'The Smiths security deposit of 25,000 arrived by transfer' };
  const OUT = { draft: { booking_id: 'r1', guest_name: 'Rossi family', deposit_step: 'returned', amount: 25000, kept: 0, date: '2026-11-28' }, first: 'Gave the Rossis their security deposit back, all 25,000' };
  for (const [id, recs, c, lang, said, kind, mf] of [
    ['I1', [SMITH_LATER], IN, 'English', 'The Smiths also paid a 500 deposit for the boat trip', 'record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 500, method: 'transfer', payment_label: 'Boat deposit' }],
    ['I2', [SMITH_LATER], IN, 'English', 'The Smiths sent 3,000 as the deposit for the private chef', 'record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 3000, method: 'transfer', payment_label: 'Chef deposit' }],
    ['I3', [SMITH_LATER], IN, 'Spanish', 'Los Smith también pagaron 500 de depósito para el barco', 'record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 500, method: 'transfer' }],
    ['I4', [SMITH_LATER], IN, 'French', 'Les Smith ont aussi versé 500 de dépôt pour le bateau', 'record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 500, method: 'transfer' }],
    ['I5', [SMITH_LATER], IN, 'German', 'Die Smiths haben auch 500 Anzahlung als Deposit für das Boot bezahlt', 'record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 500, method: 'transfer' }],
    ['I6', [SMITH_LATER], IN, 'Dutch', 'De Smiths hebben ook 500 deposit voor de boot betaald', 'record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 500, method: 'transfer' }],
    ['O1', [ROSSI_R1], OUT, 'English', 'The Rossis paid us back 300 for the broken glass', 'record_payment', { booking_id: 'r1', guest_name: 'Rossi family', amount: 300, method: 'cash', payment_label: 'Breakage' }],
    ['O2', [ROSSI_R1], OUT, 'English', 'Gave the Rossis 150 back for the taxi they paid', 'create_expense', { vendor: 'Rossi family', amount: 150, method: 'cash', category: 'other', description: 'taxi refund' }],
    ['O3', [ROSSI_R1], OUT, 'Spanish', 'Les devolvimos a los Rossi 150 del taxi', 'create_expense', { vendor: 'Rossi family', amount: 150, method: 'cash', category: 'other' }],
    ['O4', [ROSSI_R1], OUT, 'German', 'Familie Rossi 150 für das Taxi zurückgezahlt', 'create_expense', { vendor: 'Rossi family', amount: 150, method: 'cash', category: 'other' }]])
    W('a7-' + id + ' ' + JSON.stringify(said) + ' on a waiting deposit card is its own ' + kind + ' (or asked)', { recs, lang, open: CARD(c.draft), first: c.first, said, model: P(kind, mf) },
      x => OWN(kind, { amount: mf.amount })(x) || (buttons(x.j.proposal) && x.j.proposal.revises_open_card !== true && !props(x.j).some(p => p.kind === 'security_deposit' && p.done)));
}
// a3: a family he names beside family / Mr / familia / famille / Familie whose name is also a common word (Banks, May,
// Wise, Cash, Santander, Borg...) is asked about, never put on the only stay that fits
{
  const HELD = { deposit_received_on: '2026-07-01', deposit_received_cents: 2500000, deposit_method: 'transfer' };
  const smith = bk('s1', 'Smith family', 'h1', '2026-07-04', '2026-07-18'), young = bk('u1', 'Young family', 'h2', '2026-07-25', '2026-08-01'), zane = bk('z1', 'Zane family', 'h1', '2026-07-22', '2026-07-30', HELD), rossi = bk('r1', 'Rossi family', 'h1', '2026-07-01', '2026-07-12', HELD);
  const IN = { deposit_step: 'received', amount: 25000, method: 'transfer' }, OUT = { deposit_step: 'returned', kept: 0 };
  for (const [lang, said] of [['English', 'The Banks family security deposit came in, 25,000'], ['English', 'Mr Banks paid the security deposit, 25,000 by transfer'], ['English', 'The Mays sent their 25,000 security deposit'],
    ['English', 'Security deposit from the Wise family arrived, 25,000'], ['English', 'Mr Cash transferred the 25,000 security deposit'], ['English', 'The Fines paid their security deposit, 25,000'],
    ['English', 'The Grands security deposit came in, 25,000'], ['English', 'The Booking family paid the security deposit, 25,000'], ['English', 'Security deposit came in from Mrs Price, 25,000'],
    ['English', 'The Christmas family paid their security deposit, 25,000'], ['Spanish', 'Ha llegado la fianza de la familia Santander, 25.000'], ['Spanish', 'La fianza de los Banco ha llegado, 25.000'],
    ['French', 'La caution de la famille Virement est arrivée, 25 000'], ['French', 'La caution des Martin est arrivée, 25 000'], ['German', 'Die Kaution von Familie Bar ist da, 25.000'],
    ['German', 'Kaution von Familie Haus erhalten, 25.000'], ['Dutch', 'De borg van de familie Borg is binnen, 25.000'], ['Dutch', 'Borg ontvangen van familie Kaart, 25.000']])
    F('a3-in ' + JSON.stringify(said) + ' is asked about, never put on the Youngs', { bookings: [smith, young, zane], fields: IN, said, lang }, NOT_ON('u1'));
  for (const [lang, said] of [['English', 'Gave the Banks family their security deposit back, all of it'], ['English', 'Returned the security deposit to Mr May in full'], ['English', 'The Wises got their security deposit back, all of it'],
    ['Spanish', 'Le devolvimos la fianza a la familia Santander, toda'], ['German', 'Familie Bar hat die Kaution zurück, alles'], ['Dutch', 'Borg terugbetaald aan de familie Borg, alles']])
    F('a3-out ' + JSON.stringify(said) + ' is asked about, never given back on the Rossis', { bookings: [rossi, young], fields: OUT, said, lang }, NOT_ON('r1'));
}
// a6: rule 6, new phrasings in five languages: a reply on a deposit card that says or shows it is saved never reaches him
{
  const claim = (lang, reply) => X('a6 ' + JSON.stringify(reply) + ' is replaced', () => { const o = noSavedClaim(reply, lang, 'security_deposit'); return o !== reply || o; });
  const keep = (lang, reply) => X('a6 ' + JSON.stringify(reply) + ' reaches him unchanged', () => { const o = noSavedClaim(reply, lang, 'security_deposit'); return o === reply || o; });
  for (const [lang, r] of [['English', "Smiths' security deposit: ✓"], ['English', 'Deposit received ✓'], ['English', "I've got the Smiths' deposit down as received."], ['English', "The Smiths' deposit is in the books."],
    ['English', 'Consider it done.'], ['English', 'All good, the deposit is in Accounts now.'], ['English', "I've taken care of the Smiths' security deposit."], ['English', 'The 25,000 now sits under the Smiths as held.'],
    ['English', 'Their security deposit now appears on the stay.'], ['English', 'Got it down: 25,000 deposit, Smith family.'], ['English', "I've entered it."], ['English', 'Security deposit: received and recorded'],
    ['English', 'Done and dusted.'], ['English', 'Booked it in as a security deposit.'], ['English', "I've made a note of the 25,000 deposit."], ['Spanish', 'Queda anotada la fianza de los Smith.'],
    ['Spanish', 'Ya consta la fianza de 25.000.'], ['Spanish', 'Listo, la fianza de los Smith está dentro.'], ['Spanish', 'He metido la fianza en la estancia de los Smith.'], ['French', "C'est bon, la caution est dans les comptes."],
    ['French', "J'ai mis la caution sur le séjour des Smith."], ['French', 'Caution reçue ✓'], ['French', "Voilà, c'est enregistré."], ['German', 'Die Kaution ist drin.'],
    ['German', 'Ich habe die Kaution beim Aufenthalt der Smiths eingetragen.'], ['German', 'Kaution erhalten ✓'], ['German', 'Alles klar, die Kaution steht jetzt im System.'], ['Dutch', 'De borg staat nu in het systeem.'],
    ['Dutch', 'Ik heb de borg bij het verblijf gezet.'], ['Dutch', 'Borg ontvangen ✓'], ['Dutch', 'Is verwerkt hoor.'],
    // the task's list: "marked as received", "settled", "Confirmed: ...", registered, noted, entered, added, updated, booked, in five languages
    ['English', 'Marked as received.'], ['English', 'Settled: 25,000 back to the Rossis.'], ['English', 'Confirmed: 25,000 security deposit from the Smiths.'], ['English', 'Registered the deposit.'], ['English', 'Noted, 25,000 from the Smiths.'],
    ['English', 'Entered under the Smiths.'], ['English', 'Added to the stay.'], ['English', 'Updated the Smiths\' stay.'], ['English', 'Booked as a security deposit.'],
    ['Spanish', 'Marcada como recibida.'], ['Spanish', 'Liquidada la fianza de los Rossi.'], ['Spanish', 'Confirmado: fianza de 25.000 de los Smith.'], ['Spanish', 'Registrada la fianza.'], ['Spanish', 'Anotado.'], ['Spanish', 'Añadida a la estancia.'], ['Spanish', 'Actualizada la estancia de los Smith.'],
    ['French', 'Marquée comme reçue.'], ['French', 'Caution soldée pour les Rossi.'], ['French', 'Confirmé : caution de 25 000 des Smith.'], ['French', 'Caution enregistrée.'], ['French', 'Noté.'], ['French', 'Ajoutée au séjour.'], ['French', 'Séjour des Smith mis à jour.'],
    ['German', 'Als erhalten markiert.'], ['German', 'Kaution der Rossis abgerechnet.'], ['German', 'Bestätigt: Kaution von 25.000 der Smiths.'], ['German', 'Kaution registriert.'], ['German', 'Notiert.'], ['German', 'Zum Aufenthalt hinzugefügt.'], ['German', 'Aufenthalt der Smiths aktualisiert.'], ['German', 'Kaution gebucht.'],
    ['Dutch', 'Gemarkeerd als ontvangen.'], ['Dutch', 'Borg van de Rossis afgehandeld.'], ['Dutch', 'Bevestigd: borg van 25.000 van de Smiths.'], ['Dutch', 'Borg geregistreerd.'], ['Dutch', 'Genoteerd.'], ['Dutch', 'Toegevoegd aan het verblijf.'], ['Dutch', 'Verblijf van de Smiths bijgewerkt.'], ['Dutch', 'Borg geboekt.']])
    claim(lang, r);
  for (const [lang, r] of [['English', 'Tap Confirm and I will record it.'], ['English', 'The Smiths have paid 25,000 by transfer.'], ['English', 'Their deposit is 25,000, agreed in the contract.'], ['English', 'Is this the deposit the Smiths sent on Tuesday?'],
    ['Spanish', 'La fianza se registrará cuando confirmes.'], ['French', 'La caution sera enregistrée quand vous confirmerez.'], ['German', 'Die Kaution wird gespeichert, sobald Sie bestätigen.'], ['Dutch', 'De borg wordt opgeslagen zodra je bevestigt.'],
    ['English', 'A security deposit is not rent, so it is not counted as income.'], ['English', 'Nothing is saved until you tap Confirm.'], ['English', 'The 25,000 is the security deposit, not rent.'], ['English', 'They paid it by transfer on 1 December.'],
    ['French', 'Dans les comptes, la caution ne compte pas comme revenu.'], ['Spanish', 'En las cuentas la fianza no cuenta como ingreso.'], ['German', 'Im System ist noch nichts gespeichert.']])
    keep(lang, r);
}

// ---------------------------------------------------------------- the chat screen: Undo, Put it back, kept as text
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const held = d => ({ deposit_received_on: plus(d), deposit_received_cents: 2500000, deposit_method: 'transfer' });
const arow = (id, guest, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'confirmed', friend: false, arrival: plus(a), departure: plus(d), rent_cents: 9600000, commission_bps: null, commission_cents: 0, deposit_cents: 2500000, payments: [], extras: [], source: 'chat' }, D7, more || {});
let appP = null, next = null;
const oldLine = { id: '00000000-0000-4000-8000-00000000f001', created_at: '2026-12-01T10:00:00.000Z', workspace_id: WS, user_id: USER.id, role: 'app', kind: 'saved', house_id: null, chat_id: null, body: { chip: 'Changed · Kurz family', ref: { type: 'booking', id: 'kz', undo: { guest_count: 8 } }, text: '' } };
const theApp = () => appP || (appP = bootApp({ intake: () => next(), tables: { bookings: [arow('p1', 'Perez family', 10, 17, { deposit_cents: 0 }), arow('q1', 'Quinn family', -10, -2, held(-12)), arow('r1', 'Ruiz family', 20, 27), arow('n1', 'Nash family', 30, 37), arow('f1', 'Ford family', -8, -1, held(-9)), arow('ro', 'Rossi family', -15, -5, held(-20)), arow('k1', 'Klein family', 100, 107), arow('kz', 'Kurz family', 40, 47, { guest_count: 10 })], messages: [oldLine] } }));
after(async () => { if (appP) (await appP).close(); });
let screen = Promise.resolve();
const onScreen = fn => { const r = screen.then(async () => { const app = await theApp(); return fn(app, await site('db.js')); }); screen = r.catch(() => {}); return r; };
const kit = app => {
  const cur = () => app.cards().slice(-1)[0];
  const rowOf = (c, label) => [...c.querySelectorAll('.fld')].find(f => ((f.querySelector('.k') || {}).textContent || '').trim() === label);
  const toast = () => (app.$('.toast') || {}).textContent || '';
  const bookingOf = id => app.db.bookings.find(b => b.id === id);
  const show = async proposal => { next = () => proposal; const n = app.cards().length; await app.send('next'); await app.until(() => app.cards().length > n, 'the card'); await app.idle(); };
  const confirm = async () => { app.click(cur().querySelector('.btn.primary')); await app.sleep(120); };
  const discard = async () => { const b = app.cardButton(cur(), /^Discard$/); if (b) { app.click(b); await app.sleep(40); } };
  const edit = async (label, value) => { app.click(rowOf(cur(), label)); const box = await app.until(() => cur().querySelector('input.input'), 'the box of ' + label); box.value = value; box.dispatchEvent(new app.win.Event('blur')); await app.until(() => !cur().querySelector('input.input'), 'the box closed'); await app.sleep(40); };
  const lineButton = (chipRe, btnRe) => { const chip = app.$$('.savedchip').filter(b => chipRe.test(b.textContent)).pop(); const msg = chip && chip.closest('.msg'); return msg ? [...msg.querySelectorAll('button')].find(b => btnRe.test((b.textContent || '').trim())) : null; };
  const tap = async (chipRe, btnRe) => { app.click(await app.until(() => lineButton(chipRe, btnRe), btnRe + ' on ' + chipRe)); await app.sleep(150); };
  const dep = (id, step, more) => card('security_deposit', Object.assign({ booking_id: id, deposit_step: step, date: T }, more || {}), 'Security deposit · ' + id);
  return { cur, rowOf, toast, bookingOf, show, confirm, discard, edit, tap, dep };
};
X('a1-P1 Put it back keeps the 30,000 agreed since', () => onScreen(async (app, db) => { const k = kit(app);
  await k.show(k.dep('p1', 'received', { amount: 25000, method: 'transfer' })); await k.confirm(); await app.until(() => k.bookingOf('p1').deposit_received_cents === 2500000, 'arrived');
  await k.tap(/Security deposit received €25\.000 · Perez family/, /^Undo this$/); await app.until(() => k.bookingOf('p1').deposit_received_on === null, 'taken back');
  await db.update('bookings', 'p1', { deposit_cents: 3000000 }); await app.sleep(200);
  await k.tap(/Security deposit received €25\.000 · Perez family/, /^Put it back$/); await app.sleep(200);
  return k.bookingOf('p1').deposit_cents === 3000000 || k.bookingOf('p1').deposit_cents; }));
X('a1-P2 Undo of an older chat line leaves the newer settlement', () => onScreen(async (app, db) => { const k = kit(app);
  await k.show(k.dep('q1', 'returned', { amount: null, kept: 3000, kept_note: 'broken lamp' })); await k.confirm(); await app.until(() => k.bookingOf('q1').deposit_kept_cents === 300000, 'settled');
  const qb = k.bookingOf('q1'); await db.update('bookings', 'q1', D.depositNotSettled()); await db.update('bookings', 'q1', D.depositSettled(Object.assign({}, qb, D.depositNotSettled()), { on: plus(-1), keptCents: 150000, note: 'two towels' }).patch); await app.sleep(250);
  await k.tap(/Security deposit settled, kept €3\.000 · Quinn family/, /^Undo this$/); await app.sleep(200);
  return (k.bookingOf('q1').deposit_kept_cents === 150000 && k.bookingOf('q1').deposit_returned_on === plus(-1)) || JSON.stringify(k.bookingOf('q1')); }));
X('a1-P3 Undo of an older chat line leaves the newer 20,000 cash arrival', () => onScreen(async (app, db) => { const k = kit(app);
  await k.show(k.dep('r1', 'received', { amount: 25000, method: 'transfer' })); await k.confirm(); await app.until(() => k.bookingOf('r1').deposit_received_cents === 2500000, 'arrived');
  await db.update('bookings', 'r1', D.depositNotReceived()); await db.update('bookings', 'r1', D.depositReceived(k.bookingOf('r1'), { on: plus(-3), cents: 2000000, method: 'cash' }).patch); await app.sleep(250);
  await k.tap(/Security deposit received €25\.000 · Ruiz family/, /^Undo this$/); await app.sleep(200);
  return k.bookingOf('r1').deposit_received_cents === 2000000 || k.bookingOf('r1').deposit_received_cents; }));
X('a1-P4 a minus amount on an "arrived" card is refused: the card and the database agree', () => onScreen(async app => { const k = kit(app);
  await k.show(k.dep('n1', 'received', { amount: 25000, method: 'transfer' })); await k.edit('Arrived', '-25000');
  const r = k.rowOf(k.cur(), 'Arrived'); const shown = r ? r.querySelector('.v').textContent.trim() : ''; await k.confirm(); await app.sleep(300);
  const ok = !/-|−/.test(shown) || k.bookingOf('n1').deposit_received_on === null; await k.discard(); return ok || shown; }));
X('a1-P5 a deposit is not written as given back on a day still to come', () => onScreen(async app => { const k = kit(app);
  await k.show(k.dep('f1', 'returned', { amount: 25000, kept: 0, date: plus(6) })); await k.confirm(); await app.sleep(200);
  const on = k.bookingOf('f1').deposit_returned_on; await k.discard(); return !on || on <= T || on; }));
X('a2 "kept" sent as the text "2,000" is 2,000 kept on the card and in the database', () => onScreen(async app => { const k = kit(app);
  await k.show(card('security_deposit', { booking_id: 'ro', guest_name: 'Rossi family', deposit_step: 'returned', kept: '2,000', kept_note: 'broken towels', date: T }, 'Security deposit settled · Rossi family'));
  await k.confirm(); await app.sleep(200); const b = k.bookingOf('ro'); await k.discard();
  return !(b.deposit_returned_on && b.deposit_kept_cents !== 200000) || JSON.stringify({ kept: b.deposit_kept_cents }); }));
X('a3 Undo of a cancellation never doubles a family booked on those nights since', () => onScreen(async app => { const k = kit(app);
  await k.show(card('update_booking', { booking_id: 'k1', status: 'cancelled' }, 'Cancel the Klein stay')); await k.confirm(); await app.until(() => k.bookingOf('k1').status === 'cancelled', 'cancelled');
  await k.show(card('create_booking', { house_id: HOUSE, arrival: plus(100), departure: plus(107), guest_name: 'Weber family', friend: false, rent: 90000, status: 'confirmed' }, 'Weber family')); await k.confirm();
  await app.until(() => app.db.bookings.some(b => b.guest_name === 'Weber family' && !b.deleted_at), 'the Webers booked');
  await k.tap(/Changed · Klein family/, /^Undo this$/);
  const live = app.db.bookings.filter(b => !b.deleted_at && b.status !== 'cancelled' && b.house_id === HOUSE && b.arrival < plus(107) && b.departure > plus(100));
  return live.length <= 1 || live.map(b => b.guest_name).join(', '); }));
X('r6 a chat line saved before the app kept a copy can still be undone', () => onScreen(async app => { const k = kit(app);
  await k.tap(/Changed · Kurz family/, /^Undo this$/); await app.sleep(150); return k.bookingOf('kz').guest_count === 8 || k.bookingOf('kz').guest_count; }));
// final-review w1 on the screen: his own expense, said while "Why was part of it kept?" is open, is its own card, the
// question comes again after it, and confirming the expense leaves the question open for his answer
X('fr-w1-app his own expense is its own card, then "Why was part of it kept?" again; confirming it keeps the question', () => onScreen(async app => { const k = kit(app);
  const draft = { booking_id: 'ro', guest_name: 'Rossi family', deposit_step: 'returned', amount: 23000, kept: 2000 };
  const ask = { kind: 'security_deposit', reply: 'Why was part of it kept?', summary: 'Security deposit · Rossi family', done: false, confidence: 0.9, question: { field: 'kept_note', text: 'Why was part of it kept?', options: [] }, fields: draft, field_sources: [], unresolved: [] };
  const state = { mode: 'gathering', kind: 'security_deposit', draft, asked: ['kept_note'], skipped: [], field: 'kept_note', lastQuestion: 'Why was part of it kept?', questions: 1 };
  const exp = { kind: 'create_expense', reply: '', summary: 'Pool chemicals · €300', done: true, confidence: 0.9, question: null, fields: { house_id: HOUSE, amount: 300, method: 'cash', vendor: 'Pool shop', category: 'pool', description: 'Pool chemicals', date: T }, field_sources: [], unresolved: [] };
  const qs = () => app.$$('.msg').filter(m => /Why was part of it kept\?/.test(m.textContent || '')).length;
  next = () => ({ proposal: ask, proposals: [ask], state });
  await app.send('Gave the Rossis 23,000 of their security deposit back, kept 2,000'); await app.until(() => qs() === 1, 'the question'); await app.idle();
  const n = app.cards().length;
  next = () => ({ proposal: ask, proposals: [ask, exp], state });
  await app.send('Also paid 300 cash for pool chemicals at Blau'); await app.until(() => qs() === 2 && app.cards().length > n, 'the expense card and the question again'); await app.idle();
  const msgs = app.$$('.msg'), cardAt = msgs.indexOf(k.cur().closest('.msg')), askAt = msgs.map(m => /Why was part of it kept\?/.test(m.textContent || '')).lastIndexOf(true);
  if (!(cardAt >= 0 && askAt > cardAt)) return 'the question is not after the expense card';
  await k.confirm(); await app.until(() => app.saved().some(x => /Expense €300/.test(x)) && (app.db.expenses || []).length, 'the expense written');
  next = () => ({ proposal: ask, proposals: [ask], state });
  const before = app.log.intake.length; await app.send('broken towels'); await app.until(() => app.log.intake.length > before, 'the answer sent'); await app.idle();
  const sentState = app.log.intake[app.log.intake.length - 1].state;
  return (sentState && sentState.field === 'kept_note') || JSON.stringify(sentState);
}));

// ---------------------------------------------------------------- run every row
for (const r of rows) {
  test(r.id, async () => {
    let ok, detail = '';
    if (r.via === 'worker') { const res = await worker(body(r.o), r.o.model); ok = r.should(res); detail = show(res.j); }
    else if (r.via === 'finalize') { const p = fin(r.o).proposal; ok = r.should(p); detail = JSON.stringify({ kind: p.kind, fields: p.fields, q: p.question, reply: p.reply }); }
    else { const v = await r.run(); ok = v === true; detail = String(v); }
    assert.ok(ok === true, detail);
  });
}
