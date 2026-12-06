// Kit of tests/villa-closed-r6-chat.test.mjs and tests/villa-closed-r7-chat.test.mjs: one conversation on the real chat screen with the real Worker /ai/intake,
// only the model played. The screen boots once per process, so each conversation runs in its own process:
//   node tests/villa-closed-r6-chat-kit.mjs '<steps as JSON>'
// Steps: { say, models: [what the model returns, one per call] }, { tap: a button's label }, { confirm: 1 }. In a model's
// fields the villas are VELL (Can Vell, closed), NOU (Can Vell Nou) and JON (Villa Cala Jondal); TODAY is today.
// It prints what was seen after each step and what was written, as one line "RESULT {...}" (the test reads it).
import { fakeNet, call, toolReply, settle } from './helpers/worker.mjs';
import { bootApp, WS } from './helpers/app.mjs';

const VELL = '00000000-0000-4000-8000-0000000000c1', NOU = '00000000-0000-4000-8000-0000000000c2', JON = '00000000-0000-4000-8000-0000000000c3';
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const D7 = { deposit_received_on: null, deposit_received_cents: null, deposit_method: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deposit_kept_note: null };
const stay = (id, guest, house, a, d) => Object.assign({ id, workspace_id: WS, house_id: house, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: a, departure: d, rent_cents: 5000000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], notes: null, deleted_at: null, source: 'manual', source_channel: 'direct', guest_count: 6, check_in_time: null, check_out_time: null, guest_id: null }, D7);
// the villas in what is written
const name = id => id === VELL ? 'closed' : id === NOU ? 'Nou' : id === JON ? 'Jondal' : String(id);
const mapH = v => v === 'VELL' ? VELL : v === 'NOU' ? NOU : v === 'JON' ? JON : v;
const deepMap = o => Array.isArray(o) ? o.map(deepMap) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === 'house_id' ? mapH(v) : deepMap(v)])) : (o === 'TODAY' ? T : o);

const out = {};
try {
  const steps = JSON.parse(process.argv[2]), script = [];
  const app = await bootApp({ tab: 'chat', tables: {
    houses: [{ id: VELL, workspace_id: WS, name: 'Can Vell', short_name: 'Vell', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null, closed_at: '2026-12-04T10:00:00Z' },
      { id: NOU, workspace_id: WS, name: 'Can Vell Nou', short_name: 'Nou', accent: '#7A4E2D', sort_order: 1, notes: null, photo_path: null, closed_at: null },
      { id: JON, workspace_id: WS, name: 'Villa Cala Jondal', short_name: 'Jondal', accent: '#9E4A63', sort_order: 2, notes: null, photo_path: null, closed_at: null }],
    bookings: [stay('v6', 'Petrov family', VELL, plus(-7), plus(-2)), stay('j1', 'Jones family', JON, plus(20), plus(30))] },
  intake: async b => {
    const siteFetch = globalThis.fetch;
    const net = fakeNet({ model: mb => { const nm = mb && mb.tools && mb.tools[0] && mb.tools[0].name; if (nm !== 'file_record') return toolReply({ candidates: [], digest: '', open_threads: [] }); const n = script.shift(); if (!n) throw new Error('nothing played'); return toolReply(n); } });
    const workerFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => { const url = typeof input === 'string' ? input : input.url; return /^https:\/\/(sb\.test|api\.anthropic\.com|generativelanguage)/.test(url) ? workerFetch(input, init) : siteFetch(input, init); };
    try { const r = await call('/ai/intake', b); await settle(); return r.status === 200 ? r.json : { __status: r.status, body: r.json }; } finally { net.restore(); globalThis.fetch = siteFetch; }
  } });
  const text = c => (c ? c.textContent : '').replace(/\s+/g, ' ').trim();
  const seen = () => ({ said: app.bubbles().slice(-1)[0] || '', chips: app.$$('.chips button.chip').map(b => (b.textContent || '').trim()).filter(s => s !== 'Type it'), cards: app.cards().map(text).filter(s => /Confirm/.test(s)) });
  out.steps = [];
  for (const s of steps) {
    const n = app.log.intake.length;
    if (s.say != null) {
      script.push(...(s.models || []).map(m => Object.assign({ reply: '', summary: m.kind, done: true, confidence: 0.95, field_sources: [], unresolved: [] }, deepMap(m))));
      await app.send(s.say); await app.until(() => app.log.intake.length > n, 'reach the Worker');
    } else if (s.tap) {
      const btn = await app.until(() => app.$$('.chips button.chip').find(c => (c.textContent || '').trim() === s.tap), 'the button ' + s.tap);
      app.click(btn); await app.until(() => app.log.intake.length > n, 'the answer to reach the Worker');
    } else if (s.confirm) {
      for (let i = 0; i < 4; i++) { const c = app.cards().find(k => app.cardButton(k, /^Confirm/)); if (!c) break; app.click(app.cardButton(c, /^Confirm/)); await app.sleep(400); }
    }
    await app.idle(); await app.sleep(80);
    out.steps.push(seen());
  }
  out.exps = app.db.expenses.map(e => [e.vendor, e.gross_cents, name(e.house_id)]).sort();
  out.books = app.db.bookings.filter(b => !['v6', 'j1'].includes(b.id)).map(b => [b.guest_name, b.rent_cents, name(b.house_id)]);
  // (round 7: the jobs written, and every bubble of the conversation)
  out.tasks = (app.db.tasks || []).map(t => [t.title, name(t.house_id)]);
  out.bubbles = app.bubbles();
} catch (e) { out.error = String(e && e.stack || e).slice(0, 1500); }
process.stdout.write('\nRESULT ' + JSON.stringify(out) + '\n');
process.exit(0);
