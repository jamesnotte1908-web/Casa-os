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
    // On live source_chat_id, source_message_id and subject_id are uuid columns. The General chat's id is the word
    // "general": sent as it is, the insert failed and nothing was ever remembered there.
    assert.equal(ins[0].body.source_chat_id, null, '"general" is not a uuid and must not be sent as one');
    assert.equal(ins[0].body.source_message_id, null);
    assert.equal(ins[0].body.subject_id, null);
  } finally { net.restore(); }
});

test('a memory from a named chat keeps the ids of its chat and message, when they are real ids', async () => {
  const chatId = '00000000-0000-4000-8000-00000000c0c0', msgId = '00000000-0000-4000-8000-00000000d0d0';
  const net = fakeNet({ model: body => toolName(body) === 'extract_memories'
    ? toolReply({ candidates: [{ kind: 'fact', subject: 'Bob', subject_id: 'person:bob', predicate: 'is_gardener', value: true, text: 'Bob is the gardener', confidence: 0.9 }] })
    : chat });
  try {
    const r = await call('/ai/intake', intakeBody('Bob is my gardener, he always comes on Mondays', { chatId, lastMessageId: msgId }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    await settle();
    const ins = net.calls.filter(c => c.url === SB + '/rest/v1/memories' && c.method === 'POST');
    assert.equal(ins.length, 1);
    assert.deepEqual([ins[0].body.source_chat_id, ins[0].body.subject_id], [chatId, null], 'a real chat id is kept; a made-up subject id is dropped');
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

// ---- fixes 1 and 12, Worker side: a card that is waiting is only changed when the owner corrects THAT card ----
const openExpense = { mode: 'confirming', kind: 'create_expense', draft: { amount: 350, vendor: 'Antonio', category: 'pool', method: 'cash', house_id: 'h1', date: '2026-11-29', description: 'Pool chemicals' }, asked: [], skipped: [], field: null, questions: 0 };
const record = (fields, more) => toolReply(Object.assign({ kind: 'create_expense', reply: '', summary: 'Expense', done: true, confidence: 0.9, fields, field_sources: [], unresolved: [] }, more || {}));

test('fix 12: a second expense said while an expense card waits is a NEW record, not merged into the card', async () => {
  const net = fakeNet({ model: () => record({ amount: 120, vendor: 'Pedro', category: 'garden', method: 'cash', house_id: 'h1' }, { revises_draft: false }) });
  try {
    const r = await call('/ai/intake', intakeBody('and I paid Pedro the gardener 120 cash', { state: openExpense }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const p = r.json.proposal;
    assert.equal(p.kind, 'create_expense');
    assert.equal(p.revises_open_card, false);
    assert.equal(p.fields.amount, 120);
    assert.equal(p.fields.vendor, 'Pedro');
    assert.notEqual(p.fields.description, 'Pool chemicals', 'nothing leaks in from the waiting card');
  } finally { net.restore(); }
});

test('a correction of the waiting card is merged into it and flagged as such', async () => {
  const net = fakeNet({ model: () => record({ amount: 360 }, { revises_draft: true }) });
  try {
    const r = await call('/ai/intake', intakeBody('it was 360', { state: openExpense }));
    const p = r.json.proposal;
    assert.equal(p.revises_open_card, true);
    assert.equal(p.fields.amount, 360);
    assert.equal(p.fields.vendor, 'Antonio');
  } finally { net.restore(); }
});

test('without a clear signal from the model the waiting card is left alone (safe default)', async () => {
  const net = fakeNet({ model: () => record({ amount: 80, vendor: 'Ferreteria', category: 'supplies_consumables', method: 'card', house_id: 'h1' }) });
  try {
    const r = await call('/ai/intake', intakeBody('80 at the ferreteria by card', { state: openExpense }));
    assert.equal(r.json.proposal.revises_open_card, false);
    assert.equal(r.json.proposal.fields.vendor, 'Ferreteria');
  } finally { net.restore(); }
});
