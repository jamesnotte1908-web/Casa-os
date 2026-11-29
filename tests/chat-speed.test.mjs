// How long the owner waits. None of this changes what the model reads or writes: it is about what happens around it.
//   1. A card is sent to the browser the moment it is stored, not after the assistant has written its closing words.
//   2. Lookups asked for in one step run side by side, and their results go back in the order they were asked.
//   3. Usage is counted and written without the owner waiting for it, and nothing is lost.
//   4. Every answer says where its time went (model, database, photo), so a slow answer can be explained.
// The speed of the model itself is not measured here; that needs the real model (npm run evals:live).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults } from './stack/fake-anthropic.mjs';

let t, f;
before(async () => { t = await chatStack({ name: 'speed' }); f = t.f; });
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timed out waiting for ' + what)), ms))]);

test('the card reaches the browser before the assistant has finished its closing words', async () => {
  let cardSeen; const seen = new Promise(r => { cardSeen = r; });
  let closingAsked = false;
  t.fake.set(async (body, i) => {
    if (i === 1) return calls([use('propose_expense', { action: 'create', target_id: '', set: set({ amount: '120', vendor: 'Gardener', category: 'garden', method: 'cash' }), summary: 'Gardener, €120 cash' })]);
    closingAsked = true;
    await withTimeout(seen, 4000, 'the card line (it only arrived with the final answer)'); // the closing words wait until the browser HAS the card
    return text('Here is the expense for the gardener. Check it and confirm.');
  });
  const res = await t.post({ workspaceId: f.ws, chatId: f.villa.sol, text: 'I paid the gardener 120 in cash', today: '2026-11-29', lang: 'en', clientTurnId: t.uuid() }, { raw: true, headers: { Accept: 'application/x-ndjson' } });
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; const lines = [];
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true }); const parts = buf.split('\n'); buf = parts.pop();
    for (const p of parts.filter(Boolean)) { const o = JSON.parse(p); lines.push(o); if (o.type === 'proposal') cardSeen(o); }
  }
  await t.settle();
  const types = lines.map(l => l.type);
  assert.ok(closingAsked, 'the model was asked for its closing words');
  assert.ok(types.indexOf('proposal') > 0 && types.indexOf('proposal') < types.indexOf('final'), 'order of lines: ' + types.join(', '));
  const early = lines.find(l => l.type === 'proposal').proposal, last = lines[lines.length - 1];
  assert.equal(last.status, 200); assert.equal(last.proposals.length, 1);
  assert.equal(early.id, last.proposals[0].id, 'the early card and the final card are the same stored proposal');
  assert.deepEqual([early.tool, early.status, early.card.title], ['propose_expense', 'pending', 'Expense']);
  assert.equal(early.before, undefined, 'the stored snapshot stays on the server');
  assert.equal((await t.stack.sql('select count(*)::int n from assistant_proposals where id = $1 and status = $2', [early.id, 'pending'])).rows[0].n, 1, 'and it is real: it is in the database');
  assert.ok(last.timing.first_card_ms !== null && last.timing.first_card_ms <= last.timing.total_ms);
});

test('a refused card is not sent early', async () => {
  t.fake.set(async (body, i) => i === 1 ? calls([use('propose_payment', { action: 'record', target_id: '00000000-0000-4000-8000-00000000dead', set: set({ amount: '500' }), summary: 'Payment' })]) : text('Which stay is the 500 for?'));
  const res = await t.post({ workspaceId: f.ws, chatId: 'all', text: 'Got 500 cash', today: '2026-11-29', lang: 'en', clientTurnId: t.uuid() }, { raw: true, headers: { Accept: 'application/x-ndjson' } });
  const lines = (await res.text()).trim().split('\n').map(l => JSON.parse(l));
  await t.settle();
  assert.deepEqual(lines.filter(l => l.type === 'proposal'), []);
  assert.deepEqual(lines[lines.length - 1].proposals, []);
});

test('lookups asked for in one step run side by side, and the results go back in the order asked', async () => {
  // count how many lookups are on their way to the database at the same moment
  const real = globalThis.fetch; let now = 0, most = 0; const order = [];
  globalThis.fetch = async (url, init) => {
    const m = String(typeof url === 'string' ? url : url.url).match(/\/rpc\/(assistant_find_[a-z]+|get_totals)/);
    if (!m) return real(url, init);
    now += 1; most = Math.max(most, now); order.push(m[1]);
    try { await new Promise(r => setTimeout(r, 40)); return await real(url, init); } finally { now -= 1; }
  };
  let results = null;
  try {
    const r = await t.say('Give me the picture for Smith', [
      () => calls([use('find_stays', { query: 'Smith' }), use('find_contacts', { query: 'Bob' }), use('find_expenses', { query: 'pool' }), use('get_totals', { period: 'this_year', villa_id: '' })]),
      body => { results = lastResults(body); return text('Here is what I found.'); }
    ]);
    assert.equal(r.status, 200); assert.equal(r.reply, 'Here is what I found.');
    assert.equal(r.timing.model_ms.length, 2, 'one figure per model call');
  } finally { globalThis.fetch = real; }
  assert.equal(order.length, 4, 'every lookup ran once: ' + order.join(', '));
  assert.ok(most >= 3, 'lookups in flight at the same moment: ' + most);
  assert.equal(results.length, 4, 'all results in one message');
  assert.match(String(results[0].content), /Smith/); assert.match(String(results[1].content), /Bob/); assert.match(String(results[3].content), /booked|received|Income/i);
});

test('cards of one step are still written one after another, in the order asked', async () => {
  const r = await t.say('I paid the pool man 80 and the cleaner 60, both cash', [
    () => calls([use('propose_expense', { action: 'create', target_id: '', set: set({ amount: '80', vendor: 'Pool man', category: 'pool', method: 'cash' }), summary: 'Pool man, €80' }),
      use('propose_expense', { action: 'create', target_id: '', set: set({ amount: '60', vendor: 'Cleaner', category: 'cleaning', method: 'cash' }), summary: 'Cleaner, €60' })]),
    () => text('Two expenses. Check them and confirm.')
  ], { chat: f.villa.sol });
  assert.deepEqual(r.proposals.map(p => p.summary), ['Pool man, €80', 'Cleaner, €60']);
  const rows = (await t.stack.sql('select summary from assistant_proposals where turn_id = $1 order by created_at, id', [r.turnId])).rows.map(x => x.summary);
  assert.deepEqual(rows.slice().sort(), ['Cleaner, €60', 'Pool man, €80']);
});

test('usage is written for every model call although nobody waits for it', async () => {
  const r = await t.say('What is still owed?', [() => calls([use('find_stays', { owing_only: true })]), () => text('Nothing is owed.')]);
  assert.equal(r.usage.calls, 2);
  const logged = (await t.stack.sql('select count(*)::int n, coalesce(sum(input_tokens), 0)::int tokens from ai_usage where turn_id = $1', [r.turnId])).rows[0];
  assert.equal(logged.n, 2, 'both calls are in the usage table by the time the answer is back');
  assert.equal(logged.tokens, r.usage.input_tokens);
});

test('every answer says where its time went', async () => {
  const r = await t.say('Thanks!', [() => text('You are welcome.')]);
  const tm = r.timing;
  assert.deepEqual(Object.keys(tm).sort(), ['first_card_ms', 'model_ms', 'photo_ms', 'setup_ms', 'tools_ms', 'total_ms']);
  assert.equal(tm.model_ms.length, 1); assert.equal(tm.first_card_ms, null);
  assert.ok(tm.total_ms >= tm.setup_ms + tm.model_ms[0], JSON.stringify(tm));
});
