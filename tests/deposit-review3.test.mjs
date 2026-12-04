// The third review of security deposits in the assistant he uses today (/ai/intake) and on the screens (review of
// 3 December 2026, problems dep1 to dep14). Each test failed on the code before these corrections (ab02ad5). Three
// parts: the shared core (site/assistant-core.js) with the deposit functions (site/deposits.js), the Worker
// (/ai/intake), and the real chat screen (site/chat.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';
import { bootApp, card, HOUSE, WS, USER } from './helpers/app.mjs';
import { fakeNet, call, toolReply, intakeBody } from './helpers/worker.mjs';
import { normalise } from '../worker/src/normalise.js';

const core = await site('assistant-core.js');
const { buildContext, finalize, idleState, interpret } = core;
const D = await site('deposits.js');

// ---------------------------------------------------------------- the core and the deposit functions
const TODAY = '2026-07-20';
const houses = [{ id: 'h1', name: 'Can Blau', short_name: 'Blau' }, { id: 'h2', name: 'Villa Sol', short_name: 'Sol' }, { id: 'h3', name: 'Es Pins', short_name: 'Pins' }];
const D7 = { deposit_received_on: null, deposit_received_cents: null, deposit_method: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deposit_kept_note: null };
const HELD = { deposit_received_on: '2026-06-01', deposit_received_cents: 2500000, deposit_method: 'transfer' };
const bk = (id, guest, house, arrival, departure, extra) => Object.assign({ id, guest_name: guest, house_id: house, arrival, departure, status: 'confirmed', rent_cents: 9600000, payments: [], source: 'chat', deposit_cents: 2500000 }, D7, extra || {});
const ctxOf = (bookings, language) => buildContext({ today: TODAY, language: language || 'English', activeHouse: null, houses, agencies: [], bookings, expenses: [], tasks: [], facts: [], guests: [] }, []);
const fin = (kind, fields, text, bookings, reply, language) => finalize({ kind, fields, reply: reply || '', summary: '' }, idleState(), ctxOf(bookings, language), [{ role: 'user', text }], {}).proposal;
const labels = q => (q && q.options || []).map(o => o.label || o);

test('dep4: "Why was part of it kept?" takes as the reason only a reply that reads as a cause', () => {
  const ctx = ctxOf([bk('b2', 'Rossi family', 'h1', '2026-07-01', '2026-07-15', HELD), bk('j1', 'Jones family', 'h2', '2026-07-02', '2026-07-12', HELD)]);
  const state = { mode: 'gathering', kind: 'security_deposit', draft: { booking_id: 'b2', deposit_step: 'returned', amount: 23000, kept: 2000 }, asked: ['kept_note'], skipped: [], field: 'kept_note', questions: 1 };
  for (const reply of ['Actually nothing was kept', 'They got all of it back', 'Wrong family, it was the Joneses', 'Sorry I meant the whole deposit went back', 'nada, se lo devolví todo', 'rien, tout a été rendu', 'Nichts, alles zurückgegeben', 'wait', 'ok', 'no']) {
    const r = interpret(state, reply, null, ctx);
    assert.ok(!(r.intent === 'answer' && r.field === 'kept_note'), JSON.stringify(reply) + ' is not why 2,000 was kept: ' + JSON.stringify(r));
  }
  for (const reply of ['the broken glass table', 'two missing pool towels', 'rotura de una mesa', 'a stained sofa cover']) {
    assert.deepEqual(interpret(state, reply, null, ctx), { intent: 'answer', field: 'kept_note', value: reply }, reply + ' is the reason');
  }
});

test('dep5: a family named in his words that is no usable stay is asked about, never put on the only stay that fits', () => {
  const smith = bk('s1', 'Smith family', 'h1', '2026-07-04', '2026-07-18');
  const young = bk('u1', 'Young family', 'h2', '2026-07-25', '2026-08-01');
  const zane = bk('z1', 'Zane family', 'h1', '2026-07-22', '2026-07-30', { deposit_received_on: '2026-07-01', deposit_received_cents: 2500000, deposit_method: 'transfer' });
  const a = fin('security_deposit', { deposit_step: 'received', amount: 25000, method: 'transfer' }, 'The Smiths 25,000 security deposit came in by transfer', [smith, young, zane]);
  assert.notEqual(a.fields.booking_id, 'u1', 'the Smiths\' 25,000 is not put on the Youngs\' stay');
  assert.equal(a.question && a.question.field, 'booking_id');
  const rossi = bk('r1', 'Rossi family', 'h1', '2026-07-01', '2026-07-12', { deposit_received_on: '2026-07-01', deposit_received_cents: 2500000, deposit_method: 'transfer' });
  const b = fin('security_deposit', { deposit_step: 'returned', kept: 0 }, 'Gave the Bakers their security deposit back, all of it', [rossi, young]);
  assert.notEqual(b.fields.booking_id, 'r1', 'the Bakers\' deposit is not given back on the Rossis\' stay');
  assert.equal(b.question && b.question.field, 'booking_id');
  // nobody named: the only stay that fits is still the one
  const c = fin('security_deposit', { deposit_step: 'returned', kept: 0 }, 'Gave the security deposit back, all of it', [rossi, young]);
  assert.deepEqual([c.fields.booking_id, c.question], ['r1', null]);
});

test('dep6: "Which stay?" for a deposit given back offers first the stays that left and still hold one', () => {
  const all = [bk('a', 'Abbott family', 'h1', '2026-07-15', '2026-07-29', HELD), bk('b', 'Baker family', 'h2', '2026-07-16', '2026-07-30', HELD), bk('c', 'Clark family', 'h3', '2026-07-18', '2026-08-01', HELD),
    bk('lund', 'Lund family', 'h1', '2026-06-20', '2026-07-05', HELD), bk('moss', 'Moss family', 'h2', '2026-06-25', '2026-07-12', HELD)];
  const p = fin('security_deposit', { deposit_step: 'returned', kept: 0 }, 'Gave the security deposit back, all of it', all);
  assert.equal(p.question && p.question.field, 'booking_id');
  const opts = labels(p.question);
  assert.match(opts[0] || '', /^Moss family/, 'the last family to leave first: ' + opts.join(' | '));
  assert.match(opts[1] || '', /^Lund family/, opts.join(' | '));
});

test('dep9: a deposit given back or arrived on a day still to come, or given back before it arrived, is asked about and refused', () => {
  const ford = bk('f1', 'Ford family', 'h1', '2026-07-05', '2026-07-18', { deposit_received_on: '2026-07-01', deposit_received_cents: 2500000, deposit_method: 'transfer' });
  const later = fin('security_deposit', { booking_id: 'f1', guest_name: 'Ford family', deposit_step: 'returned', date: '2026-07-27' }, 'I will give the Fords their security deposit back on Monday', [ford]);
  assert.equal(later.done, false, 'not a finished card'); assert.equal(later.question && later.question.field, 'date');
  assert.match(later.reply, /^27 July is still to come/);
  assert.match(fin('security_deposit', { booking_id: 'f1', guest_name: 'Ford family', deposit_step: 'returned', date: '2026-07-27' }, 'Le 27 juillet je rends la caution aux Ford', [ford], '', 'French').reply, /^Le 27 juillet est encore à venir/);
  const early = fin('security_deposit', { booking_id: 'f1', guest_name: 'Ford family', deposit_step: 'returned', kept: 0, date: '2026-06-25' }, 'Gave the Fords their security deposit back on 25 June', [ford]);
  assert.equal(early.question && early.question.field, 'date'); assert.match(early.reply, /before it arrived/);
  const young = bk('u1', 'Young family', 'h2', '2026-07-25', '2026-08-01');
  const inn = fin('security_deposit', { booking_id: 'u1', guest_name: 'Young family', deposit_step: 'received', amount: 25000, method: 'transfer', date: '2026-07-24' }, 'The Youngs will pay their 25,000 security deposit on Friday', [young]);
  assert.equal(inn.question && inn.question.field, 'date');
  // the write refuses them too, whichever screen asks
  assert.match(D.depositGivenBack(ford, { on: '2026-07-27', backCents: 2500000, keptCents: null, today: TODAY }).error || '', /still to come/);
  assert.match(D.depositGivenBack(ford, { on: '2026-06-25', backCents: 2500000, keptCents: null, today: TODAY }).error || '', /before it arrived/);
  assert.match(D.depositReceived(young, { on: '2026-07-24', cents: 2500000, method: 'cash', today: TODAY }).error || '', /still to come/);
  assert.ok(D.depositGivenBack(ford, { on: '2026-07-20', backCents: 2500000, keptCents: null, today: TODAY }).patch, 'today is fine');
});

test('dep10: a deposit held by a cancelled stay counts in "You are holding" and in "Give back"', () => {
  const neri = bk('c1', 'Neri family', 'h1', '2026-07-01', '2026-07-10', Object.assign({ status: 'cancelled' }, HELD));
  const later = bk('c2', 'Lima family', 'h1', '2026-09-01', '2026-09-10', Object.assign({ status: 'cancelled' }, HELD));
  const adams = bk('p1', 'Adams family', 'h1', '2026-07-01', '2026-07-08', HELD);
  const sum = D.depositsSummary([neri, later, adams], TODAY, 30);
  assert.equal(sum.heldCents, 7500000);
  assert.deepEqual(sum.toGive.map(x => x.b.id).sort(), ['c1', 'c2', 'p1'], 'a cancelled stay\'s guests are not coming: theirs is to give back');
  assert.ok(!sum.toCome.some(x => x.b.status === 'cancelled'), 'nothing is to come from a cancelled stay');
});

