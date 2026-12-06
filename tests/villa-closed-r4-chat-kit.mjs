// Kit of tests/villa-closed-r4-chat.test.mjs and tests/villa-closed-r5-chat.test.mjs: one conversation on the real chat
// screen with the real Worker /ai/intake, only the model played. The screen boots once per process, so each conversation runs in its own process:
//   node tests/villa-closed-r4-chat-kit.mjs <conversation>
// and prints what was seen as one line "RESULT {...}" (the test reads it and checks it).
import { fakeNet, call, toolReply, settle } from './helpers/worker.mjs';
import { bootApp, WS } from './helpers/app.mjs';

const VELL = '00000000-0000-4000-8000-0000000000c1', NOU = '00000000-0000-4000-8000-0000000000c2', JON = '00000000-0000-4000-8000-0000000000c3';
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const D7 = { deposit_received_on: null, deposit_received_cents: null, deposit_method: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deposit_kept_note: null };
const stay = (id, guest, house, a, d) => Object.assign({ id, workspace_id: WS, house_id: house, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: a, departure: d, rent_cents: 5000000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], notes: null, deleted_at: null, source: 'manual', source_channel: 'direct', guest_count: 6, check_in_time: null, check_out_time: null, guest_id: null }, D7);
const P = (kind, fields, extra) => Object.assign({ kind, reply: '', summary: kind, done: true, confidence: 0.95, fields, field_sources: [], unresolved: [] }, extra || {});
const exp = (house, more) => P('create_expense', Object.assign({ house_id: house, amount: 300, vendor: 'Gardener', category: 'garden', method: 'transfer', date: T }, more || {}));
const PAIRS = { vell: [['Can Vell', 'Vell'], ['Can Vell Nou', 'Nou']], santa: [['Finca Santa Gertrudis', 'Gertrudis'], ['Villa Santa Eulalia', 'Eulalia']] };
// the villas in what is written: the closed one, the second one (Can Vell Nou / Villa Santa Eulalia), Jondal
const name = id => id === VELL ? 'closed' : id === NOU ? 'open2' : id === JON ? 'Jondal' : String(id);

async function boot(o) {
  const names = PAIRS[o.pair || 'vell'], script = [];
  const app = await bootApp(Object.assign({ tab: 'chat', tables: {
    houses: [{ id: VELL, workspace_id: WS, name: names[0][0], short_name: names[0][1], accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null, closed_at: '2026-12-04T10:00:00Z' },
      { id: NOU, workspace_id: WS, name: names[1][0], short_name: names[1][1], accent: '#7A4E2D', sort_order: 1, notes: null, photo_path: null, closed_at: null },
      { id: JON, workspace_id: WS, name: 'Villa Cala Jondal', short_name: 'Jondal', accent: '#9E4A63', sort_order: 2, notes: null, photo_path: null, closed_at: null }],
    bookings: [stay('v6', 'Petrov family', VELL, plus(-7), plus(-2)), stay('j1', 'Jones family', JON, plus(20), plus(30))] },
  intake: async b => {
    const siteFetch = globalThis.fetch;
    const net = fakeNet({ model: mb => { const nm = mb && mb.tools && mb.tools[0] && mb.tools[0].name; if (nm !== 'file_record') return toolReply({ candidates: [], digest: '', open_threads: [] }); const n = script.shift(); if (!n) throw new Error('nothing played'); return toolReply(n); } });
    const workerFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => { const url = typeof input === 'string' ? input : input.url; return /^https:\/\/(sb\.test|api\.anthropic\.com|generativelanguage)/.test(url) ? workerFetch(input, init) : siteFetch(input, init); };
    try { const r = await call('/ai/intake', b); await settle(); return r.status === 200 ? r.json : { __status: r.status, body: r.json }; } finally { net.restore(); globalThis.fetch = siteFetch; }
  } }, o.boot || {}));
  const text = c => (c ? c.textContent : '').replace(/\s+/g, ' ').trim();
  const x = {
    app,
    chips: () => app.$$('.chips button.chip').map(b => (b.textContent || '').trim()).filter(s => s !== 'Type it'),
    said: () => app.bubbles().slice(-1)[0] || '',
    cards: () => app.cards().map(text).filter(s => /Confirm/.test(s)),
    exps: () => app.db.expenses.map(e => [e.vendor, e.gross_cents, name(e.house_id)]).sort(),
    books: () => app.db.bookings.filter(b => !['v6', 'j1'].includes(b.id)).map(b => [b.guest_name, b.rent_cents, name(b.house_id)]),
    async say(words, ...models) { script.push(...models); const n = app.log.intake.length; await app.send(words); await app.until(() => app.log.intake.length > n, 'reach the Worker'); await app.idle(); await app.sleep(80); },
    async tap(label) { const b = await app.until(() => app.$$('.chips button.chip').find(c => (c.textContent || '').trim() === label), 'the button ' + label); const n = app.log.intake.length; app.click(b); await app.until(() => app.log.intake.length > n, 'the answer to reach the Worker'); await app.idle(); await app.sleep(80); },
    async confirmAll() { for (let i = 0; i < 4; i++) { const c = app.cards().find(k => app.cardButton(k, /^Confirm/)); if (!c) break; app.click(app.cardButton(c, /^Confirm/)); await app.sleep(400); } },
    seen: () => ({ said: x.said(), chips: x.chips(), cards: x.cards() })
  };
  return x;
}
const bkP = (house, more) => P('create_booking', Object.assign({ house_id: house, guest_name: 'Webers', arrival: '2027-07-10', departure: '2027-07-17', rent: 60000, agency_id: 'direct', source_channel: 'direct' }, more || {}));
// a villa named in the environment: VELL (the closed one), NOU, JON, or none
const pick = s => s === 'VELL' ? VELL : s === 'NOU' ? NOU : s === 'JON' ? JON : null;
const two = (h1, v1, h2, v2) => P('create_expense', { house_id: h1, amount: v1 === 'Gardener' ? 300 : 200, vendor: v1, category: v1 === 'Gardener' ? 'garden' : 'pool', method: 'transfer', date: T }, { extra_proposals: [P('create_expense', { house_id: h2, amount: v2 === 'Gardener' ? 300 : 200, vendor: v2, category: v2 === 'Gardener' ? 'garden' : 'pool', method: 'transfer', date: T })] });

