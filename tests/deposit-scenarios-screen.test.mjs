// The round-6 rows of the deposit table (tests/deposit-scenarios.test.mjs) that need the real chat screen AND the real
// Worker: only the model is played; the Worker, the shared core and the chat screen are the real ones. They live in a
// file of their own because the screen boots once per process, and the table's screen plays canned replies.
//
// Rule C (final 0 and 5 of the check of round 6, December 2026): money read with a new booking goes onto that
// booking's stay only after its card is confirmed, and only when it names that booking's guest (or names nobody and no
// stay). Money of another family carried over in the same reply never takes the new booking's key, and money of a stay
// in the records stays that stay's money. The open card beside a question (a5s): a correction of the waiting booking
// card replaces it, and the money read with it is asked again, never lost.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNet, call, toolReply, settle } from './helpers/worker.mjs';
import { bootApp, HOUSE, WS } from './helpers/app.mjs';

const ROCA = '00000000-0000-4000-8000-0000000000c2', SOL = '00000000-0000-4000-8000-0000000000c3';
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const D7 = { deposit_received_on: null, deposit_received_cents: null, deposit_method: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deposit_kept_note: null };
const stay = (id, guest, house, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: house, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: plus(a), departure: plus(d), rent_cents: 9600000, commission_bps: null, commission_cents: 0, deposit_cents: 2500000, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct', guest_count: 10 }, D7, more || {});
const P = (kind, fields, extra) => Object.assign({ kind, reply: '', summary: '', done: true, confidence: 0.9, fields, field_sources: [], unresolved: [] }, extra || {});

// ---------------------------------------------------------------- one screen, the real Worker behind it
const script = [];
const app = await bootApp({ tables: {
  houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null },
    { id: ROCA, workspace_id: WS, name: 'Can Roca', short_name: 'Roca', accent: '#7A4E2D', sort_order: 1, notes: null, photo_path: null },
    { id: SOL, workspace_id: WS, name: 'Villa Sol', short_name: 'Sol', accent: '#9E4A63', sort_order: 2, notes: null, photo_path: null }],
  bookings: [stay('b-k', 'Klein family', HOUSE, 45, 59),
    stay('b-s', 'Smith family', HOUSE, 20, 34, { payments: [{ id: 'p-bal', label: 'Balance', amount: 5000000, due: plus(-2), received: null }] }),
    stay('b-j', 'Jones family', SOL, 60, 74, { payments: [{ id: 'p-jbal', label: 'Balance', amount: 5000000, due: plus(-2), received: null }] }),
    stay('b-r', 'Rossi family', ROCA, 45, 59),
    stay('b-old', 'Garcia family', HOUSE, -100, -90),
    // round 8: an older Lopez stay; and stays of their own for the rows of "rent, or the security deposit?"
    stay('b-lold', 'Lopez family', SOL, -60, -50),
    stay('b-w', 'Weber family', HOUSE, 500, 514), stay('b-m', 'Muller family', ROCA, 500, 514), stay('b-v', 'Visser family', SOL, 500, 514),
    stay('b-d', 'Dubois family', HOUSE, 520, 534), stay('b-o', 'Moreno family', ROCA, 520, 534), stay('b-h', 'Hansen family', SOL, 520, 534),
    stay('b-p', 'Peters family', HOUSE, 540, 554), stay('b-q', 'Quiroga family', ROCA, 540, 554), stay('b-z', 'Zimmer family', SOL, 540, 554),
    stay('b-w2', 'Keller family', HOUSE, 560, 574),
    // round 9a: the Henderson family's stay, which the model gave to the Hendricks' money
    stay('b-hend', 'Henderson family', SOL, 130, 144)] },
intake: async b => {
  const siteFetch = globalThis.fetch;
  const net = fakeNet({ model: mb => { const name = mb && mb.tools && mb.tools[0] && mb.tools[0].name; if (name !== 'file_record') return toolReply({ candidates: [], digest: '', open_threads: [] }); const n = script.shift(); if (!n) throw new Error('the model was called with nothing played'); return toolReply(n); } });
  const workerFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => { const url = typeof input === 'string' ? input : input.url; return /^https:\/\/(sb\.test|api\.anthropic\.com|generativelanguage)/.test(url) ? workerFetch(input, init) : siteFetch(input, init); };
  try { const r = await call('/ai/intake', b); await settle(); return r.status === 200 ? r.json : { __status: r.status, body: r.json }; } finally { net.restore(); globalThis.fetch = siteFetch; }
} });
after(() => app.close());

const chips = () => app.$$('.chips button.chip').map(x => (x.textContent || '').trim());
const text = c => (c ? c.textContent : '').replace(/\s+/g, ' ');
const lastSaid = () => app.bubbles().slice(-1)[0] || '';
async function say(words, ...models) { script.push(...models); const n = app.log.intake.length; await app.send(words); await app.until(() => app.log.intake.length > n, 'the message to reach the Worker'); await app.idle(); await app.sleep(80); }
async function photo(name, ...models) { script.push(...models); const n = app.log.intake.length; await app.attach(new app.win.File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], name, { type: 'application/pdf' })); await app.until(() => app.log.intake.length > n, 'the photo to reach the Worker'); await app.idle(); await app.sleep(80); }
async function tap(re) { const b = await app.until(() => app.$$('.chips button.chip').find(x => re.test((x.textContent || '').trim())), 'the answer ' + re); const n = app.log.intake.length; app.click(b); await app.until(() => app.log.intake.length > n, 'the answer to reach the Worker'); await app.idle(); await app.sleep(80); }
async function confirm(c) { const b = app.cardButton(c, /^Confirm/); if (b) { app.click(b); await app.sleep(300); } }
const stays = guest => app.db.bookings.filter(b => b.guest_name === guest && b.source !== 'income' && !b.deleted_at);
const newStay = guest => stays(guest).find(b => !b.id.startsWith('b-'));
const loose = () => app.db.bookings.filter(b => b.source === 'income' && !b.deleted_at).map(b => [b.guest_name, b.rent_cents]);
const isBk = (c, guest) => /^Booking/.test(text(c).trim()) && text(c).includes(guest);
const st = b => b && { held: b.deposit_received_cents, lines: (b.payments || []).map(p => [p.label, p.amount, p.received]), rent: b.rent_cents };

