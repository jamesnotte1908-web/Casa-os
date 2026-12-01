// Phase 3 and 6: who may use the new assistant, what a call costs, and what happens when the model fails.
// Scripted model, real local database. "No model call" is counted on the stand-in for the Claude API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack, ORIGIN } from './helpers/chat.mjs';
import { text, use, calls, msg, lastResults } from './stack/fake-anthropic.mjs';

let t, f;
before(async () => { t = await chatStack({ name: 'access' }); f = t.f; });
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const never = () => { throw new Error('the model must not be called'); };
const turnCount = async () => (await t.stack.sql('select count(*)::int n from assistant_turns where workspace_id = $1', [f.ws])).rows[0].n;

test('who may call: a login, an allowed website, a member; anyone else is refused before any model call', async () => {
  const noToken = await t.say('Hello', [never], { token: null });
  assert.equal(noToken.status, 401); assert.equal(noToken.modelCalls, 0);
  const forged = await t.say('Hello', [never], { token: 'not.a.token' });
  assert.equal(forged.status, 401); assert.equal(forged.modelCalls, 0);
  const elsewhere = await t.say('Hello', [never], { origin: 'https://evil.example' });
  assert.equal(elsewhere.status, 403); assert.equal(elsewhere.modelCalls, 0);
  const stranger = await t.say('What is owed?', [never], { token: f.stranger.token });
  assert.equal(stranger.status, 403); assert.equal(stranger.modelCalls, 0);
  assert.equal(stranger.error, 'You are not a member of this workspace.');
  // a villa of another workspace is not a chat here
  const wrongChat = await t.say('Hello', [never], { chat: f.otherHouse });
  assert.equal(wrongChat.status, 400); assert.equal(wrongChat.modelCalls, 0);
  const tooLong = await t.say('x'.repeat(4001), [never]);
  assert.equal(tooLong.status, 413); assert.equal(tooLong.modelCalls, 0);
  const empty = await t.say('   ', [never]);
  assert.equal(empty.status, 400);
  assert.equal(await turnCount(), 0, 'none of these left a turn behind');
});

test('the switch: the new assistant answers only where it is switched on for the workspace', async () => {
  await t.stack.sql('update workspace_admin set assistant_v2 = false where workspace_id = $1', [f.ws]);
  const off = await t.say('Hello', [never]);
  assert.equal(off.status, 409); assert.equal(off.code, 'switched_off'); assert.equal(off.modelCalls, 0);
  await t.stack.sql('update workspace_admin set assistant_v2 = true where workspace_id = $1', [f.ws]);
  const on = await t.say('Hello', [() => text('Hello.')]);
  assert.equal(on.status, 200); assert.equal(on.reply, 'Hello.');
});

test('every model call is logged with its tokens and its cost', async () => {
  await t.stack.sql('delete from ai_usage');
  const r = await t.say('What does Bob have open?', [
    () => calls([use('find_jobs', { assignee: 'Bob' })], null, { input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 7000, cache_read_input_tokens: 0 }),
    () => text('Bob has two jobs open.', { input_tokens: 500, output_tokens: 40, cache_creation_input_tokens: 0, cache_read_input_tokens: 8000 })]);
  const rows = (await t.stack.sql('select kind, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_microusd::int cost, user_id, turn_id from ai_usage order by id')).rows;
  assert.equal(rows.length, 2);
  // claude-sonnet-5-5: $2 in, $10 out, $2.50 cache write, $0.10 cache read per million tokens = the same numbers in millionths of a dollar per token
  assert.deepEqual([rows[0].kind, rows[0].model, rows[0].cost], ['chat', 'claude-sonnet-5-5', 1000 * 2 + 100 * 10 + 7000 * 2.5]);
  assert.equal(rows[1].cost, 500 * 2 + 40 * 10 + 8000 * 0.1);
  assert.ok(rows.every(x => x.user_id === f.owner.id && x.turn_id === r.turnId));
  assert.deepEqual([r.usage.calls, r.usage.cost_microusd], [2, 20500 + 2200]);
  const sum = await t.stack.rpc(f.owner.token, 'assistant_usage_summary', { p_workspace: f.ws });
  // the month is the real one (the usage rows carry the database's own clock); a fixed '2026-11' failed on 1 December
  const thisMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' }).format(new Date());
  assert.deepEqual([sum.cap_cents, sum.this_month, sum.months.length], [2000, thisMonth, 1]);
  assert.deepEqual([sum.months[0].calls, sum.months[0].cost_cents, sum.months[0].output_tokens], [2, 3, 140], '22,700 millionths of a dollar is shown as 3 cents (rounded up)');
  await assert.rejects(t.stack.rpc(f.stranger.token, 'assistant_usage_summary', { p_workspace: f.ws }));
});

