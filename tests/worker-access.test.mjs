// Fix 16 (Phase 1 part): the Worker checks who is calling before it spends anything.
//   - a request from another website is refused        - a signed-in person who is not a member of the workspace is refused
//   - an oversized photo, PDF or recording is refused  - none of these reaches the model
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNet, call, intakeBody, WS, SB, ORIGIN } from './helpers/worker.mjs';

test('a normal request from the site by a member reaches the model', async () => {
  const net = fakeNet();
  try {
    const r = await call('/ai/intake', intakeBody('hello'));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(net.model().length, 1);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  } finally { net.restore(); }
});

test('another origin is refused and nothing is called', async () => {
  for (const origin of ['https://evil.example', 'https://casa.test.evil.example', null]) {
    const net = fakeNet();
    try {
      const r = await call('/ai/intake', intakeBody('hello'), { origin });
      assert.equal(r.status, 403, String(origin));
      assert.equal(net.calls.length, 0, 'no outgoing request for origin ' + origin);
      assert.notEqual(r.headers.get('Access-Control-Allow-Origin'), origin || '*');
    } finally { net.restore(); }
  }
});

test('/health and the browser preflight still answer', async () => {
  const net = fakeNet();
  try {
    assert.equal((await call('/health', null, { method: 'GET', origin: null, token: null })).status, 200);
    assert.equal((await call('/ai/intake', null, { method: 'OPTIONS' })).status, 204);
  } finally { net.restore(); }
});

test('no token, or a token Supabase rejects: 401 and no model call', async () => {
  let net = fakeNet();
  try { assert.equal((await call('/ai/intake', intakeBody('hello'), { token: null })).status, 401); assert.equal(net.model().length, 0); } finally { net.restore(); }
  net = fakeNet({ user: null });
  try { assert.equal((await call('/ai/intake', intakeBody('hello'))).status, 401); assert.equal(net.model().length, 0); } finally { net.restore(); }
});

test('a signed-in account that is not a member of the workspace is refused, with no model call', async () => {
  const net = fakeNet({ member: false });
  try {
    const r = await call('/ai/intake', intakeBody('hello'));
    assert.equal(r.status, 403);
    assert.equal(net.model().length, 0);
    const q = net.to(SB + '/rest/v1/members')[0];
    assert.ok(q, 'membership was looked up');
    assert.equal(q.headers.authorization, 'Bearer tok', 'with the caller\'s own token, so row-level security decides');
    assert.match(q.url, new RegExp('workspace_id=eq\\.' + WS));
  } finally { net.restore(); }
});

test('the workspace owner counts as a member even without a member row', async () => {
  const net = fakeNet({ member: false, owner: true });
  try { assert.equal((await call('/ai/intake', intakeBody('hello'))).status, 200); } finally { net.restore(); }
});

test('a missing or malformed workspace id is refused before any lookup', async () => {
  for (const workspaceId of [undefined, '', 'not-a-uuid', WS + ')or(1.eq.1']) {
    const net = fakeNet();
    try {
      const r = await call('/ai/intake', intakeBody('hello', { workspaceId }));
      assert.equal(r.status, 400, String(workspaceId));
      assert.equal(net.to(SB + '/rest/v1/').length, 0);
      assert.equal(net.model().length, 0);
    } finally { net.restore(); }
  }
});

test('voice transcription has the same checks', async () => {
  let net = fakeNet({ member: false });
  try { assert.equal((await call('/ai/transcribe', { workspaceId: WS, mime: 'audio/webm', data: 'AAAA' })).status, 403); } finally { net.restore(); }
  net = fakeNet();
  try { const r = await call('/ai/transcribe', { workspaceId: WS, mime: 'audio/webm', data: 'AAAA' }); assert.equal(r.status, 200); assert.equal(r.json.text, 'hola'); } finally { net.restore(); }
});

test('files over the size limit are refused with 413 and never sent to a model', async () => {
  const mb = n => 'A'.repeat(Math.ceil(n * 1024 * 1024 * 4 / 3));
  const cases = [
    ['/ai/intake', intakeBody('photo', { image: { mime: 'image/jpeg', data: mb(6.5) } })],
    ['/ai/intake', intakeBody('pdf', { image: { mime: 'application/pdf', data: mb(8.5) } })],
    ['/ai/transcribe', { workspaceId: WS, mime: 'audio/webm', data: mb(10.5) }]
  ];
  for (const [path, body] of cases) {
    const net = fakeNet();
    try {
      const r = await call(path, body);
      assert.equal(r.status, 413, path);
      assert.equal(net.model().length + net.to('https://generativelanguage').length, 0);
    } finally { net.restore(); }
  }
  // a file type the assistant cannot read
  const net = fakeNet();
  try { assert.equal((await call('/ai/intake', intakeBody('x', { image: { mime: 'application/zip', data: 'AAAA' } }))).status, 415); } finally { net.restore(); }
});

// ---- the wait before the old assistant's model call (James: "latency is very high") ----
test('before migration 052: the missing database function is asked for once, not on every message', async () => {
  const net = fakeNet(); // no database functions: a database before the migrations
  const env = { SUPABASE_URL: SB, CASA_FN_MEMO_MS: '300000' };
  try {
    for (const text of ['hello', 'and again', 'third']) assert.equal((await call('/ai/intake', intakeBody(text), { env })).status, 200);
    assert.equal(net.to(SB + '/rest/v1/rpc/casa_ai_allowed').length, 1, 'one wasted trip, then remembered');
    assert.equal(net.to(SB + '/rest/v1/members').length, 3, 'membership itself is still checked on every message');
    assert.equal(net.model().length, 3);
  } finally { net.restore(); }
  // and a person who is not a member is still refused while the answer is remembered
  const out = fakeNet({ member: false });
  try { assert.equal((await call('/ai/intake', intakeBody('hello'), { env })).status, 403); assert.equal(out.model().length, 0); assert.equal(out.to(SB + '/rest/v1/rpc/casa_ai_allowed').length, 0); } finally { out.restore(); }
});

test('what the old assistant reads is fetched while membership is checked, not after it', async () => {
  const net = fakeNet();
  try {
    assert.equal((await call('/ai/intake', intakeBody('hello'))).status, 200);
    const order = net.calls.map(c => c.url.replace(SB, '').split('?')[0]);
    const at = name => order.findIndex(u => u.endsWith('/' + name));
    assert.ok(at('memories') > 0 && at('chat_digests') > 0 && at('members') > 0, order.join(' '));
    assert.ok(at('memories') < at('members') && at('chat_digests') < at('members'), 'memory and digest are already on their way when membership is asked: ' + order.join(' '));
    assert.equal(order.filter(u => u.endsWith('/memories')).length, 1, 'and they are fetched once, not again afterwards');
    assert.equal(order.filter(u => u.endsWith('/chat_digests')).length, 1);
    assert.ok(order.findIndex(u => /anthropic/.test(u)) > at('members'), 'the model is called only after the membership answer');
    for (const c of net.to(SB + '/rest/v1/memories')) assert.equal(c.headers.authorization, 'Bearer tok', 'with the caller\'s own login, so the database decides what he may read');
  } finally { net.restore(); }
});
