// The villa's default checklist reaches a stay once. Before migration 052 the Operations screen copies it itself (as it
// always did). From 052 on it asks the database to do it (casa_ensure_stay_tasks), because what a screen holds can be a
// moment behind: a stay made by a card arrives before its tasks do, and copying from that doubled the list.
// (Review of 29 November 2026; the database side is in tests/chat-write-review.test.mjs.)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const stay = (id, guest) => ({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: plus(3), departure: plus(8), rent_cents: 500000,
  commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'chat', source_channel: 'direct', ops_status: null, checked_in_at: null, checked_out_at: null });
const defaults = [['d1', 'checkin', 'Clean house', 1], ['d2', 'checkin', 'Prepare beds', 2], ['d3', 'checkout', 'Villa inspection', 1]].map(([id, phase, title, sort_order]) => ({ id, workspace_id: WS, house_id: HOUSE, phase, title, sort_order }));

let schema = 52;
const app = await bootApp({ tab: 'ops',
  tables: { bookings: [stay('b1', 'Parker'), stay('b2', 'Lopez')], house_default_tasks: defaults,
    // Lopez already has the list (a card made the stay and copied it in the same write)
    stay_tasks: defaults.map((d, i) => ({ id: 's' + i, workspace_id: WS, booking_id: 'b2', event_id: null, phase: d.phase, title: d.title, status: 'pending', sort_order: d.sort_order })) },
  rpc: (fn, args) => { if (fn === 'casa_schema_version') return schema; if (fn === 'get_totals') return { totals: {} }; if (fn === 'casa_ensure_stay_tasks') return ['new-1', 'new-2', 'new-3']; return undefined; } });
after(() => app.close());

test('from migration 052 on: the screen asks the database to copy the checklist, and inserts nothing itself', async () => {
  await app.until(() => app.log.rpc.some(c => c.fn === 'casa_ensure_stay_tasks'), 'the call to the database');
  await sleep(150);
  const asked = app.log.rpc.filter(c => c.fn === 'casa_ensure_stay_tasks').map(c => c.args.p_booking);
  assert.ok(asked.includes('b1'), 'for the stay that has no tasks on this screen yet');
  assert.ok(!asked.includes('b2'), 'not for a stay whose tasks are already here');
  assert.deepEqual(app.log.writes.filter(w => w.table === 'stay_tasks'), [], 'the browser wrote no task row');
});
