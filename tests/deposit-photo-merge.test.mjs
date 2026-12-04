// The security deposit fixes and the live-photo fixes in one tree (merge of 3 December 2026). Where the two met, both
// rules hold: the records of a photographed document still waiting (state.pending, a list) are never lost to a deposit
// question, and the deposit question's figure is never lost to that list; a spoken "caution" or "borg" that arrived is
// the security deposit, not "rent, or the security deposit?". Each test failed on the first merge of the two.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';
import { fakeNet, call, toolReply, intakeBody } from './helpers/worker.mjs';

const { buildContext, finalize, idleState, depositPending } = await site('assistant-core.js');

// the real Worker in this process: only its database and the model are played by the test
async function viaWorker(body, model) {
  const siteFetch = globalThis.fetch;
  const net = fakeNet({ model: b => toolReply(model(b)) });
  const fake = globalThis.fetch;
  globalThis.fetch = (input, init) => { const url = typeof input === 'string' ? input : input.url; return /^https:\/\/(sb\.test|api\.anthropic\.com|generativelanguage)/.test(url) ? fake(input, init) : siteFetch(input, init); };
  try { const r = await call('/ai/intake', body); assert.equal(r.status, 200, JSON.stringify(r.json)); return { json: r.json, net }; }
  finally { net.restore(); globalThis.fetch = siteFetch; }
}
const P = (kind, fields, extra) => Object.assign({ kind, reply: '', summary: '', done: true, confidence: 0.9, fields, field_sources: [], unresolved: [] }, extra || {});
const sent = (id, guest, arrival, departure, more) => Object.assign({ id, guest, house: 'Blau', villa: 'Blau', arrival, departure, status: 'confirmed', deposit_cents: 2500000, deposit_received_on: null, deposit_received_cents: null, deposit_returned_on: null, payments: [] }, more || {});
const ctxWith = bookings => Object.assign({}, intakeBody('').context, { deposits_on: true, bookings });
const W_ROSSI = sent('s2', 'Rossi family', '2026-11-01', '2026-11-15', { deposit_received_on: '2026-10-30', deposit_received_cents: 2500000 });

test('a document\'s waiting records survive "Is the 3,000 € what was kept, or what was given back?", and its figure survives them', async () => {
  // a record of the same photographed document waits behind the deposit question (a ticket of 120 for cleaning products)
  const waiting = [{ proposal: P('create_expense', { amount: 120, vendor: 'Mercadona', category: 'cleaning', method: 'card', date: '2026-11-16' }, { summary: 'Mercadona · 120 €' }), state: null }];
  const state0 = { mode: 'gathering', kind: 'security_deposit', draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 23000, kept: 2000 }, asked: ['kept', 'kept_note'], skipped: [], field: 'kept_note', lastQuestion: 'Why was part of it kept?', questions: 2, doc: true, pending: waiting };
  const t1 = '3,000 for the broken glass table';
  const m1 = [{ role: 'user', text: 'Gave the Rossis their security deposit back, kept 2,000' }, { role: 'assistant', text: 'Why was part of it kept?' }, { role: 'user', text: t1 }];
  const r1 = await viaWorker(intakeBody(t1, { context: ctxWith([W_ROSSI]), state: state0, messages: m1 }), () => P('create_expense', { amount: 3000, description: 'broken glass table', category: 'maintenance_repairs' }));
  const q = r1.json.proposal.question;
  assert.deepEqual([r1.json.proposal.kind, q && q.field], ['answer', 'kept_or_back'], JSON.stringify(r1.json.proposal));
  const st = r1.json.state;
  assert.ok(Array.isArray(st.pending) && st.pending.length === 1 && st.pending[0].proposal.fields.amount === 120, 'the ticket still waits: ' + JSON.stringify(st.pending));
  assert.equal(depositPending(st).amount, 3000, 'the 3,000 is remembered for the answer: ' + JSON.stringify(st));
  // he taps "Kept": the deposit card takes the 3,000 as kept, and the waiting ticket comes as its own card
  const m2 = m1.concat([{ role: 'assistant', text: r1.json.proposal.reply }, { role: 'user', text: 'Answer to "Is the 3000 € what was kept, or what was given back?" (kept_or_back): Kept' }]);
  const r2 = await viaWorker(intakeBody('Kept', { context: ctxWith([W_ROSSI]), state: st, messages: m2, answerField: 'kept_or_back', answerValue: 'kept' }), () => P('answer', {}));
  const all = (r2.json.proposals || [r2.json.proposal]).filter(Boolean);
  const dep = all.find(p => p.kind === 'security_deposit');
  assert.equal(dep && dep.fields.kept, 3000, 'kept 3,000: ' + JSON.stringify(all.map(p => [p.kind, p.fields])));
  const ticket = all.find(p => p.kind === 'create_expense' && p.fields.amount === 120) || ((r2.json.state && r2.json.state.pending) || []).find(x => x.proposal && x.proposal.fields.amount === 120);
  assert.ok(ticket, 'the ticket of the document is not lost: ' + JSON.stringify(r2.json));
});

test('a deposit question\'s figure in state.pending (no document waiting) is read as before', () => {
  assert.equal(depositPending({ pending: { amount: 3000 } }).amount, 3000);
  assert.equal(depositPending({ pending: [{ proposal: {} }], dep_pending: { amount: 2000 } }).amount, 2000);
  assert.deepEqual(depositPending({ pending: [{ proposal: {} }] }), {});
});

