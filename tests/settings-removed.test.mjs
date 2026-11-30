// Settings > "Removed and cancelled". The tab was there from the first version, and every remove message says
// "you can put it back from Settings", but the tab drew nothing: the list was worked out and never shown, and removed
// records were not even loaded. Found in the phone sweep of 30 November 2026.
// Now it lists removed stays, expenses and jobs and cancelled stays, and "Put back" brings one back. A stay whose
// nights have been given to someone else in the meantime is not put back on top of them.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const stay = (id, guest, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: plus(a), departure: plus(d), rent_cents: 500000, commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }, more || {});
const GONE = new Date(Date.now() - 86400e3).toISOString();
const app = await bootApp({ tab: 'today',
  tables: { bookings: [stay('b-live', 'Living Guest', 10, 17), stay('b-gone', 'Removed Guest', 30, 37, { deleted_at: GONE }), stay('b-clash', 'Clash Guest', 12, 15, { deleted_at: GONE }), stay('b-canc', 'Cancelled Guest', 50, 57, { status: 'cancelled' })],
    expenses: [{ id: 'e-gone', workspace_id: WS, house_id: HOUSE, vendor: 'Removed Vendor', category: 'pool', description: 'Filter', gross_cents: 32000, method: 'cash', date: plus(-3), deleted_at: GONE }, { id: 'e-live', workspace_id: WS, house_id: HOUSE, vendor: 'Living Vendor', category: 'pool', description: 'Salt', gross_cents: 4000, method: 'cash', date: plus(-2), deleted_at: null }],
    tasks: [{ id: 'k-gone', workspace_id: WS, house_id: HOUSE, title: 'Removed job', category: 'pool', due: plus(2), priority: 'normal', status: 'open', assignee: null, completed_at: null, deleted_at: GONE }] } });
after(() => app.close());
const tabText = () => (app.$('.full') || { textContent: '' }).textContent.replace(/\s+/g, ' ');
const putBack = name => { const row = app.$$('.full .row').find(r => r.textContent.includes(name)); return [...row.querySelectorAll('button')].find(b => /^Put back$/.test(b.textContent.trim())); };
const toast = () => (app.$('.toast') || { textContent: '' }).textContent;

test('the tab lists what was removed and what was cancelled, and nothing that is still there', async () => {
  app.click(app.byText('button', /^Settings$/));
  await app.until(() => app.$('.full'), 'Settings');
  app.click(app.$$('.full .chip').find(c => c.textContent.trim() === 'Removed and cancelled'));
  await app.until(() => /Removed Vendor/.test(tabText()), 'the removed records');
  for (const name of ['Removed Guest', 'Clash Guest', 'Cancelled Guest', 'Removed Vendor', 'Removed job']) assert.ok(tabText().includes(name), name + ' is listed');
  for (const name of ['Living Guest', 'Living Vendor']) assert.ok(!tabText().includes(name), name + ' is not removed and is not listed');
  assert.match(tabText(), /€320/);
});

test('"Put back" brings an expense back; a stay whose nights are taken is not put back on top of the other', async () => {
  app.click(putBack('Removed Vendor'));
  await app.until(() => app.db.expenses.find(e => e.id === 'e-gone').deleted_at === null, 'the expense in the records again');
  await app.until(() => !tabText().includes('Removed Vendor'), 'the expense to leave the list');
  app.click(putBack('Clash Guest'));
  await app.until(() => /Those nights are taken now by Living Guest/.test(toast()), 'the message about the taken nights');
  assert.ok(app.db.bookings.find(b => b.id === 'b-clash').deleted_at, 'still removed');
  app.click(putBack('Removed Guest'));
  await app.until(() => app.db.bookings.find(b => b.id === 'b-gone').deleted_at === null, 'the stay in the records again');
});

test('a cancelled stay comes back as an option, to be confirmed by the owner', async () => {
  app.click(putBack('Cancelled Guest'));
  await app.until(() => app.db.bookings.find(b => b.id === 'b-canc').status === 'option', 'the stay as an option');
  await app.until(() => /Put back as an option/.test(toast()), 'the message');
});
