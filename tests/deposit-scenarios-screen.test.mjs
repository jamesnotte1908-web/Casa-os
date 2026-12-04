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
    stay('b-hend', 'Henderson family', SOL, 130, 144),
    // round 9b: stays of their own for the money split in the answer to "rent, or the security deposit?"
    stay('b-sp1', 'Abernathy family', HOUSE, 580, 594), stay('b-sp2', 'Okonkwo family', ROCA, 580, 594)] },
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

// ---------------------------------------------------------------- round 9b (equally wrong on live; check of round 8)
// (a row that writes money of no stay takes it out again at its end: the rows after it check that none is written)
const dropLoose = () => { for (const b of app.db.bookings.filter(b => b.source === 'income' && !b.deleted_at)) b.deleted_at = new Date().toISOString(); };
// Item 2: "No stay" tapped for a photographed transfer's "Which stay?". The card says "Goes to: No stay — income for the
// villa", and Confirm wrote the money onto the stay whose guest is called like the payer (the Henderson stay). Confirm
// writes what the card shows.
// (each row its own figure: money of no stay already written is asked about once, as a possible second photo)
for (const [v, payer, id, n] of [['the Kleins\' stay', 'Henderson family', 'b-k', 40000], ['no stay', 'Henderson family', null, 41000]])
  row(`r9b-2 screen: a photographed transfer of ${n} from "${payer}" (the model gives ${v}), "No stay" tapped: the card shows no stay and Confirm writes money of no stay, never the Henderson stay`, async R => {
    try {
      await photo('transfer-hend.pdf', P('record_payment', Object.assign({ guest_name: payer, amount: n, date: plus(-2), method: 'transfer', payment_label: 'Balance', house_id: ROCA }, id ? { booking_id: id } : {}), { summary: 'Received ' + n }));
      if (!chips().includes('No stay')) return 'not asked which stay: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
      await tap(/^No stay$/);                                   // nothing played: the model must not be called
      for (let i = 0; i < 3; i++) { if (chips().includes('Rent')) { await tap(/^Rent$/); continue; } if (chips().includes('Sol')) { await tap(/^Sol$/); continue; } break; }
      const mc = R.mine().find(c => /4[01][.,]?000/.test(text(c)) && app.cardButton(c, /^Confirm/));
      if (!mc) return 'no money card: ' + JSON.stringify({ chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 160)) });
      const shows = /Goes to\s*No stay/.test(text(mc));
      await confirm(mc);
      const onIt = b => st(b).lines.some(x => x[1] === n * 100);   // (rows before this one may have written on the Kleins' stay)
      const ok = shows && untouched(byId('b-hend')) && !onIt(byId('b-k')) && loose().some(x => x[1] === n * 100);
      return ok || JSON.stringify({ shows, hend: st(byId('b-hend')), klein: st(byId('b-k')), loose: loose(), toast: (app.$('.toast') || {}).textContent || '' });
    } finally { dropLoose(); }
  });
// Item 1 (held back, round 9i): a photographed transfer's "Which stay?" answered by typing. Round 9b read the typed reply in
// code and kept the question; that path kept losing or doubling money (check of round 9h). A typed reply to a payment's
// "Which stay?" goes as on LIVE: the model reads it (here, as small talk), and these rows expect what LIVE writes for the
// same input: nothing of the 40,000 (the booking itself once its card is confirmed). The buttons are still offered.
// (the Henderson stay as it stands; how many times a figure is written as money received, on any stay or as income of no
// stay: each read before and after, since earlier rows of this screen wrote on the same stay and the same figures)
const same9 = () => JSON.stringify(st(byId('b-hend')));
const count9 = c => app.db.bookings.filter(b => !b.deleted_at).reduce((n, b) => n + (b.payments || []).filter(p => p.amount === c && p.received).length + (b.source === 'income' && b.rent_cents === c ? 1 : 0), 0);
row('r9b-1 screen: a photographed transfer "Hendricks family" given the Henderson stay, "ok" typed (the model: small talk): as LIVE, nothing written', async R => {
  const hd0 = same9(), l0 = loose().length;
  await photo('transfer-hk.pdf', P('record_payment', { booking_id: 'b-hend', guest_name: 'Hendricks family', amount: 40000, date: plus(-2), method: 'transfer', payment_label: 'Balance' }, { summary: 'Received 40,000' }));
  if (!chips().includes('No stay')) return 'not asked which stay: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
  await say('ok', P('answer', {}, { reply: 'OK.' }));
  await R.settleAll();
  return (same9() === hd0 && loose().length === l0 && !R.mine().length) || JSON.stringify({ chips: chips(), last: lastSaid(), hend: st(byId('b-hend')), cards: R.mine().map(c => text(c).slice(0, 120)) });
});
for (const [lg, said, k] of [['en', 'The Hendricks, their new booking', 1320], ['es', 'Los Hendricks, la reserva nueva', 1340], ['nl', 'de nieuwe', 1360]])
  row(`r9b-1 screen ${lg} photo: a new Hendricks booking and 40,000 from "NAGY ZOLTAN": "Which stay?" answered by typing "${said}" (the model: small talk): as LIVE, the booking written once confirmed, the 40,000 nowhere`, async R => {
    const c0 = count9(4000000), hd0 = same9();
    await photo('reservation-nagy.pdf', P('create_booking', booking('Hendricks family', SOL, k, k + 14, 92000, { agency_name: 'Ibiza Luxury', commission_pct: 20, source_channel: 'agency' }), { extra_proposals: [pay9('NAGY ZOLTAN', 40000, null, { payment_label: 'Balance' })] }));
    if (!/Which stay/.test(lastSaid())) return 'not asked: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    await say(said, P('answer', {}, { reply: 'OK.' }));
    await R.confirmBooking('Hendricks family'); await R.settleAll();
    const h = at('Hendricks family', k);
    return (!!h && count9(4000000) === c0 && same9() === hd0) || JSON.stringify({ fresh: st(h), hend: st(byId('b-hend')), written: count9(4000000) - c0, loose: loose(), chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 160)) });
  });
