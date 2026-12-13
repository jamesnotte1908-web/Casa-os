// Migration 008 (a villa is closed instead of deleted, decision 19), round 3. Not run on live yet, so it is changed in
// place; it must stay safe to run twice, right after 007 and in the full order (tests/sql-order.test.mjs).
//   (a) the stay guard also looks at the Operations status (ops_status). From 020 on, casa_ops_status_sync turns that
//       label into the stay's status, and triggers of one kind run in the order of their names: the guard was called
//       casa_booking_open_villa, ran first and saw the old status, so "Confirmed" picked in Operations on a cancelled stay
//       to come of a closed villa gave that villa a stay to come. It is now casa_villa_open_guard and runs after it.
//   (b) the day a villa is closed is the database's clock (now()), never the phone's (the Calendar counts the villa in
//       every month up to that day), and once set it is never moved: only Reopen clears it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startStack, BASELINE, migrations } from './stack/mini.mjs';

const SQL = fs.readFileSync(new URL('../sql/migrations/008_house_closed.sql', import.meta.url), 'utf8');
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const near = (a, b, what) => assert.ok(Math.abs(new Date(a) - new Date(b)) < 5 * 60 * 1000, what + ': ' + a + ' vs ' + b);
const guards = async st => (await st.sql("select tgname from pg_trigger where not tgisinternal and tgrelid = 'public.bookings'::regclass and tgname in ('casa_booking_open_villa', 'casa_villa_open_guard', 'casa_ops_status_sync') order by tgname")).rows.map(r => r.tgname);

async function people(st, tag) {
  const owner = await st.createUser({ email: 'owner-' + tag + '@casa.test', name: 'Olive Owner' });
  const ws = (await st.sql('insert into workspaces (name, owner_id) values ($1, $2) returning id', ['Villas', owner.id])).rows[0].id;
  await st.sql("insert into members (workspace_id, email, role, user_id) values ($1, $2, 'owner', $3)", [ws, owner.email, owner.id]);
  const villa = async (name, short, i) => (await st.sql('insert into houses (workspace_id, name, short_name, sort_order) values ($1, $2, $3, $4) returning id', [ws, name, short, i])).rows[0].id;
  return { owner, ws, villa, as: (text, params) => st.sqlAs(owner.token, text, params) };
}

let live;
before(async () => { live = await startStack({ name: 'close008r3', sql: BASELINE.concat(migrations('007_security_deposit')) }); });
after(async () => { await live.close(); });

test('(b) the closing day is the database\'s clock, not the one the phone sends, and once set it is never moved', async () => {
  await live.sql(SQL); await live.sql(SQL);
  const p = await people(live, 'b'), vell = await p.villa('Can Vell', 'Vell', 0);
  const dbNow = (await live.sql('select now() n')).rows[0].n;
  const closed = (await p.as("update houses set closed_at = '2020-01-01T00:00:00Z' where id = $1 returning closed_at", [vell])).rows[0].closed_at;
  near(closed, dbNow, 'closed today, whatever date the phone sent');
  assert.equal((await p.as("update houses set closed_at = '2031-06-01T00:00:00Z' where id = $1 returning closed_at", [vell])).rows[0].closed_at.toISOString(), closed.toISOString(), 'a later date is not taken');
  assert.equal((await p.as("update houses set closed_at = '2019-06-01T00:00:00Z' where id = $1 returning closed_at", [vell])).rows[0].closed_at.toISOString(), closed.toISOString(), 'an earlier date is not taken');
  assert.equal((await p.as("update houses set name = 'Can Vell Vell' where id = $1 returning closed_at", [vell])).rows[0].closed_at.toISOString(), closed.toISOString(), 'editing the villa keeps it');
  // only Reopen clears it, and closing again takes the day of the new closing
  assert.equal((await p.as('update houses set closed_at = null where id = $1 returning closed_at', [vell])).rows[0].closed_at, null);
  near((await p.as("update houses set closed_at = '2001-01-01T00:00:00Z' where id = $1 returning closed_at", [vell])).rows[0].closed_at, dbNow, 'closed again: today');
  // a villa added already closed (by an old phone or a crafted request) is closed today too
  const added = (await p.as("insert into houses (workspace_id, name, short_name, sort_order, closed_at) values ($1, 'Late villa', 'Late', 5, '2018-03-01T00:00:00Z') returning closed_at", [p.ws])).rows[0].closed_at;
  near(added, dbNow, 'added closed: today');
  // a villa added open stays open
  assert.equal((await p.as("insert into houses (workspace_id, name, short_name, sort_order) values ($1, 'Open villa', 'Open', 6) returning closed_at", [p.ws])).rows[0].closed_at, null);
  // the Supabase dashboard and the SQL editor are not touched by the guard: James can still put a date by hand
  assert.equal((await live.sql("update houses set closed_at = '2024-03-01T00:00:00Z' where id = $1 returning closed_at", [vell])).rows[0].closed_at.toISOString(), '2024-03-01T00:00:00.000Z');
});

