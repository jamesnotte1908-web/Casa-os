// A phone in a real browser, for layout checks: opens the REAL site/ in Chromium at a phone's size. Every request that
// would leave the machine is answered here: the libraries come from node_modules, Supabase is played by a small
// in-memory copy (any table, with insert, update and delete), so a check can tap through the app like an owner would.
// Not part of `npm test` (needs Playwright with Chromium). Used by tests/browser-layout.mjs.
// Fonts: if tests/.fonts holds the two web fonts (not in git), they are used; otherwise the browser's own font is.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { build } = require('esbuild');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const PREACT = 'https://esm.sh/preact@10.24.3/es2022/preact.mjs';
const nm = (...parts) => fs.readFileSync(path.join(ROOT, 'node_modules', ...parts), 'utf8');
let libCache = null;
async function libs() {
  if (libCache) return libCache;
  libCache = {
    [PREACT]: nm('preact', 'dist', 'preact.mjs'),
    'https://esm.sh/preact@10.24.3/es2022/hooks.mjs': nm('preact', 'hooks', 'dist', 'hooks.mjs').replace(/from\s*["']preact["']/g, 'from"' + PREACT + '"'),
    'https://esm.sh/htm@3.1.1': nm('htm', 'dist', 'htm.mjs'),
    'https://esm.sh/@supabase/supabase-js@2.45.4': (await build({ stdin: { contents: "export * from '@supabase/supabase-js';", resolveDir: ROOT }, bundle: true, format: 'esm', platform: 'browser', write: false, logLevel: 'silent' })).outputFiles[0].text
  };
  return libCache;
}
// CASA_SITE_DIR: check another copy of the site (an older commit, to see that a check fails without its fix)
const SITE_DIR = path.resolve(process.env.CASA_SITE_DIR || path.join(ROOT, 'site'));
const cfg = fs.readFileSync(path.join(SITE_DIR, 'config.js'), 'utf8');
const SB = cfg.match(/SUPABASE_URL:\s*'([^']+)'/)[1], WORKER = cfg.match(/WORKER_URL:\s*'([^']+)'/)[1];
export const WS = '00000000-0000-4000-8000-0000000000b1';
export const USER = { id: '00000000-0000-4000-8000-0000000000a1', email: 'owner@example.com', user_metadata: { full_name: 'Olive Owner', display_name: 'Olive' }, aud: 'authenticated', role: 'authenticated' };
export const madridToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const PLUS = n => { const [y, m, d] = madridToday().split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d)); dt.setUTCDate(dt.getUTCDate() + n); return dt.toISOString().slice(0, 10); };

