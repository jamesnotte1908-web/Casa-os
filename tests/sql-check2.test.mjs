// sql/check-2.sql is pasted into the live SQL editor from a phone. It has to be ONE read-only query with ONE cell,
// it must run on the live layout as it is today (before any migration) and after every migration, and it must not
// show a name, an amount or an address.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startStack, BASELINE } from './stack/mini.mjs';
import { seed } from './fixtures.mjs';

const CHECK = readFileSync(new URL('../sql/check-2.sql', import.meta.url), 'utf8');
let live, full, f;
before(async () => { live = await startStack({ name: 'check2live', sql: BASELINE }); full = await startStack({ name: 'check2full' }); f = await seed(full); });
after(async () => { await live.close(); await full.close(); });

test('one statement that only reads', () => {
  const statements = CHECK.replace(/--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  assert.equal(statements.length, 1);
  assert.match(statements[0], /^select /i);
  assert.doesNotMatch(statements[0], /\b(insert|update|delete|alter|create|drop|grant|revoke|truncate)\b/i);
});

test('on the live layout of today: one cell, with the body of my_email and the state of the default grants', async () => {
  const r = await live.sql(CHECK);
  assert.deepEqual([r.fields.map(x => x.name), r.rows.length], [['casa_os_check_2'], 1]);
  const o = JSON.parse(r.rows[0].casa_os_check_2);
  assert.match(o.my_email, /auth\.jwt\(\) ->> 'email'/, 'the body is shown, so it can be read whether the email is the login\'s own');
  assert.ok(Array.isArray(o.default_grants));
  assert.deepEqual([o.members_without_at, o.schema_version, o.villa_close_008], [0, 0, 0]);
});

test('after every migration, with a season of records: counts only, no name, amount or address', async () => {
  await full.sql("update bookings set ops_status = 'checked_in' where id = $1", [f.stay.ricci]);
  const text = (await full.sql(CHECK)).rows[0].casa_os_check_2;
  const o = JSON.parse(text);
  assert.equal(o.schema_version, 1); assert.equal(o.villa_close_008, 1, 'migration 008 has run'); assert.equal(o.agencies, 2); assert.ok(o.open_jobs_with_a_name >= 1);
  assert.deepEqual(Object.keys(o.bookings_with_operations_label), ['confirmed / checked_in']);
  for (const secret of ['Ricci', 'Müller', 'Bob', 'Ibiza Luxury', '+34', '@example', 'maria@', '12000', '8000']) assert.ok(!text.includes(secret), 'the check shows "' + secret + '"');
});
