// Photos in the LIVE chat (the old assistant, /ai/intake), round 5: the four blocking items of the check of round 4
// (3 December 2026). Each test failed before its fix.
//   e1  one transfer photographed from two documents: the guest's own bank confirmation ("Hans-Peter Müller") and the
//       owner's statement ("MUELLER HANS PETER", a reference with the bank's prefix). Another spelling of the payer only
//       makes the app less sure, it never removes the check: the same stay, the same amount within three days is asked
//       "that payment, or another one?" with buttons, by the Worker and again at Confirm. Only two people with two
//       references are two payments (John's and Mary's 25,000 still are).
//   e2  two transfers of 25,000 the same day, the same payer and the same concept (the guest's bank caps one transfer):
//       the second is asked "that payment, or another one?", never refused and never called recorded.
//   e3  the same page photographed again while its first line is still asked: the line put aside is not asked a second
//       time (he is told), and 125,000 is written once, not 170,000. A line of no stay read off a photo is checked at
//       Confirm against the money of no stay already written, as a line on a stay is.
//   e4  a Discard in one chat never touches another chat's open question or its waiting lines.
// Two kinds of test: the Worker on its own (fixed "today" 2026-12-03), and the real chat screen wired to the real Worker
// (only the model is played; the screen uses the real today).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.js';
import { ENV, USER, toolReply, intakeBody } from './helpers/worker.mjs';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';
import { payerRelation } from '../site/assistant/names.js';
import { paymentTwin, refRelation } from '../site/assistant/payments.js';

// ---------- the Worker, with only the model played ----------
const SB = ENV.SUPABASE_URL;
const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } });
async function viaWorker(body, model) {
  const prev = globalThis.fetch; const pending = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === SB + '/auth/v1/user') return J(USER);
    if (url.startsWith(SB + '/rest/v1/')) { const t = url.slice((SB + '/rest/v1/').length).split('?')[0]; if (t.startsWith('rpc/')) return J({ code: 'PGRST202', message: 'no such function' }, 404); if (t === 'members') return J([{ role: 'owner' }]); return J(init && init.method && init.method !== 'GET' ? [{ id: 'x' }] : []); }
    if (url.startsWith('https://api.anthropic.com/')) { const b = JSON.parse(init.body); const name = b.tools && b.tools[0] && b.tools[0].name; return J(toolReply(name === 'file_record' ? model(b) : { candidates: [], digest: '', open_threads: [] })); }
    return prev(input, init);
  };
  try {
    const req = new Request('https://worker.test/ai/intake', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://casa.test', Authorization: 'Bearer tok' }, body: JSON.stringify(body) });
    const res = await worker.fetch(req, ENV, { waitUntil: p => pending.push(Promise.resolve(p).catch(() => {})) });
    await Promise.all(pending);
    return { status: res.status, json: await res.json() };
  } finally { globalThis.fetch = prev; }
}
const PHOTO = 'Here is a photo or PDF of a document. It may be an invoice or receipt, a booking confirmation or contract, proof of a payment I received, or something else. Work out which it is and read every field. Villa, when the document does not name one: ask me.';
const W_HOUSES = [{ id: 'h-blau', name: 'Can Blau', short: 'Blau' }, { id: 'h-roca', name: 'Can Roca', short: 'Roca' }, { id: 'h-sol', name: 'Villa Sol', short: 'Sol' }];
const wS = (id, guest, house, arrival, departure, more) => Object.assign({ id, status: 'confirmed', guest, house, villa: house, arrival, departure, check_in: '16:00', check_out: '10:00', friend: false, ops_status: 'confirmed', source: 'direct', rent: 100000 }, more || {});
const rec = (kind, fields, more) => Object.assign({ kind, reply: '', summary: '', done: true, confidence: 0.9, fields, field_sources: [], unresolved: [] }, more || {});
async function turn(model, o) {
  o = o || {};
  const body = intakeBody('', { messages: (o.thread || []).concat([{ role: 'user', text: o.text || PHOTO }]) });
  if (!o.text) body.image = { mime: 'application/pdf', data: 'JVBERi0xLjQ=' };
  Object.assign(body.context, { today: '2026-12-03', houses: W_HOUSES, bookings: o.bookings || [] }, o.ctx || {});
  if (o.state) body.state = o.state;
  if (o.tapped) body.tapped = o.tapped;
  if (o.docId) body.docId = o.docId;
  const r = await viaWorker(body, typeof model === 'function' ? model : () => model);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json;
}
const noModel = () => { throw new Error('the model was called for a tapped answer'); };
// a stay with one 25,000 line received on 2 December, written from a document (its payer and reference kept)
const stayWith = (id, guest, line) => [wS(id, guest, 'Blau', '2027-07-03', '2027-07-17', { payments: [Object.assign({ id: 'p1', label: 'Deposit', amount: 25000, received: '2026-12-02', due: '2026-12-02' }, line)] })];
const pay = (f, more) => rec('record_payment', Object.assign({ amount: 25000, date: '2026-12-02', method: 'transfer', payment_label: 'Deposit' }, f), more);
// Rule A (December 2026): money the model labels Deposit is asked "Is the X € rent, or the security deposit?" with its two
// buttons and its record kept, once nothing else is asked. He taps Rent: the card is what it was before.
const kindAsked = r => { assert.deepEqual([r.proposal.kind, r.proposal.done, r.proposal.question && r.proposal.question.field, (r.proposal.question && r.proposal.question.options || []).map(o => o.id)], ['record_payment', false, 'money_kind', ['__rent', '__security']], 'asked rent or security deposit: ' + JSON.stringify(r.proposal)); return r; };
const tapRent = (r, o) => { kindAsked(r); return turn(noModel, Object.assign({}, o || {}, { text: 'Answer to "' + r.proposal.question.text + '" (money_kind): Rent', state: r.state, tapped: { field: 'money_kind', value: '__rent' } })); };
const asked = r => [r.proposal.kind, r.proposal.question && r.proposal.question.field, (r.proposal.question && r.proposal.question.options || []).map(o => o.label)];