test('the monthly cap: at the limit the assistant says so and no model is called; a new month starts fresh', async () => {
  await t.stack.sql('delete from ai_usage');
  await t.stack.sql('update workspace_admin set ai_monthly_cap_usd_cents = 100 where workspace_id = $1', [f.ws]); // $1.00
  await t.stack.sql("insert into ai_usage (workspace_id, user_id, kind, model, cost_microusd) values ($1, $2, 'chat', 'claude-sonnet-5-5', 999999)", [f.ws, f.owner.id]);
  const under = await t.say('Hello', [() => text('Hello.', { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0 })]);
  assert.equal(under.reply, 'Hello.', '$0.999999 used of $1.00: still under');
  const before = await turnCount();
  const over = await t.say('Add a booking for the Parkers', [never]);
  assert.equal(over.status, 200); assert.equal(over.limit, 'reached'); assert.equal(over.modelCalls, 0);
  assert.match(over.reply, /reached this month's limit/); assert.deepEqual(over.proposals, []);
  assert.equal(await turnCount(), before, 'nothing was started');
  // last month's spending does not count
  await t.stack.sql("update ai_usage set created_at = created_at - interval '40 days'");
  const fresh = await t.say('Hello', [() => text('Hello again.')]);
  assert.equal(fresh.reply, 'Hello again.');
  await t.stack.sql('update workspace_admin set ai_monthly_cap_usd_cents = 2000 where workspace_id = $1', [f.ws]);
  await t.stack.sql('delete from ai_usage');
});

test('a viewer may ask but cannot get a card; a manager can', async () => {
  let saw = '';
  const v = await t.say('Add 120 for the gardener', [
    body => { assert.match(body.system[1].text, /THIS PERSON MAY ONLY LOOK/); return calls([use('propose_expense', { action: 'create', target_id: '', set: set({ amount: '120', category: 'garden', villa: 'shared' }), summary: 'Gardener €120' })]); },
    body => { saw = String(lastResults(body)[0].content); return text('Changes need the owner or someone with edit rights.'); }], { token: f.viewer.token });
  assert.match(saw, /^REJECTED: This person may look but not change things/);
  assert.deepEqual(v.proposals, []);
  const look = await t.say('What is owed?', [() => calls([use('find_stays', { owing_only: true })]), body => { assert.match(String(lastResults(body)[0].content), /Familie Müller/); return text('The Müllers still owe €7,000.'); }], { token: f.viewer.token });
  assert.equal(look.reply, 'The Müllers still owe €7,000.');
  const m = await t.say('Add 120 for the gardener', [
    () => calls([use('propose_expense', { action: 'create', target_id: '', set: set({ amount: '120', category: 'garden', villa: 'shared' }), summary: 'Gardener €120' })]), () => text('Here is the card.')], { token: f.manager.token });
  assert.equal(m.proposals.length, 1);
  // the viewer cannot confirm the manager's card either
  const tried = await t.confirm(m.proposals[0].id, f.viewer);
  assert.deepEqual([tried.ok, tried.code], [false, 'not_found'], 'a viewer cannot even take the card to change it');
  assert.equal((await t.confirm(m.proposals[0].id, f.stranger)).ok, false);
  assert.equal((await t.stack.sql("select count(*)::int n from expenses where vendor is null and gross_cents = 12000")).rows[0].n, 0);
  assert.deepEqual((await t.pendingCards()).map(c => c.summary), ['Gardener €120'], 'the card is still waiting, untouched');
  await t.stack.rpc(f.manager.token, 'dismiss_proposal', { p_id: m.proposals[0].id });
});

test('the same message sent twice runs once', async () => {
  const id = t.uuid();
  const a = await t.say('Add 80 for cleaning supplies', [
    () => calls([use('propose_expense', { action: 'create', target_id: '', set: set({ amount: '80', category: 'cleaning', villa: 'shared' }), summary: 'Cleaning supplies €80' })]), () => text('Here is the card.')], { clientTurnId: id });
  assert.equal(a.proposals.length, 1);
  const again = await t.say('Add 80 for cleaning supplies', [never], { clientTurnId: id });
  assert.equal(again.status, 200); assert.equal(again.repeat, true); assert.equal(again.modelCalls, 0);
  assert.equal(again.turnId, a.turnId); assert.equal(again.reply, a.reply);
  assert.deepEqual(again.proposals.map(p => p.id), [a.proposals[0].id]);
  assert.equal((await t.stack.sql("select count(*)::int n from assistant_proposals where summary = 'Cleaning supplies €80'")).rows[0].n, 1);
  // a second tap while the first is still running is told to wait, and starts nothing
  const id2 = t.uuid(); let release; const gate = new Promise(r => { release = r; });
  t.fake.set(async () => { await gate; return text('Done thinking.'); });
  const body = { workspaceId: f.ws, chatId: 'all', text: 'Hello', today: '2026-11-29', lang: 'en', clientTurnId: id2 };
  const first = t.post(body);
  await new Promise(r => setTimeout(r, 150));
  const second = await t.post(body);
  assert.equal(second.status, 409); assert.equal(second.code, 'running');
  release();
  assert.equal((await first).reply, 'Done thinking.');
  assert.equal(t.fake.requests.length, 1);
  // someone else's request id is not an echo of mine: ids are per user
  const other = await t.say('Hello', [() => text('Hello manager.')], { clientTurnId: id, token: f.manager.token });
  assert.equal(other.reply, 'Hello manager.'); assert.notEqual(other.turnId, a.turnId);
  await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: a.proposals[0].id });
});

