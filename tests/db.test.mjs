// The site's data loader. Found while mapping the code: memories were fetched and then dropped, so the
// "Shall I remember ...?" question (fix 19) and the memory list in Settings never appeared after a reload.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { site } from './helpers/site.mjs';

const realFetch = globalThis.fetch;
const rows = { houses: [{ id: 'h1', workspace_id: 'w1', name: 'Can Blau' }], memories: [{ id: 'm1', workspace_id: 'w1', text: 'Ophelia is your mum', active: false, confirmed: false }] };
globalThis.fetch = async (input) => {
  const url = typeof input === 'string' ? input : input.url;
  const m = url.match(/\/rest\/v1\/([a-z_]+)\?/);
  if (m) return new Response(JSON.stringify(rows[m[1]] || []), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const db = await site('db.js');
after(() => { globalThis.fetch = realFetch; setTimeout(() => process.exit(process.exitCode || 0), 50).unref(); });

test('loadAll returns the memories it fetched', async () => {
  const d = await db.loadAll('w1');
  assert.ok(Array.isArray(d.memories), 'memories is part of the loaded data');
  assert.equal(d.memories.length, 1);
  assert.equal(d.houses.length, 1);
});

test('db.js exports the one error-wording helper that ops.js calls', () => {
  assert.equal(typeof db.plainError, 'function');
  assert.match(db.plainError(new Error('new row violates row-level security policy')), /look but not change/i);
  assert.match(db.plainError(new Error('violates check constraint "bookings_check"')), /last night must come after/i);
  assert.equal(db.plainError(new Error('Something else')), 'Something else');
});
