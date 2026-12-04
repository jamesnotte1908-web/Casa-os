// Review of the LIVE chat (the old assistant, /ai/intake) with photographed documents, 3 December 2026: three villas,
// stays of 50,000 to 100,000, agencies, security deposits. The proofs are in the review's findings (pay*, boo*, inv*).
// One file for every stage of the fixes. Each test failed before its fix.
//
// Stage 1, plumbing: nothing read from a document is lost or left unparsed.
//   pay7/boo4  every extra record goes through the same tidying as the main one (money, numbers, dates); Confirm parses
//              money with the one parser, never Math.abs on a text
//   pay9/boo3/inv3  every date from the model is read day first (European order); one that cannot be read is asked
//   inv11      a missing date on a document is asked, never silently today; a paid invoice dated after today is asked
//   pay6/inv2  when the first record asks a question, the other records of the same document wait and are shown after
//   inv8       every card read from the photo carries the photo; an extra invoice with no villa is asked its villa
//   inv9       the reply is shown above its card; a payment read off an invoice he paid is not a card put on a stay
//
// Stage 2, money on the right stay: code decides the stay of money received from what is printed, and asks otherwise.
//   pay1/pay12 no booking_id: the payer and reference printed against the stays (folded names, the surname, the villa
//              printed); one fits, that stay; none or several, "Which stay?" with them and "No stay". Money read off a
//              document is money of no stay only when he says so
//   pay2       the stays that left in the last year are sent, with their money: an agency payout goes onto its stay
//   pay3/boo7  no stay because it is the only one, nor because a family was named earlier in the chat
//   pay4/boo8  a stay the model gave is checked against the name and villa printed; an update read off a document never
//              renames a stay to another family
//   pay5/boo1  the same transfer already received (the same payer and reference, the same day) files nothing (the reply
//              says where it is); the same payer or reference within 3 days is asked, and a line whose payer is not known
//              is said on the card (round 4, tests/live-photo-round4.test.mjs); money that is exactly one open planned line
//              marks that line received, the write of the stay sheet
//   pay10      money received above the rent, or the rent less the agency's commission, is flagged (a warning only)
//   pay11      money dated after today is not filed: asked whether it has arrived ("Not yet" files nothing)
//   inv12      an expense whose payee is a guest with a stay: "Did you pay the Müllers, or did they pay you?"
//   inv6       a photographed document's villa comes from the document or his answer, never an earlier message
//
// Stage 3, kinds of documents: each kind of document is filed as what it is, and asked about when it cannot be told.
//   inv10      a figure over 500,000 is asked once, with the figure read offered; the figure he gives then is accepted
//   boo11      a commission outside 0-100 % is nulled and asked; a stay read off a document of more than 31 nights is asked
//   boo12      a platform document (Airbnb, Booking.com, Vrbo) answers "Through an agency, or direct?": the platform is the agency
//   inv5       a total the base and IVA printed contradict is asked ("Is the total X €?"), never written without his answer
//   inv1       a supplier's credit note (negative total, abono) is never money received nor put on a stay: he is told, nothing filed
//   boo6       what he means is read from his own words, never the app's photo message; a document for other dates than the
//              stay the model picked: the same family is asked "change that stay, or a new booking?", another family is a new one
//   boo5       a document that prints a villa he does not have is asked "Which villa?"; the open villa only for a document that
//              prints none (the Worker, and the screen, which no longer fills the open villa into a card read off a document)
//   boo2       a booking read off a document is compared with every stay, past ones included (sent as all_stays): the same guest,
//              villa and arrival is already recorded (no card); the same day and month of another year is asked
//   boo10      a cancellation document is one change card that sets the status cancelled and keeps the payments, never a
//              delete; the card says the money received stays recorded on the stay
//   boo9/pay8  money read off a document that is the security deposit (the amount of the deposit printed on the same booking,
//              or Spanish bank words "garantía", "dep. garantía", "fianza") becomes the security deposit, or is asked with
//              buttons ("Is the 25,000 € rent, or the security deposit?"), the record kept
//   inv7       a supplier's meter or service deposit (a fianza on a utility contract) is an expense; when a document is asked
//              which it is, the record and its photo are kept and nothing printed is asked again
//   inv4       an invoice photographed twice is filed once: the site sends the expenses of the last 120 days with their
//              invoice numbers; the same number with case, spaces and dashes folded ("PI26E-0412987" = "PI26E0412987"), or
//              with no number the same payee, total and date, is "already recorded" (no card), and Confirm refuses it too;
//              two equal monthly bills (other dates) are two invoices
//
// Two kinds of test: the Worker on its own (fixed "today" 2026-12-03), and the real chat screen wired to the real
// Worker (only the model is played). The screen uses the real today, so its dates are in the past whatever the day.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.js';
import { normalise } from '../worker/src/normalise.js';
import { ENV, USER, toolReply, intakeBody } from './helpers/worker.mjs';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';

// ---------- the Worker, with only the model played ----------
const SB = ENV.SUPABASE_URL;
const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } });
// model(requestBody) -> the file_record input. Requests the Worker makes are answered here; anything else (the chat
// screen's own requests, when the screen is running) goes on to whatever answered it before.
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
// exactly what site/chat.js photo() says with the photo
const PHOTO = 'Here is a photo or PDF of a document. It may be an invoice or receipt, a booking confirmation or contract, proof of a payment I received, or something else. Work out which it is and read every field. Villa, when the document does not name one: ask me.';
const W_HOUSES = [{ id: 'h-blau', name: 'Can Blau', short: 'Blau' }, { id: 'h-roca', name: 'Can Roca', short: 'Roca' }, { id: 'h-sol', name: 'Villa Sol', short: 'Sol' }];
const wStay = (id, guest, house, arrival, departure) => ({ id, status: 'confirmed', guest, house, villa: house, arrival, departure, check_in: '16:00', check_out: '10:00', friend: false, ops_status: 'confirmed', source: 'direct' });
const W_STAYS = [wStay('b-smith', 'Smith family', 'Blau', '2027-07-03', '2027-07-17'), wStay('b-rossi', 'Rossi family', 'Roca', '2027-06-05', '2027-06-19')];
const rec = (kind, fields, more) => Object.assign({ kind, reply: '', summary: '', done: true, confidence: 0.9, fields, field_sources: [], unresolved: [] }, more || {});
// a turn of the conversation: a photo (image set) or an answer (state and tapped from the turn before)
async function turn(model, o) {
  o = o || {};
  const body = intakeBody('', { messages: (o.thread || []).concat([{ role: 'user', text: o.text || PHOTO }]) });
  if (!o.text) body.image = { mime: 'application/pdf', data: 'JVBERi0xLjQ=' };
  Object.assign(body.context, { today: '2026-12-03', houses: W_HOUSES, bookings: o.bookings || W_STAYS }, o.left ? { left_stays: o.left } : {}, o.ctx || {});
  if (o.state) body.state = o.state;
  if (o.tapped) body.tapped = o.tapped;
  const r = await viaWorker(body, typeof model === 'function' ? model : () => model);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json;
}
const noModel = () => { throw new Error('the model was called for a tapped answer'); };
// Rule A (December 2026): money labelled Deposit (the model's label), on a document whose words speak of a deposit, or of
// exactly the stay's agreed security deposit, is asked "Is the X € rent, or the security deposit?" with its two buttons
// and its record kept, once nothing else is asked. He taps Rent: the card is what it was before.
const kindAsked = r => { assert.deepEqual([r.proposal.kind, r.proposal.done, r.proposal.question && r.proposal.question.field, (r.proposal.question && r.proposal.question.options || []).map(o => o.id)], ['record_payment', false, 'money_kind', ['__rent', '__security']], 'asked rent or security deposit: ' + JSON.stringify(r.proposal)); return r; };
const tapRent = (r, o) => { kindAsked(r); return turn(noModel, Object.assign({}, o || {}, { text: 'Answer to "' + r.proposal.question.text + '" (money_kind): Rent', state: r.state, tapped: { field: 'money_kind', value: '__rent' } })); };

test('pay7/boo4: an extra record from a document is tidied like the main one (money, numbers, dates)', async () => {
  const out = await turn(rec('create_booking', { guest_name: 'Garcia family', house_id: 'h-sol', arrival: '07/08/2027', departure: '21/08/2027', rent: '110.000,00', source_channel: 'direct', status: 'confirmed', guest_count: '12' }, {
    reply: 'Confirmación de reserva para la familia Garcia.',
    extra_proposals: [
      { kind: 'record_payment', summary: 'Garcia 55.000', fields: { guest_name: 'Garcia family', amount: '55.000', date: '28/11/2026', method: 'transfer', payment_label: 'Deposit' } },
      { kind: 'create_expense', summary: 'Agency fee', fields: { vendor: 'Ibiza Luxury', amount: '1.210,00', net: '1.000,00', vat: '210,00', vat_pct: '21%', category: 'agency_commission', date: '30/11/2026', method: 'transfer', house_id: 'h-sol' } }] }));
  // (rule A: the payment is labelled Deposit, so it is asked rent or security deposit, after the booking card)
  const [b, pay, exp] = ['create_booking', 'record_payment', 'create_expense'].map(k => out.proposals.find(p => p.kind === k));
  assert.deepEqual([b.fields.rent, b.fields.arrival, b.fields.departure, b.fields.guest_count], [110000, '2027-08-07', '2027-08-21', 12]);
  assert.ok(pay && pay.kind === 'record_payment', JSON.stringify(out.proposals.map(p => p.kind)));
  assert.equal(pay.question && pay.question.field, 'money_kind');
  assert.deepEqual([pay.fields.amount, pay.fields.date], [55000, '2026-11-28'], 'the extra payment: 55.000 euros, received on 28 November');
  assert.deepEqual([exp.fields.amount, exp.fields.net, exp.fields.vat, exp.fields.vat_pct, exp.fields.date], [1210, 1000, 210, 21, '2026-11-30'], 'the extra expense: figures and date tidied');
  // the same in normalise itself, which the tests import
  const n = normalise({ kind: 'note', fields: {}, extra_proposals: [{ kind: 'create_expense', fields: { vat_pct: '10 %', amount: '4.500,00', date: '25/11/2026', check_in_time: '18h' } }] }, { today: '2026-12-03' });
  assert.deepEqual(n.extra_proposals[0].fields, { vat_pct: 10, amount: 4500, date: '2026-11-25', check_in_time: '18:00' });
});

test('pay9/boo3/inv3: dates copied as printed are read day first; one that cannot be read is nulled and asked', async () => {
  // a Spanish bank advice, value date "03/12/2026", and a second line on the same statement
  const p0 = await turn(rec('record_payment', { booking_id: 'b-smith', guest_name: 'Smith', amount: 20000, date: '03/12/2026', method: 'transfer', payment_label: 'Deposit' }, {
    extra_proposals: [{ kind: 'record_payment', summary: 'Rossi', fields: { booking_id: 'b-rossi', guest_name: 'Rossi', amount: '12.500', date: '02/12/2026', method: 'transfer', payment_label: 'Balance' } }] }));
  // (rule A: labelled Deposit, the first line is asked rent or security deposit; the second waits)
  assert.equal(p0.proposal.fields.date, '2026-12-03');
  const p = await tapRent(p0);
  assert.deepEqual(p.proposals.map(x => x.fields.date), ['2026-12-03', '2026-12-02']);
  assert.deepEqual(p.proposals.map(x => x.fields.amount), [20000, 12500]);
  // a French contract "du 28/06/2027 au 05/07/2027": both dates are printed plainly, nothing is asked about them
  const b = await turn(rec('create_booking', { guest_name: 'Dubois family', house_id: 'h-sol', arrival: '28/06/2027', departure: '05/07/2027', rent: 54000, source_channel: 'direct', status: 'confirmed' }, { reply: 'Contrat de location avec la famille Dubois.' }));
  assert.deepEqual([b.proposal.fields.arrival, b.proposal.fields.departure], ['2027-06-28', '2027-07-05']);
  assert.ok(!b.proposal.question || b.proposal.question.field !== 'arrival', 'no "Those dates are the wrong way round": ' + JSON.stringify(b.proposal.question));
  // an Endesa invoice "Fecha factura: 03/12/2026": a December invoice, never 12 March
  const e = await turn(rec('create_expense', { vendor: 'Endesa Energía XXI, S.L.U.', invoice_number: 'PI26E0412987', date: '03/12/2026', amount: '1.210,00', net: '1.000,00', vat: '210,00', vat_pct: '21%', category: 'electricity', method: 'direct_debit', house_id: 'h-blau' }));
  assert.equal(e.proposal.fields.date, '2026-12-03');
  assert.equal(e.proposal.done, true);
  // a date that is no date ("12/25/2026", read the US way, or "3l/11/2026"): never kept as text, asked, and he is told why
  for (const bad of ['12/25/2026', '3l/11/2026']) {
    const x = await turn(rec('create_expense', { vendor: 'Aqualia', invoice_number: 'AQ-1', date: bad, amount: 412.5, category: 'water', method: 'direct_debit', house_id: 'h-blau' }));
    assert.equal(x.proposal.fields.date ?? null, null, bad + ' is not kept as text');
    assert.equal(x.proposal.question && x.proposal.question.field, 'date', bad + ' is asked: ' + JSON.stringify(x.proposal.question));
    assert.match(x.proposal.reply, new RegExp('could not read the date “' + bad + '”'));
  }
  // a booking whose arrival cannot be read is asked its arrival, with the reason
  const y = await turn(rec('create_booking', { guest_name: 'Laurent family', house_id: 'h-sol', arrival: '31/06/2027', departure: '10/07/2027', rent: 48000, source_channel: 'direct' }));
  assert.equal(y.proposal.question && y.proposal.question.field, 'arrival');
  assert.match(y.proposal.question.text, /could not read the date “31\/06\/2027”/);
});

test('inv11: a document with no date is asked its date; a paid invoice dated after today is asked about', async () => {
  // the top of the ticket is torn off: no date
  const a = await turn(rec('create_expense', { vendor: 'Ferretería Ses Figueretes', amount: '89,90', category: 'maintenance_repairs', method: 'card', house_id: 'h-blau' }, { reply: 'The top of the ticket is torn off, so the date cannot be read.' }));
  assert.equal(a.proposal.done, false, 'never a card dated today without a word');
  assert.equal(a.proposal.question.field, 'date');
  assert.match(a.proposal.reply, /torn off, so the date cannot be read\./, 'what he was told stays');
  assert.equal(a.proposal.question.text, 'What date is on the invoice?');
  // he types it: the card has it
  const a2 = await turn(noModel, { text: 'Answer to "What date is on the invoice?" (date): 25/11/2026', state: a.state });
  assert.deepEqual([a2.proposal.done, a2.proposal.fields.date], [true, '2026-11-25']);
  // the same for money received read off a document
  const p = await turn(rec('record_payment', { booking_id: 'b-rossi', guest_name: 'Rossi', amount: 60000, method: 'transfer', payment_label: 'Balance' }));
  assert.equal(p.proposal.question && p.proposal.question.field, 'date');
  // "Fecha factura: 12/11/2026" read month first: 11 December, after today, on an invoice already paid
  const b = await turn(rec('create_expense', { vendor: 'Aqualia', invoice_number: 'AQ-26-118734', date: '2026-12-11', amount: '412,50', category: 'water', method: 'direct_debit', house_id: 'h-blau' }));
  assert.equal(b.proposal.question && b.proposal.question.field, 'date', JSON.stringify(b.proposal));
  assert.match(b.proposal.question.text, /11 December is after today/);
  assert.deepEqual(b.proposal.question.options.map(o => o.id), ['2026-11-12', '2026-12-11'], 'the day and month the other way round first, then the date as read');
  const b2 = await turn(noModel, { text: 'Answer to "When" (date): 12 November', state: b.state, tapped: { field: 'date', value: '2026-11-12' } });
  assert.deepEqual([b2.proposal.done, b2.proposal.fields.date], [true, '2026-11-12'], 'asked once: his answer is the date');
  // a spoken expense is still dated today by the app when he gives no day (control)
  const s = await turn(rec('create_expense', { vendor: 'Antonio', amount: 350, category: 'pool', method: 'cash', house_id: 'h-blau' }), { text: 'Paid Antonio 350 cash for the pool at Blau' });
  assert.equal(s.proposal.done, true);
});

test('pay6/inv8: when the first record asks, the other records of the document wait and come back after the answer', async () => {
  // a statement: Weber (no stay in the records, no villa) is asked "Which stay?" (stage 2); Smith and Rossi are complete
  const first = await turn(rec('record_payment', { guest_name: 'Weber', amount: 45000, date: '2026-12-01', method: 'transfer', payment_label: 'Deposit' }, {
    reply: 'A statement with three transfers received.',
    extra_proposals: [
      { kind: 'record_payment', summary: 'Smith 20.000', fields: { booking_id: 'b-smith', guest_name: 'Smith', amount: 20000, date: '2026-11-28', method: 'transfer', payment_label: 'Deposit' } },
      { kind: 'record_payment', summary: 'Rossi 60.000', fields: { booking_id: 'b-rossi', guest_name: 'Rossi', amount: 60000, date: '2026-11-30', method: 'transfer', payment_label: 'Balance' } }] }));
  assert.equal(first.proposal.question.field, 'booking_id');
  assert.ok(first.proposal.question.options.some(o => o.id === '__no_stay'), 'with "No stay"');
  assert.deepEqual(first.proposals.length, 1, 'only the question now');
  assert.equal((first.state.pending || []).length, 2, 'the two other lines wait in the state');
  // he taps No stay: money of no stay, so its villa is asked; the other lines still wait
  // (rule A: Weber's and Smith's lines are labelled Deposit: each is asked rent or security deposit before what its card
  // lacks; he taps Rent)
  const none0 = await turn(noModel, { text: 'Answer to "Which stay?" (booking_id): No stay', state: first.state, tapped: { field: 'booking_id', value: '__no_stay' } });
  assert.equal((none0.state.pending || []).length, 2);
  const none = await tapRent(none0);
  assert.equal(none.proposal.question && none.proposal.question.field, 'house_id');
  assert.equal((none.state.pending || []).length, 2);
  // he taps Sol: the Weber card and both other lines (Smith's asked rent or security deposit)
  const second0 = await turn(noModel, { text: 'Answer to "Which villa is this for?" (house_id): Sol', state: none.state, tapped: { field: 'house_id', value: 'h-sol' } });
  const second = await tapRent(second0);
  const cards = second0.proposals.concat(second.proposals).filter(x => x.done).map(x => [x.fields.guest_name, x.fields.amount, x.done]);
  assert.deepEqual(cards.sort((a, b) => a[0] < b[0] ? -1 : 1), [['Rossi', 60000, true], ['Smith', 20000, true], ['Weber', 45000, true]], JSON.stringify(cards));
  assert.ok(!second.state || !second.state.pending, 'nothing is left waiting');
  // two invoices in one PDF, neither names a villa: the second is asked its villa too, after the first card
  const pdf = await turn(rec('create_expense', { vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/240', date: '27/11/2026', amount: 605, category: 'pool', method: 'transfer' }, {
    extra_proposals: [{ kind: 'create_expense', summary: 'Jardines Can Toni 1.452 €', fields: { vendor: 'Jardines Can Toni SL', invoice_number: 'A2026/160', date: '28/11/2026', amount: 1452, category: 'garden', method: 'transfer' } }] }));
  assert.equal(pdf.proposal.question.field, 'house_id');
  const roca = await turn(noModel, { text: 'Answer to "Which villa is this for?" (house_id): Roca', state: pdf.state, tapped: { field: 'house_id', value: 'h-roca' } });
  assert.equal(roca.proposal.question && roca.proposal.question.field, 'house_id', 'the second invoice is asked its villa: ' + JSON.stringify(roca.proposal));
  assert.match(roca.proposal.reply, /Jardines Can Toni 1\.452 €: Which villa is this for\?/);
  assert.deepEqual(roca.proposals.slice(1).map(x => [x.fields.vendor, x.fields.house_id, x.done]), [['Piscinas Ibiza SL', 'h-roca', true]], 'the first card is shown now');
  const sol = await turn(noModel, { text: 'Answer to "Which villa is this for?" (house_id): Sol', state: roca.state, tapped: { field: 'house_id', value: 'h-sol' } });
  assert.deepEqual([sol.proposal.fields.vendor, sol.proposal.fields.house_id, sol.proposal.done], ['Jardines Can Toni SL', 'h-sol', true]);
  // a record that waits keeps the villa printed on it: "Roca", said for the first invoice, does not move it
  const pdf2 = await turn(rec('create_expense', { vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/241', date: '27/11/2026', amount: 605, category: 'pool', method: 'transfer' }, {
    extra_proposals: [{ kind: 'create_expense', summary: 'Jardines Can Toni 990 €', fields: { vendor: 'Jardines Can Toni SL', invoice_number: 'A2026/161', date: '28/11/2026', amount: 990, category: 'garden', house_id: 'h-sol' } }] }));
  const said = 'Answer to "Which villa is this for?" (house_id): Roca';
  const r1 = await turn(noModel, { text: said, state: pdf2.state, tapped: { field: 'house_id', value: 'h-roca' } });
  assert.equal(r1.proposal.question && r1.proposal.question.field, 'method', 'the second invoice is asked how it was paid');
  const r2 = await turn(noModel, { thread: [{ role: 'user', text: said }], text: 'Answer to "How did you pay?" (method): Transfer', state: r1.state, tapped: { field: 'method', value: 'transfer' } });
  assert.deepEqual([r2.proposal.fields.vendor, r2.proposal.fields.house_id, r2.proposal.done], ['Jardines Can Toni SL', 'h-sol', true]);
});

