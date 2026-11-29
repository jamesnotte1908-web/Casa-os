// Run the Worker's fetch handler in Node with every outgoing request answered by the test.
// Usage: const net = fakeNet({ user, member: true }); const res = await call('/ai/intake', body); net.restore();
import worker from '../../worker/worker.js';

export const SB = 'https://sb.test';
export const ORIGIN = 'https://casa.test';
export const ENV = { SUPABASE_URL: SB, SUPABASE_ANON_KEY: 'anon-key', ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_MODEL: 'claude-sonnet-4-6', GEMINI_API_KEY: 'g-key', ALLOWED_ORIGINS: ORIGIN,
  CASA_FN_MEMO_MS: '0' }; // tests switch between "before the migrations" and "after" on one address: nothing is remembered between them
export const USER = { id: '00000000-0000-4000-8000-0000000000a1', email: 'owner@example.com', user_metadata: { full_name: 'Olive Owner' } };
export const WS = '00000000-0000-4000-8000-0000000000b1';

// what the model "answers": one tool_use block with the proposal
export const toolReply = (input, usage) => ({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-4-6', stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id: 'toolu_1', name: 'file_record', input }], usage: usage || { input_tokens: 100, output_tokens: 20 } });

export function fakeNet(opts) {
  const o = Object.assign({ user: USER, member: true, owner: false, model: () => toolReply({ kind: 'chat', reply: 'Hello.', summary: '', done: true, confidence: 1, fields: {}, field_sources: [], unresolved: [] }), tables: {} }, opts || {});
  const calls = [];
  const real = globalThis.fetch;
  const J = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init && init.method) || 'GET';
    const headers = Object.fromEntries(Object.entries((init && init.headers) || {}).map(([k, v]) => [k.toLowerCase(), v]));
    let body = null; try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) { body = init && init.body; }
    const call = { url, method, headers, body }; calls.push(call);
    if (url === SB + '/auth/v1/user') return o.user ? J(o.user) : J({ message: 'invalid' }, 401);
    if (url.startsWith(SB + '/rest/v1/')) {
      const path = url.slice((SB + '/rest/v1/').length); const table = path.split('?')[0];
      // database functions: o.rpc[fn] answers. Without one the function does not exist (a database before the migrations).
      if (table.startsWith('rpc/')) { const fn = table.slice(4); if (o.rpc && o.rpc[fn]) return J(o.rpc[fn](body, call)); return J({ code: 'PGRST202', message: 'Could not find the function public.' + fn + ' in the schema cache' }, 404); }
      if (table === 'members') return J(o.member ? [{ role: o.member === true ? 'owner' : o.member }] : []);
      if (table === 'workspaces') return J(o.owner ? [{ id: WS }] : []);
      if (o.tables[table]) return J(typeof o.tables[table] === 'function' ? o.tables[table](call) : o.tables[table]);
      if (method === 'GET') return J([]);
      return J(Array.isArray(body) ? body : [Object.assign({ id: 'new-' + calls.length }, body || {})], 201);
    }
    if (url.startsWith('https://api.anthropic.com/')) { const r = await o.model(body, call); return r && r.status ? J(r.body, r.status) : J(r); }
    if (url.startsWith('https://generativelanguage.googleapis.com/')) return J({ candidates: [{ content: { parts: [{ text: 'hola' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1 } });
    throw new Error('unexpected request in test: ' + method + ' ' + url);
  };
  return { calls, restore: () => { globalThis.fetch = real; }, to: prefix => calls.filter(c => c.url.startsWith(prefix)), model: () => calls.filter(c => c.url.startsWith('https://api.anthropic.com/')) };
}

const pending = [];
export async function call(path, body, o) {
  o = o || {};
  const headers = Object.assign({ 'Content-Type': 'application/json' }, o.origin === null ? {} : { Origin: o.origin || ORIGIN }, o.token === null ? {} : { Authorization: 'Bearer ' + (o.token || 'tok') }, o.headers || {});
  const req = new Request('https://worker.test' + path, { method: o.method || 'POST', headers, body: o.method === 'GET' || o.method === 'OPTIONS' ? undefined : (typeof body === 'string' ? body : JSON.stringify(body || {})) });
  const res = await worker.fetch(req, Object.assign({}, ENV, o.env || {}), { waitUntil: p => { pending.push(Promise.resolve(p).catch(() => {})); } });
  let json = null; try { json = await res.clone().json(); } catch (e) {}
  return { status: res.status, json, headers: res.headers };
}
// let background work started with waitUntil finish
export const settle = async () => { while (pending.length) await pending.shift(); };

// the smallest body the legacy /ai/intake accepts
export const intakeBody = (text, extra) => Object.assign({
  workspaceId: WS, chatId: 'general',
  messages: [{ role: 'user', text }],
  context: { today: '2026-11-29', language: 'English', activeHouse: null, houses: [{ id: 'h1', name: 'Can Blau', short: 'Blau' }], agencies: [], vendors: [], tasks: [], stays: [], facts: [], people: [], bookings: [], guests: [], ops: [], expenses: [], money_summary: {} }
}, extra || {});
