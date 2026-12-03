// The review of the security deposit work in the assistant he uses today (evals/results/deposit-chat-review-2026-12-02.json):
// the findings still open after 75420c1 (reading his words) and 2b8f47f (the balance card). Each test failed on the code
// before these corrections. Three parts: the shared core (site/assistant-core.js), the Worker (/ai/intake), and the real
// chat screen (site/chat.js) with the functions it shares with the stay sheet (site/deposits.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';
import { bootApp, card, HOUSE, WS } from './helpers/app.mjs';
import { fakeNet, call, toolReply, intakeBody } from './helpers/worker.mjs';

const core = await site('assistant-core.js');
const { buildContext, finalize, idleState, interpret, summarize } = core;
const D = await site('deposits.js');

// ---------------------------------------------------------------- the core
const TODAY = '2026-07-20';
const houses = [{ id: 'h1', name: 'Can Blau', short_name: 'Blau' }, { id: 'h2', name: 'Villa Sol', short_name: 'Sol' }];
const D7 = { deposit_received_on: null, deposit_received_cents: null, deposit_method: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deposit_kept_note: null };
const HELD = { deposit_received_on: '2026-06-01', deposit_received_cents: 2500000, deposit_method: 'transfer' };
const bk = (id, guest, house, arrival, departure, extra) => Object.assign({ id, guest_name: guest, house_id: house, arrival, departure, status: 'confirmed', rent_cents: 9600000, payments: [], source: 'chat', deposit_cents: 2500000 }, D7, extra || {});
const ctxOf = bookings => buildContext({ today: TODAY, language: 'English', activeHouse: null, houses, agencies: [], bookings, expenses: [], tasks: [], facts: [], guests: [] }, []);
const user = text => [{ role: 'user', text }];
const fin = (kind, fields, text, bookings, reply) => finalize({ kind, fields, reply: reply || '', summary: '' }, idleState(), ctxOf(bookings), Array.isArray(text) ? text : user(text), {}).proposal;
const ids = q => (q && q.options || []).map(o => o.id).sort();

test('D1: a stay that left, or was cancelled, and still holds a deposit is used for a security deposit card only', () => {
  const young = bk('u1', 'Young family', 'h1', '2026-07-25', '2026-08-01');
  const adams = bk('p1', 'Adams family', 'h2', '2026-06-01', '2026-06-08', HELD);
  const neri = bk('c1', 'Neri family', 'h1', '2026-08-10', '2026-08-20', Object.assign({ status: 'cancelled' }, HELD));
  const ctx = ctxOf([young, adams, neri]);
  assert.deepEqual(ctx.stays.map(s => s.id), ['u1'], 'the stays are the ones still to come, as before deposits');
  assert.deepEqual((ctx.deposit_stays || []).map(s => s.id).sort(), ['c1', 'p1'], 'the others are kept apart');
  // only the Adams' stay is in the records: it left six weeks ago and still holds its deposit
  const pay = fin('record_payment', { guest_name: 'Garcia family', amount: 5000, method: 'transfer' }, 'Got 5,000 from the Garcias by transfer', [adams]);
  assert.equal(pay.kind, 'record_payment'); assert.notEqual(pay.fields.booking_id, 'p1', 'the Garcias\' payment is not put on the stay that left');
  const chef = fin('add_service', { service_name: 'Private chef', date: '2026-07-25' }, 'Book a chef for Saturday dinner', [adams]);
  assert.notEqual(chef.fields.booking_id, 'p1', 'a chef is not booked onto a stay that left');
  // "Which stay?" offers the stays to come, not three families who left
  const many = [bk('p2', 'Baker family', 'h1', '2026-05-01', '2026-05-08', HELD), bk('p3', 'Clark family', 'h2', '2026-05-10', '2026-05-17', HELD), adams, young, bk('u2', 'Zane family', 'h2', '2026-07-28', '2026-08-04')];
  const req = fin('add_request', { request_text: 'a cot in the second bedroom' }, 'The guests want a cot in the second bedroom', many);
  assert.equal(req.question && req.question.field, 'booking_id');
  assert.deepEqual(ids(req.question), ['u1', 'u2']);
  // the deposit given back still finds the stay that left, and the cancelled one
  const back = fin('create_expense', { vendor: 'Adams family', amount: 25000, method: 'transfer' }, 'Gave the Adams their security deposit back, 25,000 by transfer', [young, adams, neri]);
  assert.equal(back.kind, 'security_deposit'); assert.deepEqual([back.fields.booking_id, back.fields.kept], ['p1', 0]);
  const back2 = fin('security_deposit', { guest_name: 'Neri family', deposit_step: 'returned' }, 'Gave the Neris their security deposit back', [young, adams, neri]);
  assert.equal(back2.fields.booking_id, 'c1');
  assert.match(summarize('security_deposit', back2.fields, ctx), /Neri family · Blau/);
});

