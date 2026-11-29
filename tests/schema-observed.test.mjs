// The local test database must BE the live database, in everything the check can see.
// sql/observed/check-all-2026-11-29.txt is what James got when he ran sql/check-all.sql on live.
// This test builds a database from sql/schema-observed.sql alone, runs the same check, and compares table by table:
// columns, types, nullability, defaults, constraints, row-level security, policies and triggers must be identical.
// If live changes, run the check again, save the new output next to the old one, and update schema-observed.sql.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startStack, BASELINE } from './stack/mini.mjs';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const CHECK = read('sql/check-all.sql');
const LIVE = read('sql/observed/check-all-2026-11-29.txt');

// "TABLE x (...)" blocks -> { name: [lines] }, without the row count, which is data and not layout
function tables(text) {
  const out = {};
  for (const block of text.split(/\n\n+/)) {
    const m = /^TABLE (\w+)\s+\(row security (ON|OFF !!), about \d+ rows\)/.exec(block);
    if (m) out[m[1]] = ['row security ' + m[2]].concat(block.split('\n').slice(1).map(l => l.replace(/\s+$/, '')));
  }
  return out;
}
const section = (text, re) => text.split('\n').filter(l => re.test(l));

let stack, local;
before(async () => { stack = await startStack({ name: 'observed', sql: BASELINE }); local = (await stack.sql(CHECK)).rows[0].casa_os_check; });
after(async () => { await stack.close(); });

test('the baseline of the tests is sql/schema-observed.sql', () => {
  assert.ok(BASELINE.some(f => /schema-observed\.sql$/.test(String(f.path || f.file || f.name || f))), 'tests/stack/mini.mjs must build on schema-observed.sql');
});

test('every table of live exists locally with the same columns, constraints, policies and triggers', () => {
  const live = tables(LIVE), mine = tables(local);
  assert.deepEqual(Object.keys(mine).sort(), Object.keys(live).sort(), 'the same 21 tables');
  assert.equal(Object.keys(live).length, 21);
  for (const name of Object.keys(live)) {
    // the vector extension is not installed on the test machine: that one column is text there
    const want = live[name].map(l => l === '    embedding vector(1024)' ? '    embedding text' : l);
    assert.deepEqual(mine[name], want, 'table ' + name + ' differs from live');
  }
});

test('row-level security is on for every table, on live and here', () => {
  for (const text of [LIVE, local]) assert.equal(section(text, /^TABLE .*row security OFF/).length, 0);
});

test('the storage rules and the two access functions are the ones live has', () => {
  assert.deepEqual(section(local, /^STORAGE policy /), section(LIVE, /^STORAGE policy /));
  const body = (text, fn) => { const m = new RegExp('CREATE OR REPLACE FUNCTION public\\.' + fn + '\\(ws uuid\\)[\\s\\S]*?\\$function\\$([\\s\\S]*?)\\$function\\$').exec(text); return m ? m[1].replace(/\r/g, '').replace(/\s+/g, ' ').trim() : null; };
  for (const fn of ['is_member', 'can_write']) { assert.ok(body(LIVE, fn), fn + ' is in the live output'); assert.equal(body(local, fn), body(LIVE, fn), fn); }
  assert.ok(section(local, /^FUNCTION my_email\(\) returns text/).length === 1 && section(local, /^FUNCTION touch_updated_at\(\) returns trigger/).length === 1);
});

test('what the live data looked like on that day is on record', () => {
  // these lines decided parts of the migrations: 'completed' and 'in_stay' are real statuses, one stay carries an
  // ops_status, payment lines hold whole cents and ids, money that belongs to no stay is a booking with source income
  assert.match(LIVE, /bookings by status: completed=4, confirmed=1, enquiry=1, option=17/);
  assert.match(LIVE, /bookings by ops_status: \(null\)=22, checked_in=1/);
  assert.match(LIVE, /bookings by source: chat=17, income=2, manual=4/);
  assert.match(LIVE, /5 lines, 5 received, 0 not whole cents, 0 without id/);
  assert.match(LIVE, /keys used inside payment lines: amount=5, due=5, id=5, label=5, method=5, received=5/);
});