test('inv9: a payment read off an invoice he paid is not a card put on a stay by code; he is told about it', async () => {
  const one = [wStay('b-muller', 'Müller family', 'Blau', '2027-07-01', '2027-07-15')];
  const r = await turn(rec('create_expense', { vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/251', date: '2026-12-01', amount: 726, category: 'pool', method: 'transfer', house_id: 'h-blau' }, {
    reply: 'Piscinas Ibiza invoice, 726 €.',
    extra_proposals: [{ kind: 'record_payment', summary: '5.000 € from Müller family', fields: { guest_name: 'Müller family', amount: 5000, payment_label: 'Balance', method: 'cash', date: '2026-12-01' } }] }), { bookings: one });
  assert.deepEqual(r.proposals.map(x => x.kind), ['create_expense'], 'no money-received card');
  assert.match(r.proposal.reply, /money received \(5000 € from Müller family/);
  assert.match(r.proposal.reply, /made no card for it/);
});

// ---------- stage 2: money on the right stay (the Worker on its own) ----------
const pay = (f, more) => rec('record_payment', Object.assign({ amount: 20000, date: '2026-12-01', method: 'transfer', payment_label: 'Deposit' }, f), more);
const wS = (id, guest, house, arrival, departure, more) => Object.assign(wStay(id, guest, house, arrival, departure), more || {});
const STAYS3 = [wS('b-smith', 'Smith family', 'Blau', '2027-07-03', '2027-07-17', { rent: 96000 }), wS('b-rossi', 'Rossi family', 'Roca', '2027-06-05', '2027-06-19', { rent: 120000 }), wS('b-hend', 'Henderson family', 'Roca', '2027-08-07', '2027-08-21', { rent: 96000 })];
const MULLERS = [wS('b-mu-blau', 'Müller family', 'Blau', '2027-07-10', '2027-07-24', { rent: 80000 }), wS('b-mu-sol', 'Müller family', 'Sol', '2027-08-07', '2027-08-21', { rent: 100000 })];
const ids = q => (q && q.options || []).map(o => o.id);
const said = (field, label) => 'Answer to "' + (field === 'booking_id' ? 'Which stay?' : field === 'house_id' ? 'Which villa is this for?' : 'the question') + '" (' + field + '): ' + label;

test('pay1/pay12: money read off a document goes on the one stay its printed payer or reference names; none or several: "Which stay?"', async () => {
  // the model leaves booking_id empty, as its instructions say when it is not sure; code reads the names printed
  for (const [payer, more, id, house] of [['SMITH JOHN', {}, 'b-smith', 'h-blau'], ['J. HENDERSON', { amount: 48000 }, 'b-hend', 'h-roca'], ['Ibiza Luxury SL', { reference: 'Liquidación reserva HENDERSON' }, 'b-hend', 'h-roca']]) {
    const r0 = await turn(pay(Object.assign({ guest_name: payer }, more)), { bookings: STAYS3 });
    assert.deepEqual([r0.proposal.fields.booking_id, r0.proposal.fields.house_id], [id, house], payer + ': ' + JSON.stringify(r0.proposal));
    const r = await tapRent(r0, { bookings: STAYS3 });   // (rule A: labelled Deposit)
    assert.deepEqual([r.proposal.fields.booking_id, r.proposal.fields.house_id, r.proposal.question, r.proposal.done], [id, house, null, true], payer + ': ' + JSON.stringify(r.proposal));
  }
  // nobody of that name: "Which stay?" with the stays and "No stay"; no stay is taken
  const brown = await turn(pay({ guest_name: 'Brown', amount: 30000, description: 'RESERVA AGOSTO 2027' }), { bookings: STAYS3 });
  assert.equal(brown.proposal.question && brown.proposal.question.field, 'booking_id', JSON.stringify(brown.proposal));
  assert.match(brown.proposal.reply, /No stay in the records is in the name “Brown”\. Which stay\?/);
  assert.deepEqual(ids(brown.proposal.question).slice(-1), ['__no_stay']);
  assert.equal(brown.proposal.fields.booking_id, null);
  // he says it belongs to no stay: money of the villa, whose villa is asked
  // (rule A: labelled Deposit: rent or security deposit is asked first, then the villa)
  const none = await tapRent(await turn(noModel, { text: said('booking_id', 'No stay'), state: brown.state, tapped: { field: 'booking_id', value: '__no_stay' }, bookings: STAYS3 }), { bookings: STAYS3 });
  assert.equal(none.proposal.question && none.proposal.question.field, 'house_id');
  const sol = await turn(noModel, { text: said('house_id', 'Sol'), state: none.state, tapped: { field: 'house_id', value: 'h-sol' }, bookings: STAYS3 });
  assert.deepEqual([sol.proposal.fields.booking_id, sol.proposal.fields.no_stay, sol.proposal.fields.house_id, sol.proposal.done], [null, true, 'h-sol', true]);
  // two stays of that name: asked, both offered; his tap decides, and the villa follows the stay
  const two = await turn(pay({ guest_name: 'MÜLLER HANS', amount: 50000 }), { bookings: MULLERS });
  assert.equal(two.proposal.question && two.proposal.question.field, 'booking_id', JSON.stringify(two.proposal));
  assert.deepEqual(ids(two.proposal.question), ['b-mu-blau', 'b-mu-sol', '__no_stay']);
  const picked = await tapRent(await turn(noModel, { text: said('booking_id', 'Müller family · Sol · 2027-08-07'), state: two.state, tapped: { field: 'booking_id', value: 'b-mu-sol' }, bookings: MULLERS }), { bookings: MULLERS });
  assert.deepEqual([picked.proposal.fields.booking_id, picked.proposal.fields.house_id, picked.proposal.done], ['b-mu-sol', 'h-sol', true]);
  // the villa printed ("Concepto: VILLA SOL AGOSTO") leaves one of them (rule A: then only rent or security deposit is asked)
  const printed = await turn(pay({ guest_name: 'MÜLLER HANS', amount: 50000, house_id: 'h-sol' }), { bookings: MULLERS });
  assert.deepEqual([printed.proposal.fields.booking_id, printed.proposal.question && printed.proposal.question.field], ['b-mu-sol', 'money_kind']);
});

test('pay2: money received after a stay has left goes onto that stay; the stays that left in the last year are sent and shown', async () => {
  const dupont = wS('b-dupont', 'Dupont family', 'Sol', '2026-08-10', '2026-08-24', { status: 'completed', rent: 80000, commission: 16000, source: 'agency', payments: [] });
  let prompt = '';
  const r = await turn(b => { prompt = JSON.stringify(b.system); return pay({ guest_name: 'Ibiza Luxury SL', reference: 'Liquidación reserva DUPONT 10/08-24/08/2026', amount: 64000, payment_label: 'Balance' }); }, { bookings: STAYS3, left: [dupont] });
  assert.deepEqual([r.proposal.fields.booking_id, r.proposal.fields.house_id, r.proposal.done], ['b-dupont', 'h-sol', true], JSON.stringify(r.proposal));
  assert.match(prompt.replace(/\\"/g, '"'), /STAYS THAT LEFT IN THE LAST YEAR \(only for record_payment[^\n]*"id":"b-dupont"[^\n]*"commission":16000/);
  // a stay that left more than a year ago is not one of them
  const old = wS('b-old', 'Dupont family', 'Sol', '2025-08-10', '2025-08-24', { status: 'completed', rent: 80000 });
  const r2 = await turn(pay({ guest_name: 'Ibiza Luxury SL', reference: 'Liquidación reserva DUPONT', amount: 64000 }), { bookings: STAYS3, left: [old] });
  assert.equal(r2.proposal.fields.booking_id, null);
  assert.ok(!ids(r2.proposal.question).includes('b-old'));
});

test('pay3/boo7: no stay is taken for money read off a document because it is the only one, or because a family was named before', async () => {
  // Brown's transfer, and the Smiths are the only stay in the records
  const only = await turn(pay({ guest_name: 'Brown', amount: 30000 }), { bookings: [STAYS3[0]] });
  assert.equal(only.proposal.fields.booking_id, null, JSON.stringify(only.proposal));
  assert.deepEqual(ids(only.proposal.question), ['b-smith', '__no_stay']);
  // the payer cannot be read, and "the Rossis" were named three messages before
  const thread = [{ role: 'user', text: 'The Rossis will send the balance this week' }, { role: 'assistant', text: 'Noted.' }];
  const earlier = await turn(pay({ amount: 45000 }), { bookings: STAYS3, thread });
  assert.equal(earlier.proposal.fields.booking_id, null, JSON.stringify(earlier.proposal));
  assert.equal(earlier.proposal.question && earlier.proposal.question.field, 'booking_id');
  // said, not photographed: Brown paid, and the Smiths are the only stay; his payment does not go on their stay
  const spoken = await turn(pay({ guest_name: 'Brown', amount: 30000, date: '2026-12-02' }), { bookings: [STAYS3[0]], text: 'Brown paid 30,000 deposit by transfer yesterday' });
  assert.notEqual(spoken.proposal.fields.booking_id, 'b-smith', JSON.stringify(spoken.proposal));
  // a new booking and its payment read off one confirmation; the Morettis are the only other stay
  const mor = [wS('b-mor', 'Moretti family', 'Blau', '2027-09-02', '2027-09-09', { rent: 68000 })];
  const conf = await turn(rec('create_booking', { guest_name: 'Garcia family', house_id: 'h-sol', arrival: '2027-08-07', departure: '2027-08-21', rent: 110000, status: 'confirmed', guest_count: 12 }, {
    extra_proposals: [{ kind: 'record_payment', summary: 'Received 55.000 · Garcia family', fields: { guest_name: 'Garcia family', amount: 55000, date: '2026-11-28', method: 'transfer', payment_label: 'Deposit' } }] }), { bookings: mor });
  const direct = await turn(noModel, { text: 'Answer to "Through an agency, or direct?" (agency_name): Direct', state: conf.state, tapped: { field: 'agency_name', value: 'Direct' }, bookings: mor });
  const p = direct.proposals.find(x => x.kind === 'record_payment');
  assert.deepEqual([p.fields.booking_id, p.fields.guest_name, p.fields.house_id], [null, 'Garcia family', 'h-sol'], 'for the new booking, not the Morettis: ' + JSON.stringify(p));
});

test('pay4/boo8: a stay the model gave is checked against the name and the villa printed', async () => {
  // the Smiths' stay for a transfer from Brown
  const name = await turn(pay({ booking_id: 'b-smith', guest_name: 'Brown', amount: 30000 }), { bookings: STAYS3 });
  assert.equal(name.proposal.fields.booking_id, null, JSON.stringify(name.proposal));
  assert.match(name.proposal.reply, /The name printed, “Brown”, is not the name on that stay\. Which stay\?/);
  // the Rossis' stay (Roca) for a transfer whose concept prints Blau
  const villa = await turn(pay({ booking_id: 'b-rossi', guest_name: 'Rossi', house_id: 'h-blau', amount: 30000 }), { bookings: STAYS3 });
  assert.equal(villa.proposal.fields.booking_id, null);
  assert.equal(villa.proposal.question && villa.proposal.question.field, 'booking_id');
  // the first of two Müller stays
  const first = await turn(pay({ booking_id: 'b-mu-blau', guest_name: 'Müller', amount: 50000 }), { bookings: MULLERS });
  assert.deepEqual([first.proposal.fields.booking_id, ids(first.proposal.question)], [null, ['b-mu-blau', 'b-mu-sol', '__no_stay']]);
  // the right one is kept
  const right = await turn(pay({ booking_id: 'b-rossi', guest_name: 'ROSSI MARCO', amount: 30000 }), { bookings: STAYS3 });
  assert.deepEqual([right.proposal.fields.booking_id, right.proposal.question && right.proposal.question.field], ['b-rossi', 'money_kind']);   // (rule A: labelled Deposit)
  // the Hendricks' payment, read off their new booking's confirmation, put on the Henderson stay by the model
  const conf = await turn(rec('create_booking', { guest_name: 'Hendricks family', house_id: 'h-sol', arrival: '2027-08-14', departure: '2027-08-28', rent: 92000, status: 'confirmed' }, {
    extra_proposals: [{ kind: 'record_payment', summary: 'Received 40.000 · Hendricks family', fields: { booking_id: 'b-hend', guest_name: 'Hendricks family', amount: 40000, date: '2026-11-25', method: 'transfer', payment_label: 'Deposit' } }] }), { bookings: STAYS3 });
  const direct = await turn(noModel, { text: 'Answer to "Through an agency, or direct?" (agency_name): Direct', state: conf.state, tapped: { field: 'agency_name', value: 'Direct' }, bookings: STAYS3 });
  const p = direct.proposals.find(x => x.kind === 'record_payment');
  assert.deepEqual([p.fields.booking_id, p.fields.guest_name], [null, 'Hendricks family'], JSON.stringify(p));
  // an amended confirmation for the Kensingtons, which the model put on the Kennedys' stay: asked, never renamed
  const ken = [wS('b-ken', 'Kennedy family', 'Sol', '2027-08-07', '2027-08-21'), STAYS3[0]];
  const upd = await turn(rec('update_booking', { booking_id: 'b-ken', guest_name: 'Kensington family', check_in_time: '18:00' }), { bookings: ken });
  assert.equal(upd.proposal.question && upd.proposal.question.field, 'booking_id', JSON.stringify(upd.proposal));
  assert.match(upd.proposal.reply, /The name printed, “Kensington family”, is not the name on that stay/);
  assert.ok(!('guest_name' in upd.proposal.fields));
  const kept = await turn(noModel, { text: said('booking_id', 'Kennedy family · Sol · 2027-08-07'), state: upd.state, tapped: { field: 'booking_id', value: 'b-ken' }, bookings: ken });
  assert.deepEqual([kept.proposal.fields.booking_id, kept.proposal.fields.check_in_time, 'guest_name' in kept.proposal.fields, kept.proposal.done], ['b-ken', '18:00', false, true]);
});

test('pay5/boo1: money already on the stay is not filed again; money that is a planned line marks that line received', async () => {
  // the line on the stay was written from the bank's advice: it keeps the payer and reference printed (round 4)
  const rossi = [wS('b-rossi', 'Rossi family', 'Roca', '2027-06-05', '2027-06-19', { rent: 120000, payments: [{ id: 'p1', label: 'Deposit', amount: 60000, due: '2026-12-01', received: '2026-12-01', payer: 'ROSSI MARCO', reference: 'VILLA ROCA DEPOSITO' }] })];
  // the same payer and reference the same day: most likely the same transfer, but asked, never refused (check of round 4:
  // a guest whose bank caps one transfer sends two alike the same day)
  const again = await turn(pay({ booking_id: 'b-rossi', guest_name: 'Marco Rossi', amount: 60000, date: '2026-12-01', reference: 'VILLA ROCA DEPOSITO' }), { bookings: rossi });
  assert.equal(again.proposal.question && again.proposal.question.field, 'dup_check', JSON.stringify(again.proposals));
  assert.equal(again.proposal.question.text, 'The stay of Rossi family already has 60,000 € received on 1 December, from the same payer with the same reference. Is this that payment, or another one?');
  assert.ok(!again.proposals.some(x => x.kind === 'record_payment' && x.done), 'no card before he answers');
  // round 4: a line typed in (nobody knows who paid it) the same day is no proof: the card says it, and Confirm asks once
  const typedIn = [wS('b-rossi', 'Rossi family', 'Roca', '2027-06-05', '2027-06-19', { rent: 120000, payments: [{ id: 'p1', label: 'Deposit', amount: 60000, due: '2026-12-01', received: '2026-12-01' }] })];
  const warned0 = await turn(pay({ booking_id: 'b-rossi', guest_name: 'Rossi', amount: 60000, date: '2026-12-01' }), { bookings: typedIn });
  const warned = await tapRent(warned0, { bookings: typedIn });   // (rule A: labelled Deposit)
  assert.deepEqual([warned.proposal.kind, warned.proposal.done, warned.proposal.question || null], ['record_payment', true, null], JSON.stringify(warned.proposal));
  assert.ok(warned.proposal.unresolved.includes('A 60,000 € payment on 1 December is already on this stay. Is this a second one?'), JSON.stringify(warned.proposal.unresolved));
  // a day later it may be another payment: asked (check c3), never refused
  const dayAfter = await turn(pay({ booking_id: 'b-rossi', guest_name: 'Rossi', amount: 60000, date: '2026-12-02' }), { bookings: rossi });
  assert.equal(dayAfter.proposal.question && dayAfter.proposal.question.field, 'dup_check', JSON.stringify(dayAfter.proposal));
  // the same amount five days apart is another payment
  const other = await tapRent(await turn(pay({ booking_id: 'b-rossi', guest_name: 'Rossi', amount: 60000, date: '2026-11-26' }), { bookings: rossi }), { bookings: rossi });
  assert.deepEqual([other.proposal.kind, other.proposal.fields.booking_id, other.proposal.done], ['record_payment', 'b-rossi', true]);
  // the Hendersons' confirmation photographed again: the deposit it shows received is on the stay already
  const plan = [{ id: 'p1', label: 'Deposit', amount: 48000, due: '2026-11-20', received: '2026-11-20' }, { id: 'p2', label: 'Balance', amount: 48000, due: '2027-05-08', received: null }];
  const hend = [wS('b-hend', 'Henderson family', 'Roca', '2027-08-07', '2027-08-21', { rent: 96000, payments: plan })];
  const conf = await turn(rec('update_booking', { booking_id: 'b-hend', rent: 96000, guest_count: 12 }, { reply: 'The confirmation of the Henderson stay you already have.',
    extra_proposals: [{ kind: 'record_payment', summary: 'Received 48.000 · Henderson family', fields: { guest_name: 'Henderson family', amount: 48000, date: '2026-11-20', method: 'transfer', payment_label: 'Deposit' } }] }), { bookings: hend });
  // (round 4: the deposit on the stay was typed in, so who paid it is not known: its card says it is there already, and
  // Confirm asks once before anything is written)
  // (rule A: the payment is labelled Deposit: asked rent or security deposit, after the update card)
  assert.deepEqual(conf.proposals.map(x => x.kind), ['record_payment', 'update_booking'], JSON.stringify(conf.proposals));
  const conf2 = await tapRent(conf, { bookings: hend });
  assert.ok(conf2.proposal.unresolved.includes('A 48,000 € payment on 20 November is already on this stay. Is this a second one?'), JSON.stringify(conf2.proposal));
  // the balance arrives: the card marks the planned Balance line, read off a document or said
  const bal = await turn(pay({ booking_id: 'b-hend', guest_name: 'Henderson', amount: 48000, date: '2026-12-02', payment_label: 'Balance' }), { bookings: hend });
  assert.deepEqual([bal.proposal.fields.booking_id, bal.proposal.fields.payment_line_id, bal.proposal.done], ['b-hend', 'p2', true]);
  const spoken = await turn(pay({ booking_id: 'b-hend', guest_name: 'Henderson', amount: 48000, date: '2026-12-02', payment_label: 'Balance' }), { bookings: hend, text: 'The Hendersons paid the 48,000 balance yesterday by transfer' });
  assert.equal(spoken.proposal.fields.payment_line_id, 'p2');
  // another amount is a line of its own
  const part = await turn(pay({ booking_id: 'b-hend', guest_name: 'Henderson', amount: 20000, date: '2026-12-02', payment_label: 'Balance' }), { bookings: hend });
  assert.equal(part.proposal.fields.payment_line_id, undefined);
});

test('pay10: money received above the rent, or above the rent less the agency\'s commission, is flagged on the card', async () => {
  const dupont = [wS('b-dupont', 'Dupont family', 'Sol', '2027-07-10', '2027-07-24', { rent: 80000, commission: 16000, source: 'agency' })];
  const gross = await turn(pay({ booking_id: 'b-dupont', guest_name: 'Dupont', amount: 80000, date: '2026-12-02', payment_label: 'Balance' }), { bookings: dupont });
  assert.equal(gross.proposal.done, true, 'a warning only');
  assert.match(gross.proposal.unresolved.join(' '), /would come to 80,000 €, more than the 64,000 € left after the agency’s commission of 16,000 €/);
  const over = await turn(pay({ booking_id: 'b-smith', guest_name: 'Smith', amount: 100000, date: '2026-12-02', payment_label: 'Balance' }), { bookings: STAYS3 });
  assert.match(over.proposal.unresolved.join(' '), /would come to 100,000 €, more than the rent of 96,000 €/);
  const fine = await turn(pay({ booking_id: 'b-smith', guest_name: 'Smith', amount: 20000 }), { bookings: STAYS3 });
  assert.deepEqual(fine.proposal.unresolved, []);
});

test('pay11: money dated after today is not filed; he is asked whether it has arrived', async () => {
  const r = await turn(pay({ booking_id: 'b-smith', guest_name: 'Smith', amount: 20000, date: '2026-12-05' }), { bookings: STAYS3 });
  assert.equal(r.proposal.question && r.proposal.question.field, 'date', JSON.stringify(r.proposal));
  assert.match(r.proposal.reply, /5 December is after today.*Has it arrived\?/);
  assert.deepEqual(ids(r.proposal.question), ['2026-05-12', '2026-12-03', '__not_yet'], 'the day and month the other way round first');
  assert.equal(r.proposal.fields.date, null);
  const notYet = await turn(noModel, { text: 'Answer to "Has it arrived?" (date): Not yet', state: r.state, tapped: { field: 'date', value: '__not_yet' }, bookings: STAYS3 });
  assert.deepEqual(notYet.proposals.map(x => x.kind), ['answer']);
  assert.match(notYet.proposal.reply, /nothing is filed/);
  const today = await tapRent(await turn(noModel, { text: 'Answer to "Has it arrived?" (date): Today', state: r.state, tapped: { field: 'date', value: '2026-12-03' }, bookings: STAYS3 }), { bookings: STAYS3 });   // (rule A: labelled Deposit)
  assert.deepEqual([today.proposal.fields.date, today.proposal.fields.booking_id, today.proposal.done], ['2026-12-03', 'b-smith', true]);
  // "Not yet" files nothing, and the other records of the document still come
  const two = await turn(pay({ booking_id: 'b-smith', guest_name: 'Smith', amount: 20000, date: '2026-12-15' }, { extra_proposals: [{ kind: 'record_payment', summary: 'Rossi 30.000', fields: { booking_id: 'b-rossi', guest_name: 'Rossi', amount: 30000, date: '2026-11-30', method: 'transfer', payment_label: 'Deposit' } }] }), { bookings: STAYS3 });
  assert.equal((two.state.pending || []).length, 1);
  const rest = await turn(noModel, { text: 'Answer to "Has it arrived?" (date): Not yet', state: two.state, tapped: { field: 'date', value: '__not_yet' }, bookings: STAYS3 });
  // (rule A: the Rossi line is labelled Deposit: it is asked rent or security deposit, after the sentence)
  assert.deepEqual(rest.proposals.map(x => [x.kind, x.fields.booking_id || null, x.question && x.question.field]), [['record_payment', 'b-rossi', 'money_kind']]);
  assert.match(rest.proposal.reply, /nothing is filed/);
  // said, not photographed, the same
  const spoken = await turn(pay({ booking_id: 'b-smith', guest_name: 'Smith', amount: 20000, date: '2026-12-15' }), { bookings: STAYS3, text: 'The Smiths paid 20,000 on the 15th' });
  assert.equal(spoken.proposal.question && spoken.proposal.question.field, 'date');
});

test('inv12: an expense whose payee is a guest with a stay is asked which way the money went', async () => {
  const mul = [wS('b-muller', 'Müller family', 'Blau', '2026-11-28', '2026-12-12', { rent: 85000 })];
  const recibi = rec('create_expense', { vendor: 'Müller family', date: '2026-12-02', amount: 1800, category: 'chef_catering', description: 'Recibí: chef privado', method: 'cash' }, { reply: 'A handwritten receipt for a private chef, 1.800 €.' });
  const r = await turn(recibi, { bookings: mul });
  assert.equal(r.proposal.question && r.proposal.question.field, 'direction', JSON.stringify(r.proposal));
  assert.equal(r.proposal.question.text, 'Did you pay the Müllers, or did they pay you?');
  assert.deepEqual(ids(r.proposal.question), ['paid_out', 'paid_in']);
  const paidMe = await turn(noModel, { text: 'Answer to "Did you pay the Müllers, or did they pay you?" (direction): They paid me', state: r.state, tapped: { field: 'direction', value: 'paid_in' }, bookings: mul });
  assert.deepEqual([paidMe.proposal.kind, paidMe.proposal.fields.booking_id, paidMe.proposal.fields.guest_name, paidMe.proposal.fields.amount, paidMe.proposal.fields.date], ['record_payment', 'b-muller', 'Müller family', 1800, '2026-12-02'], JSON.stringify(paidMe.proposal));
  const paidThem = await turn(noModel, { text: 'Answer to "Did you pay the Müllers, or did they pay you?" (direction): I paid them', state: r.state, tapped: { field: 'direction', value: 'paid_out' }, bookings: mul });
  assert.deepEqual([paidThem.proposal.kind, paidThem.proposal.fields.vendor], ['create_expense', 'Müller family']);
});

test('inv6: the villa of a photographed document comes from the document or his answer, never from an earlier message', async () => {
  const thread = [{ role: 'user', text: 'Paid Antonio 350 cash for the pool at Roca' }, { role: 'assistant', text: 'Here is the card.' }];
  const r = await turn(rec('create_expense', { vendor: 'Iberdrola Clientes SAU', invoice_number: '21260930118', date: '2026-11-30', amount: 2904, category: 'electricity', method: 'direct_debit' }), { bookings: STAYS3, thread });
  assert.equal(r.proposal.question && r.proposal.question.field, 'house_id', JSON.stringify(r.proposal));
  assert.ok(!r.proposal.fields.house_id);
  const sol = await turn(noModel, { thread: thread.concat([{ role: 'user', text: PHOTO }]), text: said('house_id', 'Sol'), state: r.state, tapped: { field: 'house_id', value: 'h-sol' }, bookings: STAYS3 });
  assert.deepEqual([sol.proposal.fields.house_id, sol.proposal.done], ['h-sol', true]);
});

// ---------- stage 3: kinds of documents (the Worker on its own) ----------
const exp = (f, more) => rec('create_expense', Object.assign({ date: '2026-11-27', method: 'transfer', house_id: 'h-blau' }, f), more);

test('inv10: a figure over 500,000 is asked once, the figure read offered; the figure he gives then is accepted', async () => {
  const obra = exp({ vendor: 'Construcciones Can Toni SL', invoice_number: 'C-2026/88', amount: '572.000,00', category: 'maintenance_repairs' }, { reply: 'Invoice for the new pool house.' });
  const a = await turn(obra, { bookings: STAYS3 });
  assert.equal(a.proposal.question && a.proposal.question.field, 'amount', JSON.stringify(a.proposal));
  assert.match(a.proposal.question.text, /572,000 € for one invoice does not look right/);
  assert.deepEqual(ids(a.proposal.question), ['572000'], 'the figure read, to tap');
  // he taps it, or types it: the card has it, nothing asked again
  const tapped = await turn(noModel, { text: 'Answer to "What is the total?" (amount): 572,000 €', state: a.state, tapped: { field: 'amount', value: '572000' }, bookings: STAYS3 });
  assert.deepEqual([tapped.proposal.fields.amount, tapped.proposal.question, tapped.proposal.done], [572000, null, true], JSON.stringify(tapped.proposal));
  const typed = await turn(noModel, { text: '572.000', state: a.state, bookings: STAYS3 });
  assert.deepEqual([typed.proposal.fields.amount, typed.proposal.done], [572000, true], JSON.stringify(typed.proposal));
  // said in words, through the model: accepted too
  const words = await turn(exp({ vendor: 'Construcciones Can Toni SL', invoice_number: 'C-2026/88', amount: 572000, category: 'maintenance_repairs' }), { text: 'Yes, it really is 572,000', state: a.state, bookings: STAYS3 });
  assert.deepEqual([words.proposal.fields.amount, words.proposal.done], [572000, true], JSON.stringify(words.proposal));
  // a rent over 500,000 the same
  const big = await turn(rec('create_booking', { guest_name: 'Al-Rashid family', house_id: 'h-sol', arrival: '2027-07-01', departure: '2027-08-31', rent: '620.000', source_channel: 'direct', status: 'confirmed' }), { bookings: STAYS3 });
  const rq = big.proposal.question;
  assert.equal(rq && rq.field, 'rent', JSON.stringify(big.proposal));
  assert.deepEqual(ids(rq), ['620000']);
  const rent = await turn(noModel, { text: 'Answer to "What is the rent?" (rent): 620,000 €', state: big.state, tapped: { field: 'rent', value: '620000' }, bookings: STAYS3 });
  assert.equal(rent.proposal.fields.rent, 620000, JSON.stringify(rent.proposal));
  assert.notEqual(rent.proposal.question && rent.proposal.question.field, 'rent');
});

test('boo11: a commission outside 0-100 % is asked, never kept; a stay of more than 31 nights read off a document is asked once', async () => {
  const book = (f, more) => rec('create_booking', Object.assign({ guest_name: 'Lindqvist family', house_id: 'h-sol', rent: 96000, status: 'confirmed', guest_count: 10 }, f), more);
  // the agency's 19,200 € put in the percent
  const c = await turn(book({ arrival: '2027-07-03', departure: '2027-07-17', agency_name: 'Ibiza Luxury Villas', commission_pct: 19200, source_channel: 'agency' }), { bookings: STAYS3 });
  assert.equal(c.proposal.question && c.proposal.question.field, 'commission_pct', JSON.stringify(c.proposal));
  assert.equal(c.proposal.question.text, 'A commission of 19,200 % cannot be right. What commission does Ibiza Luxury Villas take?');
  assert.deepEqual(ids(c.proposal.question), ['20'], 'the share of the rent it makes');
  assert.equal(c.proposal.fields.commission_pct ?? null, null);
  const c2 = await turn(noModel, { text: 'Answer to "What commission?" (commission_pct): 20 %', state: c.state, tapped: { field: 'commission_pct', value: '20' }, bookings: STAYS3 });
  assert.deepEqual([c2.proposal.fields.commission_pct, c2.proposal.done], [20, true], JSON.stringify(c2.proposal));
  const neg = await turn(book({ arrival: '2027-07-03', departure: '2027-07-17', agency_name: 'Ibiza Luxury Villas', commission_pct: -15, source_channel: 'agency' }), { bookings: STAYS3 });
  assert.equal(neg.proposal.question && neg.proposal.question.field, 'commission_pct');
  // "07/03/2027" read as 7 March: 132 nights; the date the other way round is offered first
  const l = await turn(book({ arrival: '2027-03-07', departure: '2027-07-17', source_channel: 'direct' }), { bookings: STAYS3 });
  assert.equal(l.proposal.question && l.proposal.question.field, 'arrival', JSON.stringify(l.proposal));
  assert.match(l.proposal.reply, /The dates read, 7 March to 17 July, make 132 nights\. When do they arrive\?/);
  assert.deepEqual(ids(l.proposal.question), ['2027-07-03', '2027-03-07']);
  const l2 = await turn(noModel, { text: 'Answer to "When do they arrive?" (arrival): 3 July', state: l.state, tapped: { field: 'arrival', value: '2027-07-03' }, bookings: STAYS3 });
  assert.deepEqual([l2.proposal.fields.arrival, l2.proposal.fields.departure, l2.proposal.done], ['2027-07-03', '2027-07-17', true], JSON.stringify(l2.proposal));
  // the departure misread
  const d = await turn(book({ arrival: '2027-07-03', departure: '2027-11-07', source_channel: 'direct' }), { bookings: STAYS3 });
  assert.equal(d.proposal.question && d.proposal.question.field, 'departure', JSON.stringify(d.proposal));
  assert.deepEqual(ids(d.proposal.question), ['2027-07-11', '2027-11-07']);
  // a summer of 45 nights is what he says it is: asked once, then kept
  const s45 = await turn(book({ arrival: '2027-07-01', departure: '2027-08-15', source_channel: 'direct' }), { bookings: STAYS3 });
  assert.deepEqual(ids(s45.proposal.question), ['2027-07-01']);
  const k = await turn(noModel, { text: 'Answer to "When do they arrive?" (arrival): 1 July', state: s45.state, tapped: { field: 'arrival', value: '2027-07-01' }, bookings: STAYS3 });
  assert.deepEqual([k.proposal.fields.arrival, k.proposal.fields.departure, k.proposal.done], ['2027-07-01', '2027-08-15', true], JSON.stringify(k.proposal));
  // said, not photographed: no question about the length
  const said45 = await turn(book({ arrival: '2027-07-01', departure: '2027-08-15', source_channel: 'direct' }), { bookings: STAYS3, text: 'The Lindqvists booked Sol from 1 July to 15 August, 96,000 direct' });
  assert.notEqual(said45.proposal.question && said45.proposal.question.field, 'arrival');
});

test('boo12: a platform document answers "Through an agency, or direct?": the platform is the agency and the source', async () => {
  const air = f => rec('create_booking', Object.assign({ guest_name: 'Okafor family', house_id: 'h-sol', arrival: '2027-07-03', departure: '2027-07-10', rent: 42000, status: 'confirmed', guest_count: 8 }, f), { summary: 'Airbnb reservation confirmed, HMABC123' });
  // the model gave the source; the host fee is printed
  const a = await turn(air({ source_channel: 'airbnb', commission_pct: 15 }), { bookings: STAYS3 });
  assert.notEqual(a.proposal.question && a.proposal.question.field, 'agency_name', JSON.stringify(a.proposal));
  assert.deepEqual([a.proposal.fields.agency_name, a.proposal.fields.source_channel, a.proposal.fields.commission_pct, a.proposal.done], ['Airbnb', 'airbnb', 15, true]);
  // no source, no agency: what the document says it is (its summary); no fee printed: the fee is asked, never the agency
  const b = await turn(rec('create_booking', { guest_name: 'Okafor family', house_id: 'h-sol', arrival: '2027-07-03', departure: '2027-07-10', rent: 42000, status: 'confirmed' }, { summary: 'Booking.com reservation 4012345678' }), { bookings: STAYS3 });
  assert.equal(b.proposal.question && b.proposal.question.field, 'commission_pct', JSON.stringify(b.proposal));
  assert.equal(b.proposal.question.text, 'What commission does Booking.com take?');
  assert.deepEqual([b.proposal.fields.agency_name, b.proposal.fields.source_channel], ['Booking.com', 'booking_com']);
  // a platform he already has, with its fee: nothing to ask
  const v = await turn(rec('create_booking', { guest_name: 'Okafor family', house_id: 'h-sol', arrival: '2027-07-03', departure: '2027-07-10', rent: 42000, status: 'confirmed', source_channel: 'other' }, { summary: 'Vrbo booking confirmation' }), { bookings: STAYS3, ctx: { agencies: [{ id: 'ag-vrbo', name: 'Vrbo', commission_pct: 8 }] } });
  assert.deepEqual([v.proposal.fields.agency_name, v.proposal.fields.source_channel, v.proposal.question, v.proposal.done], ['Vrbo', 'other', null, true], JSON.stringify(v.proposal));
  // said: "through Airbnb" the same
  const s = await turn(rec('create_booking', { guest_name: 'Okafor family', house_id: 'h-sol', arrival: '2027-07-03', departure: '2027-07-10', rent: 42000, commission_pct: 15 }), { bookings: STAYS3, text: 'The Okafors booked Sol through Airbnb, 3 to 10 July, 42,000, 15% fee' });
  assert.deepEqual([s.proposal.fields.agency_name, s.proposal.fields.source_channel], ['Airbnb', 'airbnb'], JSON.stringify(s.proposal));
  // a document with no platform and no agency still asks (control)
  const c = await turn(rec('create_booking', { guest_name: 'Okafor family', house_id: 'h-sol', arrival: '2027-07-03', departure: '2027-07-10', rent: 42000, status: 'confirmed' }, { summary: 'Reservation confirmation' }), { bookings: STAYS3 });
  assert.equal(c.proposal.question && c.proposal.question.field, 'agency_name');
});

test('inv5: a total the base and IVA printed contradict is asked once ("Is the total X €?"), never written without his answer', async () => {
  // the base read as the total: 1,000 € and IVA 21 % of 210 €
  const a = await turn(exp({ vendor: 'Endesa Energía XXI', invoice_number: 'PI26E0500001', amount: 1000, vat: 210, vat_pct: 21, category: 'electricity', method: 'direct_debit' }), { bookings: STAYS3 });
  assert.equal(a.proposal.question && a.proposal.question.field, 'amount', JSON.stringify(a.proposal));
  assert.equal(a.proposal.question.text, 'The IVA of 210 € is 21 % of 1,000 €, so 1,000 € is the base, not the total. Is the total 1,210 €?');
  assert.deepEqual(ids(a.proposal.question), ['1210', '1000']);
  assert.equal(a.proposal.fields.amount ?? null, null, 'no total until he says');
  const a2 = await turn(noModel, { text: 'Answer to "Is the total 1,210 €?" (amount): 1,210 €', state: a.state, tapped: { field: 'amount', value: '1210' }, bookings: STAYS3 });
  assert.deepEqual([a2.proposal.fields.amount, a2.proposal.done], [1210, true], JSON.stringify(a2.proposal));
  // base and IVA printed that do not make the total read: asked; the figure he gives is kept, with the warning
  const b = await turn(exp({ vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/300', amount: 1300, net: 1000, vat: 210, vat_pct: 21, category: 'pool' }), { bookings: STAYS3 });
  assert.equal(b.proposal.question && b.proposal.question.field, 'amount', JSON.stringify(b.proposal));
  assert.equal(b.proposal.question.text, 'The base of 1,000 € and the IVA of 210 € make 1,210 €, not 1,300 €. Is the total 1,210 €?');
  const b2 = await turn(noModel, { text: '1.300', state: b.state, bookings: STAYS3 });
  assert.deepEqual([b2.proposal.fields.amount, b2.proposal.done], [1300, true], JSON.stringify(b2.proposal));
  assert.match(b2.proposal.unresolved.join(' '), /Base \+ IVA does not equal the total/);
  // within 1 € (rounding on the lines): nothing asked
  const c = await turn(exp({ vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/301', amount: 1210.4, net: 1000, vat: 210, vat_pct: 21, category: 'pool' }), { bookings: STAYS3 });
  assert.deepEqual([c.proposal.question, c.proposal.fields.amount, c.proposal.done], [null, 1210.4, true], JSON.stringify(c.proposal));
  // a right invoice: nothing asked
  const d = await turn(exp({ vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/302', amount: 1210, net: 1000, vat: 210, vat_pct: 21, category: 'pool' }), { bookings: STAYS3 });
  assert.deepEqual([d.proposal.question, d.proposal.done], [null, true]);
});

test('inv1: a supplier\'s credit note is never money received and never put on a stay; he is told, nothing is filed', async () => {
  // Endesa's factura rectificativa, -145,20 €
  const a = await turn(exp({ vendor: 'Endesa Energía XXI', invoice_number: 'AB26-000123', amount: -145.2, net: -120, vat: -25.2, vat_pct: 21, category: 'electricity', description: 'Factura rectificativa de PI26E0412987' }), { bookings: STAYS3 });
  assert.deepEqual(a.proposals.map(x => x.kind), ['answer'], JSON.stringify(a.proposals));
  assert.equal(a.proposal.reply, 'This is a credit note of 145.2 € from Endesa Energía XXI. Credit notes are not filed from a photo yet, so nothing is filed. To lower what you paid, change the original expense from Endesa Energía XXI.');
  assert.equal(a.state.mode, 'idle');
  // filed by the model as money received from the supplier: never put on the only stay; money received is at most asked
  // about ("Which stay?"), never refused as a credit note (round 4, d4 in tests/live-photo-round4.test.mjs)
  const b = await turn(rec('record_payment', { guest_name: 'Piscinas Ibiza SL', amount: 242, date: '2026-11-30', method: 'transfer' }, { summary: 'Credit note (factura de abono) from Piscinas Ibiza' }), { bookings: [STAYS3[0]] });
  assert.deepEqual([b.proposal.kind, b.proposal.question && b.proposal.question.field, b.proposal.fields.booking_id || null], ['record_payment', 'booking_id', null], JSON.stringify(b.proposals));
  // a credit note beside an invoice on the same PDF: the invoice is the card, the credit note a sentence
  const c = await turn(exp({ vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/310', amount: 605, net: 500, vat: 105, vat_pct: 21, category: 'pool' }, {
    extra_proposals: [{ kind: 'create_expense', summary: 'Abono F-2026/290', fields: { vendor: 'Piscinas Ibiza SL', invoice_number: 'A-2026/12', amount: -121, date: '2026-11-27', category: 'pool', house_id: 'h-blau' } }] }), { bookings: STAYS3 });
  assert.deepEqual(c.proposals.map(x => [x.kind, x.fields.amount]), [['create_expense', 605]], JSON.stringify(c.proposals));
  assert.match(c.proposal.reply, /credit note of 121 € from Piscinas Ibiza SL/);
  // a bank line "ABONO TRANSFERENCIA" is money in (control)
  // (rule A: labelled Deposit, it is asked rent or security deposit, then filed)
  const d = await tapRent(await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 20000, reference: 'ABONO TRANSFERENCIA SMITH JOHN' }, { summary: 'Bank advice: ABONO TRANSFERENCIA' }), { bookings: STAYS3 }), { bookings: STAYS3 });
  assert.deepEqual([d.proposal.kind, d.proposal.fields.booking_id, d.proposal.done], ['record_payment', 'b-smith', true], JSON.stringify(d.proposal));
});

test('boo6: a document for other dates than the stay the model picked is never a silent move of that stay', async () => {
  // the Smiths' confirmation for 10-24 July 2027; their stay in the records is 3-17 July. The photo message says "does not
  // name one", which was read as his "not"
  const a = await turn(rec('update_booking', { booking_id: 'b-smith', guest_name: 'Smith family', arrival: '2027-07-10', departure: '2027-07-24' }, { summary: 'Booking confirmation, Smith family' }), { bookings: STAYS3 });
  assert.equal(a.proposal.question && a.proposal.question.field, 'stay_change', JSON.stringify(a.proposal));
  assert.equal(a.proposal.question.text, 'This document has the Smiths from 10 July to 24 July; their stay in the records is 3 July to 17 July. Does it change that stay, or is it a new booking?');
  assert.deepEqual(ids(a.proposal.question), ['__change', '__new_stay']);
  // a new booking: the dates read, the Smiths and their villa; their stay stays as it is
  const n = await turn(noModel, { text: 'Answer to "Does it change that stay?" (stay_change): New booking', state: a.state, tapped: { field: 'stay_change', value: '__new_stay' }, bookings: STAYS3 });
  assert.deepEqual([n.proposal.kind, n.proposal.fields.booking_id, n.proposal.fields.guest_name, n.proposal.fields.house_id, n.proposal.fields.arrival, n.proposal.fields.departure], ['create_booking', undefined, 'Smith family', 'h-blau', '2027-07-10', '2027-07-24'], JSON.stringify(n.proposal));
  // a change: the update of that stay, nothing asked again
  const c = await turn(noModel, { text: 'Answer to "Does it change that stay?" (stay_change): Change that stay', state: a.state, tapped: { field: 'stay_change', value: '__change' }, bookings: STAYS3 });
  assert.deepEqual([c.proposal.kind, c.proposal.fields.booking_id, c.proposal.fields.arrival, c.proposal.done], ['update_booking', 'b-smith', '2027-07-10', true], JSON.stringify(c.proposal));
  // another family's document put on the Smiths' stay, for other dates: a new booking
  const k = await turn(rec('update_booking', { booking_id: 'b-smith', guest_name: 'Kensington family', arrival: '2027-09-04', departure: '2027-09-11', house_id: 'h-blau' }), { bookings: STAYS3 });
  assert.deepEqual([k.proposal.kind, k.proposal.fields.booking_id, k.proposal.fields.guest_name], ['create_booking', undefined, 'Kensington family'], JSON.stringify(k.proposal));
  // only the departure differs: an update of that stay (a stay made longer)
  const x = await turn(rec('update_booking', { booking_id: 'b-smith', guest_name: 'Smith family', departure: '2027-07-20' }), { bookings: STAYS3 });
  assert.deepEqual([x.proposal.kind, x.proposal.fields.booking_id, x.proposal.done], ['update_booking', 'b-smith', true], JSON.stringify(x.proposal));
  // his own words after the photo decide: "move the Smiths to these dates"
  const w = await turn(rec('update_booking', { booking_id: 'b-smith', guest_name: 'Smith family', arrival: '2027-07-10', departure: '2027-07-24' }), { bookings: STAYS3, thread: [{ role: 'user', text: PHOTO }, { role: 'assistant', text: 'A booking confirmation for the Smiths.' }], text: 'Move the Smiths to these dates' });
  assert.deepEqual([w.proposal.kind, w.proposal.fields.booking_id, w.proposal.done], ['update_booking', 'b-smith', true], JSON.stringify(w.proposal));
});

test('boo5: a document that prints a villa he does not have is asked "Which villa?", never put on the open villa', async () => {
  const open = { ctx: { activeHouse: 'h-blau' }, bookings: STAYS3 };
  const inv = f => exp(Object.assign({ vendor: 'Jardines Can Toni SL', invoice_number: 'A2026/170', amount: 990, category: 'garden' }, f));
  // "Villa Es Cubells" printed, Blau open on the screen; the model left the villa empty, or put the open one
  for (const house_id of [null, 'h-blau']) {
    const a = await turn(inv({ house_id, villa_printed: 'Villa Es Cubells' }), open);
    assert.equal(a.proposal.question && a.proposal.question.field, 'house_id', house_id + ': ' + JSON.stringify(a.proposal));
    assert.equal(a.proposal.question.text, 'I do not know a villa called “Villa Es Cubells”. Which one do you mean?');
    assert.deepEqual(ids(a.proposal.question), ['h-blau', 'h-roca', 'h-sol']);
    assert.equal(a.proposal.fields.house_id ?? null, null);
    const sol = await turn(noModel, { text: said('house_id', 'Sol'), state: a.state, tapped: { field: 'house_id', value: 'h-sol' }, ...open });
    assert.deepEqual([sol.proposal.fields.house_id, sol.proposal.done, 'villa_printed' in sol.proposal.fields], ['h-sol', true, false], JSON.stringify(sol.proposal));
  }
  // a booking confirmation the same
  const b = await turn(rec('create_booking', { guest_name: 'Okafor family', villa_printed: 'Can Rafal', arrival: '2027-07-03', departure: '2027-07-10', rent: 42000, source_channel: 'direct', status: 'confirmed' }), open);
  assert.equal(b.proposal.question && b.proposal.question.field, 'house_id', JSON.stringify(b.proposal));
  // the villa printed is one of his: that one, whatever is open
  const r = await turn(inv({ house_id: 'h-blau', villa_printed: 'CAN ROCA - Sant Josep de sa Talaia' }), open);
  assert.deepEqual([r.proposal.fields.house_id, r.proposal.done], ['h-roca', true], JSON.stringify(r.proposal));
  // no villa printed: the open villa (control)
  const n = await turn(inv({ house_id: null }), open);
  assert.deepEqual([n.proposal.fields.house_id, n.proposal.done], ['h-blau', true], JSON.stringify(n.proposal));
  // money on a stay takes the stay's villa: nothing to ask
  // (rule A: labelled Deposit, only rent or security deposit is asked)
  const p0 = await turn(pay({ booking_id: 'b-rossi', guest_name: 'ROSSI MARCO', amount: 30000, villa_printed: 'Villa Es Cubells' }), open);
  assert.equal(p0.proposal.fields.house_id, 'h-roca', JSON.stringify(p0.proposal));
  const p = await tapRent(p0, open);
  assert.deepEqual([p.proposal.fields.house_id, p.proposal.done], ['h-roca', true], JSON.stringify(p.proposal));
});

test('boo2: a booking document already in the records, past stays included, files nothing; another year is asked', async () => {
  const all = [{ id: 'b-dupont', guest: 'Dupont family', house: 'Sol', arrival: '2026-08-10', departure: '2026-08-24', status: 'completed' }, { id: 'b-smith', guest: 'Smith family', house: 'Blau', arrival: '2027-07-03', departure: '2027-07-17', status: 'confirmed' }];
  const o = { bookings: STAYS3, ctx: { all_stays: all } };
  const conf = f => rec('create_booking', Object.assign({ house_id: 'h-sol', rent: 80000, source_channel: 'direct', status: 'confirmed', guest_count: 10 }, f), { summary: 'Booking confirmation' });
  // last summer's confirmation photographed: that stay, which has left
  const past = await turn(conf({ guest_name: 'Famille Dupont', arrival: '10/08/2026', departure: '24/08/2026' }), o);
  assert.deepEqual(past.proposals.map(x => x.kind), ['answer'], JSON.stringify(past.proposals));
  assert.equal(past.proposal.reply, 'This booking is already recorded: Dupont family at Sol, 10 August to 24 August. Nothing new is filed. If something on it changed, tell me what.');
  assert.equal(past.state.mode, 'idle');
  // a stay to come, photographed a second time
  const again = await turn(conf({ guest_name: 'SMITH', house_id: 'h-blau', arrival: '2027-07-03', departure: '2027-07-17' }), o);
  assert.deepEqual(again.proposals.map(x => x.kind), ['answer'], JSON.stringify(again.proposals));
  assert.match(again.proposal.reply, /already recorded: Smith family at Blau, 3 July to 17 July/);
  // the Duponts again next summer, same days: asked
  const next = await turn(conf({ guest_name: 'Dupont family', arrival: '2027-08-10', departure: '2027-08-24' }), o);
  assert.equal(next.proposal.question && next.proposal.question.field, 'same_stay', JSON.stringify(next.proposal));
  assert.equal(next.proposal.question.text, 'Dupont family already has a stay at Sol from 10 August 2026. Is this the same stay, or a new booking?');
  assert.deepEqual(ids(next.proposal.question), ['__same', '__new_stay']);
  const isNew = await turn(noModel, { text: 'Answer to "Is this the same stay?" (same_stay): New booking', state: next.state, tapped: { field: 'same_stay', value: '__new_stay' }, ...o });
  assert.deepEqual([isNew.proposal.kind, isNew.proposal.fields.arrival, isNew.proposal.done], ['create_booking', '2027-08-10', true], JSON.stringify(isNew.proposal));
  const same = await turn(noModel, { text: 'Answer to "Is this the same stay?" (same_stay): Same stay', state: next.state, tapped: { field: 'same_stay', value: '__same' }, ...o });
  assert.deepEqual([same.proposals.map(x => x.kind), same.proposal.reply], [['answer'], 'Then nothing new is filed.']);
  // another villa, or another family: a new booking (control)
  const other = await turn(conf({ guest_name: 'Dupont family', house_id: 'h-roca', arrival: '2026-08-10', departure: '2026-08-24' }), o);
  assert.equal(other.proposal.kind, 'create_booking');
  // the villa asked first: compared once he says it
  const later = await turn(conf({ guest_name: 'Dupont family', house_id: null, arrival: '2026-08-10', departure: '2026-08-24' }), o);
  assert.equal(later.proposal.question && later.proposal.question.field, 'house_id', JSON.stringify(later.proposal));
  const sol = await turn(noModel, { text: said('house_id', 'Sol'), state: later.state, tapped: { field: 'house_id', value: 'h-sol' }, ...o });
  assert.deepEqual(sol.proposals.map(x => x.kind), ['answer'], JSON.stringify(sol.proposals));
});

test('boo10: a cancellation document is one change that sets the status cancelled, never a delete', async () => {
  const want = r => [r.proposals.map(x => x.kind), r.proposal.fields, r.proposal.done];
  // the model filed the agency's cancellation email as a delete, as a status, or as a change with other fields
  for (const m of [rec('delete_booking', { booking_id: 'b-rossi', guest_name: 'Rossi family' }), rec('set_status', { booking_id: 'b-rossi', ops_status: 'cancelled' }), rec('update_booking', { booking_id: 'b-rossi', guest_name: 'Rossi family', status: 'cancelled', arrival: '2027-06-05', departure: '2027-06-19', rent: 0 })]) {
    const r = await turn(m, { bookings: STAYS3 });
    assert.deepEqual(want(r), [['update_booking'], { booking_id: 'b-rossi', status: 'cancelled' }, true], m.kind + ': ' + JSON.stringify(r.proposal));
  }
  // no stay given: the stay of the name printed
  const byName = await turn(rec('update_booking', { guest_name: 'J. HENDERSON', status: 'cancelled' }, { summary: 'Cancellation of the Henderson booking' }), { bookings: STAYS3 });
  assert.deepEqual(want(byName), [['update_booking'], { booking_id: 'b-hend', status: 'cancelled' }, true], JSON.stringify(byName.proposal));
  // two stays of that name: asked
  const two = await turn(rec('delete_booking', { guest_name: 'Müller' }), { bookings: MULLERS });
  assert.deepEqual([two.proposal.question && two.proposal.question.field, ids(two.proposal.question)], ['booking_id', ['b-mu-blau', 'b-mu-sol']], JSON.stringify(two.proposal));
  const picked = await turn(noModel, { text: said('booking_id', 'Müller family · Sol'), state: two.state, tapped: { field: 'booking_id', value: 'b-mu-sol' }, bookings: MULLERS });
  assert.deepEqual(want(picked), [['update_booking'], { booking_id: 'b-mu-sol', status: 'cancelled' }, true], JSON.stringify(picked.proposal));
  // nobody of that name: nothing to cancel
  const none = await turn(rec('delete_booking', { guest_name: 'Brown' }), { bookings: STAYS3 });
  assert.deepEqual([none.proposals.map(x => x.kind), none.proposal.reply], [['answer'], 'No stay in the records is in the name “Brown”, so nothing is cancelled.']);
  // said, not photographed: as before (control)
  const spoken = await turn(rec('delete_booking', { booking_id: 'b-rossi' }), { bookings: STAYS3, text: 'Delete the Rossi booking, I entered it by mistake' });
  assert.equal(spoken.proposal.kind, 'delete_booking');
});

test('boo9/pay8: money read off a document that is the security deposit becomes it, or is asked with the record kept', async () => {
  const on = { bookings: STAYS3, ctx: { deposits_on: true } };
  // a confirmation: the Garcias' booking with a 25,000 security deposit, and 25,000 received; nothing says which it is
  const conf = await turn(rec('create_booking', { guest_name: 'Garcia family', house_id: 'h-sol', arrival: '2027-08-07', departure: '2027-08-21', rent: 110000, deposit: 25000, source_channel: 'direct', status: 'confirmed', guest_count: 12 }, {
    extra_proposals: [{ kind: 'record_payment', summary: 'Received 25.000 · Garcia family', fields: { guest_name: 'Garcia family', amount: 25000, date: '2026-11-28', method: 'transfer', payment_label: 'Deposit' } }] }), on);
  assert.equal(conf.proposal.question && conf.proposal.question.field, 'money_kind', JSON.stringify(conf.proposals));
  assert.match(conf.proposal.reply, /Garcia family \(Deposit\): Is the 25,000 € rent, or the security deposit\?$/);
  assert.deepEqual(ids(conf.proposal.question), ['__rent', '__security']);
  assert.deepEqual(conf.proposals.slice(1).map(x => x.kind), ['create_booking'], 'the booking card is shown now');
  // the security deposit: its card, for the Garcias' stay once it is confirmed
  const sec = await turn(noModel, { text: 'Answer to "rent, or the security deposit?" (money_kind): Security deposit', state: conf.state, tapped: { field: 'money_kind', value: '__security' }, ...on });
  assert.deepEqual([sec.proposal.kind, sec.proposal.fields.deposit_step, sec.proposal.fields.amount, sec.proposal.fields.guest_name, sec.proposal.fields.booking_id, sec.proposal.fields.date, sec.proposal.done], ['security_deposit', 'received', 25000, 'Garcia family', null, '2026-11-28', true], JSON.stringify(sec.proposal));
  // rent: the payment, for the new stay
  const rent = await turn(noModel, { text: 'Answer to "rent, or the security deposit?" (money_kind): Rent', state: conf.state, tapped: { field: 'money_kind', value: '__rent' }, ...on });
  assert.deepEqual([rent.proposal.kind, rent.proposal.fields.amount, rent.proposal.fields.booking_id ?? null, rent.proposal.done], ['record_payment', 25000, null, true], JSON.stringify(rent.proposal));
  // a Spanish bank advice: "TRANSFERENCIA DEP. GARANTIA SMITH" speaks of the security deposit, yet only his own words file
  // it as one (rule A): asked, with the record kept; Security deposit gives its card for the Smiths' stay
  for (const reference of ['TRANSFERENCIA DEP. GARANTIA SMITH', 'FIANZA VILLA BLAU SMITH', 'Garantía estancia julio']) {
    const g0 = await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 25000, payment_label: 'Other', reference }), on);
    kindAsked(g0);
    assert.deepEqual([g0.proposal.fields.booking_id, g0.proposal.fields.amount], ['b-smith', 25000], reference + ': ' + JSON.stringify(g0.proposal));
    const g = await turn(noModel, { text: 'Answer (money_kind): Security deposit', state: g0.state, tapped: { field: 'money_kind', value: '__security' }, ...on });
    assert.deepEqual([g.proposal.kind, g.proposal.fields.deposit_step, g.proposal.fields.booking_id, g.proposal.fields.amount], ['security_deposit', 'received', 'b-smith', 25000], reference + ': ' + JSON.stringify(g.proposal));
  }
  // a document that cannot be told ("75,000 including the fianza"): asked with buttons, the record kept (it was a sentence)
  const mixed = await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 75000, payment_label: 'Balance' }, { summary: '75.000 received, including the fianza' }), on);
  assert.equal(mixed.proposal.question && mixed.proposal.question.field, 'money_kind', JSON.stringify(mixed.proposal));
  assert.equal(mixed.proposal.fields.amount, 75000);
  // said, not photographed: the same question (rule A: with its two buttons and the record kept; it was a sentence alone)
  const spoken = await turn(pay({ booking_id: 'b-smith', guest_name: 'Smith', amount: 85000 }), { ...on, text: 'The Smiths sent 85000 including the security deposit' });
  kindAsked(spoken);
  assert.deepEqual([spoken.proposal.reply, spoken.proposal.fields.amount, spoken.proposal.fields.booking_id], ['Is the 85,000 € rent, or the security deposit?', 85000, 'b-smith']);
});

test('inv7: a supplier\'s meter or service deposit is an expense; a document asked which it is keeps its record', async () => {
  const on = { bookings: STAYS3, ctx: { deposits_on: true } };
  // Aqualia's new contract: "Fianza contador 120,00 €"
  const aq = await turn(exp({ vendor: 'Aqualia', invoice_number: 'AQ-ALTA-2211', amount: 120, category: 'water', description: 'Fianza contador agua, alta de suministro' }, { summary: 'Aqualia: fianza 120 € for the water meter' }), on);
  assert.deepEqual([aq.proposal.kind, aq.proposal.fields.amount, aq.proposal.fields.vendor, aq.proposal.done], ['create_expense', 120, 'Aqualia', true], JSON.stringify(aq.proposal));
  // a receipt for a fianza paid to a guest: asked with buttons, with the record and the photo kept
  const mul = [wS('b-muller', 'Müller family', 'Blau', '2026-11-20', '2026-12-01', { status: 'completed', deposit_cents: 500000, deposit_received_on: '2026-11-20', deposit_received_cents: 500000, deposit_returned_on: null })];
  const g = await turn(exp({ vendor: 'Müller family', amount: 5000, date: '2026-12-02', category: 'other', description: 'Fianza 5.000 €' }, { summary: 'Recibo: fianza 5.000 € familia Müller' }), { bookings: mul, ctx: { deposits_on: true } });
  assert.equal(g.proposal.question && g.proposal.question.field, 'money_kind', JSON.stringify(g.proposal));
  assert.equal(g.proposal.question.text, 'Is the 5,000 € an expense, or part of a security deposit given back?');
  assert.deepEqual(ids(g.proposal.question), ['__expense', '__deposit_back']);
  assert.equal(g.proposal.document, true, 'the photo stays with the record');
  const back = await turn(noModel, { text: 'Answer to "an expense, or a deposit given back?" (money_kind): Security deposit given back', state: g.state, tapped: { field: 'money_kind', value: '__deposit_back' }, bookings: mul, ctx: { deposits_on: true } });
  assert.deepEqual([back.proposal.kind, back.proposal.fields.deposit_step, back.proposal.fields.amount, back.proposal.fields.date, back.proposal.document], ['security_deposit', 'returned', 5000, '2026-12-02', true], JSON.stringify(back.proposal));
  assert.notEqual(back.proposal.question && back.proposal.question.field, 'amount', 'what was printed is not asked again');
  const asExp = await turn(noModel, { text: 'Answer to "an expense, or a deposit given back?" (money_kind): An expense', state: g.state, tapped: { field: 'money_kind', value: '__expense' }, bookings: mul, ctx: { deposits_on: true } });
  assert.deepEqual([asExp.proposal.kind, asExp.proposal.fields.amount, asExp.proposal.fields.date], ['create_expense', 5000, '2026-12-02'], JSON.stringify(asExp.proposal));
  assert.notEqual(asExp.proposal.question && asExp.proposal.question.field, 'money_kind', 'asked once');
});

test('inv4: an invoice photographed twice is filed once; two equal monthly bills are two invoices', async () => {
  // what the site sends: the expenses of the last 120 days, with their invoice numbers
  const filed = [{ id: 'e-1', vendor: 'Endesa Energía XXI, S.L.U.', amount: 182.4, date: '2026-11-27', category: 'electricity', invoice: 'PI26E-0412987' },
    { id: 'e-2', vendor: 'Aqualia', amount: 64.1, date: '2026-10-30', category: 'water', invoice: null }];
  const on = { ctx: { expenses: filed } };
  // the same number printed without its dash, the payee spelled without accents and company form: no card
  const same = await turn(exp({ vendor: 'ENDESA ENERGIA XXI SLU', invoice_number: 'PI26E0412987', amount: '182,40', category: 'electricity' }), on);
  assert.deepEqual([same.proposals.map(x => x.kind), same.proposal.reply], [['answer'], 'This invoice is already recorded: Endesa Energía XXI, S.L.U. PI26E-0412987, 182.40 €, 27 November 2026. Nothing new is filed.'], JSON.stringify(same.proposals));
  // no number on the bill: the same payee, total and date may be it: asked (check c4), never refused
  const noNum = await turn(exp({ vendor: 'Aqualia', amount: 64.1, category: 'water', date: '30/10/2026' }), on);
  assert.deepEqual([noNum.proposal.question && noNum.proposal.question.field, noNum.proposal.question && noNum.proposal.question.text], ['dup_check', 'This looks like an invoice already recorded: Aqualia, 64.10 €, 30 October 2026. Is it the same one, or another?'], JSON.stringify(noNum.proposals));
  // the next month's bill for the same total: a new invoice (control)
  const next = await turn(exp({ vendor: 'Aqualia', amount: 64.1, category: 'water', date: '2026-11-30' }), on);
  assert.deepEqual([next.proposal.kind, next.proposal.fields.amount, next.proposal.done], ['create_expense', 64.1, true], JSON.stringify(next.proposal));
  // another number of the same supplier, the same total and date: a new invoice (control)
  const other = await turn(exp({ vendor: 'Endesa', invoice_number: 'PI26E0412988', amount: 182.4, category: 'electricity' }), on);
  assert.deepEqual([other.proposal.kind, other.proposal.done], ['create_expense', true], JSON.stringify(other.proposal));
  // a false match refuses a real invoice. Small suppliers each start at invoice 1: the same number from another payee with
  // another total is another invoice
  const f1 = await turn(exp({ vendor: 'Fontanería Joan', invoice_number: 'F-001', amount: 380, category: 'maintenance_repairs' }), { ctx: { expenses: filed.concat([{ id: 'e-3', vendor: 'Electricidad Vara', amount: 420, date: '2026-11-20', category: 'maintenance_repairs', invoice: 'F001', house: 'Blau' }]) } });
  assert.deepEqual([f1.proposal.kind, f1.proposal.done], ['create_expense', true], JSON.stringify(f1.proposal));
  // two butane bottles bought the same day for two villas, no number: two receipts; for the same villa, asked (check c4)
  const gas = filed.concat([{ id: 'e-4', vendor: 'Repsol Butano', amount: 23.5, date: '2026-11-27', category: 'other', invoice: null, house: 'Sol' }]);
  const forBlau = await turn(exp({ vendor: 'Repsol Butano', amount: 23.5, category: 'other', house_id: 'h-blau' }), { ctx: { expenses: gas } });
  assert.deepEqual([forBlau.proposal.kind, forBlau.proposal.fields.house_id], ['create_expense', 'h-blau'], JSON.stringify(forBlau.proposal));
  const forSol = await turn(exp({ vendor: 'Repsol Butano', amount: 23.5, category: 'other', house_id: 'h-sol' }), { ctx: { expenses: gas } });
  assert.equal(forSol.proposal.question && forSol.proposal.question.text, 'This looks like an invoice already recorded: Repsol Butano (Sol), 23.50 €, 27 November 2026. Is it the same one, or another?');
  // another bar on the same street, the same total and day: "Bar Costa" is not "Bar Sa Punta"
  const bar = await turn(exp({ vendor: 'Bar Sa Punta', amount: 48, category: 'other' }), { ctx: { expenses: [{ id: 'e-5', vendor: 'Bar Costa', amount: 48, date: '2026-11-27', category: 'other', invoice: null, house: 'Blau' }] } });
  assert.equal(bar.proposal.kind, 'create_expense', JSON.stringify(bar.proposal));
  // a booking document with that invoice beside it: the booking card, and the invoice is said to be recorded
  const both = await turn(rec('create_booking', { guest_name: 'Okafor family', house_id: 'h-sol', arrival: '2027-07-10', departure: '2027-07-17', rent: 70000, source_channel: 'direct', status: 'confirmed', guest_count: 8 }, {
    extra_proposals: [{ kind: 'create_expense', summary: 'Endesa', fields: { vendor: 'Endesa', invoice_number: 'pi26e 0412987', amount: 182.4, category: 'electricity', date: '2026-11-27', method: 'direct_debit', house_id: 'h-sol' } }] }), on);
  assert.deepEqual(both.proposals.map(x => x.kind), ['create_booking'], JSON.stringify(both.proposals));
  assert.match(both.proposal.reply, /This invoice is already recorded: Endesa Energía XXI, S\.L\.U\. PI26E-0412987/);
  // said, not photographed: the card, with the warning folded the same way
  const spoken = await turn(exp({ vendor: 'Endesa', invoice_number: 'pi26e 0412987', amount: 182.4, category: 'electricity' }), { ...on, text: 'Endesa invoice pi26e 0412987, 182.40 by direct debit' });
  assert.equal(spoken.proposal.kind, 'create_expense');
  assert.ok((spoken.proposal.unresolved || []).includes('Invoice pi26e 0412987 from Endesa is already filed'), JSON.stringify(spoken.proposal.unresolved));
  // the prompt keeps ten expenses, as before: the index of 120 days stays out of it
  const many = Array.from({ length: 40 }, (_, i) => ({ id: 'm-' + i, vendor: 'Ferretería Can Pep', amount: 10 + i, date: '2026-11-' + String(1 + (i % 28)).padStart(2, '0'), category: 'maintenance_repairs', invoice: 'FCP-' + (100 + i) }));
  let prompt = '';
  const seen = await turn(b => { prompt = JSON.stringify(b); return exp({ vendor: 'Ferretería Can Pep', invoice_number: 'FCP 105', amount: 15, date: '2026-11-06', category: 'maintenance_repairs' }); }, { ctx: { expenses: many } });
  assert.ok((prompt.match(/FCP-1\d\d/g) || []).length <= 20, 'at most ten expenses (and the ones he names) in the prompt');
  assert.equal(seen.proposal.kind, 'answer', 'yet the invoice is found among all of them: ' + JSON.stringify(seen.proposal));
});

// ---------- stage 3, the check of the patch (3 December 2026): what it broke, and what it left open ----------
test('check c1 (inv1): a credit-note word met in another sense is no credit note; money received is never refused as one', async () => {
  const mul = [wS('b-mul', 'Müller family', 'Sol', '2027-08-07', '2027-08-21', { rent: 100000 })];
  // a German bank advice: "Gutschrift" is the line of money in
  // (rule A: labelled Deposit, it is asked rent or security deposit, then filed)
  const de = await tapRent(await turn(pay({ booking_id: 'b-mul', guest_name: 'Hans Müller', amount: 50000, date: '2026-12-02', reference: 'Gutschrift Überweisung Villa Sol August' }, { summary: 'Gutschrift 50.000 € von Hans Müller' }), { bookings: mul, ctx: { language: 'Deutsch' } }), { bookings: mul, ctx: { language: 'Deutsch' } });
  assert.deepEqual([de.proposal.kind, de.proposal.fields.booking_id, de.proposal.done], ['record_payment', 'b-mul', true], JSON.stringify(de.proposal));
  const de2 = await turn(pay({ booking_id: 'b-mul', guest_name: 'MUELLER HANS', amount: 50000, date: '2026-12-02' }, { summary: 'Kontoauszug: Gutschrift 50.000,00 EUR' }), { bookings: mul, ctx: { language: 'Deutsch' } });
  assert.equal(de2.proposal.kind, 'record_payment', JSON.stringify(de2.proposal));
  // French replies with the verb "avoir"
  const fr = await turn(exp({ vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/240', amount: 605, net: 500, vat: 105, vat_pct: 21, category: 'pool' }, { summary: 'Facture Piscinas Ibiza 605 €', reply: 'Il semble y avoir une seule facture : Piscinas Ibiza, 605 €.' }), { ctx: { language: 'Français' } });
  assert.deepEqual([fr.proposal.kind, fr.proposal.done], ['create_expense', true], JSON.stringify(fr.proposal));
  const fr2 = await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 20000 }, { summary: 'Virement reçu de 20 000 € de SMITH JOHN', reply: 'Un virement de John Smith, sans avoir de référence de réservation.' }), { ctx: { language: 'Français' } });
  assert.equal(fr2.proposal.kind, 'record_payment', JSON.stringify(fr2.proposal));
  // a plain invoice that says a credit note was deducted from it
  const es = await turn(exp({ vendor: 'Endesa', invoice_number: 'PI26E0500001', date: '2026-11-30', amount: 847, net: 700, vat: 147, vat_pct: 21, category: 'electricity', method: 'direct_debit', description: 'Factura noviembre; descontado abono de la factura PI26E0398811' }, { summary: 'Endesa 847 €' }));
  assert.deepEqual([es.proposal.kind, es.proposal.fields.amount, es.proposal.done], ['create_expense', 847, true], JSON.stringify(es.proposal));
  // a credit note is still told by its title, or its negative total
  const title = await turn(exp({ vendor: 'Muebles Ibiza SL', invoice_number: 'R-12', amount: 300, category: 'furniture_decor' }, { summary: 'Factura rectificativa R-12, Muebles Ibiza' }));
  assert.deepEqual([title.proposal.kind, /credit note of 300 € from Muebles Ibiza SL/.test(title.proposal.reply)], ['answer', true], JSON.stringify(title.proposal));
  const avoir = await turn(exp({ vendor: 'Blanchisserie du Port SARL', amount: 80, category: 'laundry_linen' }, { summary: 'Avoir n° A-77, Blanchisserie du Port' }), { ctx: { language: 'Français' } });
  assert.equal(avoir.proposal.kind, 'answer', JSON.stringify(avoir.proposal));
});

test('check c9 (inv12): a plain invoice of a firm that carries a guest\'s surname is a card; only a payee that is the guest is asked', async () => {
  const fam = [wS('b-garcia', 'García family', 'Blau', '2027-07-03', '2027-07-17'), wS('b-mart', 'Martínez family', 'Roca', '2027-08-03', '2027-08-17'), wS('b-ribas', 'Ribas', 'Sol', '2027-06-03', '2027-06-10')];
  for (const vendor of ['Jardinería García SL', 'Fontanería Martínez e Hijos SL', 'Hermanos Ribas SL', 'Electricité Garcia SARL', 'Garcia Pool Service', 'Ribas S.L.']) {
    const r = await turn(exp({ vendor, invoice_number: 'F-' + vendor.length, date: '2026-11-28', amount: 363, net: 300, vat: 63, vat_pct: 21, category: 'maintenance_repairs' }, { summary: vendor + ' 363 €' }), { bookings: fam });
    assert.deepEqual([r.proposal.kind, r.proposal.done, r.proposal.question], ['create_expense', true, null], vendor + ': ' + JSON.stringify(r.proposal.question));
  }
  // the guest as payee is still asked (control): "familia García", "Mr Martínez"
  for (const vendor of ['familia García', 'Mr Martínez']) {
    const r = await turn(exp({ vendor, date: '2026-12-02', amount: 1800, category: 'chef_catering', description: 'Recibí: chef privado', method: 'cash' }), { bookings: fam });
    assert.equal(r.proposal.question && r.proposal.question.field, 'direction', vendor + ': ' + JSON.stringify(r.proposal));
  }
});

test('check c7 (pay2): a typed payment of a returning guest goes on the coming stay; a stay that left fully paid is not asked about', async () => {
  // the Smiths stayed in August 2026 (paid in full) and come back in July 2027 (balance owed); the site sends the stay that
  // left as left_stays
  const past = wS('b-smith-26', 'Smith family', 'Blau', '2026-08-01', '2026-08-15', { status: 'completed', rent: 90000, payments: [{ id: 'q1', label: 'Rent', amount: 90000, received: '2026-07-01', due: '2026-07-01', payer: 'SMITH JOHN', reference: 'CAN BLAU AGOSTO' }] });
  const next = wS('b-smith-27', 'Smith family', 'Blau', '2027-07-03', '2027-07-17', { rent: 100000, payments: [{ id: 'p1', label: 'Deposit', amount: 30000, received: '2026-11-01', due: '2026-11-01' }] });
  for (const [text, language] of [['The Smiths paid 20,000 by transfer today', 'English'], ['Los Smith han pagado hoy 20.000 por transferencia', 'Spanish'], ['Les Smith ont payé 20 000 par virement aujourd\'hui', 'French']]) {
    const r = await turn(pay({ booking_id: 'b-smith-27', guest_name: 'Smith family', amount: 20000, date: '2026-12-03', payment_label: 'Balance' }, { summary: 'Smiths 20,000' }), { text, bookings: [next], left: [past], ctx: { language } });
    assert.deepEqual([r.proposal.kind, r.proposal.fields.booking_id, r.proposal.done, r.proposal.question], ['record_payment', 'b-smith-27', true, null], language + ': ' + JSON.stringify(r.proposal));
  }
  // a stay that left with money still to come is still found when typed (an agency's payout)
  const dupont = wS('b-dupont', 'Dupont family', 'Sol', '2026-08-10', '2026-08-24', { status: 'completed', rent: 80000, commission: 16000, source: 'agency', payments: [] });
  const payout = await turn(pay({ booking_id: 'b-dupont', guest_name: 'Dupont family', amount: 64000, date: '2026-12-02', payment_label: 'Balance' }), { text: 'Ibiza Luxury paid the 64,000 for the Duponts yesterday', bookings: [next], left: [past, dupont] });
  assert.deepEqual([payout.proposal.fields.booking_id, payout.proposal.done], ['b-dupont', true], JSON.stringify(payout.proposal));
  // read off a document, a stay that left paid in full is still looked at: "SMITH JOHN" fits both stays, so both are offered,
  // and a second photo of the payment is found on the one that left
  const again = await turn(pay({ booking_id: 'b-smith-26', guest_name: 'SMITH JOHN', amount: 90000, date: '2026-07-01', payment_label: 'Rent', reference: 'CAN BLAU AGOSTO' }), { bookings: [next], left: [past] });
  assert.deepEqual(ids(again.proposal.question), ['b-smith-27', 'b-smith-26', '__no_stay'], JSON.stringify(again.proposal));
  const that = await turn(noModel, { text: said('booking_id', 'Smith family · Blau · 2026-08-01'), state: again.state, tapped: { field: 'booking_id', value: 'b-smith-26' }, bookings: [next], left: [past] });
  assert.equal(that.proposal.question && that.proposal.question.text, 'The stay of Smith family already has 90,000 € received on 1 July, from the same payer with the same reference. Is this that payment, or another one?', JSON.stringify(that.proposal));
});

test('check c3 (pay5): the same amount a few days after one on the stay is asked, never refused; the same day too', async () => {
  // the guest splits 50,000 into two transfers of 25,000 because of the bank's daily limit; the first is on the stay
  const smith = [wS('b-smith', 'Smith family', 'Blau', '2027-07-03', '2027-07-17', { rent: 100000, payments: [{ id: 'p1', label: 'Deposit', amount: 25000, received: '2026-12-01', due: '2026-12-01' }] })];
  const second = await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 25000, date: '2026-12-02', reference: 'RESERVA VILLA BLAU 2/2' }), { bookings: smith });
  assert.equal(second.proposal.question && second.proposal.question.field, 'dup_check', JSON.stringify(second.proposal));
  assert.equal(second.proposal.question.text, 'The stay of Smith family already has 25,000 € received on 1 December. Is this that payment, or another one?');
  assert.deepEqual(second.proposal.question.options.map(o => o.label), ['The same one', 'Another payment']);
  assert.doesNotMatch(second.proposal.reply, /already recorded/);
  // another payment: its card, which Confirm does not ask about again
  // (rule A: labelled Deposit, rent or security deposit is asked after it)
  const another = await tapRent(await turn(noModel, { text: 'Answer to "Is this that payment, or another one?" (dup_check): Another payment', state: second.state, tapped: { field: 'dup_check', value: '__another' }, bookings: smith }), { bookings: smith });
  assert.deepEqual([another.proposal.kind, another.proposal.fields.booking_id, another.proposal.fields.amount, another.proposal.fields.another_ok, another.proposal.done], ['record_payment', 'b-smith', 25000, true, true], JSON.stringify(another.proposal));
  // typed: "another one"
  const typed = await tapRent(await turn(noModel, { text: 'another one', state: second.state, bookings: smith }), { bookings: smith });
  assert.deepEqual([typed.proposal.kind, typed.proposal.done], ['record_payment', true], JSON.stringify(typed.proposal));
  // the same one: nothing is filed
  const same = await turn(noModel, { text: 'Answer to "Is this that payment, or another one?" (dup_check): The same one', state: second.state, tapped: { field: 'dup_check', value: '__same' }, bookings: smith });
  assert.deepEqual([same.proposals.map(x => x.kind), same.proposal.reply, same.state.mode], [['answer'], 'Then nothing new is filed.', 'idle'], JSON.stringify(same.proposals));
  // the same amount on the same day from the same payer with the same reference: most likely a second photo of that
  // transfer, but asked, never called recorded (check of round 4: two transfers alike the same day were refused)
  const smithKept = [wS('b-smith', 'Smith family', 'Blau', '2027-07-03', '2027-07-17', { rent: 100000, payments: [{ id: 'p1', label: 'Deposit', amount: 25000, received: '2026-12-01', due: '2026-12-01', payer: 'SMITH JOHN', reference: 'RESERVA VILLA BLAU 1/2' }] })];
  const again = await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 25000, date: '2026-12-01', reference: 'RESERVA VILLA BLAU 1/2' }), { bookings: smithKept });
  assert.equal(again.proposal.question && again.proposal.question.text, 'The stay of Smith family already has 25,000 € received on 1 December, from the same payer with the same reference. Is this that payment, or another one?', JSON.stringify(again.proposals));
  assert.doesNotMatch(again.proposal.reply, /already recorded/);
});