test('e1 (Worker): one transfer photographed from two documents is asked, whatever the spelling of the payer; two people are two payments', async () => {
  // the names as two banks print them
  assert.equal(payerRelation('Hans-Peter Müller', 'MUELLER HANS PETER'), 'same');
  assert.equal(payerRelation('Johannes van der Berg-Hollander', 'VAN DER BERG-HOLLANDER JOH'), 'same');
  assert.equal(payerRelation('Jean-Philippe Dupont-Lefèvre', 'M DUPONT LEFEVRE JEAN PHILIP'), 'part');
  assert.equal(refRelation('Villa Blau Anzahlung', 'TRANSF SEPA VILLA BLAU ANZAHLUNG'), 'same');
  // two people stay two people (controls)
  for (const [a, b] of [['SMITH JOHN', 'SMITH MARY'], ['J SMITH', 'M SMITH'], ['WEBER KLAUS', 'SMITH JOHN'], ['Hans-Peter Müller', 'Johannes Müller']]) assert.equal(payerRelation(a, b), 'other', a + ' / ' + b);
  assert.equal(refRelation('RESERVA SMITH 1/2', 'RESERVA SMITH 2/2'), 'other');
  for (const c of [
    { guest: 'Müller family', p1: 'Hans-Peter Müller', r1: 'Villa Blau Anzahlung', p2: 'MUELLER HANS PETER', r2: 'TRANSF SEPA VILLA BLAU ANZAHLUNG', d2: '2026-12-02' },
    { guest: 'Müller family', p1: 'Hans-Peter Müller', r1: 'Villa Blau Anzahlung', p2: 'MUELLER HANS PETER', r2: 'TRANSF SEPA VILLA BLAU ANZAHLUNG', d2: '2026-12-03' },
    { guest: 'Van der Berg family', p1: 'Johannes van der Berg-Hollander', r1: 'Aanbetaling Villa Blau', p2: 'VAN DER BERG-HOLLANDER JOH', r2: 'TRF ANBETALING VILLA BLAU', d2: '2026-12-02' },
    { guest: 'Dupont family', p1: 'Jean-Philippe Dupont-Lefèvre', r1: 'Acompte Villa Blau', p2: 'M DUPONT LEFEVRE JEAN PHILIP', r2: 'VIR SEPA ACOMPTE VILLA BLAU', d2: '2026-12-02', lang: 'French' }]) {
    const stays = stayWith('b-g', c.guest, { payer: c.p1, reference: c.r1 });
    const r = await turn(pay({ booking_id: 'b-g', guest_name: c.p2, reference: c.r2, date: c.d2 }), { bookings: stays, ctx: c.lang ? { language: c.lang } : {} });
    assert.deepEqual(asked(r), ['record_payment', 'dup_check', c.lang ? ['La même', 'Un autre paiement'] : ['The same one', 'Another payment']], c.p2 + ': ' + JSON.stringify(r.proposal));
    assert.ok(!r.proposals.some(p => p.done && p.kind === 'record_payment'), 'no card before he answers: ' + JSON.stringify(r.proposals));
    // "Another payment": its card (rule A: after rent or security deposit is asked; he taps Rent)
    const another = await tapRent(await turn(noModel, { text: 'Answer to "Is this that payment, or another one?" (dup_check): Another payment', state: r.state, tapped: { field: 'dup_check', value: '__another' }, bookings: stays }), { bookings: stays });
    assert.deepEqual([another.proposal.kind, another.proposal.fields.amount, another.proposal.fields.another_ok, another.proposal.done], ['record_payment', 25000, true, true], JSON.stringify(another.proposal));
  }
  // John's 25,000 is on the stay; Mary's advice with another reference: her card, nothing asked (control)
  const maryStays = stayWith('b-smith', 'Smith family', { payer: 'SMITH JOHN', reference: 'RESERVA SMITH VILLA BLAU' });
  const mary = await tapRent(await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH MARY', reference: 'RESERVA SMITH 2/2' }), { bookings: maryStays }), { bookings: maryStays });
  assert.deepEqual([mary.proposal.kind, mary.proposal.done, mary.proposal.question || null, mary.proposal.unresolved], ['record_payment', true, null, []], JSON.stringify(mary.proposal));
  // the same, at Confirm: the line of one document against the other's (assistant/payments.js paymentTwin, used by site/chat.js)
  const lines = [{ id: 'p1', amount: 2500000, received: '2026-12-02', payer: 'Hans-Peter Müller', reference: 'Villa Blau Anzahlung', doc: 'photo-1' }];
  assert.equal((paymentTwin(lines, { cents: 2500000, on: '2026-12-03', payer: 'MUELLER HANS PETER', reference: 'TRANSF SEPA VILLA BLAU ANZAHLUNG', doc: 'photo-2' }) || {}).verdict, 'same');
  assert.equal(paymentTwin(lines, { cents: 2500000, on: '2026-12-02', payer: 'Johannes Müller', reference: 'Zweite Rate', doc: 'photo-2' }), null);
});

test('e2 (Worker): a second transfer of the same amount, payer and concept on the same day is asked, never refused', async () => {
  const JOHN = { payer: 'SMITH JOHN', reference: 'RESERVA SMITH VILLA BLAU' };
  const stays = stayWith('b-smith', 'Smith family', JOHN);
  const r = await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', reference: 'RESERVA SMITH VILLA BLAU' }), { bookings: stays });
  assert.deepEqual(asked(r), ['record_payment', 'dup_check', ['The same one', 'Another payment']], JSON.stringify(r.proposals));
  assert.equal(r.proposal.question.text, 'The stay of Smith family already has 25,000 € received on 2 December, from the same payer with the same reference. Is this that payment, or another one?');
  assert.doesNotMatch(JSON.stringify(r.proposals), /already recorded|nothing new to file/i);
  const another = await tapRent(await turn(noModel, { text: 'Answer to "Is this that payment, or another one?" (dup_check): Another payment', state: r.state, tapped: { field: 'dup_check', value: '__another' }, bookings: stays }), { bookings: stays });
  assert.deepEqual([another.proposal.kind, another.proposal.fields.booking_id, another.proposal.fields.amount, another.proposal.fields.another_ok, another.proposal.done], ['record_payment', 'b-smith', 25000, true, true], JSON.stringify(another.proposal));
  const same = await turn(noModel, { text: 'Answer to "Is this that payment, or another one?" (dup_check): The same one', state: r.state, tapped: { field: 'dup_check', value: '__same' }, bookings: stays });
  assert.deepEqual([same.proposals.map(x => x.kind), same.proposal.reply], [['answer'], 'Then nothing new is filed.'], JSON.stringify(same.proposals));
  // in Spanish
  const es = await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', reference: 'RESERVA SMITH VILLA BLAU' }), { bookings: stays, ctx: { language: 'Español' } });
  assert.deepEqual(asked(es), ['record_payment', 'dup_check', ['La misma', 'Otro pago']], JSON.stringify(es.proposals));
  assert.doesNotMatch(es.proposal.reply, /ya figura|nada nuevo que anotar/);
});

// ---------- the real chat screen, wired to the real Worker ----------
const ROCA = '00000000-0000-4000-8000-0000000000c2', SOL = '00000000-0000-4000-8000-0000000000c3';
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const daysAgo = n => { const d = new Date(TODAY + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const inDays = n => daysAgo(-n);
const bk = (id, guest, house, more) => Object.assign({ id, workspace_id: WS, house_id: house, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: inDays(200), departure: inDays(214), rent_cents: 10000000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }, more || {});
const script = [];
const app = await bootApp({ house: ROCA, tables: {
  houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null },
    { id: ROCA, workspace_id: WS, name: 'Can Roca', short_name: 'Roca', accent: '#6F7A48', sort_order: 1, notes: null, photo_path: null },
    { id: SOL, workspace_id: WS, name: 'Villa Sol', short_name: 'Sol', accent: '#9E4A63', sort_order: 2, notes: null, photo_path: null }],
  bookings: [bk('b-smith', 'Smith family', HOUSE), bk('b-rossi', 'Rossi family', ROCA, { arrival: inDays(220), departure: inDays(234) }),
    bk('b-muller', 'Müller family', SOL, { arrival: inDays(240), departure: inDays(254) })] },
  intake: async body => { const r = await viaWorker(body, b => { const next = script.shift(); if (!next) throw new Error('the model was called with nothing played'); return typeof next === 'function' ? next(b) : next; }); return r.status === 200 ? r.json : { __status: r.status, body: r.json }; } });
after(() => app.close());
const pdf = name => new app.win.File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], name, { type: 'application/pdf' });
const cardOf = re => app.cards().filter(c => re.test(c.textContent)).pop();
const cardsOf = re => app.cards().filter(c => re.test(c.textContent));
const chips = () => app.$$('.chips button.chip').map(b => (b.textContent || '').trim());
const chip = re => app.until(() => app.$$('.chips button.chip').find(b => re.test((b.textContent || '').trim())), 'the answer ' + re);
const paysOf = id => app.db.bookings.find(b => b.id === id).payments;
const income = re => app.db.bookings.filter(b => !b.deleted_at && b.source === 'income' && re.test(b.guest_name || ''));
async function photo(name, ...replies) { script.push(...replies); const n = app.log.intake.length; await app.attach(pdf(name)); await app.until(() => app.log.intake.length > n, 'the photo to reach the Worker'); await app.idle(); await sleep(60); }
async function tap(re) { const n = app.log.intake.length; app.click(await chip(re)); await app.until(() => app.log.intake.length > n, 'the answer to reach the Worker'); await app.idle(); await sleep(60); }
async function confirmCard(c) { app.click(app.cardButton(c, /^Confirm/)); await sleep(300); }
// rule A (December 2026): a line the model labels Deposit is asked "Is the X € rent, or the security deposit?"; he taps Rent
async function rent(n) { await app.until(() => app.bubbles().slice(-1).some(b => new RegExp('Is the ' + n + ' € rent, or the security deposit\\?').test(b)) && chips().includes('Rent'), 'rent or security deposit for ' + n); await tap(/^Rent$/); }
async function pill(label) { app.click(await app.until(() => app.byText('.pills .pill', new RegExp('^' + label + '$')), 'the ' + label + ' chat')); await app.idle(); await sleep(150); }
const sPay = (f, s) => ({ kind: 'record_payment', summary: s, fields: Object.assign({ method: 'transfer', payment_label: 'Deposit' }, f) });
const sRec = (kind, fields, more) => rec(kind, fields, Object.assign({ confidence: 0.95 }, more || {}));

