// Phase 2: every total comes from get_totals() in the database, under the caller's row-level security.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack } from './stack/mini.mjs';
import { seed, SEASON_2026, TODAY } from './fixtures.mjs';

let stack, f;
before(async () => { stack = await startStack({ name: 'totals' }); f = await seed(stack); });
after(async () => { await stack.close(); });
const totals = (who, args) => stack.rpc(who.token, 'get_totals', Object.assign({ p_workspace: f.ws, p_from: '2026-01-01', p_to: '2026-12-31' }, args || {}));

test('the 2026 season adds up to the figures worked out by hand', async () => {
  const t = (await totals(f.owner)).totals;
  for (const k of Object.keys(SEASON_2026)) assert.equal(t[k], SEASON_2026[k], k);
  assert.equal(t.net_cents, t.booked_cents - t.commission_cents + t.extras_price_cents - t.extras_cost_cents - t.expenses_cents, 'net is booked - commission + extras - expenses');
  assert.equal(t.unpaid_lines_cents, 200000, 'the one payment line still open is Weber\'s balance');
});

test('money received is its own line and is never part of net (fix 11)', async () => {
  const t = (await totals(f.owner)).totals;
  assert.notEqual(t.net_cents, t.booked_cents + t.received_cents - t.commission_cents - t.expenses_cents);
});

test('the sample month of fix 11: 10,000 booked, 1,500 commission, 500 expenses gives 8,000', async () => {
  const s2 = await startStack({ name: 'totals_sample' });
  try {
    const o = await s2.createUser({ email: 'o@test' });
    const ws = (await s2.sql('insert into workspaces (name, owner_id) values ($1,$2) returning id', ['W', o.id])).rows[0].id;
    await s2.sql("insert into members (workspace_id, email, role, user_id) values ($1,'o@test','owner',$2)", [ws, o.id]);
    const h = (await s2.sql("insert into houses (workspace_id, name, short_name) values ($1,'Can Blau','Blau') returning id", [ws])).rows[0].id;
    await s2.sql(`insert into bookings (workspace_id, house_id, status, guest_name, arrival, departure, rent_cents, commission_bps, commission_cents, payments)
      values ($1,$2,'confirmed','Familia Ricci','2026-11-10','2026-11-17',1000000,1500,150000,$3)`, [ws, h, JSON.stringify([{ id: 'p1', label: 'Deposit', amount: 300000, received: '2026-11-01' }, { id: 'p2', label: 'Balance', amount: 700000, received: '2026-11-08' }])]);
    await s2.sql("insert into expenses (workspace_id, house_id, category, vendor, description, gross_cents, date) values ($1,$2,'pool','Antonio','Pool',50000,'2026-11-05')", [ws, h]);
    const t = (await s2.rpc(o.token, 'get_totals', { p_workspace: ws, p_from: '2026-11-01', p_to: '2026-11-30' })).totals;
    assert.equal(t.net_cents, 800000);
    assert.equal(t.received_cents, 1000000);
    assert.equal(t.owed_cents, 0);
  } finally { await s2.close(); }
});

test('one villa, and the breakdowns by villa, month, category and agency', async () => {
  const sol = (await totals(f.owner, { p_house: f.villa.sol })).totals;
  assert.equal(sol.booked_cents, 800000 + 1600000 + 50000);
  assert.equal(sol.expenses_cents, 42000 + 9650 + 22000 + 18730 + 28940 + 54000, 'shared expenses are left out of a villa total, as before');
  const byVilla = (await totals(f.owner, { p_group: 'villa' })).groups;
  assert.deepEqual(byVilla.map(g => g.label).sort(), ['Can Roca', 'Casa Blanca', 'Shared', 'Villa Sol']);
  assert.equal(byVilla.reduce((n, g) => n + g.net_cents, 0), SEASON_2026.net_cents, 'the villas add up to the total');
  const byMonth = (await totals(f.owner, { p_group: 'month' })).groups;
  assert.equal(byMonth.find(g => g.key === '2026-08').booked_cents, 1600000);
  assert.equal(byMonth.reduce((n, g) => n + g.expenses_cents, 0), SEASON_2026.expenses_cents);
  const byCat = (await totals(f.owner, { p_group: 'category' })).groups;
  assert.equal(byCat.find(g => g.key === 'electricity').expenses_cents, 28940 + 31275);
  const byAgency = (await totals(f.owner, { p_group: 'agency' })).groups;
  assert.equal(byAgency.find(g => g.label === 'White Angel').commission_cents, 360000);
  assert.equal(byAgency.find(g => g.key === 'direct').booked_cents, 950000 + 50000);
});

test('a cancelled stay, an option, a friend stay and a deleted row count for nothing', async () => {
  const before = (await totals(f.owner, { p_from: '2027-01-01', p_to: '2027-12-31' })).totals;
  assert.equal(before.booked_cents, 900000 + 1000000 + 1200000, 'Smith A, Müller, Ricci; not the option Smith B, not the cancelled Dupont');
  await stack.sql('update bookings set deleted_at = now() where id = $1', [f.stay.ricci]);
  const afterDel = (await totals(f.owner, { p_from: '2027-01-01', p_to: '2027-12-31' })).totals;
  assert.equal(afterDel.booked_cents, 900000 + 1000000);
  await stack.sql('update bookings set deleted_at = null where id = $1', [f.stay.ricci]);
});

test('get_owed lists the stays behind the owed total, with their open payment lines', async () => {
  const o = await stack.rpc(f.owner.token, 'get_owed', { p_workspace: f.ws });
  assert.equal(o.total_cents, SEASON_2026.owed_cents);
  const weber = o.stays.find(s => s.guest === 'Familie Weber');
  assert.equal(weber.owed_cents, 80000, 'what should still reach him: 8,000 less White Angel\'s 1,200, less the 6,000 received');
  assert.equal(weber.commission_cents, 120000, 'and the commission the agency keeps is given with it');
  assert.deepEqual(weber.lines.map(l => [l.label, l.amount_cents]), [['Balance', 200000]]);
});

test('a viewer may read totals; a stranger gets an error and sees no row of this workspace', async () => {
  assert.equal((await totals(f.viewer)).totals.booked_cents, SEASON_2026.booked_cents);
  await assert.rejects(() => totals(f.stranger), e => e.code === '42501');
  await assert.rejects(() => stack.rpc(null, 'get_totals', { p_workspace: f.ws, p_from: '2026-01-01', p_to: '2026-12-31' }));
  const own = await stack.rpc(f.stranger.token, 'get_totals', { p_workspace: f.otherWs, p_from: '2027-01-01', p_to: '2027-12-31' });
  assert.equal(own.totals.booked_cents, 500000, 'he sees his own workspace only');
});

test('a malformed payment line cannot break a total', async () => {
  await stack.sql(`update bookings set payments = payments || '[{"id":"bad","label":"x","amount":"oops","received":"not-a-date"}]'::jsonb where id = $1`, [f.stay.garcia26]);
  const t = (await totals(f.owner)).totals;
  assert.equal(t.received_cents, SEASON_2026.received_cents);
  await stack.sql(`update bookings set payments = (select jsonb_agg(e) from jsonb_array_elements(payments) e where e->>'id' <> 'bad') where id = $1`, [f.stay.garcia26]);
});

test('bad arguments are refused with a clear message', async () => {
  await assert.rejects(() => totals(f.owner, { p_group: 'weekday' }), /unknown group/);
  await assert.rejects(() => totals(f.owner, { p_from: '2026-12-31', p_to: '2026-01-01' }), /before/);
});