// each row: a clean conversation, and only the cards it made. (His words name no villa: a booking typed with no villa takes
// the villa of an earlier message of the chat, so the villa the model reads is the one given.)
let screen = Promise.resolve();
function row(id, fn) {
  test(id, () => { const r = screen.then(async () => {
    script.length = 0;
    const before = new Set(app.cards());
    const mine = () => app.cards().filter(c => !before.has(c));
    const confirmBooking = async guest => { const c = mine().find(x => isBk(x, guest) && app.cardButton(x, /^Confirm/)); if (!c) return false; const n = stays(guest).length; await confirm(c); await app.until(() => stays(guest).length > n, 'the new stay of ' + guest); await app.sleep(200); return true; };
    const confirmMoney = async () => { for (const c of mine()) { if (/^Booking/.test(text(c).trim()) || !app.cardButton(c, /^Confirm/)) continue; await confirm(c); await app.sleep(150); } };
    // he answers "rent, or the security deposit?" (Security deposit for the 25,000, Rent for a share of the rent) and
    // "Through an agency, or direct?" (Direct), so the screen gets to its cards
    const answerAll = async () => { for (let i = 0; i < 8; i++) { const ch = chips(); if (ch.includes('Direct')) { script.push(P('answer', {})); await tap(/^Direct$/); continue; } if (ch.includes('Rent') && ch.includes('Security deposit')) { await tap(/25,000/.test(lastSaid()) ? /^Security deposit$/ : /^Rent$/); continue; } break; } };
    const settleAll = async () => { await answerAll(); for (let i = 0; i < 3; i++) { await confirmMoney(); await answerAll(); } };
    try { return await fn({ mine, confirmBooking, confirmMoney, answerAll, settleAll }); }
    finally {
      // what is left open is dropped ("Forget it" needs no model while a conversation is open)
      for (const c of mine()) { const b = app.cardButton(c, /^Discard$/); if (b) { app.click(b); await app.sleep(60); } }
      script.push(P('answer', {}, { reply: 'OK.' })); await say('Forget it'); script.length = 0;
    }
  }); screen = r.catch(() => {}); return r.then(v => assert.ok(v === true, String(v))); });
}

const booking = (guest, house, a, d, rent, more) => Object.assign({ guest_name: guest, arrival: plus(a), departure: plus(d), rent, source_channel: 'direct', status: 'confirmed', guest_count: 8 }, house ? { house_id: house } : {}, more || {});
const moneyOf = (guest, rent, dep) => [{ kind: 'record_payment', summary: 'Received ' + rent.toLocaleString('en') + ' · ' + guest, fields: { guest_name: guest, amount: rent, date: plus(-2), method: 'transfer', payment_label: 'Deposit' } }]
  .concat(dep ? [{ kind: 'security_deposit', summary: 'Security deposit ' + dep.toLocaleString('en') + ' received · ' + guest, fields: { guest_name: guest, deposit_step: 'received', amount: dep, date: plus(-2), method: 'transfer' } }] : []);

// final 0 (x1s): a typed new booking with no villa ("Which villa?" open; its 18,000 of rent and its 25,000 security
// deposit waiting), then ANOTHER family's new booking typed before he answers (with their own 10,000, or not). He
// confirms that booking and every money card. Nothing of the first family's money lands on the second family's stay,
// and nothing is written as money of no stay.
for (const [lg, v, g, r, k] of [['en', 'plain', 'Galindo family', 'Rinaldi family', 0], ['en', 'money', 'Gomez family', 'Romano family', 20], ['es', 'money', 'Guzman family', 'Russo family', 40]])
  row('r6-f0 screen ' + lg + ' ' + v + ': the ' + g + '\'s money waiting while their booking is asked never goes onto the ' + r + '\'s new stay', async R => {
    const G = lg === 'es' ? `Nueva reserva: la familia ${g.split(' ')[0]}, del ${plus(250 + k)} al ${plus(257 + k)}, alquiler 60.000, directa. Pagaron 18.000 del alquiler y la fianza de 25.000 por transferencia hace dos días.` : `New booking: the ${g}, ${plus(250 + k)} to ${plus(257 + k)}, rent 60,000, direct. They paid 18,000 of the rent and the 25,000 security deposit by transfer two days ago.`;
    const Rw = (lg === 'es' ? `Otra reserva nueva: la familia ${r.split(' ')[0]}, del ${plus(270 + k)} al ${plus(277 + k)}, alquiler 40.000, directa.` : `Also a new booking: the ${r}, ${plus(270 + k)} to ${plus(277 + k)}, rent 40,000, direct.`) + (v === 'money' ? ' (10,000 received)' : '');
    await say(G, P('create_booking', booking(g, null, 250 + k, 257 + k, 60000, { deposit: 25000, guest_count: 10 }), { extra_proposals: moneyOf(g, 18000, 25000) }));
    if (!chips().includes('Sol')) return 'the villa was not asked: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    await say(Rw, P('create_booking', booking(r, ROCA, 270 + k, 277 + k, 40000), v === 'money' ? { extra_proposals: moneyOf(r, 10000) } : {}));
    await R.answerAll(); await R.confirmBooking(r); await R.settleAll();
    const ro = newStay(r);
    const ok = !!ro && ro.deposit_received_cents == null && !(ro.payments || []).some(p => p.amount === 1800000) && !loose().some(x => x[0] === g) && !newStay(g);
    return ok || JSON.stringify({ other: st(ro), first: st(newStay(g)), loose: loose(), cards: R.mine().map(c => text(c).slice(0, 80)) });
  });
