// Photos in the LIVE chat (the old assistant, /ai/intake), round 4: the four blocking items of the final check of the
// photo fixes (3 December 2026). Each test failed before its fix.
//   d1  duplicates. Two lines of one document are never duplicates of each other. Against the records, a payment is a
//       duplicate only when the same stay has the same amount within 3 days AND the same payer or reference (where both
//       are known): payer or reference alike is asked "that payment, or another one?" (round 5: the same payer and
//       reference the same day too, never "already recorded"). Where the line on the stay has no payer, the same day: a card with a
//       warning, and Confirm is allowed (asked once). John's 25,000 and Mary's 25,000 the same day are both written.
//   d2  confirming or discarding a card never drops the open question of the next record of the same document, nor the
//       records still waiting: its buttons work, and typing answers it, with the record's state and photo.
//   d3  a second photo while records of the first still wait: the finished ones are shown at once as cards (each with its
//       own photo), the one being asked and those still to ask are kept and asked again after the new document. He is
//       told. Nothing is dropped silently.
//   d4  the credit-note check is for a supplier's document filed as an expense (a negative total, or a credit-note title);
//       never for money received.
// Two kinds of test: the Worker on its own (fixed "today" 2026-12-03), and the real chat screen wired to the real Worker
// (only the model is played; the screen uses the real today).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.js';
import { ENV, USER, toolReply, intakeBody } from './helpers/worker.mjs';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';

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
const pay = (f, more) => rec('record_payment', Object.assign({ booking_id: 'b-smith', amount: 25000, date: '2026-12-02', method: 'transfer', payment_label: 'Deposit' }, f), more);
const exp = (f, more) => rec('create_expense', Object.assign({ date: '2026-11-27', method: 'transfer', house_id: 'h-blau' }, f), more);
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
// Rule A (December 2026): money the model labels Deposit is asked "Is the X € rent, or the security deposit?" with its two
// buttons and its record kept, once nothing else is asked. He taps Rent: the card is what it was before.
const kindAsked = r => { assert.deepEqual([r.proposal.kind, r.proposal.done, r.proposal.question && r.proposal.question.field, (r.proposal.question && r.proposal.question.options || []).map(o => o.id)], ['record_payment', false, 'money_kind', ['__rent', '__security']], 'asked rent or security deposit: ' + JSON.stringify(r.proposal)); return r; };
const tapRent = (r, o) => { kindAsked(r); return turn(noModel, Object.assign({}, o || {}, { text: 'Answer to "' + r.proposal.question.text + '" (money_kind): Rent', state: r.state, tapped: { field: 'money_kind', value: '__rent' } })); };
// the Smith stay, with John's 25,000 of 2 December on it: as typed (nothing known of who paid), or written from a card
// read off a document (the payer and reference printed, and the photo it came with)
const smithWith = line => [wS('b-smith', 'Smith family', 'Blau', '2027-07-03', '2027-07-17', { payments: [Object.assign({ id: 'p1', label: 'Deposit', amount: 25000, received: '2026-12-02', due: '2026-12-02' }, line || {})] })];
const JOHN = { payer: 'SMITH JOHN', reference: 'RESERVA SMITH VILLA BLAU' };
const WARN = 'A 25,000 € payment on 2 December is already on this stay. Is this a second one?';