test('dep11: "kept" goes through the money parse; a figure that is not a plain number is refused', () => {
  assert.equal(normalise({ kind: 'security_deposit', fields: { kept: '2,000' } }).fields.kept, 2000);
  assert.equal(normalise({ kind: 'security_deposit', fields: { kept: '2.000' } }).fields.kept, 2000);
  assert.equal(normalise({ kind: 'note', fields: {}, extra_proposals: [{ kind: 'security_deposit', fields: { kept: '1.500' } }] }).extra_proposals[0].fields.kept, 1500);
  const rossi = bk('r1', 'Rossi family', 'h1', '2026-07-01', '2026-07-12', HELD);
  for (const keptCents of [NaN, '200000', Infinity]) {
    const r = D.depositGivenBack(rossi, { on: TODAY, backCents: null, keptCents, note: 'towels', today: TODAY });
    assert.ok(r.error && !r.patch, String(keptCents) + ' is refused: ' + JSON.stringify(r));
  }
  assert.ok(D.depositGivenBack(rossi, { on: TODAY, backCents: NaN, keptCents: null, today: TODAY }).error);
  assert.ok(D.depositReceived(bk('u1', 'Young family', 'h2', '2026-07-25', '2026-08-01'), { on: TODAY, cents: -2500000, method: 'cash', today: TODAY }).error, 'a minus amount is refused');
});

test('dep12: a reply on a card never says it is saved, in any language; a sentence that does not say so is left alone', () => {
  const smith = bk('b1', 'Smith family', 'h1', '2026-07-18', '2026-08-01');
  const make = (reply, language) => fin('security_deposit', { booking_id: 'b1', deposit_step: 'received', amount: 25000, method: 'transfer' }, 'The Smiths paid their 25,000 security deposit by transfer', [smith], reply, language).reply;
  const claims = [
    ['English', 'Recorded the Smiths\' 25,000 security deposit; it is not counted as income.'],
    ['English', 'Done, it will show under Security deposits when you open Accounts.'],
    ['English', 'Saved it for the Smiths, so you don\'t need to do anything else.'],
    ['English', 'Saved the security deposit for the Smiths.'], ['English', 'Done, the deposit is recorded.'], ['English', 'Logged it.'],
    ['English', 'The job is filed.'], ['English', 'Added the job for Toni.'], ['English', 'All booked.'],
    ['French', 'C\'est fait : la caution des Smith est bien là.'], ['French', 'La caution des Smith est enregistrée.'],
    ['Spanish', 'Guardé la fianza de los Smith.'], ['Spanish', 'Listo, la fianza está registrada.'],
    ['German', 'Erledigt, die Kaution der Smiths ist gespeichert.'],
    ['Dutch', 'De borg van de Smiths is opgeslagen.'],
  ];
  for (const [language, reply] of claims) {
    const out = make(reply, language);
    assert.ok(!out.includes(reply), language + ': ' + JSON.stringify(reply) + ' reached him as ' + JSON.stringify(out));
    assert.ok(out.length > 0, 'a neutral sentence takes its place');
  }
  const allowed = [
    ['English', 'Nothing is saved until you tap Confirm.'],
    ['English', 'I have not saved anything.'],
    ['English', 'Is this the security deposit for the Smiths?'],
    ['English', 'Here is the card for the Smiths\' 25,000 security deposit. It is not counted as income.'],
    ['English', 'Tap Confirm when it is right.'],
    ['French', 'Rien n\'est enregistré tant que vous n\'avez pas confirmé.'],
    ['French', 'Voici la caution des Smith à confirmer.'],
    ['Spanish', 'De hecho, la fianza es de 25.000.'],
    ['Spanish', 'Listo para confirmar.'],
    ['Spanish', 'No se ha guardado nada todavía.'],
    ['German', 'Nichts ist gespeichert, bis Sie bestätigen.'],
    ['Dutch', 'Er is nog niets opgeslagen.'],
  ];
  for (const [language, reply] of allowed) assert.equal(make(reply, language), reply, language + ': ' + reply);
});

// ---------------------------------------------------------------- the review of these corrections (3 December 2026)
// Each of these failed on the first correction (fix4/deposits.patch on ab02ad5).
test('review 2: "Why was part of it kept?" takes plain causes, also with all, whole, full, other, family, back or n\'t', () => {
  const ctx = ctxOf([bk('b2', 'Rossi family', 'h1', '2026-07-01', '2026-07-15', HELD)]);
  const state = { mode: 'gathering', kind: 'security_deposit', draft: { booking_id: 'b2', deposit_step: 'returned', amount: 23000, kept: 2000 }, asked: ['kept_note'], skipped: [], field: 'kept_note', questions: 1 };
  for (const reply of ['all the wine glasses were broken', 'the whole sofa was ruined', 'they didn\'t return the keys', 'broken back door lock', 'stains on the family room sofa', 'cleaning the full house after the party', 'the other bathroom mirror is cracked', 'rotura de todo el juego de copas']) {
    assert.deepEqual(interpret(state, reply, null, ctx), { intent: 'answer', field: 'kept_note', value: reply }, reply + ' is the reason');
  }
  for (const reply of ['They got everything back', 'another family', 'another amount', 'hmm', '?', 'we didn\'t keep anything', 'niks', 'no damage at all']) {
    const r = interpret(state, reply, null, ctx);
    assert.ok(!(r.intent === 'answer' && r.field === 'kept_note'), JSON.stringify(reply) + ' is not a reason: ' + JSON.stringify(r));
  }
});

test('review 2: a warning about something recorded before, or a third party\'s own act, reaches him unchanged; the rest of a claim\'s sentence stays', () => {
  const { noSavedClaim } = core;
  const allowed = [
    'If this is the same Blau Pools invoice already filed on 2 June, discard this card.',
    'The Smiths\' 30,000 balance was already recorded on 2 June, so this 25,000 is the security deposit, not rent.',
    'This invoice was sent on 3 June, but I cannot read the total.',
    'Check the dates: the Joneses booked Blau for the same week, so this would not fit.',
    'A payment of 25,000 was recorded for the Smiths yesterday; if this is the same one, do not confirm.',
    'The Smiths booked Blau through Airbnb.',
    'This invoice was sent by Blau Pools.',
    'Once you confirm, it is recorded as a security deposit, not as rent.',
    'It will be saved when you tap Confirm.',
    'Is the 2,000 € what was kept, or what was given back?',
    'Here is the card for the Rossis\' security deposit: 23,000 € given back and 2,000 € kept for the broken towels.',
    'Check the amount before you confirm.',
    'The rent is 96,000 €, and 30,000 € of it has been paid.',
  ];
  for (const reply of allowed) assert.equal(noSavedClaim(reply, 'English'), reply, reply);
  const out = noSavedClaim('Recorded the Smiths\' 25,000 security deposit; it is not counted as income.', 'English');
  assert.equal(out, 'Here it is to confirm. It is not counted as income.', 'the claim goes, the rest of the sentence stays');
});

test('review 2: a date still to come stays asked when "Which stay?" comes first; the card never finishes with today\'s date', () => {
  const two = [bk('f1', 'Ford family', 'h1', '2026-07-05', '2026-07-18', HELD), bk('l1', 'Ford family', 'h2', '2026-06-25', '2026-07-04', HELD)];
  const ctx = ctxOf(two);
  const thread = [{ role: 'user', text: 'I will give the Fords their security deposit back on Monday, all of it' }];
  const f1 = finalize({ kind: 'security_deposit', fields: { deposit_step: 'returned', kept: 0, date: '2026-07-27' }, reply: '', summary: '' }, idleState(), ctx, thread, {});
  assert.equal(f1.proposal.question && f1.proposal.question.field, 'booking_id');
  const ap = core.applyAnswer(Object.assign({}, f1.state, { field: 'booking_id' }), 'booking_id', 'f1', ctx);
  const f2 = finalize({ kind: ap.state.kind, reply: '', fields: {}, field_sources: [] }, ap.state, ctx, thread.concat([{ role: 'assistant', text: 'Which stay?' }, { role: 'user', text: 'Ford family · Blau' }]), {});
  assert.equal(f2.proposal.done, false, 'not a finished card');
  assert.equal(f2.proposal.question && f2.proposal.question.field, 'date');
  assert.match(f2.proposal.reply, /^27 July is still to come/);
  assert.equal(f2.proposal.fields.date, null, 'off the card while it is asked');
});

test('review 2: a bank, a month or a deposit word written with a capital is no family; the only stay that fits is taken', () => {
  const rossi = bk('r1', 'Rossi family', 'h1', '2026-07-01', '2026-07-12', HELD);
  const young = bk('u1', 'Young family', 'h2', '2026-07-25', '2026-08-01');
  for (const said of ['Gave the security deposit back today, all of it, by Bank Transfer', 'Gave the deposit back on 18 Jul, all of it', 'The Security Deposit went back this morning, all of it', 'Returned the security deposit in full through Santander']) {
    const p = fin('security_deposit', { deposit_step: 'returned', kept: 0, date: '2026-07-19' }, said, [rossi, young]);
    assert.deepEqual([p.fields.booking_id, p.question], ['r1', null], said);
  }
  // a family is still asked about
  for (const said of ['Gave Klein his security deposit back, all of it', 'Gave the Bakers their security deposit back, all of it', 'Gave the Baker family their security deposit back']) {
    const p = fin('security_deposit', { deposit_step: 'returned', kept: 0 }, said, [rossi, young]);
    assert.equal(p.question && p.question.field, 'booking_id', said);
  }
});

test('review 2: what was kept from a stay cancelled while it held the deposit counts in "Kept for damage this year"', () => {
  const neri = bk('n1', 'Neri family', 'h1', '2026-08-20', '2026-08-27', Object.assign({ status: 'cancelled' }, HELD));
  const r = D.depositSettled(neri, { on: '2026-07-19', keptCents: 300000, note: 'broken window', today: TODAY });
  const sum = D.depositsSummary([Object.assign({}, neri, r.patch)], TODAY, 30);
  assert.equal(sum.kept('2026-01-01', '2026-12-31'), 300000);
  assert.equal(sum.heldCents, 0);
});