// final 0, photo (x9s): the first family's booking confirmation photographed with no villa, then the other family's
// booking with their own 10,000 (photographed or typed). He confirms the other booking and every money card, then
// answers the first family's villa when it comes back and confirms the rest. The other family holds only their own
// money; the first family's ends on their own new stay or is not written; no money of no stay.
for (const [m, g, r, k] of [['photo', 'Garrido family', 'Ricci family', 60], ['typed', 'Gallego family', 'Rocca family', 80]])
  row('r6-f0 screen photo then ' + m + ': the ' + r + ' hold none of the ' + g + '\'s money; the ' + g + '\'s goes onto their own new stay or nowhere', async R => {
    await photo(g.split(' ')[0].toLowerCase() + '.pdf', P('create_booking', booking(g, null, 250 + k, 257 + k, 60000, { deposit: 25000, guest_count: 10 }), { extra_proposals: moneyOf(g, 18000, 25000) }));
    const rm = P('create_booking', booking(r, ROCA, 270 + k, 277 + k, 40000), { extra_proposals: moneyOf(r, 10000) });
    if (m === 'photo') await photo(r.split(' ')[0].toLowerCase() + '.pdf', rm); else await say(`Also a new booking: the ${r}, ${plus(270 + k)} to ${plus(277 + k)}, rent 40,000, direct, 10,000 received yesterday.`, rm);
    await R.answerAll(); await R.confirmBooking(r); await R.settleAll();
    if (chips().includes('Sol')) { script.push(P('answer', {})); await tap(/^Sol$/); }
    await R.answerAll(); await R.confirmBooking(g); await R.settleAll();
    const ro = newStay(r), ga = newStay(g);
    const ok = !!ro && ro.deposit_received_cents == null && !(ro.payments || []).some(p => p.amount === 1800000) && !loose().some(x => x[0] === g || x[0] === r) && (!ga || ga.deposit_received_cents == null || ga.deposit_received_cents === 2500000);
    return ok || JSON.stringify({ other: st(ro), first: st(ga), loose: loose() });
  });
// final 5 (x8s): in one typed message a new booking and the balance (and the security deposit) of a family already in
// the records, given by that family's stay alone. Written on that family's stay; never on the new booking's stay.
// (Check of round 9a: money that names nobody beside a new booking, with only the model's stay, is asked "Which stay?" at
// Confirm, since his words can name a family only in passing; he taps the family's stay.)
for (const [v, nw, fam, id, line, guest] of [['rp', 'Moretti family', 'Smiths', 'b-s', 'p-bal', 'Smith family'], ['sd', 'Conti family', 'Joneses', 'b-j', 'p-jbal', 'Jones family']])
  row('r6-f5 screen ' + v + ': the ' + fam + '\' money given with the ' + nw + '\'s new booking goes onto the ' + fam + '\' stay (asked "Which stay?" or not), never the new one', async R => {
    const k = v === 'rp' ? 100 : 120, y = plus(-1);
    const extra = [{ kind: 'record_payment', summary: 'Balance 50,000 received', fields: { booking_id: id, amount: 50000, date: y, method: 'transfer', payment_label: 'Balance' } }].concat(v === 'sd' ? [{ kind: 'security_deposit', summary: 'Security deposit 25,000 received', fields: { booking_id: id, deposit_step: 'received', amount: 25000, date: y, method: 'transfer' } }] : []);
    await say(`New booking: the ${nw}, ${plus(270 + k)} to ${plus(277 + k)}, rent 40,000, direct. And the ${fam} paid their balance, 50,000, yesterday.` + (v === 'sd' ? ' + 25,000 security deposit.' : ''), P('create_booking', booking(nw, ROCA, 270 + k, 277 + k, 40000), { extra_proposals: extra }));
    await R.answerAll(); await R.confirmBooking(nw);
    for (let i = 0; i < 3; i++) for (const mc of R.mine().filter(c => !/^Booking/.test(text(c).trim()) && app.cardButton(c, /^Confirm/))) {
      await confirm(mc);
      if (/Which stay/.test(toast9()) && await pickNew9(mc, new RegExp('^' + guest + ' ·'))) await confirm(mc);
    }
    await R.settleAll();
    const n = newStay(nw), s = app.db.bookings.find(b => b.id === id);
    const ok = !!n && n.deposit_received_cents == null && !(n.payments || []).some(p => p.received) && (s.payments || []).some(p => p.id === line && p.received) && (v === 'rp' || s.deposit_received_cents === 2500000) && !loose().length;
    return ok || JSON.stringify({ fresh: st(n), theirs: st(s), loose: loose(), asked: lastSaid(), chips: chips() });
  });
// a5s: a photographed new booking with its 25,000 security deposit received asked "rent, or the security deposit?"; he
// corrects the rent before confirming. One booking card (65,000) replaces the waiting one and the question comes again;
// the 25,000 tapped as the security deposit goes onto the new stay, never onto the family's stay that left months ago.
for (const [o, g, k] of [['none', 'Navarro family', 140], ['past', 'Garcia family', 160]])
  row('r6-card screen ' + o + ': "The rent is 65,000, not 60,000" replaces the waiting booking card; the 25,000 is asked again and goes onto the new stay', async R => {
    const bf = booking(g, SOL, 250 + k, 257 + k, 60000, { deposit: 25000, guest_count: 10 });
    await photo('confirmation.pdf', P('create_booking', bf, { extra_proposals: moneyOf(g, 18000, 25000).slice(1) }));
    const asked1 = chips().includes('Security deposit') && /25,000 € rent, or the security deposit\?/.test(lastSaid());
    await say('The rent is 65,000, not 60,000', P('create_booking', Object.assign({}, bf, { rent: 65000 }), { revises_draft: true }));
    const bks = R.mine().filter(c => isBk(c, g)), asked2 = chips().includes('Security deposit') && /25,000 € rent, or the security deposit\?/.test(lastSaid());
    if (!(asked1 && asked2 && bks.length === 1 && /65000/.test(text(bks[0])))) return JSON.stringify({ asked1, asked2, cards: R.mine().map(c => text(c).slice(0, 90)), last: lastSaid() });
    await R.confirmBooking(g); await tap(/^Security deposit$/); await R.confirmMoney();
    const nw = newStay(g), old = app.db.bookings.find(b => b.id === 'b-old');
    const ok = !!nw && nw.rent_cents === 6500000 && nw.deposit_received_cents === 2500000 && old.deposit_received_cents == null && stays(g).filter(b => !b.id.startsWith('b-')).length === 1;
    return ok || JSON.stringify({ fresh: st(nw), old: st(old) });
  });
