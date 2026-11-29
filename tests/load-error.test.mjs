// Found while mapping the code: when loading the workspace list failed (slow network, paused database),
// the app fell through to "Welcome ... let us set up a fresh workspace". An owner with a bad connection
// could create a second, empty workspace. A failed load must show "Could not load" and nothing else.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp } from './helpers/app.mjs';

const app = await bootApp({ noShell: true, failRead: table => table === 'members' });
after(() => app.close());

test('a failed load shows "Could not load", never the setup screens', async () => {
  await app.until(() => /Could not load/.test(app.text()), 'the error screen');
  assert.doesNotMatch(app.text(), /set up a fresh workspace|What shall we call it/);
  assert.ok(app.byText('button', /Try again/), 'with a way to try again');
  assert.equal(app.db.workspaces.length, 1, 'no workspace was created');
});