// ---------------------------------------------------------------- the review of the second correction (3 December 2026)
// Each of these failed on the second correction (wip/deposits-2.patch on ab02ad5).
test('review 3: only his message of now can name a family; a guest spoken of earlier, or a bank with an article, does not', () => {
  const rossi = bk('r1', 'Rossi family', 'h1', '2026-07-01', '2026-07-12', HELD);
  const klein = bk('k1', 'Klein family', 'h1', '2026-05-01', '2026-05-10', Object.assign({ status: 'completed', deposit_returned_on: '2026-05-12', deposit_returned_cents: 2500000 }, HELD));
  const ctx = buildContext({ today: TODAY, language: 'English', activeHouse: null, houses, agencies: [], bookings: [rossi, klein], expenses: [], tasks: [], facts: [], guests: [{ id: 'g1', name: 'Klein family', preferences: [] }] }, []);
  const said = 'Gave the security deposit back, all of it';
  const run = thread => finalize({ kind: 'security_deposit', fields: { deposit_step: 'returned', kept: 0 }, reply: '', summary: '' }, idleState(), ctx, thread, {}).proposal;
  const history = run([{ role: 'user', text: 'Remember the Kleins want Blau again next July' }, { role: 'assistant', text: '(saved: Klein family · wants Blau next July)' }, { role: 'user', text: said }]);
  assert.deepEqual([history.fields.booking_id, history.question], ['r1', null], 'the Kleins of a line before are not named now');
  const bank = run([{ role: 'user', text: 'Gave the security deposit back from La Caixa, all of it' }]);
  assert.deepEqual([bank.fields.booking_id, bank.question], ['r1', null], '"La Caixa" is a bank, not a family');
  // a family named now is still asked about
  assert.equal(run([{ role: 'user', text: 'Gave the Kleins their security deposit back, all of it' }]).question.field, 'booking_id');
  assert.equal(run([{ role: 'user', text: 'Gave the security deposit back to the Bakers, all of it' }]).question.field, 'booking_id');
});

test('review 3: a save word about this card is a claim whatever stands before it: a noun, a date, "already" or a "not" elsewhere', () => {
  const smith = bk('b1', 'Smith family', 'h1', '2026-07-18', '2026-08-01');
  const make = (reply, language) => fin('security_deposit', { booking_id: 'b1', deposit_step: 'received', amount: 25000, method: 'transfer', date: '2026-07-14' }, 'The Smiths paid their 25,000 security deposit by transfer on Tuesday', [smith], reply, language).reply;
  const claims = [
    ['English', 'Security deposit recorded.'], ['English', 'Deposit logged for the Smiths.'], ['English', 'Smiths\' deposit saved.'],
    ['English', 'Security deposit added to the Smith stay.'], ['English', 'Smith family security deposit recorded as received.'],
    ['English', 'I\'ve already recorded the Smiths\' security deposit.'], ['English', 'I recorded the security deposit the Smiths paid on Tuesday.'],
    ['English', 'Security deposit of 25,000 recorded for the Smiths on 14 Jul.'], ['English', 'The deposit was recorded as received from the Smiths before their arrival.'],
    ['English', 'Done, 25,000 on the Smith stay.'], ['English', 'Saved the 25,000 deposit the Smiths sent on Tuesday, it is not income.'],
    ['English', 'The deposit is settled and recorded, not counted as income.'],
    ['French', 'Caution enregistrée.'], ['French', 'La caution a déjà été enregistrée.'],
    ['Spanish', 'Registré la fianza de los Smith del 14 de julio.'], ['Spanish', 'La fianza se ha registrado.'], ['Spanish', 'La fianza pagada por transferencia está registrada.'],
    ['German', 'Die Kaution wurde gestern gespeichert.'], ['German', 'Die Kaution von 25.000 ist gespeichert.'],
    ['Dutch', 'De borg is gisteren opgeslagen.'], ['Dutch', 'Borg geregistreerd.'],
  ];
  for (const [language, reply] of claims) {
    const out = make(reply, language);
    assert.ok(!out.includes(reply) && out.length > 0, language + ': ' + JSON.stringify(reply) + ' reached him as ' + JSON.stringify(out));
  }
  // a negation of the save itself, a condition, another party's act, another kind of record recorded before: left alone
  for (const [language, reply] of [['English', 'I haven\'t recorded anything yet.'], ['English', 'Nothing is saved until you confirm.'], ['English', 'No record has been created.'],
    ['English', 'They sent 25,000 by transfer on Tuesday.'], ['English', 'The Smiths\' 30,000 balance was already recorded on 2 June, so this 25,000 is the security deposit, not rent.'],
    ['French', 'Le solde de 30 000 a déjà été enregistré le 2 juin.'], ['German', 'Die Rechnung wurde von Blau Pools gesendet.'], ['Dutch', 'De factuur is door Blau Pools verstuurd.']]) {
    assert.equal(make(reply, language), reply, language + ': ' + reply);
  }
});

test('review 4: a family named in lower case, with particles or an apostrophe, or only on the photographed document, is asked about; the only stay that fits is taken only when nobody else is named', () => {
  const smith = bk('s1', 'Smith family', 'h1', '2026-07-04', '2026-07-18');
  const young = bk('u1', 'Young family', 'h2', '2026-07-25', '2026-08-01');
  const zane = bk('z1', 'Zane family', 'h1', '2026-07-22', '2026-07-30', HELD);
  const rossi = bk('r1', 'Rossi family', 'h1', '2026-07-01', '2026-07-12', HELD);
  for (const [text, language] of [['the smiths 25,000 security deposit came in by transfer', 'English'], ['smith family sent the 25k security deposit', 'English'], ['got the kleins security deposit today, 25.000', 'English'],
    ['la fianza de los garcía ha llegado, 25.000', 'Spanish'], ['la caution des dupont est arrivée, 25 000', 'French'], ['de borg van de familie jansen is binnen, 25.000', 'Dutch'],
    ["O'Brien family security deposit came in, 25,000", 'English'], ['Deposit from Mr. van der Berg arrived, 25,000 security deposit', 'English']]) {
    const p = fin('security_deposit', { deposit_step: 'received', amount: 25000, method: 'transfer' }, text, [smith, young, zane], null, language);
    assert.deepEqual([p.fields.booking_id || null, p.question && p.question.field], [null, 'booking_id'], text);
  }
  for (const [text, language] of [['gave the bakers their security deposit back, all of it', 'English'], ['returned the full deposit to the kleins', 'English'], ['le devolvimos la fianza a los martínez', 'Spanish'],
    ['on a rendu la caution aux martin', 'French'], ['borg terugbetaald aan de familie de vries', 'Dutch']]) {
    const p = fin('security_deposit', { deposit_step: 'returned', kept: 0 }, text, [rossi, young], null, language);
    assert.deepEqual([p.fields.booking_id || null, p.question && p.question.field], [null, 'booking_id'], text);
  }
  // the document names another family; his message is only the photo
  const ctx = Object.assign(ctxOf([young, zane]), { deposits_on: true });
  const d = finalize({ kind: 'record_payment', fields: { amount: 25000, method: 'transfer', date: '2026-07-19', description: 'Kaution Familie Becker' }, reply: '', summary: 'Bank transfer received: Kaution Familie Becker, 25.000 EUR' }, idleState(), ctx, [{ role: 'user', text: '(photo)' }], { document: true }).proposal;
  // (rule A, December 2026: the document's words alone never make it the security deposit: asked, and never on a stay
  // of another family)
  assert.deepEqual([d.kind, d.fields.booking_id || null, d.done], ['record_payment', null, false]);
  assert.ok(['money_kind', 'booking_id'].includes(d.question && d.question.field), JSON.stringify(d.question));
  // the document names that stay's own family: taken
  const y = finalize({ kind: 'record_payment', fields: { amount: 25000, method: 'transfer', date: '2026-07-19', description: 'Kaution Familie Young' }, reply: '', summary: 'Bank transfer received: Kaution Familie Young, 25.000 EUR' }, idleState(), ctx, [{ role: 'user', text: '(photo)' }], { document: true }).proposal;
  assert.equal(y.fields.booking_id, 'u1');
  // nobody named, in lower case too: the only stay that fits
  for (const text of ['gave the security deposit back, all of it', 'returned the deposit in full by bank transfer this morning', 'the security deposit went back today, all of it, minus nothing']) {
    const p = fin('security_deposit', { deposit_step: 'returned', kept: 0 }, text, [rossi, young]);
    assert.deepEqual([p.fields.booking_id, p.question], ['r1', null], text);
  }
});

test('review 4: a deposit refund said as a noun (devolución, remboursement, Rückzahlung, Rückerstattung, terugbetaling) is the deposit given back, never an expense', () => {
  const rossi = bk('r1', 'Rossi family', 'h1', '2026-07-01', '2026-07-12', HELD);
  for (const [language, text] of [['Spanish', 'Devolución de la fianza a los Rossi, 25.000 por transferencia'], ['French', 'Remboursement de la caution aux Rossi, 25 000 par virement'],
    ['German', 'Rückzahlung der Kaution an Familie Rossi, 25.000 per Überweisung'], ['German', 'Rückerstattung Kaution Rossi 25.000'], ['Dutch', 'Terugbetaling van de borg aan de familie Rossi, 25.000']]) {
    const ctx = Object.assign(ctxOf([rossi], language), { deposits_on: true });
    const p = finalize({ kind: 'create_expense', fields: { vendor: 'Rossi family', amount: 25000, method: 'transfer', house_id: 'h1', category: 'other' }, reply: '', summary: '' }, idleState(), ctx, [{ role: 'user', text }], {}).proposal;
    assert.deepEqual([p.kind, p.fields.deposit_step, p.fields.amount], ['security_deposit', 'returned', 25000], text);
  }
  // a deposit word with no refund word, the figure in a part of its own: asked, never an expense
  const ctx = Object.assign(ctxOf([rossi]), { deposits_on: true });
  const q = finalize({ kind: 'create_expense', fields: { vendor: 'Rossi family', amount: 25000, method: 'transfer', house_id: 'h1', category: 'other' }, reply: '', summary: '' }, idleState(), ctx, [{ role: 'user', text: 'Fianza de los Rossi, 25.000 por transferencia' }], {}).proposal;
  assert.notEqual(q.kind, 'create_expense');
});