test('D2: "Which stay?" for a deposit offers the stays that fit the step; "How much arrived?" when nothing was agreed', () => {
  const due = bk('d1', 'Dupont family', 'h1', '2026-07-22', '2026-08-02');
  const none = bk('n1', 'Nunes family', 'h2', '2026-07-24', '2026-08-03', { deposit_cents: 0 });
  const holding = bk('hs', 'Hart family', 'h1', '2026-07-15', '2026-07-29', HELD);
  const left = bk('l1', 'Lund family', 'h2', '2026-06-20', '2026-07-01', HELD);
  const settled = bk('s1', 'Sato family', 'h2', '2026-07-10', '2026-07-30', Object.assign({}, HELD, { deposit_returned_on: '2026-07-18', deposit_returned_cents: 2500000 }));
  const all = [due, none, holding, left, settled];
  const out = fin('security_deposit', { deposit_step: 'returned', kept: 0 }, 'Gave the security deposit back', all);
  assert.equal(out.question && out.question.field, 'booking_id');
  assert.deepEqual(ids(out.question), ['hs', 'l1'], 'given back: the stays holding one');
  const inn = fin('security_deposit', { deposit_step: 'received', amount: 25000 }, 'The security deposit arrived, 25,000 by transfer', all);
  assert.deepEqual(ids(inn.question), ['d1', 'n1'], 'arrived: the stays with none yet, or one still to come');
  const amt = fin('security_deposit', { booking_id: 'n1', deposit_step: 'received', method: 'transfer' }, 'The Nunes paid their security deposit by transfer', all);
  assert.equal(amt.question && amt.question.field, 'amount'); assert.match(amt.reply, /How much arrived\?/);
  const agreed = fin('security_deposit', { booking_id: 'd1', deposit_step: 'received', method: 'transfer' }, 'The Duponts paid their security deposit by transfer', all);
  assert.equal(agreed.question, null, 'the amount agreed on the stay is the amount');
});

test('D4: the reason for what was kept is decided in code: a short reply without figures is the reason', () => {
  const ctx = ctxOf([bk('b2', 'Rossi family', 'h2', '2026-07-01', '2026-07-15', HELD)]);
  const state = { mode: 'gathering', kind: 'security_deposit', draft: { booking_id: 'b2', deposit_step: 'returned', amount: 23000, kept: 2000 }, asked: ['kept_note'], skipped: [], field: 'kept_note', questions: 1 };
  assert.deepEqual(interpret(state, 'the broken glass table', null, ctx), { intent: 'answer', field: 'kept_note', value: 'the broken glass table' });
  assert.deepEqual(interpret(state, 'two pool towels and a lamp', null, ctx).intent, 'answer');
  assert.equal(interpret(state, 'Paid the gardener 300 cash', null, ctx).intent, 'model', 'a reply with figures is something new');
  assert.equal(interpret(state, 'what do you mean?', null, ctx).intent, 'model', 'a question is not the reason');
});

test('D5: a deposit whose guest is not in the records takes no stay from the rest of the message, or from the only stay', () => {
  const smith = bk('b1', 'Smith family', 'h1', '2026-07-18', '2026-08-01');
  const a = fin('security_deposit', { guest_name: 'Brown family', deposit_step: 'received', amount: 25000 }, 'Got the 50,000 balance from the Smiths and the 25,000 security deposit from the Browns', [smith]);
  assert.ok(!a.fields.booking_id, 'not the Smiths\' stay'); assert.equal(a.question && a.question.field, 'booking_id');
  const b = fin('record_payment', { guest_name: 'Brown family', amount: 25000, method: 'transfer' }, 'The Browns paid their 25,000 security deposit', [smith]);
  assert.equal(b.kind, 'security_deposit'); assert.ok(!b.fields.booking_id, 'the only stay is not taken for the Browns'); assert.equal(b.question && b.question.field, 'booking_id');
  const c = fin('record_payment', { guest_name: 'Smith family', amount: 25000, method: 'transfer' }, 'The Smiths paid their 25,000 security deposit', [smith]);
  assert.deepEqual([c.kind, c.fields.booking_id], ['security_deposit', 'b1'], 'the Smiths\' own deposit still finds their stay');
  // two families named in one message: each deposit is on the stay its own guest's name names, and nothing is asked
  const jones = bk('b3', 'Jones family', 'h2', '2026-07-01', '2026-07-12', HELD), smithHeld = Object.assign({}, smith, HELD);
  const two = 'Toni must fix the pool light on Monday, and I gave the Smiths and the Joneses their security deposits back';
  for (const [id, guest] of [['b1', 'Smith family'], ['b3', 'Jones family']]) {
    const d = fin('security_deposit', { booking_id: id, guest_name: guest, deposit_step: 'returned', kept: 0 }, two, [smithHeld, jones]);
    assert.deepEqual([d.fields.booking_id, d.question], [id, null], guest);
  }
});