test('check c4 (inv4): an invoice with no number like one in the records is asked once its villa is known, never refused', async () => {
  const filed = [{ id: 'e-1', vendor: 'Repsol Butano', amount: 18.5, date: '2026-12-02', category: 'gas', invoice: null, house: 'Blau' }];
  const ticket = exp({ vendor: 'Repsol Butano', date: '2026-12-02', amount: 18.5, category: 'gas', method: 'cash', house_id: undefined });
  delete ticket.fields.house_id;
  // a second bottle for Roca, photographed in the Roca chat: another ticket, its card
  const roca = await turn(ticket, { ctx: { expenses: filed, activeHouse: 'h-roca' } });
  assert.deepEqual([roca.proposal.kind, roca.proposal.fields.house_id, roca.proposal.done], ['create_expense', 'h-roca', true], JSON.stringify(roca.proposal));
  // in All villas: the villa first; Roca is another ticket
  const all = await turn(ticket, { ctx: { expenses: filed } });
  assert.equal(all.proposal.question && all.proposal.question.field, 'house_id', JSON.stringify(all.proposal));
  const toRoca = await turn(noModel, { text: said('house_id', 'Roca'), state: all.state, tapped: { field: 'house_id', value: 'h-roca' }, ctx: { expenses: filed } });
  assert.deepEqual([toRoca.proposal.kind, toRoca.proposal.fields.house_id, toRoca.proposal.done], ['create_expense', 'h-roca', true], JSON.stringify(toRoca.proposal));
  // Blau, like the one filed: asked, never refused
  const toBlau = await turn(noModel, { text: said('house_id', 'Blau'), state: all.state, tapped: { field: 'house_id', value: 'h-blau' }, ctx: { expenses: filed } });
  assert.equal(toBlau.proposal.question && toBlau.proposal.question.field, 'dup_check', JSON.stringify(toBlau.proposal));
  assert.equal(toBlau.proposal.question.text, 'This looks like an invoice already recorded: Repsol Butano (Blau), 18.50 €, 2 December 2026. Is it the same one, or another?');
  const another = await turn(noModel, { text: 'Answer (dup_check): Another invoice', state: toBlau.state, tapped: { field: 'dup_check', value: '__another' }, ctx: { expenses: filed } });
  assert.deepEqual([another.proposal.kind, another.proposal.fields.house_id, another.proposal.fields.another_ok, another.proposal.done], ['create_expense', 'h-blau', true, true], JSON.stringify(another.proposal));
  const same = await turn(noModel, { text: 'Answer (dup_check): The same one', state: toBlau.state, tapped: { field: 'dup_check', value: '__same' }, ctx: { expenses: filed } });
  assert.deepEqual([same.proposal.kind, same.proposal.reply], ['answer', 'Then nothing new is filed.']);
  // the same number of the same payee with another total: asked, not refused ("1/2026" of 300 € and of 1,200 €)
  const num = await turn(exp({ vendor: 'Fontanería Ribas', invoice_number: '1/2026', date: '2026-11-28', amount: 300, category: 'maintenance_repairs', method: 'cash' }), { ctx: { expenses: [{ id: 'e-3', vendor: 'Fontanería Ribas Hermanos', amount: 1200, date: '2026-01-10', invoice: '1/2026', house: 'Blau' }] } });
  assert.equal(num.proposal.question && num.proposal.question.field, 'dup_check', JSON.stringify(num.proposal));
  // the same number, payee and total: already recorded (control)
  const sure = await turn(exp({ vendor: 'Fontanería Ribas', invoice_number: '1-2026', date: '2026-01-10', amount: 1200, category: 'maintenance_repairs', method: 'cash' }), { ctx: { expenses: [{ id: 'e-3', vendor: 'Fontanería Ribas Hermanos', amount: 1200, date: '2026-01-10', invoice: '1/2026', house: 'Blau' }] } });
  assert.match(sure.proposal.reply, /^This invoice is already recorded: Fontanería Ribas Hermanos 1\/2026, 1,200 €, 10 January 2026\./, JSON.stringify(sure.proposal));
});

