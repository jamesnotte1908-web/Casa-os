// Fix 11: Net must not count income twice.
// One made-up month: a €10,000 stay, 15% commission, €10,000 received in two payments, a €500 expense.
// True result: 10,000 - 1,500 - 500 = €8,000. Money received is its own line and is never added to Net.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { site, renderText } from './helpers/site.mjs';

const lib = await site('lib.js');
const { Accounts, Today } = await site('screens.js');
after(() => setTimeout(() => process.exit(process.exitCode || 0), 50).unref()); // the database client keeps timers alive

const T = lib.today(); const m = T.slice(0, 7);
const S = {
  activeHouse: 'all', canWrite: false,
  ws: { id: 'w1', name: 'Test' }, user: { id: 'u1', email: 'owner@example.com', user_metadata: { full_name: 'Owner Test' } },
  houses: [{ id: 'h1', name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74' }],
  agencies: [{ id: 'a1', name: 'White Angel', commission_bps: 1500 }],
  bookings: [{
    id: 'b1', house_id: 'h1', guest_name: 'Familia Ricci', status: 'confirmed', friend: false, agency_id: 'a1',
    arrival: m + '-10', departure: m + '-17', rent_cents: 1000000, commission_bps: 1500, commission_cents: 150000,
    payments: [{ id: 'p1', label: 'Deposit', amount: 300000, received: m + '-01' }, { id: 'p2', label: 'Balance', amount: 700000, received: m + '-08' }]
  }],
  expenses: [{ id: 'e1', house_id: 'h1', category: 'pool', vendor: 'Antonio', description: 'Pool', gross_cents: 50000, date: m + '-05' }],
  tasks: [], stay_tasks: [], guest_services: [], stay_events: [], guest_requests: [], guests: [], house_default_tasks: []
};
const kpi = (text, label) => { const i = text.indexOf(label); return i < 0 ? null : text.slice(i, i + 220); };

test('Accounts: Net is booked minus commission minus expenses (€8.000, not €18.000)', async () => {
  const text = await renderText(Accounts, { S, open: () => {}, toast: () => {} });
  const row = kpi(text, 'Income booked');
  assert.ok(row, 'the summary rows are rendered');
  assert.match(row, /Income booked €10\.000/);
  assert.match(row, /Money received €10\.000/);
  assert.match(row, /Agency commission −€1\.500/);
  assert.match(row, /Expenses −€500/);
  assert.match(row, /Net €8\.000/);
  assert.doesNotMatch(row, /18\.000/);
});

test('Today: the month card shows the same Net (€8.000)', async () => {
  const text = await renderText(Today, { S, open: () => {}, setTab: () => {}, toast: () => {} });
  const row = kpi(text, 'Income booked');
  assert.ok(row, 'the month card is rendered');
  assert.match(row, /Net €8\.000/);
  assert.doesNotMatch(row, /18\.000/);
});