test('e4 on the screen: a Discard in All villas keeps the Roca chat\'s open question and its waiting lines', async () => {
  await photo('statement-roca.pdf', sRec('record_payment', { guest_name: 'WEBER KLAUS', amount: 45000, date: daysAgo(2), method: 'transfer', payment_label: 'Deposit' }, { reply: 'A statement with three transfers received.', extra_proposals: [
    sPay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 20000, date: daysAgo(1) }, 'Smith 20.000'),
    sPay({ booking_id: 'b-rossi', guest_name: 'ROSSI MARIO', amount: 60000, date: daysAgo(1), payment_label: 'Balance' }, 'Rossi 60.000')] }));
  await app.until(() => app.bubbles().some(b => /WEBER KLAUS.*Which stay\?/.test(b)) && chips().includes('No stay'), 'Weber\'s question in the Roca chat');
  await pill('All villas');
  await photo('invoice.pdf', sRec('create_expense', { vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/240', date: daysAgo(2), amount: 605, net: 500, vat: 105, vat_pct: 21, category: 'pool', method: 'transfer', house_id: HOUSE }, { summary: 'Piscinas Ibiza 605 €' }));
  const inv = await app.until(() => cardOf(/Piscinas Ibiza/), 'the invoice card');
  app.click(app.cardButton(inv, /^Discard/)); await sleep(300);
  assert.ok(Object.keys(app.win.localStorage).some(k => k === 'casa.session.' + WS + '.' + ROCA), 'the Roca chat\'s conversation is still stored');
  await pill('Roca');
  await app.until(() => chips().includes('No stay'), 'Weber\'s question still has its buttons');
  await tap(/^No stay$/);
  await rent('45,000'); await rent('20,000');   // (rule A: Weber's and Smith's lines are labelled Deposit)
  await app.until(() => cardOf(/WEBER KLAUS/) && cardOf(/SMITH JOHN/) && cardOf(/ROSSI MARIO/), 'Weber\'s card and the two waiting lines');
  assert.equal(app.db.expenses.length, 0, 'nothing written');
});

test('e3 on the screen: the same page photographed again while its first line is asked is written once; a line of no stay is checked at Confirm', async () => {
  await pill('All villas');
  const before = { smith: paysOf('b-smith').length, rossi: paysOf('b-rossi').length };
  const statement = () => sRec('record_payment', { guest_name: 'KELLER ANNA', amount: 45000, date: daysAgo(2), method: 'transfer', payment_label: 'Deposit', reference: 'ANZAHLUNG IBIZA' }, { reply: 'A statement with three transfers received.', extra_proposals: [
    sPay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 21000, date: daysAgo(1), reference: 'RESERVA SMITH' }, 'Smith 21.000'),
    sPay({ booking_id: 'b-rossi', guest_name: 'ROSSI MARIO', amount: 59000, date: daysAgo(1), payment_label: 'Balance', reference: 'SALDO ROSSI' }, 'Rossi 59.000')] });
  await photo('statement-blurry.pdf', statement());
  await app.until(() => app.bubbles().some(b => /KELLER ANNA.*Which stay\?/.test(b)), 'the question of line 1');
  await photo('statement-sharp.pdf', statement());
  // (rule A: Keller's and Smith's lines are labelled Deposit: each is asked rent or security deposit; he taps Rent)
  for (let i = 0; i < 10 && chips().length; i++) { if (chips().includes('No stay')) await tap(/^No stay$/); else if (chips().includes('Rent')) await tap(/^Rent$/); else if (chips().includes('Sol')) await tap(/^Sol$/); else break; }
  // the line put aside is the same as the newer photo's: not asked again, and he is told
  assert.ok(!app.bubbles().some(b => /Back to the earlier document/.test(b)), JSON.stringify(app.bubbles().slice(-3)));
  // (rule A: Smith's line, labelled Deposit, was still to ask too: it is put aside with Keller's, and not asked again)
  assert.ok(app.bubbles().some(b => /^Also on the newer photo, so not asked again: SMITH JOHN €21\.000, KELLER ANNA €45\.000\.$/.test(b)), JSON.stringify(app.bubbles().slice(-3)));
  assert.equal(cardsOf(/KELLER ANNA/).length, 1, 'one card for Keller\'s line');
  assert.equal(cardsOf(/SMITH JOHN/).filter(c => /21000/.test(c.textContent)).length, 1, 'one card for Smith\'s line');
  // the newer photo's Rossi card says that a card of the earlier photo is the same (the earlier one does not)
  const NOTE = /A card from an earlier photo has the same amount, day and name\. If it is the same one, confirm only one of them\./;
  for (const re of [/ROSSI MARIO/]) { const cs = cardsOf(re).filter(c => /21000|59000/.test(c.textContent)); assert.equal(cs.length, 2, String(re)); assert.ok(!NOTE.test(cs[0].textContent) && NOTE.test(cs[1].textContent), cs.map(c => c.textContent).join(' | ')); }
  for (const c of app.cards().filter(x => /KELLER ANNA|SMITH JOHN|ROSSI MARIO/.test(x.textContent) && /21000|59000|45000/.test(x.textContent))) { if (app.cardButton(c, /^Confirm/)) await confirmCard(c); }
  await app.until(() => income(/KELLER ANNA/).length === 1 && paysOf('b-smith').length === before.smith + 1 && paysOf('b-rossi').length === before.rossi + 1, 'Keller, Smith and Rossi written once');
  await sleep(300);
  assert.equal(income(/KELLER ANNA/).length, 1, 'Keller\'s 45,000 is one record');
  assert.deepEqual([paysOf('b-smith').length, paysOf('b-rossi').length], [before.smith + 1, before.rossi + 1], 'the second Smith and Rossi cards are asked at Confirm, not written');
  // a line of no stay read off another document that is the same money: asked once at Confirm, written only at the second tap
  await photo('advice-keller.pdf', sRec('record_payment', { guest_name: 'Anna Keller', amount: 45000, date: daysAgo(1), method: 'transfer', payment_label: 'Deposit', reference: 'Anzahlung Ibiza Villa' }, { summary: 'Anna Keller 45.000' }));
  for (let i = 0; i < 6 && chips().length; i++) { if (chips().includes('No stay')) await tap(/^No stay$/); else if (chips().includes('Rent')) await tap(/^Rent$/); else if (chips().includes('Sol')) await tap(/^Sol$/); else break; }
  const k2 = await app.until(() => cardOf(/Anna Keller/), 'the card of the advice');
  await confirmCard(k2);
  await app.until(() => app.bubbles().some(b => /^Money of no stay is already recorded: €45\.000 from KELLER ANNA, received on .*If this is another payment, tap Confirm again\. Nothing was written yet\.$/.test(b)), 'asked once');
  assert.equal(income(/KELLER/i).length, 1, 'nothing written at the first tap');
  await sleep(2700);
  await confirmCard(k2);
  await app.until(() => income(/KELLER/i).length === 2, 'written at the second tap');
});

