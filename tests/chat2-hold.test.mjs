// Holding a message in the new chat (site/chat2.js): Copy or Cancel. There is no Delete here (the turns are the record of
// what the assistant was told and proposed). The old chat is tests/chat-hold.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, USER, sleep } from './helpers/app.mjs';

const PID = n => '00000000-0000-4000-8000-0000000000d' + n;
const card = { id: PID(1), workspace_id: WS, chat_id: 'all', tool: 'propose_stay', action: 'update', status: 'pending', target_table: 'bookings', target_id: 'b1', summary: 'Müller now leaves on 20 June',
  patch: { departure: '2027-06-20' }, warnings: [], result: null,
  card: { title: 'Change stay', confirm: 'Confirm change', subject: 'Familie Müller · Can Blau', rows: [{ key: 'departure', label: 'Leaves', type: 'date', old: '2027-06-19', new: '2027-06-20' }] } };
const thread = [
  { id: 'turn-1', at: '2026-12-13T10:00:00Z', user_id: USER.id, text: 'The Müllers leave a day later', attachment_path: null, reply: 'Here is the change.', question: null, status: 'done', error: null, proposals: [card] },
  { id: 'turn-2', at: '2026-12-13T10:05:00Z', user_id: USER.id, text: 'Gardener 120 cash', attachment_path: null, reply: 'Noted for Can Blau.\nAnything else?', question: null, status: 'done', error: null, proposals: [] }
];
const app = await bootApp({
  tables: { workspace_admin: [{ workspace_id: WS, assistant_v2: true, ai_monthly_cap_usd_cents: 2000 }] },
  chat: () => ({ reply: 'ok' }),
  rpc: fn => { if (fn === 'casa_schema_version') return 52; if (fn === 'assistant_thread') return thread; if (fn === 'dismiss_proposal') return { ok: true, status: 'dismissed' }; if (fn === 'apply_proposal') return { ok: true, status: 'applied', result: { table: 'bookings', id: 'b1', after: null } }; return undefined; }
});
after(() => app.close());

const copied = [];
app.win.navigator.clipboard.writeText = async text => { copied.push(text); };
const press = (el, type) => el.dispatchEvent(new app.win.PointerEvent(type, { bubbles: true, cancelable: true, clientX: 50, clientY: 50, pointerType: 'touch' }));
// down, up, then the click a phone sends on release (releaseOn: where it lands)
// A finger's click carries detail 1; a click made by code or by a key carries 0 and is never swallowed.
const finger = el => el.dispatchEvent(new app.win.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
async function hold(el, releaseOn) { press(el, 'pointerdown'); await sleep(620); press(el, 'pointerup'); await sleep(10); finger(typeof releaseOn === 'function' ? releaseOn() : (releaseOn || el)); await sleep(20); }
async function tap(el) { press(el, 'pointerdown'); press(el, 'pointerup'); finger(el); await sleep(20); }
const menuButtons = () => [...app.$('.msgactions').querySelectorAll('button')].map(b => b.textContent.trim());

test('new chat: holding a reply offers Copy and Cancel, and Copy gives that reply only', async () => {
  await app.until(() => /Anything else\?/.test(app.text()), 'the thread');
  await hold(app.byText('.bubble', /^Noted for Can Blau/).closest('.msg'), () => app.byText('.msgactions button', /^Copy$/));
  await app.until(() => app.$('.msgactions'), 'the menu');
  assert.equal(copied.length, 0, 'the click that ends the hold did not copy by itself');
  assert.deepEqual(menuButtons(), ['Copy', 'Cancel']);
  await tap(app.byText('.msgactions button', /^Copy$/));
  await app.until(() => copied.length === 1, 'the clipboard');
  assert.equal(copied[0], 'Noted for Can Blau.\nAnything else?');
  await app.until(() => !app.$('.msgactions'), 'the menu closes');
  assert.ok(!app.log.writes.length && !app.log.rpc.some(c => /apply|dismiss|undo|delete/.test(c.fn)), 'nothing written, no card decided');
});

test('new chat: his own message and a card can be copied; the card gives its words, not its buttons', async () => {
  await hold(app.byText('.bubble', /^The Müllers leave a day later$/).closest('.msg'));
  await tap(await app.until(() => app.byText('.msgactions button', /^Copy$/), 'Copy'));
  await app.until(() => copied.length === 2, 'the clipboard');
  assert.equal(copied[1], 'The Müllers leave a day later');
  await hold(app.byText('.bubble', /^Here is the change\.$/).closest('.msg'));
  await tap(await app.until(() => app.byText('.msgactions button', /^Copy$/), 'Copy'));
  await app.until(() => copied.length === 3, 'the clipboard');
  assert.match(copied[2], /^Here is the change\.\n/);
  assert.match(copied[2], /Change stay/);
  assert.match(copied[2], /Leaves:/);
  assert.doesNotMatch(copied[2], /\[|Confirm change|This was wrong/, 'no buttons and no report link');
  assert.equal(app.cards().length, 1, 'the card is still waiting');
});

test('new chat: a slow press on Dismiss dismisses (no menu, never Confirm), even when the release lands on Confirm', async () => {
  const card = app.cards()[0];
  const dismiss = app.cardButton(card, /^Dismiss$/);
  const confirm = app.cardButton(card, /^Confirm change$/);
  assert.ok(dismiss && confirm, 'the card has Confirm change and Dismiss');
  await hold(dismiss);
  assert.equal(app.$('.msgactions'), null, 'holding Dismiss opens no menu');
  await app.until(() => app.log.rpc.some(c => c.fn === 'dismiss_proposal'), 'the dismiss');
  assert.ok(!app.log.rpc.some(c => c.fn === 'apply_proposal'), 'nothing was confirmed');
});
