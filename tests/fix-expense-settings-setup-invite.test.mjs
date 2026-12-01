// First-run setup, step 3 "Who can get in". Found by a tester on 1 December 2026: an address typed in the box but not
// confirmed with "Add this person" was dropped without a word when "Open Casa OS" was tapped. The person the owner
// thought he had let in could not get in, and nothing said so.
// Now what is in the box counts as typed: a whole address is invited with the right that was chosen, and half an
// address stops the setup with a message, so nothing is thrown away silently.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, USER, sleep } from './helpers/app.mjs';

const app = await bootApp({ noShell: true, tables: { members: [], workspaces: [], houses: [] } });
after(() => app.close());
const type = (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); };
const button = re => app.byText('.auth button', re);
const emailBox = () => app.$('.auth input[type="email"]');

test('half an address in the box stops the setup with a message, and nothing is created', async () => {
  await app.until(() => /Welcome/.test(app.text()), 'the first setup screen');
  type(app.$('.auth input'), 'Test villas'); await sleep(20);
  app.click(button(/^Next — the villas$/));
  type(await app.until(() => app.$('.auth input[placeholder="Can Blau"]'), 'the villa box'), 'Villa Uno'); await sleep(20);
  app.click(button(/^Next — who can get in$/));
  await app.until(() => emailBox(), 'step 3');
  type(emailBox(), 'maria.helper'); await sleep(20);
  app.click(button(/^Open Casa OS$/));
  await app.until(() => /not a complete address/.test(app.text()), 'the message about the address');
  await sleep(80);
  assert.deepEqual(app.log.writes, [], 'nothing was written');
  assert.equal(emailBox().value, 'maria.helper', 'what was typed is still in the box');
});

test('a whole address in the box is invited with the right that was chosen, without "Add this person"', async () => {
  type(emailBox(), ' Maria.Helper@Gmail.com '); await sleep(20);
  app.click(app.byText('.auth .chip', /^Can only look$/)); await sleep(20);
  app.click(button(/^Open Casa OS$/));
  await app.until(() => app.$('.shell'), 'the app to open');
  const members = app.db.members.map(m => [m.email, m.role, m.user_id || null]);
  assert.deepEqual(members, [[USER.email, 'owner', USER.id], ['maria.helper@gmail.com', 'viewer', null]]);
  assert.equal(app.db.workspaces.length, 1);
  assert.deepEqual(app.db.houses.map(h => [h.name, h.short_name]), [['Villa Uno', 'Villa Uno']]);
});

test('the person is on the Access list in Settings', async () => {
  app.click(await app.until(() => app.byText('button', /^Settings$/), 'the Settings button'));
  app.click(await app.until(() => app.$$('.full .chip').find(c => c.textContent.trim() === 'Access'), 'the Access tab'));
  await app.until(() => app.$$('.full .member').length === 2, 'two people on the list');
  assert.match(app.$$('.full .member')[1].textContent, /maria\.helper@gmail\.com/);
});
