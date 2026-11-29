// Phase 6: invite-only. A Google account nobody invited gets no setup screen, no workspace and no assistant.
// (The database refuses it too: tests/sql-access.test.mjs. This is what the person sees.)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, USER, sleep } from './helpers/app.mjs';

const app = await bootApp({ noShell: true, tables: { members: [], workspaces: [] },
  rpc: (fn) => { if (fn === 'casa_my_access') return { invited: false, workspaces: 0 }; return undefined; } });
after(() => app.close());

test('an account that was not invited is told so, and is offered nothing to set up', async () => {
  await app.until(() => /Not invited yet/.test(app.text()), 'the not-invited screen');
  assert.match(app.text(), /Casa OS is invite-only, and this Google account is not on the list:/);
  assert.ok(app.text().includes(USER.email), 'the exact address is shown, so the owner can add it');
  assert.doesNotMatch(app.text(), /Welcome|set up a fresh workspace|The villas|Open Casa OS/, 'no setup screens');
  assert.equal(app.$('.shell'), null); assert.equal(app.$('textarea'), null);
  assert.ok(app.byText('button', /^Sign out$/)); assert.ok(app.byText('button', /^Try again$/));
  await sleep(100);
  assert.deepEqual(app.log.writes.filter(w => w.table === 'workspaces'), [], 'no workspace was created');
  assert.deepEqual(app.log.chat, []); assert.deepEqual(app.log.intake, []);
});