export async function boot(o) {
  o = Object.assign({ schema: 60, lang: 'en', width: 390, height: 844, tab: 'ops', house: 'all', tables: {}, role: 'owner', missing: [], rpc: {}, chatQueue: null, photoDelay: 0, wait: '.shell', intake: null, transcribe: 'hello' }, o);
  const server = http.createServer((req, res) => {
    const p = path.join(SITE_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
    if (!p.startsWith(SITE_DIR) || !fs.existsSync(p)) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(fs.readFileSync(p));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const SITE = 'http://127.0.0.1:' + server.address().port;
  const lib = await libs();

  const db = Object.assign({
    workspaces: [{ id: WS, name: 'Ibiza villas', owner_id: USER.id }],
    members: [{ id: 'm1', workspace_id: WS, email: USER.email, role: o.role, user_id: USER.id }],
    houses: [], agencies: [], bookings: [], expenses: [], tasks: [], messages: [], facts: [], memories: [], ai_log: [], chats: [], guests: [],
    house_default_tasks: [], stay_tasks: [], guest_services: [], stay_events: [], guest_requests: [], contacts: [], notes: []
  }, o.tables);
  if (o.schema >= 52) db.workspace_admin = [{ workspace_id: WS, assistant_v2: true, ai_monthly_cap_usd_cents: 2000 }];
  for (const t of o.missing) delete db[t];
  let seq = 0; const uuid = () => '00000000-0000-4000-8000-' + String(++seq).padStart(12, '0');
  const writes = [];
  const rpc = Object.assign(o.schema > 0 ? { casa_schema_version: () => o.schema, casa_ensure_stay_tasks: () => [], assistant_thread: () => [], get_totals: () => ({ totals: {} }), assistant_usage_summary: () => ({ cap_cents: 2000, this_month: '2026-11', months: [] }) } : {}, o.rpc);
  const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });

  function rest(route, req, url) {
    const u = new URL(url); const table = u.pathname.split('/').pop(); const method = req.method();
    const single = /pgrst\.object/.test(req.headers().accept || '');
    if (!db[table]) return json(route, { code: '42P01', message: 'relation "public.' + table + '" does not exist' }, 404);
    const filters = [...u.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k));
    const match = row => filters.every(([k, v]) => {
      if (k === 'or') return true;
      const m = v.match(/^(eq|is|ilike|neq)\.(.*)$/); if (!m) return true;
      if (m[1] === 'eq') return String(row[k]) === m[2];
      if (m[1] === 'neq') return String(row[k]) !== m[2];
      if (m[1] === 'is') return m[2] === 'null' ? row[k] === null || row[k] === undefined : String(row[k]) === m[2];
      if (m[1] === 'ilike') return String(row[k] || '').toLowerCase() === m[2].replace(/[%*]/g, '').toLowerCase();
      return true;
    });
    const out = rows => { if (!single) return json(route, rows); if (rows.length !== 1) return json(route, { code: 'PGRST116', message: 'no single row', details: 'The result contains ' + rows.length + ' rows' }, 406); return json(route, rows[0]); };
    if (method === 'GET') {
      let rows = db[table].filter(match);
      if (table === 'members' && /workspaces\(/.test(u.searchParams.get('select') || '')) rows = rows.map(r => Object.assign({}, r, { workspaces: db.workspaces.find(w => w.id === r.workspace_id) }));
      return out(rows);
    }
    let body = null; try { body = req.postDataJSON(); } catch (e) {}
    if (method === 'POST') {
      const list = (Array.isArray(body) ? body : [body]).map(r => Object.assign({ id: uuid(), created_at: new Date().toISOString(), requested_at: new Date().toISOString(), status: table === 'guest_requests' ? 'received' : table === 'stay_tasks' ? 'pending' : undefined }, r));
      list.forEach(r => { db[table].push(r); writes.push({ op: 'insert', table, row: r }); });
      return out(list);
    }
    if (method === 'PATCH') { const rows = db[table].filter(match); rows.forEach(r => { Object.assign(r, body); writes.push({ op: 'update', table, id: r.id, patch: body }); }); return out(rows); }
    if (method === 'DELETE') { const rows = db[table].filter(match); db[table] = db[table].filter(r => !rows.includes(r)); return out(rows); }
    return json(route, { message: 'unsupported' }, 400);
  }

  const browser = await chromium.launch();
  const LOCALE = { en: 'en-GB', fr: 'fr-FR', es: 'es-ES' }[o.lang] || 'en-GB';
  const context = await browser.newContext({ viewport: { width: o.width, height: o.height }, deviceScaleFactor: o.scale || 1, isMobile: true, hasTouch: true, locale: LOCALE, timezoneId: 'Europe/Madrid',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' });
  const ref = new URL(SB).hostname.split('.')[0];
  await context.addInitScript(([key, user, ws, tab, house, lang, today]) => {
    localStorage.setItem(key, JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }));
    localStorage.setItem('casa.ws', ws); if (!localStorage.getItem('casa.tab')) localStorage.setItem('casa.tab', tab); if (!localStorage.getItem('casa.house.' + ws)) localStorage.setItem('casa.house.' + ws, house); localStorage.setItem('casa.lang', lang);
    localStorage.setItem('casa.greet.' + user.id, today);
  }, ['sb-' + ref + '-auth-token', USER, WS, o.tab, o.house, o.lang, madridToday()]);
  // The new assistant's Worker, as a real stream, so a turn can be held while it is still working.
  // chatQueue: [{ lines: [status and proposal lines], hold: true|false, final: {...} }]; window.__release() lets a held turn end.
  if (o.chatQueue) await context.addInitScript(queue => {
    window.__chatQueue = queue.slice(); window.__chatBodies = [];
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      if (!/\/ai\/chat$/.test(url)) return real(input, init);
      try { window.__chatBodies.push(JSON.parse(init.body)); } catch (e) {}
      const s = window.__chatQueue.shift() || { lines: [{ type: 'status', text: 'Thinking…' }], final: { type: 'final', status: 200, turnId: 'tx' + Date.now(), reply: 'Done.', question: null, proposals: [] } };
      const enc = new TextEncoder();
      const stream = new ReadableStream({ async start(c) {
        for (const l of s.lines || []) { c.enqueue(enc.encode(JSON.stringify(l) + '\n')); await new Promise(r => setTimeout(r, 60)); }
        if (s.hold) await new Promise(r => { window.__release = r; });
        if (s.final) c.enqueue(enc.encode(JSON.stringify(s.final) + '\n'));
        c.close();
      } });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
    };
  }, o.chatQueue);
  const outside = [], intakes = [];
  const fontDir = path.join(ROOT, 'tests', '.fonts'), haveFonts = fs.existsSync(path.join(fontDir, 'fonts.css'));
  await context.route('**/*', async route => {
    const req = route.request(); const url = req.url();
    if (url.startsWith(SITE)) return route.continue();
    if (req.method() === 'OPTIONS') return json(route, {});
    if (lib[url]) return route.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: lib[url] });
    if (url.startsWith(SB + '/auth/v1/user')) return json(route, USER);
    if (url.startsWith(SB + '/auth/v1/')) return json(route, {});
    // an rpc answers with what its function returns; { __status, body } makes it fail (to see what the app does then)
    if (url.startsWith(SB + '/rest/v1/rpc/')) { const fn = url.split('/rpc/')[1].split('?')[0]; let args = {}; try { args = req.postDataJSON() || {}; } catch (e) {} if (!rpc[fn]) return json(route, { code: 'PGRST202', message: 'no function ' + fn }, 404); const out = await rpc[fn](args); return out && out.__status ? json(route, out.body, out.__status) : json(route, out); }
    if (url.startsWith(SB + '/rest/v1/')) return rest(route, req, url);
    if (url.startsWith(SB + '/storage/v1/object/sign/') && req.method() === 'POST') return json(route, { signedURL: '/object/sign/files/photo.png?token=t' });
    if (url.startsWith(SB + '/storage/v1/object/sign/')) { if (o.photoDelay) await new Promise(r => setTimeout(r, o.photoDelay)); return route.fulfill({ status: 200, contentType: 'image/png', body: fs.readFileSync(path.join(ROOT, 'evals', 'fixtures', 'endesa.png')) }); }
    if (url.startsWith(SB + '/realtime/') || url.startsWith(SB.replace('https', 'wss'))) return route.abort();
    if (url.startsWith('https://fonts.g') && !haveFonts) return route.abort();
    if (url.startsWith('https://fonts.googleapis.com/')) return route.fulfill({ status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(fontDir, 'fonts.css')) });
    if (url.startsWith('https://fonts.gstatic.com/')) { const f = path.join(fontDir, path.basename(new URL(url).pathname)); return fs.existsSync(f) ? route.fulfill({ status: 200, contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f) }) : route.abort(); }
    // the old assistant's Worker: intake(body, n) answers what the Worker would ({ __status, body } for a failure)
    if (url === WORKER + '/ai/intake') { let body = {}; try { body = req.postDataJSON(); } catch (e) {} intakes.push(body); if (!o.intake) return json(route, { error: 'no intake handler in this check' }, 500); const r = await o.intake(body, intakes.length); return r && r.__status ? json(route, r.body, r.__status) : json(route, Object.assign({ usage: { model: 'test', input: 1, output: 1, latency_ms: 1 } }, r)); }
    if (url === WORKER + '/ai/transcribe') return json(route, { text: o.transcribe, usage: { model: 'test', input: 1, output: 1 } });
    if (url.startsWith(SB + '/storage/v1/object/') && req.method() === 'POST') return json(route, { Key: 'files/x', Id: 'x' });
    outside.push(url); return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|net::ERR/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.dismiss().catch(() => {}));
  await page.goto(SITE + '/');
  await page.waitForSelector(o.wait, { timeout: 15000 });   // wait: '.auth' for the screens before the app (sign-in, first-run setup)
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.waitForTimeout(500);
  return { page, context, browser, db, writes, errors, outside, intakes, SITE, close: async () => { await browser.close(); server.close(); } };
}