test('(a) the stay guard is named so it runs after the Operations status sync; the first name is dropped, also from a database that had it', async () => {
  // a database where an earlier 008 made the guard under its first name
  await live.sql("create trigger casa_booking_open_villa before insert or update of house_id, status on bookings for each row execute function public.casa_booking_open_villa()");
  assert.deepEqual(await guards(live), ['casa_booking_open_villa', 'casa_villa_open_guard']);
  await live.sql(SQL);
  assert.deepEqual(await guards(live), ['casa_villa_open_guard'], 'one guard, under its new name');
  const cols = (await live.sql("select pg_get_triggerdef(oid) d from pg_trigger where tgname = 'casa_villa_open_guard'")).rows[0].d;
  assert.match(cols, /UPDATE OF house_id, status, deleted_at, arrival, departure, source, ops_status/, cols);
  assert.ok(['casa_ops_status_sync', 'casa_villa_open_guard'].sort()[0] === 'casa_ops_status_sync', 'Postgres runs triggers of one kind in the order of their names');
});

test('(a) with every migration: "Confirmed" (or "Tentative") picked in Operations on a cancelled stay to come of a closed villa is refused; the stay stays cancelled', async () => {
  const full = await startStack({ name: 'close008r3full' });
  try {
    assert.deepEqual(await guards(full), ['casa_ops_status_sync', 'casa_villa_open_guard']);
    const p = await people(full, 'a'), roca = await p.villa('Can Roca', 'Roca', 0), sol = await p.villa('Villa Sol', 'Sol', 1);
    const stay = async (house, guest, a, d, status) => (await full.sql("insert into bookings (workspace_id, house_id, guest_name, arrival, departure, rent_cents, status, payments) values ($1, $2, $3, $4, $5, 950000, $6, '[]') returning id", [p.ws, house, guest, a, d, status])).rows[0].id;
    const dupont = await stay(roca, 'Dupont', plus(20), plus(27), 'cancelled');
    const weber = await stay(roca, 'Familie Weber', '2025-08-01', '2025-08-08', 'confirmed');
    const rossi = await stay(sol, 'Rossi family', plus(30), plus(37), 'cancelled');
    await p.as("update houses set closed_at = now() where id = $1", [roca]);
    const row = async id => (await full.sql('select status, ops_status from bookings where id = $1', [id])).rows[0];
    for (const label of ['confirmed', 'tentative', 'inquiry', 'deposit_paid', 'checked_in']) {
      await assert.rejects(p.as('update bookings set ops_status = $2 where id = $1', [dupont, label]), e => /this villa is closed, so it takes no stay to come/.test(e.message) && e.code === '23514', label);
      assert.equal((await row(dupont)).status, 'cancelled', label);
    }
    // the same label with the status sent beside it is refused too
    await assert.rejects(p.as("update bookings set ops_status = 'confirmed', status = 'confirmed' where id = $1", [dupont]), /takes no stay to come/);
    // its past stay's label can still change (checked out), and a cancelled stay to come in an open villa can be confirmed
    await p.as("update bookings set ops_status = 'checked_out' where id = $1", [weber]);
    assert.equal((await row(weber)).status, 'confirmed');
    await p.as("update bookings set ops_status = 'confirmed' where id = $1", [rossi]);
    assert.equal((await row(rossi)).status, 'confirmed');
    // cancelling through the label is fine (it takes nothing to come), and once reopened it can be confirmed again
    await p.as("update bookings set ops_status = 'cancelled' where id = $1", [dupont]);
    await p.as('update houses set closed_at = null where id = $1', [roca]);
    await p.as("update bookings set ops_status = 'confirmed' where id = $1", [dupont]);
    assert.equal((await row(dupont)).status, 'confirmed');
    // 008 run once more after 060 (James may run it late): still one guard, after the sync, and the schema number stays
    await full.sql(SQL); await full.sql(SQL);
    assert.deepEqual(await guards(full), ['casa_ops_status_sync', 'casa_villa_open_guard']);
    assert.equal((await full.sql('select public.casa_schema_version() v')).rows[0].v, 61, 'the number of the last migration (061)');
  } finally { await full.close(); }
});