// rule B for money still to be asked rent or security deposit (check of round 6): a photographed "SECURITY DEPOSIT" slip of
// no stay asks "Which stay?". He types another family's payment instead: that payment is its own (asked rent or security
// deposit, as the slip's question was open), and the slip's "Which stay?" is asked again after it; the typed payment took
// the slip's place and the slip was lost. Rossi tapped and Security deposit tapped: the slip is the Rossis' deposit.
row('r6-slip screen: a deposit slip waiting for "Which stay?" is never lost to his typed payment of another family', async R => {
  await photo('slip.pdf', P('security_deposit', { deposit_step: 'received', amount: 25000, date: plus(-1), method: 'transfer', guest_name: 'TRF 448821 IBAN ES12', reference: 'SECURITY DEPOSIT' }, { summary: 'Security deposit 25,000 received' }));
  if (!chips().some(x => /^Rossi family/.test(x))) return 'the slip did not ask which stay: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
  await say('The Kleins paid 30,000 of the rent by transfer', P('record_payment', { booking_id: 'b-k', guest_name: 'Klein family', amount: 30000, date: plus(-1), method: 'transfer', payment_label: 'Balance' }));
  if (chips().includes('Rent')) await tap(/^Rent$/);
  if (!chips().some(x => /^Rossi family/.test(x))) return 'the slip\'s "Which stay?" was not asked again: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
  script.push(P('answer', {})); await tap(/^Rossi family/);
  await tap(/^Security deposit$/);
  await R.confirmMoney();
  const k = app.db.bookings.find(b => b.id === 'b-k'), r = app.db.bookings.find(b => b.id === 'b-r');
  const ok = r.deposit_received_cents === 2500000 && !(r.payments || []).length && (k.payments || []).some(p => p.amount === 3000000 && p.received) && k.deposit_received_cents == null && !loose().length;
  return ok || JSON.stringify({ klein: st(k), rossi: st(r), loose: loose() });
});

// ---------------------------------------------------------------- round 8 (check of round 7, December 2026)
// Item 1: his typed answer to "Is the 25,000 € rent, or the security deposit?" decides it in code, in his language; a
// reply that says neither or both asks the same question again with its two buttons. Item 2: Skip is not offered on this
// question and a typed "skip" asks it again. Item 4: two new bookings typed in one message, each with its money: each
// family's money on its own new stay. Item 5: "Maria Garcia paid 18,000" with the Garcias' new booking goes onto that new
// stay (never their older one), and money that fits two new bookings asks "Which stay?" at Confirm.
const links = () => app.$$('.chips button.link').map(x => (x.textContent || '').trim());
const kindAsked = () => chips().includes('Rent') && chips().includes('Security deposit') && /25,000 € rent, or the security deposit\?/.test(lastSaid());
const byId = id => app.db.bookings.find(b => b.id === id);
const untouched = b => !!b && b.deposit_received_cents == null && !(b.payments || []).length;
const dayOf = a => { const d = new Date(plus(a) + 'T00:00:00Z'); return d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]; };
const at = (guest, a) => app.db.bookings.find(b => b.guest_name === guest && b.arrival === plus(a) && !b.deleted_at);
const pay25 = (id, guest, more) => P('record_payment', Object.assign({ booking_id: id, guest_name: guest, amount: 25000, method: 'transfer', date: plus(-1), payment_label: 'Balance' }, more || {}));
for (const [lg, id, guest, said] of [['en', 'b-w', 'Weber family', 'Yes, the security deposit'], ['en', 'b-m', 'Muller family', 'Their security deposit, yes'], ['es', 'b-v', 'Visser family', 'Es la fianza'], ['fr', 'b-d', 'Dubois family', "C'est la caution"], ['de', 'b-o', 'Moreno family', 'Das ist die Kaution'], ['nl', 'b-h', 'Hansen family', 'Dat is de borg']])
  row(`r8-1 screen ${lg}: "${said}" typed to "rent, or the security deposit?" is the security deposit (decided in code), never rent`, async R => {
    await say(`The ${guest.split(' ')[0]}s sent 25,000 by transfer yesterday`, pay25(id, guest));
    if (!kindAsked()) return 'not asked: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    await say(said);                                    // nothing played: the model must not be called
    await R.confirmMoney();
    const b = byId(id);
    return (b.deposit_received_cents === 2500000 && !(b.payments || []).length && !loose().length) || JSON.stringify({ stay: st(b), cards: R.mine().map(c => text(c).slice(0, 100)), last: lastSaid() });
  });
for (const [lg, id, guest, said] of [['en', 'b-p', 'Peters family', "it's the rent"], ['es', 'b-q', 'Quiroga family', 'Es el alquiler'], ['de', 'b-z', 'Zimmer family', 'Das ist die Miete']])
  row(`r8-1 screen ${lg}: "${said}" typed to "rent, or the security deposit?" is rent (decided in code), never the security deposit`, async R => {
    await say(`The ${guest.split(' ')[0]}s sent 25,000 by transfer yesterday`, pay25(id, guest));
    if (!kindAsked()) return 'not asked: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    await say(said);
    await R.confirmMoney();
    const b = byId(id);
    return (b.deposit_received_cents == null && (b.payments || []).some(p => p.amount === 2500000 && p.received) && !loose().length) || JSON.stringify({ stay: st(b), cards: R.mine().map(c => text(c).slice(0, 100)), last: lastSaid() });
  });
