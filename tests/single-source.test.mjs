// Rule 9: shared code has ONE source. The Worker imports the assistant core from the site; it carries no copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read } from './helpers/site.mjs';

const worker = read('worker/worker.js');

test('the Worker has no inlined copy of the core', () => {
  assert.doesNotMatch(worker, /CORE-BEGIN|CORE-END/);
  assert.match(worker, /from '\.\.\/site\/assistant-core\.js'/);
  for (const name of ['finalize', 'buildContext', 'validate', 'parseDate', 'parseMoney', 'resolve'])
    assert.doesNotMatch(worker, new RegExp('^(export )?function ' + name + '\\(', 'm'), name + ' is defined again in worker.js');
});

test('the Worker loads as a module and answers /health', async () => {
  const mod = await import('../worker/worker.js');
  const res = await mod.default.fetch(new Request('https://worker.test/health'), { ALLOWED_ORIGINS: 'https://casa.test' }, {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
});
