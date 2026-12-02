// Settings > Access: "Remove" beside a person took their access away at one tap, and a failed change of their rights
// said nothing (seen by a tester on 1 December 2026, the same pattern as "Remove" beside an agency). It now asks first.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, USER, sleep } from './helpers/app.mjs';

const app = await bootApp({ tab: 'today', tables: { members: [{ id: 'm1', workspace_id: WS, email: USER.email, role: 'owner', user_id: USER.id }, { id: 'm2', workspace_id: WS, email: 'maria.helper@gmail.com', role: 'manager', user_id: null }] } });
after(() => app.close());
const sheet = () => app.$$('.scrim .sheet').pop();
const btn = re => [...(sheet() || app.doc).querySelectorAll('button')].find(b => re.test(b.textContent.trim()));
const removeBtn = () => [...app.$$('.full .member').find(r => /maria\.helper/.test(r.textContent)).querySelectorAll('button')].find(b => /^Remove$/.test(b.textContent.trim()));

test('"Remove" beside a person asks first; closing the question changes nothing; yes takes the access away', async () => {
  app.click(app.byText('button', /^Settings$/));
  await app.until(() => app.$('.full'), 'Settings');
  app.click(app.$$('.full .chip').find(c => c.textContent.trim() === 'Access'));
  await app.until(() => app.$$('.full .member').some(r => /maria\.helper/.test(r.textContent)), 'Maria in the list');
  app.click(removeBtn());
  await app.until(() => sheet() && /Take away their access\?/.test(sheet().textContent), 'the question');
  assert.match(sheet().textContent, /maria\.helper@gmail\.com · Can edit/);
  assert.ok(app.db.members.some(m => m.id === 'm2'), 'nothing removed before the answer');
  app.click([...sheet().querySelectorAll('.sheet-head button')].pop());
  await app.until(() => !sheet(), 'the question closed');
  await sleep(60);
  assert.ok(app.db.members.some(m => m.id === 'm2'), 'still there');
  app.click(removeBtn());
  await app.until(() => sheet(), 'the question again');
  app.click(btn(/^Yes, take it away$/));
  await app.until(() => !app.db.members.some(m => m.id === 'm2'), 'the access taken away');
});