test('d1 (Worker): John\'s and Mary\'s 25,000 the same day are two payments; the same transfer is recorded once', async () => {
  // A: one statement with both lines: two cards, nothing else asked (control). (Rule A: both are labelled Deposit, so each
  // is asked rent or security deposit, one after the other; he taps Rent twice.)
  const a0 = await turn(pay({ guest_name: 'SMITH JOHN', reference: 'RESERVA SMITH VILLA BLAU' }, { summary: 'Smith John 25.000', extra_proposals: [{ kind: 'record_payment', summary: 'Smith Mary 25.000', fields: { booking_id: 'b-smith', guest_name: 'SMITH MARY', amount: 25000, date: '2026-12-02', method: 'transfer', payment_label: 'Deposit', reference: 'RESERVA SMITH VILLA BLAU' } }] }), { bookings: smithWith(null).map(s => Object.assign({}, s, { payments: [] })) });
  const empty = { bookings: smithWith(null).map(s => Object.assign({}, s, { payments: [] })) };
  const a1 = await tapRent(a0, empty), a = await tapRent(a1, empty);
  assert.deepEqual(a1.proposals.concat(a.proposals).filter(p => p.done).map(p => [p.kind, p.fields.guest_name, p.done, (p.unresolved || []).length]), [['record_payment', 'SMITH JOHN', true, 0], ['record_payment', 'SMITH MARY', true, 0]], JSON.stringify(a1.proposals.concat(a.proposals)));
  // B: John's is on the stay (written from his advice); Mary's advice: another payer, another reference: her card
  const b = await tapRent(await turn(pay({ guest_name: 'SMITH MARY', reference: 'RESERVA SMITH 2/2' }, { summary: 'Mary Smith 25.000' }), { bookings: smithWith(JOHN) }), { bookings: smithWith(JOHN) });
  assert.deepEqual([b.proposal.kind, b.proposal.fields.booking_id, b.proposal.fields.amount, b.proposal.done, b.proposal.question || null], ['record_payment', 'b-smith', 25000, true, null], JSON.stringify(b.proposal));
  assert.doesNotMatch(JSON.stringify(b.proposals), /already (recorded|on th)/);
  // John's was typed in (nobody knows who paid it): Mary's card comes, with a warning
  const c = await tapRent(await turn(pay({ guest_name: 'SMITH MARY', reference: 'RESERVA SMITH 2/2' }, { summary: 'Mary Smith 25.000' }), { bookings: smithWith(null) }), { bookings: smithWith(null) });
  assert.deepEqual([c.proposal.kind, c.proposal.done, c.proposal.question || null], ['record_payment', true, null], JSON.stringify(c.proposal));
  assert.ok(c.proposal.unresolved.includes(WARN), JSON.stringify(c.proposal.unresolved));
  assert.doesNotMatch(c.proposal.reply || '', /already recorded|nothing new/i);
  // the same transfer photographed again (the same payer and reference, the same day): asked, never refused (round 5: a
  // second transfer alike the same day was called already recorded)
  const d = await turn(pay({ guest_name: 'John Smith', reference: 'RESERVA SMITH VILLA BLAU' }), { bookings: smithWith(JOHN) });
  assert.equal(d.proposal.question && d.proposal.question.field, 'dup_check', JSON.stringify(d.proposals));
  assert.match(d.proposal.question.text, /^The stay of Smith family already has 25,000 € received on 2 December, from the same payer with the same reference\./);
  // the same payer, no reference printed, the same day: asked, never refused
  const e = await turn(pay({ guest_name: 'SMITH JOHN' }), { bookings: smithWith(JOHN) });
  assert.equal(e.proposal.question && e.proposal.question.field, 'dup_check', JSON.stringify(e.proposal));
  assert.deepEqual(e.proposal.question.options.map(o => o.label), ['The same one', 'Another payment']);
  // (rule A: then rent or security deposit is asked; he taps Rent)
  const e2 = await tapRent(await turn(noModel, { text: 'Answer to "Is this that payment, or another one?" (dup_check): Another payment', state: e.state, tapped: { field: 'dup_check', value: '__another' }, bookings: smithWith(JOHN) }), { bookings: smithWith(JOHN) });
  assert.deepEqual([e2.proposal.kind, e2.proposal.fields.another_ok, e2.proposal.done], ['record_payment', true, true], JSON.stringify(e2.proposal));
  // the same payer, another reference ("2/2" after "1/2"), or the same reference from someone else: asked
  const f = await turn(pay({ guest_name: 'SMITH JOHN', reference: 'RESERVA SMITH 2/2' }), { bookings: smithWith({ payer: 'SMITH JOHN', reference: 'RESERVA SMITH 1/2' }) });
  assert.equal(f.proposal.question && f.proposal.question.field, 'dup_check', JSON.stringify(f.proposal));
  const g = await turn(pay({ guest_name: 'SMITH MARY', reference: 'RESERVA SMITH VILLA BLAU' }), { bookings: smithWith(JOHN) });
  assert.equal(g.proposal.question && g.proposal.question.field, 'dup_check', JSON.stringify(g.proposal));
  // a line of the same document (John's card, confirmed while Mary's line still waited): never a duplicate of Mary's
  const h = await tapRent(await turn(pay({ guest_name: 'SMITH MARY' }), { bookings: smithWith({ doc: 'photo-1' }), docId: 'photo-1' }), { bookings: smithWith({ doc: 'photo-1' }), docId: 'photo-1' });
  assert.deepEqual([h.proposal.kind, h.proposal.done, h.proposal.question || null, h.proposal.unresolved], ['record_payment', true, null, []], JSON.stringify(h.proposal));
  // a day apart with nothing known of who paid the first: asked as before (control)
  const i = await turn(pay({ guest_name: 'SMITH JOHN', date: '2026-12-03' }), { bookings: smithWith(null) });
  assert.equal(i.proposal.question && i.proposal.question.field, 'dup_check', JSON.stringify(i.proposal));
  // another stay, or another amount: no warning (control)
  const j = await tapRent(await turn(pay({ guest_name: 'SMITH MARY', amount: 20000 }), { bookings: smithWith(null) }), { bookings: smithWith(null) });
  assert.deepEqual([j.proposal.done, j.proposal.unresolved], [true, []], JSON.stringify(j.proposal));
});

