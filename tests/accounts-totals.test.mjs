// Phase 2 acceptance: Accounts and Today read get_totals() from the database, the function the assistant reads too.
// Before migration 040 has run, the sums made in the browser are shown (tests/verify_accounts.test.mjs).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS } from './helpers/app.mjs';

const HOUSE2 = '00000000-0000-4000-8000-0000000000c2';
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const m = T.slice(0, 7), y = T.slice(0, 4);
// what the database answers: deliberately NOT what the browser would add up, so the test can tell which one is shown
const fromDb = { booked_cents: 1000000, commission_cents: 150000, extras_price_cents: 45000, extras_cost_cents: 30000, expenses_cents: 50000, net_cents: 815000, received_cents: 990000, owed_cents: 10000, stays: 1 };
const app = await bootApp({ tab: 'money',
  tables: { houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0 }, { id: HOUSE2, workspace_id: WS, name: 'Villa Sol', short_name: 'Sol', accent: '#6F7A48', sort_order: 1 }],
    bookings: [{ id: 'b1', workspace_id: WS, house_id: HOUSE, guest_name: 'Familia Ricci', status: 'confirmed', friend: false, agency_id: null, arrival: m + '-10', departure: m + '-17', rent_cents: 1000000, commission_bps: 1500, commission_cents: 150000, payments: [{ id: 'p1', label: 'Deposit', amount: 300000, received: m + '-01' }], extras: [], deleted_at: null }],
    expenses: [{ id: 'e1', workspace_id: WS, house_id: HOUSE, category: 'pool', vendor: 'Antonio', description: 'Pool', gross_cents: 50000, date: m + '-05', deleted_at: null }] },
  rpc: (fn, args) => { if (fn === 'casa_schema_version') return 40; if (fn === 'get_totals') return { totals: fromDb }; return undefined; } });
after(() => app.close());
const totalsCalls = () => app.log.rpc.filter(c => c.fn === 'get_totals').map(c => c.args);
const kpis = () => app.$$('.kpi').map(k => k.textContent.replace(/\s+/g, ' ').trim());

test('Accounts shows the database\'s figures, extras included, for the period and villa on screen', async () => {
  await app.until(() => kpis().some(k => /Net€8\.150/.test(k)), 'the Net from the database');
  assert.deepEqual(kpis(), ['Income booked€10.000', 'Money received€9.900', 'Agency commission−€1.500', 'Extras charged to guests€450', 'Extras cost−€300', 'Expenses−€500', 'Net€8.150']);
  const last = new Date(Date.UTC(Number(y), Number(m.slice(5)), 0)).toISOString().slice(0, 10);
  assert.deepEqual(totalsCalls()[0], { p_workspace: WS, p_from: m + '-01', p_to: last, p_house: null, p_group: 'none' });
  const before = totalsCalls().length;
  app.click(app.byText('.chip', /^This year$/));
  await app.until(() => totalsCalls().length > before, 'totals for the year');
  assert.deepEqual(totalsCalls().slice(-1)[0], { p_workspace: WS, p_from: y + '-01-01', p_to: y + '-12-31', p_house: null, p_group: 'none' });
  app.click(app.byText('.pill', /^Sol$/));
  await app.until(() => totalsCalls().slice(-1)[0].p_house === HOUSE2, 'totals for the chosen villa');
});

test('Today shows the same function\'s figures for this month', async () => {
  app.click(app.byText('.pill', /^All villas$/));
  app.click(app.byText('.nav button', /^Today$/));
  // "Agency commission" is now the label on Accounts too: wait for Today itself (its greeting) and for this month's call
  await app.until(() => app.$('.hero-sub') && totalsCalls().slice(-1)[0].p_from === m + '-01' && kpis().some(k => /Net€8\.150/.test(k)), 'the Net on Today');
  assert.doesNotMatch(app.text(), /€8\.000/, 'the browser\'s own sum (without extras) is never shown once the database is the source');
  assert.deepEqual(kpis().filter(k => /€/.test(k)), ['Income booked€10.000', 'Money received€9.900', 'Agency commission−€1.500', 'Extras charged to guests€450', 'Extras cost−€300', 'Expenses−€500', 'Net€8.150']);
  assert.equal(totalsCalls().slice(-1)[0].p_from, m + '-01');
  assert.deepEqual(app.log.writes, []);
});
