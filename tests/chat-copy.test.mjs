// James, 13 December 2026: "make sure that in the app I can copy answers it replies so testing is much easier, I can send
// all to you". The chat's messages cannot be selected (a long press on one offers Delete), so the old chat (this file)
// and the new chat (tests/chat2-copy.test.mjs) have a "Copy chat" button: one tap puts the whole conversation, as shown,
// on the clipboard. When the phone refuses, the text is shown in a sheet to select by hand.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, USER, answer, card, sleep } from './helpers/app.mjs';

const msg = (id, role, kind, body) => ({ id, workspace_id: WS, house_id: null, record_house: null, user_id: USER.id, role, kind, body, chat_id: null, created_at: '2026-12-13T10:0' + id.slice(-1) + ':00Z' });
let intake = () => answer('Noted.');
const app = await bootApp({ intake: body => intake(body),
  tables: { messages: [
    msg('m1', 'user', 'text', { text: 'Got 5,000 from the Smiths today' }),
    msg('m2', 'app', 'question', { text: 'Is the 5,000 € rent, or the security deposit?', field: 'money_kind', options: ['Rent', 'Security deposit'] }),
    msg('m3', 'user', 'text', { text: 'Gardener 120 cash' }),
    msg('m6', 'user', 'text', { text: 'Rent', answerTo: 'Is the 5,000 € rent, or the security deposit?' }),
    msg('m7', 'app', 'text', { text: 'Still owed:\n- Smith: 2,000\n- Müller: 500' }),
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
  assert.match(lines[0], /^Casa OS chat · All villas · copied /);
  const order = ['Me: Got 5,000 from the Smiths today', 'Casa: Is the 5,000 € rent, or the security deposit?', 'Me: Gardener 120 cash', 'Casa: Which villa is this for?'];
  let at = -1;
  for (const want of order) { const i = text.indexOf(want); assert.ok(i > at, 'in order: "' + want + '"\n' + text); at = i; }
  assert.match(text, /Casa: Shall I remember: “Bob is the gardener”\?\n {4}\[Yes\] \[No\]/, 'the buttons offered are in the copy');
  // (the messages are dated 13 December 2026, so the line reads Today, Yesterday or the date, depending on the day the test runs)
  assert.match(text, /\n--- (Today|Yesterday|.*13 Dec.*) ---\n/, 'the day line is in the copy');
  assert.doesNotMatch(text, /Copy chat/, 'the button itself is not part of the conversation');
  assert.match(text, /Me: \(answering: Is the 5,000 € rent, or the security deposit\?\)\n {4}Rent/, 'an answer to a question says which question, and is his');
  assert.match(text, /Casa: Still owed:\n {4}- Smith: 2,000\n {4}- Müller: 500/, 'line breaks in a reply stay');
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
  app.doc.execCommand = () => true;                 // a late execCommand that claims success is not trusted
  app.click(await copyButton());
  const area = await app.until(() => app.$('textarea.copytext'), 'the sheet with the text');
  assert.match(area.value, /Me: Got 5,000 from the Smiths today/);
  assert.match(app.text(), /This phone did not allow copying/);
  assert.ok(!app.log.writes.length, 'copying writes nothing');
});

test('old chat: an email card offers the mail apps as links he taps; WhatsApp is unchanged', async () => {
  app.doc.querySelector('.scrim') && app.click(app.byText('button', /^Close$/));
  intake = () => card('send_message', { to: 'maria@example.com', channel: 'email', subject: 'Linen', message: 'Ready\nnow' }, 'Email to Maria');
  await app.send('Email Maria that the linen is ready');
  const c = await app.until(() => app.cards().find(x => /maria@example\.com/.test(x.textContent)), 'the email card');
  const opened = app.log.opened.length;
  const go = app.cardButton(c, /Open and send|Send|Confirm/);
  assert.ok(go, 'the card has its button');
  app.click(go);
  const sheet = await app.until(() => app.$('.mailpick'), 'the choice of mail app');
  const links = Array.from(sheet.querySelectorAll('a')).map(a => [a.dataset.app, a.getAttribute('href')]);
  assert.deepEqual(links.map(l => l[0]), ['mail', 'gmail', 'outlook', 'web']);
  assert.equal(links[0][1], 'mailto:maria@example.com?subject=Linen&body=Ready%0Anow');
  assert.equal(app.log.opened.length, opened, 'the Gmail website no longer opens by itself');
  // James, 13 December 2026: an "Email saved" notice popped up over the conversation for seconds. The chat itself says
  // what happened ("The draft is ready ... press send there" and the chip), so no notice is shown on top of it.
  await app.until(() => /The draft is ready in the mail app you picked/.test(app.text()), 'the line in the chat');
  await sleep(50);
  assert.ok(!app.$$('.toast').some(x => /saved/i.test(x.textContent)), 'no "saved" notice over the conversation: ' + app.$$('.toast').map(x => x.textContent).join(' | '));
});