test('review 4: a reply that says the deposit is marked, put on the stay, all set, taken care of, on file, settled or in, in any language, never reaches him; a booking made through an agency does', () => {
  const { noSavedClaim } = core;
  const claims = [
    ['English', "I've marked the Smiths' security deposit as received."], ['English', 'Marked as received: 25,000 security deposit, Smith family.'],
    ['English', "I've put the 25,000 security deposit on the Smiths' stay."], ['English', "All set, the Smiths' security deposit is in."],
    ['English', "That's taken care of: 25,000 held for the Smiths."], ['English', 'The security deposit is now held on file for the Smiths.'],
    ['English', 'Security deposit settled for the Rossis: 23,000 back, 2,000 kept.'], ['English', "I've set it as received for the Smiths."], ['English', "It's in the system now."],
    ['Spanish', 'Fianza de los Smith marcada como recibida.'], ['Spanish', 'Fianza liquidada.'],
    ['French', "J'ai marqué la caution des Smith comme reçue."], ['French', 'Caution des Smith bien prise en compte.'],
    ['German', 'Ich habe die Kaution der Smiths als erhalten markiert.'], ['German', 'Kaution abgerechnet.'],
    ['Dutch', 'De borg van de familie Smith is als ontvangen gemarkeerd.'], ['Dutch', 'Klaar, de borg staat erin.'], ['Dutch', 'De borg is afgehandeld.'],
  ];
  for (const [language, reply] of claims) {
    const out = noSavedClaim(reply, language, 'security_deposit');
    assert.ok(out !== reply && out.length > 0, language + ': ' + JSON.stringify(reply) + ' reached him');
  }
  for (const [language, reply, kind] of [['English', 'Their stay was booked through Blau Pools Agency.', 'security_deposit'], ['English', 'They booked Blau via Airbnb.', 'create_booking'],
    ['English', 'The Joneses are in.', 'create_booking'], ['English', 'The Smiths checked in on Saturday.', 'set_status'], ['English', 'The dates are set for 4 to 18 July.', 'create_booking'],
    ['English', 'The Smiths settled the balance by transfer.', 'record_payment'], ['English', 'Nothing is marked yet: tap Confirm.', 'security_deposit'], ['English', 'Once confirmed, it is marked as received.', 'security_deposit'],
    ['French', 'Les Smith ont réglé la caution par virement.', 'security_deposit'], ['Dutch', 'Klaar om te bevestigen.', 'security_deposit'], ['Spanish', 'Los Smith liquidaron el saldo.', 'record_payment']]) {
    assert.equal(noSavedClaim(reply, language, kind), reply, language + ': ' + reply);
  }
});

// ---------------------------------------------------------------- the Worker
// the real Worker in this process: only its database and the model are played by the test; the site's requests pass
async function viaWorker(body, model) {
  const siteFetch = globalThis.fetch;
  const net = fakeNet({ model: b => toolReply(model(b)) });
  const fake = globalThis.fetch;
  globalThis.fetch = (input, init) => { const url = typeof input === 'string' ? input : input.url; return /^https:\/\/(sb\.test|api\.anthropic\.com|generativelanguage)/.test(url) ? fake(input, init) : siteFetch(input, init); };
  try { const r = await call('/ai/intake', body); assert.equal(r.status, 200, JSON.stringify(r.json)); return { json: r.json, net }; }
  finally { net.restore(); globalThis.fetch = siteFetch; }
}
const P = (kind, fields, extra) => Object.assign({ kind, reply: '', summary: '', done: true, confidence: 0.9, fields, field_sources: [], unresolved: [] }, extra || {});
// what the site sends (context(), site/chat.js) on 29 November 2026
const sent = (id, guest, arrival, departure, more) => Object.assign({ id, guest, house: 'Blau', villa: 'Blau', arrival, departure, status: 'confirmed', deposit_cents: 2500000, deposit_received_on: null, deposit_received_cents: null, deposit_returned_on: null, payments: [] }, more || {});
const ctxWith = bookings => Object.assign({}, intakeBody('').context, { deposits_on: true, bookings });
const W_ROSSI = sent('s2', 'Rossi family', '2026-11-01', '2026-11-15', { deposit_received_on: '2026-10-30', deposit_received_cents: 2500000 });
const W_SMITH = sent('s1', 'Smith family', '2026-11-27', '2026-12-11', { deposit_cents: 0 });
const kinds = json => (json.proposals || [json.proposal]).filter(Boolean).map(p => p.kind + ':' + (p.fields || {}).amount);
// His own payment or purchase while a deposit question is open is a card of its own, and the deposit question is asked
// again after it (review of the fourth correction, 3 December 2026): the cards ready to confirm, and the question again.
const ready = json => (json.proposals || [json.proposal]).filter(p => p && p.done).map(p => p.kind + ':' + (p.fields || {}).amount);
// rule A (December 2026): money he gives while the app's question is about this stay's security deposit (or one of no
// stay yet) is asked "rent, or the security deposit?" first, with the record kept; the deposit question waits behind it
const kindAskedFirst = (json, amount, field, said) => {
  const p = json.proposal, q = p && p.question;
  assert.deepEqual([p && p.kind, p && p.done, q && q.field, (q && q.options || []).map(o => o.id), p && p.fields.amount], ['record_payment', false, 'money_kind', ['__rent', '__security'], amount], (said || '') + ': ' + JSON.stringify(p));
  assert.ok(((json.state && json.state.pending) || []).some(x => x && x.proposal && x.proposal.kind === 'security_deposit' && x.proposal.question && x.proposal.question.field === field), 'the deposit question waits: ' + JSON.stringify(json.state));
  assert.ok(!(json.proposals || []).some(x => x && x.kind === 'record_payment' && x.done), 'no rent card');
};
const askedAgain = (json, field) => { const p = json.proposal, q = p && p.question; assert.deepEqual([p && p.kind, p && p.done, q && q.field], ['security_deposit', false, field], 'the deposit question is asked again: ' + JSON.stringify(p)); };
const askedHow = (said, more) => intakeBody(said, Object.assign({ context: ctxWith([W_SMITH]), draft: { booking_id: 's1', guest_name: 'Smith family', deposit_step: 'received', amount: null, method: 'transfer' }, draftKind: 'security_deposit', typedWhileOpen: 'amount', askedFields: ['amount'], questionsAsked: 1,
  messages: [{ role: 'user', text: 'The Smiths paid their security deposit by transfer' }, { role: 'assistant', text: 'How much arrived?' }, { role: 'user', text: said }] }, more || {}));

test('dep1: while "How much arrived?" is open, a payment of rent is its own card; the answer to the question is the deposit', async () => {
  const a = await viaWorker(askedHow('The Smiths also paid 50,000 of the rent today by transfer'), () => P('record_payment', { guest_name: 'Smith family', booking_id: 's1', amount: 50000, method: 'transfer', payment_label: 'Rent' }));
  kindAskedFirst(a.json, 50000, 'amount', '50,000 of rent is not the security deposit unasked');
  const b = await viaWorker(askedHow('And 50,000 of the rent came in by transfer'), () => P('record_payment', { amount: 50000, method: 'transfer', payment_label: 'Rent' }));
  kindAskedFirst(b.json, 50000, 'amount');
  const c = await viaWorker(askedHow('25,000 by transfer'), () => P('record_payment', { amount: 25000, method: 'transfer' }));
  assert.equal(c.json.proposal.kind, 'security_deposit'); assert.equal(c.json.proposal.fields.amount, 25000, 'the answer to the question asked');
});

test('dep2: while a deposit question is open, an expense of its own stays its own card', async () => {
  const said = 'Also paid 300 cash for pool chemicals at Blau';
  const one = intakeBody(said, { context: ctxWith([W_ROSSI]), draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 23000, kept: 2000 }, draftKind: 'security_deposit', typedWhileOpen: 'kept_note', askedFields: ['kept_note'], questionsAsked: 1,
    messages: [{ role: 'user', text: 'Gave the Rossis 23,000 of their security deposit back' }, { role: 'assistant', text: 'Why was part of it kept?' }, { role: 'user', text: said }] });
  const a = await viaWorker(one, () => P('create_expense', { amount: 300, method: 'cash', category: 'pool', house_id: 'h1', description: 'Pool chemicals', date: '2026-11-29' }));
  assert.deepEqual(ready(a.json), ['create_expense:300']); askedAgain(a.json, 'kept_note');
  const said2 = 'Paid 450 cash for pool chemicals at Blau today';
  const two = intakeBody(said2, { context: ctxWith([W_ROSSI]), draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: null, kept: null }, draftKind: 'security_deposit', typedWhileOpen: 'kept', askedFields: ['kept'], questionsAsked: 1,
    messages: [{ role: 'user', text: 'Gave the Rossis their security deposit back but kept some' }, { role: 'assistant', text: 'How much of it was kept?' }, { role: 'user', text: said2 }] });
  const b = await viaWorker(two, () => P('create_expense', { amount: 450, method: 'cash', category: 'pool', house_id: 'h1', description: 'Pool chemicals', date: '2026-11-29' }));
  assert.deepEqual(ready(b.json), ['create_expense:450']); askedAgain(b.json, 'kept');
});

