// First-run setup, the last button "Open Casa OS", tapped a second time while the setup is still under way (slow line).
// The testers' fault 1 of 1 December 2026 (a second tap saves twice) was checked here too: the setup already greys its
// button after the first tap, and in a real browser a second tap made one workspace every time. This test keeps it so.
// What it did find: the same address added to the list twice. The database refuses the second line, after the
// workspace and the villas are already made, so the setup stopped with an error halfway. Now it is on the list once.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, USER, sleep } from './helpers/app.mjs';

// like the live database (members_workspace_id_email_key): the same address twice in one workspace is refused
const app = await bootApp({ noShell: true, tables: { members: [], workspaces: [], houses: [] }, failInsert: (table, list) => table === 'members' && new Set(list.map(r => r.email)).size < list.length });
after(() => app.close());
const type = (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); };
const button = re => app.byText('.auth button', re);
// every answer from the database arrives this much later, as on a phone with a weak signal
const realText = Response.prototype.text; let delay = 0;
Response.prototype.text = async function () { if (delay) await sleep(delay); return realText.call(this); };

test('the same address added twice is on the list once', async () => {
  await app.until(() => /Welcome/.test(app.text()), 'the first setup screen');
  type(app.$('.auth input'), 'Test villas'); await sleep(20);
  app.click(button(/^Next — the villas$/));
  type(await app.until(() => app.$('.auth input[placeholder="Can Blau"]'), 'the villa box'), 'Villa Uno'); await sleep(20);
  app.click(button(/^Next — who can get in$/));
  const box = await app.until(() => app.$('.auth input[type="email"]'), 'step 3');
  type(box, 'ana@gmail.com'); await sleep(20); app.click(button(/^Add this person$/)); await sleep(20);
  type(app.$('.auth input[type="email"]'), 'Ana@Gmail.com '); await sleep(20); app.click(button(/^Add this person$/)); await sleep(20);
  assert.equal(app.$$('.auth .member').length, 1, 'one line for ana@gmail.com');
  assert.equal(app.$('.auth input[type="email"]').value, '', 'and the box is empty again');
});

test('a second tap on "Open Casa OS" while it is setting up makes one workspace', async () => {
  delay = 150;
  app.click(button(/^Open Casa OS$/));
  await sleep(60);
  const again = button(/^(Open Casa OS|Setting up…)$/);
  assert.ok(again && again.disabled, 'the button is greyed while the setup is under way');
  assert.equal(again.textContent.trim(), 'Setting up…');
  app.click(again);
  await app.until(() => app.$('.shell'), 'the app to open', 8000);
  await sleep(500); delay = 0;
  assert.equal(app.db.workspaces.length, 1, 'one workspace');
  assert.deepEqual(app.db.houses.map(h => h.name), ['Villa Uno'], 'its villa once');
  assert.deepEqual(app.db.members.map(m => [m.email, m.role]), [[USER.email, 'owner'], ['ana@gmail.com', 'manager']], 'the owner and the invited person, once each');
});
