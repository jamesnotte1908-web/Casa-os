// James, 5 December 2026 (faults 29, 30, 31): on live (database before migration 040) every money figure is added up in
// the browser. Those sums now follow 040's rules exactly, so no figure changes on the day 040 runs: "Income booked" with
// money received that belongs to no stay, money received on an option kept out of it, "Income by villa" adding up to
// "Income booked", and "Still owed" = per stay that counts as income, rent + extras - received, never below zero.
// A three-villa season is written into the local database with every migration (to 060); the browser's functions,
// fed the records as the site loads them, must give what get_totals, get_owed and casa_stay_money give, for every
// period and every villa. (The screens themselves: tests/owed-040-app.test.mjs.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack } from './stack/mini.mjs';
import { seedSeason, recordsOf, databaseFigures, PERIODS } from './owed-040-season.mjs';
import { moneyFigures, owedStays, stayMoney, moneySummary } from '../site/lib.js';
if (!globalThis.localStorage) globalThis.localStorage = { getItem: () => null }; // lib.js names the month in the language chosen

let stack, f, R, D;
before(async () => { stack = await startStack({ name: 'owed040' }); f = await seedSeason(stack); R = await recordsOf(stack); D = await databaseFigures(stack, f); });
after(async () => { if (stack) await stack.close(); });
const villas = () => [null].concat(Object.values(f.villa));

test('the season has what the rules are about', () => {
  assert.ok(R.bookings.some(b => b.source === 'income') && R.bookings.some(b => b.status === 'option' && b.payments.some(p => p.received)), 'money of no stay, money on an option');
  assert.ok(R.bookings.some(b => b.status === 'confirmed' && !b.payments.length), 'a confirmed stay with no payment line');
  assert.ok(R.bookings.some(b => b.deposit_kept_cents > 0) && R.bookings.some(b => b.deposit_received_on && !b.deposit_returned_on), 'a security deposit kept in part, one held');
  assert.ok(D.totals['this month|all'].booked_cents > 0 && D.owed.all.stays.length >= 5, 'this month has income and several stays owe');
});

test('Income booked, commission, expenses and money received: the browser = get_totals, every period and every villa', () => {
  for (const [name, from, to] of PERIODS) for (const h of villas()) {
    const db = D.totals[name + '|' + (h || 'all')], mine = moneyFigures(R.bookings, R.expenses, from, to, h);
    const at = name + ', ' + (h ? R.houses.find(x => x.id === h).name : 'all villas');
    assert.deepEqual({ booked: mine.revenue, commission: mine.comm, expenses: mine.exp, received: mine.received },
      { booked: db.booked_cents, commission: db.commission_cents, expenses: db.expenses_cents, received: db.received_cents }, at);
  }
});

test('money received that belongs to no stay is in Income booked; money received on an option is only in Money received (29, 30)', () => {
  const m = moneyFigures(R.bookings, R.expenses, PERIODS[0][1], PERIODS[0][2], f.villa.xumeu);
  assert.equal(m.revenue, 19600000 + 4500000, 'Al-Rashid\'s rent and WEBER KLAUS\'s 45,000 of no stay; not the Villeneuve option');
  assert.equal(m.received, 4500000 + 4440000, 'WEBER KLAUS and the 44,400 on the option; Al-Rashid paid last month');
});

test('Income by villa adds up to Income booked, and each villa is get_totals by villa', () => {
  for (const [name, from, to] of PERIODS) {
    const all = moneyFigures(R.bookings, R.expenses, from, to, null).revenue;
    const each = R.houses.map(h => moneyFigures(R.bookings, R.expenses, from, to, h.id).revenue);
    assert.equal(each.reduce((n, x) => n + x, 0), all, name + ': the villas add up');
    for (const h of R.houses) { const g = D.byVilla[name].find(x => x.key === h.id); assert.equal(moneyFigures(R.bookings, R.expenses, from, to, h.id).revenue, g ? g.booked_cents : 0, name + ', ' + h.name); }
  }
});

test('Still owed: the same stays, order, amounts and open lines as get_owed, for all villas and each villa (31)', () => {
  for (const h of villas()) {
    const db = D.owed[h || 'all'], mine = owedStays(R.bookings, R.guest_services, h);
    assert.equal(mine.total, db.total_cents);
    assert.equal(mine.total, D.totals['all time|' + (h || 'all')].owed_cents, 'and get_totals says the same');
    assert.deepEqual(mine.stays.map(s => [s.booking.guest_name, s.owed, s.rent, s.extras, s.received, s.lines.map(p => p.id)]),
      db.stays.map(s => [s.guest, s.owed_cents, s.rent_cents, s.extras_price_cents, s.received_cents, s.lines.map(l => l.id)]), h || 'all villas');
  }
  const names = owedStays(R.bookings, R.guest_services, null).stays.map(s => s.booking.guest_name);
  assert.ok(names.includes('Lord and Lady Ashcombe'), 'a confirmed stay with no payment line owes its whole rent');
  for (const n of ['Famille de Villeneuve', 'Morgan', 'Tom and Kate', 'Novak family', 'Deleted Guest', 'Enquiry Smith', 'Rossi family']) assert.ok(!names.includes(n), n + ' owes nothing in the total');
  const ar = owedStays(R.bookings, R.guest_services, null).stays.find(s => s.booking.guest_name === 'Al-Rashid family');
  assert.equal(ar.owed, 19600000 + 780000 + 450000 - 9800000, 'rent + the charter + the chef (not the cancelled yoga) - received; the security deposit is not in it');
});

test('one stay\'s own figures (its sheet, the old assistant): casa_stay_money for every stay', () => {
  for (const row of D.money) {
    const b = R.bookings.find(x => x.id === row.booking_id), m = stayMoney(b, R.guest_services);
    assert.deepEqual([m.rent, m.extrasPrice, m.extrasCost, m.received, m.unpaid, m.owed, m.balance],
      [row.rent_cents, row.extras_price_cents, row.extras_cost_cents, row.received_cents, row.unpaid_lines_cents, row.owed_cents, row.balance_cents], b.guest_name);
  }
});

test('what the old assistant is told is still owed: the same total and stays, worked out by code', () => {
  const s = moneySummary(R.bookings, R.expenses, R.houses, '2026-12-05', R.guest_services).still_owed;
  assert.equal(Math.round(s.total * 100), D.owed.all.total_cents);
  assert.equal(s.stays_owing, D.owed.all.stays.length);
  assert.deepEqual(s.biggest.map(x => [x.guest, Math.round(x.owed * 100)]), D.owed.all.stays.slice(0, 5).map(x => [x.guest, x.owed_cents]));
  assert.match(s.how_to_read, /say total, never add up/);
});