test('when the model fails, the owner gets a plain sentence and nothing half-done is kept', async () => {
  const status = (code, type) => ({ __status: code, body: { type: 'error', error: { type, message: type } } });
  const id = t.uuid();
  const busy = await t.say('Words that fail the first time', [() => status(529, 'overloaded_error'), () => status(529, 'overloaded_error'), () => status(529, 'overloaded_error')], { clientTurnId: id });
  assert.equal(busy.status, 503); assert.match(busy.error, /busy right now.*Your words are kept/);
  assert.equal(busy.modelCalls, 3, 'the SDK tried three times');
  const row = async () => (await t.stack.sql('select status, error, reply from assistant_turns where id = $1', [busy.turnId])).rows[0];
  assert.equal((await row()).status, 'error');
  // the failed turn is not replayed to the model as if it had been answered
  const next = await t.say('Hello again', [body => { if (/fail the first time/.test(JSON.stringify(body.messages))) return text('LEAK'); return text('Hello.'); }]);
  assert.equal(next.reply, 'Hello.');
  // trying again with the same request id runs it again (it is not answered with the old failure)
  const retry = await t.say('Words that fail the first time', [() => text('Second time lucky.')], { clientTurnId: id });
  assert.deepEqual([retry.status, retry.reply, retry.turnId, retry.repeat], [200, 'Second time lucky.', busy.turnId, undefined]);
  assert.deepEqual(await row(), { status: 'done', error: null, reply: 'Second time lucky.' });
  // the model fails AFTER a card was stored: the owner gets the card, not an error, so a retry cannot make it twice
  const half = await t.say('Add 45 for light bulbs', [
    () => calls([use('propose_expense', { action: 'create', target_id: '', set: set({ amount: '45', category: 'maintenance_repairs', villa: 'shared' }), summary: 'Light bulbs €45' })]),
    () => status(529, 'overloaded_error'), () => status(529, 'overloaded_error'), () => status(529, 'overloaded_error')]);
  assert.deepEqual([half.status, half.reply, half.proposals.length], [200, 'Here is the card. Check it and tap Confirm to save it.', 1]);
  await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: half.proposals[0].id });
  const key = await t.say('Hello', [() => status(401, 'authentication_error')]);
  assert.equal(key.status, 500); assert.match(key.error, /not set up correctly/);
  assert.doesNotMatch(JSON.stringify([key.error, key.reply, key.proposals]), /test-key/, 'the key never reaches the browser');
  // a refusal is a stop reason, not an error: it is checked before any content is read
  const refused = await t.say('Something odd', [() => msg([], 'refusal')]);
  assert.equal(refused.status, 200); assert.match(refused.reply, /can't help with that one/); assert.deepEqual(refused.proposals, []);
  // an answer cut off in the middle of a tool call must not run that call
  const cut = await t.say('Cancel the Ricci booking', [() => msg([use('find_stays', { query: 'Ricci' })], 'max_tokens'), never]);
  assert.match(cut.reply, /more steps than I am allowed/); assert.equal(cut.modelCalls, 1);
});