test('dep3: "no, we kept 2,000" on a card is what was kept; a figure that could be either is asked about', async () => {
  const onCard = said => intakeBody(said, { context: ctxWith([W_ROSSI]), draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 25000, kept: 0 }, draftKind: 'security_deposit',
    messages: [{ role: 'user', text: 'Gave the Rossis their security deposit back, 25,000' }, { role: 'assistant', text: '(showed a card to confirm: Security deposit settled · Rossi family · Blau)' }, { role: 'user', text: said }] });
  const a = await viaWorker(onCard('no, we kept 2,000 for the broken towels'), () => P('create_expense', { vendor: 'Rossi family', amount: 2000, description: 'broken towels', method: 'transfer' }, { revises_draft: true }));
  const f = a.json.proposal.fields;
  assert.equal(a.json.proposal.kind, 'security_deposit');
  assert.deepEqual([f.kept, f.kept_note], [2000, 'broken towels']);
  assert.ok(f.amount == null || f.amount === 23000, 'given back follows from what was held: ' + f.amount);
  const b = await viaWorker(onCard('no, it was 2,000'), () => P('create_expense', { vendor: 'Rossi family', amount: 2000 }, { revises_draft: true }));
  const text = JSON.stringify(b.json);
  assert.match(text, /what was kept, or what was given back\?/, 'asked: ' + text);
  assert.ok(!(b.json.proposal && b.json.proposal.kind === 'security_deposit' && b.json.proposal.fields.amount === 2000), '2,000 is not taken as given back');
});

// the review of these corrections (3 December 2026)
const askedKept = (said, field, question, draft) => intakeBody(said, { context: ctxWith([W_ROSSI]), draft: Object.assign({ booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: null, kept: null }, draft || {}), draftKind: 'security_deposit', typedWhileOpen: field, askedFields: [field], questionsAsked: 1,
  messages: [{ role: 'user', text: 'Gave the Rossis their security deposit back but kept some' }, { role: 'assistant', text: question }, { role: 'user', text: said }] });

test('review 2: the answer to the open deposit question stays on the deposit card, with or without a deposit word', async () => {
  const a = await viaWorker(askedKept('2,000 for the broken towels', 'kept', 'How much of it was kept?'), () => P('create_expense', { amount: 2000, description: 'broken towels', date: '2026-11-29' }));
  assert.deepEqual(kinds(a.json), ['security_deposit:null'], 'no expense card');
  assert.deepEqual([a.json.proposal.fields.kept, a.json.proposal.fields.kept_note], [2000, 'broken towels']);
  const b = await viaWorker(askedKept('2,000 for the damage to the terrace', 'kept', 'How much of it was kept?'), () => P('record_payment', { amount: 2000, description: 'damage to the terrace', date: '2026-11-29' }));
  assert.equal(b.json.proposal.kind, 'security_deposit', 'no payment card');
  assert.deepEqual([b.json.proposal.fields.kept, b.json.proposal.fields.kept_note], [2000, 'damage to the terrace']);
  const c = await viaWorker(askedHow('25,000 by transfer, the rent comes next week'), () => P('record_payment', { amount: 25000, method: 'transfer', date: '2026-11-29' }));
  assert.deepEqual(kinds(c.json), ['security_deposit:25000'], 'the rent still to come does not make this answer rent');
});

test('review 2: a correction the model marks on a waiting "arrived" card changes that card, whatever words it has', async () => {
  for (const [said, f] of [['It was 20,000 in cash', { amount: 20000, method: 'cash' }], ['Make it 20,000', { amount: 20000 }], ['Sorry, 20,000 by transfer', { amount: 20000, method: 'transfer' }]]) {
    const body = intakeBody(said, { context: ctxWith([W_SMITH]), draft: { booking_id: 's1', guest_name: 'Smith family', deposit_step: 'received', amount: 25000, method: 'transfer', date: '2026-11-29' }, draftKind: 'security_deposit',
      messages: [{ role: 'user', text: 'The Smiths paid their 25,000 security deposit by transfer' }, { role: 'assistant', text: '(showed a card to confirm: Security deposit received · Smith family · Blau)' }, { role: 'user', text: said }] });
    const r = await viaWorker(body, () => P('record_payment', Object.assign({ guest_name: 'Smith family', booking_id: 's1' }, f), { revises_draft: true }));
    assert.deepEqual(kinds(r.json), ['security_deposit:20000'], said);
    assert.equal(r.json.proposal.fields.method, f.method || 'transfer', said);
    assert.equal(r.json.proposal.revises_open_card, true, 'it replaces the waiting card');
  }
});

test('review 2: a cause the model files as an expense with no amount is the reason on the deposit card; a denial never is', async () => {
  const said = '2 wine glasses and the glass table were broken';
  const a = await viaWorker(askedKept(said, 'kept_note', 'Why was part of it kept?', { amount: 23000, kept: 2000 }), () => P('create_expense', { description: said, date: '2026-11-29' }));
  assert.equal(a.json.proposal.kind, 'security_deposit', 'the deposit card is not lost');
  assert.deepEqual([a.json.proposal.fields.kept, a.json.proposal.fields.kept_note], [2000, said]);
  const no = 'Actually nothing was kept, they got all of it back';
  const b = await viaWorker(askedKept(no, 'kept_note', 'Why was part of it kept?', { amount: 23000, kept: 2000 }), () => P('create_expense', { description: no, date: '2026-11-29' }));
  assert.notEqual((b.json.proposal.fields || {}).kept_note, no, 'a denial is not why 2,000 was kept');
});

// the review of the second correction (3 December 2026): his words and the open question decide, never the kind, the
// category or the label the model chose
test('review 3: the answer to "How much of it was kept?" stays on the deposit card whatever category the model gives; "extra" or "also" in a cause do not make it new', async () => {
  for (const [said, f] of [
    ['2,000 for the broken towels', { amount: 2000, description: 'broken towels', category: 'laundry_linen' }],
    ['2,000 for the extra cleaning after the party', { amount: 2000, description: 'extra cleaning after the party' }],
    ['2,000 for the extra cleaning after the party', { amount: 2000, description: 'extra cleaning after the party', category: 'cleaning' }],
    ['2,000, they also broke a lamp', { amount: 2000, description: 'broken lamp' }],
    ['We kept 2,000 for the damage to the terrace', { amount: 2000, description: 'damage to the terrace', category: 'maintenance_repairs' }],
  ]) {
    const r = await viaWorker(askedKept(said, 'kept', 'How much of it was kept?'), () => P('create_expense', f));
    assert.deepEqual(kinds(r.json), ['security_deposit:null'], said + ': no expense card');
    assert.deepEqual([r.json.proposal.fields.kept, r.json.proposal.fields.kept_note], [2000, f.description], said);
  }
  // "How much arrived?": a villa the model guessed, that he did not name, does not make the answer a payment
  const a = await viaWorker(askedHow('25,000 by transfer this morning'), () => P('record_payment', { amount: 25000, method: 'transfer', house_id: 'h-sol' }));
  assert.deepEqual(kinds(a.json), ['security_deposit:25000']);
});

test('review 3: "no, we kept 2,000 for the broken towels" on a waiting card is what was kept, also when the model gives the expense a category', async () => {
  const said = 'no, we kept 2,000 for the broken towels';
  for (const category of ['laundry_linen', 'maintenance_repairs', 'cleaning']) {
    const body = intakeBody(said, { context: ctxWith([W_ROSSI]), draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 25000, kept: 0 }, draftKind: 'security_deposit',
      messages: [{ role: 'user', text: 'Gave the Rossis their security deposit back, 25,000' }, { role: 'assistant', text: '(showed a card to confirm: Security deposit settled · Rossi family · Blau)' }, { role: 'user', text: said }] });
    const r = await viaWorker(body, () => P('create_expense', { vendor: 'Rossi family', amount: 2000, description: 'broken towels', method: 'transfer', category }, { revises_draft: true }));
    const f = r.json.proposal.fields;
    assert.equal(r.json.proposal.kind, 'security_deposit', category);
    assert.deepEqual([f.kept, f.kept_note], [2000, 'broken towels'], category);
    assert.ok(f.amount == null || f.amount === 23000, 'given back follows from what was held: ' + f.amount);
    assert.equal(r.json.proposal.revises_open_card, true, 'it replaces the waiting card');
  }
});

test('review 3: a correction of only the way or the day on a waiting "arrived" card changes that card', async () => {
  for (const [said, f, want] of [['Not by transfer, it was cash.', { method: 'cash' }, { method: 'cash', date: '2026-11-29' }], ['It arrived yesterday, not today.', { date: '2026-11-28' }, { method: 'transfer', date: '2026-11-28' }]]) {
    const body = intakeBody(said, { context: ctxWith([W_SMITH]), draft: { booking_id: 's1', guest_name: 'Smith family', deposit_step: 'received', amount: 25000, method: 'transfer', date: '2026-11-29' }, draftKind: 'security_deposit',
      messages: [{ role: 'user', text: 'The Smiths paid their 25,000 security deposit by transfer' }, { role: 'assistant', text: '(showed a card to confirm: Security deposit received · Smith family · Blau)' }, { role: 'user', text: said }] });
    const r = await viaWorker(body, () => P('record_payment', Object.assign({ booking_id: 's1', guest_name: 'Smith family' }, f), { revises_draft: true }));
    const p = r.json.proposal;
    assert.deepEqual([p.kind, p.fields.amount, p.fields.method, p.fields.date, p.revises_open_card], ['security_deposit', 25000, want.method, want.date, true], said);
  }
});