for (const [lg, said, k] of [['en', 'The Hendricks, their new booking', 1380], ['de', 'Die Hendricks, die neue Buchung', 1400], ['fr', 'la nouvelle', 1420]])
  row(`r9b-1 screen ${lg}: the Hendricks' new booking typed (its card open), then a transfer from "HENDRICKS J" photographed, given the Henderson stay: "${said}" typed (the model: small talk): as LIVE, the booking written once confirmed, the 40,000 nowhere`, async R => {
    const c0 = count9(4000000), hd0 = same9();
    await say(`New booking: the Hendricks family at Sol, ${plus(k)} to ${plus(k + 14)}, direct, rent 92,000.`, P('create_booking', booking('Hendricks family', SOL, k, k + 14, 92000)));
    await R.answerAll();
    if (!R.mine().some(c => isBk(c, 'Hendricks family'))) return 'no booking card: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    await photo('transfer-hendricks.pdf', P('record_payment', { booking_id: 'b-hend', guest_name: 'HENDRICKS J', amount: 40000, date: plus(-2), method: 'transfer', payment_label: 'Balance' }, { summary: 'Received 40,000' }));
    if (!/Which stay/.test(lastSaid())) return 'not asked: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    await say(said, P('answer', {}, { reply: 'OK.' }));
    await R.confirmBooking('Hendricks family'); await R.settleAll();
    const h = at('Hendricks family', k);
    return (!!h && count9(4000000) === c0 && same9() === hd0) || JSON.stringify({ fresh: st(h), hend: st(byId('b-hend')), written: count9(4000000) - c0, loose: loose(), chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 160)) });
  });

// Item 4: the money split in his answer to "Is the 25,000 € rent, or the security deposit?" ("20,000 security deposit,
// 5,000 rent"): the question is replaced by two cards, the security deposit and the rent; nothing is written before each
// is confirmed. It went to the model, which filed the whole 25,000 as one record or lost the split.
for (const [lg, id, guest, said] of [['en', 'b-sp1', 'Abernathy family', '20,000 security deposit, 5,000 rent'], ['es', 'b-sp2', 'Okonkwo family', '20.000 de fianza y 5.000 de alquiler']])
  row(`r9b-4 screen ${lg}: "${said}" typed to "rent, or the security deposit?" (25,000): two cards; once each is confirmed, 20,000 held as the security deposit and 5,000 of rent on the stay`, async R => {
    await say(`The ${guest.split(' ')[0]}s sent 25,000 by transfer yesterday`, pay25(id, guest));
    if (!kindAsked()) return 'not asked: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    await say(said);                                    // nothing played: the model must not be called
    const cards = R.mine().filter(c => app.cardButton(c, /^Confirm/)).map(c => text(c).slice(0, 120)), early = !untouched(byId(id));
    await R.settleAll();
    const b = byId(id);
    const ok = cards.length === 2 && !early && b.deposit_received_cents === 2000000 && (b.payments || []).some(p => p.amount === 500000 && p.received) && !(b.payments || []).some(p => p.amount === 2500000 || p.amount === 2000000) && !loose().length;
    return ok || JSON.stringify({ cards, early, stay: st(b), loose: loose(), chips: chips(), last: lastSaid() });
  });

// Item 6: a photographed new booking with money printed on it. The money's question is answered ("Security deposit" or
// "Rent"), its card waits, and he corrects the booking: "The rent is 65,000, not 60,000". That made a second booking card
// (60,000 confirmed, the money tied to the card that was replaced). The correction replaces the open booking card, and the
// money stays tied to it: one stay at 65,000 with the money on it.
for (const [guest, k, kind, tapAns] of [['Ibarra family', 1500, 'security_deposit', 'Security deposit'], ['Jaramillo family', 1520, 'record_payment', 'Security deposit'], ['Kowalski family', 1540, 'record_payment', 'Rent']])
  row(`r9b-6 screen: a photographed new booking (${guest}, 60,000) with 25,000 read as ${kind}, "${tapAns}" tapped, then "The rent is 65,000, not 60,000": one booking card at 65,000, and the money on that stay`, async R => {
    const bf = booking(guest, SOL, k, k + 7, 60000, { deposit: 25000 });
    const money = kind === 'security_deposit' ? { kind, summary: 'Security deposit 25,000 received', fields: { guest_name: guest, deposit_step: 'received', amount: 25000, date: plus(-2), method: 'transfer' } } : { kind, summary: 'Received 25,000', fields: { guest_name: guest, amount: 25000, date: plus(-2), method: 'transfer', payment_label: 'Deposit' } };
    await photo('booking-' + k + '.pdf', P('create_booking', bf, { extra_proposals: [money] }));
    if (!kindAsked()) return 'not asked: ' + JSON.stringify({ chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 100)) });
    await tap(new RegExp('^' + tapAns + '$'));          // nothing played: decided in code
    await say('The rent is 65,000, not 60,000', P('create_booking', Object.assign({}, bf, { rent: 65000 }), { revises_draft: true }));
    const bks = R.mine().filter(c => isBk(c, guest) && app.cardButton(c, /^Confirm/)).map(c => text(c).slice(0, 90));
    const asked = chips();
    await R.confirmBooking(guest); await R.settleAll();
    const ss = stays(guest), b = ss[0];
    const moneyOn = !!b && (tapAns === 'Rent' ? (b.payments || []).some(p => p.amount === 2500000 && p.received) && b.deposit_received_cents == null : b.deposit_received_cents === 2500000);
    const ok = bks.length === 1 && /65000/.test(bks[0]) && ss.length === 1 && b.rent_cents === 6500000 && moneyOn && !loose().length;
    return ok || JSON.stringify({ bks, asked, stays: ss.map(st), loose: loose(), cards: R.mine().map(c => text(c).slice(0, 90)), last: lastSaid() });
  });

