// James, 1 December 2026: Operations stopped at "Next 30 days". A guest who comes in two months, or next year, was
// nowhere on that screen. A fourth button, "Everything ahead", shows every stay that has not ended yet.
// Checklists are still only made for the stays of the next 30 days: opening this list must not write a checklist for
// every booking of next season.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const stay = (id, guest, a, d) => ({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: plus(a), departure: plus(d), rent_cents: 500000, commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' });
const app = await bootApp({ tab: 'ops', tables: { bookings: [stay('b-soon', 'Soon Guest', 3, 9), stay('b-two', 'Two Months Guest', 70, 77), stay('b-year', 'Next Year Guest', 400, 414), stay('b-past', 'Past Guest', -20, -13)],
  house_default_tasks: [{ id: 'd1', workspace_id: WS, house_id: HOUSE, phase: 'checkin', title: 'Clean house', sort_order: 1 }], stay_tasks: [] } });
after(() => app.close());
const shown = () => ['Soon Guest', 'Two Months Guest', 'Next Year Guest', 'Past Guest'].filter(n => app.text().includes(n));
const range = label => app.click(app.$$('.chip').find(c => c.textContent.trim() === label));

test('"Everything ahead" shows the stays two months and a year away; the other ranges are as before', async () => {
  await app.until(() => /Soon Guest/.test(app.text()), 'Operations');
  assert.deepEqual(shown(), ['Soon Guest'], 'next 7 days');
  range('Next 30 days'); await sleep(40);
  assert.deepEqual(shown(), ['Soon Guest']);
  range('Everything ahead');
  await app.until(() => shown().length === 3, 'all the stays ahead');
  assert.deepEqual(shown(), ['Soon Guest', 'Two Months Guest', 'Next Year Guest'], 'in order of arrival, and nothing that has ended');
  await sleep(150);
  assert.deepEqual([...new Set(app.db.stay_tasks.map(t => t.booking_id))], ['b-soon'], 'a checklist only for the stay of the next 30 days');
});