for (const [lg, said] of [['en', 'both'], ['es', 'ambos'], ['fr', 'les deux'], ['nl', 'allebei']])
  row(`r8-1 screen ${lg}: "${said}" typed to "rent, or the security deposit?": the same question again with Rent and Security deposit, nothing written`, async R => {
    await say('The Kellers sent 25,000 by transfer yesterday', pay25('b-w2', 'Keller family'));
    if (!kindAsked()) return 'not asked: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    await say(said);
    const b = byId('b-w2');
    return (kindAsked() && b.deposit_received_cents == null && !(b.payments || []).length && !R.mine().length) || JSON.stringify({ chips: chips(), last: lastSaid(), stay: st(b), cards: R.mine().map(c => text(c).slice(0, 100)) });
  });
for (const [lg, said] of [['en', 'skip'], ['es', 'saltar'], ['de', 'überspringen']])
  row(`r8-2 screen ${lg}: no Skip on "rent, or the security deposit?"; "${said}" typed asks it again, nothing written`, async R => {
    await say('The Kellers sent 25,000 by transfer yesterday', pay25('b-w2', 'Keller family'));
    if (!kindAsked()) return 'not asked: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    const shown = links();
    await say(said);
    const b = byId('b-w2');
    return (!shown.includes('Skip') && kindAsked() && !links().includes('Skip') && b.deposit_received_cents == null && !(b.payments || []).length && !R.mine().length) || JSON.stringify({ shown, chips: chips(), last: lastSaid(), stay: st(b) });
  });
// item 4: two new bookings in one typed message, each with its money; both families have an older stay
// (the money as the model names it: the family, or the surname alone, "López", "los García")
for (const [lg, L, G, ml, mg, k] of [['en', 'Lopez family', 'Garcia family', 'Lopez family', 'Garcia family', 700], ['es', 'Familia López', 'Familia García', 'López', 'los García', 740]])
  row(`r8-4 screen ${lg}: two new bookings (${L}, ${G}) each with money (${ml}, ${mg}): each family's money on its own new stay; nothing on the older stays, nothing of no stay`, async R => {
    const m = P('create_booking', booking(L, SOL, k, k + 7, 50000), { extra_proposals: [
      { kind: 'record_payment', summary: 'Received 15,000 · ' + ml, fields: { guest_name: ml, amount: 15000, date: plus(-2), method: 'transfer' } },
      { kind: 'create_booking', summary: G, fields: booking(G, ROCA, k + 20, k + 27, 60000) },
      { kind: 'record_payment', summary: 'Received 18,000 · ' + mg, fields: { guest_name: mg, amount: 18000, date: plus(-2), method: 'transfer' } }] });
    await say(lg === 'es' ? `Dos reservas nuevas: la ${L.toLowerCase()} en Sol del ${plus(k)} al ${plus(k + 7)}, alquiler 50.000, pagaron 15.000; y la ${G.toLowerCase()} en Roca del ${plus(k + 20)} al ${plus(k + 27)}, alquiler 60.000, pagaron 18.000. Las dos directas.` : `Two new bookings: the ${L} at Sol ${plus(k)} to ${plus(k + 7)}, rent 50,000, paid 15,000; and the ${G} at Roca ${plus(k + 20)} to ${plus(k + 27)}, rent 60,000, paid 18,000. Both direct.`, m);
    await R.answerAll(); await R.confirmBooking(L); await R.confirmBooking(G); await R.settleAll();
    const l = at(L, k), g = at(G, k + 20), has = (b, c) => !!b && (b.payments || []).some(p => p.amount === c && p.received);
    const ok = has(l, 1500000) && has(g, 1800000) && !has(l, 1800000) && !has(g, 1500000) && untouched(byId('b-old')) && untouched(byId('b-lold')) && !loose().length;
    return ok || JSON.stringify({ lopez: st(l), garcia: st(g), oldG: st(byId('b-old')), oldL: st(byId('b-lold')), loose: loose(), cards: R.mine().map(c => text(c).slice(0, 120)) });
  });
