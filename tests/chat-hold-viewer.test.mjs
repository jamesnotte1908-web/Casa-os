// Someone who may only look (a viewer) can hold a message to copy it, but not delete it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, USER, answer, sleep } from './helpers/app.mjs';

const app = await bootApp({ intake: () => answer('Noted.'),
  tables: { members: [{ id: 'm1', workspace_id: WS, email: USER.email, role: 'viewer', user_id: USER.id }],
    workspaces: [{ id: WS, name: 'Test villas', owner_id: '00000000-0000-4000-8000-0000000000ff' }],
    messages: [{ id: 'm1', workspace_id: WS, house_id: null, record_house: null, user_id: USER.id, role: 'app', kind: 'text', body: { text: 'Pool cleaned on Monday' }, chat_id: null, created_at: '2026-12-13T10:01:00Z' }] } });
after(() => app.close());

test('a viewer holding a message gets Copy and Cancel, no Delete', async () => {
  const row = (await app.until(() => app.byText('.bubble', /^Pool cleaned on Monday$/), 'the message')).closest('.msg');
  const copied = [];
  app.win.navigator.clipboard.writeText = async text => { copied.push(text); };
  row.dispatchEvent(new app.win.PointerEvent('pointerdown', { bubbles: true, clientX: 5, clientY: 5, pointerType: 'touch' }));
  await sleep(620);
  row.dispatchEvent(new app.win.PointerEvent('pointerup', { bubbles: true, clientX: 5, clientY: 5, pointerType: 'touch' }));
  const menu = await app.until(() => app.$('.msgactions'), 'the menu');
  assert.deepEqual([...menu.querySelectorAll('button')].map(b => b.textContent.trim()), ['Copy', 'Cancel']);
  const b = app.byText('.msgactions button', /^Copy$/);
  b.dispatchEvent(new app.win.PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })); b.dispatchEvent(new app.win.PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
  app.click(b);
  await app.until(() => copied.length === 1, 'the clipboard');
  assert.equal(copied[0], 'Pool cleaned on Monday');
  assert.equal(app.log.writes.length, 0);
});