test('D6: a reply on a card never says it is saved; the app says that after the write', () => {
  const smith = bk('b1', 'Smith family', 'h1', '2026-07-18', '2026-08-01');
  const deposit = ['security_deposit', { booking_id: 'b1', deposit_step: 'received', amount: 25000, method: 'transfer' }, 'The Smiths paid their 25,000 security deposit by transfer'];
  const job = ['create_task', { title: 'Fix the pool light', house_id: 'h1', due: '2026-07-21', assignee: 'Toni' }, 'Toni must fix the pool light at Can Blau tomorrow'];
  for (const [base, reply] of [[deposit, 'Saved the security deposit for the Smiths.'], [deposit, 'Done, the deposit is recorded.'], [deposit, 'Logged it.'], [job, 'The job is filed.'], [job, 'Added the job for Toni.'], [job, 'All booked.']]) {
    const p = fin(base[0], base[1], base[2], [smith], reply);
    assert.doesNotMatch(p.reply, /\b(saved|recorded|filed|logged|added|booked|done)\b/i, reply + ' -> ' + p.reply);
    assert.match(p.reply, /^Here it is to confirm\.$/, reply + ' -> ' + p.reply);
  }
  const keep = fin(deposit[0], deposit[1], deposit[2], [smith], 'Nothing is saved until you tap Confirm.');
  assert.equal(keep.reply, 'Nothing is saved until you tap Confirm.', 'a sentence that says it is not saved stays');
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
const W_SMITH = sent('s1', 'Smith family', '2026-11-27', '2026-12-11');
const W_ROSSI = sent('s2', 'Rossi family', '2026-11-01', '2026-11-15', { deposit_received_on: '2026-10-30', deposit_received_cents: 2500000 });

test('D1: the model sees the stays that left or were cancelled, still holding a deposit, on a line of their own', async () => {
  const body = intakeBody('Hello', { context: ctxWith([sent('u1', 'Young family', '2026-12-05', '2026-12-12'), sent('p1', 'Adams family', '2026-10-01', '2026-10-10', { deposit_received_on: '2026-09-28', deposit_received_cents: 2500000 }), sent('c1', 'Neri family', '2026-12-20', '2026-12-30', { status: 'cancelled', deposit_received_on: '2026-11-20', deposit_received_cents: 2500000 })]) });
  const { net } = await viaWorker(body, () => P('chat', {}, { reply: 'Hello.' }));
  const sys = net.model()[0].body.system.map(s => s.text).join('\n');
  const stays = sys.split('\n').find(l => /^STAYS \(upcoming/.test(l)) || '';
  assert.match(stays, /Young family/); assert.doesNotMatch(stays, /Adams family|Neri family/, 'the upcoming stays line holds only the stays to come');
  const held = sys.split('\n').find(l => /still hold a security deposit/i.test(l)) || '';
  assert.match(held, /Adams family/); assert.match(held, /Neri family/);
  assert.match(held, /"status":"cancelled"/, 'the cancelled stay keeps its status');
});

test('D3: with a security deposit card open, a correction the model files as a payment stays the deposit card', async () => {
  const body = intakeBody('no, it was 20,000', { context: ctxWith([W_SMITH]), draft: { booking_id: 's1', guest_name: 'Smith family', deposit_step: 'received', amount: 25000, method: 'transfer' }, draftKind: 'security_deposit',
    messages: [{ role: 'user', text: 'The Smiths paid their 25,000 security deposit by transfer' }, { role: 'assistant', text: '(showed a card to confirm: Security deposit received 25000 € · Smith family · Blau)' }, { role: 'user', text: 'no, it was 20,000' }] });
  const { json } = await viaWorker(body, () => P('record_payment', { booking_id: 's1', guest_name: 'Smith family', amount: 20000, method: 'transfer' }, { revises_draft: true }));
  assert.equal(json.proposal.kind, 'security_deposit', JSON.stringify(json.proposal));
  assert.deepEqual([json.proposal.fields.deposit_step, json.proposal.fields.amount, json.proposal.fields.booking_id], ['received', 20000, 's1']);
  assert.equal(json.proposal.revises_open_card, true, 'it replaces the open card');
  assert.equal(json.proposals.length, 1);
});

test('D3: "How much was kept?" answered in a sentence the model files as an expense: the amount is what was kept, the reason is kept', async () => {
  const body = intakeBody('we kept 1,200 because the glass table broke', { context: ctxWith([W_ROSSI]), draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: null, kept: null }, draftKind: 'security_deposit', typedWhileOpen: 'kept', askedFields: ['kept'], questionsAsked: 1,
    messages: [{ role: 'user', text: 'Gave the Rossis their security deposit back but kept some' }, { role: 'assistant', text: 'How much of it was kept?' }, { role: 'user', text: 'Answer to "How much of it was kept?" (kept): we kept 1,200 because the glass table broke' }] });
  const { json } = await viaWorker(body, () => P('create_expense', { vendor: 'Rossi family', amount: 1200, description: 'broken glass table', method: 'transfer' }));
  assert.equal(json.proposal.kind, 'security_deposit', JSON.stringify(json.proposal));
  assert.deepEqual([json.proposal.fields.kept, json.proposal.fields.kept_note, json.proposal.fields.booking_id], [1200, 'broken glass table', 's2']);
  // something new said while the question is open is not folded into the deposit: it is a card of its own, and the
  // deposit question is asked again after it (review of the fourth correction, 3 December 2026)
  const other = intakeBody('Paid the gardener 300 cash at Can Blau', { context: ctxWith([W_ROSSI]), draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 23000, kept: 2000 }, draftKind: 'security_deposit', typedWhileOpen: 'kept_note', askedFields: ['kept_note'], questionsAsked: 1 });
  const r2 = await viaWorker(other, () => P('create_expense', { vendor: 'Gardener', amount: 300, method: 'cash', house_id: 'h1', category: 'garden' }));
  const own = (r2.json.proposals || [r2.json.proposal]).filter(p => p.done);
  assert.deepEqual(own.map(p => [p.kind, p.fields.vendor, p.fields.amount]), [['create_expense', 'Gardener', 300]]);
  assert.deepEqual([r2.json.proposal.kind, r2.json.proposal.done, (r2.json.proposal.question || {}).field], ['security_deposit', false, 'kept_note'], 'the deposit question is asked again');
});

test('D4: "Why was part of it kept?" answered "the broken glass table": the model is not asked, the card carries the reason', async () => {
  const body = intakeBody('the broken glass table', { context: ctxWith([W_ROSSI]), draft: { booking_id: 's2', guest_name: 'Rossi family', deposit_step: 'returned', amount: 23000, kept: 2000 }, draftKind: 'security_deposit', typedWhileOpen: 'kept_note', askedFields: ['kept_note'], questionsAsked: 1,
    messages: [{ role: 'user', text: 'Gave the Rossis 23,000 of their security deposit back' }, { role: 'assistant', text: 'Why was part of it kept?' }, { role: 'user', text: 'Answer to "Why was part of it kept?" (kept_note): the broken glass table' }] });
  const { json, net } = await viaWorker(body, () => P('create_expense', { vendor: 'Rossi family', amount: 23000, description: 'broken glass table' }));
  assert.equal(net.model().length, 0, 'decided in code');
  assert.equal(json.proposal.kind, 'security_deposit');
  assert.deepEqual([json.proposal.fields.kept, json.proposal.fields.kept_note, json.proposal.done], [2000, 'broken glass table', true]);
});

// ---------------------------------------------------------------- the chat screen
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const held = d => ({ deposit_received_on: plus(d), deposit_received_cents: 2500000, deposit_method: 'transfer' });
const row = (id, guest, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'confirmed', friend: false, arrival: plus(a), departure: plus(d), rent_cents: 9600000, commission_bps: null, commission_cents: 0, deposit_cents: 2500000, payments: [], extras: [], source: 'chat' }, D7, more || {});
const SERRA = row('s1', 'Serra family', -30, -20, Object.assign(held(-32), { deposit_returned_on: plus(-19), deposit_returned_cents: 2400000, deposit_kept_cents: 100000, deposit_kept_note: 'towels' }));
let next = null; let lastBody = null;
const app = await bootApp({ intake: body => { lastBody = body; return next(body); }, tables: { bookings: [
  row('a1', 'Abbott family', -2, 12), row('a2', 'Archer family', -3, 9),
  row('c1', 'Conti family', -1, 10, held(-3)), row('c2', 'Costa family', -1, 11, held(-3)), row('c3', 'Cruz family', -2, 8, held(-4)),
  row('n1', 'Neri family', 20, 30, Object.assign({ status: 'cancelled' }, held(-10))), row('x1', 'Xu family', 25, 35, { status: 'cancelled' }),
  row('r1', 'Rossi family', -20, -6, held(-22)), row('b1', 'Bianchi family', -4, 7, held(-5)), SERRA,
  row('u1', 'Ueda family', -1, 6), row('v1', 'Vidal family', -2, 5, held(-3)), row('w1', 'Wong family', -1, 9), row('m1', 'Moretti family', 40, 50),
  row('pk', 'Park family', -1, 13), row('k1', 'Klein family', 200, 207), row('k2', 'Kahn family', 300, 307)] } });
