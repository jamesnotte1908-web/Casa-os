// James, 13 December 2026: "make sure that in the app I can copy answers it replies so testing is much easier". Both
// chats had a "Copy chat" button for the testing; on 14 December, with the testing done, he asked for it to go. Holding one
// message still copies it (tests/chat-hold.test.mjs). This file also keeps the old chat's email card.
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

test('old chat: no "Copy chat" button any more (James, 14 December 2026: "now that testing is finished remove the copy all chat button"); holding a message still copies it', async () => {
  await app.until(() => /Which villa is this for\?/.test(app.text()), 'the thread');
  assert.ok(!app.byText('button', /^Copy chat$/), 'no Copy chat button under the thread');
  assert.ok(!app.$('.copybar'));
  assert.doesNotMatch(app.text(), /Copy chat/);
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
