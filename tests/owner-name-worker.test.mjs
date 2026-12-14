// Both assistants call the owner by the name he typed for himself (James, 14 December 2026: the app took the first word
// of his Google name or email and called him "Ibiza"). Before he types one, they keep what they used before.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text } from './stack/fake-anthropic.mjs';
import { fakeNet, call, toolReply, intakeBody, USER } from './helpers/worker.mjs';
import { cleanName, typedName, googleFirstName } from '../site/assistant/owner.js';

test('the typed name: trimmed, one line, at most 40 characters; nothing typed is no name', () => {
  assert.equal(cleanName('  James \n Notte '), 'James Notte');
  assert.equal(cleanName('x'.repeat(60)).length, 40);
  assert.equal(typedName({ user_metadata: { full_name: 'James Notte Ibiza' } }), '', 'the Google name is not a typed name');
  assert.equal(typedName({ user_metadata: { display_name: ' Jaume ' } }), 'Jaume');
  assert.equal(typedName(null), '');
});

test('the box at first start holds the first name on the Google account, never the email', () => {
  assert.equal(googleFirstName({ email: 'ibiza.villas@example.com', user_metadata: { given_name: 'James', full_name: 'Ibiza James Notte' } }), 'James', 'given_name first');
  assert.equal(googleFirstName({ user_metadata: { full_name: '  James  Notte ' } }), 'James');
  assert.equal(googleFirstName({ user_metadata: { name: 'Maria Lopez' } }), 'Maria');
  assert.equal(googleFirstName({ email: 'ibiza.villas@example.com', user_metadata: {} }), '', 'no Google name: empty, not the email');
  assert.equal(googleFirstName(null), '');
});

test('the old assistant: the name he typed, over the Google name', async () => {
  const sent = async user => {
    const net = fakeNet({ user, model: () => toolReply({ kind: 'chat', reply: 'Hello.', summary: '', done: true, confidence: 1, fields: {}, field_sources: [], unresolved: [] }) });
    try { const r = await call('/ai/intake', intakeBody('Hello')); assert.equal(r.status, 200, JSON.stringify(r.json)); return JSON.stringify(net.model().map(c => c.body.system)); }
    finally { net.restore(); }
  };
  assert.match(await sent(USER), /\\"name\\":\\"Olive Owner\\"/, 'no typed name: the Google name, as before');
  const typed = await sent(Object.assign({}, USER, { user_metadata: { full_name: 'Ibiza Villas', display_name: 'Jaume' } }));
  assert.match(typed, /\\"name\\":\\"Jaume\\"/);
  assert.doesNotMatch(typed, /Ibiza Villas/);
});

const t = await chatStack({ name: 'owner_name' });
after(async () => { await t.close(); });
test('the new assistant: OWNER is the name he typed, over the Google name', async () => {
  const owner = r => (JSON.stringify(r.requests[0].body.system).match(/OWNER: ([^.]*)\./) || [])[1];
  assert.equal(owner(await t.say('Hello', [() => text('Hello!')])), 'Olive Owner', 'no typed name: the Google name, as before');
  await t.stack.sql(`update auth.users set raw_user_meta_data = raw_user_meta_data || '{"display_name":"  Jaume  "}'::jsonb where id = $1`, [t.f.owner.id]);
  assert.equal(owner(await t.say('Hello again', [() => text('Hi!')])), 'Jaume');
});
