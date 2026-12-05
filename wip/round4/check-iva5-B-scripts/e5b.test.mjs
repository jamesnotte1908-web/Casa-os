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
// again: the figures as read come back over his correction?
for (const mode of MODES) {
  T4(mode + ' P1 photo 121/100/21, "the base was 110 and the IVA 11", typo 125, then "no, 121"', async () => {
    const vendor = 'Agua P1 ' + mode + ' SL';
    script.push(opening(vendor, 'P1-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the base was 110 and the IVA 11', play(mode, { net: 110, vat: 11 })); console.log(mode, 'P1 after his 110 + 11', JSON.stringify(money()));
    await say('the total was 125', play(mode, { amount: 125 })); console.log(mode, 'P1 after 125', JSON.stringify(money()), JSON.stringify(app.bubbles().slice(-1)));
    await say('no, 121', play(mode, { amount: 121 })); console.log(mode, 'P1 after 121', JSON.stringify(money()));
    console.log(mode, 'P1 WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'P1 EXPORT', exportLine(vendor));
  });
  T4(mode + ' P1card same, 125 then 121 typed in the card Total', async () => {
    const vendor = 'Agua P1c ' + mode + ' SL';
    script.push(opening(vendor, 'P1c-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the base was 110 and the IVA 11', play(mode, { net: 110, vat: 11 })); console.log(mode, 'P1card after his 110 + 11', JSON.stringify(money()));
    await edit('Total', '125'); console.log(mode, 'P1card after card 125', JSON.stringify(money()));
    await edit('Total', '121'); console.log(mode, 'P1card after card 121', JSON.stringify(money()));
    console.log(mode, 'P1card WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'P1card EXPORT', exportLine(vendor));
  });
  T4(mode + ' P2 "the IVA was at 10%: base 110 and IVA 11", typo 125, then "no, 121"', async () => {
    const vendor = 'Agua P2 ' + mode + ' SL';
    script.push(opening(vendor, 'P2-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the IVA was at 10%: base 110 and IVA 11', play(mode, { net: 110, vat: 11, vat_pct: 10 })); console.log(mode, 'P2 after his 110 + 11 at 10%', JSON.stringify(money()));
    await say('the total was 125', play(mode, { amount: 125 }));
    await say('no, 121', play(mode, { amount: 121 })); console.log(mode, 'P2 after 121', JSON.stringify(money()));
    console.log(mode, 'P2 WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'P2 EXPORT', exportLine(vendor));
  });
}