row('r8-4 screen: two new bookings (money named "Lopez", "Garcia"), the Garcia booking discarded: its 18,000 is not written (not on the older Garcia stay, not of no stay)', async R => {
  const k = 780, m = P('create_booking', booking('Lopez family', SOL, k, k + 7, 50000), { extra_proposals: [
    { kind: 'record_payment', summary: 'Received 15,000 · Lopez', fields: { guest_name: 'Lopez', amount: 15000, date: plus(-2), method: 'transfer' } },
    { kind: 'create_booking', summary: 'Garcia family', fields: booking('Garcia family', ROCA, k + 20, k + 27, 60000) },
    { kind: 'record_payment', summary: 'Received 18,000 · Garcia', fields: { guest_name: 'Garcia', amount: 18000, date: plus(-2), method: 'transfer' } }] });
  await say(`Two new bookings: the Lopez family at Sol ${plus(k)} to ${plus(k + 7)}, paid 15,000; and the Garcia family at Roca ${plus(k + 20)} to ${plus(k + 27)}, paid 18,000. Both direct.`, m);
  await R.answerAll();
  const gc = R.mine().find(x => isBk(x, 'Garcia family')); if (gc) { const b = app.cardButton(gc, /^Discard$/); if (b) { app.click(b); await app.sleep(80); } }
  await R.confirmBooking('Lopez family'); await R.settleAll();
  const l = at('Lopez family', k);
  const ok = !!l && (l.payments || []).some(p => p.amount === 1500000 && p.received) && !(l.payments || []).some(p => p.amount === 1800000) && untouched(byId('b-old')) && !loose().length && !at('Garcia family', k + 20);
  return ok || JSON.stringify({ lopez: st(l), oldG: st(byId('b-old')), loose: loose(), cards: R.mine().map(c => text(c).slice(0, 120)) });
});
// item 5 (and b): the payer's own name for the new booking's family; once the booking is confirmed the money card shows
// that stay under "Goes to", and Confirm writes it there; the older Garcia stay is never touched
for (const [payer, k] of [['Maria Garcia', 820], ['Sra. García', 840]])
  row(`r8-5 screen: "${payer}" paid 18,000 with the Garcias' new booking (an older Garcia stay): onto the new stay, shown on the card once the booking is confirmed`, async R => {
    const m = P('create_booking', booking('Garcia family', SOL, k, k + 7, 60000), { extra_proposals: [{ kind: 'record_payment', summary: 'Received 18,000 from ' + payer, fields: { guest_name: payer, amount: 18000, date: plus(-2), method: 'transfer' } }] });
    await say(`New booking: the Garcia family at Sol, ${plus(k)} to ${plus(k + 7)}, rent 60,000, direct. ${payer} paid 18,000 by transfer two days ago.`, m);
    await R.answerAll(); await R.confirmBooking('Garcia family');
    const mc = R.mine().find(c => /18[.,]?000/.test(text(c)) && app.cardButton(c, /^Confirm/)), goes = mc ? text(mc) : '';
    await R.settleAll();
    const g = at('Garcia family', k);
    const ok = !!g && (g.payments || []).some(p => p.amount === 1800000 && p.received) && untouched(byId('b-old')) && !loose().length && /Goes to\s*Garcia family/.test(goes);
    return ok || JSON.stringify({ fresh: st(g), old: st(byId('b-old')), loose: loose(), card: goes.slice(0, 300) });
  });
row('r8-5 screen: "GARCIA LOPEZ MARIA" paid 18,000 with new bookings of the Garcias and the Lopezes: Confirm asks "Which stay?" with the stays; written only where he taps', async R => {
  const k = 860, m = P('create_booking', booking('Garcia family', SOL, k, k + 7, 60000), { extra_proposals: [
    { kind: 'create_booking', summary: 'Lopez family', fields: booking('Lopez family', ROCA, k + 20, k + 27, 50000) },
    { kind: 'record_payment', summary: 'Received 18,000 from GARCIA LOPEZ MARIA', fields: { guest_name: 'GARCIA LOPEZ MARIA', amount: 18000, date: plus(-2), method: 'transfer' } }] });
  await say(`New bookings: the Garcia family at Sol ${plus(k)} to ${plus(k + 7)} and the Lopez family at Roca ${plus(k + 20)} to ${plus(k + 27)}, both direct. GARCIA LOPEZ MARIA paid 18,000.`, m);
  await R.answerAll(); await R.confirmBooking('Garcia family'); await R.confirmBooking('Lopez family');
  const mc = R.mine().find(c => /18[.,]?000/.test(text(c)) && app.cardButton(c, /^Confirm/));
  if (!mc) return 'no money card: ' + JSON.stringify(R.mine().map(c => text(c).slice(0, 120)));
  await confirm(mc);
  const g = at('Garcia family', k), l = at('Lopez family', k + 20), written = [g, l, byId('b-old'), byId('b-lold')].some(b => b && (b.payments || []).some(p => p.amount === 1800000));
  const toast = (app.$('.toast') || {}).textContent || '';
  const choice = [...mc.querySelectorAll('.chips button.chip')].find(b => (b.textContent || '').trim() === 'Garcia family · Sol · ' + dayOf(k));
  if (written || loose().length || !/Which stay/.test(toast) || !choice) return JSON.stringify({ written, loose: loose(), toast, choices: [...mc.querySelectorAll('.chips button.chip')].map(b => b.textContent.trim()) });
  app.click(choice); await app.sleep(80); await confirm(mc);
  const ok = (at('Garcia family', k).payments || []).some(p => p.amount === 1800000 && p.received) && !(at('Lopez family', k + 20).payments || []).length && untouched(byId('b-old')) && untouched(byId('b-lold')) && !loose().length;
  return ok || JSON.stringify({ garcia: st(at('Garcia family', k)), lopez: st(at('Lopez family', k + 20)), loose: loose() });
});

