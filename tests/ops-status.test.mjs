// Phase 2, one booking status. After migration 020 a booking's label is derived from stored facts (status, checked in,
// checked out, dates, payments) in one place, and the Operations picker writes those facts, not a second status.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';
import { site } from './helpers/site.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const stay = over => Object.assign({ id: 'b1', workspace_id: WS, house_id: HOUSE, guest_name: 'Familie Müller', status: 'confirmed', friend: false, agency_id: null, arrival: plus(10), departure: plus(17), rent_cents: 1000000,
  commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'chat', source_channel: 'direct', ops_status: null, check_in_time: '15:00', check_out_time: '11:00' }, over || {});

const app = await bootApp({ tab: 'ops', tables: { bookings: [stay({ checked_in_at: null, checked_out_at: null, ops_status: 'checked_out' })] } });
after(() => app.close());
const ops = await site('ops.js');

test('the label: derived from facts once the row carries them, the old rules before the migration', () => {
  // after migration 020 (the row has checked_in_at): a leftover ops_status is ignored, the facts decide
  assert.equal(ops.opsStatusOf(stay({ checked_in_at: null, checked_out_at: null, ops_status: 'checked_out' }), T), 'confirmed');
  assert.equal(ops.opsStatusOf(stay({ checked_in_at: null, checked_out_at: null, payments: [{ id: 'p', amount: 100000, received: T }] }), T), 'deposit_paid');
  assert.equal(ops.opsStatusOf(stay({ checked_in_at: null, checked_out_at: null, arrival: plus(1), departure: plus(8) }), T), 'preparing');
  assert.equal(ops.opsStatusOf(stay({ checked_in_at: T + 'T14:00:00Z', checked_out_at: null, arrival: plus(-1), departure: plus(6) }), T), 'checked_in');
  assert.equal(ops.opsStatusOf(stay({ checked_in_at: T + 'T14:00:00Z', checked_out_at: T + 'T10:00:00Z', arrival: plus(-7), departure: T }), T), 'checked_out');
  assert.equal(ops.opsStatusOf(stay({ checked_in_at: null, checked_out_at: null, status: 'option' }), T), 'tentative');
  assert.equal(ops.opsStatusOf(stay({ checked_in_at: null, checked_out_at: null, status: 'cancelled', ops_status: 'checked_in' }), T), 'cancelled');
  // before the migration the row has no such column: the stored ops_status still wins, as it always did
  assert.equal(ops.opsStatusOf(stay({ ops_status: 'checked_out' }), T), 'checked_out');
  assert.equal(ops.opsStatusOf(stay({ ops_status: null }), T), 'confirmed');
});

test('the Operations picker writes facts, and offers only what a person can decide', async () => {
  app.click(await app.until(() => app.byText('.chip', /^Next 30 days$/), 'the period buttons'));
  const row = await app.until(() => [...app.$$('.card, .row, button, div')].reverse().find(el => /Familie Müller/.test(el.textContent || '')), 'the stay on the Operations screen');
  let el = row; for (let i = 0; i < 6 && el && !app.$('select[aria-label="Status"]'); i++) { app.click(el); await sleep(60); el = el.parentElement; }
  const sel = await app.until(() => app.$('select[aria-label="Status"]'), 'the status picker');
  assert.equal(sel.value, 'confirmed', 'the label comes from the facts, not from the leftover ops_status');
  const options = [...sel.querySelectorAll('option')].map(o => [o.value, !!o.disabled]);
  assert.deepEqual(options, [['inquiry', false], ['tentative', false], ['confirmed', false], ['checked_in', false], ['checked_out', false], ['cancelled', false]], 'deposit paid, preparing and completed follow from payments and dates; they are not choices');
  sel.value = 'checked_in'; sel.dispatchEvent(new app.win.Event('change', { bubbles: true }));
  await app.until(() => app.log.writes.length === 1, 'the write');
  const w = app.log.writes[0];
  assert.deepEqual([w.op, w.table, w.id], ['update', 'bookings', 'b1']);
  assert.deepEqual(Object.keys(w.patch).sort(), ['checked_in_at', 'checked_out_at', 'status']);
  assert.equal(w.patch.status, 'confirmed'); assert.equal(w.patch.checked_out_at, null); assert.match(w.patch.checked_in_at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(w.patch.ops_status, undefined, 'no second status is written');
  await app.until(() => app.$('select[aria-label="Status"]').value === 'checked_in', 'the picker to show the new stage');
});
