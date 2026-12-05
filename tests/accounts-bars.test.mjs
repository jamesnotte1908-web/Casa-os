// In Accounts on James's phone the "Income by villa" bar ran far off the right edge and dragged the page sideways:
// EUR 1,000 received on an option was measured against booked rent, which was zero.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bootApp, HOUSE, WS } from './helpers/app.mjs';
import { barPct } from '../site/lib.js';

const css = fs.readFileSync(new URL('../site/styles.css', import.meta.url), 'utf8');

test('a bar is never wider than its track', () => {
  assert.equal(barPct(100000, 1, 3), 100, 'money received on an option, measured against booked rent of zero');
  assert.equal(barPct(50, 200, 3), 25);
  assert.equal(barPct(1, 100000, 3), 3, 'a small amount stays visible');
  assert.equal(barPct(0, 0, 3), 3);
  assert.equal(barPct(500, 0, 0), 0);
  assert.match(css, /^\.bar \{[^}]*overflow: hidden/m, 'and the track cuts off whatever would stick out');
});

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const m = T.slice(0, 7);
const HOUSE2 = '00000000-0000-4000-8000-0000000000c2';
// exactly the records James had: no confirmed stay, one option with €1,000 received, two expenses
const app = await bootApp({ tab: 'money',
  tables: { houses: [{ id: HOUSE, workspace_id: WS, name: 'Ca Na Vicenta', short_name: 'Vicenta', accent: '#2F5D74', sort_order: 0 }, { id: HOUSE2, workspace_id: WS, name: 'Church', short_name: 'Church', accent: '#6F7A48', sort_order: 1 }],
    bookings: [{ id: 'b1', workspace_id: WS, house_id: HOUSE, guest_name: 'Victoria', status: 'option', friend: false, agency_id: null, arrival: m + '-10', departure: m + '-17', rent_cents: 0, commission_bps: 0, commission_cents: 0, payments: [{ id: 'p1', label: 'Deposit', amount: 100000, received: m + '-02' }], extras: [], deleted_at: null }],
    expenses: [{ id: 'e1', workspace_id: WS, house_id: HOUSE, category: 'maintenance', vendor: 'Ophelia', description: 'Wall', gross_cents: 140000, date: m + '-03', deleted_at: null },
      { id: 'e2', workspace_id: WS, house_id: HOUSE, category: 'concierge', vendor: '', description: 'Massage', gross_cents: 5000, date: m + '-04', deleted_at: null }] } });
after(() => app.close());

test('Accounts with money received on an option: every bar fits its card', async () => {
  await app.until(() => /Income by villa/i.test(app.text()), 'Accounts');
  const widths = app.$$('.bar > div').map(d => Number((d.getAttribute('style').match(/width:\s*([\d.]+)%/) || [])[1]));
  assert.ok(widths.length >= 4, 'two villas and two categories, found ' + widths.length);
  widths.forEach(w => assert.ok(w >= 0 && w <= 100, 'a bar ' + w + '% wide'));
  assert.equal(Math.max(...widths), 100, 'the largest amount fills its track');
  // James, 5 December 2026 (fault 29): a villa's figure is its "Income booked", so the villas add up to it; the €1,000
  // received on the option is in "Money received", and the strip on the card above names it
  assert.match(app.text(), /Ca Na Vicenta€0Church€0/, 'the villa figures are their income booked');
  assert.match(app.text(), /Money received€1\.000/);
});
