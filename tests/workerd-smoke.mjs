// Not part of `npm test`: run with `npm run smoke:workerd`.
// Starts the Worker in workerd (the real Cloudflare runtime, the copy that ships with Wrangler) exactly as
// `wrangler deploy` would bundle it, and talks to it over HTTP: /health, a chat turn as JSON, a chat turn as a stream
// of status lines, and a card. The database is the local test stack and the model is the scripted stand-in.
// It answers one question the Node tests cannot: does the bundle run in the Workers runtime?
import assert from 'node:assert/strict';
import { unstable_dev } from 'wrangler';
import { startStack } from './stack/mini.mjs';
import { startFakeAnthropic, text, use, calls } from './stack/fake-anthropic.mjs';
import { seed, TODAY } from './fixtures.mjs';

const ORIGIN = 'https://casa.test';
const stack = await startStack({ name: 'workerd' });
const f = await seed(stack);
const fake = await startFakeAnthropic();
const worker = await unstable_dev('worker/worker.js', {
  config: 'wrangler.jsonc', local: true, logLevel: 'error', experimental: { disableExperimentalWarning: true },
  vars: { SUPABASE_URL: stack.url, SUPABASE_ANON_KEY: stack.anonKey, ALLOWED_ORIGINS: ORIGIN, ALLOW_TEST_CLOCK: '1', ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: fake.url }
});
const post = (body, accept) => worker.fetch('/ai/chat', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', Origin: ORIGIN, Authorization: 'Bearer ' + f.owner.token }, accept ? { Accept: accept } : {}), body: JSON.stringify(Object.assign({ workspaceId: f.ws, chatId: f.villa.sol, today: TODAY, lang: 'en' }, body)) });
let failed = null;
try {
  const health = await (await worker.fetch('/health')).json();
  assert.equal(health.ok, true); assert.equal(health.chat, 'anthropic:claude-sonnet-5-5');
  console.log('ok  /health in workerd:', JSON.stringify({ v: health.v, chat: health.chat }));

  fake.set(() => text('You are welcome.'));
  const a = await post({ text: 'Thanks!', clientTurnId: '00000000-0000-4000-9000-000000000001' });
  const aj = await a.json();
  assert.equal(a.status, 200, JSON.stringify(aj)); assert.equal(aj.reply, 'You are welcome.');
  assert.equal(fake.requests[0].body.model, 'claude-sonnet-5-5'); assert.equal(fake.requests[0].body.tools.length, 17);
  console.log('ok  a chat turn through the SDK in workerd:', JSON.stringify(aj.reply));

  const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
  fake.set((body, i) => i === 1 ? calls([use('propose_expense', { action: 'create', target_id: '', set: set({ amount: '350.50', category: 'pool', vendor: 'Pool guy' }), summary: 'Pool, €350.50' })]) : text('Here is the expense card.'));
  const b = await post({ text: '350.50 for the pool guy', clientTurnId: '00000000-0000-4000-9000-000000000002' }, 'application/x-ndjson');
  assert.equal(b.status, 200); assert.match(b.headers.get('content-type'), /x-ndjson/);
  const lines = (await b.text()).trim().split('\n').map(l => JSON.parse(l));
  const final = lines[lines.length - 1];
  assert.equal(final.type, 'final'); assert.equal(final.proposals.length, 1); assert.equal(final.proposals[0].patch.gross_cents, 35050);
  assert.ok(lines.length >= 3, 'status lines were streamed');
  const early = lines.filter(l => l.type === 'proposal');
  assert.equal(early.length, 1, 'the card is sent on its own line, before the final answer'); assert.equal(early[0].proposal.id, final.proposals[0].id);
  assert.ok(final.timing && final.timing.model_ms.length === 2 && final.timing.first_card_ms <= final.timing.total_ms, 'the answer says where its time went');
  console.log('ok  a streamed turn with a card:', lines.slice(0, -1).map(l => l.type === 'proposal' ? '[card]' : l.text).join(' | '), '->', final.proposals[0].summary, '| timing', JSON.stringify(final.timing));

  const applied = await stack.rpc(f.owner.token, 'apply_proposal', { p_id: final.proposals[0].id });
  assert.ok(applied.ok);
  assert.equal((await stack.sql("select gross_cents::int g from expenses where vendor = 'Pool guy'")).rows[0].g, 35050);
  console.log('ok  Confirm wrote the expense: 350.50');

  const refused = await worker.fetch('/ai/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', Authorization: 'Bearer ' + f.owner.token }, body: '{}' });
  assert.equal(refused.status, 403);
  console.log('ok  another website is refused');

  // the burst limit binding: 30 a minute per person, so the 31st and later are told to wait
  fake.set(() => text('Hello.'));
  let slowed = 0;
  for (let i = 0; i < 34; i++) { const r = await post({ text: 'Hello', clientTurnId: '00000000-0000-4000-9000-0000000001' + String(i).padStart(2, '0') }); if (r.status === 429) slowed += 1; await r.arrayBuffer(); }
  assert.ok(slowed >= 1, 'the rate limiter never answered 429');
  console.log('ok  burst limit: ' + slowed + ' of 34 quick requests were told to wait');
} catch (e) { failed = e; console.error('FAILED', e); }
finally { await worker.stop(); await fake.close(); await stack.close(); }
process.exit(failed ? 1 : 0);