test('check c2 (pay8): money that may be the security deposit agreed for the stay, or that only the model calls one, is asked', async () => {
  // the Smiths' stay has a security deposit of 25,000 agreed, none held yet (a database that follows deposits)
  const DEP = { rent: 96000, deposit_cents: 2500000, deposit_received_on: null, deposit_received_cents: null, deposit_returned_on: null };
  const smith = [wS('b-smith', 'Smith family', 'Blau', '2027-07-03', '2027-07-17', DEP)];
  const on = { bookings: smith, ctx: { deposits_on: true } };
  // M5: a transfer of exactly 25,000, "Deposit", nothing that says rent or security deposit
  const m5 = await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 25000, date: '2026-12-02', payment_label: 'Deposit', reference: 'SMITH VILLA BLAU' }, { summary: 'Received 25.000 from Smith (Deposit)' }), on);
  assert.equal(m5.proposal.question && m5.proposal.question.field, 'money_kind', JSON.stringify(m5.proposal));
  assert.equal(m5.proposal.question.text, 'Is the 25,000 € rent, or the security deposit?');
  const rent = await turn(noModel, { text: 'Answer (money_kind): Rent', state: m5.state, tapped: { field: 'money_kind', value: '__rent' }, ...on });
  assert.deepEqual([rent.proposal.kind, rent.proposal.fields.booking_id, rent.proposal.fields.amount, rent.proposal.done], ['record_payment', 'b-smith', 25000, true], JSON.stringify(rent.proposal));
  const held = await turn(noModel, { text: 'Answer (money_kind): Security deposit', state: m5.state, tapped: { field: 'money_kind', value: '__security' }, ...on });
  assert.deepEqual([held.proposal.kind, held.proposal.fields.deposit_step, held.proposal.fields.amount, held.proposal.fields.booking_id], ['security_deposit', 'received', 25000, 'b-smith'], JSON.stringify(held.proposal));
  // rule A: exactly the agreed security deposit is asked even when printed as the balance; labelled Deposit, the same; once
  // Rent is tapped, filed
  const bal = await tapRent(await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 25000, date: '2026-12-02', payment_label: 'Balance', reference: 'SMITH SALDO VILLA BLAU' }), on), on);
  assert.deepEqual([bal.proposal.kind, bal.proposal.done], ['record_payment', true], JSON.stringify(bal.proposal));
  const other = await tapRent(await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 28800, date: '2026-12-02', payment_label: 'Deposit' }), on), on);
  assert.deepEqual([other.proposal.kind, other.proposal.done], ['record_payment', true], JSON.stringify(other.proposal));
  // another amount printed as the balance, nothing that speaks of a deposit: filed (control)
  const plain = await turn(pay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 28800, date: '2026-12-02', payment_label: 'Balance', reference: 'SMITH SALDO VILLA BLAU' }), on);
  assert.deepEqual([plain.proposal.kind, plain.proposal.done], ['record_payment', true], JSON.stringify(plain.proposal));
  // M6: the model files "Depósito 30% reserva" (rent) as a security deposit; nothing printed or said says so: asked
  const m6 = await turn(rec('security_deposit', { booking_id: 'b-smith', guest_name: 'SMITH JOHN', deposit_step: 'received', amount: 28800, date: '2026-12-02', method: 'transfer', description: 'Depósito 30% reserva Villa Blau' }, { summary: 'Depósito 30% reserva Villa Blau' }), on);
  assert.equal(m6.proposal.question && m6.proposal.question.field, 'money_kind', JSON.stringify(m6.proposal));
  const m6rent = await turn(noModel, { text: 'Answer (money_kind): Rent', state: m6.state, tapped: { field: 'money_kind', value: '__rent' }, ...on });
  assert.deepEqual([m6rent.proposal.kind, m6rent.proposal.fields.amount, m6rent.proposal.fields.booking_id, m6rent.proposal.question && m6rent.proposal.question.field], ['record_payment', 28800, 'b-smith', 'payment_label'], JSON.stringify(m6rent.proposal));
  const m6dep = await turn(noModel, { text: 'Answer (payment_label): Deposit', state: m6rent.state, tapped: { field: 'payment_label', value: 'Deposit' }, ...on });
  assert.deepEqual([m6dep.proposal.kind, m6dep.proposal.fields.amount, m6dep.proposal.fields.payment_label, m6dep.proposal.done], ['record_payment', 28800, 'Deposit', true], JSON.stringify(m6dep.proposal));
  // said, the same: a question, never a security deposit card (rule A: with its two buttons and the record kept)
  const typed = await turn(rec('security_deposit', { booking_id: 'b-smith', guest_name: 'Smith family', deposit_step: 'received', amount: 28800, date: '2026-12-02' }), { ...on, text: 'The Smiths paid 28,800 today, the 30% reservation' });
  kindAsked(typed);
  assert.deepEqual([typed.proposal.reply, typed.proposal.fields.amount, typed.proposal.fields.booking_id], ['Is the 28,800 € rent, or the security deposit?', 28800, 'b-smith'], JSON.stringify(typed.proposal));
  // printed words that say security deposit: asked too (rule A: only his own words file it without a question); Security
  // deposit gives its card
  const fianza0 = await turn(rec('security_deposit', { booking_id: 'b-smith', guest_name: 'SMITH JOHN', deposit_step: 'received', amount: 25000, date: '2026-12-02', method: 'transfer', reference: 'FIANZA VILLA BLAU' }, { summary: 'Fianza Villa Blau' }), on);
  kindAsked(fianza0);
  const fianza = await turn(noModel, { text: 'Answer (money_kind): Security deposit', state: fianza0.state, tapped: { field: 'money_kind', value: '__security' }, ...on });
  assert.deepEqual([fianza.proposal.kind, fianza.proposal.fields.booking_id, fianza.proposal.fields.amount, fianza.proposal.done], ['security_deposit', 'b-smith', 25000, true], JSON.stringify(fianza.proposal));
  // his own words that say security deposit: its card, no question (control)
  const his = await turn(rec('security_deposit', { booking_id: 'b-smith', guest_name: 'Smith family', deposit_step: 'received', amount: 25000, date: '2026-12-02', method: 'transfer' }), { ...on, text: 'The Smiths paid their 25,000 security deposit by transfer today' });
  assert.deepEqual([his.proposal.kind, his.proposal.done], ['security_deposit', true], JSON.stringify(his.proposal));
});

