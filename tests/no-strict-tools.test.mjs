// 14 December 2026, the first live call of the new assistant: the API refused every message with
//   "The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the
//    number of strict tools."
// because 10 of its 17 tools were "strict". None is now, and the Worker checks the shape of every input itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claudeTools, parseCall } from '../site/assistant/registry.js';
import { jsonIn } from '../worker/src/documents.js';

test('no tool is strict, so the API has no grammar to compile for the tools', () => {
  const tools = claudeTools();
  assert.equal(tools.length, 17);
  assert.deepEqual(tools.filter(t => 'strict' in t).map(t => t.name), []);
});

test('without strict, a card call of the wrong shape is refused with what to fix, never half-read', () => {
  const base = { action: 'create', target_id: '', summary: 'x' };
  const asObject = parseCall('propose_stay', Object.assign({}, base, { set: { guest: 'Lindqvist' } }));
  assert.equal(asObject.ok, false); assert.match(asObject.errors.join(' '), /set must be a list/);
  const nested = parseCall('propose_stay', Object.assign({}, base, { set: [{ field: 'guest', value: { name: 'Lindqvist' } }] }));
  assert.equal(nested.ok, false); assert.match(nested.errors.join(' '), /must be one value written as text/);
  assert.equal(nested.values.guest, undefined);
  const list = parseCall('propose_stay', Object.assign({}, base, { set: [{ field: 'guest', value: ['Lindqvist'] }] }));
  assert.equal(list.ok, false);
  // a number is still read as its text, as before
  const n = parseCall('propose_stay', Object.assign({}, base, { set: [{ field: 'guests', value: 6 }] }));
  assert.deepEqual(n.errors, []); assert.equal(n.values.guests, 6);
});

test('a reading asked for in words is found inside a code fence or a stray sentence; none at all is unreadable', () => {
  assert.deepEqual(jsonIn('{"kind":"other"}'), { kind: 'other' });
  assert.deepEqual(jsonIn('```json\n{"kind":"other"}\n```'), { kind: 'other' });
  assert.deepEqual(jsonIn('Here it is: {"kind":"other","what":"a menu"} '), { kind: 'other', what: 'a menu' });
  assert.throws(() => jsonIn('I cannot read this document.'));
  assert.throws(() => jsonIn(''));
});
