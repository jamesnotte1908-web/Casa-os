// Not part of `npm test`: run with `npm run smoke:browser` (needs Playwright with Chromium on the machine).
// Opens the REAL site/ in a real browser. Every request that would leave the machine is answered here: the three
// libraries the site loads from esm.sh come from node_modules, Supabase and the Worker are played by this file.
// It answers what the simulated-DOM tests cannot: do all files load and run in a browser, and what does it look like?
// Writes screenshots to the folder given as the first argument (default: tests/.shots, ignored by git).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.resolve(process.argv[2] || path.join(ROOT, 'tests', '.shots'));
fs.mkdirSync(SHOTS, { recursive: true });

// ---- the site, served as Netlify would ----
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, 'site', decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
  if (!p.startsWith(path.join(ROOT, 'site')) || !fs.existsSync(p)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(fs.readFileSync(p));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const SITE = 'http://127.0.0.1:' + server.address().port;

// ---- the libraries the import map points at, from node_modules ----
const PREACT = 'https://esm.sh/preact@10.24.3/es2022/preact.mjs';
const nm = (...parts) => fs.readFileSync(path.join(ROOT, 'node_modules', ...parts), 'utf8');
const lib = {
  [PREACT]: nm('preact', 'dist', 'preact.mjs'),
  'https://esm.sh/preact@10.24.3/es2022/hooks.mjs': nm('preact', 'hooks', 'dist', 'hooks.mjs').replace(/from\s*["']preact["']/g, 'from"' + PREACT + '"'),
  'https://esm.sh/htm@3.1.1': nm('htm', 'dist', 'htm.mjs'),
  'https://esm.sh/@supabase/supabase-js@2.45.4': (await build({ stdin: { contents: "export * from '@supabase/supabase-js';", resolveDir: ROOT }, bundle: true, format: 'esm', platform: 'browser', write: false, logLevel: 'silent' })).outputFiles[0].text
};

// ---- what the database and the Worker answer ----
const cfg = fs.readFileSync(path.join(ROOT, 'site', 'config.js'), 'utf8');
const SB = cfg.match(/SUPABASE_URL:\s*'([^']+)'/)[1], WORKER = cfg.match(/WORKER_URL:\s*'([^']+)'/)[1];
const WS = '00000000-0000-4000-8000-0000000000b1', SOL = '00000000-0000-4000-8000-0000000000c1', ROCA = '00000000-0000-4000-8000-0000000000c2';
const PLUS = n => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const USER = { id: '00000000-0000-4000-8000-0000000000a1', email: 'owner@example.com', user_metadata: { full_name: 'Olive Owner', display_name: 'Olive' }, aud: 'authenticated', role: 'authenticated' };
const tables = {
  members: [{ id: 'm1', workspace_id: WS, email: USER.email, role: 'owner', user_id: USER.id, workspaces: { id: WS, name: 'Ibiza villas', owner_id: USER.id } }],
  houses: [{ id: SOL, workspace_id: WS, name: 'Villa Sol', short_name: 'Sol', accent: '#2F5D74', sort_order: 0, photo_path: WS + '/houses/sol.png' }, { id: ROCA, workspace_id: WS, name: 'Can Roca', short_name: 'Roca', accent: '#6F7A48', sort_order: 1 }],
  workspace_admin: [{ workspace_id: WS, assistant_v2: true, ai_monthly_cap_usd_cents: 2000 }],
  // a stay arriving in three days with a long checklist: makes the Operations page taller than the phone
  bookings: [{ id: 'b-ops', workspace_id: WS, house_id: SOL, guest_name: 'Alexander', status: 'option', friend: true, agency_id: null, arrival: PLUS(3), departure: PLUS(9), rent_cents: 0, commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'chat', source_channel: 'direct', checked_in_at: null, checked_out_at: null }],
  stay_tasks: Array.from({ length: 15 }, (_, i) => ({ id: 'st' + i, workspace_id: WS, booking_id: 'b-ops', event_id: null, phase: i < 8 ? 'checkin' : 'checkout', title: 'Task ' + (i + 1), status: 'pending', sort_order: i })),
  contacts: [{ id: 'c1', workspace_id: WS, name: 'Bob', kind: 'staff', role: 'gardener', phone: '+34 611 222 333', email: null, deleted_at: null }],
  notes: [{ id: 'n1', workspace_id: WS, house_id: null, kind: 'rule', body: 'Bookings from friends are never charged.', deleted_at: null }]
};
const card = (id, o) => Object.assign({ id, workspace_id: WS, tool: 'propose_stay', action: 'update', status: 'pending', summary: 'The Müllers now leave on 20 June', warnings: [], result: null, patch: { departure: '2027-06-20' },
  card: { title: 'Change stay', confirm: 'Confirm change', subject: 'Familie Müller · Villa Sol', rows: [{ key: 'departure', label: 'Leaves', type: 'date', old: '2027-06-19', new: '2027-06-20' }, { key: 'nights', label: 'Nights', type: 'int', old: 7, new: 8 }] } }, o || {});
const thread = [
  { id: 't1', at: new Date(Date.now() - 3600e3).toISOString(), user_id: USER.id, text: 'I paid the gardener 120 in cash', attachment_path: null, reply: 'Here is the expense for the gardener. Check it and confirm.', question: null, status: 'done',
    proposals: [card('p1', { tool: 'propose_expense', action: 'create', status: 'applied', summary: 'Gardener, €120 cash', result: { table: 'expenses', id: 'e1', after: { id: 'e1' } }, card: { title: 'New expense', confirm: 'Confirm expense', subject: 'Bob', rows: [{ key: 'amount', label: 'Amount', type: 'money', old: null, new: 12000 }, { key: 'method', label: 'Paid by', type: 'enum', old: null, new: 'cash' }, { key: 'date', label: 'Date', type: 'date', old: null, new: '2026-11-29' }] } })] }
];
const rpc = {
  casa_schema_version: () => 60,
  assistant_thread: a => (a.p_chat === SOL ? thread : []),
  get_totals: () => ({ totals: { booked_cents: 2450000, commission_cents: 360000, extras_price_cents: 90000, extras_cost_cents: 65000, expenses_cents: 175320, net_cents: 1939680, received_cents: 2250000, owed_cents: 290000, stays: 3 } }),
  apply_proposal: () => ({ ok: true, status: 'applied', result: { table: 'bookings', id: 'b1', after: { id: 'b1', workspace_id: WS } } }),
  assistant_usage_summary: () => ({ cap_cents: 2000, this_month: '2026-11', months: [{ month: '2026-11', calls: 37, cost_cents: 42 }] })
};
const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const ref = new URL(SB).hostname.split('.')[0];
await context.addInitScript(([key, user, ws, sol]) => {
  localStorage.setItem(key, JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }));
  localStorage.setItem('casa.ws', ws); localStorage.setItem('casa.tab', 'chat'); localStorage.setItem('casa.house.' + ws, sol); localStorage.setItem('casa.lang', 'en');
  localStorage.setItem('casa.greet.' + user.id, new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
}, ['sb-' + ref + '-auth-token', USER, WS, SOL]);
const outside = [];
await context.route('**/*', async route => {
  const req = route.request(); const url = req.url();
  if (url.startsWith(SITE)) return route.continue();
  if (req.method() === 'OPTIONS') return json(route, {});
  if (lib[url]) return route.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: lib[url] });
  if (url.startsWith(SB + '/auth/v1/user')) return json(route, USER);
  if (url.startsWith(SB + '/auth/v1/')) return json(route, {});
  if (url.startsWith(SB + '/rest/v1/rpc/')) { const fn = url.split('/rpc/')[1].split('?')[0]; const args = req.postDataJSON() || {}; return rpc[fn] ? json(route, rpc[fn](args)) : json(route, { code: 'PGRST202', message: 'no function ' + fn }, 404); }
  if (url.startsWith(SB + '/rest/v1/')) {
    const table = new URL(url).pathname.split('/').pop(); const single = /pgrst\.object/.test(req.headers().accept || '');
    const rows = (tables[table] || []).filter(r => !('deleted_at' in r) || !r.deleted_at);
    if (req.method() !== 'GET') return json(route, single ? (req.postDataJSON() || {}) : [req.postDataJSON() || {}]);
    return single ? (rows.length === 1 ? json(route, rows[0]) : json(route, { code: 'PGRST116', message: 'no single row' }, 406)) : json(route, rows);
  }
  // a villa photo: the app asks for a signed link, then loads the picture from it
  if (url.startsWith(SB + '/storage/v1/object/sign/') && req.method() === 'POST') return json(route, { signedURL: '/object/sign/files/photo.png?token=t' });
  if (url.startsWith(SB + '/storage/v1/object/sign/')) return route.fulfill({ status: 200, contentType: 'image/png', body: fs.readFileSync(path.join(ROOT, 'evals', 'fixtures', 'endesa.png')) });
  if (url.startsWith(SB + '/realtime/') || url.startsWith(SB.replace('https', 'wss'))) return route.abort();
  if (url === WORKER + '/ai/chat') {
    const lines = [{ type: 'status', text: 'Thinking…' }, { type: 'status', text: 'Looking up stays…' }, { type: 'status', text: 'Preparing the card…' },
      { type: 'final', status: 200, turnId: 't2', reply: 'Here is the change to the Müller stay. Check it and confirm.', question: null, proposals: [card('p2')] }];
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', headers: { 'access-control-allow-origin': '*' }, body: lines.map(l => JSON.stringify(l)).join('\n') + '\n' });
  }
  if (/fonts\.(googleapis|gstatic)\.com/.test(url)) return route.abort();
  outside.push(url); return route.abort();
});

