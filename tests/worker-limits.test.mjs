// Phase 6: the voice endpoint and the old assistant count toward the monthly cap, and every endpoint has a burst limit.
// (The new /ai/chat does its own check in one database call: tests/chat-access.test.mjs.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNet, call, settle, intakeBody, WS, SB } from './helpers/worker.mjs';

const voice = { workspaceId: WS, mime: 'audio/webm', data: 'AAAA' };
const rpcCalls = (net, fn) => net.calls.filter(c => c.url === SB + '/rest/v1/rpc/' + fn);

test('over the monthly cap: voice and the old assistant answer "limit reached" and call no model', async () => {
  const net = fakeNet({ member: false, rpc: { casa_ai_allowed: () => ({ member: true, can_write: true, over: true }) } });
  try {
    for (const [path, body] of [['/ai/transcribe', voice], ['/ai/intake', intakeBody('hello')]]) {
      const r = await call(path, body);
      assert.equal(r.status, 402, path); assert.equal(r.json.code, 'limit_reached');
      assert.match(r.json.error, /reached this month's limit/);
    }
    assert.equal(net.model().length, 0); assert.equal(net.to('https://generativelanguage.googleapis.com/').length, 0);
    assert.deepEqual(rpcCalls(net, 'casa_ai_allowed').map(c => c.body), [{ p_workspace: WS }, { p_workspace: WS }]);
    assert.equal(rpcCalls(net, 'casa_ai_allowed')[0].headers.authorization, 'Bearer tok', 'asked with the caller\'s own login');
  } finally { net.restore(); }
});

test('the database decides membership once it can; a non-member is refused before any model', async () => {
  const net = fakeNet({ member: true, rpc: { casa_ai_allowed: () => ({ member: false }) } }); // the old lookup would have said yes
  try {
    assert.equal((await call('/ai/transcribe', voice)).status, 403);
    assert.equal((await call('/ai/intake', intakeBody('hello'))).status, 403);
    assert.equal(net.model().length, 0); assert.equal(net.to('https://generativelanguage.googleapis.com/').length, 0);
  } finally { net.restore(); }
});

test('under the cap: the call goes through and its cost is written to the usage log', async () => {
  const logged = [];
  const net = fakeNet({ rpc: { casa_ai_allowed: () => ({ member: true, can_write: true, over: false }), assistant_log_usage: body => { logged.push(body.p); return null; } } });
  try {
    const v = await call('/ai/transcribe', voice);
    assert.equal(v.status, 200); assert.equal(v.json.text, 'hola');
    const i = await call('/ai/intake', intakeBody('hello'));
    assert.equal(i.status, 200);
    await settle();
    assert.equal(logged.length, 2);
    // Gemini: 5 tokens in at $0.30 and 1 out at $2.50 per million = 1.5 + 2.5 = 4 millionths of a dollar
    assert.deepEqual([logged[0].workspace_id, logged[0].kind, logged[0].input_tokens, logged[0].output_tokens, logged[0].cost_microusd], [WS, 'transcribe', 5, 1, 4]);
    assert.match(logged[0].model, /gemini/);
    // the old assistant on claude-sonnet-4-6: 100 in at $3 and 20 out at $15 per million = 300 + 300
    assert.deepEqual([logged[1].kind, logged[1].model, logged[1].input_tokens, logged[1].output_tokens, logged[1].cost_microusd], ['legacy', 'claude-sonnet-4-6', 100, 20, 600]);
  } finally { net.restore(); }
});

test('before the migrations (no such database function) the endpoints work exactly as before', async () => {
  const net = fakeNet({ member: true });
  try {
    assert.equal((await call('/ai/transcribe', voice)).status, 200);
    await settle();
    assert.equal(rpcCalls(net, 'assistant_log_usage').length, 0, 'nothing is logged where there is no log');
  } finally { net.restore(); }
  const out = fakeNet({ member: false });
  try { assert.equal((await call('/ai/transcribe', voice)).status, 403); } finally { out.restore(); }
});

test('burst limit: past the limit a person gets "wait a minute" and nothing is called; others are not affected', async () => {
  const seen = {};
  const AI_LIMITER = { limit: async ({ key }) => { seen[key] = (seen[key] || 0) + 1; return { success: seen[key] <= 2 }; } };
  const other = { id: '00000000-0000-4000-8000-0000000000a2', email: 'second@example.com' };
  let net = fakeNet({ member: true });
  try {
    assert.equal((await call('/ai/transcribe', voice, { env: { AI_LIMITER } })).status, 200);
    assert.equal((await call('/ai/intake', intakeBody('hello'), { env: { AI_LIMITER } })).status, 200);
    const before = net.calls.length;
    for (const path of ['/ai/transcribe', '/ai/intake', '/ai/chat']) {
      const r = await call(path, path === '/ai/transcribe' ? voice : intakeBody('hello'), { env: { AI_LIMITER } });
      assert.equal(r.status, 429, path); assert.equal(r.json.code, 'slow_down'); assert.match(r.json.error, /Wait a minute and try again\. Your words are kept\./);
    }
    assert.deepEqual(net.calls.slice(before).map(c => c.url), [SB + '/auth/v1/user', SB + '/auth/v1/user', SB + '/auth/v1/user'], 'only the login was checked: no database, no model');
  } finally { net.restore(); }
  net = fakeNet({ member: true, user: other });
  try { assert.equal((await call('/ai/transcribe', voice, { env: { AI_LIMITER } })).status, 200, 'the limit is per person'); } finally { net.restore(); }
  // a limiter that breaks never locks the owner out
  net = fakeNet({ member: true });
  try { assert.equal((await call('/ai/transcribe', voice, { env: { AI_LIMITER: { limit: async () => { throw new Error('limiter down'); } } } })).status, 200); } finally { net.restore(); }
});