test('check c5 (boo6): when the document and the stay are in different years, the question says the years', async () => {
  // the Smiths rebook for July 2028; the model files it as a change of their July 2027 stay
  const a = await turn(rec('update_booking', { booking_id: 'b-smith', guest_name: 'Smith family', arrival: '2028-07-01', departure: '2028-07-15', rent: 105000 }, { summary: 'Smith family · 1 to 15 July 2028' }), { bookings: STAYS3 });
  assert.equal(a.proposal.question && a.proposal.question.field, 'stay_change', JSON.stringify(a.proposal));
  assert.equal(a.proposal.question.text, 'This document has the Smiths from 1 July 2028 to 15 July 2028; their stay in the records is 3 July 2027 to 17 July 2027. Does it change that stay, or is it a new booking?');
  const fr = await turn(rec('update_booking', { booking_id: 'b-smith', guest_name: 'Smith family', arrival: '2028-07-01', departure: '2028-07-15' }), { bookings: STAYS3, ctx: { language: 'Français' } });
  assert.match(fr.proposal.question.text, /du 1 juillet 2028 au 15 juillet 2028 .* du 3 juillet 2027 au 17 juillet 2027/, fr.proposal.question.text);
});

test('check c6 (boo5): a booking document is never put on the open villa; the same guest arriving the same day elsewhere is asked', async () => {
  // the Müllers' agency confirmation prints its own name for the villa ("Villa Azul"); Sol is open on the screen
  const conf = f => rec('create_booking', Object.assign({ guest_name: 'Müller family', arrival: '2027-08-01', departure: '2027-08-15', rent: 120000, house_id: null, agency_name: 'Sonnen Reisen GmbH', commission_pct: 15, guest_count: 10, status: 'confirmed' }, f), { reply: 'A booking confirmation from Sonnen Reisen for the Müller family, 1 to 15 August 2027. The villa printed, Villa Azul, is not one of your villas.' });
  const open = { ctx: { activeHouse: 'h-sol' } };
  // no stay of theirs in the records, the model left the villa printed out: "Which villa?", never Sol
  const none = await turn(conf({}), { ...open, bookings: STAYS3 });
  assert.deepEqual([none.proposal.question && none.proposal.question.field, none.proposal.fields.house_id ?? null], ['house_id', null], JSON.stringify(none.proposal));
  assert.deepEqual(ids(none.proposal.question), ['h-blau', 'h-roca', 'h-sol']);
  // they have a stay at Blau on these very dates: once the villa is another one (read, or his answer), asked whether it is
  // that stay; his "Blau" is that stay
  const mul = STAYS3.concat([wS('b-mul', 'Müller family', 'Blau', '2027-08-01', '2027-08-15', { rent: 120000 })]);
  const SAME = 'Müller family already has a stay at Blau from 1 August 2027. Is this the same stay, or a new booking?';
  const read = await turn(conf({ house_id: 'h-sol' }), { ...open, bookings: mul });
  assert.deepEqual([read.proposal.question && read.proposal.question.field, read.proposal.question && read.proposal.question.text], ['same_stay', SAME], JSON.stringify(read.proposal));
  for (const f of [{}, { villa_printed: 'Villa Azul' }]) {
    const v = await turn(conf(f), { ...open, bookings: mul });
    assert.equal(v.proposal.question && v.proposal.question.field, 'house_id', JSON.stringify(f) + ' ' + JSON.stringify(v.proposal));
    const sol = await turn(noModel, { text: said('house_id', 'Sol'), state: v.state, tapped: { field: 'house_id', value: 'h-sol' }, ...open, bookings: mul });
    assert.deepEqual([sol.proposal.question && sol.proposal.question.field, sol.proposal.question && sol.proposal.question.text], ['same_stay', SAME], JSON.stringify(f) + ' ' + JSON.stringify(sol.proposal));
    const same = await turn(noModel, { text: 'Answer (same_stay): Same stay', state: sol.state, tapped: { field: 'same_stay', value: '__same' }, ...open, bookings: mul });
    assert.deepEqual([same.proposal.kind, same.proposal.reply], ['answer', 'Then nothing new is filed.'], JSON.stringify(same.proposal));
    const nb = await turn(noModel, { text: 'Answer (same_stay): New booking', state: sol.state, tapped: { field: 'same_stay', value: '__new_stay' }, ...open, bookings: mul });
    assert.deepEqual([nb.proposal.kind, nb.proposal.fields.house_id, nb.proposal.done], ['create_booking', 'h-sol', true], JSON.stringify(nb.proposal));
    const blau = await turn(noModel, { text: said('house_id', 'Blau'), state: v.state, tapped: { field: 'house_id', value: 'h-blau' }, ...open, bookings: mul });
    assert.match(blau.proposal.reply, /^This booking is already recorded: Müller family at Blau/, JSON.stringify(blau.proposal));
  }
  // the same villa and day: already recorded, as before (control); another family on those dates: its card (control)
  const twin = await turn(conf({ house_id: 'h-blau' }), { ...open, bookings: mul });
  assert.match(twin.proposal.reply, /^This booking is already recorded: Müller family at Blau/);
  const other = await turn(conf({ guest_name: 'Okafor family', house_id: 'h-roca' }), { ...open, bookings: mul });
  assert.deepEqual([other.proposal.kind, other.proposal.fields.house_id, other.proposal.done], ['create_booking', 'h-roca', true], JSON.stringify(other.proposal));
});