test('e1 on the screen: the same transfer on two cards from two documents, spelled two ways: Confirm asks before the second is written', async () => {
  await pill('All villas');
  await photo('guest-confirmation.pdf', sRec('record_payment', { booking_id: 'b-muller', guest_name: 'Hans-Peter Müller', amount: 25000, date: daysAgo(1), method: 'transfer', payment_label: 'Deposit', reference: 'Villa Sol Anzahlung' }, { summary: 'Hans-Peter Müller 25.000' }));
  await rent('25,000');   // (rule A: labelled Deposit: asked rent or security deposit; he taps Rent before the next photo)
  await app.until(() => cardOf(/Hans-Peter Müller/), 'the first card');
  await photo('bank-statement.pdf', sRec('record_payment', { booking_id: 'b-muller', guest_name: 'MUELLER HANS PETER', amount: 25000, date: daysAgo(1), method: 'transfer', payment_label: 'Deposit', reference: 'TRANSF SEPA VILLA SOL ANZAHLUNG' }, { summary: 'MUELLER HANS PETER 25.000' }));
  // the bank's spelling is not the name on the stay: "Which stay?", and he taps it (rule A: both are labelled Deposit, so
  // each is asked rent or security deposit; he taps Rent)
  for (let i = 0; i < 6 && chips().length; i++) { if (chips().some(x => /^Müller family · /.test(x))) await tap(/^Müller family · /); else if (chips().includes('Rent')) await tap(/^Rent$/); else break; }
  const a =await app.until(() => cardOf(/Hans-Peter Müller/), 'the first card');
  const b = await app.until(() => cardOf(/MUELLER HANS PETER/), 'the second card');
  await confirmCard(a);
  await app.until(() => paysOf('b-muller').length === 1, 'the first written');
  await sleep(2700);
  await confirmCard(b);
  await app.until(() => app.bubbles().some(b2 => /^The stay already has €25\.000 received on .*If this is another payment, tap Confirm again\./.test(b2)), 'asked at Confirm');
  assert.equal(paysOf('b-muller').reduce((n, p) => n + p.amount, 0), 2500000, '25,000 on the stay, not 50,000');
});
