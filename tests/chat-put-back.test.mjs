// "Undo this" on a change to a stay, a job or an expense, then "Put it back": it said "Put back" and changed nothing, the
// record kept its old values (found 2 December 2026 while adding security deposit cards, which use the same path).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, card, HOUSE, WS } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let next = null;
const app = await bootApp({ intake: () => next(), tables: { bookings: [{ id: 's1', workspace_id: WS, house_id: HOUSE, guest_name: 'Smith family', status: 'confirmed', friend: false, arrival: plus(10), departure: plus(17), rent_cents: 900000, commission_bps: null, commission_cents: 0, guest_count: 4, payments: [], extras: [], source: 'chat' }] } });
after(() => app.close());

test('a change taken back with Undo goes on again with "Put it back"', async () => {
  next = () => card('update_booking', { booking_id: 's1', guest_count: 6 }, 'Smith family · 6 guests');
  await app.send('The Smiths are 6 now');
  const c = await app.until(() => app.cards().find(x => /Smith family/.test(x.textContent)), 'the card');
  app.click(app.cardButton(c, /^Apply the change$/));
  const n = () => app.db.bookings.find(b => b.id === 's1').guest_count;
  await app.until(() => n() === 6, 'the change');
  app.click(app.byText('button', /^Undo this$/));
  await app.until(() => n() === 4, 'taken back');
  app.click(await app.until(() => app.byText('button', /^Put it back$/), 'Put it back'));
  await app.until(() => n() === 6, 'the change on again');
  await app.until(() => app.byText('button', /^Undo this$/), 'and it can be taken back again');
});
