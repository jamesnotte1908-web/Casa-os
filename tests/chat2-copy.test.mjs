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
let chat = () => ({ reply: 'ok' });
const rpc = {};
const app = await bootApp({
  tables: { houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0 }, { id: '00000000-0000-4000-8000-0000000000c2', workspace_id: WS, name: 'Villa Sol', short_name: 'Sol', accent: '#6F7A48', sort_order: 1 }],
    workspace_admin: [{ workspace_id: WS, assistant_v2: true, ai_monthly_cap_usd_cents: 2000 }] },
  chat: (body, n) => chat(body, n),
  rpc: (fn, args) => { if (fn === 'casa_schema_version') return 52; if (fn === 'assistant_thread') return args.p_chat === 'all' ? thread : []; return rpc[fn] ? rpc[fn](args) : undefined; }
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
  const order = ['Me: The Müllers leave a day later', 'Casa: Here is the change.', 'Change stay', 'Familie Müller · Can Blau', 'Leaves:', '[Confirm change]', 'Me: Gardener 120 cash', 'Casa: Which villa is this for?', '[Can Blau] [Villa Sol]'];
  let at = -1;
  for (const want of order) { const i = text.indexOf(want, at + 1); assert.ok(i > at, 'in order: "' + want + '"\n' + text); at = i; }
  assert.match(text, /\(was [^)]*19[^)]*\)/, 'the old value of a changed line reads "(was ...)"');
  assert.match(text, /Leaves: \(was [^)]*\) /, 'a card line reads "label: value"');
  assert.doesNotMatch(text, /This was wrong/, 'the report link under each answer is not copied');
  assert.ok(!app.log.writes.length && !app.log.rpc.some(c => /apply|dismiss|undo/.test(c.fn)), 'copying writes nothing and decides no card');
  await app.until(() => /Chat copied\. Paste it anywhere\./.test(app.text()), 'the toast');
});

test('new chat: an email card offers the mail apps as links he taps; the Gmail website no longer opens by itself', async () => {
  chat = () => ({ turnId: 'turn-9', reply: 'Here is the email.', proposals: [{ id: PID(9), tool: 'propose_message', action: 'send', status: 'pending', summary: 'Email to Maria', warnings: [], result: null,
    patch: { channel: 'email', to: 'maria@example.com', subject: 'Linen', body: 'Ready\nnow' }, card: { title: 'Message to send', confirm: 'Open and send', subject: 'Maria', rows: [{ key: 'to', label: 'To', type: 'text', old: null, new: 'maria@example.com' }] } }] });
  await app.send('Email Maria that the linen is ready');
  rpc.apply_proposal = () => ({ ok: true, status: 'applied', result: { table: null, id: null, after: null, payload: { to: 'maria@example.com', channel: 'email', subject: 'Linen', body: 'Ready\nnow' } } });
  const card = await app.until(() => app.cards().find(c => /Email to Maria/.test(c.textContent)), 'the email card');
  const opened = app.log.opened.length;
  app.click(app.cardButton(card, /^Open and send$/));
  const sheet = await app.until(() => app.$('.mailpick'), 'the choice of mail app');
  const links = Array.from(sheet.querySelectorAll('a')).map(a => [a.dataset.app, a.getAttribute('href')]);
  assert.deepEqual(links.map(l => l[0]), ['mail', 'gmail', 'outlook', 'web'], 'the phone\'s mail app first the first time');
  assert.equal(links[0][1], 'mailto:maria@example.com?subject=Linen&body=Ready%0Anow');
  assert.equal(links[1][1], 'googlegmail://co?to=maria%40example.com&subject=Linen&body=Ready%0Anow');
  assert.equal(links[2][1], 'ms-outlook://compose?to=maria%40example.com&subject=Linen&body=Ready%0Anow');
  assert.equal(app.log.opened.length, opened, 'nothing opened by itself');
  await app.until(() => /Opened for you to send\./.test(app.text()), 'the card decided');
  // the app he picks is first next time
  app.click(sheet.querySelector('a[data-app="gmail"]'));
  assert.equal(app.win.localStorage.getItem('casa.mailapp'), 'gmail');
  await app.sleep(500);
  assert.ok(app.$('.mailpick'), 'the sheet stays, to try another app if that one did not open');
  app.click(app.$('.scrim'));
  assert.ok(app.$('.mailpick'), 'a tap beside it does not lose the draft');
  app.click(app.byText('.sheet-head button', /^Close$/));
  await app.until(() => !app.$('.mailpick'), 'closed with Close');
});