test('an API that does not take the fallback beta gets the plain request instead', async () => {
  let n = 0;
  const r = await t.say('Hello', [
    body => { n += 1; assert.equal(body.fallbacks, 'default'); return { __status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'Unexpected value(s) `server-side-fallback-2026-07-01` for the `anthropic-beta` header.' } } }; },
    body => { n += 1; assert.equal(body.fallbacks, undefined); return text('Hello.'); }]);
  assert.equal(r.reply, 'Hello.'); assert.equal(n, 2);
  assert.equal(r.requests[1].headers['anthropic-beta'], undefined);
  const later = await t.say('Hello', [body => { assert.equal(body.fallbacks, undefined, 'it is not tried again'); return text('Hi.'); }]);
  assert.equal(later.reply, 'Hi.');
  const off = await t.say('Hello', [body => { assert.equal(body.fallbacks, undefined); return text('Hi.'); }], { env: { ANTHROPIC_FALLBACKS: 'off' } });
  assert.equal(off.reply, 'Hi.');
});

test('with Accept: application/x-ndjson the browser gets a line per step, then the result', async () => {
  t.fake.set(async (body, i) => i === 1 ? calls([use('get_totals', { period: 'this_year', villa_id: '' })]) : text('Here are the totals.'));
  const res = await t.post({ workspaceId: f.ws, chatId: 'all', text: 'How was this year?', today: '2026-11-29', lang: 'en', clientTurnId: t.uuid() }, { raw: true, headers: { Accept: 'application/x-ndjson' } });
  assert.equal(res.status, 200); assert.match(res.headers.get('Content-Type'), /application\/x-ndjson/);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const lines = (await res.text()).trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(lines.slice(0, -1).map(l => l.type), ['status', 'status']);
  assert.match(lines[1].text, /Adding up the accounts/);
  const last = lines[lines.length - 1];
  assert.deepEqual([last.type, last.status, last.reply], ['final', 200, 'Here are the totals.']);
  await t.settle();
});

test('old turns leave the request and are folded into a summary; the last twelve are replayed', async () => {
  const chat = f.villa.roca;
  for (let i = 1; i <= 24; i++) await t.say('Message number ' + i, [() => text('Answer number ' + i)], { chat });
  const usage = (await t.stack.sql("select count(*)::int n from ai_usage where kind = 'summary'")).rows[0].n;
  assert.equal(usage, 1, 'one summary call, logged as such');
  let seen = null;
  const r = await t.say('And now?', [body => { seen = body; return text('Now.'); }], { chat });
  assert.equal(r.summaryRequests.length, 0, 'the next summary waits for twelve more old turns');
  assert.match(seen.system[1].text, /Earlier: bookings and expenses were discussed\./);
  const flat = JSON.stringify(seen.messages);
  assert.equal(seen.messages.length, 12 * 2 + 1);
  assert.match(flat, /Message number 13"/); assert.doesNotMatch(flat, /Message number 12"/);
  // the summary request holds the old turns as data, and asks for no tools
  const first = (await t.stack.sql("select count(*)::int n from assistant_turns where chat_id = $1", [chat])).rows[0].n;
  assert.equal(first, 25);
  // another chat does not see this one's summary or turns
  let other = null;
  await t.say('Hello', [body => { other = body; return text('Hello.'); }], { chat: f.villa.blanca });
  assert.doesNotMatch(JSON.stringify(other), /Message number|Earlier: bookings/);
});

