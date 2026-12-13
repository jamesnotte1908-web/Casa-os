// James, 13 December 2026: "when I hold down the exact message I get copy, cancel or delete, not the full chat".
// Holding a message in the old chat (site/chat.js) offers Copy, Delete and Cancel. Copy puts that one message's words on
// the clipboard (not its buttons). A finger that moves is a scroll, not a hold; a slight tremble still is a hold.
// The new chat is tests/chat2-hold.test.mjs; a viewer is tests/chat-hold-viewer.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, USER, HOUSE, answer, sleep } from './helpers/app.mjs';

const msg = (id, role, kind, body, house) => ({ id, workspace_id: WS, house_id: house || null, record_house: null, user_id: USER.id, role, kind, body, chat_id: null, created_at: '2026-12-13T10:0' + id.slice(-1) + ':00Z' });
const app = await bootApp({ intake: () => answer('Noted.'),
  tables: { messages: [
    msg('m1', 'user', 'text', { text: 'Gardener 120 cash' }, HOUSE),
    msg('m2', 'app', 'text', { text: 'Still owed:\n- Smith: 2,000\n- Müller: 500' }),
    msg('m3', 'user', 'text', { text: 'Rent', answerTo: 'Is the 5,000 € rent, or the security deposit?' }),
    msg('m4', 'app', 'error', { text: 'Could not reach the assistant (Load failed). Your words are kept.', retry: true }),
    msg('m5', 'app', 'memq', { mm: { id: 'mem1', text: 'Bob is the gardener' } })
  ] } });
after(() => app.close());

