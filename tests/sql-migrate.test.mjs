// Phase 2: the two migrations that touch existing data, tried on a database that looks like the live one
// BEFORE the migration: 020 (one booking status) and 030 (contacts and notes filled from the old places).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startStack, BASELINE, migrations } from './stack/mini.mjs';
import { stayStage } from '../site/assistant/stage.js';

const sqlText = f => readFileSync(new URL('../sql/migrations/' + f + '.sql', import.meta.url), 'utf8');
let stack, ws, house, owner;
before(async () => {
  stack = await startStack({ name: 'migrate', sql: BASELINE.concat(migrations('010_helpers')) });
  owner = await stack.createUser({ email: 'owner@test' });
  ws = (await stack.sql('insert into workspaces (name, owner_id) values ($1,$2) returning id', ['W', owner.id])).rows[0].id;
  await stack.sql("insert into members (workspace_id, email, role, user_id) values ($1,'owner@test','owner',$2)", [ws, owner.id]);
  house = (await stack.sql("insert into houses (workspace_id, name, short_name) values ($1,'Villa Sol','Sol') returning id", [ws])).rows[0].id;
});
after(async () => { await stack.close(); });
const booking = async (guest, status, ops, extra) => (await stack.sql(
  `insert into bookings (workspace_id, house_id, status, ops_status, guest_name, arrival, departure, rent_cents, check_in_time, check_out_time) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
  [ws, house, status, ops, guest, (extra && extra.arrival) || '2026-08-01', (extra && extra.departure) || '2026-08-08', 500000, (extra && extra.cin) || '15:00', (extra && extra.cout) || '11:00'])).rows[0].id;
const row = async id => (await stack.sql('select status, ops_status, checked_in_at, checked_out_at from bookings where id = $1', [id])).rows[0];

test('020: the status follows the label last chosen in Operations (fix 13)', async () => {
  const ids = {
    cancelledInOps: await booking('Cancelled in Operations', 'confirmed', 'cancelled'),
    confirmedInOps: await booking('Confirmed in Operations', 'option', 'deposit_paid'),
    inquiry: await booking('Inquiry', 'confirmed', 'inquiry'),
    tentative: await booking('Tentative', 'confirmed', 'tentative'),
    checkedIn: await booking('Checked in', 'confirmed', 'checked_in', { cin: '17:30' }),
    checkedOut: await booking('Checked out', 'option', 'checked_out', { cin: 'late', cout: '10:00' }),
    untouched: await booking('No label', 'option', null),
    legacy: await booking('Legacy in_stay', 'in_stay', 'checked_in')
  };
  const incomeBefore = (await stack.sql("select coalesce(sum(rent_cents),0)::int as n from bookings where status in ('confirmed','in_stay','completed')")).rows[0].n;
  await stack.sql(sqlText('020_status'));
  assert.equal((await row(ids.cancelledInOps)).status, 'cancelled', 'a booking cancelled in Operations no longer counts as income');
  assert.equal((await row(ids.confirmedInOps)).status, 'confirmed');
  assert.equal((await row(ids.inquiry)).status, 'enquiry');
  assert.equal((await row(ids.tentative)).status, 'option');
  const ci = await row(ids.checkedIn);
  assert.equal(ci.status, 'confirmed');
  assert.equal(ci.checked_in_at.toISOString(), '2026-08-01T15:30:00.000Z', 'arrival day at 17:30 Madrid time');
  assert.equal(ci.checked_out_at, null);
  const co = await row(ids.checkedOut);
  assert.equal(co.status, 'confirmed');
  assert.equal(co.checked_in_at.toISOString(), '2026-08-01T13:00:00.000Z', 'an unreadable time falls back to 15:00');
  assert.equal(co.checked_out_at.toISOString(), '2026-08-08T08:00:00.000Z');
  assert.deepEqual(await row(ids.untouched), { status: 'option', ops_status: null, checked_in_at: null, checked_out_at: null });
  assert.equal((await row(ids.legacy)).status, 'in_stay', 'a legacy status that already counts as confirmed is left alone');
  const incomeAfter = (await stack.sql("select coalesce(sum(rent_cents),0)::int as n from bookings where status in ('confirmed','in_stay','completed')")).rows[0].n;
  assert.equal(incomeAfter - incomeBefore, 500000 * (-3 + 2), 'three stop counting (cancelled, inquiry, tentative), two start (confirmed and checked out in Operations)');
  // safe to re-run: nothing moves the second time
  const snap = JSON.stringify((await stack.sql('select id, status, ops_status, checked_in_at, checked_out_at from bookings order by id')).rows);
  await stack.sql(sqlText('020_status'));
  assert.equal(JSON.stringify((await stack.sql('select id, status, ops_status, checked_in_at, checked_out_at from bookings order by id')).rows), snap);
});

test('020: an old copy of the site that still writes ops_status keeps the real status in step', async () => {
  const id = await booking('Old site', 'confirmed', null, { arrival: '2027-03-01', departure: '2027-03-08' });
  await stack.sql("update bookings set ops_status = 'cancelled' where id = $1", [id]);
  assert.equal((await row(id)).status, 'cancelled');
  await stack.sql("update bookings set ops_status = 'checked_in' where id = $1", [id]);
  let r = await row(id);
  assert.equal(r.status, 'confirmed'); assert.ok(r.checked_in_at); assert.equal(r.checked_out_at, null);
  await stack.sql("update bookings set ops_status = 'checked_out' where id = $1", [id]);
  r = await row(id); assert.ok(r.checked_out_at);
  // the new site writes the real status: the stale label is dropped so nothing can disagree
  await stack.sql("update bookings set status = 'cancelled' where id = $1", [id]);
  r = await row(id); assert.equal(r.status, 'cancelled'); assert.equal(r.ops_status, null);
  // inserting with a label (old chat) works too
  const id2 = (await stack.sql("insert into bookings (workspace_id, house_id, status, ops_status, guest_name, arrival, departure) values ($1,$2,'confirmed','tentative','X','2027-04-01','2027-04-02') returning id", [ws, house])).rows[0].id;
  assert.equal((await row(id2)).status, 'option');
});

test('020: the label shown on screen is the same in SQL and in the site, for every combination', async () => {
  const today = '2026-11-29'; let n = 0;
  for (const status of ['enquiry', 'option', 'confirmed', 'in_stay', 'completed', 'cancelled'])
    for (const [arrival, departure] of [['2026-11-01', '2026-11-08'], ['2026-11-25', '2026-12-02'], ['2026-11-22', '2026-11-29'], ['2026-11-29', '2026-12-06'], ['2026-11-30', '2026-12-07'], ['2026-12-01', '2026-12-08'], ['2026-12-02', '2026-12-09'], ['2027-06-12', '2027-06-19']])
      for (const cin of [null, '2026-11-25T15:00:00Z']) for (const cout of [null, '2026-11-29T09:00:00Z']) for (const paid of [false, true]) {
        const sql = (await stack.sql('select public.casa_stay_stage($1,$2,$3,$4,$5,$6,$7) as s', [status, arrival, departure, cin, cout, paid, today])).rows[0].s;
        const js = stayStage({ status, arrival, departure, checked_in_at: cin, checked_out_at: cout, payments: paid ? [{ received: '2026-11-01' }] : [{ received: null }] }, today);
        assert.equal(sql, js, JSON.stringify({ status, arrival, departure, cin, cout, paid })); n++;
      }
  assert.equal(n, 6 * 8 * 2 * 2 * 2);
});

test('030: contacts and notes are filled from agencies, guests, facts and confirmed memories; nothing old is changed', async () => {
  await stack.sql("insert into agencies (workspace_id, name, commission_bps, contact_email) values ($1,'White Angel',1500,'hello@whiteangel.example')", [ws]);
  const g = (await stack.sql("insert into guests (workspace_id, name, phone) values ($1,'Familie Müller','+49 170 000') returning id", [ws])).rows[0].id;
  await stack.sql(`insert into facts (workspace_id, label, value, active) values
    ($1,'Bob — gardener','{"people_name":"Bob","people_role":"gardener"}',true),
    ($1,'Antonio — pool','{"people_name":"Antonio","people_role":"vendor:pool"}',true),
    ($1,'Bob WhatsApp: +34 611 222 333','{"channel":"whatsapp","to":"+34 611 222 333"}',true),
    ($1,'familie muller — guest','{"people_name":"FAMILIE MULLER","people_role":"guest"}',true),
    ($1,'White Angel is always 15%',null,true),
    ($1,'Old and forgotten',null,false)`, [ws]);
  await stack.sql(`insert into memories (workspace_id, kind, subject, predicate, value, text, confirmed, active) values
    ($1,'contact','Bob','email','"bob@example.com"','Bob email',true,true),
    ($1,'contact','Ghost','phone','"+1 555"','unconfirmed guess',false,false),
    ($1,'rule','Owner','says_x','"x"','Always ask before assuming a villa',true,true)`, [ws]);
  await stack.sql("insert into tasks (workspace_id, title, assignee) values ($1,'Trim the hedges','bob'), ($1,'Call someone','Nobody Known')", [ws]);
  const before = (await stack.sql('select (select count(*) from facts) f, (select count(*) from guests) g, (select count(*) from agencies) a, (select count(*) from memories) m')).rows[0];
  await stack.sql(sqlText('030_contacts'));
  const contacts = (await stack.sql('select name, kind, role, phone, email, guest_id, agency_id from contacts where workspace_id = $1 order by name', [ws])).rows;
  assert.deepEqual(contacts.map(c => c.name), ['Antonio', 'Bob', 'Familie Müller', 'White Angel'], 'one contact per person; "FAMILIE MULLER" is the same as "Familie Müller"; the unconfirmed guess is left out');
  const by = n => contacts.find(c => c.name === n);
  assert.deepEqual([by('Bob').kind, by('Bob').role, by('Bob').phone, by('Bob').email], ['other', 'gardener', '+34 611 222 333', 'bob@example.com'], 'Bob gets his number and his email from two different old places');
  assert.deepEqual([by('Antonio').kind, by('Antonio').role], ['vendor', 'pool']);
  assert.deepEqual([by('Familie Müller').kind, by('Familie Müller').phone, by('Familie Müller').guest_id], ['guest', '+49 170 000', g]);
  assert.equal(by('White Angel').kind, 'agency'); assert.equal(by('White Angel').email, 'hello@whiteangel.example'); assert.ok(by('White Angel').agency_id);
  const tasks = (await stack.sql('select title, contact_id is not null as linked from tasks order by title')).rows;
  assert.deepEqual(tasks, [{ title: 'Call someone', linked: false }, { title: 'Trim the hedges', linked: true }]);
  const notes = (await stack.sql("select kind, body from notes where workspace_id = $1 order by body", [ws])).rows;
  assert.deepEqual(notes, [{ kind: 'rule', body: 'Always ask before assuming a villa' }, { kind: 'rule', body: 'White Angel is always 15%' }]);
  const after = (await stack.sql('select (select count(*) from facts) f, (select count(*) from guests) g, (select count(*) from agencies) a, (select count(*) from memories) m')).rows[0];
  assert.deepEqual(after, before, 'the old tables are untouched');
  // safe to re-run: no duplicates
  await stack.sql(sqlText('030_contacts'));
  assert.equal((await stack.sql('select count(*)::int n from contacts')).rows[0].n, 4);
  assert.equal((await stack.sql('select count(*)::int n from notes')).rows[0].n, 2);
});
