// Live, 30 November 2026 (sql/observed/check-2-2026-11-30.txt): the project still gives every NEW table to anon and
// to every signed-in person with every privilege. Supabase's newer default gives a new table to nobody. The migrations
// must come out the same under both: each one takes away what the project gave by itself, then grants what is meant.
// All other tests run under the newer, stricter default. This one runs the database tests again as live is today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FILES = ['sql-grants', 'sql-access', 'sql-security', 'sql-order', 'sql-contacts', 'sql-contacts-030', 'sql-status-020', 'sql-proposals', 'sql-totals', 'chat-write-review', 'sql-admin'];

test('the database tests pass with the defaults live has today: ' + FILES.join(', '), { skip: process.env.CASA_DEFAULTS === 'live' && 'this IS that run' }, () => {
  // (NODE_TEST_CONTEXT is how the test runner tells a child it is a child; without removing it this run would report
  // in the runner's internal format instead of plain lines)
  const env = Object.assign({}, process.env, { CASA_DEFAULTS: 'live' }); delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap'].concat(FILES.map(f => fileURLToPath(new URL('./' + f + '.test.mjs', import.meta.url)))),
    { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = String(r.stdout || '') + String(r.stderr || '');
  const failed = out.split('\n').filter(l => /^not ok /.test(l) && !/# TODO/.test(l));
  assert.deepEqual(failed, [], 'with live\'s defaults:\n' + failed.join('\n') + '\n' + out.split('\n').filter(l => /error:|expected|actual|permission denied/.test(l)).slice(0, 12).join('\n'));
  assert.equal(r.status, 0, out.slice(-1500));
  assert.match(out, /# pass \d+/);
});