// Item 7 (k3-A2): the same statement page photographed twice while its first line is asked. Every question answered, and
// Confirm tapped on every card, again where the app asks to tap Confirm again: each line is written once (Klein 21,000,
// Rossi 59,000, Vogel 43,000 of no stay: 123,000). The newer photo's card of a line already saved from the earlier photo
// is a duplicate and is never written; it was written at the second tap (185,000 for a page of 125,000).
row('r9b-7 screen: one statement photographed twice, every card confirmed twice: each line written once, never twice', async R => {
  try {
    const pay = (f, sm) => ({ kind: 'record_payment', summary: sm, fields: f });
    const statement = () => P('record_payment', { guest_name: 'VOGEL KARIN', amount: 43000, date: plus(-2), method: 'transfer', payment_label: 'Balance', reference: 'MIETE IBIZA VOGEL' }, { reply: 'A statement with three transfers received.', extra_proposals: [
      pay({ booking_id: 'b-k', guest_name: 'KLEIN PETER', amount: 21000, date: plus(-1), method: 'transfer', payment_label: 'Balance', reference: 'SALDO KLEIN' }, 'Klein 21.000'),
      pay({ booking_id: 'b-r', guest_name: 'ROSSI MARIO', amount: 59000, date: plus(-1), method: 'transfer', payment_label: 'Balance', reference: 'SALDO ROSSI' }, 'Rossi 59.000')] });
    const lines = (id, c) => (byId(id).payments || []).filter(p => p.amount === c && p.received).length;
    const k0 = lines('b-k', 2100000), r0 = lines('b-r', 5900000);
    await photo('statement-blurry.pdf', statement());
    await photo('statement-sharp.pdf', statement());
    const answer = async () => { for (let i = 0; i < 10 && chips().length; i++) { const ch = chips(); if (/KLEIN/.test(lastSaid()) && ch.some(x => /^Klein family · /.test(x))) await tap(/^Klein family · /); else if (ch.includes('No stay')) await tap(/^No stay$/); else if (ch.includes('Rent')) await tap(/^Rent$/); else if (ch.includes('Sol')) await tap(/^Sol$/); else break; } };
    await answer();
    for (let pass = 0; pass < 3; pass++) { for (const c of R.mine()) { if (app.cardButton(c, /^Confirm/)) { await confirm(c); await app.sleep(150); } } await answer(); }
    const vogel = app.db.bookings.filter(b => b.source === 'income' && !b.deleted_at && /VOGEL/.test(b.guest_name || ''));
    const ok = lines('b-k', 2100000) === k0 + 1 && lines('b-r', 5900000) === r0 + 1 && vogel.length === 1 && vogel[0].rent_cents === 4300000;
    return ok || JSON.stringify({ klein: st(byId('b-k')), rossi: st(byId('b-r')), loose: loose(), cards: R.mine().map(c => text(c).slice(0, 80)), last: lastSaid() });
  } finally { dropLoose(); }
});

// Item 7, two lines alike on one page: the Kleins' bank caps one transfer, so the statement lists 12,500 twice with the
// same reference (two payments, both written), and Rossi's 33,000. The page photographed twice, every card confirmed
// again where asked: the Kleins' two lines are written once each (25,000, not 50,000), Rossi's once.
row('r9b-7 screen: a statement with two alike lines (one payer, one reference) photographed twice, every card confirmed twice: two lines written, not four', async R => {
  try {
    const pay = (f, sm) => ({ kind: 'record_payment', summary: sm, fields: f });
    const kl = () => pay({ booking_id: 'b-k', guest_name: 'KLEIN PETER', amount: 12500, date: plus(-3), method: 'transfer', payment_label: 'Balance', reference: 'MIETE KLEIN TEIL' }, 'Klein 12.500');
    const statement = () => P('record_payment', { booking_id: 'b-r', guest_name: 'ROSSI MARIO', amount: 33000, date: plus(-3), method: 'transfer', payment_label: 'Balance', reference: 'SALDO ROSSI 2' }, { reply: 'A statement with three transfers received.', extra_proposals: [kl(), kl()] });
    const lines = (id, c) => (byId(id).payments || []).filter(p => p.amount === c && p.received).length;
    const k0 = lines('b-k', 1250000), r0 = lines('b-r', 3300000);
    await photo('statement-k-blurry.pdf', statement());
    await photo('statement-k-sharp.pdf', statement());
    const answer = async () => { for (let i = 0; i < 10 && chips().length; i++) { const ch = chips(); if (/KLEIN/.test(lastSaid()) && ch.some(x => /^Klein family · /.test(x))) await tap(/^Klein family · /); else if (/ROSSI/.test(lastSaid()) && ch.some(x => /^Rossi family · /.test(x))) await tap(/^Rossi family · /); else if (ch.includes('Rent')) await tap(/^Rent$/); else break; } };
    await answer();
    for (let pass = 0; pass < 3; pass++) { for (const c of R.mine()) { if (app.cardButton(c, /^Confirm/)) { await confirm(c); await app.sleep(150); } } await answer(); }
    const ok = lines('b-k', 1250000) === k0 + 2 && lines('b-r', 3300000) === r0 + 1;
    return ok || JSON.stringify({ klein: st(byId('b-k')), rossi: st(byId('b-r')), loose: loose(), cards: R.mine().map(c => text(c).slice(0, 80)), last: lastSaid() });
  } finally { dropLoose(); }
});