const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e && e.message || e)));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|net::ERR/.test(m.text())) errors.push('console: ' + m.text()); });
let failed = null;
try {
  await page.goto(SITE + '/');
  await page.waitForSelector('.shell', { timeout: 15000 });
  await page.waitForSelector('.aicard', { timeout: 10000 });
  assert.equal(await page.locator('#casa-import-error').count(), 0, 'a file failed to load');
  assert.match(await page.locator('.aicard .outcome').first().innerText(), /^Saved$/);
  console.log('ok  the site loads in Chromium and the new chat shows the thread from the database');

  await page.fill('textarea[aria-label="What happened"]', 'Make the Müller booking leave on the 20th');
  await page.click('button[aria-label="Send"]');
  await page.waitForSelector('.aicard[data-status="pending"]', { timeout: 10000 });
  const text = await page.locator('.aicard[data-status="pending"]').innerText();
  assert.match(text, /Saturday 19 June 2027/); assert.match(text, /Sunday 20 June 2027/); assert.match(text, /Confirm change/);
  await page.evaluate(() => { const m = document.querySelector('.main'); if (m) m.scrollTop = m.scrollHeight; });
  await page.waitForTimeout(400);
  const bar = await page.evaluate(() => { const r = document.querySelector('.composer').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), window.innerWidth]; });
  assert.deepEqual([bar[0], bar[1]], [0, bar[2]], 'the message bar spans the whole width of the phone');
  await page.screenshot({ path: path.join(SHOTS, 'new-chat-card.png') });
  console.log('ok  a message produced a card with old and new dates  ->', path.join(SHOTS, 'new-chat-card.png'));

  await page.locator('.aicard[data-status="pending"] button', { hasText: 'Confirm change' }).click();
  await page.waitForFunction(() => !document.querySelector('.aicard[data-status="pending"]') && document.querySelectorAll('.aicard[data-status="applied"]').length === 2, null, { timeout: 10000 });
  assert.match(await page.locator('.aicard[data-status="applied"]').last().innerText(), /Saved[\s\S]*Undo this/);
  await page.evaluate(() => { const m = document.querySelector('.main'); if (m) m.scrollTop = m.scrollHeight; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, 'new-chat-saved.png') });
  console.log('ok  Confirm shows Saved and offers Undo            ->', path.join(SHOTS, 'new-chat-saved.png'));

  await page.locator('.nav button', { hasText: 'Accounts' }).click();
  await page.waitForSelector('.kpi >> text=€19.396,80', { timeout: 10000 });
  assert.match(await page.locator('.main').innerText(), /Extras charged to guests/);
  await page.screenshot({ path: path.join(SHOTS, 'accounts-totals.png') });
  console.log('ok  Accounts shows the database totals with extras     ->', path.join(SHOTS, 'accounts-totals.png'));

  // nothing on Accounts is wider than the phone
  const wide = await page.evaluate(() => { const m = document.querySelector('.main'); return [m.scrollWidth, m.clientWidth, [...document.querySelectorAll('.bar > div')].map(d => Math.round(d.getBoundingClientRect().right))]; });
  assert.ok(wide[0] <= wide[1], 'Accounts scrolls sideways: ' + wide[0] + ' > ' + wide[1]);
  wide[2].forEach(x => assert.ok(x <= 390, 'a bar ends at ' + x + 'px on a 390px phone'));

  // Today with a villa photo: the dark shade stays inside the photo and the cards below it take taps
  await page.locator('.nav button', { hasText: 'Today' }).click();
  await page.waitForSelector('.hero-shade', { timeout: 10000 });
  const today = await page.evaluate(() => {
    const box = el => { const r = document.querySelector(el).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
    const card = document.querySelector('.main > .pair .card').getBoundingClientRect();
    const hit = document.elementFromPoint(card.left + card.width / 2, card.top + card.height / 2);
    return { hero: box('.hero'), shade: box('.hero-shade'), hit: hit && (hit.closest('.card') ? 'card' : hit.className) };
  });
  assert.deepEqual(today.shade, today.hero, 'the shade is exactly as large as the photo');
  assert.equal(today.hit, 'card', 'a tap below the photo lands on the card, not on the shade');
  await page.screenshot({ path: path.join(SHOTS, 'today-photo.png') });
  console.log('ok  Today with a villa photo is not covered or frozen   ->', path.join(SHOTS, 'today-photo.png'));

  // Operations with a long checklist: the page is taller than the phone, and the two rows of filter buttons keep
  // their full height (they were squashed to a sliver, the page not scrolling instead)
  await page.locator('.nav button', { hasText: 'Operations' }).click();
  await page.locator('.pill', { hasText: /^All villas$/ }).click();
  await page.waitForSelector('text=Alexander', { timeout: 10000 });
  const ops = await page.evaluate(() => {
    const m = document.querySelector('.main');
    return { taller: m.scrollHeight > m.clientHeight + 50, rows: [...document.querySelectorAll('.main > .chips')].map(r => { const b = r.getBoundingClientRect(); const c = r.querySelector('.chip').getBoundingClientRect(); return [Math.round(b.height), Math.round(c.height)]; }),
      squashed: [...document.querySelectorAll('.main > *')].filter(el => el.scrollHeight > el.clientHeight + 2 && getComputedStyle(el).overflowY !== 'visible').map(el => el.className) };
  });
  assert.ok(ops.taller, 'the test page must be taller than the phone, or it proves nothing');
  assert.equal(ops.rows.length, 2, 'two rows of filter buttons');
  for (const [row, chip] of ops.rows) assert.ok(row >= chip && chip >= 36, 'a filter row is ' + row + 'px high for buttons of ' + chip + 'px');
  assert.deepEqual(ops.squashed, [], 'something on the page is cut off in height');
  await page.screenshot({ path: path.join(SHOTS, 'operations.png') });
  console.log('ok  Operations: the filter buttons keep their height on a long page ->', path.join(SHOTS, 'operations.png'));

  // A long sheet (the stay with its checklist): scrolled to its end, the title row with Close is still on screen and
  // is what a tap there hits; a tap beside the sheet closes it.
  await page.locator('.main').getByText('Alexander', { exact: true }).first().click();
  await page.waitForSelector('.scrim .sheet', { timeout: 10000 });
  await page.waitForTimeout(450);   // the sheet slides and fades in; look at it once it has arrived
  const sheetState = await page.evaluate(async () => {
    const sh = document.querySelector('.scrim .sheet');
    const scrolls = sh.scrollHeight > sh.clientHeight + 100;
    sh.scrollTop = sh.scrollHeight; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const head = sh.querySelector('.sheet-head'), btn = head.querySelector('button'), box = sh.getBoundingClientRect(), hb = head.getBoundingClientRect(), bb = btn.getBoundingClientRect();
    const hit = document.elementFromPoint(bb.left + bb.width / 2, bb.top + bb.height / 2);
    return { scrolls, scrolled: sh.scrollTop > 100, headTop: Math.round(hb.top - box.top), headFull: Math.round(hb.width) >= Math.round(box.width) - 2, closeOnScreen: bb.top >= box.top && bb.bottom <= window.innerHeight, hitIsClose: hit === btn, sheetTop: Math.round(box.top) };
  });
  assert.ok(sheetState.scrolls && sheetState.scrolled, 'the test sheet must be long enough to scroll, or it proves nothing: ' + JSON.stringify(sheetState));
  assert.equal(sheetState.headTop, 0, 'the title row sits at the top of the sheet while its content is scrolled to the end');
  assert.ok(sheetState.headFull, 'and spans its whole width, so nothing shows beside it');
  assert.ok(sheetState.closeOnScreen && sheetState.hitIsClose, 'Close is on screen and is what a tap there reaches: ' + JSON.stringify(sheetState));
  await page.screenshot({ path: path.join(SHOTS, 'sheet-scrolled.png') });
  assert.ok(sheetState.sheetTop > 20, 'there is room beside the sheet to tap');
  await page.mouse.click(195, Math.floor(sheetState.sheetTop / 2));      // a tap above the sheet, on the page behind it
  await page.waitForFunction(() => !document.querySelector('.scrim'), null, { timeout: 5000 });
  console.log('ok  a long sheet keeps its Close button in view, and a tap beside it closes it ->', path.join(SHOTS, 'sheet-scrolled.png'));

  await page.locator('button', { hasText: /^Settings$/ }).click();
  // Settings scrolled to its end: Done is still on screen
  const done = await page.evaluate(async () => {
    const full = document.querySelector('.full');
    const filler = document.createElement('div'); filler.style.height = '1500px'; filler.id = 'test-filler'; full.querySelector('.inner').appendChild(filler); // a Settings page as long as a real one gets
    full.scrollTop = full.scrollHeight; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const btn = full.querySelector('.titlebar button'), b = btn.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    const r = { scrolled: full.scrollTop > 100, onScreen: b.top >= 0 && b.bottom <= window.innerHeight, hit: hit === btn }; full.scrollTop = 0; filler.remove(); return r;
  });
  assert.ok(done.scrolled && done.onScreen && done.hit, 'Settings: Done stays in view when scrolled to the end: ' + JSON.stringify(done));
  await page.locator('.chip', { hasText: /^Contacts$/ }).click();
  await page.waitForSelector('text=+34 611 222 333', { timeout: 10000 });
  await page.locator('.chip', { hasText: /^Assistant usage$/ }).click();
  await page.waitForSelector('text=of the monthly limit of', { timeout: 10000 });
  await page.screenshot({ path: path.join(SHOTS, 'settings-usage.png') });
  console.log('ok  Settings: Contacts and Assistant usage');

  assert.deepEqual(errors, [], 'errors in the browser');
  assert.deepEqual(outside, [], 'requests that nothing answered');
} catch (e) { failed = e; console.error('FAILED', e, '\nbrowser errors:', errors, '\nunanswered:', outside); try { await page.screenshot({ path: path.join(SHOTS, 'failed.png') }); } catch (x) {} }
finally { await browser.close(); server.close(); }
process.exit(failed ? 1 : 0);
