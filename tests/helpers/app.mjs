// Boot the REAL site (site/app.js and everything it imports) in Node, in a DOM, against an in-memory backend.
// The only things replaced are the network (Supabase REST, storage, the Worker) and browser-only APIs.
// One app per test file (each test file is its own process).
//
//   const app = await bootApp({ tables: {...}, intake: body => ({ proposal, state }) });
//   await app.send('Antonio 350 cash for the pool');   await app.until(() => app.cards().length === 1);
import { Window } from 'happy-dom';

export const WS = '00000000-0000-4000-8000-0000000000b1';
export const USER = { id: '00000000-0000-4000-8000-0000000000a1', email: 'owner@example.com', user_metadata: { full_name: 'Olive Owner', display_name: 'Olive' }, aud: 'authenticated', role: 'authenticated' };
export const HOUSE = '00000000-0000-4000-8000-0000000000c1';
const SB = 'https://example.supabase.test';
const WORKER = 'https://worker.test';
const ORIGIN = 'https://casa.test';

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function bootApp(opts) {
  const o = Object.assign({ tables: {}, intake: null, transcribe: null, tab: 'chat', house: 'all', lang: 'en' }, opts || {});
  const win = new Window({ url: ORIGIN + '/', width: 390, height: 844 });
  const doc = win.document;
  doc.body.innerHTML = '<div id="root"></div>';

  // ---- in-memory tables ----
  const db = Object.assign({
    workspaces: [{ id: WS, name: 'Test villas', owner_id: USER.id }],
    members: [{ id: 'm1', workspace_id: WS, email: USER.email, role: 'owner', user_id: USER.id }],
    houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null }],
    agencies: [], bookings: [], expenses: [], tasks: [], messages: [], facts: [], memories: [], ai_log: [], chats: [], guests: [],
    house_default_tasks: [], stay_tasks: [], guest_services: [], stay_events: [], guest_requests: []
  }, o.tables);
  const log = { writes: [], intake: [], storage: [], opened: [], errors: [], rpc: [], chat: [] };
  const me = JSON.parse(JSON.stringify(o.user || USER));   // the signed-in login (o.user: another one, e.g. with no typed name)
  // what this phone kept of the login when it signed in; o.serverUser: the login as Supabase has it now (e.g. a name
  // typed since on another phone), which is what /auth/v1/user answers
  const kept = JSON.parse(JSON.stringify(o.user || USER)); if (o.serverUser) Object.assign(me, JSON.parse(JSON.stringify(o.serverUser)));
  const files = new Map();
  let seq = 0;
  const uuid = () => '00000000-0000-4000-8000-' + String(++seq).padStart(12, '0');
  const J = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json' } });

  function rest(url, init) {
    const u = new URL(url); const table = u.pathname.split('/').pop(); const method = (init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers || {}); const single = /pgrst\.object/.test(headers.get('Accept') || '');
    if (!db[table]) return J({ code: '42P01', message: 'relation "public.' + table + '" does not exist' }, 404);
    const filters = [...u.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k));
    const match = row => filters.every(([k, v]) => {
      if (k === 'or') return true; // only used by the members lookup; the test user is always a member
      const m = v.match(/^(eq|is|ilike|neq)\.(.*)$/); if (!m) return true;
      if (m[1] === 'eq') return String(row[k]) === m[2];
      if (m[1] === 'neq') return String(row[k]) !== m[2];
      if (m[1] === 'is') return m[2] === 'null' ? row[k] === null || row[k] === undefined : String(row[k]) === m[2];
      if (m[1] === 'ilike') return String(row[k] || '').toLowerCase() === m[2].replace(/[%*]/g, '').toLowerCase();
      return true;
    });
    const out = rows => { if (!single) return J(rows); if (rows.length !== 1) return J({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: 'The result contains ' + rows.length + ' rows' }, 406); return J(rows[0]); };
    if (method === 'GET') {
      if (o.failRead && o.failRead(table)) return J({ code: '57014', message: 'canceling statement due to statement timeout' }, 500);
      let rows = db[table].filter(match);
      if (table === 'members' && /workspaces\(/.test(u.searchParams.get('select') || '')) rows = rows.map(r => Object.assign({}, r, { workspaces: db.workspaces.find(w => w.id === r.workspace_id) }));
      return out(rows);
    }
    const body = init.body ? JSON.parse(init.body) : null;
    if (method === 'POST') {
      const list = (Array.isArray(body) ? body : [body]).map(r => Object.assign({ id: uuid(), created_at: new Date().toISOString() }, r));
      if (o.failInsert && o.failInsert(table, list)) return J({ code: '42501', message: 'new row violates row-level security policy for table "' + table + '"' }, 403);
      list.forEach(r => { db[table].push(r); log.writes.push({ op: 'insert', table, row: r }); });
      return out(list);
    }
    if (method === 'PATCH') {
      // o.failUpdate(table, patch, rows): the database refuses the change ({ code, message } as Postgres words it); nothing is written
      const refused = o.failUpdate && o.failUpdate(table, body, db[table].filter(match));
      if (refused) return J(Object.assign({ details: null, hint: null }, refused), 400);
      const rows = db[table].filter(match); rows.forEach(r => { Object.assign(r, body); log.writes.push({ op: 'update', table, id: r.id, patch: body }); });
      return out(rows);
    }
    if (method === 'DELETE') {
      const rows = db[table].filter(match); db[table] = db[table].filter(r => !rows.includes(r)); rows.forEach(r => log.writes.push({ op: 'delete', table, id: r.id }));
      return out(rows);
    }
    return J({ message: 'unsupported ' + method }, 400);
  }

  const fetchStub = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url; init = init || {};
    if (input && typeof input !== 'string' && !init.method) init = { method: input.method, headers: input.headers, body: input.body ? await input.text() : undefined };
    if (o.net) { const r = await o.net(url, init); if (r !== undefined) return r; }   // a test answers one address itself, or throws: no connection
    try {
      // the site asks whether a newer version of itself is on the server (site/update.js): o.indexHtml() answers;
      // without it the server has the version that is running
      if (url.startsWith(ORIGIN + '/index.html')) { log.index = (log.index || 0) + 1; const { STAMP } = await import('./site.mjs'); return new Response(o.indexHtml ? o.indexHtml() : '<script type="module" src="./app.js?' + STAMP + '"></script>', { status: 200, headers: { 'Content-Type': 'text/html' } }); }
      if (url.startsWith(SB + '/rest/v1/rpc/')) { // database functions: o.rpc(fn, args) answers; without it they do not exist (an old database)
        const fn = url.split('/rest/v1/rpc/')[1].split('?')[0]; const args = init.body ? JSON.parse(init.body) : {};
        const none = () => J({ code: 'PGRST202', message: 'Could not find the function public.' + fn + ' in the schema cache' }, 404);
        if (!o.rpc) return none();
        log.rpc.push({ fn, args });
        const r = await o.rpc(fn, args, log.rpc.length);
        if (r === undefined) return none();
        return r && r.__status ? J(r.body, r.__status) : J(r);
      }
      if (url.startsWith(SB + '/rest/v1/')) return rest(url, init);
      if (url.startsWith(SB + '/auth/v1/user')) {   // the login; a PUT changes its user_metadata (the name he types)
        if ((init.method || 'GET').toUpperCase() === 'PUT') { const b = JSON.parse(init.body || '{}'); log.auth = (log.auth || []).concat([b]); if (o.failAuth) return J({ msg: o.failAuth }, 500); me.user_metadata = Object.assign({}, me.user_metadata, b.data || {}); }
        return J(me);
      }
      // a token refresh hands back a new session with the login as the server has it (a name typed since on another phone)
      if (url.startsWith(SB + '/auth/v1/token')) return J({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: me });
      if (url.startsWith(SB + '/auth/v1/')) return J({});
      if (url.startsWith(SB + '/storage/v1/object/sign/')) return J({ signedURL: '/object/sign/' + url.split('/object/sign/')[1] + '?token=t' });
      if (url.startsWith(SB + '/storage/v1/object/')) {
        const key = decodeURIComponent(url.split('/storage/v1/object/')[1]);
        if (o.slowUpload) await sleep(o.slowUpload);
        files.set(key, true); log.storage.push(key); return J({ Key: key, Id: uuid() });
      }
      if (url === WORKER + '/ai/intake') { const body = JSON.parse(init.body); log.intake.push(body); if (!o.intake) return J({ error: 'no intake handler in this test' }, 500); const r = await o.intake(body, log.intake.length); return r && r.__status ? J(r.body, r.__status) : J(Object.assign({ usage: { model: 'test', input: 1, output: 1, latency_ms: 1 } }, r)); }
      if (url === WORKER + '/ai/chat') { // the new assistant: o.chat(body) answers; sent as status lines and a final line, like the Worker
        const body = JSON.parse(init.body); log.chat.push(body);
        if (!o.chat) return J({ error: 'no chat handler in this test' }, 500);
        const r = await o.chat(body, log.chat.length);
        if (r && r.__status) return J(r.body, r.__status);
        const first = (r.__statusLines || ['Thinking…']).map(text => JSON.stringify({ type: 'status', text })).concat((r.__early || []).map(proposal => JSON.stringify({ type: 'proposal', proposal })));
        const last = JSON.stringify(Object.assign({ type: 'final', status: 200, turnId: uuid(), reply: '', question: null, proposals: [] }, r, { __statusLines: undefined, __early: undefined, __gate: undefined }));
        if (!r.__gate) return new Response(first.concat([last]).join('\n') + '\n', { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
        // __gate: the status and card lines go out now, the final line only when the test opens the gate (a turn still running)
        const enc = new TextEncoder();
        const body2 = new ReadableStream({ async start(c) { c.enqueue(enc.encode(first.join('\n') + '\n')); await r.__gate; c.enqueue(enc.encode(last + '\n')); c.close(); } });
        return new Response(body2, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
      }
      if (url === WORKER + '/ai/transcribe') return J({ text: o.transcribe || 'hello', usage: { model: 'test', input: 1, output: 1 } });
    } catch (e) { log.errors.push(String(e && e.stack || e)); throw e; }
    return J({}, 404);
  };

  // ---- browser globals the site expects ----
  const g = globalThis;
  class FakeWebSocket { constructor() { this.readyState = 3; setTimeout(() => { if (this.onerror) this.onerror({}); if (this.onclose) this.onclose({ code: 1006 }); }, 5); } send() {} close() {} addEventListener() {} removeEventListener() {} }
  FakeWebSocket.CONNECTING = 0; FakeWebSocket.OPEN = 1; FakeWebSocket.CLOSING = 2; FakeWebSocket.CLOSED = 3;
  win.open = (url) => { log.opened.push(String(url)); return null; };
  win.CASA_CONFIG = { SUPABASE_URL: SB, SUPABASE_ANON_KEY: 'test-key', WORKER_URL: WORKER };
  win.fetch = fetchStub; win.WebSocket = FakeWebSocket;
  win.URL.createObjectURL = () => 'blob:test/' + uuid(); win.URL.revokeObjectURL = () => {};
  const set = (k, v) => { try { Object.defineProperty(g, k, { value: v, configurable: true, writable: true }); } catch (e) { g[k] = v; } };
  set('window', win); set('document', doc); set('navigator', win.navigator); set('localStorage', win.localStorage); set('location', win.location);
  for (const k of ['HTMLElement', 'Element', 'Node', 'NodeFilter', 'Text', 'Event', 'CustomEvent', 'MutationObserver', 'FileReader', 'DOMParser', 'getComputedStyle', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame', 'alert', 'prompt', 'confirm']) set(k, typeof win[k] === 'function' && !/^[A-Z]/.test(k) ? win[k].bind(win) : win[k]);
  set('fetch', fetchStub); set('WebSocket', FakeWebSocket); set('CASA_CONFIG', win.CASA_CONFIG);
  g.URL.createObjectURL = win.URL.createObjectURL; g.URL.revokeObjectURL = win.URL.revokeObjectURL;
  win.matchMedia = win.matchMedia || (() => ({ matches: false, addEventListener() {}, addListener() {} }));
  win.Element.prototype.scrollTo = win.Element.prototype.scrollTo || function () {};

  // a signed-in session, the workspace and the tab, as the site stores them
  const ref = new URL(SB).hostname.split('.')[0];
  if (!o.signedOut) win.localStorage.setItem('sb-' + ref + '-auth-token', JSON.stringify({ access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: kept }));
  win.localStorage.setItem('casa.ws', WS); win.localStorage.setItem('casa.tab', o.tab); win.localStorage.setItem('casa.house.' + WS, o.house); win.localStorage.setItem('casa.lang', o.lang);
  for (const [k, v] of Object.entries(o.storage || {})) win.localStorage.setItem(k, v);   // what an earlier session left on the phone
  win.localStorage.setItem('casa.greet.' + USER.id, new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())); // no greeting bubble in tests
  win.addEventListener('error', e => log.errors.push(String(e.message || e.error)));
  process.on('unhandledRejection', e => log.errors.push('unhandled: ' + String(e && e.stack || e)));

  const { site } = await import('./site.mjs');
  await site('app.js');

  const $ = sel => doc.querySelector(sel); const $$ = sel => [...doc.querySelectorAll(sel)];
  const text = () => (doc.body.textContent || '').replace(/\s+/g, ' ');
  async function until(fn, what, ms) {
    const end = Date.now() + (ms || 4000); let last;
    while (Date.now() < end) { try { last = fn(); if (last) return last; } catch (e) { last = e; } await sleep(15); }
    throw new Error('timed out waiting for ' + (what || fn.toString()) + '\nerrors: ' + JSON.stringify(log.errors.slice(-3)) + '\npage: ' + text().slice(-700));
  }
  const click = el => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true })); };
  const byText = (sel, re) => $$(sel).find(el => re.test((el.textContent || '').trim()));
  if (!o.noShell) await until(() => $('.shell'), 'the app shell');

  const app = {
    win, doc, db, log, me, $, $$, text, until, click, byText, sleep,
    textarea: () => $('textarea[aria-label="What happened"]'),
    async type(value) { const ta = await until(() => app.textarea(), 'the chat box'); ta.value = value; ta.dispatchEvent(new win.Event('input', { bubbles: true })); await sleep(20); },
    async send(value) { await app.type(value); click(await until(() => { const b = $('button[aria-label="Send"]'); return b && !b.disabled ? b : null; }, 'the send button')); await sleep(30); },
    cards: () => $$('.aicard'),
    cardButton: (card, re) => [...card.querySelectorAll('button')].find(b => re.test((b.textContent || '').trim())),
    bubbles: () => $$('.bubble').map(b => (b.textContent || '').trim()),
    saved: () => $$('.savedchip').map(b => (b.textContent || '').trim()),
    idle: () => until(() => !$('.typing'), 'the assistant to finish'),
    async attach(file) { const input = await until(() => $('input[type="file"]'), 'the file input'); Object.defineProperty(input, 'files', { value: [file], configurable: true }); input.dispatchEvent(new win.Event('change', { bubbles: true })); await sleep(30); },
    close() { try { win.happyDOM.abort(); } catch (e) {} setTimeout(() => process.exit(process.exitCode || 0), 50).unref(); }
  };
  return app;
}

// what the legacy Worker returns for a finished card
export const card = (kind, fields, summary, extra) => ({
  proposal: Object.assign({ kind, reply: '', summary: summary || kind, done: true, confidence: 0.95, question: null, fields, field_sources: [], unresolved: [] }, extra || {}),
  state: { mode: 'confirming', kind, draft: fields, asked: [], skipped: [], field: null, questions: 0 }
});
export const answer = text => ({ proposal: { kind: 'answer', reply: text, summary: '', done: true, confidence: 1, question: null, fields: {}, field_sources: [], unresolved: [] }, state: { mode: 'idle', kind: null, draft: null, asked: [], skipped: [], field: null, questions: 0 } });