// ---------------------------------------------------------------- round 9c (the check of round 9b)
// Item 3: two genuine transfers of the same amount, the same day, with the same reference printed (the guest pays in two
// parts), photographed separately. The first is confirmed and written; the second asks "Is this that payment, or another
// one?" and he taps "Another payment": Confirm writes it. Round 9b refused it at every Confirm ("Already saved from the
// earlier photo") and the second payment was lost (checkB/mine/i7.mjs rows 0-1). The reference printed alike is not on its
// own proof that it is the same page; the statement photographed twice (r9b-7) is still written once.
// (amounts of their own: the stay already holding the same amount that day asks "another payment?" at the first Confirm)
for (const [lg, n, ref] of [['en', 36000, 'VILLA SOL KLEIN'], ['es', 37000, 'ALQUILER VILLA SOL'], ['de', 38000, 'MIETE VILLA SOL']])
  row(`r9c-3 screen ${lg}: two transfers of ${n} from "KLEIN PETER" the same day, reference "${ref}", photographed apart: the first confirmed; the second asked "Is this that payment, or another one?", "Another payment" tapped: Confirm writes it (two lines)`, async R => {
    const pay = () => P('record_payment', { booking_id: 'b-k', guest_name: 'KLEIN PETER', amount: n, date: plus(-1), method: 'transfer', payment_label: 'Balance', reference: ref }, { reply: 'A transfer received.', summary: 'Received ' + n });
    const lines = () => (byId('b-k').payments || []).filter(p => p.amount === n * 100 && p.received).length;
    // ("KLEIN PETER" also fits the Peters family: he taps the Kleins at "Which stay?")
    const kleins = async () => { for (let i = 0; i < 3 && chips().some(x => /^Klein family · /.test(x)); i++) await tap(/^Klein family · /); };
    const k0 = lines();
    await photo('klein-transfer-1-' + lg + '.pdf', pay());
    await kleins();
    for (const c of R.mine()) if (app.cardButton(c, /^Confirm/)) await confirm(c);
    if (lines() !== k0 + 1) return 'the first not written: ' + JSON.stringify({ klein: st(byId('b-k')), chips: chips(), last: lastSaid() });
    await photo('klein-transfer-2-' + lg + '.pdf', pay());
    await kleins();
    if (!chips().includes('Another payment')) return 'not asked: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    script.push(pay()); await tap(/^Another payment$/);
    for (let pass = 0; pass < 3; pass++) for (const c of R.mine()) if (app.cardButton(c, /^Confirm/)) await confirm(c);
    return lines() === k0 + 2 || JSON.stringify({ klein: st(byId('b-k')), cards: R.mine().map(c => text(c).slice(0, 100)), last: lastSaid() });
  });
// Item 4 (the check of round 9a, minor 1): money whose stay is picked at Confirm, in All villas with no villa known, and
// he taps "No stay": Confirm tried to save income with no villa and the database showed its raw refusal. Now Confirm says
// to pick the villa on the card and writes nothing; once he sets the villa there, the income is written on that villa.
// (each row its own figure: money of no stay already written is asked about once, as a possible second photo)
const toastNow = () => (app.$('.toast') || {}).textContent || '';
for (const [lg, said, k, isPhoto, amt] of [
  ['en', 'Two new bookings, both direct: the Lopez family at Sol, rent 50,000, and the Becker family at Roca, rent 60,000. 18,000 came in.', 1700, false, 18000],
  ['es', 'Dos reservas nuevas, las dos directas: la familia Lopez en Sol, alquiler 50.000, y la familia Becker en Roca, alquiler 60.000. Llegaron 18.100.', 1740, false, 18100],
  ['de', null, 1780, true, 18200]])
  row(`r9c-4 screen ${lg} ${isPhoto ? 'photo' : 'typed'}: two new bookings (Sol, Roca) and ${amt} that names nobody, All villas: "No stay" tapped at Confirm, no villa known: "Pick a villa first", nothing written; the villa set on the card: the income on that villa`, async R => {
    try {
      const model = P('create_booking', booking(isPhoto ? 'Familie Lopez' : 'Lopez family', SOL, k, k + 7, 50000), { extra_proposals: [{ kind: 'create_booking', fields: booking(isPhoto ? 'Familie Becker' : 'Becker family', ROCA, k + 20, k + 27, 60000) }, pay9(null, amt, null, isPhoto ? { payment_label: 'Balance' } : {})] });
      if (isPhoto) await photo('zwei-buchungen-' + lg + '.pdf', model); else await say(said, model);
      await R.answerAll();
      for (const g of isPhoto ? ['Familie Lopez', 'Familie Becker'] : ['Lopez family', 'Becker family']) await R.confirmBooking(g);
      const mc = R.mine().find(c => !/^Booking/.test(text(c).trim()) && new RegExp(String(amt).slice(0, 2) + '[.,]?' + String(amt).slice(2)).test(text(c)) && app.cardButton(c, /^Confirm/));
      if (!mc) return 'no money card: ' + JSON.stringify({ chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 120)) });
      const of18 = () => app.db.bookings.filter(b => b.source === 'income' && !b.deleted_at && b.rent_cents === amt * 100);
      const n0 = of18().length;
      await confirm(mc);
      const ns = [...mc.querySelectorAll('.chips button.chip')].find(b => /^No stay$/.test((b.textContent || '').trim()));
      if (!ns) return 'no "No stay" on the card: ' + JSON.stringify({ toast: toastNow(), card: text(mc).slice(0, 300) });
      app.click(ns); await app.sleep(150);
      await confirm(mc);
      const t2 = toastNow(), none = of18().length === n0;
      if (!(none && /Pick a villa first/.test(t2))) return 'not asked for the villa: ' + JSON.stringify({ t2, none, income: of18().map(b => [b.guest_name, b.rent_cents, b.house_id]) });
      const vf = [...mc.querySelectorAll('.fld')].find(x => /^Villa$/.test(((x.querySelector('.k') || {}).textContent || '').trim()));
      if (!vf) return 'no Villa on the card: ' + JSON.stringify({ t2, none, card: text(mc).slice(0, 300) });
      app.click(vf); await app.sleep(120);
      const sol = [...mc.querySelectorAll('.chips button.chip')].find(x => /Sol/.test((x.textContent || '').trim()));
      if (!sol) return 'no villa to pick: ' + text(mc).slice(0, 300);
      app.click(sol); await app.sleep(150);
      await confirm(mc);
      await app.until(() => of18().length > n0, 'the income written').catch(() => {});
      const got = of18().filter(b => b.house_id === SOL);
      return (none && /Pick a villa first/.test(t2) && of18().length === n0 + 1 && got.length === n0 + 1 - of18().filter(b => b.house_id !== SOL).length && of18().every(b => !!b.house_id)) || JSON.stringify({ t2, none, income: of18().map(b => [b.guest_name, b.rent_cents, b.house_id]), toast: toastNow(), card: text(mc).slice(0, 200) });
    } finally { dropLoose(); }
  });

