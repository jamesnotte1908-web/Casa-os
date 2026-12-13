// (33) James, 5 December 2026: the commission stays a percentage; an amount agreed by hand (not rent x percent) is kept
// as recorded and shown, and the percentage is the rule again once the rent, the percent or the agency changes. The
// booking form and the Calendar's stay sheet already do this (tests/fix-booking-commission.test.mjs). Checked here, on
// the two other places that showed or rewrote it, both wrong on the code before:
// - the stay's sheet in Operations printed "Agency commission (15%)" beside an agreed 4.000 on a rent of 30.000;
// - the chat's "Change a booking" card that repeats the rent as it is (with another change) wrote rent x percent over the
//   agreed amount (4.500 for 4.000), or 0 for an amount agreed with no percent.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, card, WS } from './helpers/app.mjs';
import { stay, hands, HOUSES } from './fix-operations-kit.mjs';

const agencies = [{ id: 'ag1', workspace_id: WS, name: 'Ibiza Luxury', commission_bps: 1500 }];
const bookings = [
  stay('b-odd', 'Hohenlohe', 2, 9, 3000000, { agency_id: 'ag1', commission_bps: 1500, commission_cents: 400000 }),   // agreed: 4.000, not 15 %
  stay('b-pct', 'Plain Percent', 11, 14, 800000, { agency_id: 'ag1', commission_bps: 1200, commission_cents: 96000 }), // 12 % of 8.000
  stay('b-amt', 'Amount Only', 16, 19, 1000000, { agency_id: 'ag1', commission_bps: null, commission_cents: 250000 })  // an amount, no percent
];
let next = null;
const app = await bootApp({ tab: 'ops', tables: { houses: HOUSES, agencies, bookings }, intake: () => next() });
after(() => app.close());
const h = hands(app);
const money = id => { const b = app.db.bookings.find(x => x.id === id); return [b.rent_cents, b.commission_bps, b.commission_cents]; };
const moneyText = () => h.moneyCard().textContent.replace(/\s+/g, ' ');

test("Operations, the stay's sheet: an agreed amount is shown as recorded, with no percent beside it that it is not", async () => {
  await h.openStay('Hohenlohe');
  assert.match(moneyText(), /Agency commission−€4\.000/, 'the recorded amount');
  assert.doesNotMatch(moneyText(), /\(15%\)/, '4.000 is not 15 % of 30.000');
  assert.match(moneyText(), /Net to you€26\.000/, 'and the net follows the recorded amount');
  await h.close();
  await h.openStay('Plain Percent');
  assert.match(moneyText(), /Agency commission \(12%\)−€960/, 'an amount that is its percent still says the percent');
  await h.close();
});

test('the chat\'s "Change a booking" card: the rent repeated as it is keeps the agreed amount; a new rent is rent x percent', async () => {
  app.click(app.byText('.nav button', /^Chat$/));
  const apply = async (fields, said) => {
    next = () => card('update_booking', fields, said); const n = app.cards().length;
    await app.send(said); await app.until(() => app.cards().length > n, 'the card'); await app.idle();
    const c = app.cards().slice(-1)[0], w = h.writes().length;
    app.click([...c.querySelectorAll('button')].find(b => /^Apply the change$/.test(b.textContent.trim())));
    await app.until(() => h.writes().length > w, 'the change to be written'); await app.sleep(60);
  };
  await apply({ booking_id: 'b-odd', rent: 30000, guest_count: 9 }, 'Hohenlohe: 9 guests, rent 30,000 as agreed');
  assert.equal(app.db.bookings.find(b => b.id === 'b-odd').guest_count, 9, 'the change was written');
  assert.deepEqual(money('b-odd'), [3000000, 1500, 400000], 'the agreed 4.000 is kept (it became 4.500)');
  await apply({ booking_id: 'b-amt', rent: 10000, guest_count: 4 }, 'Amount Only: 4 guests, rent 10,000');
  assert.deepEqual(money('b-amt'), [1000000, null, 250000], 'an amount agreed with no percent is kept (it became 0)');
  await apply({ booking_id: 'b-odd', rent: 20000 }, 'Hohenlohe: the rent is now 20,000');
  assert.deepEqual(money('b-odd'), [2000000, 1500, 300000], 'a new rent: the percentage is the rule again');
});
