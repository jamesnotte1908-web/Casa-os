// James, 13 December 2026: "just add the new assistant ... for all accounts", with no switch in the app. Migration 061
// gives every workspace its row switched on; the site follows the same rule, so a workspace whose row is missing (or
// could not be read) still opens the new assistant once the database is at 61. Before 061 nothing changes.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp } from './helpers/app.mjs';

const app = await bootApp({ tab: 'chat', rpc: fn => { if (fn === 'casa_schema_version') return 61; if (fn === 'assistant_thread') return []; return undefined; } });
after(() => app.close());

test('database at 61 and no workspace_admin row: the Chat tab is the new assistant', async () => {
  await app.until(() => app.log.rpc.some(c => c.fn === 'assistant_thread'), 'the new chat asking the database for its thread');
  assert.doesNotMatch(app.text(), /Nothing filed yet/, 'not the old chat');
});