const SC = {
  // "Paid the Can Vell gardener 300 and the Jondal pool man 200": main record the gardener (closed villa), beside it the
  // pool man (Jondal); then the other way round. Each record is asked (round 5): the first tap answers the first record,
  // the second tap the second.
  async twoGardenerFirst(out) {
    const x = await boot({});
    await x.say('Paid the Can Vell gardener 300 and the Jondal pool man 200, both by transfer today', two(VELL, 'Gardener', JON, 'Pool man'));
    out.first = x.seen(); await x.tap('Nou'); out.afterTap = x.seen(); await x.tap('Jondal'); out.afterTap2 = x.seen(); await x.confirmAll(); out.exps = x.exps();
  },
  async twoPoolFirst(out) {
    const x = await boot({});
    await x.say('Paid the Jondal pool man 200 and the Can Vell gardener 300, both by transfer today', two(JON, 'Pool man', VELL, 'Gardener'));
    out.first = x.seen(); await x.tap('Jondal'); out.afterTap = x.seen(); await x.tap('Nou'); out.afterTap2 = x.seen(); await x.confirmAll(); out.exps = x.exps();
  },
  // a single record he said was for the closed villa, an open villa named in passing; W: his words, PAIR: the names
  async passing(out) {
    const x = await boot({ pair: process.env.PAIR || 'vell' });
    await x.say(process.env.W, exp(VELL));
    out.first = x.seen(); await x.confirmAll(); out.exps = x.exps();
  },
  async booking(out) {
    const x = await boot({});
    await x.say('Book the Webers at Can Vell 10 to 17 July 2027 for 60000 direct, the same family who stayed at Jondal last year', P('create_booking', { house_id: VELL, guest_name: 'Webers', arrival: '2027-07-10', departure: '2027-07-17', rent: 60000, agency_id: 'direct', source_channel: 'direct' }));
    out.first = x.seen(); await x.tap('Nou'); await x.confirmAll(); out.books = x.books();
  },
  // in Jondal's own chat
  async jondalChat(out) {
    const x = await boot({ boot: { house: JON } });
    await x.say(process.env.W, exp(JON));
    out.first = x.seen(); await x.confirmAll(); out.exps = x.exps();
  },
  // round 5: one record; W his words; H the model's villa (VELL, JON, NOU or none)
  async one(out) {
    const x = await boot({ pair: process.env.PAIR || 'vell' });
    await x.say(process.env.W, exp(pick(process.env.H)));
    out.first = x.seen(); await x.confirmAll(); out.exps = x.exps();
  },
  async oneBooking(out) {
    const x = await boot({});
    await x.say(process.env.W, bkP(pick(process.env.H)));
    out.first = x.seen(); await x.confirmAll(); out.books = x.books();
  },
  // two records of 300, the main one in H1 and the one beside it in H2 ("... for Jondal and the same for Can Vell")
  async twoSame(out) {
    const x = await boot({});
    await x.say(process.env.W, P('create_expense', { house_id: pick(process.env.H1), amount: 300, vendor: 'Gardener', category: 'garden', method: 'transfer', date: T }, { extra_proposals: [P('create_expense', { house_id: pick(process.env.H2), amount: 300, vendor: 'Gardener', category: 'garden', method: 'transfer', date: T })] }));
    out.first = x.seen();
    // TAPS: the villas he then taps, one per record ("Jondal,Nou")
    out.taps = []; for (const t of (process.env.TAPS || '').split(',').filter(Boolean)) { await x.tap(t); out.taps.push(x.seen()); }
    await x.confirmAll(); out.exps = x.exps();
  },
  // asked, then his typed answer A (the model, if asked, reads H)
  async answer(out) {
    const x = await boot({});
    await x.say('Paid the Can Vell gardener 300 by transfer today', exp(VELL));
    out.first = x.seen();
    await x.say(process.env.A, exp(pick(process.env.H)));
    out.second = x.seen(); await x.confirmAll(); out.exps = x.exps();
  }
};

const out = {};
try { await SC[process.argv[2]](out); } catch (e) { out.error = String(e && e.stack || e).slice(0, 1500); }
process.stdout.write('\nRESULT ' + JSON.stringify(out) + '\n');
process.exit(0);
