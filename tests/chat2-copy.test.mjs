// "Copy chat" in the new assistant's chat (site/chat2.js); the old chat is tests/chat-copy.test.mjs.
// A card is copied as it reads: its title, its lines (an old value as "(was ...)"), its buttons.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, USER } from './helpers/app.mjs';

const PID = n => '00000000-0000-4000-8000-0000000000d' + n;
const card = { id: PID(1), workspace_id: WS, chat_id: 'all', tool: 'propose_stay', action: 'update', status: 'pending', target_table: 'bookings', target_id: 'b1', summary: 'Müller now leaves on 20 June',
  patch: { departure: '2027-06-20' }, warnings: [], result: null,
  card: { title: 'Change stay', confirm: 'Confirm change', subject: 'Familie Müller · Can Blau', rows: [{ key: 'departure', label: 'Leaves', type: 'date', old: '2027-06-19', new: '2027-06-20' }] } };
const thread = [
  { id: 'turn-1', at: '2026-12-13T10:00:00Z', user_id: USER.id, text: 'The Müllers leave a day later', attachment_path: null, reply: 'Here is the change.', question: null, status: 'done', error: null, proposals: [card] },
  { id: 'turn-2', at: '2026-12-13T10:05:00Z', user_id: USER.id, text: 'Gardener 120 cash', attachment_path: null, reply: null, question: { text: 'Which villa is this for?', options: ['Can Blau', 'Villa Sol'] }, status: 'done', error: null, proposals: [] }
];
const app = await bootApp({
  tables: { houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0 }, { id: '00000000-0000-4000-8000-0000000000c2', workspace_id: WS, name: 'Villa Sol', short_name: 'Sol', accent: '#6F7A48', sort_order: 1 }],
    workspace_admin: [{ workspace_id: WS, assistant_v2: true, ai_monthly_cap_usd_cents: 2000 }] },
  chat: () => ({ reply: 'ok' }),
  rpc: (fn, args) => { if (fn === 'casa_schema_version') return 52; if (fn === 'assistant_thread') return args.p_chat === 'all' ? thread : []; return undefined; }
});
after(() => app.close());

test('new chat: one tap copies the conversation with the card\'s lines and the question\'s choices', async () => {
  await app.until(() => /Which villa is this for\?/.test(app.text()), 'the thread');
  const copied = [];
  app.win.navigator.clipboard.writeText = async text => { copied.push(text); };
  app.click(await app.until(() => app.byText('button', /^Copy chat$/), 'the Copy chat button'));
  await app.until(() => copied.length === 1, 'the clipboard');
  const text = copied[0];
  assert.match(text.split('\n')[0], /^Casa OS chat · All villas · copied /);
  const order = ['Me: The Müllers leave a day later', 'Casa: Here is the change.', 'Change stay', 'Familie Müller · Can Blau', 'Leaves', '[Confirm change]', 'Me: Gardener 120 cash', 'Casa: Which villa is this for?', '[Can Blau] [Villa Sol]'];
  let at = -1;
  for (const want of order) { const i = text.indexOf(want, at + 1); assert.ok(i > at, 'in order: "' + want + '"\n' + text); at = i; }
  assert.match(text, /\(was [^)]*19[^)]*\)/, 'the old value of a changed line reads "(was ...)"');
  assert.ok(!app.log.writes.length && !app.log.rpc.some(c => /apply|dismiss|undo/.test(c.fn)), 'copying writes nothing and decides no card');
  await app.until(() => /Chat copied\. Paste it anywhere\./.test(app.text()), 'the toast');
});