after(() => app.close());

const toast = () => (app.$('.toast') || {}).textContent || '';
const cur = () => app.cards().slice(-1)[0];
const rowOf = (c, label) => [...c.querySelectorAll('.fld')].find(f => ((f.querySelector('.k') || {}).textContent || '').trim() === label);
const val = label => { const r = rowOf(cur(), label); return r ? r.querySelector('.v').textContent.trim() : null; };
const bookingOf = id => app.db.bookings.find(b => b.id === id);
async function show(proposal, said) { next = () => proposal; const n = app.cards().length; await app.send(said || 'next'); await app.until(() => app.cards().length > n, 'the card'); await app.idle(); }
async function edit(label, value) {
  app.click(rowOf(cur(), label));
  const box = await app.until(() => cur().querySelector('input.input'), 'the box of ' + label);
  box.value = value; box.dispatchEvent(new app.win.Event('blur'));
  await app.until(() => !cur().querySelector('input.input'), 'the box closed'); await app.sleep(40);
}
async function choices(label) {
  app.click(rowOf(cur(), label));
  const list = await app.until(() => { const x = [...cur().querySelectorAll('.chips .chip')]; return x.length ? x : null; }, 'the choices of ' + label, 1500);
  return list.map(b => b.textContent.trim());
}
async function pick(re) { const chip = await app.until(() => [...cur().querySelectorAll('.chips .chip')].find(b => re.test(b.textContent)), 'the choice ' + re); app.click(chip); await app.sleep(40); }
async function confirm() { app.click(cur().querySelector('.btn.primary')); await app.sleep(80); }
async function discard() { app.click(app.cardButton(cur(), /^Discard$/)); await app.sleep(40); }
const refused = re => app.until(() => re.test(toast()), 'the refusal ' + re);
// the line of a saved card, and one of its buttons
const lineButton = (chipRe, btnRe) => { const chip = app.$$('.savedchip').filter(b => chipRe.test(b.textContent)).pop(); const msg = chip && chip.closest('.msg'); return msg ? [...msg.querySelectorAll('button')].find(b => btnRe.test((b.textContent || '').trim())) : null; };
async function tap(chipRe, btnRe) { app.click(await app.until(() => lineButton(chipRe, btnRe), btnRe + ' on ' + chipRe)); await app.sleep(80); }
const dep = (id, step, more) => card('security_deposit', Object.assign({ booking_id: id, deposit_step: step, date: T }, more || {}), 'Security deposit ' + (step === 'returned' ? 'settled' : 'received') + ' · ' + id);

