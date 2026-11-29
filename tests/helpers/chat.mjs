// Run the Worker's /ai/chat in Node against the real local database (tests/stack) and a scripted or real model.
//   const t = await chatStack();                       // database + fixtures + scripted Claude
//   const r = await t.say('Thanks!', [() => text('You are welcome.')]);
import worker from '../../worker/worker.js';
import { startStack } from '../stack/mini.mjs';
import { startFakeAnthropic, text } from '../stack/fake-anthropic.mjs';
import { seed, TODAY } from '../fixtures.mjs';

export const ORIGIN = 'https://casa.test';

export async function chatStack(opts) {
  const o = opts || {};
  const stack = await startStack({ name: o.name || 'chat' });
  const f = await seed(stack);
  const fake = o.live ? null : await startFakeAnthropic();
  const pending = [];
  const env = Object.assign({ SUPABASE_URL: stack.url, SUPABASE_ANON_KEY: stack.anonKey, ALLOWED_ORIGINS: ORIGIN, ALLOW_TEST_CLOCK: '1', CASA_FN_MEMO_MS: '0', ANTHROPIC_API_KEY: o.live ? process.env.ANTHROPIC_API_KEY : 'test-key' },
    fake ? { ANTHROPIC_BASE_URL: fake.url } : {}, o.env || {});
  let n = 0;
  const uuid = () => '00000000-0000-4000-9000-' + String(++n).padStart(12, '0');

  // one HTTP call to the Worker
  async function post(body, c) {
    c = c || {};
    const headers = Object.assign({ 'Content-Type': 'application/json' }, c.origin === null ? {} : { Origin: c.origin || ORIGIN }, c.token === null ? {} : { Authorization: 'Bearer ' + (c.token || f.owner.token) }, c.headers || {});
    const res = await worker.fetch(new Request('https://worker.test' + (c.path || '/ai/chat'), { method: 'POST', headers, body: JSON.stringify(body) }), Object.assign({}, env, c.env || {}), { waitUntil: p => pending.push(Promise.resolve(p).catch(() => {})) });
    if (c.raw) return res;
    let json = null; try { json = await res.json(); } catch (e) {}
    return Object.assign({ status: res.status }, json || {});
  }
  // one owner message. steps: the scripted model's answers, in order (ignored with a real model).
  // The background summary of old turns is a model call too; it is answered apart (c.summary) so it never eats a step.
  const isSummary = body => !body.tools && typeof body.system === 'string' && body.system.startsWith('You keep a running summary');
  async function say(textIn, steps, c) {
    c = c || {};
    if (fake) { const list = (steps || []).slice(); fake.set(async (body, i) => { if (isSummary(body)) return c.summary ? c.summary(body) : text('Earlier: bookings and expenses were discussed.'); const step = list.shift(); if (!step) return text('(the test script has no more steps)'); return typeof step === 'function' ? step(body, i) : step; }); }
    const r = await post(Object.assign({ workspaceId: c.ws || f.ws, chatId: c.chat || 'all', text: textIn, today: c.today || TODAY, lang: c.lang || 'en', clientTurnId: c.clientTurnId === undefined ? uuid() : c.clientTurnId }, c.attachmentPath ? { attachmentPath: c.attachmentPath } : {}), c);
    if (c.raw) return r;
    await settle();
    const all = fake ? fake.requests.slice() : [];
    r.requests = all.filter(q => !isSummary(q.body));
    r.summaryRequests = all.filter(q => isSummary(q.body));
    r.modelCalls = fake ? r.requests.length : null;
    return r;
  }
  const settle = async () => { while (pending.length) await pending.shift(); };
  const confirm = (id, who) => stack.rpc((who || f.owner).token, 'apply_proposal', { p_id: id });
  const pendingCards = async () => (await stack.sql("select tool, action, status, summary from assistant_proposals where workspace_id = $1 and status = 'pending' order by created_at", [f.ws])).rows;
  return { stack, f, fake, env, post, say, settle, confirm, pendingCards, uuid, close: async () => { await settle(); if (fake) await fake.close(); await stack.close(); } };
}