test('the usage log can only grow: a negative row is refused, so nobody can log their way under the cap', async () => {
  await t.stack.sql('delete from ai_usage');
  await assert.rejects(t.stack.rpc(f.owner.token, 'assistant_log_usage', { p: { workspace_id: f.ws, kind: 'chat', model: 'x', cost_microusd: -5000000 } }));
  await assert.rejects(t.stack.rpc(f.owner.token, 'assistant_log_usage', { p: { workspace_id: f.ws, kind: 'chat', model: 'x', input_tokens: -1 } }));
  await assert.rejects(t.stack.rpc(f.stranger.token, 'assistant_log_usage', { p: { workspace_id: f.ws, kind: 'chat', model: 'x', cost_microusd: 1 } }), 'a stranger cannot write to this workspace\'s log');
  assert.equal((await t.stack.sql('select count(*)::int n from ai_usage')).rows[0].n, 0);
  // the short check the voice endpoint uses
  assert.deepEqual(await t.stack.rpc(f.owner.token, 'casa_ai_allowed', { p_workspace: f.ws }), { member: true, can_write: true, over: false });
  assert.deepEqual(await t.stack.rpc(f.viewer.token, 'casa_ai_allowed', { p_workspace: f.ws }), { member: true, can_write: false, over: false });
  assert.deepEqual(await t.stack.rpc(f.stranger.token, 'casa_ai_allowed', { p_workspace: f.ws }), { member: false });
  await t.stack.sql("insert into ai_usage (workspace_id, user_id, kind, model, cost_microusd) values ($1, $2, 'transcribe', 'gemini', 20000000)", [f.ws, f.owner.id]); // $20.00 = the default cap
  assert.equal((await t.stack.rpc(f.owner.token, 'casa_ai_allowed', { p_workspace: f.ws })).over, true);
  await t.stack.sql('delete from ai_usage');
});

test('Phase 5: in a ten-message conversation, message ten still has message two and what became of its card', async () => {
  const chat = f.villa.sol;
  const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
  await t.say('Morning', [() => text('Good morning.')], { chat });
  const two = await t.say('The pool man said the pump at Villa Sol is making a grinding noise', [
    () => calls([use('propose_job', { action: 'create', target_id: '', set: set({ title: 'Check the grinding pool pump' }), summary: 'Job: check the pool pump' })]), () => text('Here is a job card for the pump.')], { chat });
  await t.confirm(two.proposals[0].id);
  for (let i = 3; i <= 9; i++) await t.say('Something else, number ' + i, [() => text('Noted, number ' + i + '.')], { chat });
  let ten = null;
  const r = await t.say('About the noise I mentioned earlier: who should look at it?', [body => { ten = body; return text('You said the pool man reported a grinding noise from the pump at Villa Sol. The job for it is saved.'); }], { chat });
  const flat = ten.messages.map(m => m.content);
  assert.equal(ten.messages.length, 9 * 2 + 1, 'nine earlier turns and this message');
  assert.equal(flat[2], 'The pool man said the pump at Villa Sol is making a grinding noise', 'message two, word for word');
  assert.equal(flat[4], '[App: the card "Job: check the pool pump" was CONFIRMED by the owner and is saved.]\n\nSomething else, number 3', 'and the outcome of its card, on the message that followed');
  assert.equal(flat[flat.length - 1], 'About the noise I mentioned earlier: who should look at it?');
  assert.match(r.reply, /grinding noise/);
  assert.equal(r.summaryRequests.length, 0, 'ten messages fit in the window; nothing was summarised away');
  await t.stack.rpc(f.owner.token, 'undo_proposal', { p_id: two.proposals[0].id });
});