test('D1: the chat sends the stays still holding a deposit, a cancelled one too, each with its status', async () => {
  await show(card('create_task', { title: 'Check the gate', house_id: HOUSE }, 'Check the gate'), 'Check the gate');
  const sentB = lastBody.context.bookings || [];
  const by = id => sentB.find(b => b.id === id);
  assert.ok(by('r1'), 'the Rossis left six days ago and still hold their deposit');
  assert.ok(by('n1'), 'the Neri stay was cancelled while it holds a deposit: it can still be given back');
  assert.equal(by('n1').status, 'cancelled');
  assert.equal(by('a1').status, 'confirmed');
  assert.ok(!by('x1'), 'a cancelled stay holding nothing is not sent');
  assert.ok(!by('s1'), 'a settled stay that left is not sent');
  await discard();
});

test('A1: editing "Given back" or "Kept" works out the other; the card and the write use one rule', async () => {
  // what finalize makes of "gave the Contis their security deposit back": 25,000 back, nothing kept
  await show(dep('c1', 'returned', { amount: 25000, kept: 0 }));
  await edit('Given back', '20000');
  assert.deepEqual([val('Given back'), val('Kept'), val('Why kept')], ['€20.000', '€5.000', 'Not set'], 'he corrected it: 5,000 was kept');
  await confirm(); await refused(/Say in a few words why something was kept/);
  assert.equal(bookingOf('c1').deposit_returned_on, null, 'nothing written without the reason');
  await edit('Why kept', 'broken glass table');
  await confirm();
  await app.until(() => bookingOf('c1').deposit_returned_on, 'the settlement written');
  const c1 = bookingOf('c1');
  assert.deepEqual([c1.deposit_returned_cents, c1.deposit_kept_cents, c1.deposit_kept_note], [2000000, 500000, 'broken glass table']);
  // Kept edited: Given back follows
  await show(dep('c3', 'returned', { amount: 25000, kept: 0 }));
  await edit('Kept', '1000');
  assert.deepEqual([val('Given back'), val('Kept')], ['€24.000', '€1.000']);
  await edit('Why kept', 'towels'); await confirm();
  await app.until(() => bookingOf('c3').deposit_returned_on, 'written');
  assert.deepEqual([bookingOf('c3').deposit_returned_cents, bookingOf('c3').deposit_kept_cents], [2400000, 100000]);
});

