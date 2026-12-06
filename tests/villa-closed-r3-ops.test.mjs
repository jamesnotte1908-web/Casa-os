// A villa is closed instead of deleted (migration 008, decision 19), round 3, item (c): Operations, in the real site.
//   * The Status picker and the two date boxes of a stay refuse, before anything is written, a change that gives a closed
//     villa a stay to come: "Confirmed" (or "Option", "Enquiry") picked on its cancelled stay to come, a stay leaving
//     today given one more night. The picker had no such check: the database refused it and the toast showed the
//     database's own English. Other changes to its stays still go through.
//   * A phone that has not heard of the closing yet writes, and the database refuses (migration 008): the toast says it
//     in the app's plain words (db.plainError), not in the database's English.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep, HOUSE } from './helpers/app.mjs';
import { site } from './helpers/site.mjs';
import { HOUSES, HOUSE2, stay, plus, hands } from './fix-operations-kit.mjs';

// the database's words when it refuses (sql/migrations/008_house_closed.sql), for the villa the phone still thinks open
const AHEAD = 'this villa is closed, so it takes no stay to come. Reopen it in Settings, Villas, to book it again.';
const closedInDb = new Set();
// another phone has just booked two stays to come in Casa Dos, one with no name yet: closing it is refused
const LEFT = 'this villa still has stays to come: Familia Novak (' + plus(40) + ' to ' + plus(47) + '), a stay (' + plus(60) + ' to ' + plus(62) + '). Cancel them or move them to another villa first.';
const app = await bootApp({ tab: 'ops',
  tables: { houses: HOUSES.concat([Object.assign({}, HOUSES[1], { id: '00000000-0000-4000-8000-0000000000c3', name: 'Can Tres Nueva', short_name: 'Tres', sort_order: 2 })]).map(h => Object.assign({ closed_at: null }, h)), bookings: [
    stay('dup', 'Famille Dupont', 20, 27, 950000),                                  // to come, in Villa Uno
    stay('web', 'Familie Weber', -5, 0, 700000),                                    // leaves Villa Uno today
    stay('lop', 'Familia Lopez', -4, 0, 600000, { house_id: HOUSE2 })] },           // leaves Casa Dos today
  failUpdate: (table, patch, rows) => table === 'bookings' && rows.some(r => closedInDb.has(r.house_id)) && patch.departure ? { code: '23514', message: AHEAD }
    : table === 'houses' && patch.closed_at ? { code: '23514', message: LEFT } : null });
after(() => app.close());
const h = hands(app);
const db = await site('db.js');
const row = id => app.db.bookings.find(b => b.id === id);
const picker = () => h.staySheet().querySelector('select[aria-label="Status"]');
const dateBox = label => [...h.staySheet().querySelectorAll('.label')].find(l => l.textContent.trim() === label).parentElement.querySelector('input[type="date"]');
const pills = () => app.$$('.pill').map(p => p.textContent.trim());
const SAID = 'Villa Uno de Prueba is closed, so it takes no stay to come. Reopen it in Settings, Villas, to book it again.';

test('a cancelled stay to come of a closed villa set back to a stay in Operations: refused before anything is written, in plain words', async () => {
  await h.openStay('Famille Dupont');
  await h.choose(picker(), 'cancelled');
  await h.tap(/^Yes, cancel it$/);
  await app.until(() => row('dup').status === 'cancelled', 'the cancellation');
  // Villa Uno is closed (on another phone); this phone loads the records again
  app.db.houses.find(x => x.id === HOUSE).closed_at = new Date().toISOString();
  db.requestReload();
  await app.until(() => !pills().includes('Uno'), 'the closing reaching this phone');
  const n = h.writes().length;
  for (const pick of ['confirmed', 'tentative', 'inquiry']) {
    await h.choose(picker(), pick);
    await app.until(() => h.toast().includes(SAID), 'the message for ' + pick);
    assert.equal(h.writes().length, n, pick + ': nothing is written');
    assert.equal(picker().value, 'cancelled', pick + ': the picker shows what is saved');
    assert.equal(row('dup').status, 'cancelled');
    await sleep(60);
  }
  await h.close();
});

test('a stay of a closed villa that leaves today: one more night is refused before anything is written; its first night can still change', async () => {
  await h.openStay('Familie Weber');
  const n = h.writes().length;
  await h.choose(dateBox('Check-out'), plus(2));
  await app.until(() => h.toast().includes(SAID), 'the message');
  assert.equal(h.writes().length, n, 'nothing is written');
  assert.equal(dateBox('Check-out').value, plus(0), 'the box goes back to the saved day');
  assert.equal(row('web').departure, plus(0));
  // a change that gives the villa no stay to come is still saved (its first night moved one day back)
  await h.choose(dateBox('Check-in'), plus(-6));
  await app.until(() => h.writes().length === n + 1, 'the write');
  assert.deepEqual(h.writes()[n].patch, { arrival: plus(-6) });
  await h.close();
});

test('a phone that has not heard of the closing: the database refuses, and the toast is the app\'s plain words, not the database\'s English', async () => {
  closedInDb.add(HOUSE2);   // Casa Dos is closed in the database; this phone still has it open
  assert.ok(pills().includes('Dos'));
  await h.openStay('Familia Lopez');
  const n = h.writes().length;
  await h.choose(dateBox('Check-out'), plus(3));
  await app.until(() => /takes no stay to come/i.test(h.toast()), 'the refusal');
  assert.equal(h.toast().trim(), 'This villa is closed, so it takes no stay to come. Reopen it in Settings, Villas, to book it again.');
  assert.ok(!h.toast().includes(AHEAD), 'not the database\'s own sentence');
  assert.equal(h.writes().length, n, 'nothing is written');
  assert.equal(dateBox('Check-out').value, plus(0), 'the box goes back to the saved day');
  await h.close();
});

test('closing a villa that another phone has just booked: the database refuses, and the toast names the stays in the app\'s words', async () => {
  const { fmtDay } = await site('lib.js');
  app.click(app.byText('.titlebar button', /^Settings$/));
  const villaRow = await app.until(() => app.$$('.full section.card .row').find(r => r.querySelector('.t') && r.querySelector('.t').textContent.trim() === 'Casa Dos Inventada'), 'the villa in Settings');
  app.click([...villaRow.querySelectorAll('button')].find(b => /^Edit$/.test(b.textContent.trim())));
  await app.until(() => h.sheet() && /Save villa/.test(h.sheetText()), 'the villa form');
  await h.tap(/^Close villa$/);
  await h.tap(/^Yes, close it$/);
  await app.until(() => /stays to come/i.test(h.toast()), 'the refusal');
  assert.equal(h.toast().trim(), 'This villa still has stays to come: Familia Novak (' + fmtDay(plus(40)) + ' – ' + fmtDay(plus(47)) + '), a stay (' + fmtDay(plus(60)) + ' – ' + fmtDay(plus(62)) + '). Cancel them or move them to another villa first.');
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(h.toast()), 'days as the app writes them');
  assert.equal(app.db.houses.find(x => x.id === HOUSE2).closed_at, null, 'nothing is written');
});
