// Runs the pure functions in assistant-core.js against small made-up data.
// Usage: node verify.mjs /path/to/assistant-core.js
import { readFileSync } from 'node:fs';

const src = readFileSync(process.argv[2], 'utf8');
const core = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
const { buildContext, finalize, parseDate, parseAnswer, idleState } = core;

const TODAY = '2026-11-29';
const houses = [
  { id: 'h1', name: 'Can Blau', short_name: 'Blau' },
  { id: 'h2', name: 'Villa Sol', short_name: 'Sol' },
];
const agencies = [{ id: 'a1', name: 'White Angel', commission_bps: 1500 }];
const bk = (id, guest, house, arrival, departure, extra) => Object.assign({
  id, guest_name: guest, house_id: house, arrival, departure, status: 'confirmed',
  rent_cents: 800000, payments: [], source: 'chat',
}, extra || {});

const ctxOf = (bookings, extra) => buildContext(Object.assign({
  today: TODAY, language: 'English', activeHouse: null, houses, agencies,
  bookings, expenses: [], tasks: [], facts: [], guests: [],
}, extra || {}), []);

const out = [];
const log = (name, got, note) => out.push({ name, got: JSON.stringify(got), note });

// 1. date typed as an answer, no year
log('parseDate("12/06")', parseDate('12/06', TODAY), 'today is 2026-11-29');
log('parseDate("12 June")', parseDate('12 June', TODAY), 'month-name path, for comparison');

// 2. an edit phrased without an "edit verb"
{
  const smith = bk('b1', 'James Smith', 'h1', '2027-06-10', '2027-06-17');
  const other = bk('b9', 'Anna Jones', 'h2', '2027-07-01', '2027-07-08');
  const ctx = ctxOf([smith, other]);
  const model = () => ({ kind: 'update_booking', fields: { booking_id: 'b1', arrival: '2027-06-12', departure: '2027-06-20' }, reply: '', summary: '' });
  for (const text of [
    'Make the Smith booking from the 12th to the 20th',
    'Extend the Smith stay by two nights',
    'The Smiths now arrive on the 12th',
    'Move the Smith booking to the 12th to the 20th',
  ]) {
    const r = finalize(model(), idleState(), ctx, [{ role: 'user', text }], {});
    log('edit: "' + text + '"', { kind: r.proposal.kind, booking_id: r.proposal.fields.booking_id || null }, 'model said update_booking b1');
  }
}

// 3. only one upcoming stay: who gets the payment?
{
  const ricci = bk('b2', 'Familia Ricci', 'h1', '2027-06-01', '2027-06-08');
  const ctx = ctxOf([ricci]);
  const r = finalize({ kind: 'record_payment', fields: { guest_name: 'Muller', amount: 2000, method: 'transfer', payment_label: 'Deposit', house_id: 'h1' }, reply: '', summary: '' },
    idleState(), ctx, [{ role: 'user', text: 'Muller paid 2000 deposit by transfer' }], {});
  log('payment from Muller, only Ricci upcoming', { kind: r.proposal.kind, booking_id: r.proposal.fields.booking_id || null, question: r.proposal.question && r.proposal.question.field }, 'b2 is Ricci');
}

// 4. guest who has already left
{
  const past = bk('b3', 'James Smith', 'h1', '2026-08-10', '2026-08-17');
  const f1 = bk('b4', 'Familia Ricci', 'h1', '2027-06-01', '2027-06-08');
  const f2 = bk('b5', 'Anna Jones', 'h2', '2027-07-01', '2027-07-08');
  const ctx = ctxOf([past, f1, f2]);
  log('stays the assistant can see', ctx.stays.map(s => s.label), 'Smith left in August');
  const r = finalize({ kind: 'record_payment', fields: { guest_name: 'James Smith', amount: 500, method: 'transfer', payment_label: 'Extra', house_id: 'h1' }, reply: '', summary: '' },
    idleState(), ctx, [{ role: 'user', text: 'James Smith paid 500 for the extras at Can Blau' }], {});
  log('payment from departed Smith', { booking_id: r.proposal.fields.booking_id || null, question: r.proposal.question && r.proposal.question.field }, '');
}

// 5. the "never claim to have saved" guard
{
  const ctx = ctxOf([bk('b6', 'Familia Ricci', 'h1', '2027-06-01', '2027-06-08')]);
  for (const reply of ["I've saved the booking.", 'I have saved the booking.']) {
    const r = finalize({ kind: 'create_task', fields: { title: 'Check gas', house_id: 'h1', due: '2026-12-01', assignee: 'Antonio' }, reply, summary: '' },
      idleState(), ctx, [{ role: 'user', text: 'Antonio must check the gas at Can Blau tomorrow' }], {});
    log('reply guard: "' + reply + '"', r.proposal.reply, '');
  }
}

// 6. something new said while a booking card is open
{
  const ctx = ctxOf([bk('b7', 'Familia Ricci', 'h1', '2027-06-01', '2027-06-08')]);
  const state = { mode: 'confirming', kind: 'create_booking', draft: { house_id: 'h2', arrival: '2027-07-10', departure: '2027-07-17', guest_name: 'Dupont', friend: false, rent: 9000, agency_name: null }, asked: ['agency_name'], skipped: ['agency_name'], field: null, questions: 1 };
  const r = finalize({ kind: 'create_expense', fields: { amount: 350, vendor: 'Antonio', category: 'pool', method: 'cash', house_id: 'h1' }, reply: '', summary: '' },
    state, ctx, [{ role: 'user', text: 'Also paid Antonio 350 cash for the pool at Can Blau' }], {});
  log('expense said while booking card open', { kind: r.proposal.kind, amount: r.proposal.fields.amount, vendor: r.proposal.fields.vendor, guest: r.proposal.fields.guest_name, house_id: r.proposal.fields.house_id }, 'model said create_expense');
}

// 7. model picks the wrong stay although the name resolves to one stay
{
  const smith = bk('b1', 'James Smith', 'h1', '2027-06-10', '2027-06-17');
  const jones = bk('b9', 'Anna Jones', 'h2', '2027-07-01', '2027-07-08');
  const ctx = ctxOf([smith, jones]);
  const r = finalize({ kind: 'update_booking', fields: { booking_id: 'b9', departure: '2027-06-20' }, reply: '', summary: '' },
    idleState(), ctx, [{ role: 'user', text: 'Move the Smith booking to leave on the 20th' }], {});
  log('model returns Jones (b9) for a Smith edit', { kind: r.proposal.kind, booking_id: r.proposal.fields.booking_id, question: r.proposal.question && r.proposal.question.field }, 'Smith is b1');
}

for (const o of out) console.log('- ' + o.name + '\n    -> ' + o.got + (o.note ? '   (' + o.note + ')' : ''));