test('check c8 (boo10): a cancellation for a family with several stays is for the stay of the dates printed, or asked', async () => {
  // the Hendersons stay at Roca in August 2027 (b-hend) and again in August 2028
  const two = STAYS3.concat([wS('b-hend-28', 'Henderson family', 'Roca', '2028-08-05', '2028-08-19', { rent: 105000 })]);
  const notice = f => rec('update_booking', Object.assign({ guest_name: 'Henderson family', status: 'cancelled' }, f), { reply: 'A cancellation notice from Ibiza Luxury for the Henderson stay.', summary: 'Cancel Henderson family' });
  // the notice prints 7-21 August 2027; the model picked the 2028 stay: the 2027 stay is the one cancelled, its dates kept
  const a = await turn(notice({ booking_id: 'b-hend-28', arrival: '2027-08-07', departure: '2027-08-21' }), { bookings: two });
  assert.deepEqual([a.proposal.kind, a.proposal.fields, a.proposal.done], ['update_booking', { booking_id: 'b-hend', status: 'cancelled' }, true], JSON.stringify(a.proposal));
  // and the other way round
  const b = await turn(notice({ booking_id: 'b-hend', arrival: '2028-08-05', departure: '2028-08-19' }), { bookings: two });
  assert.deepEqual([b.proposal.fields.booking_id, b.proposal.done], ['b-hend-28', true], JSON.stringify(b.proposal));
  // no dates printed (or none of theirs): "Which stay?", whatever the model picked; his answer is the stay
  for (const f of [{ booking_id: 'b-hend-28' }, { booking_id: 'b-hend', arrival: '2027-09-04' }, {}]) {
    const q = await turn(notice(f), { bookings: two });
    assert.deepEqual([q.proposal.question && q.proposal.question.field, q.proposal.question && q.proposal.question.text, ids(q.proposal.question)], ['booking_id', 'Which stay?', ['b-hend', 'b-hend-28']], JSON.stringify(f) + ' ' + JSON.stringify(q.proposal));
    const pick = await turn(noModel, { text: said('booking_id', 'Henderson family · Roca · 2028-08-05'), state: q.state, tapped: { field: 'booking_id', value: 'b-hend-28' }, bookings: two });
    assert.deepEqual([pick.proposal.kind, pick.proposal.fields.booking_id, pick.proposal.fields.status, pick.proposal.done], ['update_booking', 'b-hend-28', 'cancelled', true], JSON.stringify(pick.proposal));
  }
  // one stay of that name: the model's pick, nothing asked (control)
  const one = await turn(notice({ booking_id: 'b-hend' }), { bookings: STAYS3 });
  assert.deepEqual([one.proposal.fields, one.proposal.done], [{ booking_id: 'b-hend', status: 'cancelled' }, true], JSON.stringify(one.proposal));
});

