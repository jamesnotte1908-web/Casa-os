// Checker B round 4 (iva4): screens + the real Worker /ai/intake, only the model played, both ways. ROOT=<tree>/ node --test e4.test.mjs
// ROOT=<tree>/ node --test e2e.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
const R = process.env.ROOT;
const { default: worker } = await import(R + 'worker/worker.js');
const { ENV, USER, toolReply } = await import(R + 'tests/helpers/worker.mjs');
const { bootApp, HOUSE, sleep } = await import(R + 'tests/helpers/app.mjs');
const { csvForExpenses } = await import(R + 'site/lib.js');
const SB = ENV.SUPABASE_URL;
const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } });
let dbRef = null;
async function viaWorker(body, model) {
  const prev = globalThis.fetch; const pending = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === SB + '/auth/v1/user') return J(USER);
    if (url.startsWith(SB + '/rest/v1/')) { const t = url.slice((SB + '/rest/v1/').length).split('?')[0]; if (t.startsWith('rpc/')) return J({ code: 'PGRST202', message: 'no such function' }, 404); if (t === 'members') return J([{ role: 'owner' }]); if (t === 'expenses' && dbRef && (!init || !init.method || init.method === 'GET')) return J(dbRef.expenses); return J(init && init.method && init.method !== 'GET' ? {} : []); }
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
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const rec = (fields, more, kind) => Object.assign({ kind: kind || 'create_expense', reply: '', summary: 'Expense', done: true, confidence: 0.95, fields, field_sources: [], unresolved: [] }, more || {});
const script = []; const bodies = [];
const app = await bootApp({ tab: 'chat', intake: async body => { bodies.push(body); const r = await viaWorker(body, b => { const n = script.shift(); if (!n) throw new Error('model called with nothing played'); return typeof n === 'function' ? n(b) : n; }); return r.status === 200 ? r.json : { __status: r.status, body: r.json }; } });
dbRef = app.db;
after(() => app.close());
const cur = () => app.cards().slice(-1)[0];
const txt = el => el ? el.textContent.replace(/\s+/g, ' ') : '(none)';
const rowOf = (c, label) => [...c.querySelectorAll('.fld')].find(f => ((f.querySelector('.k') || {}).textContent || '').trim().startsWith(label));
async function edit(label, value) {
  app.click(rowOf(cur(), label));
  const box = await app.until(() => cur().querySelector('input.input'), 'the box of ' + label);
  box.value = value; box.dispatchEvent(new app.win.Event('blur'));
  await app.until(() => !cur().querySelector('input.input'), 'the box closed'); await sleep(40);
}
const split = e => [e.gross_cents, e.net_cents == null ? null : e.net_cents, e.vat_cents == null ? null : e.vat_cents, e.vat_bps == null ? null : e.vat_bps];
const stateDraft = body => { for (const m of body.messages || []) for (const p of (typeof m.content === 'string' ? [{ text: m.content }] : m.content || [])) { const t = p && p.text || ''; const at = t.indexOf('Draft so far: '); if (at < 0 || !t.startsWith('[STATE]')) continue; const i = at + 14; let d = 0, s = false; for (let j = i; j < t.length; j++) { const ch = t[j]; if (s) { if (ch === '\\') j++; else if (ch === '"') s = false; continue; } if (ch === '"') s = true; else if (ch === '{') d++; else if (ch === '}' && --d === 0) return JSON.parse(t.slice(i, j + 1)); } } return null; };
const play = (mode, change) => b => rec(mode === 'complete' ? Object.assign({}, stateDraft(b) || {}, change) : change, { revises_draft: true });
const exportLine = vendor => csvForExpenses(app.db.expenses, app.db.houses || [], 'all', 'all', T).text.split('\r\n').find(l => l.includes(vendor));
const money = () => [...cur().querySelectorAll('.fld')].map(f => f.textContent.replace(/\s+/g, ' ').trim()).filter(l => /^(Total|Base imponible|IVA)/.test(l));
async function tapFig(label) { const opt = app.$$('button').filter(b => new RegExp('^' + label + '\\s*€$').test(b.textContent.trim())).pop(); if (!opt) throw new Error('no option ' + label); app.click(opt); await app.idle(); await sleep(100); }
async function say(words, model) { if (model) script.push(model); await app.send(words); await app.idle(); await sleep(80); }
async function confirmed(vendor) { app.click(app.cardButton(cur(), /^Confirm expense/)); const e = await app.until(() => app.db.expenses.find(x => x.vendor === vendor), 'the expense'); return split(e); }
const opening = (vendor, tag) => rec({ amount: 121, net: 100, vat: 21, vat_pct: 21, vendor, category: 'water', house_id: HOUSE, date: T, method: 'transfer', invoice_number: tag, description: 'Water' });
const MODES = (process.env.MODES || 'complete,changed').split(',');
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const T4 = (name, fn) => { if (!ONLY || ONLY.test(name)) test(name, fn); };
// ---- round 5 attacks (checker B, iva5) P: his own base and IVA corrected at the same total, then a typo and the total
// ---- checker B round 7 (iva7): Z3 his base and IVA taken back with the total in one message ("forget all that,
// everything as printed"); Z1/Z7 a rate taken back in words without a tax word, then a new total; Z4b an IVA alone he
// corrects at the total as read, the model working out its rate. Written record and export on Confirm.
for (const mode of MODES) {
  T4(mode + ' Z3 "base 110 and IVA 11", typo 125, "forget all that, everything as printed" (model 121/100/21)', async () => {
    const vendor = 'Agua Z3 ' + mode + ' SL';
    script.push(opening(vendor, 'Z3-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the base was 110 and the IVA 11', play(mode, { net: 110, vat: 11 })); console.log(mode, 'Z3 after 110 + 11', JSON.stringify(money()));
    await say('the total was 125', play(mode, { amount: 125 })); console.log(mode, 'Z3 after 125', JSON.stringify(money()), txt(cur()).slice(0, 400));
    await say('forget all that, everything as printed on the invoice', play(mode, { amount: 121, net: 100, vat: 21 })); console.log(mode, 'Z3 after as printed', JSON.stringify(money()));
    console.log(mode, 'Z3 WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'Z3 EXPORT', exportLine(vendor));
  });
  T4(mode + ' Z3b "base 110 and IVA 11", typo 125, "sorry, the invoice was right: 121" (model 121/100/21)', async () => {
    const vendor = 'Agua Z3b ' + mode + ' SL';
    script.push(opening(vendor, 'Z3b-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the base was 110 and the IVA 11', play(mode, { net: 110, vat: 11 }));
    await say('the total was 125', play(mode, { amount: 125 }));
    await say('sorry, the invoice was right after all: 121 as printed', play(mode, { amount: 121, net: 100, vat: 21 })); console.log(mode, 'Z3b after as printed', JSON.stringify(money()));
    console.log(mode, 'Z3b WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'Z3b EXPORT', exportLine(vendor));
  });
  T4(mode + ' Z1 "the IVA was 10%", "sorry, the rate is 21%, as printed", "the total was 131 actually"', async () => {
    const vendor = 'Agua Z1 ' + mode + ' SL';
    script.push(opening(vendor, 'Z1-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the IVA was 10%', play(mode, { vat_pct: 10 })); console.log(mode, 'Z1 after 10%', JSON.stringify(money()));
    await say('sorry, the rate is 21%, as printed', play(mode, { vat_pct: 21 })); console.log(mode, 'Z1 after 21%', JSON.stringify(money()));
    await say('the total was 131 actually', play(mode, { amount: 131 })); console.log(mode, 'Z1 after 131', txt(cur()).slice(0, 400));
    console.log(mode, 'Z1 WRITTEN', JSON.stringify(await confirmed(vendor)));
  });
  T4(mode + ' Z1card same, 131 typed in the card Total', async () => {
    const vendor = 'Agua Z1c ' + mode + ' SL';
    script.push(opening(vendor, 'Z1c-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the IVA was 10%', play(mode, { vat_pct: 10 }));
    await say('sorry, the rate is 21%, as printed', play(mode, { vat_pct: 21 }));
    await edit('Total', '131'); console.log(mode, 'Z1card after card 131', txt(cur()).slice(0, 400));
    console.log(mode, 'Z1card WRITTEN', JSON.stringify(await confirmed(vendor)));
  });
  T4(mode + ' Z7 "IVA at 10%: base 110 and IVA 11", "no, 21%, base 100 and 21 as printed", "the total was 140"', async () => {
    const vendor = 'Agua Z7 ' + mode + ' SL';
    script.push(opening(vendor, 'Z7-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the IVA was at 10%: base 110 and IVA 11', play(mode, { net: 110, vat: 11, vat_pct: 10 }));
    await say('no, 21%, base 100 and 21 as printed', play(mode, { net: 100, vat: 21, vat_pct: 21 })); console.log(mode, 'Z7 after 21%', JSON.stringify(money()));
    await say('the total was 140', play(mode, { amount: 140 })); console.log(mode, 'Z7 after 140', txt(cur()).slice(0, 400));
    console.log(mode, 'Z7 WRITTEN', JSON.stringify(await confirmed(vendor)));
  });
  T4(mode + ' Z4b IVA alone at 21 %, "the IVA was 11" (model works out 10 %)', async () => {
    const vendor = 'Agua Z4b ' + mode + ' SL';
    script.push(rec({ amount: 121, net: null, vat: 21, vat_pct: 21, vendor, category: 'water', house_id: HOUSE, date: T, method: 'transfer', invoice_number: 'Z4b-' + mode, description: 'Water' }));
    await say(vendor + ' ticket 121, IVA 21 included');
    await say('the IVA was 11', play(mode, { vat: 11, vat_pct: 10 })); console.log(mode, 'Z4b after IVA 11', txt(cur()).slice(0, 400));
    console.log(mode, 'Z4b WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'Z4b EXPORT', exportLine(vendor));
  });
}