test('d4 (Worker): money received is never refused as a credit note; the check is for a supplier\'s document filed as an expense', async () => {
  const smith = smithWith(null).map(s => Object.assign({}, s, { payments: [] }));
  // a bank's "credit memo" (money in, US/UK wording) and the Spanish "Nota de crédito": payment cards
  // (rule A: labelled Deposit, each is asked rent or security deposit first; he taps Rent)
  const en = await tapRent(await turn(pay({ guest_name: 'SMITH JOHN', amount: 20000, reference: 'VILLA BLAU JULY' }, { summary: 'Credit memo: incoming wire 20,000 EUR from SMITH JOHN' }), { bookings: smith }), { bookings: smith });
  assert.deepEqual([en.proposal.kind, en.proposal.fields.booking_id, en.proposal.done], ['record_payment', 'b-smith', true], JSON.stringify(en.proposal));
  const es = await tapRent(await turn(pay({ guest_name: 'SMITH JOHN', amount: 20000 }, { summary: 'Nota de crédito: transferencia recibida de SMITH JOHN 20.000 €' }), { bookings: smith, ctx: { language: 'Español' } }), { bookings: smith, ctx: { language: 'Español' } });
  assert.deepEqual([es.proposal.kind, es.proposal.done], ['record_payment', true], JSON.stringify(es.proposal));
  // a supplier's credit note that the model filed as money received: at most asked about (which stay), never "nothing is
  // filed", and never put on the only stay
  const sup = await turn(rec('record_payment', { guest_name: 'Piscinas Ibiza SL', amount: 242, date: '2026-11-30', method: 'transfer' }, { summary: 'Credit note (factura de abono) from Piscinas Ibiza' }), { bookings: smith });
  assert.equal(sup.proposal.kind, 'record_payment', JSON.stringify(sup.proposals));
  assert.doesNotMatch(sup.proposal.reply || '', /nothing is filed|credit note/i);
  assert.equal(sup.proposal.question && sup.proposal.question.field, 'booking_id', JSON.stringify(sup.proposal));
  assert.notEqual(sup.proposal.fields.booking_id, 'b-smith');
  // controls: a supplier's document filed as an expense with a negative total, or a credit-note title, is told and not filed
  const neg = await turn(exp({ vendor: 'Endesa Energía XXI', invoice_number: 'AB26-000123', amount: -145.2, net: -120, vat: -25.2, vat_pct: 21, category: 'electricity' }));
  assert.deepEqual(neg.proposals.map(x => x.kind), ['answer'], JSON.stringify(neg.proposals));
  assert.match(neg.proposal.reply, /^This is a credit note of 145.2 € from Endesa Energía XXI\./);
  for (const summary of ['Credit note CN-12, Muebles Ibiza', 'Factura de abono A-3, Muebles Ibiza', 'Gutschrift Nr. 55, Muebles Ibiza', 'Avoir n° A-77, Muebles Ibiza']) {
    const r = await turn(exp({ vendor: 'Muebles Ibiza SL', invoice_number: 'R-12', amount: 300, category: 'furniture_decor' }, { summary }));
    assert.equal(r.proposal.kind, 'answer', summary + ': ' + JSON.stringify(r.proposal));
  }
});