// ---------- the real chat screen, wired to the real Worker ----------
const ROCA = '00000000-0000-4000-8000-0000000000c2', SOL = '00000000-0000-4000-8000-0000000000c3';
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const daysAgo = n => { const d = new Date(TODAY + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const asPrinted = iso => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);       // 2026-11-27 -> 27/11/2026
const bk = (id, guest, house, arrival, departure, more) => Object.assign({ id, workspace_id: WS, house_id: house, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival, departure, rent_cents: 9600000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }, more || {});
// cards saved in the conversation before this fix: the model's figures and a date copied as printed
const seeded = (id, proposal) => ({ id, workspace_id: WS, house_id: SOL, user_id: USER.id, role: 'app', kind: 'card', body: { proposal: Object.assign({ reply: '', summary: proposal.summary, done: true, confidence: 0.9, question: null, field_sources: [], unresolved: [] }, proposal), summary: proposal.summary, reply: '' }, chat_id: null, created_at: '2026-12-01T10:0' + id.slice(-1) + ':00Z' });
const script = [];
const app = await bootApp({ house: 'all', tables: {
  houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null },
    { id: ROCA, workspace_id: WS, name: 'Can Roca', short_name: 'Roca', accent: '#6F7A48', sort_order: 1, notes: null, photo_path: null },
    { id: SOL, workspace_id: WS, name: 'Villa Sol', short_name: 'Sol', accent: '#9E4A63', sort_order: 2, notes: null, photo_path: null }],
  bookings: [bk('b-smith', 'Smith family', HOUSE, '2027-07-03', '2027-07-17'), bk('b-rossi', 'Rossi family', ROCA, '2027-06-05', '2027-06-19', { rent_cents: 12000000 }), bk('b-muller', 'Müller family', HOUSE, '2027-08-01', '2027-08-15'),
    // stage 2: a second Müller stay, a stay that left this summer through an agency, a stay with its payment plan
    bk('b-mu-sol', 'Müller family', SOL, '2027-09-04', '2027-09-18'),
    bk('b-dupont', 'Dupont family', SOL, daysAgo(115), daysAgo(101), { status: 'completed', rent_cents: 8000000, commission_cents: 1600000, source_channel: 'agency' }),
    bk('b-hend', 'Henderson family', ROCA, '2027-08-07', '2027-08-21', { payments: [{ id: 'hp1', label: 'Deposit', due: daysAgo(13), amount: 4800000, received: daysAgo(13), method: 'transfer' }, { id: 'hp2', label: 'Balance', due: '2027-05-08', amount: 4800000, received: null }] }),
    // stage 3: a database that follows security deposits (migration 007): its stays carry the deposit fields
    bk('b-far', 'Lindgren family', ROCA, '2028-08-05', '2028-08-12', { deposit_received_on: null, deposit_received_cents: null, deposit_returned_on: null })],
  messages: [
    seeded('seed1', { kind: 'record_payment', summary: 'Rossi 12.500', fields: { booking_id: 'b-rossi', guest_name: 'Rossi family', amount: '12.500', date: daysAgo(1), method: 'transfer', payment_label: 'Balance', house_id: ROCA } }),
    seeded('seed2', { kind: 'create_expense', summary: 'Endesa 1.210,00', fields: { vendor: 'Endesa', amount: '1.210,00', category: 'electricity', house_id: SOL, date: daysAgo(2), method: 'direct_debit' } }),
    seeded('seed3', { kind: 'record_payment', summary: 'Smith 20.000 dated as printed', fields: { booking_id: 'b-smith', guest_name: 'Smith family', amount: 20000, date: '03/12/2026', method: 'transfer', payment_label: 'Deposit', house_id: HOUSE } }),
    // stage 2: money read off a document with no stay, the same with his "No stay", and money dated next week
    seeded('seed4', { kind: 'record_payment', summary: 'Weber 45.000 read off a statement', document: true, fields: { guest_name: 'Weber', amount: 45000, date: daysAgo(3), method: 'transfer', payment_label: 'Deposit', house_id: SOL } }),
    seeded('seed5', { kind: 'record_payment', summary: 'Keller 3.000 for no stay', document: true, fields: { guest_name: 'Keller', amount: 3000, date: daysAgo(3), method: 'transfer', payment_label: 'Other', house_id: SOL, no_stay: true } }),
    seeded('seed6', { kind: 'record_payment', summary: 'Rossi 5.000 next week', fields: { booking_id: 'b-rossi', guest_name: 'Rossi family', amount: 5000, date: daysAgo(-6), method: 'transfer', payment_label: 'Extra', house_id: ROCA } })] },
  intake: async body => { const r = await viaWorker(body, b => { const next = script.shift(); if (!next) throw new Error('the model was called with nothing played'); return typeof next === 'function' ? next(b) : next; }); return r.status === 200 ? r.json : { __status: r.status, body: r.json }; } });
after(() => app.close());
const pdf = name => new app.win.File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], name, { type: 'application/pdf' });
const cardOf = re => app.cards().find(c => re.test(c.textContent));
const rows = c => Object.fromEntries([...c.querySelectorAll('.fld')].map(f => [((f.querySelector('.k') || {}).textContent || '').trim(), ((f.querySelector('.v') || {}).textContent || '').trim()]));
const toast = () => (app.$('.toast') || {}).textContent || '';
const chip = re => app.until(() => app.$$('.chips button.chip').find(b => re.test((b.textContent || '').trim())), 'the answer ' + re);
async function photo(name, ...replies) { script.push(...replies); const n = app.log.intake.length; await app.attach(pdf(name)); await app.until(() => app.log.intake.length > n, 'the photo to reach the Worker'); await app.idle(); await sleep(60); }
async function tap(re) { const n = app.log.intake.length; app.click(await chip(re)); await app.until(() => app.log.intake.length > n, 'the answer to reach the Worker'); await app.idle(); await sleep(60); }
async function confirm(re) { const c = await app.until(() => cardOf(re), 'the card ' + re); app.click(app.cardButton(c, /^Confirm/)); await sleep(250); }
const villa = short => { app.click(app.byText('.pill', new RegExp('^' + short + '$'))); return app.until(() => app.$('.pill.on, .pill.active') ? true : true); };

test('pay6/inv2/inv8 on the screen: every record of a document reaches a card, each asked what it lacks, each with the photo', async () => {
  // All villas. Page 1 an invoice with no villa and no way of paying; page 2 an invoice with no villa; and a transfer
  // received for the Smiths. The model copies figures and dates as printed.
  await photo('scan-3-records.pdf', rec('create_expense', { vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/240', date: asPrinted(daysAgo(6)), amount: '605,00', net: '500,00', vat: '105,00', vat_pct: '21%', category: 'pool', description: 'Mantenimiento piscina' }, {
    reply: 'Two invoices and a transfer received.',
    extra_proposals: [
      { kind: 'create_expense', summary: 'Jardines Can Toni 1.452 €', fields: { vendor: 'Jardines Can Toni SL', invoice_number: 'A2026/160', date: asPrinted(daysAgo(5)), amount: '1.452,00', category: 'garden', method: 'transfer' } },
      { kind: 'record_payment', summary: 'Smith 20.000', fields: { booking_id: 'b-smith', guest_name: 'Smith', amount: '20.000', date: asPrinted(daysAgo(2)), method: 'transfer', payment_label: 'Deposit' } }] }));
  await app.until(() => app.bubbles().some(b => /Which villa is this for\?/.test(b)), 'the villa question for the first invoice');
  assert.equal(app.cards().filter(c => /Piscinas|Jardines|Smith/.test(c.textContent)).length, 0, 'the first record is asked first');
  await tap(/^Roca$/);
  await tap(/^Transfer$/);
  // the first invoice is a card now; the second invoice asks its villa
  await app.until(() => cardOf(/Piscinas Ibiza/), 'the first invoice', 6000);
  await app.until(() => app.bubbles().some(b => /Jardines Can Toni 1\.452 €: Which villa is this for\?/.test(b)), 'the villa question for the second invoice');
  await tap(/^Sol$/);
  await app.until(() => cardOf(/Jardines Can Toni/), 'the second invoice card');
  // (rule A: the transfer is labelled Deposit: asked rent or security deposit, never a card before he answers)
  await app.until(() => app.bubbles().some(b => /Is the 20,000 € rent, or the security deposit\?/.test(b)), 'the rent or security deposit question');
  assert.ok(!cardOf(/from Smith/), 'no card for the transfer before he answers');
  await tap(/^Rent$/);
  await app.until(() => cardOf(/from Smith/), 'the transfer card');
  assert.equal(app.db.expenses.length, 0, 'nothing is written before Confirm');
  assert.equal(rows(cardOf(/from Smith/)).Received, '€20.000,00');
  for (const re of [/Piscinas Ibiza/, /Jardines Can Toni/, /from Smith/]) await confirm(re);
  await app.until(() => app.db.expenses.length === 2 && app.db.bookings.find(b => b.id === 'b-smith').payments.length === 1, 'three records written');
  const ex = v => app.db.expenses.find(e => e.vendor === v);
  assert.deepEqual([ex('Piscinas Ibiza SL').house_id, ex('Piscinas Ibiza SL').gross_cents, ex('Piscinas Ibiza SL').date, ex('Piscinas Ibiza SL').source], [ROCA, 60500, daysAgo(6), 'photo']);
  assert.deepEqual([ex('Jardines Can Toni SL').house_id, ex('Jardines Can Toni SL').gross_cents, ex('Jardines Can Toni SL').date, ex('Jardines Can Toni SL').source], [SOL, 145200, daysAgo(5), 'photo'], 'the second invoice: its own villa, from the photo');
  assert.ok(ex('Jardines Can Toni SL').receipt_path && ex('Jardines Can Toni SL').receipt_path === ex('Piscinas Ibiza SL').receipt_path, 'both keep the photographed document');
  const pay = app.db.bookings.find(b => b.id === 'b-smith').payments[0];
  assert.deepEqual([pay.amount, pay.received], [2000000, daysAgo(2)]);
});

test('inv9 on the screen: the reply is shown above its card; no card for money "received" on an invoice he paid', async () => {
  await villa('Blau');
  await photo('piscinas-note.pdf', rec('create_expense', { vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/251', date: asPrinted(daysAgo(2)), amount: 726, category: 'pool', method: 'transfer' }, {
    reply: 'The bottom of the photo is cut off, so the IVA line cannot be read; I left it empty.',
    extra_proposals: [{ kind: 'record_payment', summary: '5.000 € from Müller family', fields: { guest_name: 'Müller family', amount: 5000, payment_label: 'Balance', method: 'cash', date: daysAgo(2) } }] }));
  await app.until(() => cardOf(/F-2026\/251/), 'the invoice card');
  assert.ok(app.bubbles().some(b => /IVA line cannot be read/.test(b)), 'the reply reaches him: ' + JSON.stringify(app.bubbles().slice(-3)));
  assert.ok(!app.cards().some(c => /Money received/.test(c.textContent) && /Müller/.test(c.textContent)), 'no money-received card for the Müllers');
  assert.ok(app.bubbles().some(b => /made no card for it/.test(b)), 'he is told about the payment on the invoice');
});

test('pay7/pay9 at Confirm: money on a card is read with the one parser; a date that is not a day is refused', async () => {
  await villa('Sol');
  // "12.500" is 12,500 euros, never 12.50
  await confirm(/Rossi 12\.500/);
  await app.until(() => app.db.bookings.find(b => b.id === 'b-rossi').payments.length === 1, 'the Rossi payment', 3000);
  assert.equal(app.db.bookings.find(b => b.id === 'b-rossi').payments[0].amount, 1250000);
  await sleep(2700);
  await confirm(/Endesa 1\.210,00/);
  await app.until(() => app.db.expenses.some(e => e.vendor === 'Endesa'), 'the Endesa expense', 3000);
  assert.equal(app.db.expenses.find(e => e.vendor === 'Endesa').gross_cents, 121000);
  await sleep(2700);
  // a card with a date copied as printed shows no "undefined NaN", and Confirm writes nothing
  const c = cardOf(/dated as printed/);
  assert.equal(rows(c).Date, 'Not set');
  await confirm(/dated as printed/);
  await app.until(() => /date/i.test(toast()), 'the refusal');
  assert.deepEqual(app.db.bookings.find(b => b.id === 'b-smith').payments.map(p => p.received), [daysAgo(2)], 'only the earlier payment, nothing dated "03/12/2026"');
});

test('inv11 on the screen: a document with no date is asked; skipped, its card cannot be saved with today', async () => {
  await photo('ticket-torn.pdf', rec('create_expense', { vendor: 'Ferretería Ses Figueretes', amount: '89,90', category: 'maintenance_repairs', method: 'card' }, { reply: 'The top of the ticket is torn off, so the date cannot be read.' }));
  await app.until(() => app.bubbles().some(b => /What date is on the invoice\?/.test(b)), 'the date question');
  app.click(await app.until(() => app.byText('.chips button.link', /^Skip$/), 'Skip'));
  await app.until(() => cardOf(/Ferretería/), 'the card');
  assert.equal(rows(cardOf(/Ferretería/)).Date, 'Not set');
  await confirm(/Ferretería/);
  await app.until(() => /date/i.test(toast()), 'the refusal');
  assert.ok(!app.db.expenses.some(e => /Ferretería/.test(e.vendor || '')), 'never written with today\'s date');
});

// ---------- stage 2 on the screen: money on the right stay ----------
const income = () => app.db.bookings.filter(b => b.source === 'income');
const paysOf = id => app.db.bookings.find(b => b.id === id).payments;

test('pay1/pay12 on the screen: a transfer whose payer fits two stays is asked "Which stay?"; a document card with no stay is never filed as income', async () => {
  const loose = income().length;
  await photo('transfer-muller.pdf', rec('record_payment', { guest_name: 'MÜLLER HANS', amount: '50.000,00', date: asPrinted(daysAgo(1)), method: 'transfer', payment_label: 'Deposit' }, { reply: 'A transfer of 50.000,00 from Hans Müller.' }));
  await app.until(() => app.bubbles().some(b => /Which stay\?/.test(b)), 'the stay question');
  assert.ok(!cardOf(/MÜLLER HANS/), 'no card before he says which stay');
  await chip(/^No stay$/);
  await tap(/^Müller family · Sol/);
  // (rule A: labelled Deposit: asked rent or security deposit, then the card)
  await app.until(() => app.bubbles().some(b => /Is the 50,000 € rent, or the security deposit\?/.test(b)), 'the rent or security deposit question');
  assert.ok(!cardOf(/MÜLLER HANS/), 'no card before he answers');
  await tap(/^Rent$/);
  const c = await app.until(() => cardOf(/MÜLLER HANS/), 'the card');
  assert.match(rows(c)['Goes to'], /^Müller family/);
  await confirm(/MÜLLER HANS/);
  await app.until(() => paysOf('b-mu-sol').length === 1, 'the payment on the Müllers\' Sol stay');
  assert.deepEqual([paysOf('b-mu-sol')[0].amount, paysOf('b-mu-sol')[0].received, paysOf('b-muller').length, income().length], [5000000, daysAgo(1), 0, loose]);
  await sleep(2700);
  // a card read off a document that names no stay: Confirm asks for the stay; "No stay", his word, files it for the villa
  assert.equal(rows(cardOf(/Weber 45\.000/))['Goes to'], 'Not set');
  await confirm(/Weber 45\.000/);
  await app.until(() => /Pick the stay first/.test(toast()), 'the refusal');
  assert.equal(income().length, loose, 'nothing written');
  await sleep(2700);
  await confirm(/Keller 3\.000/);
  await app.until(() => income().length === loose + 1, 'money of no stay, his word');
});