test('A1: Confirm refuses figures that cannot be: more back than arrived, two figures that do not add up, neither known', async () => {
  for (const [more, re] of [[{ amount: 30000, kept: 0 }, /That is more than the deposit that arrived/], [{ amount: 24000, kept: 1200, kept_note: 'towels' }, /Given back and kept do not add up to the €25\.000 that arrived/], [{ amount: null, kept: null }, /How much was kept\? Tap Kept on the card\./]]) {
    await show(dep('c2', 'returned', more));
    await confirm(); await refused(re);
    const c2 = bookingOf('c2');
    assert.deepEqual([c2.deposit_returned_on, c2.deposit_received_cents], [null, 2500000], 'nothing written: ' + JSON.stringify(more));
    await discard();
  }
});

test('A2: only a way of paying the database accepts is written; a hold on a card is shown as one', async () => {
  await show(dep('a1', 'received', { amount: 25000, method: 'direct_debit' }));
  assert.equal(val('Paid by'), 'Not set');
  await confirm();
  await app.until(() => bookingOf('a1').deposit_received_on, 'written');
  assert.deepEqual([bookingOf('a1').deposit_received_cents, bookingOf('a1').deposit_method], [2500000, null]);
  await show(dep('a2', 'received', { amount: 25000, method: 'card_hold' }));
  assert.equal(val('Paid by'), 'Card hold');
  await confirm();
  await app.until(() => bookingOf('a2').deposit_received_on, 'written');
  assert.equal(bookingOf('a2').deposit_method, 'card_hold');
});

test('A3: a deposit cannot arrive for a cancelled stay', async () => {
  await show(dep('x1', 'received', { amount: 25000, method: 'transfer' }));
  await confirm(); await refused(/cancelled/);
  assert.equal(bookingOf('x1').deposit_received_on, null);
  await discard();
});

test('A4: a card without its stay offers the stays that fit, so he can set it on the card', async () => {
  await show(card('security_deposit', { booking_id: null, guest_name: 'Rossi family', deposit_step: 'returned', kept: 0, date: T }, 'Security deposit settled · ?'));
  assert.equal(val('Stay'), 'Not set');
  const out = await choices('Stay');
  assert.ok(out.some(x => /^Rossi family/.test(x)), 'the Rossis left still holding theirs: ' + out.join(' | '));
  assert.ok(out.some(x => /^Neri family/.test(x)), 'the cancelled stay holding one');
  assert.ok(!out.some(x => /^(Moretti|Serra|Xu) family/.test(x)), 'not a stay with none held: ' + out.join(' | '));
  await pick(/^Rossi family/);
  assert.match(val('Stay'), /^Rossi family/);
  await confirm();
  await app.until(() => bookingOf('r1').deposit_returned_on, 'the Rossi deposit given back');
  assert.deepEqual([bookingOf('r1').deposit_returned_cents, bookingOf('r1').deposit_kept_cents], [2500000, 0]);
  await show(card('security_deposit', { booking_id: null, deposit_step: 'received', amount: 25000, method: 'transfer', date: T }, 'Security deposit received 25000 € · ?'));
  const inn = await choices('Stay');
  assert.ok(inn.some(x => /^Moretti family/.test(x)), 'a stay whose deposit is still to come: ' + inn.join(' | '));
  assert.ok(!inn.some(x => /^(Bianchi|Serra|Xu|Neri) family/.test(x)), 'not one holding, settled or cancelled: ' + inn.join(' | '));
  await discard();
});

