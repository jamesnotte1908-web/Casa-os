// Accounts > For your accountant, fault 36 of the testers (1 December 2026):
// - the message after "Export for Excel" counted the removed expenses too: "7 lines" with 6 on the screen;
// - with a category picked in the list above ("Garden", 1 expense shown) the file still held every expense of the
//   period, and the card called them "these expenses".
// The file itself was right and is not changed: every expense of the period, removed ones marked VOID, so that the
// accountant can see what was taken back. Only what the screen SAYS about the file is changed.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';
import { csvForExpenses } from '../site/lib.js';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const m = T.slice(0, 7), lastYear = (Number(T.slice(0, 4)) - 1) + '-06-15';
const exp = (id, date, category, gross_cents, vendor, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, date, category, gross_cents, vendor, description: 'For ' + category, method: 'transfer', receipt_path: null, needs_review: false, deleted_at: null, invoice_number: null, source: 'manual', net_cents: null, vat_cents: null }, more || {});
const HOUSE2 = '00000000-0000-4000-8000-0000000000c2';
const expenses = [exp('e1', m + '-01', 'garden', 12000, 'Antonio Torres'), exp('e2', m + '-01', 'pool', 35050, 'Piscinas Ibiza'), exp('e3', m + '-01', 'electricity', 123456, 'Endesa'),
  exp('e4', m + '-01', 'garden', 9999, 'Removed Vendor', { deleted_at: m + '-01T08:00:00Z' }), exp('e5', lastYear, 'garden', 50000, 'Last Year'),
  exp('e6', m + '-01', 'cleaning', 48000, 'Maria Limpieza', { house_id: HOUSE2 }), exp('e7', m + '-01', 'water', 6000, 'Aqualia', { house_id: HOUSE2 })];
const app = await bootApp({ tab: 'money', house: HOUSE, tables: { expenses,
  houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null }, { id: HOUSE2, workspace_id: WS, name: 'Villa Sol', short_name: 'Sol', accent: '#6F7A48', sort_order: 1, notes: null, photo_path: null }] } });
after(() => app.close());

// the file the phone would save: caught where the browser is handed it
const files = []; const realCreate = globalThis.URL.createObjectURL;
globalThis.URL.createObjectURL = blob => { files.push(blob); return realCreate(blob); };
const lastFile = async () => (await files[files.length - 1].text()).replace(/^﻿/, '').split('\r\n').map(l => l.split(';').map(c => c.replace(/^"|"$/g, '')));
const toast = () => (app.$('.toast') || { textContent: '' }).textContent;
const cardOf = title => app.$$('.main section.card').find(c => new RegExp('^' + title).test(c.textContent.trim()));
const listed = () => [...cardOf('Expenses').querySelectorAll('.row .t')].map(x => x.textContent.trim());
const exportNow = async () => { const n = files.length; app.click(app.byText('.main button', /^Export for Excel$/)); await app.until(() => files.length === n + 1, 'the file'); await sleep(30); };
const cents = s => Math.round(Number(s.replace(/\./g, '').replace(',', '.')) * 100);

test('the message counts the expenses on the screen and names the removed ones apart', async () => {
  await app.until(() => cardOf('For your accountant') && listed().length === 3, 'Accounts with three expenses');
  await exportNow();
  assert.match(toast(), /^3 lines for .+, and 1 removed \(marked VOID\) — file ready$/, 'it said "4 lines" with 3 on the screen');
  const rows = await lastFile();
  assert.deepEqual(rows.slice(1).map(r => [r[0], r[8], r[11]]), [['e1', '120,00', 'OK'], ['e2', '350,50', 'OK'], ['e3', '1234,56', 'OK'], ['e4', '99,99', 'VOID']], 'the file is as before: every expense of the period, the removed one marked VOID');
  const ok = rows.slice(1).filter(r => r[11] === 'OK').reduce((n, r) => n + cents(r[8]), 0);
  assert.equal(ok, 170506, 'the OK lines add up to the expenses of the period, in cents');
  assert.match(app.$$('.kpi').map(k => k.textContent).join('|'), /Expenses−€1\.705,06/, 'which is the figure on the screen');
});

test('the export function says how many lines the file has and how many of them are removed ones', () => {
  const blau = csvForExpenses(expenses, [], HOUSE, 'this_month', T);
  assert.deepEqual([blau.count, blau.removed], [4, 1], 'count is every line in the file; removed is how many of them are VOID');
  const sol = csvForExpenses(expenses, [], HOUSE2, 'this_month', T);
  assert.deepEqual([sol.count, sol.removed], [2, 0]);
});

test('with a category picked above, the card says that the file holds every expense, and it does', async () => {
  assert.doesNotMatch(cardOf('For your accountant').textContent, /not only the ones picked above/, 'no extra line while all expenses are shown');
  app.click([...cardOf('Expenses').querySelectorAll('.chip')].find(c => c.textContent.trim() === 'Garden'));
  await app.until(() => listed().length === 1, 'only the garden expense in the list');
  assert.match(cardOf('For your accountant').textContent, /The file holds every expense of this period, not only the ones picked above\./);
  await exportNow();
  const rows = await lastFile();
  assert.deepEqual(rows.slice(1).map(r => r[0]), ['e1', 'e2', 'e3', 'e4']);
  assert.match(toast(), /^3 lines for .+, and 1 removed \(marked VOID\) — file ready$/);
  assert.deepEqual(app.log.writes, [], 'an export writes nothing to the records');
});

// Seen on the way, the same slip as the testers' fault 17 in To do: "Garden" is still picked from the test above, and
// Villa Sol has no garden expense. The list said "Nothing here yet — add an expense by hand…" with no button lit.
test('a category the next villa has no expense for falls back to "All expenses"; a villa with nothing removed gets the plain message', async () => {
  const chips = () => [...cardOf('Expenses').querySelectorAll('.chip')].map(c => c.textContent.trim() + (c.classList.contains('on') ? '*' : ''));
  assert.deepEqual(chips().filter(c => /\*$/.test(c)), ['Garden*']);
  app.click(app.byText('.pills .pill', /^Sol$/));
  await app.until(() => chips().some(c => /^Cleaning/.test(c)), 'Villa Sol');
  assert.deepEqual(listed().sort(), ['Aqualia', 'Maria Limpieza'], 'its expenses are listed');
  assert.deepEqual(chips(), ['All expenses*', 'Needs review', 'Cleaning', 'Water']);
  assert.doesNotMatch(cardOf('Expenses').textContent, /Nothing here yet/);
  assert.doesNotMatch(cardOf('For your accountant').textContent, /not only the ones picked above/);
  await exportNow();
  assert.match(toast(), /^2 lines for [^,]+ — file ready$/);
  assert.deepEqual((await lastFile()).slice(1).map(r => [r[0], r[11]]).sort(), [['e6', 'OK'], ['e7', 'OK']]);
});
