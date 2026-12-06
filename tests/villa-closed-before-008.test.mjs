// Before migration 008 has run on live (the rows have no closed_at), a villa can still only be deleted. Deleting it
// deletes its stays with the payments on them (bookings.house_id is "on delete cascade"), and its expenses stay as
// shared: the Net of every past year drops by its income. The question now says so plainly, with the figures, before
// anything is deleted (James, 5 December 2026, decision 19). After 008, see tests/villa-closed-site.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const LAST = Number(T.slice(0, 4)) - 1;
const H = i => '00000000-0000-4000-8000-0000000000c' + i;
// the live layout of today: houses have no closed_at
const house = (i, name, short) => ({ id: H(i), workspace_id: WS, name, short_name: short, accent: '#2F5D74', sort_order: i, notes: null, photo_path: null, description: null });
const stay = (id, h, guest, arrival, departure, more) => Object.assign({ id, workspace_id: WS, house_id: H(h), guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival, departure,
  rent_cents: 950000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }, more || {});
const app = await bootApp({ tab: 'today', house: 'all', tables: {
  houses: [house(1, 'Can Vell', 'Vell'), house(2, 'Villa Nova', 'Nova')],
  bookings: [stay('old1', 1, 'Familie Weber', LAST + '-08-01', LAST + '-08-08', { payments: [{ id: 'p1', label: 'Balance', amount: 950000, received: LAST + '-07-20', due: null }] }),
    stay('fut1', 1, 'Petrov family', plus(10), plus(17), { rent_cents: 1200000 }),
    stay('can1', 1, 'Dupont', LAST + '-06-01', LAST + '-06-08', { status: 'cancelled', rent_cents: 400000 })],
  expenses: [{ id: 'e1', workspace_id: WS, house_id: H(1), date: LAST + '-08-09', vendor: 'María', description: 'Changeover', category: 'cleaning', gross_cents: 15000, method: 'cash', deleted_at: null, needs_review: false, source: 'manual' }] } });
after(() => app.close());
const sheet = () => app.$('.scrim .sheet');
const text = () => sheet().textContent.replace(/\s+/g, ' ');

test('before migration 008 the villa can only be deleted, and the question says its income leaves every total', async () => {
  app.click(await app.until(() => app.byText('button', /^Settings$/), 'the Settings button'));
  const row = await app.until(() => app.$$('.full section.card .row').find(r => r.querySelector('.t') && r.querySelector('.t').textContent.trim() === 'Can Vell'), 'the villa');
  app.click([...row.querySelectorAll('button')].find(b => /^Edit$/.test(b.textContent.trim())));
  await app.until(() => sheet() && /Save villa/.test(text()), 'the villa form');
  assert.ok(!/Close villa/.test(text()), 'closing needs migration 008');
  assert.equal(app.$('.full .closed-villa'), null);
  app.click(app.byText('.scrim .sheet button', /^Delete this villa$/));
  await app.until(() => /Delete Can Vell\?/.test(text()), 'the first question');
  const goes = app.$('.scrim .income-goes');
  assert.ok(goes, 'the question names the income that goes');
  assert.equal(goes.textContent.replace(/\s+/g, ' ').trim(),
    'Their income disappears from your totals, past years too: €21.500 booked, €9.500 received. Its expenses stay, so the Net of those years goes down.',
    'all its stays, any year: 9,500 last year and 12,000 to come; the cancelled one was never income');
  assert.match(text(), /Its bookings are deleted for good, with the payments on them\. Bookings: 3/);
  app.click(app.byText('.scrim .sheet button', /^Keep it$/));
  await sleep(60);
  assert.deepEqual(app.log.writes, [], 'asking writes nothing');
});