test('pay2 on the screen: the stays that left in the last year are sent with their money; an agency payout goes onto its stay', async () => {
  const loose = income().length;
  await photo('liquidacion-dupont.pdf', rec('record_payment', { guest_name: 'Ibiza Luxury SL', reference: 'Liquidación reserva DUPONT', amount: '64.000,00', date: asPrinted(daysAgo(2)), method: 'transfer', payment_label: 'Balance' }, { reply: 'Ibiza Luxury paid out 64.000,00 for the Dupont stay.' }));
  const sent = app.log.intake[app.log.intake.length - 1].context;
  assert.ok(!sent.bookings.some(s => s.id === 'b-dupont'), 'not among the stays to come');
  const d = (sent.left_stays || []).find(s => s.id === 'b-dupont');
  assert.deepEqual(d && [d.guest, d.house, d.rent, d.commission, d.payments], ['Dupont family', 'Sol', 80000, 16000, []], JSON.stringify(sent.left_stays));
  await app.until(() => cardOf(/64\.000/), 'the card');
  assert.match(rows(cardOf(/64\.000/))['Goes to'], /^Dupont family/);
  await confirm(/64\.000/);
  await app.until(() => paysOf('b-dupont').length === 1, 'the payout on the Dupont stay');
  assert.deepEqual([paysOf('b-dupont')[0].amount, income().length], [6400000, loose], 'onto the stay, never a second income');
  await sleep(2700);
});

test('pay5 on the screen: a second photo of a payment on the stay files nothing; the balance that arrived marks the planned line', async () => {
  // the Smiths' 20,000 of two days ago is on their stay (the first test, read off a statement as "Smith"); the bank advice
  // of it ("SMITH JOHN") is photographed again: asked whether it is that payment (round 4: the payer is the same person, the
  // reference is not known), never filed without his answer
  await photo('transfer-smith-again.pdf', rec('record_payment', { booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: '20.000', date: asPrinted(daysAgo(2)), method: 'transfer', payment_label: 'Deposit' }));
  await app.until(() => app.bubbles().some(b => /The stay of Smith family already has 20,000 € received on .*Is this that payment, or another one\?/.test(b)), 'the question');
  assert.deepEqual(paysOf('b-smith').map(p => [p.amount, p.payer, !!p.doc]), [[2000000, 'Smith', true]], 'the line keeps the payer printed and its photo');
  await tap(/^The same one$/);
  await app.until(() => app.bubbles().some(b => /^Then nothing new is filed\.$/.test(b)), 'the answer');
  assert.equal(paysOf('b-smith').length, 1);
  // the Hendersons' balance of 48,000 arrives: the card marks the planned Balance line
  await photo('saldo-henderson.pdf', rec('record_payment', { booking_id: 'b-hend', guest_name: 'J. HENDERSON', amount: '48.000,00', date: asPrinted(daysAgo(1)), method: 'transfer', payment_label: 'Balance' }));
  const c = await app.until(() => cardOf(/J\. HENDERSON/), 'the card');
  assert.equal(rows(c).Marks, 'the Balance of €48.000 as received');
  await confirm(/J\. HENDERSON/);
  await app.until(() => paysOf('b-hend').find(p => p.id === 'hp2').received, 'the balance line marked');
  assert.deepEqual(paysOf('b-hend').map(p => [p.id, p.received, p.method || null]), [['hp1', daysAgo(13), 'transfer'], ['hp2', daysAgo(1), 'transfer']], 'no third line beside the balance');
  // the newest Undo, under the confirmation just made
  app.click(await app.until(() => app.$$('button').filter(x => /^Undo this$/.test((x.textContent || '').trim())).pop(), 'Undo'));
  await app.until(() => !paysOf('b-hend').find(p => p.id === 'hp2').received, 'the line open again');
  assert.equal(paysOf('b-hend').length, 2);
  await sleep(2700);
});

test('pay11 at Confirm: money dated after today is not written', async () => {
  await confirm(/Rossi 5\.000 next week/);
  await app.until(() => /cannot be in the future/.test(toast()), 'the refusal');
  assert.ok(!paysOf('b-rossi').some(p => p.amount === 500000));
});

// ---------- stage 3 on the screen: kinds of documents ----------
test('boo12 on the screen: an Airbnb confirmation is written with its platform as agency and source', async () => {
  await photo('airbnb-okafor.pdf', rec('create_booking', { guest_name: 'Okafor family', house_id: SOL, arrival: '2027-10-02', departure: '2027-10-09', rent: '42.000', commission_pct: 15, source_channel: 'airbnb', status: 'confirmed', guest_count: 8 }, { summary: 'Airbnb reservation confirmed, HMABC123' }));
  const c = await app.until(() => cardOf(/Okafor/), 'the card');
  assert.equal(rows(c).Agency, 'Airbnb');
  await confirm(/Okafor/);
  const b = await app.until(() => app.db.bookings.find(x => x.guest_name === 'Okafor family'), 'the booking');
  assert.equal(b.source_channel, 'airbnb');
  assert.ok(b.agency_id, 'the platform is its agency');
  assert.equal(b.commission_bps, 1500);
  await sleep(2700);
});

test('boo5 on the screen: with a villa open, a document that prints another villa he does not have never lands on the open villa', async () => {
  await villa('Blau');
  await photo('cubells-garden.pdf', rec('create_expense', { vendor: 'Jardines Es Cubells', invoice_number: 'JC-77', date: asPrinted(daysAgo(3)), amount: '880,00', category: 'garden', method: 'transfer', villa_printed: 'Villa Es Cubells' }));
  await app.until(() => app.bubbles().some(b => /I do not know a villa called “Villa Es Cubells”/.test(b)), 'the villa question');
  assert.ok(!cardOf(/Jardines Es Cubells/), 'no card before he says');
  // he skips it: the card has no villa, never Blau
  app.click(await app.until(() => app.byText('.chips button.link', /^Skip$/), 'Skip'));
  const c = await app.until(() => cardOf(/Jardines Es Cubells/), 'the card');
  assert.notEqual(rows(c).Villa, 'Can Blau', JSON.stringify(rows(c)));
});

test('boo2 on the screen: every stay is sent, past ones included; last summer\'s confirmation photographed again files nothing', async () => {
  const before = app.db.bookings.length;
  await photo('dupont-2026.pdf', rec('create_booking', { guest_name: 'Dupont family', house_id: SOL, arrival: asPrinted(daysAgo(115)), departure: asPrinted(daysAgo(101)), rent: '80.000', agency_name: 'Ibiza Luxury', commission_pct: 20, status: 'confirmed' }, { summary: 'Booking confirmation, Dupont family' }));
  const sent = app.log.intake[app.log.intake.length - 1].context;
  const d = (sent.all_stays || []).find(x => x.id === 'b-dupont');
  assert.deepEqual(d && [d.guest, d.house, d.arrival], ['Dupont family', 'Sol', daysAgo(115)], JSON.stringify(sent.all_stays));
  await app.until(() => app.bubbles().some(b => /This booking is already recorded: Dupont family at Sol/.test(b)), 'the sentence');
  assert.ok(!cardOf(/Dupont family ·/), 'no booking card');
  assert.equal(app.db.bookings.length, before);
});

test('boo10 on the screen: a cancellation card says the money received stays; Confirm sets the status and keeps the payments', async () => {
  const before = paysOf('b-hend').map(x => [x.id, x.amount, x.received]);
  await photo('henderson-cancel.pdf', rec('delete_booking', { booking_id: 'b-hend', guest_name: 'Henderson family' }, { reply: 'The agency cancelled the Henderson stay.', summary: 'Cancellation, Henderson family' }));
  const c = await app.until(() => cardOf(/Cancellation, Henderson family/), 'the card');
  assert.match(c.textContent, /Cancel a booking/);
  assert.equal(rows(c)['New status'], 'Cancelled');
  assert.equal(rows(c)['Money received'], '€48.000 stays recorded on the stay');
  app.click(app.cardButton(c, /^Cancel the booking/)); await sleep(250);
  await app.until(() => app.db.bookings.find(b => b.id === 'b-hend').status === 'cancelled', 'the stay cancelled');
  const b = app.db.bookings.find(x => x.id === 'b-hend');
  assert.ok(!b.deleted_at, 'never deleted');
  assert.deepEqual(paysOf('b-hend').map(x => [x.id, x.amount, x.received]), before, 'the payments stay');
  await sleep(2700);
});

test('boo9 on the screen: the 25,000 security deposit of a new booking read off its confirmation goes onto that stay once it is confirmed', async () => {
  await photo('garcia-confirmation.pdf', rec('create_booking', { guest_name: 'Garcia family', house_id: SOL, arrival: '2027-11-06', departure: '2027-11-13', rent: '60.000', deposit: '25.000', source_channel: 'direct', status: 'confirmed', guest_count: 10 }, {
    extra_proposals: [{ kind: 'record_payment', summary: 'Received 25.000 · Garcia family', fields: { guest_name: 'Garcia family', amount: '25.000', date: asPrinted(daysAgo(3)), method: 'transfer', payment_label: 'Deposit' } }] }));
  await app.until(() => app.bubbles().some(b => /Is the 25,000 € rent, or the security deposit\?/.test(b)), 'the question');
  await tap(/^Security deposit$/);
  const dep = await app.until(() => cardOf(/Security deposit received/), 'the deposit card');
  assert.ok(cardOf(/Garcia family · 2027-11-06/), 'the booking card');
  // the deposit first: refused until the booking is confirmed
  app.click(app.cardButton(dep, /^Confirm/)); await sleep(250);
  await app.until(() => /Confirm the booking first, then this security deposit/.test(toast()), 'the refusal');
  await sleep(2700);
  await confirm(/Garcia family · 2027-11-06/);
  const b = await app.until(() => app.db.bookings.find(x => x.guest_name === 'Garcia family'), 'the booking');
  assert.equal(b.deposit_cents, 2500000);
  await sleep(2700);
  await confirm(/Security deposit received/);
  await app.until(() => app.db.bookings.find(x => x.guest_name === 'Garcia family').deposit_received_on, 'the deposit on the Garcias\' stay');
  const g = app.db.bookings.find(x => x.guest_name === 'Garcia family');
  assert.deepEqual([g.deposit_received_on, g.deposit_received_cents, (g.payments || []).length], [daysAgo(3), 2500000, 0], "held, never rent");
  await sleep(2700);
});

test('inv4 on the screen: the context carries the invoices of 120 days; one invoice photographed twice is filed once', async () => {
  const inv = (no, name) => rec('create_expense', { vendor: 'Endesa Energía XXI, S.L.U.', invoice_number: no, amount: '182,40', category: 'electricity', house_id: SOL, date: asPrinted(daysAgo(5)), method: 'direct_debit' }, { summary: name });
  // two photos of one invoice before either is confirmed: two cards
  await photo('endesa-1.pdf', inv('PI26E-0412987', 'Endesa first photo'));
  await app.until(() => cardOf(/Endesa first photo/), 'the first card');
  await sleep(2700);
  await photo('endesa-2.pdf', inv('PI26E0412987', 'Endesa second photo'));
  await app.until(() => cardOf(/Endesa second photo/), 'the second card');
  await sleep(2700);
  await confirm(/Endesa first photo/);
  await app.until(() => app.db.expenses.some(e => e.invoice_number === 'PI26E-0412987'), 'the invoice filed');
  await sleep(2700);
  // Confirm on the second card: refused, nothing written
  await confirm(/Endesa second photo/);
  await app.until(() => app.bubbles().some(b => /^You already have this invoice — Endesa Energía XXI, S\.L\.U\. PI26E-0412987, /.test(b)), 'the refusal');
  assert.equal(app.db.expenses.filter(e => /^Endesa Energ/.test(e.vendor || '')).length, 1, 'filed once');
  // a third photo: the context sends the invoice numbers of the last 120 days, and the assistant makes no card
  await photo('endesa-3.pdf', inv('pi26e 0412987', 'Endesa third photo'));
  const sent = app.log.intake[app.log.intake.length - 1].context.expenses;
  assert.ok(sent.some(e => e.invoice === 'PI26E-0412987' && e.amount === 182.4), JSON.stringify(sent));
  assert.ok(sent.every(e => e.date >= daysAgo(120)), 'only the last 120 days');
  await app.until(() => app.bubbles().some(b => /^This invoice is already recorded: Endesa Energía XXI, S\.L\.U\. PI26E-0412987, 182\.40 €/.test(b)), 'already recorded');
  assert.ok(!cardOf(/Endesa third photo/), 'no card');
  await sleep(2700);
});

// ---------- stage 3, the check of the patch, on the screen ----------
test('check c3/c4 at Confirm: a possible second photo of a payment or an invoice is asked once, never refused for good', async () => {
  // two transfers of 7,000 from the Lindgrens on two days, photographed before either is confirmed: two cards
  const tr = (d, name) => rec('record_payment', { booking_id: 'b-far', guest_name: 'LINDGREN ERIK', amount: '7.000', date: asPrinted(daysAgo(d)), method: 'transfer', payment_label: 'Deposit' }, { summary: name });
  // (rule A: labelled Deposit: each is asked rent or security deposit; he taps Rent)
  const rentQ = async n => { await app.until(() => app.bubbles().filter(b => /Is the 7,000 € rent, or the security deposit\?/.test(b)).length >= n, 'the rent or security deposit question'); await tap(/^Rent$/); };
  const asked = app.bubbles().filter(b => /Is the 7,000 € rent, or the security deposit\?/.test(b)).length;
  // (after his answer the card's title is the app's own, "7000 € from LINDGREN ERIK": each card is told by its date)
  const lind = () => app.cards().filter(c => /from LINDGREN ERIK/.test(c.textContent) && app.cardButton(c, /^Confirm/));
  await photo('lindgren-1.pdf', tr(4, 'Lindgren first transfer'));
  await rentQ(asked + 1);
  const d1 = rows(await app.until(() => lind()[0], 'the first card')).Date;
  await sleep(2700);
  await photo('lindgren-2.pdf', tr(3, 'Lindgren second transfer'));
  await rentQ(asked + 2);
  await app.until(() => lind().length === 2, 'the second card');
  const lindOn = first => app.until(() => lind().find(c => (rows(c).Date === d1) === first), first ? 'the first card' : 'the second card');
  await sleep(2700);
  app.click(app.cardButton(await lindOn(true), /^Confirm/)); await sleep(250);
  await app.until(() => paysOf('b-far').length === 1, 'the first transfer written');
  await sleep(2700);
  // Confirm on the second: he is told what is there, nothing written; Confirm again: written
  app.click(app.cardButton(await lindOn(false), /^Confirm/)); await sleep(250);
  await app.until(() => app.bubbles().some(b => /^The stay already has €7\.000 received on .*If this is another payment, tap Confirm again\./.test(b)), 'the question');
  assert.equal(paysOf('b-far').length, 1, 'nothing written yet');
  app.click(app.cardButton(await lindOn(false), /^Confirm/)); await sleep(250);
  await app.until(() => paysOf('b-far').length === 2, 'the second transfer written');
  assert.deepEqual(paysOf('b-far').map(x => [x.amount, x.received]).sort(), [[700000, daysAgo(4)], [700000, daysAgo(3)]]);
  await sleep(2700);
  // two tickets with no number, same shop, total and day, for Roca: two cards; the second is asked once, then written
  const tk = name => rec('create_expense', { vendor: 'Ferretería Can Pep', amount: '23,40', category: 'maintenance_repairs', house_id: ROCA, date: asPrinted(daysAgo(2)), method: 'cash' }, { summary: name });
  await photo('canpep-1.pdf', tk('Can Pep first ticket'));
  await app.until(() => cardOf(/Can Pep first ticket/), 'the first ticket');
  await sleep(2700);
  await photo('canpep-2.pdf', tk('Can Pep second ticket'));
  await app.until(() => cardOf(/Can Pep second ticket/), 'the second ticket');
  await sleep(2700);
  const pep = () => app.db.expenses.filter(e => e.vendor === 'Ferretería Can Pep').length;
  await confirm(/Can Pep first ticket/);
  await app.until(() => pep() === 1, 'the first ticket written');
  await sleep(2700);
  await confirm(/Can Pep second ticket/);
  await app.until(() => app.bubbles().some(b => /^This looks like an invoice you already have: Ferretería Can Pep, €23,40, .*If it is another invoice, tap Confirm again\./.test(b)), 'the question');
  assert.equal(pep(), 1, 'nothing written yet');
  await confirm(/Can Pep second ticket/);
  await app.until(() => pep() === 2, 'the second ticket written');
  await sleep(2700);
});


test('check c5/c8 on the screen: a change card for dates in another year than the stay shows both years; a cancellation card its year', async () => {
  // the Rossis (Roca, 5-19 June 2027) send a confirmation for June 2028; the model files it as a change of that stay
  await photo('rossi-2028.pdf', rec('update_booking', { booking_id: 'b-rossi', guest_name: 'Rossi family', arrival: '2028-06-03', departure: '2028-06-17', rent: 125000 }, { reply: 'A confirmation for the Rossi family, 3 to 17 June 2028.', summary: 'Rossi family · 3 to 17 June 2028' }));
  await app.until(() => app.bubbles().some(b => /from 3 June 2028 to 17 June 2028; their stay in the records is 5 June 2027 to 19 June 2027\./.test(b)), 'the question with the years');
  await tap(/^Change that stay$/);
  const c = await app.until(() => app.cards().find(x => /Change a booking/.test(x.textContent) && /Rossi family/.test(x.textContent)), 'the change card');
  const r = rows(c);
  assert.deepEqual([r.Booking, r['New first night'], r['New last day']], ['Rossi family · 5 Jun to 19 Jun 2027', 'Sat 3 June 2028', 'Sat 17 June 2028'], JSON.stringify(r));
  app.click(app.cardButton(c, /^Discard/));
  await sleep(2700);
  // check c8: a cancellation card names the year of the stay it cancels
  await photo('rossi-cancel.pdf', rec('update_booking', { booking_id: 'b-rossi', guest_name: 'Rossi family', status: 'cancelled', arrival: '2027-06-05', departure: '2027-06-19' }, { reply: 'A cancellation notice for the Rossi stay of 5 to 19 June 2027.', summary: 'Cancel Rossi family' }));
  const k = await app.until(() => app.cards().find(x => /Cancel Rossi family/.test(x.textContent)), 'the cancellation card');
  assert.deepEqual([rows(k).Booking, rows(k)['New status']], ['Rossi family · 5 Jun to 19 Jun 2027', 'Cancelled'], JSON.stringify(rows(k)));
  app.click(app.cardButton(k, /^Discard/));
  await sleep(250);
});