test('B: a deposit already recorded on a stay is never replaced; the refusal says what is recorded', async () => {
  await show(dep('b1', 'received', { amount: 5000, method: 'cash' }));
  await confirm(); await refused(/This stay already holds a security deposit of €25\.000/);
  const b1 = bookingOf('b1');
  assert.deepEqual([b1.deposit_received_cents, b1.deposit_method, b1.deposit_received_on], [2500000, 'transfer', plus(-5)]);
  await discard();
  // the stay sheet uses the same function: a settled deposit is not rewritten either
  const r = D.depositReceived(SERRA, { on: T, cents: 2000000, method: 'cash' });
  assert.ok(r.error && !r.patch, 'refused');
  assert.match(D.depositMessage ? D.depositMessage(r, s => s) : r.error, /already settled/);
});

test('C1: Put it back re-checks the nights: a stay change, a booking taken back, and an Undo', async () => {
  // a change, taken back, then the nights it wanted are booked by someone else
  await show(card('update_booking', { booking_id: 'k1', arrival: plus(230), departure: plus(237) }, 'Klein family to new dates'));
  await confirm(); await app.until(() => bookingOf('k1').arrival === plus(230), 'the change');
  await tap(/Changed · Klein family/, /^Undo this$/); await app.until(() => bookingOf('k1').arrival === plus(200), 'taken back');
  await show(card('create_booking', { house_id: HOUSE, arrival: plus(230), departure: plus(237), guest_name: 'Weber family', friend: false, rent: 9000, status: 'confirmed' }, 'Weber family'));
  await confirm(); await app.until(() => app.db.bookings.some(b => b.guest_name === 'Weber family'), 'the Webers booked');
  await tap(/Changed · Klein family/, /^Put it back$/);
  await refused(/Those nights are taken now by Weber family\. Change that stay first\./);
  assert.equal(bookingOf('k1').arrival, plus(200), 'two families are not put on the same nights');
  // a booking the chat made, taken back, its nights booked by someone else
  await show(card('create_booking', { house_id: HOUSE, arrival: plus(260), departure: plus(267), guest_name: 'Lopez family', friend: false, rent: 9100, status: 'confirmed' }, 'Lopez family'));
  await confirm(); await app.until(() => app.db.bookings.some(b => b.guest_name === 'Lopez family'), 'the Lopez booking');
  await tap(/Confirmed €9\.100/, /^Undo this$/); await app.until(() => app.db.bookings.find(b => b.guest_name === 'Lopez family').deleted_at, 'taken back');
  await show(card('create_booking', { house_id: HOUSE, arrival: plus(260), departure: plus(267), guest_name: 'Kim family', friend: false, rent: 9200, status: 'confirmed' }, 'Kim family'));
  await confirm(); await app.until(() => app.db.bookings.some(b => b.guest_name === 'Kim family'), 'the Kims booked');
  await tap(/Confirmed €9\.100/, /^Put it back$/);
  await refused(/Those nights are taken now by Kim family/);
  assert.ok(app.db.bookings.find(b => b.guest_name === 'Lopez family').deleted_at, 'the Lopez booking stays taken back');
  // Undo of a change whose old nights were booked in the meantime
  await show(card('update_booking', { booking_id: 'k2', arrival: plus(320), departure: plus(327) }, 'Kahn family to new dates'));
  await confirm(); await app.until(() => bookingOf('k2').arrival === plus(320), 'the change');
  await show(card('create_booking', { house_id: HOUSE, arrival: plus(300), departure: plus(307), guest_name: 'Diaz family', friend: false, rent: 9300, status: 'confirmed' }, 'Diaz family'));
  await confirm(); await app.until(() => app.db.bookings.some(b => b.guest_name === 'Diaz family'), 'the Diaz booking');
  await tap(/Changed · Kahn family/, /^Undo this$/);
  await refused(/Those nights are taken now by Diaz family/);
  assert.equal(bookingOf('k2').arrival, plus(320));
});