// ---------- the real chat screen, wired to the real Worker ----------
const ROCA = '00000000-0000-4000-8000-0000000000c2', SOL = '00000000-0000-4000-8000-0000000000c3';
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const daysAgo = n => { const d = new Date(TODAY + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const inDays = n => daysAgo(-n);
const bk = (id, guest, house, more) => Object.assign({ id, workspace_id: WS, house_id: house, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: inDays(200), departure: inDays(214), rent_cents: 10000000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }, more || {});
const script = [];
const app = await bootApp({ house: 'all', tables: {
  houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null },
    { id: ROCA, workspace_id: WS, name: 'Can Roca', short_name: 'Roca', accent: '#6F7A48', sort_order: 1, notes: null, photo_path: null },
    { id: SOL, workspace_id: WS, name: 'Villa Sol', short_name: 'Sol', accent: '#9E4A63', sort_order: 2, notes: null, photo_path: null }],
  bookings: [bk('b-smith', 'Smith family', HOUSE), bk('b-rossi', 'Rossi family', ROCA, { arrival: inDays(220), departure: inDays(234) }),
    // the Joneses' first 25,000 was typed in on the stay sheet yesterday: nobody knows who paid it
    bk('b-jones', 'Jones family', SOL, { arrival: inDays(240), departure: inDays(254), payments: [{ id: 'jp1', label: 'Deposit', due: daysAgo(1), amount: 2500000, received: daysAgo(1), method: 'transfer' }] })] },
  intake: async body => { const r = await viaWorker(body, b => { const next = script.shift(); if (!next) throw new Error('the model was called with nothing played'); return typeof next === 'function' ? next(b) : next; }); return r.status === 200 ? r.json : { __status: r.status, body: r.json }; } });
after(() => app.close());
const pdf = name => new app.win.File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], name, { type: 'application/pdf' });
const cardOf = re => app.cards().find(c => re.test(c.textContent));
const chips = () => app.$$('.chips button.chip').map(b => (b.textContent || '').trim());
const chip = re => app.until(() => app.$$('.chips button.chip').find(b => re.test((b.textContent || '').trim())), 'the answer ' + re);
const paysOf = id => app.db.bookings.find(b => b.id === id).payments;
const photoIds = () => app.db.messages.filter(m => m.kind === 'photo').map(m => m.id);
const cardMsg = re => app.db.messages.filter(m => m.kind === 'card' && m.body && m.body.proposal && re.test(JSON.stringify(m.body.proposal.fields || {}))).pop();
async function photo(name, ...replies) { script.push(...replies); const n = app.log.intake.length; await app.attach(pdf(name)); await app.until(() => app.log.intake.length > n, 'the photo to reach the Worker'); await app.idle(); await sleep(60); }
async function tap(re) { const n = app.log.intake.length; app.click(await chip(re)); await app.until(() => app.log.intake.length > n, 'the answer to reach the Worker'); await app.idle(); await sleep(60); }
async function confirm(re) { const c = await app.until(() => cardOf(re), 'the card ' + re); app.click(app.cardButton(c, /^Confirm/)); await sleep(250); }
// rule A (December 2026): a line the model labels Deposit is asked "Is the X € rent, or the security deposit?"; he taps Rent
async function rent(n) { await app.until(() => app.bubbles().slice(-1).some(b => new RegExp('Is the ' + n + ' € rent, or the security deposit\\?').test(b)) && chips().includes('Rent'), 'rent or security deposit for ' + n); await tap(/^Rent$/); }
const sPay = (f, s) => ({ kind: 'record_payment', summary: s, fields: Object.assign({ method: 'transfer', payment_label: 'Deposit' }, f) });
const sRec = (kind, fields, more) => rec(kind, fields, Object.assign({ confidence: 0.95 }, more || {}));