// ---------------------------------------------------------------- round 9d (the check of round 9c)
// Item 2: a card that matches money saved from an earlier photo is never refused for good. The Kleins' guest pays
// 4 x 30,000 on one day (a bank cap) from KLEIN PETER with one printed reference; his banking app shows two transfers per
// screenshot. He sends both screenshots before tapping Confirm on anything, then confirms every card: round 9c wrote the
// first two and refused the other two at every Confirm ("Already saved from the earlier photo"): 60,000 lost (fix14 check,
// mine/a3.mjs row 0). The two screenshots read exactly as one page photographed twice (a3 row 2), so code cannot tell
// them apart: now nothing is written and the card asks "Is this the same page as the earlier photo, or other transfers?"
// with two buttons. "Other transfers" writes it (and the next card of that photo is asked the same once more, as it too
// matches a saved line); "Same page" writes nothing and closes the card saying it was not added again. Real taps, in the
// app's languages (the app's language set for the row).
const W9D = { en: { same: 'Same page', other: 'Other transfers', q: /Is this the same page as the earlier photo, or other transfers\?/, closed: /Already saved from the earlier photo: KLEIN PETER.*It is not added again\./ },
  fr: { same: 'Même page', other: 'D’autres virements', q: /Est-ce la même page que la photo précédente, ou d’autres virements \?/, closed: /Déjà enregistré depuis la photo précédente : KLEIN PETER.*Ce n’est pas ajouté une deuxième fois\./ },
  es: { same: 'La misma página', other: 'Otras transferencias', q: /¿Es la misma página que la foto anterior, u otras transferencias\?/, closed: /Ya guardado desde la foto anterior: KLEIN PETER.*No se añade otra vez\./ } };