// ---------------------------------------------------------------- round 9a (check of round 8, December 2026)
// Item 1: a stay the MODEL gave to money read with a new booking never settles it by itself. The Hendricks' 40,000 given
// the Henderson family's stay, the Garcias' 18,000 given their older stay (or the older Lopez stay) go onto the new
// stay once its card is confirmed; those other stays are never touched. Item 2: when the stay cannot be told, the
// buttons of "Which stay?" (on the card at Confirm, or asked in the chat for a photographed document) offer the new
// booking, marked as such; picked, the money goes onto that new stay once its card is confirmed.
const pay9 = (guest, amount, id, more) => ({ kind: 'record_payment', summary: 'Received ' + amount.toLocaleString('en') + (guest ? ' · ' + guest : ''), fields: Object.assign(guest ? { guest_name: guest } : {}, { amount, date: plus(-2), method: 'transfer' }, id ? { booking_id: id } : {}, more || {}) });
const got9 = (b, c) => !!b && (b.payments || []).some(p => p.amount === c && p.received);
const fill9 = (s, k, n) => s.replace('{a}', plus(k)).replace('{d}', plus(k + n));
for (const [lg, said, guest, payer, k] of [
  ['en', 'New booking: the Hendricks family at Sol, {a} to {d}, direct, rent 92,000. The Hendricks paid 40,000 by transfer.', 'Hendricks family', 'Hendricks family', 900],
  ['es', 'Nueva reserva: la familia Hendricks en Sol, del {a} al {d}, directa, alquiler 92.000. Los Hendricks pagaron 40.000 por transferencia.', 'Familia Hendricks', 'Los Hendricks', 920],
  ['fr', 'Nouvelle réservation : la famille Hendricks à Sol, du {a} au {d}, en direct, loyer 92 000. Les Hendricks ont payé 40 000 par virement.', 'Famille Hendricks', 'Les Hendricks', 940],
  ['de', 'Neue Buchung: Familie Hendricks in Sol, {a} bis {d}, direkt, Miete 92.000. Die Hendricks haben 40.000 überwiesen.', 'Familie Hendricks', 'Die Hendricks', 960],
  ['nl', 'Nieuwe boeking: de familie Hendricks in Sol, {a} tot {d}, direct, huur 92.000. De Hendricks hebben 40.000 overgemaakt.', 'familie Hendricks', 'De Hendricks', 980]])
  row(`r9-1 screen ${lg}: "${payer}" paid 40,000 with the new booking of the ${guest}, the model gives the Henderson family's stay: onto the new stay; the Henderson stay untouched`, async R => {
    await say(fill9(said, k, 14), P('create_booking', booking(guest, SOL, k, k + 14, 92000), { extra_proposals: [pay9(payer, 40000, 'b-hend')] }));
    await R.answerAll(); await R.confirmBooking(guest); await R.settleAll();
    const h = at(guest, k);
    return (got9(h, 4000000) && untouched(byId('b-hend')) && !loose().length) || JSON.stringify({ fresh: st(h), hend: st(byId('b-hend')), loose: loose(), cards: R.mine().map(c => text(c).slice(0, 120)) });
  });
for (const [lg, said, guest, payer, k] of [
  ['en', 'New booking: the Garcia family at Sol, {a} to {d}, direct, rent 60,000. The Garcias paid 18,000 by transfer.', 'Garcia family', 'Garcia family', 1000],
  ['es', 'Nueva reserva: la familia García en Sol, del {a} al {d}, directa, alquiler 60.000. Los García pagaron 18.000 por transferencia.', 'Familia García', 'Familia García', 1020],
  ['fr', 'Nouvelle réservation : la famille Garcia à Sol, du {a} au {d}, en direct, loyer 60 000. Les Garcia ont payé 18 000 par virement.', 'Famille Garcia', 'Famille Garcia', 1040],
  ['de', 'Neue Buchung: Familie Garcia in Sol, {a} bis {d}, direkt, Miete 60.000. Die Garcias haben 18.000 überwiesen.', 'Familie Garcia', 'Familie Garcia', 1060],
  ['nl', 'Nieuwe boeking: de familie Garcia in Sol, {a} tot {d}, direct, huur 60.000. De Garcia\'s hebben 18.000 overgemaakt.', 'familie Garcia', 'familie Garcia', 1080],
  ['en', 'New booking: the Garcia family at Sol, {a} to {d}, direct, rent 60,000. Maria Garcia paid 18,000 by transfer.', 'Garcia family', 'Maria Garcia', 1100]])
  row(`r9-1 screen ${lg}: "${payer}" paid 18,000 with the new booking of the ${guest}, the model gives their OLDER stay: onto the new stay; the older stay untouched`, async R => {
    await say(fill9(said, k, 7), P('create_booking', booking(guest, SOL, k, k + 7, 60000), { extra_proposals: [pay9(payer, 18000, 'b-old')] }));
    await R.answerAll(); await R.confirmBooking(guest); await R.settleAll();
    const g = at(guest, k);
    return (got9(g, 1800000) && untouched(byId('b-old')) && !loose().length) || JSON.stringify({ fresh: st(g), old: st(byId('b-old')), loose: loose(), cards: R.mine().map(c => text(c).slice(0, 120)) });
  });