test('d1 on the screen: John\'s and Mary\'s 25,000 of one statement are both written; a second one beside a line typed in is warned, asked once, written', async () => {
  await photo('statement-smith.pdf', sRec('record_payment', { booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 25000, date: daysAgo(1), method: 'transfer', payment_label: 'Deposit', reference: 'RESERVA SMITH VILLA BLAU' }, { reply: 'Two transfers received.', summary: 'Smith John 25.000', extra_proposals: [
    sPay({ booking_id: 'b-smith', guest_name: 'SMITH MARY', amount: 25000, date: daysAgo(1), reference: 'RESERVA SMITH VILLA BLAU' }, 'Smith Mary 25.000')] }));
  await rent('25,000'); await rent('25,000');   // (rule A: both lines are labelled Deposit)
  await app.until(() => cardOf(/SMITH JOHN/) && cardOf(/SMITH MARY/), 'both cards');
  assert.ok(!app.cards().some(c => /already on this stay/.test(c.textContent)), 'no warning on two lines of one statement');
  await confirm(/SMITH JOHN/);
  await app.until(() => paysOf('b-smith').length === 1, 'John\'s written');
  await sleep(2700);
  await confirm(/SMITH MARY/);
  await app.until(() => paysOf('b-smith').length === 2, 'Mary\'s written at the first tap');
  assert.ok(!app.bubbles().some(b => /already (recorded|on the stay|has)/.test(b)), JSON.stringify(app.bubbles().slice(-3)));
  const photoId = photoIds().slice(-1)[0];
  assert.deepEqual(paysOf('b-smith').map(p => [p.amount, p.received, p.payer, p.reference, p.doc]), [[2500000, daysAgo(1), 'SMITH JOHN', 'RESERVA SMITH VILLA BLAU', photoId], [2500000, daysAgo(1), 'SMITH MARY', 'RESERVA SMITH VILLA BLAU', photoId]]);
  await sleep(2700);
  // Mary Jones's advice; the Joneses' first 25,000 of the same day was typed in: her card says it, Confirm asks once, then writes
  await photo('advice-jones.pdf', sRec('record_payment', { booking_id: 'b-jones', guest_name: 'JONES MARY', amount: 25000, date: daysAgo(1), method: 'transfer', payment_label: 'Deposit', reference: 'JONES 2/2' }, { summary: 'Mary Jones 25.000' }));
  await rent('25,000');
  const c = await app.until(() => cardOf(/JONES MARY/), 'her card');
  assert.match(c.textContent, /A 25,000 € payment on .* is already on this stay\. Is this a second one\?/);
  await confirm(/JONES MARY/);
  await app.until(() => app.bubbles().some(b => /^The stay already has €25\.000 received on .*If this is another payment, tap Confirm again\./.test(b)), 'asked once');
  assert.equal(paysOf('b-jones').length, 1, 'nothing written yet');
  await confirm(/JONES MARY/);
  await app.until(() => paysOf('b-jones').length === 2, 'written at the second tap');
  await sleep(2700);
});

// a statement of five lines: Weber (no stay: asked), Smith (ready), Brown (no stay: asked), Rossi (ready), Keller (asked)
const statement5 = reply => sRec('record_payment', { guest_name: 'WEBER KLAUS', amount: 45000, date: daysAgo(2), method: 'transfer', payment_label: 'Deposit' }, { reply, extra_proposals: [
  sPay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 20000, date: daysAgo(1) }, 'Smith 20.000'),
  sPay({ guest_name: 'BROWN ROBERT', amount: 30000, date: daysAgo(2) }, 'Brown 30.000'),
  sPay({ booking_id: 'b-rossi', guest_name: 'ROSSI MARIO', amount: 60000, date: daysAgo(1), payment_label: 'Balance' }, 'Rossi 60.000'),
  sPay({ guest_name: 'KELLER HANS', amount: 7000, date: daysAgo(2) }, 'Keller 7.000')] });