const inLang9d = async (lg, fn) => { const was = app.win.localStorage.getItem('casa.lang'); app.win.localStorage.setItem('casa.lang', lg); try { return await fn(); } finally { app.win.localStorage.setItem('casa.lang', was || 'en'); } };
const exact9d = s => new RegExp('^' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$');
const kl9d = (n, more) => Object.assign({ booking_id: 'b-k', guest_name: 'KLEIN PETER', amount: n, date: plus(-1), method: 'transfer', payment_label: 'Balance', reference: 'VILLA SOL KLEIN' }, more || {});
const shot9d = (a, b) => P('record_payment', a, { reply: 'Two transfers received.', summary: 'Received ' + a.amount, extra_proposals: [{ kind: 'record_payment', summary: 'Received ' + b.amount, fields: b }] });
// ("KLEIN PETER" also fits the Peters family: he taps the Kleins at "Which stay?")
const kleins9d = async () => { for (let i = 0; i < 4 && chips().some(x => /^Klein family · /.test(x)); i++) await tap(/^Klein family · /); };
const linesOf9d = (id, n) => (byId(id).payments || []).filter(p => p.amount === n * 100 && p.received).length;
for (const [lg, n] of [['en', 30100], ['fr', 30200], ['es', 30300]])
  row(`r9d-2 screen ${lg}: four transfers of ${n} from "KLEIN PETER" the same day, one reference, two per screenshot, both screenshots sent before any Confirm: Confirm on the second screenshot's cards writes nothing and asks "${W9D[lg].same}" / "${W9D[lg].other}"; "${W9D[lg].other}" on each: all four written`, async R => inLang9d(lg, async () => {
    const k0 = linesOf9d('b-k', n);
    await photo('klein-screenshot-1-' + lg + '.png', shot9d(kl9d(n), kl9d(n))); await kleins9d();
    await photo('klein-screenshot-2-' + lg + '.png', shot9d(kl9d(n), kl9d(n))); await kleins9d();
    for (let pass = 0; pass < 2; pass++) for (const c of R.mine()) if (app.cardButton(c, /^Confirm/)) await confirm(c);
    const asking = () => R.mine().filter(c => app.cardButton(c, exact9d(W9D[lg].other)));
    const ask0 = asking();
    if (!(linesOf9d('b-k', n) === k0 + 2 && ask0.length === 2 && ask0.every(c => W9D[lg].q.test(text(c)) && app.cardButton(c, exact9d(W9D[lg].same)) && !app.cardButton(c, /^Confirm/))))
      return 'not asked: ' + JSON.stringify({ lines: linesOf9d('b-k', n) - k0, cards: R.mine().map(c => text(c).slice(-160)), last: lastSaid() });
    if (app.bubbles().some(b => /Already saved from the earlier photo|Déjà enregistré|Ya guardado/.test(b))) return 'refused: ' + lastSaid();
    for (const c of ask0) { app.click(app.cardButton(c, exact9d(W9D[lg].other))); await app.until(() => !app.cardButton(c, exact9d(W9D[lg].other)), 'the answer taken').catch(() => {}); await app.sleep(300); }
    return (linesOf9d('b-k', n) === k0 + 4 && !asking().length) || JSON.stringify({ lines: linesOf9d('b-k', n) - k0, klein: st(byId('b-k')), cards: R.mine().map(c => text(c).slice(-160)), last: lastSaid() });
  }));
// ...the true duplicate (k3-A2): one page of two transfers (Klein, Rossi) photographed twice before any Confirm. Confirm
// on the second photo's cards asks; "Same page" on each writes nothing and closes the card, saying it was not added
// again: one line each, as round 9c wrote (LIVE wrote two each).
for (const [lg, n, r] of [['en', 21100, 31100], ['fr', 21200, 31200], ['es', 21300, 31300]])
  row(`r9d-2 screen ${lg}: one page of two transfers (Klein ${n}, Rossi ${r}) photographed twice before any Confirm: Confirm on the second photo's cards asks; "${W9D[lg].same}" on each: nothing more written, each card closed saying it was not added again`, async R => inLang9d(lg, async () => {
    const ro = more => Object.assign({ booking_id: 'b-r', guest_name: 'ROSSI MARIO', amount: r, date: plus(-1), method: 'transfer', payment_label: 'Balance', reference: 'SALDO ROSSI' }, more || {});
    const k0 = linesOf9d('b-k', n), r0 = linesOf9d('b-r', r);
    await photo('page-' + lg + '.png', shot9d(kl9d(n), ro())); await kleins9d();
    await photo('page-again-' + lg + '.png', shot9d(kl9d(n), ro())); await kleins9d();
    for (let pass = 0; pass < 2; pass++) for (const c of R.mine()) if (app.cardButton(c, /^Confirm/)) await confirm(c);
    const ask0 = R.mine().filter(c => app.cardButton(c, exact9d(W9D[lg].same)));
    if (!(linesOf9d('b-k', n) === k0 + 1 && linesOf9d('b-r', r) === r0 + 1 && ask0.length === 2 && ask0.every(c => W9D[lg].q.test(text(c)))))
      return 'not asked: ' + JSON.stringify({ klein: linesOf9d('b-k', n) - k0, rossi: linesOf9d('b-r', r) - r0, cards: R.mine().map(c => text(c).slice(-160)) });
    const said0 = app.bubbles().length;
    for (const c of ask0) { app.click(app.cardButton(c, exact9d(W9D[lg].same))); await app.sleep(300); }
    const closed = app.bubbles().slice(said0 - 2).filter(b => W9D[lg].closed.test(b) || /ROSSI MARIO/.test(b) && /photo|foto/.test(b));
    const left = R.mine().filter(c => app.cardButton(c, /^Confirm/) || app.cardButton(c, exact9d(W9D[lg].same)));
    return (linesOf9d('b-k', n) === k0 + 1 && linesOf9d('b-r', r) === r0 + 1 && closed.length >= 2 && !left.length) || JSON.stringify({ klein: linesOf9d('b-k', n) - k0, rossi: linesOf9d('b-r', r) - r0, closed, bubbles: app.bubbles().slice(-4), left: left.map(c => text(c).slice(0, 80)) });
  }));

// ---------------------------------------------------------------- round 9h (the check of round 9g)
// Item 1: a family whose surname is a word of money pays ("Bond paid 50,000"), and the model gives the payer but no stay.
// Every card confirmed: the money is written on that family's stay, as LIVE writes it. Round 9c put each word of money
// out of reach of the stay resolver: the card said "Recorded as income for the villa" and Confirm wrote villa income
// (check of round 9g, blocking 1; checkB s1 rows 0,2,4,5,6,8,12,13,14).
const held9h = (id, c) => (byId(id).payments || []).filter(p => p.amount === c && p.received).length;
// the stays of these rows (families whose surname is a word of money or an ordinary word) come into the records only
// here, so the rows before them see the records they were written for
let added9h = false;
const with9h = async () => {
  if (added9h) return; added9h = true;
  for (const [id, g, h, a] of [['b-bond', 'James Bond', SOL, 2000], ['b-saldo', 'Saldo family', ROCA, 2000], ['b-caut', 'Caution family', HOUSE, 2000], ['b-rest', 'Rest family', SOL, 2020], ['b-borg', 'Borg family', ROCA, 2020],
    ['b-young', 'Young family', HOUSE, 2020], ['b-winter', 'Winter family', SOL, 2040], ['b-sommer', 'Familie Sommer', ROCA, 2040], ['b-koch', 'Familie Koch', HOUSE, 2040], ['b-petit', 'Famille Petit', SOL, 2060],
    ['b-semana', 'Familia Semana', ROCA, 2060], ['b-zomer', 'Familie Zomer', HOUSE, 2060]]) app.db.bookings.push(stay(id, g, h, a, a + 14));
  const { site } = await import('./helpers/site.mjs');
  (await site('db.js')).requestReload();
  await app.sleep(800);
};
for (const [lg, fam, id, said, payer, n] of [['en', 'James Bond', 'b-bond', 'Bond paid 50,000', 'Bond', 50000], ['en', 'James Bond', 'b-bond', 'The Bonds paid their balance, 50,100', 'Bond', 50100],
  ['es', 'Saldo family', 'b-saldo', 'Saldo ha pagado 50.000', 'Saldo', 50000], ['fr', 'Caution family', 'b-caut', 'Caution a payé 50 000', 'Caution', 50000],
  ['de', 'Rest family', 'b-rest', 'Rest hat 50.000 bezahlt', 'Rest', 50000], ['nl', 'Borg family', 'b-borg', 'Borg heeft 50.000 betaald', 'Borg', 50000]])
  row(`r9h-1 screen ${lg}: "${said}", the model gives the payer "${payer}" and no stay; every card confirmed: the ${n} written on the ${fam} stay (as LIVE), never as villa income`, async R => {
    await with9h();
    try {
      const h0 = held9h(id, n * 100), s0 = st(byId('b-s'));
      await say(said, P('record_payment', { guest_name: payer, amount: n, date: plus(-1), method: 'transfer', payment_label: 'Balance' }));
      await R.settleAll();
      const income = loose().filter(x => x[1] === n * 100);
      const ok = held9h(id, n * 100) === h0 + 1 && !income.length && JSON.stringify(st(byId('b-s'))) === JSON.stringify(s0);
      return ok || JSON.stringify({ theirs: st(byId(id)), income, smith: st(byId('b-s')), chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 160)) });
    } finally { dropLoose(); }
  });
