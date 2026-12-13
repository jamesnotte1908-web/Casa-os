// The Chat tab follows the database's own switch, the one the Worker reads (assistant_preflight in 052): the new
// assistant where this workspace's workspace_admin row has it on. Migration 061 gives every workspace that row,
// switched on (James, 13 December 2026: the new assistant for all accounts). A missing or unreadable row is the old
// assistant on the screen as in the Worker; the review of 061 found the screen opening the new chat there, and the
// Worker then refused every message ("not switched on for this workspace yet").
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp } from './helpers/app.mjs';

const app = await bootApp({ tab: 'chat', rpc: fn => { if (fn === 'casa_schema_version') return 61; if (fn === 'assistant_thread') return []; return undefined; } });
after(() => app.close());

test('database at 61 but no workspace_admin row: the old chat, as the Worker would answer', async () => {
  await app.until(() => /Nothing filed yet|Say what happened/.test(app.text()), 'the chat screen');
  await app.sleep(80);
  assert.equal(app.log.rpc.filter(c => c.fn === 'assistant_thread').length, 0, 'the new chat was not opened');
});
