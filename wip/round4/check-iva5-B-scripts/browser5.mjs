// Checker B round 3: the real site in Chromium (tests/helpers/phone.mjs) with the real Worker /ai/intake in Node behind
// it, only the model played (it returns the complete draft the [STATE] prompt shows it). ROOT=<tree>/ node browser-iva.mjs
import assert from 'node:assert/strict';
const R = process.env.ROOT;
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { boot, WS, madridToday } = await import(R + 'tests/helpers/phone.mjs');
const { default: worker } = await import(R + 'worker/worker.js');
const { ENV, USER, toolReply } = await import(R + 'tests/helpers/worker.mjs');
const { csvForExpenses } = await import(R + 'site/lib.js');
const SB = ENV.SUPABASE_URL;
const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } });
const stateDraft = body => { for (const m of body.messages || []) for (const p of (typeof m.content === 'string' ? [{ text: m.content }] : m.content || [])) { const t = p && p.text || ''; const at = t.indexOf('Draft so far: '); if (at < 0 || !t.startsWith('[STATE]')) continue; const i = at + 14; let d = 0, s = false; for (let j = i; j < t.length; j++) { const ch = t[j]; if (s) { if (ch === '\\') j++; else if (ch === '"') s = false; continue; } if (ch === '"') s = true; else if (ch === '{') d++; else if (ch === '}' && --d === 0) return JSON.parse(t.slice(i, j + 1)); } } return null; };
let dbRows = [];
async function viaWorker(body, model) {
  const prev = globalThis.fetch; const pending = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === SB + '/auth/v1/user') return J(USER);
    if (url.startsWith(SB + '/rest/v1/')) { const t = url.slice((SB + '/rest/v1/').length).split('?')[0]; if (t.startsWith('rpc/')) return J({ code: 'PGRST202', message: 'no such function' }, 404); if (t === 'members') return J([{ role: 'owner' }]); if (t === 'expenses' && (!init || !init.method || init.method === 'GET')) return J(dbRows); return J(init && init.method && init.method !== 'GET' ? {} : []); }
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
const T = madridToday();
const H = '00000000-0000-4000-8000-0000000000c1';
const HOUSES = [{ id: H, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 1, photo_path: null, notes: null }];
const rec = (fields, more, kind) => Object.assign({ kind: kind || 'create_expense', reply: '', summary: 'Expense', done: true, confidence: 0.95, fields, field_sources: [], unresolved: [] }, more || {});
const echo = change => b => { const d = stateDraft(b); return rec(Object.assign({}, d || {}, change), { revises_draft: true }); };
const script = [];
const intake = async body => { const r = await viaWorker(body, b => { const n = script.shift(); if (!n) throw new Error('model called with nothing played'); return typeof n === 'function' ? n(b) : n; }); return r.status === 200 ? r.json : { __status: r.status, body: r.json }; };
let failed = 0;
const results = [];
async function check(name, opts, fn) {
  const app = await boot(Object.assign({ schema: 7, tab: 'chat', intake, tables: { houses: HOUSES } }, opts));
  dbRows = app.db.expenses;
  try { await fn(app.page, app); console.log('ok   ' + name); results.push(['ok', name]); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e && e.message || e).split('\n').slice(0, 8).join('\n     ')); results.push(['FAIL', name, String(e && e.message || e).slice(0, 400)]); }
  finally { await app.close(); }
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function send(page, words, model) {
  if (model) script.push(model);
  const ta = page.locator('textarea[aria-label="What happened"]'); await ta.fill(words);
  await page.locator('button[aria-label="Send"]').click();
  await page.waitForFunction(() => { const b = document.querySelector('button[aria-label="Send"]'); return b && !b.disabled; }, null, { timeout: 15000 });
  await wait(300);
}
const lastCard = page => page.evaluate(() => { const cs = [...document.querySelectorAll('.aicard')].filter(c => c.querySelector('.fld')); const c = cs[cs.length - 1]; return c ? [...c.querySelectorAll('.fld')].map(f => f.innerText.replace(/\s+/g, ' ').trim()) : null; });
const money = rows => (rows || []).filter(l => /^(Total|Base imponible|IVA|New total|Base and IVA)/.test(l));
const bubbles = page => page.evaluate(() => [...document.querySelectorAll('.bubble')].map(b => b.innerText.trim()));
async function tap(page, label) { await page.locator('button', { hasText: new RegExp('^' + label + '\\s*€$') }).last().click(); await page.waitForFunction(() => { const b = document.querySelector('button[aria-label="Send"]'); return b && !b.disabled; }); await wait(400); }
async function editTotal(page, value) {
  await page.evaluate(() => { const cs = [...document.querySelectorAll('.aicard')].filter(c => c.querySelector('.fld')); const c = cs[cs.length - 1]; const f = [...c.querySelectorAll('.fld')].find(x => /^Total/.test(x.innerText.trim())); f.click(); });
  const box = page.locator('.aicard input.input').last(); await box.waitFor();
  await box.fill(value); await box.press('Enter'); await wait(400);
}
async function confirm(page, app, vendor) {
  await page.locator('button', { hasText: /^Confirm expense/ }).last().click();
  for (let i = 0; i < 50; i++) { const e = app.db.expenses.find(x => x.vendor === vendor); if (e) return [e.gross_cents, e.net_cents ?? null, e.vat_cents ?? null, e.vat_bps ?? null]; await wait(100); }
  throw new Error('no expense written for ' + vendor + '; bubbles ' + JSON.stringify((await bubbles(page)).slice(-3)));
}
// Checker B round 4: V3 in Chromium. Typed 121/100/21; "the IVA was 31 euros"; taps 121; "my mistake, IVA 21 is right";
// RELOAD; card Total 125, then 121 (as on the invoice); Confirm. Rule (c): the figures as read, 12100/10000/2100/2100.
const exportOf = (app, vendor) => csvForExpenses(app.db.expenses, HOUSES, 'all', 'all', T).text.split('\r\n').find(l => l.includes(vendor));
// Checker B round 5: K3card in Chromium. Typed 121/100/21; "the base was 110, not 100"; taps 131; "sorry, I mixed them
// up: the base was 100 and the IVA 31" (card 131/100/31); RELOAD; card Total 135 (typo), then 131; Confirm.
// His own figures make 131 (HEAD writes them: 13100/10000/3100/2100); never the 110 + 21 he took back.
await check('K3card in Chromium: 131 chosen with base 110, then his base 100 + IVA 31, RELOAD, card Total 135 then 131, Confirm', {}, async (page, app) => {
  await send(page, 'Agua SL invoice 121, base 100, IVA 21', rec({ amount: 121, net: 100, vat: 21, vat_pct: 21, vendor: 'Agua SL', category: 'water', house_id: H, date: T, method: 'transfer', invoice_number: 'AG-9', description: 'Water' }));
  await send(page, 'the base was 110, not 100', echo({ net: 110 }));
  const b = await bubbles(page); assert.match(b[b.length - 1], /Is the total 131 €\?$/, JSON.stringify(b.slice(-2)));
  await tap(page, '131');
  console.log('   after tap 131', JSON.stringify(money(await lastCard(page))));
  await send(page, 'sorry, I mixed them up: the base was 100 and the IVA 31', echo({ net: 100, vat: 31 }));
  console.log('   after his 100 + 31', JSON.stringify(money(await lastCard(page))));
  await page.reload(); await page.waitForSelector('.shell'); await wait(800);
  await editTotal(page, '135'); console.log('   after 135', JSON.stringify(money(await lastCard(page))));
  await editTotal(page, '131'); console.log('   after 131', JSON.stringify(money(await lastCard(page))));
  const w = await confirm(page, app, 'Agua SL'); console.log('   WRITTEN', JSON.stringify(w)); console.log('   EXPORT', exportOf(app, 'Agua SL'));
  assert.notDeepEqual(w, [13100, 11000, 2100, 2100], 'the base and IVA he took back');
});
console.log(failed ? 'FAILED ' + failed : 'ALL OK');
process.exit(failed ? 1 : 0);