const clip = app.win.navigator.clipboard;
let copied = [];
clip.writeText = async text => { copied.push(text); };
const rowOf = re => app.byText('.bubble', re).closest('.msg');
const press = (el, type, x, y) => el.dispatchEvent(new app.win.PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'touch' }));
// The click a finger makes carries detail 1 (a click made by code or by a key carries 0, and is never swallowed).
const finger = el => el.dispatchEvent(new app.win.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
// A hold as a phone delivers it: down, (a tremble or a scroll), up, then the click the phone sends on release.
// releaseOn: where that click lands (the menu pushes the message down, so it can land on another element).
async function hold(el, moveBy, releaseOn, ms) {
  press(el, 'pointerdown', 100, 200);
  if (moveBy) { await sleep(150); press(el, 'pointermove', 100, 200 + moveBy); }
  await sleep(ms || 620);
  press(el, 'pointerup', 100, 200 + (moveBy || 0));
  await sleep(10);
  const target = typeof releaseOn === 'function' ? releaseOn() : (releaseOn || el);
  if (target) finger(target);
  await sleep(20);
}
// A tap: down, up, click (a new touch, so it is never mistaken for the end of a hold).
async function tap(el) { press(el, 'pointerdown', 10, 10); press(el, 'pointerup', 10, 10); finger(el); await sleep(20); }
const menuButton = re => app.until(() => app.byText('.msgactions button', re), 'the ' + re + ' button');
const menu = () => app.$('.msgactions');
const menuButtons = () => menu() ? [...menu().querySelectorAll('button')].map(b => b.textContent.trim()) : [];

test('holding a message offers Copy, Delete and Cancel; Copy puts exactly that message on the clipboard', async () => {
  await app.until(() => /Bob is the gardener/.test(app.text()), 'the thread');
  await hold(rowOf(/^Still owed:/));
  await app.until(() => menu(), 'the menu after a hold');
  assert.deepEqual(menuButtons(), ['Copy', 'Delete', 'Cancel']);
  assert.ok(rowOf(/^Still owed:/).classList.contains('sel'), 'the held message is marked');
  await tap(app.byText('.msgactions button', /^Copy$/));
  await app.until(() => copied.length === 1, 'the clipboard');
  assert.equal(copied[0], 'Still owed:\n- Smith: 2,000\n- Müller: 500', 'the words of that message only, line breaks kept');
  await app.until(() => /Message copied/.test(app.text()), 'the toast');
  assert.equal(menu(), null, 'the menu closes after Copy');
  assert.ok(!app.log.writes.some(w => w.table === 'messages'), 'copying deletes nothing');
});

test('Copy leaves out the villa tag, the question it answered and the buttons', async () => {
  copied = [];
  await hold(rowOf(/^Gardener 120 cash$/));
  await tap(await menuButton(/^Copy$/));
  await app.until(() => copied.length === 1, 'the clipboard');
  assert.equal(copied[0], 'Gardener 120 cash');
  copied = [];
  await hold(rowOf(/^Rent$/));
  await tap(await menuButton(/^Copy$/));
  await app.until(() => copied.length === 1, 'the clipboard');
  assert.equal(copied[0], 'Rent');
  copied = [];
  await hold(rowOf(/Could not reach the assistant/));
  await tap(await menuButton(/^Copy$/));
  await app.until(() => copied.length === 1, 'the clipboard');
  assert.equal(copied[0], 'Could not reach the assistant (Load failed). Your words are kept.', 'no [Retry]');
});

test('a finger that moves is a scroll, not a hold; a slight tremble still opens the menu', async () => {
  await hold(rowOf(/^Still owed:/), 40);
  await sleep(100);
  assert.equal(menu(), null, 'scrolling over a message opens nothing');
  await hold(rowOf(/^Still owed:/), 4);
  await app.until(() => menu(), 'the menu despite a 4 pixel tremble');
  await tap(app.byText('.msgactions button', /^Cancel$/));
  await app.until(() => !menu(), 'Cancel closes it');
  assert.ok(!app.log.writes.some(w => w.table === 'messages'), 'Cancel deletes nothing');
});

test('a "Shall I remember" line can be copied but not deleted from here', async () => {
  await hold(rowOf(/Shall I remember/));
  await app.until(() => menu(), 'the menu');
  assert.deepEqual(menuButtons(), ['Copy', 'Cancel']);
  copied = [];
  await tap(app.byText('.msgactions button', /^Copy$/));
  await app.until(() => copied.length === 1, 'the clipboard');
  assert.equal(copied[0], 'Shall I remember: “Bob is the gardener”?', 'its words, not the Yes and No buttons');
});

test('when the phone refuses to copy, the message is shown to select by hand', async () => {
  clip.writeText = async () => { throw new Error('NotAllowedError'); };
  await hold(rowOf(/^Still owed:/));
  await tap(await menuButton(/^Copy$/));
  const ta = await app.until(() => app.$('textarea.copytext'), 'the sheet with the text');
  assert.equal(ta.value, 'Still owed:\n- Smith: 2,000\n- Müller: 500');
  assert.match(app.text(), /This phone did not allow copying/);
  await tap(app.byText('.sheet button', /^Close$/));
  await app.until(() => !app.$('textarea.copytext'), 'the sheet closes');
  clip.writeText = async text => { copied.push(text); };
});

test('Delete still takes the message away (and only that one)', async () => {
  await hold(rowOf(/^Gardener 120 cash$/));
  await tap(await menuButton(/^Delete$/));
  await app.until(() => app.log.writes.some(w => w.table === 'messages'), 'the delete');
  const w = app.log.writes.filter(x => x.table === 'messages');
  assert.equal(w.length, 1);
  assert.match(JSON.stringify(w[0]), /m1/);
  assert.ok(!app.bubbles().includes('Gardener 120 cash') || rowOf(/^Gardener 120 cash$/).style.display === 'none', 'gone from the screen');
});

test('the click that ends a hold presses nothing: not Delete, not Copy, wherever the menu put it', async () => {
  copied = [];
  const before = app.log.writes.filter(w => w.table === 'messages').length;
  await hold(rowOf(/^Still owed:/), 0, () => app.byText('.msgactions button', /^Delete$/));
  assert.ok(menu(), 'the menu stays open');
  assert.equal(app.log.writes.filter(w => w.table === 'messages').length, before, 'the release did not delete the message');
  await tap(app.byText('.msgactions button', /^Cancel$/));
  await app.until(() => !menu(), 'Cancel closes it');
  await hold(rowOf(/^Still owed:/), 0, () => app.byText('.msgactions button', /^Copy$/));
  assert.ok(menu(), 'the menu stays open');
  await sleep(50);
  assert.equal(copied.length, 0, 'the release did not copy');
  await tap(app.byText('.msgactions button', /^Copy$/));
  await app.until(() => copied.length === 1, 'a real tap on Copy copies');
});

test('a slow press on a button inside a message is that button, never a hold', async () => {
  const yes = app.byText('.msg button', /^Yes$/);
  assert.ok(yes, 'the Yes button of the "Shall I remember" line');
  const retry = app.byText('.msg button', /^Retry$/) || null;
  let pressed = 0;
  yes.addEventListener('click', () => { pressed++; });
  await hold(yes);
  assert.equal(menu(), null, 'holding a button opens no menu');
  assert.equal(pressed, 1, 'and the button gets its click');
  if (retry) { await hold(retry); assert.equal(menu(), null, 'Retry: no menu either'); }
});

test('a very long hold (16 seconds): the click on release still presses nothing', { timeout: 30000 }, async () => {
  const before = app.log.writes.filter(w => w.table === 'messages').length;
  await hold(rowOf(/^Still owed:/), 0, () => app.byText('.msgactions button', /^Delete$/), 16000);
  assert.ok(menu(), 'the menu stays open');
  assert.equal(app.log.writes.filter(w => w.table === 'messages').length, before, 'the release did not delete the message');
  await tap(app.byText('.msgactions button', /^Cancel$/));
  await app.until(() => !menu(), 'Cancel closes it');
});

test('a click made by the app itself or by a key right after a hold is never swallowed', async () => {
  await hold(rowOf(/^Still owed:/), 0, null);                     // the finger lifts, and the phone sends no click
  assert.ok(menu(), 'the menu is open');
  let got = 0;
  const cancel = app.byText('.msgactions button', /^Cancel$/);
  cancel.addEventListener('click', () => { got++; });
  cancel.click();                                                // detail 0: a download link clicked by code, or Enter
  assert.equal(got, 1, 'the click went through');
  await app.until(() => !menu(), 'and Cancel closed the menu');
});
