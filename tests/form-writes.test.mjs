// Phase 4: "the assistant works with every feature" as a test.
// Every place a form writes a record is found by scanning site/. Each one must be listed in FORM_WRITES
// (site/assistant/registry.js) with the assistant action that reaches the same thing by chat, or with the reason it is
// deliberately form-only. A new form write that nobody mapped makes this test fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOLS, MESSAGE_TOOL, EXPORT_TOOL, FORM_WRITES } from '../site/assistant/registry.js';

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
// The old chat (chat.js) and the old engine are the assistant being replaced, not forms; they are deleted in Phase 7.
const SKIP = new Set(['chat.js', 'assistant-core.js', 'chat2.js']);
const files = fs.readdirSync(SITE).filter(f => f.endsWith('.js') && !SKIP.has(f));

const PATTERNS = [
  [/\bdb\.(?:insert|insertMany)\('([a-z_]+)'/g, 'insert'],
  [/(?<![.\w])(?:insert|insertMany)\('([a-z_]+)'/g, 'insert'],                 // inside db.js itself
  [/\bdb\.update\('([a-z_]+)'/g, 'update'], [/(?<![.\w])upd\('([a-z_]+)'/g, 'update'], [/(?<![.\w])update\('([a-z_]+)'/g, 'update'],
  [/\bdb\.(?:softDelete|remove|restore)\('([a-z_]+)'/g, 'delete'],
  [/setConfirmDel\(\{ tbl: '([a-z_]+)'/g, 'delete'],
  [/sb\.from\('([a-z_]+)'\)\.insert/g, 'insert'], [/sb\.from\('([a-z_]+)'\)\.(?:update|upsert)/g, 'update'], [/sb\.from\('([a-z_]+)'\)\.delete/g, 'delete']
];
function scan() {
  const found = new Map(); // "table.op" -> [file, ...]
  for (const f of files) {
    const src = fs.readFileSync(path.join(SITE, f), 'utf8');
    for (const [re, op] of PATTERNS) for (const m of src.matchAll(re)) {
      if (['price', 'cost', 'label'].includes(m[1])) continue; // upd('price', …) in the extras editor sets a field of a form, not a table
      const key = m[1] + '.' + op; if (!found.has(key)) found.set(key, new Set()); found.get(key).add(f);
    }
  }
  return found;
}
const actions = new Set(Object.entries(TOOLS).flatMap(([n, t]) => t.actions.map(a => n + '.' + a)).concat([MESSAGE_TOOL.name + '.send', EXPORT_TOOL.name + '.make']));

test('every write a form makes is reachable by chat, or is listed as form-only with its reason', () => {
  const found = scan();
  assert.ok(found.size >= 25, 'the scan found the forms\' writes (' + found.size + ')');
  const missing = [...found.keys()].filter(k => !FORM_WRITES[k]).map(k => k + ' (' + [...found.get(k)].join(', ') + ')');
  assert.deepEqual(missing, [], 'a form writes these and FORM_WRITES does not say how the assistant reaches them');
  const stale = Object.keys(FORM_WRITES).filter(k => !found.has(k));
  assert.deepEqual(stale, [], 'FORM_WRITES lists writes that no form makes any more');
});

test('each entry names real assistant actions, or says why there is none', () => {
  for (const [key, e] of Object.entries(FORM_WRITES)) {
    assert.ok((Array.isArray(e.by) && e.by.length) !== !!e.no, key + ' has either "by" or "no"');
    for (const a of e.by || []) assert.ok(actions.has(a), key + ' names ' + a + ', which is not an action in the registry');
    if (e.no) assert.ok(e.no.length > 20, key + ' needs a real reason');
  }
  // the records an owner works with every day are all reachable by chat, none is form-only
  for (const t of ['bookings', 'expenses', 'tasks', 'stay_tasks', 'guest_services', 'stay_events', 'guest_requests', 'agencies'])
    for (const k of Object.keys(FORM_WRITES).filter(k => k.startsWith(t + '.'))) assert.ok(FORM_WRITES[k].by, k + ' must be reachable by chat');
});

test('a write whose table is a variable is known and reviewed', () => {
  const dynamic = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(SITE, f), 'utf8');
    for (const m of src.matchAll(/\bdb\.(insert|insertMany|update|softDelete|remove|restore)\((?!')([A-Za-z_.]+)/g)) dynamic.push(f + ': db.' + m[1] + '(' + m[2]);
  }
  // forms.js: the legacy memory list edits "memories" or "facts" (both mapped). ops.js: the upd() helper and the
  // delete confirm, whose tables are the literal names found by the scan above.
  assert.deepEqual([...new Set(dynamic)].sort(), ['forms.js: db.update(r.tbl', 'ops.js: db.remove(confirmDel.tbl', 'ops.js: db.update(tbl']);
});