test('review 3: a reason that splits what was kept ("1,500 for the broken lamp and 500 for the cleaning") is the reason; the 2,000 kept stays', async () => {
  const said = '1,500 for the broken lamp and 500 for the cleaning';
  const r = await viaWorker(askedKept('Answer to "Why was part of it kept?" (kept_note): ' + said, 'kept_note', 'Why was part of it kept?', { amount: 23000, kept: 2000 }), () => P('create_expense', { amount: 1500, description: 'broken lamp' }));
  const p = r.json.proposal;
  assert.deepEqual(kinds(r.json), ['security_deposit:23000'], 'no expense card of 1,500');
  assert.equal(p.fields.kept, 2000);
  assert.match(p.fields.kept_note || '', /broken lamp/);
});

test('review 3: his words name another thing: a purchase, another payee, another villa or rent is its own card, whatever the model says', async () => {
  const houses2 = [{ id: 'h1', name: 'Can Blau', short: 'Blau' }, { id: 'h2', name: 'Villa Sol', short: 'Sol' }];
  const ctx2 = Object.assign({}, ctxWith([W_ROSSI]), { houses: houses2, people: [{ id: 'p1', name: 'Maria', role: 'cleaner' }] });
  const kept = said => intakeBody(said, { context: ctx2, draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: null, kept: null }, draftKind: 'security_deposit', typedWhileOpen: 'kept', askedFields: ['kept'], questionsAsked: 1,
    messages: [{ role: 'user', text: 'Gave the Rossis their security deposit back but kept some' }, { role: 'assistant', text: 'How much of it was kept?' }, { role: 'user', text: said }] });
  for (const [said, f] of [
    ['Paid 450 cash for pool chemicals today', { amount: 450, method: 'cash', description: 'Pool chemicals' }],
    ['Bought new towels for 300', { amount: 300, description: 'new towels' }],
    ['Maria was 300 for the cleaning', { amount: 300, vendor: 'Maria', description: 'cleaning' }],
    ['300 for the pool at Sol', { amount: 300, description: 'pool' }],
  ]) {
    const r = await viaWorker(kept(said), () => P('create_expense', f));
    assert.deepEqual(ready(r.json), ['create_expense:' + f.amount], said + ' is an expense of its own: ' + JSON.stringify(r.json.proposals)); askedAgain(r.json, 'kept');
  }
  const rent = await viaWorker(askedHow('50,000 of the rent came in by transfer'), () => P('record_payment', { amount: 50000, method: 'transfer' }));
  kindAskedFirst(rent.json, 50000, 'amount', 'rent in his words, with no label from the model');
});

// the review of the third correction (3 December 2026). Each of these failed on the third correction
// (fix7/deposits3.patch on ab02ad5).
const W_SMITH25 = sent('s1', 'Smith family', '2026-11-27', '2026-12-11', { deposit_cents: 2500000 });
const waitingBack = said => intakeBody(said, { context: ctxWith([W_ROSSI]), draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 25000, kept: 0 }, draftKind: 'security_deposit',
  messages: [{ role: 'user', text: 'Gave the Rossis their security deposit back, all 25,000' }, { role: 'assistant', text: 'Here it is to confirm.' }, { role: 'user', text: said }] });
const waitingIn = said => intakeBody(said, { context: ctxWith([W_SMITH25]), draft: { booking_id: 's1', guest_name: 'Smith family', deposit_step: 'received', amount: 25000, method: 'transfer' }, draftKind: 'security_deposit',
  messages: [{ role: 'user', text: 'The Smiths security deposit of 25,000 arrived by transfer' }, { role: 'assistant', text: 'Here it is to confirm.' }, { role: 'user', text: said }] });

test('review 4: while a deposit card waits, an expense the model does not mark as a correction is its own card; a stray "kept", "returned", "deposit", "paid" or a denial does not fold it', async () => {
  for (const [said, f] of [
    ['Returned the rental car, 90 for fuel', { vendor: 'Hertz', amount: 90, category: 'other', house_id: 'h1', description: 'fuel' }],
    ['Kept the receipt: 120 for cleaning products at Blau', { vendor: 'Mercadona', amount: 120, category: 'cleaning', house_id: 'h1', description: 'cleaning products' }],
    ['Paid the 500 deposit for the boat hire on Saturday', { vendor: 'Ibiza Boats', amount: 500, category: 'other', house_id: 'h1', description: 'boat hire deposit' }],
    ['No, that is not the deposit, it is fuel for the car', { vendor: 'Hertz', amount: 90, category: 'other', house_id: 'h1', description: 'fuel' }],
    ['Neither, it has nothing to do with the security deposit. It is an expense.', { vendor: 'Hertz', amount: 90, category: 'other', house_id: 'h1', description: 'fuel' }],
  ]) {
    const r = await viaWorker(waitingBack(said), () => P('create_expense', f));
    assert.equal(r.json.proposal.kind, 'create_expense', said + ': ' + JSON.stringify(r.json.proposal));
  }
  for (const [said, f] of [['Paid 300 cash', { amount: 300, method: 'cash', house_id: 'h1', vendor: 'cleaner', category: 'cleaning' }], ['Paid 1,200 by card yesterday', { amount: 1200, method: 'card', date: '2026-11-28', house_id: 'h1', vendor: 'pool service', category: 'pool' }], ['Paid 80 cash today', { amount: 80, method: 'cash', house_id: 'h1', vendor: 'gardener', category: 'garden' }]]) {
    const r = await viaWorker(waitingIn(said), () => P('create_expense', f));
    assert.deepEqual(kinds(r.json), ['create_expense:' + f.amount], said + ' is an expense, not a second deposit card');
  }
  // a correction he types on the waiting card, that the model does not mark, still changes that card and keeps its draft
  const c = await viaWorker(waitingIn('No, it was 20,000'), () => P('record_payment', { amount: 20000 }));
  const p = c.json.proposal;
  assert.deepEqual([p.kind, p.fields.amount, p.fields.method, p.revises_open_card], ['security_deposit', 20000, 'transfer', true]);
});

test('review 4: the answer to "How much of it was kept?" is what was kept; "except", "apart from", "sauf", "außer", "held back" or "did not get ... back" do not make it given back', async () => {
  for (const [said, language] of [
    ['We held back 2,000 for the broken towels', 'English'], ['Gave back everything except 2,000 for the towels', 'English'], ['All of it went back apart from 2,000', 'English'],
    ['They did not get 2,000 back, for the towels', 'English'], ['On a tout rendu sauf 2 000 pour les serviettes', 'French'], ['Alles zurückgegeben außer 2.000 für die Handtücher', 'German'],
    ['Alles terugbetaald behalve 2.000 voor de handdoeken', 'Dutch'], ['Se lo devolvimos todo excepto 2.000 por las toallas', 'Spanish'], ['2,000, the rest went back to them', 'English'],
  ]) {
    const body = askedKept(said, 'kept', 'How much of it was kept?');
    body.context = Object.assign({}, body.context, { language });
    const r = await viaWorker(body, () => P('create_expense', { amount: 2000, description: 'towels', category: 'laundry_linen' }));
    const f = r.json.proposal.fields;
    assert.deepEqual([r.json.proposal.kind, f.kept], ['security_deposit', 2000], said + ': ' + JSON.stringify(f));
    assert.ok(f.amount == null || f.amount === 23000, said + ': given back ' + f.amount);
  }
  // the same words on a waiting card he corrects
  const body = intakeBody('no, we gave back everything except 2,000 for the towels', { context: ctxWith([W_ROSSI]), draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 25000, kept: 0 }, draftKind: 'security_deposit',
    messages: [{ role: 'user', text: 'Gave the Rossis their security deposit back, 25,000' }, { role: 'assistant', text: 'Here it is to confirm.' }, { role: 'user', text: 'no, we gave back everything except 2,000 for the towels' }] });
  const w = await viaWorker(body, () => P('create_expense', { vendor: 'Rossi family', amount: 2000, description: 'towels' }, { revises_draft: true }));
  assert.deepEqual([w.json.proposal.kind, w.json.proposal.fields.kept], ['security_deposit', 2000]);
  // words right at the figure still say which: "23,000 went back" is what went back
  const back = await viaWorker(askedKept('23,000 went back to them', 'kept', 'How much of it was kept?'), () => P('create_expense', { amount: 23000 }));
  assert.deepEqual([back.json.proposal.fields.amount, back.json.proposal.fields.kept], [23000, 2000]);
});

test('review 4: to "Why was part of it kept?" a cause with "whole ... back", "nothing", "no", "kein", "geen", "aucun", "wrong" or "instead" in it is the reason; only a reply that as a whole denies is not', async () => {
  const causes = ['they broke the whole back fence', 'the entire back terrace was damaged', 'all the back windows were smashed', 'nothing works in the kitchen any more, they broke the oven',
    'the wrong detergent ruined the sofa', 'stains on the sofa instead of a clean house', 'no limpiaron nada y rompieron dos sillas', 'aucun ménage fait, et la télé cassée', 'kein Handtuch mehr da, alle weg', 'geen handdoeken meer, alles kwijt'];
  const state = { mode: 'gathering', kind: 'security_deposit', draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 23000, kept: 2000 }, asked: ['kept', 'kept_note'], skipped: [], field: 'kept_note', lastQuestion: 'Why was part of it kept?', questions: 2 };
  const body = said => intakeBody(said, { context: ctxWith([W_ROSSI]), state, messages: [{ role: 'user', text: 'Gave the Rossis their security deposit back, kept 2,000' }, { role: 'assistant', text: 'Why was part of it kept?' }, { role: 'user', text: said }] });
  for (const said of causes) for (const f of [{ amount: 2000, description: said, category: 'maintenance_repairs' }, { description: said, category: 'maintenance_repairs' }]) {
    const r = await viaWorker(body(said), () => P('create_expense', f));
    const p = r.json.proposal;
    assert.deepEqual([p.kind, p.fields.kept, p.question], ['security_deposit', 2000, null], said + ' (model ' + JSON.stringify(f) + ')');
    assert.ok(p.fields.kept_note && p.fields.kept_note.length > 10 && said.endsWith(p.fields.kept_note), said + ' is the reason: ' + p.fields.kept_note);
  }
  for (const said of ['Actually nothing was kept, they got all of it back', 'No, they got everything back', 'we kept nothing in the end']) {
    const r = await viaWorker(body(said), () => P('create_expense', { description: said }));
    assert.notEqual((r.json.proposal.fields || {}).kept_note, said, said + ' is not why 2,000 was kept');
  }
});