// ---- the audit, run in the page ----
export const AUDIT = `(${function audit(rootSel, opts) {
  opts = opts || {};
  const vw = innerWidth, vh = innerHeight;
  const root = document.querySelector(rootSel) || document.body;
  const R = el => { const r = el.getBoundingClientRect(); return { l: +r.left.toFixed(1), t: +r.top.toFixed(1), r: +r.right.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; };
  const name = el => { if (!el) return null; let s = el.tagName.toLowerCase(); if (el.className && typeof el.className === 'string') s += '.' + el.className.trim().split(/\s+/).join('.'); const tx = (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50); return s + (tx ? ' "' + tx + '"' : ''); };
  const vis = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const out = { vw, vh, doc: [document.documentElement.scrollWidth, document.documentElement.clientWidth, document.body.scrollWidth], sideways: [], offscreen: [], clipped: [], spill: [], wrappedButtons: [], small: [], covered: [], fields: [] };
  for (const sel of ['.shell', '.header', '.body', '.main', '.sheet', '.full', '.full .inner', '.nav', '.pills', '.updatebar']) document.querySelectorAll(sel).forEach(el => { if (vis(el) && el.scrollWidth > el.clientWidth + 1) out.sideways.push({ el: name(el).slice(0, 40), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflowX: getComputedStyle(el).overflowX }); });
  const all = [...root.querySelectorAll('*')].filter(vis);
  const hScroller = el => { for (let p = el.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p); if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 1) return p; } return null; };
  const hClipper = el => { for (let p = el.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.overflowX !== 'visible') return p; } return null; };
  const off = new Set();
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 || r.left < -1) { if (hScroller(el)) continue; off.add(el); }
  }
  for (const el of off) { if (off.has(el.parentElement)) continue; out.offscreen.push({ el: name(el), rect: R(el), clippedBy: name(hClipper(el)) }); }
  for (const el of all) {
    const cs = getComputedStyle(el); const tag = el.tagName;
    if (tag === 'OPTION' || tag === 'BR') continue;
    const sw = el.scrollWidth, cw = el.clientWidth, sh = el.scrollHeight, ch = el.clientHeight;
    const ox = cs.overflowX, oy = cs.overflowY;
    if (cs.display === 'inline') continue;
    if (ox !== 'visible' || oy !== 'visible') {
      const x = sw > cw + 1, y = sh > ch + 1;
      const legitX = (ox === 'auto' || ox === 'scroll'), legitY = (oy === 'auto' || oy === 'scroll');
      if ((x && !legitX) || (y && !legitY)) out.clipped.push({ el: name(el), sw, cw, sh, ch, ox, oy, rect: R(el) });
      else if (y && legitY && !/^(main|textarea)$/i.test(tag) && !el.matches('.sheet,.full,.main')) out.clipped.push({ el: name(el), note: 'scrolls vertically inside', sw, cw, sh, ch, ox, oy, rect: R(el) });
    } else if (sw > cw + 1 && tag !== 'HTML' && tag !== 'BODY') {
      out.spill.push({ el: name(el), sw, cw, rect: R(el) });
    }
  }
  // labels of buttons that wrap onto more than one line
  for (const el of root.querySelectorAll('button, .chip, .pill, .btn, .small, .link')) {
    if (!vis(el)) continue; const range = document.createRange(); range.selectNodeContents(el); const tops = new Set([...range.getClientRects()].filter(r => r.width > 0.5).map(r => Math.round(r.top)));
    if (tops.size > 1) out.wrappedButtons.push({ el: name(el), lines: tops.size, rect: R(el) });
  }
  // small tap targets
  for (const el of root.querySelectorAll('button, select, input:not([type=file]):not([type=hidden]), textarea, a[href], label.guest-avatar, [role=button]')) {
    if (!vis(el)) continue; const r = el.getBoundingClientRect(); if (r.height < 36 || r.width < 36) out.small.push({ el: name(el), w: +r.width.toFixed(1), h: +r.height.toFixed(1) });
  }
  // select / date / time fields whose value does not fit
  const cvs = document.createElement('canvas').getContext('2d');
  for (const el of root.querySelectorAll('select, input')) {
    if (!vis(el)) continue; const cs = getComputedStyle(el); const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (el.tagName === 'SELECT') { cvs.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; const tx = el.options[el.selectedIndex] ? el.options[el.selectedIndex].textContent : ''; const w = cvs.measureText(tx).width; const longest = Math.max(0, ...[...el.options].map(o => cvs.measureText(o.textContent).width)); if (w > inner + 0.5 || longest > inner + 0.5) out.fields.push({ el: name(el).slice(0, 30), value: tx, textW: +w.toFixed(1), longestOption: +longest.toFixed(1), innerW: +inner.toFixed(1), boxW: el.offsetWidth }); }
    else if (el.scrollWidth > el.clientWidth + 1) out.fields.push({ el: name(el), type: el.type, value: el.value, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, boxW: el.offsetWidth });
    else if (el.type === 'date' || el.type === 'time') out.fields.push({ el: 'input[' + el.type + ']', ok: true, value: el.value, boxW: el.offsetWidth, innerW: +inner.toFixed(1) });
  }
  // can every control be scrolled into view and tapped?
  if (!opts.noTap) {
    const scrollers = [...document.querySelectorAll('.main, .sheet, .full, .pills, .chips.scroll')].map(s => [s, s.scrollTop, s.scrollLeft]);
    for (const el of root.querySelectorAll('button, select, input:not([type=file]):not([type=hidden]), textarea, a[href], label.guest-avatar')) {
      if (!vis(el) || el.disabled) continue;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (cx < 0 || cx > vw || cy < 0 || cy > vh) { out.covered.push({ el: name(el), problem: 'cannot be scrolled into the viewport', rect: R(el) }); continue; }
      const hit = document.elementFromPoint(cx, cy);
      if (!(hit === el || el.contains(hit))) out.covered.push({ el: name(el), problem: 'covered at its centre', by: name(hit), rect: R(el) });
      else { // is any edge strip of it covered? (partly hidden behind a bar)
        const pts = [[r.left + 3, cy], [r.right - 3, cy], [cx, r.top + 3], [cx, r.bottom - 3]].filter(([x, y]) => x >= 0 && x <= vw && y >= 0 && y <= vh);
        const bad = pts.map(([x, y]) => document.elementFromPoint(x, y)).filter(h => h && !(h === el || el.contains(h) || h.contains(el)));
        if (bad.length) out.covered.push({ el: name(el), problem: 'partly covered', by: name(bad[0]), rect: R(el) });
      }
    }
    scrollers.forEach(([s, t, l]) => { s.scrollTop = t; s.scrollLeft = l; });
  }
  return out;
}})`;

export const runAudit = (page, rootSel, opts) => page.evaluate(`${AUDIT}(${JSON.stringify(rootSel)}, ${JSON.stringify(opts || {})})`);