// Item 2: a photographed transfer from NAGY ZOLTAN (no guest of that name) asks "Which stay?". While it is open he types
// money of another figure whose words carry an ordinary word that is another guest's surname (young, winter, Sommer,
// Koch, petit, semana, zomer) or name the Joneses, and the model files it on the Smiths' stay. He confirms every card:
// the new money is written on the Smiths' stay (as LIVE), the namesake's stay untouched. Round 9b dropped the model's
// stay and guessed the namesake's from his words (check of round 9g, blocking 2; checkB s4 rows 0-6, 8, 9). (Round 9i:
// round 9b item 1 is held back, so NAGY's "Which stay?" is not kept after it and NAGY's money is not written, as on LIVE.)
const fig9h = (lg, n) => n.toLocaleString('en').replace(/,/g, lg === 'en' ? ',' : lg === 'fr' ? ' ' : '.');
for (const [lg, fam, id, said, n, nagy, named] of [['en', 'Young family', 'b-young', 'The young couple paid {n}', 30100, 50100, false], ['en', 'Young family', 'b-young', 'The young couple paid {n}', 30200, 50200, true],
  ['en', 'Winter family', 'b-winter', 'The winter rent came in, {n}', 30300, 50300, false], ['en', 'Young family', 'b-young', 'The young couple paid their {n} security deposit', 25000, 50400, false],
  ['en', 'Jones family', 'b-j', 'The Joneses paid {n} too', 30500, 50500, false], ['de', 'Familie Sommer', 'b-sommer', 'Die Miete für den Sommer ist da, {n}', 30600, 50600, false],
  ['de', 'Familie Koch', 'b-koch', 'Der Koch hat {n} gebracht', 30700, 50700, true], ['fr', 'Famille Petit', 'b-petit', 'Le petit solde de {n} est arrivé', 30800, 50800, false],
  ['es', 'Familia Semana', 'b-semana', 'Esta semana llegaron {n} del alquiler', 30900, 50900, false], ['nl', 'Familie Zomer', 'b-zomer', 'De huur voor de zomer is binnen, {n}', 31000, 51000, false]])
  row(`r9h-2 screen ${lg}: a photographed transfer of ${nagy} from "NAGY ZOLTAN" asks "Which stay?"; he types "${said.replace('{n}', fig9h(lg, n))}" and the model files it on the Smiths' stay${named ? ' (their name given)' : ''}; every card confirmed: as LIVE, the ${n} on the Smiths' stay, the ${fam} stay untouched, NAGY's ${nagy} not written`, async R => {
    await with9h();
    const dep = n === 25000;
    const s0 = st(byId('b-s')), x0 = st(byId(id)), sl0 = held9h('b-s', n * 100), g0 = count9(nagy * 100);
    await photo('nagy-' + nagy + '.pdf', P('record_payment', { guest_name: 'NAGY ZOLTAN', amount: nagy, date: plus(-1), method: 'transfer', payment_label: 'Balance', reference: 'TRANSFER' }, { summary: 'Received ' + nagy }));
    if (!(chips().includes('No stay') && /Which stay/.test(lastSaid()))) return 'not asked which stay: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    const f = Object.assign({ booking_id: 'b-s', amount: n, date: plus(-1), method: 'transfer' }, named ? { guest_name: 'Smith family' } : {});
    await say(said.replace('{n}', fig9h(lg, n)), dep ? P('security_deposit', Object.assign(f, { deposit_step: 'received' })) : P('record_payment', Object.assign(f, { payment_label: 'Balance' })));
    for (let pass = 0; pass < 4; pass++) { await R.answerAll(); await R.confirmMoney(); }
    const s1 = byId('b-s');
    const smithOk = dep ? s1.deposit_received_cents === 2500000 && s0.held == null : held9h('b-s', n * 100) === sl0 + 1;
    const ok = smithOk && JSON.stringify(st(byId(id))) === JSON.stringify(x0) && count9(nagy * 100) === g0 && !loose().length;
    return ok || JSON.stringify({ smith: st(s1), theirs: st(byId(id)), nagy: count9(nagy * 100) - g0, loose: loose(), chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 160)) });
  });

