// Accounts > "Who brought the business", seen while the testers' faults of 1 December 2026 were fixed.
// When an agency is removed (Settings > Agencies), its stays keep their commission and are listed with the direct
// bookings: the question asked before removing says so. On the phone that removed it the stays still carried the old
// agency until the database had answered, and the card showed TWO lines called "Direct bookings".
// No figure is changed here: the same stays, the same rent and commission, in one line instead of two.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const m = T.slice(0, 7);
const stay = (id, guest, d, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: m + '-' + d, departure: m + '-' + String(Number(d) + 3).padStart(2, '0'), rent_cents: 800000, commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }, more || {});
const app = await bootApp({ tab: 'money', tables: { agencies: [{ id: 'a1', workspace_id: WS, name: 'White Angel', commission_bps: 1200 }],
  bookings: [stay('b1', 'Agency Guest', '05', { agency_id: 'a1', commission_bps: 1200, commission_cents: 96000 }), stay('b2', 'Direct Guest', '12'),
    // booked through an agency that has been removed since: the stay still names it, the list of agencies does not
    stay('b3', 'Removed Agency Guest', '20', { agency_id: 'a-removed', commission_bps: 1500, commission_cents: 120000 })] } });
after(() => app.close());
const card = () => app.$$('.main section.card').find(c => /^Who brought the business/.test(c.textContent.trim()));
const lines = () => [...card().querySelectorAll('.row')].map(r => [r.querySelector('.t').textContent.trim(), r.querySelector('.m').textContent.replace(/\s+/g, ' ').trim(), r.querySelector('.amt').textContent.trim()]);
const cents = s => Number(s.replace(/[€.]/g, '').replace(',', '.')) * 100;

test('the stays of an agency that is no longer in the list are in the one line "Direct bookings"', async () => {
  await app.until(() => card(), 'Accounts');
  assert.deepEqual(lines(), [
    ['White Angel', '1 stay · commission −€960 · you keep €7.040', '€8.000'],
    ['Direct bookings', '2 stays · commission −€1.200 · you keep €14.800', '€16.000']
  ], 'there were two lines called "Direct bookings"');
  // the lines add up to "Income booked" on the same screen, in cents
  assert.equal(lines().reduce((n, l) => n + cents(l[2]), 0), 2400000);
  assert.match(app.$$('.kpi').map(k => k.textContent).join('|'), /Income booked€24\.000\|.*Agency commission−€2\.160/);
  assert.deepEqual(app.log.writes, []);
});