row('r9-1 screen: two new bookings (Lopez at Sol, Garcia at Roca), the model gives the Garcias\' 18,000 the OLD Lopez stay: each family\'s money on its own new stay; the older Lopez stay untouched', async R => {
  const k = 1120, m = P('create_booking', booking('Lopez family', SOL, k, k + 7, 50000), { extra_proposals: [pay9('Lopez family', 15000), { kind: 'create_booking', summary: 'Garcia family', fields: booking('Garcia family', ROCA, k + 20, k + 27, 60000) }, pay9('Garcia family', 18000, 'b-lold')] });
  await say(`Two new bookings: the Lopez family at Sol ${plus(k)} to ${plus(k + 7)}, rent 50,000, paid 15,000; and the Garcia family at Roca ${plus(k + 20)} to ${plus(k + 27)}, rent 60,000, paid 18,000. Both direct.`, m);
  await R.answerAll(); await R.confirmBooking('Lopez family'); await R.confirmBooking('Garcia family'); await R.settleAll();
  const l = at('Lopez family', k), g = at('Garcia family', k + 20);
  const ok = got9(l, 1500000) && got9(g, 1800000) && !got9(l, 1800000) && untouched(byId('b-lold')) && untouched(byId('b-old')) && !loose().length;
  return ok || JSON.stringify({ lopez: st(l), garcia: st(g), oldL: st(byId('b-lold')), loose: loose(), cards: R.mine().map(c => text(c).slice(0, 120)) });
});
// item 2 on the card: "Which stay?" at Confirm offers the new bookings while their cards still wait
const choices9 = c => [...c.querySelectorAll('.chips button.chip')].map(b => (b.textContent || '').trim());
const pickNew9 = async (mc, re) => { const b = [...mc.querySelectorAll('.chips button.chip')].find(x => re.test((x.textContent || '').trim())); if (!b) return false; app.click(b); await app.sleep(120); return true; };
const toast9 = () => (app.$('.toast') || {}).textContent || '';
row('r9-2 screen: two new bookings and 18,000 that names nobody: Confirm asks "Which stay?" and offers both new bookings; the Garcias\' picked, it waits for their booking card, then goes onto their new stay', async R => {
  const k = 1160, m = P('create_booking', booking('Lopez family', SOL, k, k + 7, 50000), { extra_proposals: [{ kind: 'create_booking', summary: 'Garcia family', fields: booking('Garcia family', ROCA, k + 20, k + 27, 60000) }, pay9(null, 18000)] });
  await say(`Two new bookings: the Lopez family at Sol ${plus(k)} to ${plus(k + 7)} and the Garcia family at Roca ${plus(k + 20)} to ${plus(k + 27)}, both direct. 18,000 came in by transfer.`, m);
  await R.answerAll();
  const mc = R.mine().find(c => /18[.,]?000/.test(text(c)) && !/^Booking/.test(text(c).trim()) && app.cardButton(c, /^Confirm/));
  if (!mc) return 'no money card: ' + JSON.stringify(R.mine().map(c => text(c).slice(0, 120)));
  await confirm(mc);
  const offered = choices9(mc);
  if (!/Which stay/.test(toast9()) || !offered.includes('Garcia family · Roca · ' + dayOf(k + 20) + ' · New booking') || !offered.includes('Lopez family · Sol · ' + dayOf(k) + ' · New booking')) return JSON.stringify({ toast: toast9(), offered });
  await pickNew9(mc, /^Garcia family · Roca · .* · New booking$/);
  await confirm(mc);
  const waited = /Confirm the booking first/.test(toast9()) && !loose().length && !at('Garcia family', k + 20);
  await R.confirmBooking('Garcia family'); await confirm(mc);
  const g = at('Garcia family', k + 20);
  const ok = waited && got9(g, 1800000) && untouched(byId('b-old')) && untouched(byId('b-lold')) && !loose().length;
  return ok || JSON.stringify({ waited, garcia: st(g), loose: loose(), toast: toast9(), cards: R.mine().map(c => text(c).slice(0, 120)) });
});
row('r9-2 screen: typed new Hendricks booking and 40,000 that names nobody, the model gives the Henderson stay: Confirm asks "Which stay?" offering the new Hendricks booking; picked, onto the new stay once confirmed; the Henderson stay untouched', async R => {
  const k = 1200;
  await say(`New booking: the Hendricks family at Sol, ${plus(k)} to ${plus(k + 14)}, direct, rent 92,000. 40,000 came in by transfer.`, P('create_booking', booking('Hendricks family', SOL, k, k + 14, 92000), { extra_proposals: [pay9(null, 40000, 'b-hend')] }));
  await R.answerAll();
  const mc = R.mine().find(c => /40[.,]?000/.test(text(c)) && !/^Booking/.test(text(c).trim()) && app.cardButton(c, /^Confirm/));
  if (!mc) return 'no money card: ' + JSON.stringify(R.mine().map(c => text(c).slice(0, 120)));
  await confirm(mc);
  if (!/Which stay/.test(toast9()) || !(await pickNew9(mc, /^Hendricks family · Sol · .* · New booking$/))) return JSON.stringify({ toast: toast9(), offered: choices9(mc), hend: st(byId('b-hend')) });
  await R.confirmBooking('Hendricks family'); await confirm(mc);
  const h = at('Hendricks family', k);
  return (got9(h, 4000000) && untouched(byId('b-hend')) && !loose().length) || JSON.stringify({ fresh: st(h), hend: st(byId('b-hend')), loose: loose(), toast: toast9() });
});
// a photographed booking: its money that names the new booking's guest goes onto the new stay with no question (bk-07);
// money of a payer that is no stay asks "Which stay?" in the chat, and the new booking is one of its buttons
row('r9-2 screen photo: a new Hendricks booking and its 40,000, the model gives the Henderson stay: no "Which stay?"; onto the new stay once the booking is confirmed; the Henderson stay untouched', async R => {
  const k = 1240;
  await photo('reservation-hendricks.pdf', P('create_booking', booking('Hendricks family', SOL, k, k + 14, 92000, { agency_name: 'Ibiza Luxury', commission_pct: 20, source_channel: 'agency' }), { extra_proposals: [pay9('Hendricks family', 40000, 'b-hend', { payment_label: 'Balance' })] }));
  const asked = chips().length > 0 || /Which stay/.test(lastSaid());
  await R.confirmBooking('Hendricks family'); await R.settleAll();
  const h = at('Hendricks family', k);
  return (!asked && got9(h, 4000000) && untouched(byId('b-hend')) && !loose().length) || JSON.stringify({ asked, chips: chips(), last: lastSaid(), fresh: st(h), hend: st(byId('b-hend')), loose: loose() });
});
row('r9-2 screen photo: a new Hendricks booking and 40,000 from "NAGY ZOLTAN" (no stay of that name): "Which stay?" offers the new Hendricks booking; tapped, onto the new stay once the booking is confirmed', async R => {
  const k = 1280;
  await photo('reservation-nagy.pdf', P('create_booking', booking('Hendricks family', SOL, k, k + 14, 92000, { agency_name: 'Ibiza Luxury', commission_pct: 20, source_channel: 'agency' }), { extra_proposals: [pay9('NAGY ZOLTAN', 40000, null, { payment_label: 'Balance' })] }));
  const offered = chips();
  if (!/Which stay/.test(lastSaid()) || !offered.some(x => /^Hendricks family · Sol · .* · New booking$/.test(x))) return JSON.stringify({ offered, last: lastSaid() });
  await tap(/^Hendricks family · Sol · .* · New booking$/);       // nothing played: the model must not be called
  await R.confirmBooking('Hendricks family'); await R.settleAll();
  const h = at('Hendricks family', k);
  return (got9(h, 4000000) && untouched(byId('b-hend')) && !loose().length) || JSON.stringify({ fresh: st(h), hend: st(byId('b-hend')), loose: loose(), chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 160)) });
});
