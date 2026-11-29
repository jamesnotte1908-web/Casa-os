// Phase 6: the other side of invite-only. An invited account with no workspace yet gets the setup screens,
// and so does everyone on a database that has no invite check (before migration 060).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp } from './helpers/app.mjs';

const app = await bootApp({ noShell: true, tables: { members: [], workspaces: [] },
  rpc: (fn) => { if (fn === 'casa_my_access') return { invited: true, workspaces: 0 }; return undefined; } });
after(() => app.close());

test('an invited account with no workspace yet is offered the setup', async () => {
  await app.until(() => /Welcome, Olive/.test(app.text()), 'the first setup screen');
  assert.doesNotMatch(app.text(), /Not invited yet/);
  assert.equal(app.log.rpc.filter(c => c.fn === 'casa_my_access').length, 1);
});
