// James, 30 November 2026: "remove the different chats, we just leave one chat per villa and All villas, so less
// confusion". The old chat had named conversations on top of that ("General", "Test", ...), chosen from a bar pinned
// above the messages. The bar and the list are gone. What was said in a named chat is not deleted, only no longer shown.
// (The new assistant never had named chats: tests/chat2.test.mjs, "each villa has its own chat".)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, USER, answer, sleep } from './helpers/app.mjs';

const HOUSE2 = '00000000-0000-4000-8000-0000000000c2';
const msg = (id, text, house, chat, role) => ({ id, workspace_id: WS, house_id: house, record_house: house, user_id: USER.id, role: role || 'user', kind: 'text', body: { text }, chat_id: chat, created_at: '2026-11-29T10:0' + id.slice(-1) + ':00Z' });
const app = await bootApp({ intake: () => answer('Noted.'),
  tables: { houses: [{ id: HOUSE, workspace_id: WS, name: 'Ca Na Vicenta', short_name: 'Vicenta', accent: '#2F5D74', sort_order: 0 }, { id: HOUSE2, workspace_id: WS, name: 'Church', short_name: 'Church', accent: '#6F7A48', sort_order: 1 }],
    chats: [{ id: 'chat-test', workspace_id: WS, name: 'Test', created_by: USER.id, created_at: '2026-11-01T10:00:00Z' }],
    messages: [msg('m1', 'said in All villas', null, null), msg('m2', 'said in the old Test chat', null, 'chat-test'), msg('m3', 'said in Vicenta', HOUSE, null), msg('m4', 'said in Church', HOUSE2, null)] } });
after(() => app.close());
// a named chat was the one in use before the change
app.win.localStorage.setItem('casa.chat.' + WS, 'chat-test');

test('no bar and no list of chats: the screen is the conversation of the villa that is chosen', async () => {
  await app.until(() => app.bubbles().includes('said in All villas'), 'the All villas conversation');
  assert.equal(app.$('.chatbar'), null, 'the pinned bar is gone');
  assert.doesNotMatch(app.text(), /General|New chat|Separate conversations/);
  assert.deepEqual(app.bubbles().filter(b => /^said in/.test(b)), ['said in All villas'], 'not the named chat, not another villa');
});

test('each villa has its own conversation, and All villas has one', async () => {
  app.click(app.byText('.pill', /^Vicenta$/));
  await app.until(() => app.bubbles().includes('said in Vicenta'), 'Vicenta');
  assert.deepEqual(app.bubbles().filter(b => /^said in/.test(b)), ['said in Vicenta']);
  app.click(app.byText('.pill', /^Church$/));
  await app.until(() => app.bubbles().includes('said in Church'), 'Church');
  assert.deepEqual(app.bubbles().filter(b => /^said in/.test(b)), ['said in Church']);
  app.click(app.byText('.pill', /^All villas$/));
  await app.until(() => app.bubbles().includes('said in All villas'), 'All villas again');
});

test('a new message belongs to no named chat, whatever was chosen before', async () => {
  await app.send('hello');
  await app.until(() => app.log.intake.length === 1, 'the message to reach the assistant');
  assert.equal(app.log.intake[0].chatId, 'general');
  const rows = app.log.writes.filter(w => w.table === 'messages' && w.op === 'insert').map(w => w.row);
  assert.ok(rows.length >= 1); rows.forEach(r => assert.equal(r.chat_id, null));
  assert.equal(app.win.localStorage.getItem('casa.chat.' + WS), null, 'the old choice is forgotten');
  assert.equal(app.db.messages.some(m => m.id === 'm2'), true, 'what was said in the named chat is still in the database');
  await sleep(20);
});
