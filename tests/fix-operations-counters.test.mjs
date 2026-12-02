// Operations, two small faults of the testers (1 December 2026).
// 38. The three counters at the top ("Arriving today", "Leaving today", "In the villas") were counted from the list
//     under them, so a name typed in the search box changed "In the villas" from 2 to 1.
// 35. A paying stay with a rent of 0 was shown as "Paid in full", in green. The booking form says "No rent set yet"
//     for the same stay; the sheet now says the same.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep } from './helpers/app.mjs';
import { HOUSES, HOUSE2, stay, plus, hands } from './fix-operations-kit.mjs';

const app = await bootApp({ tab: 'ops', tables: { houses: HOUSES, bookings: [
  stay('b04', 'Smith', -4, 3, 840000, { status: 'in_stay', house_id: HOUSE2 }), stay('b07', 'James Friend', -2, 2, 0, { friend: true }),
  stay('b08', 'Arrival Guest', 0, 5, 300000, { house_id: HOUSE2, status: 'option' }), stay('b09', 'Leaving Guest', -6, 0, 300000, { house_id: HOUSE2 }),
  stay('b11', 'Zero Rent', 5, 12, 0), stay('b12', 'Overpay', 14, 20, 600000, { payments: [{ id: 'p1', label: 'Deposit', due: plus(-20), amount: 400000, received: plus(-20) }, { id: 'p2', label: 'Balance', due: plus(-2), amount: 300000, received: plus(-2) }] })] } });
after(() => app.close());
const h = hands(app);
const counters = () => app.$$('.main .pair .card').map(c => c.textContent.replace(/\s+/g, ' ').trim());
const listed = () => app.$$('.ops-grid > section').map(s => ['Smith', 'James Friend', 'Arrival Guest', 'Leaving Guest', 'Zero Rent', 'Overpay'].find(n => s.textContent.includes(n)));
const search = async text => { const box = app.$('.main input[placeholder="Search guest or villa"]'); box.value = text; box.dispatchEvent(new app.win.Event('input', { bubbles: true })); await sleep(60); };
const header = () => h.moneyCard().querySelector('h3').parentElement.textContent.replace(/\s+/g, ' ').trim();

test('38: the counters say what is true today, whatever is typed in the search box or chosen as period', async () => {
  await app.until(() => /Smith/.test(app.text()), 'Operations');
  const before = counters();
  assert.deepEqual(before, ['Arriving today1', 'Leaving today1', 'In the villas2']);
  await search('Smith');
  assert.deepEqual(listed(), ['Smith'], 'the list is narrowed to the name');
  assert.deepEqual(counters(), before, 'the counters are not');
  await search('Dos');                                                    // a villa's name
  assert.deepEqual(counters(), before);
  await search('nobody of that name');
  assert.deepEqual(listed(), []);
  assert.deepEqual(counters(), before);
  await search('');
  for (const label of ['Today', 'Next 30 days', 'Everything ahead', 'Next 7 days']) { await h.range(label); assert.deepEqual(counters(), before, label); }
});

test('35: a paying stay without a rent says "No rent set yet", not "Paid in full"', async () => {
  await search('');
  await h.openStay('Zero Rent');
  assert.equal(header(), 'MoneyNo rent set yet');
  await h.close();
  // the other three headers are as they were
  await h.openStay('Overpay'); assert.equal(header(), 'MoneyPaid in full'); await h.close();
  await h.openStay('James Friend'); assert.equal(header(), 'MoneyFriends — no rent'); await h.close();
  await h.openStay('Smith'); assert.equal(header(), 'Money€8.400 still owed'); await h.close();
});