test('review 4: to "How much arrived?" a figure set apart from the rent ("on top of the rent", "zusätzlich zur Miete", "los van de huur") is the deposit; rent said of the figure is not', async () => {
  for (const [said, language] of [['25,000 on top of the rent', 'English'], ['25.000 zusätzlich zur Miete', 'German'], ['25.000 los van de huur', 'Dutch'], ['25,000 besides the balance', 'English']]) {
    const body = askedHow(said); body.context = Object.assign({}, body.context, { language });
    const r = await viaWorker(body, () => P('record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 25000, method: 'transfer' }));
    assert.deepEqual(kinds(r.json), ['security_deposit:25000'], said);
  }
  for (const said of ['Received 50,000 by transfer for the rent', '50,000 of the rent, on top of the deposit']) {
    const r = await viaWorker(askedHow(said), () => P('record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 50000, method: 'transfer' }));
    kindAskedFirst(r.json, 50000, 'amount', said);
  }
});

test('review 4: "Is the 3000 € what was kept, or what was given back?" is asked with one-tap buttons on a field of its own, and the answer goes to that figure, never into the reason', async () => {
  const state0 = { mode: 'gathering', kind: 'security_deposit', draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 23000, kept: 2000 }, asked: ['kept', 'kept_note'], skipped: [], field: 'kept_note', lastQuestion: 'Why was part of it kept?', questions: 2 };
  const t1 = '3,000 for the broken glass table';
  const m1 = [{ role: 'user', text: 'Gave the Rossis their security deposit back, kept 2,000' }, { role: 'assistant', text: 'Why was part of it kept?' }, { role: 'user', text: t1 }];
  const r1 = await viaWorker(intakeBody(t1, { context: ctxWith([W_ROSSI]), state: state0, messages: m1 }), () => P('create_expense', { amount: 3000, description: 'broken glass table', category: 'maintenance_repairs' }));
  const q = r1.json.proposal.question;
  assert.equal(r1.json.proposal.kind, 'answer', 'nothing changes on the card yet');
  assert.deepEqual([q && q.field, (q && q.options || []).map(o => o.id)], ['kept_or_back', ['kept', 'back']]);
  assert.match(r1.json.proposal.reply, /3,000 € what was kept, or what was given back\?/);
  assert.equal(r1.json.state.field, 'kept_or_back', 'the open field is no longer "Why was part of it kept?"');
  for (const [language, t2] of [['English', 'kept'], ['English', 'what was kept'], ['Spanish', 'lo que se retuvo'], ['French', 'ce qui a été gardé'], ['German', 'einbehalten'], ['Dutch', 'ingehouden']]) {
    const m2 = m1.concat([{ role: 'assistant', text: r1.json.proposal.reply }, { role: 'user', text: t2 }]);
    const r2 = await viaWorker(intakeBody(t2, { context: Object.assign({}, ctxWith([W_ROSSI]), { language }), state: r1.json.state, messages: m2 }), () => P('security_deposit', { booking_id: 's2', deposit_step: 'returned', kept: 2000, kept_note: t2 }));
    const p = r2.json.proposal;
    assert.deepEqual([p.kind, p.fields.kept], ['security_deposit', 3000], t2 + ': ' + JSON.stringify(p.fields));
    assert.match(p.fields.kept_note || '', /broken glass table/, t2);
    assert.equal(r2.net.model().length, 0, t2 + ' needs no model call');
  }
  // the model reads a reply with a figure: the old 23,000 given back does not stay beside the 3,000 kept
  const t3 = 'the 3,000 was kept';
  const r3 = await viaWorker(intakeBody(t3, { context: ctxWith([W_ROSSI]), state: r1.json.state, messages: m1.concat([{ role: 'assistant', text: r1.json.proposal.reply }, { role: 'user', text: t3 }]) }), () => P('security_deposit', { booking_id: 's2', deposit_step: 'returned', kept: 3000, kept_note: 'broken glass table' }));
  assert.deepEqual([r3.json.proposal.fields.kept, r3.json.proposal.fields.amount], [3000, null]);
  // a reply that says neither: asked again, with its buttons, and the figure is still remembered
  const t4 = 'hmm, the table';
  const r4 = await viaWorker(intakeBody(t4, { context: ctxWith([W_ROSSI]), state: r1.json.state, messages: m1.concat([{ role: 'assistant', text: r1.json.proposal.reply }, { role: 'user', text: t4 }]) }), () => P('security_deposit', { booking_id: 's2', deposit_step: 'returned', kept_note: 'the table' }));
  const q4 = r4.json.proposal.question;
  assert.deepEqual([q4 && q4.field, (q4 && q4.options || []).length, r4.json.state.field, r4.json.state.pending && r4.json.state.pending.amount], ['kept_or_back', 2, 'kept_or_back', 3000]);
  // a tap on "Given back"
  const tap = await viaWorker(intakeBody('Given back', { context: ctxWith([W_ROSSI]), state: r1.json.state, messages: m1.concat([{ role: 'assistant', text: r1.json.proposal.reply }, { role: 'user', text: 'Answer to "Is the 3000 € what was kept, or what was given back?" (kept_or_back): Given back' }]), answerField: 'kept_or_back', answerValue: 'back' }), () => P('answer', {}));
  assert.deepEqual([tap.json.proposal.kind, tap.json.proposal.fields.amount, tap.json.proposal.fields.kept], ['security_deposit', 3000, 22000]);
  // on a waiting card, the card the answer makes replaces it
  const said = 'no, it was 2,000';
  const w1 = await viaWorker(intakeBody(said, { context: ctxWith([W_ROSSI]), draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 25000, kept: 0 }, draftKind: 'security_deposit',
    messages: [{ role: 'user', text: 'Gave the Rossis their security deposit back, 25,000' }, { role: 'assistant', text: 'Here it is to confirm.' }, { role: 'user', text: said }] }), () => P('create_expense', { vendor: 'Rossi family', amount: 2000 }, { revises_draft: true }));
  assert.equal(w1.json.proposal.question.field, 'kept_or_back');
  const w2 = await viaWorker(intakeBody('Kept', { context: ctxWith([W_ROSSI]), state: w1.json.state, messages: [{ role: 'user', text: said }, { role: 'assistant', text: w1.json.proposal.reply }, { role: 'user', text: 'Kept' }], answerField: 'kept_or_back', answerValue: 'kept' }), () => P('answer', {}));
  assert.deepEqual([w2.json.proposal.kind, w2.json.proposal.fields.kept, w2.json.proposal.revises_open_card], ['security_deposit', 2000, true]);
});

// ---------------------------------------------------------------- the chat screen
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const held = d => ({ deposit_received_on: plus(d), deposit_received_cents: 2500000, deposit_method: 'transfer' });
const row = (id, guest, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'confirmed', friend: false, arrival: plus(a), departure: plus(d), rent_cents: 9600000, commission_bps: null, commission_cents: 0, deposit_cents: 2500000, payments: [], extras: [], source: 'chat', guest_count: 4 }, D7, more || {});
let next = null;
// chat lines saved before 2 December 2026, 20:01, as they were stored then: a copy of the old values, none of the new
const oldLine = (n, at, id, guest, undo) => ({ id: '00000000-0000-4000-8000-00000000f00' + n, created_at: at, workspace_id: WS, user_id: USER.id, role: 'app', kind: 'saved', house_id: null, chat_id: null, body: { chip: 'Changed · ' + guest, ref: { type: 'booking', id, undo }, text: '' } });
const app = await bootApp({ intake: () => next(), tables: { bookings: [
  row('p1', 'Perez family', 10, 17, { deposit_cents: 0 }), row('q1', 'Quinn family', -10, -2, held(-12)), row('r1', 'Ruiz family', 20, 27),
  row('n1', 'Nash family', 30, 37), row('f1', 'Ford family', -8, -1, held(-9)), row('y1', 'Young family', 40, 47),
  row('g1', 'Gil family', 60, 67), row('k1', 'Klein family', 100, 107), row('o1', 'Ortiz family', 120, 127, { guest_count: 10 }), row('o2', 'Olsen family', 130, 137, { guest_count: 12 })],
  messages: [oldLine(1, '2026-12-01T10:00:00.000Z', 'o1', 'Ortiz family', { guest_count: 8 }), oldLine(2, '2026-12-01T10:05:00.000Z', 'o2', 'Olsen family', { guest_count: 8 }), oldLine(3, '2026-12-01T10:10:00.000Z', 'o2', 'Olsen family', { guest_count: 10 })] } });
const db = await site('db.js');
after(() => app.close());

const toast = () => (app.$('.toast') || {}).textContent || '';
const cur = () => app.cards().slice(-1)[0];
const rowOf = (c, label) => [...c.querySelectorAll('.fld')].find(f => ((f.querySelector('.k') || {}).textContent || '').trim() === label);
const val = label => { const r = rowOf(cur(), label); return r ? r.querySelector('.v').textContent.trim() : null; };
const bookingOf = id => app.db.bookings.find(b => b.id === id);
async function show(proposal) { next = () => proposal; const n = app.cards().length; await app.send('next'); await app.until(() => app.cards().length > n, 'the card'); await app.idle(); }
async function edit(label, value) {
  app.click(rowOf(cur(), label));
  const box = await app.until(() => cur().querySelector('input.input'), 'the box of ' + label);
  box.value = value; box.dispatchEvent(new app.win.Event('blur'));
  await app.until(() => !cur().querySelector('input.input'), 'the box closed'); await app.sleep(40);
}
async function confirm() { app.click(cur().querySelector('.btn.primary')); await app.sleep(100); }
async function discard() { app.click(app.cardButton(cur(), /^Discard$/)); await app.sleep(40); }
const refused = re => app.until(() => re.test(toast()), 'the refusal ' + re);
const lineButton = (chipRe, btnRe) => { const chip = app.$$('.savedchip').filter(b => chipRe.test(b.textContent)).pop(); const msg = chip && chip.closest('.msg'); return msg ? [...msg.querySelectorAll('button')].find(b => btnRe.test((b.textContent || '').trim())) : null; };
async function tap(chipRe, btnRe) { app.click(await app.until(() => lineButton(chipRe, btnRe), btnRe + ' on ' + chipRe)); await app.sleep(150); }
const dep = (id, step, more) => card('security_deposit', Object.assign({ booking_id: id, deposit_step: step, date: T }, more || {}), 'Security deposit · ' + id);
const sheet = async (id, patch) => { await db.update('bookings', id, patch); await app.sleep(200); };   // what the stay sheet or the booking form writes

test('review 4: a question the Worker asks with buttons while a card waits shows its buttons, and a tap answers that field', async () => {
  await show(dep('n1', 'returned', { amount: 25000, kept: 0 }));
  const opts = [{ id: 'kept', label: 'Kept' }, { id: 'back', label: 'Given back' }];
  next = () => ({ proposal: { kind: 'answer', reply: 'Is the 2000 € what was kept, or what was given back?', summary: '', done: true, confidence: 1, question: { field: 'kept_or_back', text: 'Is the 2000 € what was kept, or what was given back?', options: opts }, fields: {}, field_sources: [], unresolved: [] },
    state: { mode: 'gathering', kind: 'security_deposit', draft: { booking_id: 'n1', deposit_step: 'returned', amount: 25000, kept: 0 }, asked: ['kept_or_back'], skipped: [], field: 'kept_or_back', questions: 1, pending: { amount: 2000, waiting: true } } });
  await app.send('no, it was 2,000');
  const chip = await app.until(() => app.$$('button.chip').find(b => (b.textContent || '').trim() === 'Kept'), 'the Kept button');
  next = () => dep('n1', 'returned', { amount: null, kept: 2000 });
  const n = app.log.intake.length;
  app.click(chip);
  await app.until(() => app.log.intake.length > n, 'the tap sent');
  const body = app.log.intake[app.log.intake.length - 1];
  assert.deepEqual([body.answerField, body.answerValue, body.state && body.state.field], ['kept_or_back', 'kept', 'kept_or_back']);
  await app.idle(); await discard();
});

test('dep13: Put it back writes what the check worked out on the stay as it is now, not the old copy', async () => {
  await show(dep('p1', 'received', { amount: 25000, method: 'transfer' })); await confirm();
  await app.until(() => bookingOf('p1').deposit_received_cents === 2500000, 'arrived');
  assert.equal(bookingOf('p1').deposit_cents, 2500000, 'none was agreed: what arrived is the deposit');
  await tap(/Security deposit received €25\.000 · Perez family/, /^Undo this$/); await app.until(() => bookingOf('p1').deposit_received_on === null, 'taken back');
  await sheet('p1', { deposit_cents: 3000000 });                         // the booking form: 30,000 agreed since
  await tap(/Security deposit received €25\.000 · Perez family/, /^Put it back$/);
  await app.until(() => bookingOf('p1').deposit_received_on, 'put back');
  assert.deepEqual([bookingOf('p1').deposit_cents, bookingOf('p1').deposit_received_cents], [3000000, 2500000], 'the 30,000 agreed since stays');
});

test('dep7: Undo changes a record only while it still holds what the line wrote; otherwise it says what is recorded now', async () => {
  // a settlement made again on the stay sheet after the chat's
  await show(dep('q1', 'returned', { amount: null, kept: 3000, kept_note: 'broken lamp' })); await confirm();
  await app.until(() => bookingOf('q1').deposit_kept_cents === 300000, 'settled');
  const qb = bookingOf('q1');
  await sheet('q1', D.depositNotSettled());
  await sheet('q1', D.depositSettled(Object.assign({}, qb, D.depositNotSettled()), { on: plus(-1), keptCents: 150000, note: 'two towels' }).patch);
  await tap(/Security deposit settled, kept €3\.000 · Quinn family/, /^Undo this$/);
  await refused(/This stay was changed after this line\. Its security deposit is settled: .*€1\.500 kept\. Nothing was changed\./);
  assert.deepEqual([bookingOf('q1').deposit_returned_on, bookingOf('q1').deposit_kept_cents, bookingOf('q1').deposit_kept_note], [plus(-1), 150000, 'two towels']);
  // an arrival recorded again on the stay sheet
  await show(dep('r1', 'received', { amount: 25000, method: 'transfer' })); await confirm();
  await app.until(() => bookingOf('r1').deposit_received_cents === 2500000, 'arrived');
  await sheet('r1', D.depositNotReceived());
  await sheet('r1', D.depositReceived(bookingOf('r1'), { on: plus(-3), cents: 2000000, method: 'cash' }).patch);
  await tap(/Security deposit received €25\.000 · Ruiz family/, /^Undo this$/);
  await refused(/It holds a security deposit of €20\.000/);
  assert.deepEqual([bookingOf('r1').deposit_received_cents, bookingOf('r1').deposit_method], [2000000, 'cash']);
  // any change with an Undo, not only deposits
  await show(card('update_booking', { booking_id: 'g1', guest_count: 6 }, 'Gil family: 6 guests')); await confirm();
  await app.until(() => bookingOf('g1').guest_count === 6, 'changed');
  await sheet('g1', { guest_count: 8 });
  await tap(/Changed · Gil family/, /^Undo this$/);
  await refused(/This was changed after this line\. Now Guests: 8\. Nothing was changed\./);
  assert.equal(bookingOf('g1').guest_count, 8);
});

test('dep8: Undo of a cancellation checks the nights: a family booked on them since is not doubled', async () => {
  await show(card('update_booking', { booking_id: 'k1', status: 'cancelled' }, 'Cancel the Klein stay')); await confirm();
  await app.until(() => bookingOf('k1').status === 'cancelled', 'cancelled');
  await show(card('create_booking', { house_id: HOUSE, arrival: plus(100), departure: plus(107), guest_name: 'Weber family', friend: false, rent: 90000, status: 'confirmed' }, 'Weber family')); await confirm();
  await app.until(() => app.db.bookings.some(b => b.guest_name === 'Weber family' && !b.deleted_at), 'the Webers booked');
  await tap(/Changed · Klein family/, /^Undo this$/);
  await refused(/Those nights are taken now by Weber family\. Change that stay first\./);
  assert.equal(bookingOf('k1').status, 'cancelled', 'two families are not confirmed on the same nights');
});

test('dep14: a minus amount typed on an "arrived" card is refused, never written as another figure', async () => {
  await show(dep('n1', 'received', { amount: 25000, method: 'transfer' }));
  await edit('Arrived', '-25000');
  await confirm(); await refused(/Type the amount as a plain number/);
  assert.equal(bookingOf('n1').deposit_received_on, null, 'nothing written');
  await discard();
});

test('dep9: a deposit given back, or arrived, on a day still to come is refused on the card', async () => {
  const before = D.depositsSummary(app.db.bookings, T, 30).heldCents;
  await show(dep('f1', 'returned', { amount: 25000, kept: 0, date: plus(6) })); await confirm();
  await refused(/still to come/);
  assert.equal(bookingOf('f1').deposit_returned_on, null);
  assert.equal(D.depositsSummary(app.db.bookings, T, 30).heldCents, before, '"You are holding" does not drop before it went back');
  await discard();
  await show(dep('y1', 'received', { amount: 25000, method: 'transfer', date: plus(3) })); await confirm();
  await refused(/still to come/);
  assert.equal(bookingOf('y1').deposit_received_on, null);
  await discard();
});

test('review 2: a chat line saved before the app kept a copy can still be undone, but never over a newer chat change of the same field', async () => {
  const nth = async (chipRe, n) => { const chip = await app.until(() => app.$$('.savedchip').filter(b => chipRe.test(b.textContent))[n], 'line ' + n + ' of ' + chipRe); const btn = [...chip.closest('.msg').querySelectorAll('button')].find(b => /^Undo this$/.test((b.textContent || '').trim())); assert.ok(btn, 'its Undo button'); app.click(btn); await app.sleep(150); };
  await nth(/Changed · Ortiz family/, 0);
  await app.until(() => bookingOf('o1').guest_count === 8, 'the Ortiz change reversed');
  // the older Olsen line: a newer chat line changed the same field since
  await nth(/Changed · Olsen family/, 0);
  await refused(/This was changed after this line\. Now Guests: 12\. Nothing was changed\./);
  assert.equal(bookingOf('o2').guest_count, 12);
  await nth(/Changed · Olsen family/, 1);
  await app.until(() => bookingOf('o2').guest_count === 10, 'the newest Olsen change reversed');
});