test('d2 on the screen: confirming or discarding a ready card never drops the open question of the next line; its buttons work and typing answers it', async () => {
  const before = { smith: paysOf('b-smith').length, rossi: paysOf('b-rossi').length };
  await photo('statement-5.pdf', statement5('Five transfers received.'));
  await tap(/^No stay$/);
  await rent('45,000');   // (rule A: Weber's, Smith's, Brown's and Keller's lines are labelled Deposit)
  await tap(/^Sol$/);
  await rent('20,000');
  // Weber's card, the two ready lines, and Brown's question with its buttons
  await app.until(() => cardOf(/WEBER KLAUS/) && cardOf(/SMITH JOHN/) && cardOf(/ROSSI MARIO/), 'the cards of lines 1, 2 and 4');
  await app.until(() => app.bubbles().some(b => /BROWN ROBERT.*Which stay\?/.test(b)) && chips().includes('No stay'), 'Brown\'s question');
  const photoId = photoIds().slice(-1)[0];
  // he confirms Smith's card first, and discards Rossi's: Brown's question stays, its buttons too
  await confirm(/SMITH JOHN/);
  await app.until(() => paysOf('b-smith').length === before.smith + 1, 'Smith written');
  app.click(app.cardButton(cardOf(/ROSSI MARIO/), /^Discard/)); await sleep(200);
  assert.ok(chips().includes('No stay'), 'the buttons of Brown\'s question are still there: ' + JSON.stringify(chips()));
  // he types the answer: it answers the question, with the line's state and photo
  const n = app.log.intake.length;
  await app.send('No stay'); await app.until(() => app.log.intake.length > n, 'the typed answer to reach the Worker'); await app.idle(); await sleep(60);
  const sent = app.log.intake[app.log.intake.length - 1];
  assert.deepEqual([sent.state && sent.state.field, sent.state && sent.state.draft && sent.state.draft.guest_name, sent.docId], ['booking_id', 'BROWN ROBERT', photoId], JSON.stringify(sent.state));
  await rent('30,000');
  const brown = await app.until(() => cardOf(/BROWN ROBERT/), 'Brown\'s card');
  assert.equal(cardMsg(/BROWN ROBERT/).body.photoMsgId, photoId, 'Brown\'s card keeps the photo');
  // Keller's question is next; he confirms Weber's card first: its buttons still work
  await app.until(() => app.bubbles().some(b => /KELLER HANS.*Which stay\?/.test(b)), 'Keller\'s question');
  await confirm(/WEBER KLAUS/);
  await app.until(() => app.db.bookings.some(b => b.source === 'income' && b.guest_name === 'WEBER KLAUS'), 'Weber written');
  await tap(/^No stay$/);
  await rent('7,000');
  const keller = await app.until(() => cardOf(/KELLER HANS/), 'Keller\'s card');
  assert.equal(cardMsg(/KELLER HANS/).body.photoMsgId, photoId, 'Keller\'s card keeps the photo');
  await sleep(2700);
  app.click(app.cardButton(brown, /^Confirm/)); await sleep(2900);
  app.click(app.cardButton(keller, /^Confirm/)); await sleep(300);
  const loose = () => app.db.bookings.filter(b => b.source === 'income').map(b => [b.guest_name, b.rent_cents, b.house_id]);
  await app.until(() => loose().length === 3, 'Weber, Brown and Keller written for Sol');
  assert.deepEqual(loose().sort(), [['BROWN ROBERT', 3000000, SOL], ['KELLER HANS', 700000, SOL], ['WEBER KLAUS', 4500000, SOL]]);
  assert.equal(paysOf('b-rossi').length, before.rossi, 'the discarded line is not written');
  await sleep(2700);
});

