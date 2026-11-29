// Fixes 17 and 19 in the legacy /ai/intake, plus the header bug found while mapping the Worker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNet, call, settle, intakeBody, toolReply, SB } from './helpers/worker.mjs';

const chat = toolReply({ kind: 'chat', reply: 'Noted.', summary: '', done: true, confidence: 1, fields: {}, field_sources: [], unresolved: [] });
const toolName = body => body && body.tools && body.tools[0] && body.tools[0].name;

test('fix 17: the invoice photo is attached to the photo message, not to the oldest message', async () => {
  const net = fakeNet({ model: () => chat });
  try {
    const body = intakeBody('', { image: { mime: 'image/jpeg', data: 'AAAA' }, messages: [
      { role: 'user', text: 'What is still owed?' }, { role: 'assistant', text: 'Nothing is outstanding.' },
      { role: 'user', text: 'Here is an invoice or receipt. Read every field.' }] });
    const r = await call('/ai/intake', body);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const sent = net.model().find(c => toolName(c.body) === 'file_record').body.messages;
    const hasImage = m => m.content.some(b => b.type === 'image' || b.type === 'document');
    const users = sent.filter(m => m.role === 'user');
    assert.equal(hasImage(users[0]), false, 'the first message must not carry the photo');
    const photoMsg = users.find(m => m.content.some(b => b.type === 'text' && /Here is an invoice/.test(b.text)));
    assert.ok(photoMsg && hasImage(photoMsg), 'the photo travels with the photo message');
    assert.equal(sent.filter(hasImage).length, 1);
  } finally { net.restore(); }
});

test('fix 19: what the assistant picks up by itself is NOT active until the owner says yes', async () => {
  const net = fakeNet({ model: body => toolName(body) === 'extract_memories'
    ? toolReply({ candidates: [{ kind: 'relationship', subject: 'Ophelia', predicate: 'is_mum_of_owner', value: true, text: 'Ophelia is your mum', confidence: 0.95 }] })
    : chat });
  try {
    const r = await call('/ai/intake', intakeBody('Ophelia is my mum, she arrives on Friday'));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    await settle();
    const ins = net.calls.filter(c => c.url === SB + '/rest/v1/memories' && c.method === 'POST');
    assert.equal(ins.length, 1, 'one memory candidate was stored');
    assert.equal(ins[0].body.active, false, 'not active: the site asks "Shall I remember…?" first');
    assert.equal(ins[0].body.confirmed, false);
  } finally { net.restore(); }
});

test('fix 19: an existing memory is not switched off by an unconfirmed guess', async () => {
  const existing = [{ id: 'm1', kind: 'rule', subject: 'White Angel', predicate: 'commission_pct', value: 15, text: 'White Angel takes 15%', confidence: 1, times_used: 0 }];
  const net = fakeNet({ tables: { memories: c => c.method === 'GET' ? existing : [Object.assign({ id: 'm2' }, c.body)] },
    model: body => toolName(body) === 'extract_memories'
      ? toolReply({ candidates: [{ kind: 'rule', subject: 'White Angel', predicate: 'commission_pct', value: 12, text: 'White Angel takes 12%', confidence: 0.9 }] })
      : chat });
  try {
    await call('/ai/intake', intakeBody('White Angel always takes a cut, I think it is twelve'));
    await settle();
    const patches = net.calls.filter(c => c.url.startsWith(SB + '/rest/v1/memories') && c.method === 'PATCH');
    assert.equal(patches.filter(c => c.body && c.body.active === false).length, 0, 'the confirmed memory stays active');
  } finally { net.restore(); }
});

test('when the owner says "remember ...", it is kept at once (he asked)', async () => {
  const net = fakeNet({ model: body => toolName(body) === 'extract_memories'
    ? toolReply({ candidates: [{ kind: 'rule', subject: 'White Angel', predicate: 'commission_pct', value: 15, text: 'White Angel always takes 15%', confidence: 1 }] })
    : chat });
  try {
    const r = await call('/ai/intake', intakeBody('Remember that White Angel always takes 15%'));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const ins = net.calls.filter(c => c.url === SB + '/rest/v1/memories' && c.method === 'POST');
    assert.equal(ins.length, 1);
    assert.equal(ins[0].body.active, true);
    assert.equal(ins[0].body.confirmed, true);
  } finally { net.restore(); }
});

test('an upsert from the Worker carries the caller\'s credentials (they used to be wiped)', async () => {
  const net = fakeNet({ model: () => chat });
  try {
    const r = await call('/ai/intake', intakeBody('My name is James'));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const up = net.calls.find(c => c.url === SB + '/rest/v1/owner_profile' && c.method === 'POST');
    assert.ok(up, 'the profile upsert was sent');
    assert.equal(up.headers.apikey, 'anon-key');
    assert.equal(up.headers.authorization, 'Bearer tok');
    assert.match(up.headers.prefer, /merge-duplicates/);
  } finally { net.restore(); }
});