test('C2: Put it back of a deposit change only when the deposit still allows it', async () => {
  // arrived, taken back, then recorded again with another amount
  await show(dep('u1', 'received', { amount: 25000, method: 'transfer' })); await confirm();
  await app.until(() => bookingOf('u1').deposit_received_cents === 2500000, 'arrived');
  await tap(/Security deposit received €25\.000 · Ueda family/, /^Undo this$/); await app.until(() => bookingOf('u1').deposit_received_on === null, 'taken back');
  await show(dep('u1', 'received', { amount: 20000, method: 'cash' })); await confirm();
  await app.until(() => bookingOf('u1').deposit_received_cents === 2000000, 'arrived again');
  await tap(/Security deposit received €25\.000 · Ueda family/, /^Put it back$/);
  await refused(/This stay already holds a security deposit of €20\.000/);
  assert.deepEqual([bookingOf('u1').deposit_received_cents, bookingOf('u1').deposit_method], [2000000, 'cash']);
  // given back with part kept, taken back, then given back in full
  await show(dep('v1', 'returned', { amount: null, kept: 3000, kept_note: 'broken lamp' })); await confirm();
  await app.until(() => bookingOf('v1').deposit_kept_cents === 300000, 'settled');
  await tap(/Security deposit settled, kept €3\.000 · Vidal family/, /^Undo this$/); await app.until(() => bookingOf('v1').deposit_returned_on === null, 'taken back');
  await show(dep('v1', 'returned', { amount: null, kept: 0 })); await confirm();
  await app.until(() => bookingOf('v1').deposit_returned_cents === 2500000, 'given back in full');
  await tap(/Security deposit settled, kept €3\.000 · Vidal family/, /^Put it back$/);
  await refused(/There is no deposit being held for this stay/);
  assert.deepEqual([bookingOf('v1').deposit_returned_cents, bookingOf('v1').deposit_kept_cents], [2500000, 0]);
});

test('C3: Undo of "arrived" after the deposit was given back is refused', async () => {
  await show(dep('w1', 'received', { amount: 25000, method: 'transfer' })); await confirm();
  await app.until(() => bookingOf('w1').deposit_received_on, 'arrived');
  await show(dep('w1', 'returned', { amount: null, kept: 0 })); await confirm();
  await app.until(() => bookingOf('w1').deposit_returned_on, 'given back');
  await tap(/Security deposit received €25\.000 · Wong family/, /^Undo this$/);
  await refused(/Undo the deposit given back first\./);
  assert.equal(bookingOf('w1').deposit_received_cents, 2500000, 'a deposit settled that never arrived is not left behind');
});

test('C4: Put it back adds a payment or an extra again; a line that cannot be put back says so and stays withdrawn', async () => {
  await show(card('record_payment', { booking_id: 'pk', guest_name: 'Park family', amount: 3000, payment_label: 'Balance', method: 'transfer' }, 'Received 3000 € from Park family')); await confirm();
  const pays = () => (bookingOf('pk').payments || []).map(p => p.amount);
  await app.until(() => pays().length === 1, 'the payment');
  await tap(/Received €3\.000 · Park family/, /^Undo this$/); await app.until(() => pays().length === 0, 'taken back');
  await tap(/Received €3\.000 · Park family/, /^Put it back$/);
  await app.until(() => pays().length === 1, 'the payment added again');
  assert.deepEqual(pays(), [300000]);
  await show(card('add_extra', { booking_id: 'pk', extra_label: 'Private chef', extra_cost: 400, extra_price: 600 }, 'Private chef for the Parks')); await confirm();
  const extras = () => (bookingOf('pk').extras || []).map(x => x.label);
  await app.until(() => extras().length === 1, 'the extra');
  await tap(/Private chef · Park family/, /^Undo this$/); await app.until(() => extras().length === 0, 'taken back');
  await tap(/Private chef · Park family/, /^Put it back$/);
  await app.until(() => extras().length === 1, 'the extra added again');
  // a note on a villa: Undo puts the old notes back; there is nothing kept to put it on again
  await show(card('add_note', { note: 'Gate code changed to 4321', house_id: HOUSE }, 'Gate code changed to 4321')); await confirm();
  await app.until(() => /4321/.test(app.db.houses[0].notes || ''), 'the note');
  await tap(/Note · Blau/, /^Undo this$/); await app.until(() => !/4321/.test(app.db.houses[0].notes || ''), 'taken back');
  await tap(/Note · Blau/, /^Put it back$/);
  await refused(/cannot be put back/);
  assert.ok(lineButton(/Note · Blau/, /^Put it back$/), 'the line stays withdrawn');
});