// rule A (December 2026): "caution" or "borg" alone, without "la" / "de" before it, is not his word for the security
// deposit any more (the lone-word guesses were deleted): asked "rent, or the security deposit?" with the record kept and
// no stay taken, never filed as rent
test('"Caution reçue de M. Dupont" and "Borg ontvangen van Jansen" are asked rent or security deposit, never filed as rent', () => {
  const TODAY = '2026-07-20';
  const houses = [{ id: 'h1', name: 'Can Blau', short_name: 'Blau' }, { id: 'h2', name: 'Villa Sol', short_name: 'Sol' }];
  const D7 = { deposit_received_on: null, deposit_received_cents: null, deposit_method: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deposit_kept_note: null };
  const bk = (id, guest, house, arrival, departure, extra) => Object.assign({ id, guest_name: guest, house_id: house, arrival, departure, status: 'confirmed', rent_cents: 9600000, payments: [], source: 'chat', deposit_cents: 2500000 }, D7, extra || {});
  const bookings = [bk('s1', 'Smith family', 'h1', '2026-07-04', '2026-07-18'), bk('u1', 'Young family', 'h2', '2026-07-25', '2026-08-01')];
  for (const [text, language] of [['Caution reçue de M. Dupont, 25 000', 'French'], ['Borg ontvangen van Jansen, 25.000', 'Dutch']]) {
    const ctx = buildContext({ today: TODAY, language, activeHouse: null, houses, agencies: [], bookings, expenses: [], tasks: [], facts: [], guests: [] }, []);
    const p = finalize({ kind: 'security_deposit', fields: { deposit_step: 'received', amount: 25000, method: 'transfer' }, reply: '', summary: '' }, idleState(), ctx, [{ role: 'user', text }], {}).proposal;
    assert.deepEqual([p.kind, p.fields.amount, p.done, p.question && p.question.field], ['record_payment', 25000, false, 'money_kind'], text + ': ' + JSON.stringify({ kind: p.kind, q: p.question, reply: p.reply }));
  }
  // a "deposit" that is a share of the rent is still asked (the photo fixes, pay8)
  const ctx = buildContext({ today: TODAY, language: 'Spanish', activeHouse: null, houses, agencies: [], bookings, expenses: [], tasks: [], facts: [], guests: [] }, []);
  const p = finalize({ kind: 'security_deposit', fields: { deposit_step: 'received', amount: 28800, method: 'transfer' }, reply: '', summary: '' }, idleState(), ctx, [{ role: 'user', text: 'Depósito 30% reserva, 28.800' }], {}).proposal;
  assert.notEqual(p.kind, 'security_deposit', 'asked, not filed as the security deposit: ' + JSON.stringify(p));
});

// check of the merged change, m1: a rent line labelled Deposit (the first part of the rent) never reads as the security
// deposit. The French card showed "Pour : Caution" and the Spanish one "Fianza", the words of the security deposit.
test('a payment labelled Deposit reads "Acompte" on the French card and "Señal" in Spanish, never Caution, Fianza or Borg', async () => {
  const { t } = await site('i18n.js');
  const SEC = /caution|fianza|borg|kaution|garant/i;
  const was = localStorage.getItem('casa.lang');
  try {
    for (const l of ['fr', 'es', 'nl', 'de']) { localStorage.setItem('casa.lang', l); assert.doesNotMatch(t('Deposit'), SEC, l + ': ' + t('Deposit')); }
    localStorage.setItem('casa.lang', 'fr'); assert.equal(t('Deposit'), 'Acompte');
    localStorage.setItem('casa.lang', 'es'); assert.equal(t('Deposit'), 'Señal');
  } finally { if (was == null) localStorage.removeItem('casa.lang'); else localStorage.setItem('casa.lang', was); }
  const { bootApp, card, HOUSE } = await import('./helpers/app.mjs');
  let reply = card('record_payment', { amount: 25000, guest_name: 'M DUPONT JEAN', payment_label: 'Deposit', house_id: HOUSE, date: '2026-12-01', method: 'transfer' }, 'Virement reçu 25 000 de M DUPONT JEAN');
  const app = await bootApp({ lang: 'fr', intake: () => reply });
  try {
    await app.send('Les Dupont ont versé l’acompte, 25 000');
    const c = await app.until(() => app.cards()[0], 'the card');
    await app.sleep(150);                                                   // the translator works one frame later
    const row = [...c.querySelectorAll('.fld')].map(f => ((f.querySelector('.v') || {}).textContent || '').trim());
    assert.ok(row.includes('Acompte'), 'the line reads Acompte: ' + JSON.stringify(row));
    assert.doesNotMatch(c.textContent, /Caution/, c.textContent);
    // ...and the booking card's security deposit is still the Caution, never the Acompte
    app.click(app.cardButton(c, /^(Discard|Ignorer|Annuler|Supprimer)$/) || [...c.querySelectorAll('.btn')].pop()); await app.sleep(80);
    reply = card('create_booking', { house_id: HOUSE, arrival: '2027-07-01', departure: '2027-07-08', guest_name: 'Famille Dupont', rent: 60000, deposit: 25000, status: 'confirmed', friend: false, guest_count: 8 }, 'Famille Dupont · Blau');
    await app.send('Nouvelle réservation des Dupont, caution 25 000');
    const b = await app.until(() => app.cards().find(x => x !== c && x.querySelector('.fld')), 'the booking card');
    await app.sleep(150);
    const rows = [...b.querySelectorAll('.fld')].map(f => [((f.querySelector('.k') || {}).textContent || '').trim(), ((f.querySelector('.v') || {}).textContent || '').trim()]);
    const dep = rows.find(r => /^€?25[.\s ]?000/.test(r[1]));
    assert.ok(dep && /Caution/.test(dep[0]) && !/Acompte/.test(dep[0]), 'the 25,000 row is the Caution: ' + JSON.stringify(rows));
  } finally { app.close(); }
});