// ---------------------------------------------------------------- round 9i (the check of round 9h)
// Round 9b item 1 is held back (r9b-1 above): a typed message while a photographed payment's "Which stay?" is open goes as
// on LIVE. Guards for the three cases where round 9b wrote money wrong or lost it and LIVE writes it right (check of round
// 9h, checkB s6 rows 30, 40, 43, 54-63). Every card confirmed; each figure written once, where LIVE writes it.
// (a) "The Rossis paid 20,000 and that one is the young couple's": the model files the Rossis' 20,000 and the photo's
// figure on the Smiths' stay (a record beside it). Round 9b wrote the photo's figure twice on the Smiths' stay.
const exps9i = c => (app.db.expenses || []).filter(e => !e.deleted_at && e.gross_cents === c).length;
const nagy9i = (n, more) => P('record_payment', Object.assign({ guest_name: 'NAGY ZOLTAN', amount: n, date: plus(-1), method: 'transfer', payment_label: 'Balance', reference: 'TRANSFER' }, more || {}), { summary: 'Received ' + n });
const pay9i = (id, n) => ({ kind: 'record_payment', summary: '', fields: { booking_id: id, amount: n, method: 'transfer', payment_label: 'Balance', date: plus(-1) } });
for (const [lg, said, nagy, r] of [['en', "The Rossis paid {r} and that one is the young couple's", 52100, 20100], ['fr', "Les Rossi ont payé {r}, et celui-là c'est le jeune couple", 52200, 20200], ['es', 'Los Rossi pagaron {r}, y esa es de la otra familia', 52300, 20300]])
  row(`r9i-1 screen ${lg} (a): a photographed transfer of ${nagy} from "NAGY ZOLTAN" asks "Which stay?"; "${said.replace('{r}', fig9h(lg, r))}", the model files ${r} on the Rossis' stay and ${nagy} on the Smiths' beside it; every card confirmed: as LIVE, ${nagy} once on the Smiths' stay and ${r} once on the Rossis'`, async R => inLang9d(lg, async () => {
    await with9h();
    const s0 = held9h('b-s', nagy * 100), r0 = held9h('b-r', r * 100);
    await photo('nagy-' + nagy + '.pdf', nagy9i(nagy));
    if (chips().length < 2) return 'not asked which stay: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    const m = P('record_payment', pay9i('b-r', r).fields, { extra_proposals: [pay9i('b-s', nagy)] });
    await say(said.replace('{r}', fig9h(lg, r)), m);
    for (let pass = 0; pass < 4; pass++) { await R.answerAll(); await R.confirmMoney(); }
    const ok = held9h('b-s', nagy * 100) === s0 + 1 && held9h('b-r', r * 100) === r0 + 1 && count9(nagy * 100) === s0 + 1 && count9(r * 100) === r0 + 1 && !loose().length;
    return ok || JSON.stringify({ smith: st(byId('b-s')), rossi: st(byId('b-r')), loose: loose(), chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 160)) });
  }));
// (b) "That one is the young couple's. I also paid the gardener 500": the photo's figure on the Smiths' stay and an
// expense beside it. Round 9b asked the photo's question again and the expense was lost.
for (const [lg, said, nagy, e] of [['en', "That one is the young couple's. I also paid the gardener {e}", 52400, 510], ['es', 'Esa es de la pareja joven. También pagué al jardinero {e}', 52500, 520], ['fr', "Celui-là c'est le jeune couple. J'ai aussi payé le jardinier {e}", 52600, 530]])
  row(`r9i-1 screen ${lg} (b): a photographed transfer of ${nagy} from "NAGY ZOLTAN" asks "Which stay?"; "${said.replace('{e}', e)}", the model files ${nagy} on the Smiths' stay and an expense of ${e}; every card confirmed: as LIVE, ${nagy} once on the Smiths' stay and the expense once`, async R => inLang9d(lg, async () => {
    await with9h();
    const s0 = held9h('b-s', nagy * 100), e0 = exps9i(e * 100);
    await photo('nagy-' + nagy + '.pdf', nagy9i(nagy));
    if (chips().length < 2) return 'not asked which stay: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    const m = P('record_payment', pay9i('b-s', nagy).fields, { extra_proposals: [{ kind: 'create_expense', summary: '', fields: { amount: e, vendor: 'Jardines Ibiza', category: 'garden', method: 'card', date: plus(-1), house_id: HOUSE } }] });
    await say(said.replace('{e}', e), m);
    for (let pass = 0; pass < 4; pass++) { await R.answerAll(); await R.confirmMoney(); }
    const ok = held9h('b-s', nagy * 100) === s0 + 1 && count9(nagy * 100) === s0 + 1 && exps9i(e * 100) === e0 + 1 && !loose().length;
    return ok || JSON.stringify({ smith: st(byId('b-s')), expenses: exps9i(e * 100) - e0, loose: loose(), chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 160)) });
  }));
// (c) "That's the Joneses' security deposit": a photographed 25,000 asks "Which stay?"; the model reads the security
// deposit of that family's stay. Round 9b asked again and Confirm wrote 25,000 of rent. (Each row a family of its own, so
// no stay holds a security deposit already; the French words are "dépôt de garantie", since a Caution family is in these
// records.)
let added9i = false;
const with9i = async () => {
  if (added9i) return; added9i = true;
  for (const [id, g, h] of [['b-9i-ort', 'Ortega family', SOL], ['b-9i-lam', 'Famille Lambert', ROCA], ['b-9i-zub', 'Familia Zubiri', HOUSE]]) app.db.bookings.push(stay(id, g, h, 2100, 2114));
  const { site } = await import('./helpers/site.mjs');
  (await site('db.js')).requestReload();
  await app.sleep(800);
};
for (const [lg, said, id] of [['en', "That's the Ortegas' security deposit", 'b-9i-ort'], ['fr', "C'est le dépôt de garantie des Lambert", 'b-9i-lam'], ['es', 'Es la fianza de los Zubiri', 'b-9i-zub']])
  row(`r9i-1 screen ${lg} (c): a photographed transfer of 25,000 from "NAGY ZOLTAN" asks "Which stay?"; "${said}", the model reads that family's security deposit of 25,000; every card confirmed: as LIVE, the security deposit held on that stay, no rent written`, async R => inLang9d(lg, async () => {
    await with9h(); await with9i();
    const r0 = count9(2500000);
    await photo('nagy-dep-' + lg + '.pdf', nagy9i(25000));
    if (chips().length < 2) return 'not asked which stay: ' + JSON.stringify({ chips: chips(), last: lastSaid() });
    await say(said, P('security_deposit', { booking_id: id, deposit_step: 'received', amount: 25000, method: 'transfer', date: plus(-1) }));
    for (let pass = 0; pass < 4; pass++) { await R.answerAll(); await R.confirmMoney(); }
    const b = byId(id);
    const ok = b.deposit_received_cents === 2500000 && !(b.payments || []).some(p => p.received) && count9(2500000) === r0 && !loose().length;
    return ok || JSON.stringify({ theirs: st(b), rent: count9(2500000) - r0, loose: loose(), chips: chips(), last: lastSaid(), cards: R.mine().map(c => text(c).slice(0, 160)) });
  }));
