// James, 13 December 2026: "make sure that in the app I can copy answers it replies so testing is much easier, I can send
// all to you". The chat's messages cannot be selected (a long press on one offers Delete), so the old chat (this file)
// and the new chat (tests/chat2-copy.test.mjs) have a "Copy chat" button: one tap puts the whole conversation, as shown,
// on the clipboard. When the phone refuses, the text is shown in a sheet to select by hand.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, USER, answer, sleep } from './helpers/app.mjs';

const msg = (id, role, kind, body) => ({ id, workspace_id: WS, house_id: null, record_house: null, user_id: USER.id, role, kind, body, chat_id: null, created_at: '2026-12-13T10:0' + id.slice(-1) + ':00Z' });
const app = await bootApp({ intake: () => answer('Noted.'),
  tables: { messages: [
    msg('m1', 'user', 'text', { text: 'Got 5,000 from the Smiths today' }),
    msg('m2', 'app', 'question', { text: 'Is the 5,000 € rent, or the security deposit?', field: 'money_kind', options: ['Rent', 'Security deposit'] }),
    msg('m3', 'user', 'text', { text: 'Gardener 120 cash' }),
    msg('m4', 'app', 'text', { text: 'Which villa is this for?' }),
    msg('m5', 'app', 'memq', { mm: { id: 'mem1', text: 'Bob is the gardener' } })
  ] } });
after(() => app.close());

let copied = [];
const clip = app.win.navigator.clipboard;
const copyButton = () => app.until(() => app.byText('button', /^Copy chat$/), 'the Copy chat button');

test('old chat: one tap copies every message, in order, with who said it and the buttons offered', async () => {
  await app.until(() => /Which villa is this for\?/.test(app.text()), 'the thread');
  clip.writeText = async text => { copied.push(text); };
  app.click(await copyButton());
  await app.until(() => copied.length === 1, 'the clipboard');
  const text = copied[0];
  const lines = text.split('\n');
  assert.match(lines[0], /^Casa OS chat · Everything, all villas · copied /);
  const order = ['Me: Got 5,000 from the Smiths today', 'Casa: Is the 5,000 € rent, or the security deposit?', 'Me: Gardener 120 cash', 'Casa: Which villa is this for?'];
  let at = -1;
  for (const want of order) { const i = text.indexOf(want); assert.ok(i > at, 'in order: "' + want + '"\n' + text); at = i; }
  assert.match(text, /Casa: Shall I remember: “Bob is the gardener”\?\n {4}\[Yes\] \[No\]/, 'the buttons offered are in the copy');
  assert.match(text, /--- (Today|Sat 13 December|.*13.*) ---/, 'the day line is in the copy');
  assert.doesNotMatch(text, /Copy chat/, 'the button itself is not part of the conversation');
  await app.until(() => /Chat copied\. Paste it anywhere\./.test(app.text()), 'the toast');
});

test('old chat: a message deleted on screen is not copied', async () => {
  const bubble = app.byText('.bubble', /^Gardener 120 cash$/);
  const row = bubble.closest('.msg');
  row.style.display = 'none';                       // what Delete does on screen, before the database answers
  copied = [];
  app.click(await copyButton());
  await app.until(() => copied.length === 1, 'the clipboard');
  assert.doesNotMatch(copied[0], /Gardener 120 cash/);
  assert.match(copied[0], /Which villa is this for\?/);
  row.style.display = '';
});

test('old chat: when the phone refuses to copy, the conversation is shown to select by hand', async () => {
  clip.writeText = async () => { throw new Error('NotAllowedError'); };
  app.doc.execCommand = () => false;
  app.click(await copyButton());
  const area = await app.until(() => app.$('textarea.copytext'), 'the sheet with the text');
  assert.match(area.value, /Me: Got 5,000 from the Smiths today/);
  assert.match(app.text(), /This phone did not allow copying/);
  assert.ok(!app.log.writes.length, 'copying writes nothing');
});