test('d3 on the screen: a second photo while lines of the first still wait shows the finished ones, keeps the asked one and asks it again after', async () => {
  const before = { smith: paysOf('b-smith').length, rossi: paysOf('b-rossi').length, income: app.db.bookings.filter(b => b.source === 'income').length };
  await photo('statement-p1.pdf', sRec('record_payment', { guest_name: 'WEBER ANNA', amount: 15000, date: daysAgo(2), method: 'transfer', payment_label: 'Deposit' }, { reply: 'A statement with three transfers received.', extra_proposals: [
    sPay({ booking_id: 'b-smith', guest_name: 'SMITH JOHN', amount: 12000, date: daysAgo(1) }, 'Smith 12.000'),
    sPay({ booking_id: 'b-rossi', guest_name: 'ROSSI MARIO', amount: 33000, date: daysAgo(1), payment_label: 'Balance' }, 'Rossi 33.000')] }));
  await app.until(() => app.bubbles().some(b => /WEBER ANNA.*Which stay\?/.test(b)), 'the question of line 1');
  const p1 = photoIds().slice(-1)[0];
  assert.ok(!cardOf(/12000 €/) && !cardOf(/33000 €/), 'lines 2 and 3 wait for line 1');
  // before answering, he photographs page 2: a plain invoice
  await photo('invoice.pdf', sRec('create_expense', { vendor: 'Piscinas Ibiza SL', invoice_number: 'F-2026/240', date: daysAgo(2), amount: 605, net: 500, vat: 105, vat_pct: 21, category: 'pool', method: 'transfer', house_id: HOUSE }, { summary: 'Piscinas Ibiza 605 €' }));
  const p2 = photoIds().slice(-1)[0];
  assert.notEqual(p1, p2);
  // line 3 is a card now, with page 1; he is told; the invoice is a card with page 2; line 1 is asked again, last. (Rule A:
  // line 2 is labelled Deposit, so it is asked rent or security deposit after line 1: it is no card yet.)
  await app.until(() => cardOf(/Piscinas Ibiza/), 'the invoice card');
  assert.deepEqual([cardMsg(/ROSSI MARIO/).body.photoMsgId, cardMsg(/Piscinas/).body.photoMsgId], [p1, p2]);
  assert.ok(!cardMsg(/SMITH JOHN/), 'line 2 is still to ask');
  assert.ok(app.bubbles().some(b => /^The finished records of the earlier document are above, to confirm\. The open question of the earlier document is kept: it comes back after this one\.$/.test(b)), 'he is told');
  assert.match(app.bubbles().slice(-1)[0], /^Back to the earlier document\.\s*[\s\S]*WEBER ANNA[\s\S]*Which stay\?/);
  assert.ok(chips().includes('No stay'), JSON.stringify(chips()));
  await tap(/^No stay$/);
  await rent('15,000');
  await tap(/^Roca$/);
  await app.until(() => cardOf(/WEBER ANNA/), 'line 1\'s card');
  assert.equal(cardMsg(/WEBER ANNA/).body.photoMsgId, p1, 'line 1 keeps page 1');
  await rent('12,000');
  await app.until(() => cardOf(/SMITH JOHN/), 'line 2\'s card');
  assert.equal(cardMsg(/SMITH JOHN/).body.photoMsgId, p1, 'line 2 keeps page 1');
  assert.equal(app.db.expenses.length, 0, 'nothing written before Confirm');
  for (const re of [/SMITH JOHN/, /ROSSI MARIO/, /Piscinas Ibiza/, /WEBER ANNA/]) { const c = app.cards().filter(x => re.test(x.textContent)).pop(); app.click(app.cardButton(c, /^Confirm/)); await sleep(2900); }
  await app.until(() => app.db.expenses.length === 1 && paysOf('b-smith').length === before.smith + 1 && paysOf('b-rossi').length === before.rossi + 1 && app.db.bookings.filter(b => b.source === 'income').length === before.income + 1, 'four records written');
  assert.deepEqual([paysOf('b-smith').slice(-1)[0].amount, paysOf('b-rossi').slice(-1)[0].amount, app.db.expenses[0].gross_cents], [1200000, 3300000, 60500]);
});
