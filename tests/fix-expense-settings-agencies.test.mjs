// Settings > Agencies, two faults the testers found on 1 December 2026.
// 14. Typing an agency that is already in the list with a new percentage answered "Added" and changed nothing, and
//     there was no other way to change its percentage. "abc" was taken as no percentage and "150" as 150%.
// 15. "Remove" removed the agency at one tap, with no question, although its stays then show as direct bookings.
// An agency's percentage is its usual rate, offered when a new stay is put in. Stays already in the records keep the
// percentage and the commission they were saved with: this test checks that they are not touched.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const stay = (id, guest, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'confirmed', friend: false, agency_id: 'a1', arrival: plus(a), departure: plus(d), rent_cents: 800000, commission_bps: 1200, commission_cents: 96000, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'agency' }, more || {});
const app = await bootApp({ tab: 'today', tables: {
  agencies: [{ id: 'a1', workspace_id: WS, name: 'White Angel', commission_bps: 1200 }],
  bookings: [stay('b1', 'Agency Guest', 5, 12), stay('b2', 'Second Guest', 20, 25), stay('b3', 'Cancelled Guest', 30, 35, { status: 'cancelled' }), stay('b4', 'Direct Guest', 40, 45, { agency_id: null, commission_bps: null, commission_cents: 0 })] } });
after(() => app.close());
const card = () => app.$$('.full section.card').find(c => /^Agencies/.test(c.textContent.trim()));
const type = (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); };
const toast = () => (app.$('.toast') || { textContent: '' }).textContent;
const add = async (name, pct) => { type(card().querySelector('input[placeholder="Agency name"]'), name); await sleep(30); type(card().querySelector('input[placeholder="15 %"]'), pct); await sleep(30); app.click(app.byText('.full section.card button', /^Add$/)); };
const agencies = () => app.db.agencies.map(a => [a.name, a.commission_bps]);
const writes = table => app.log.writes.filter(w => w.table === table);
const boxes = () => [card().querySelector('input[placeholder="Agency name"]').value, card().querySelector('input[placeholder="15 %"]').value];

test('fault 14: an agency typed again with a new percentage gets that percentage, and the app says "Saved"', async () => {
  app.click(await app.until(() => app.byText('button', /^Settings$/), 'the Settings button'));
  app.click(await app.until(() => app.$$('.full .chip').find(c => c.textContent.trim() === 'Agencies'), 'the Agencies tab'));
  await app.until(() => card() && /White Angel/.test(card().textContent), 'the list of agencies');
  await add('white angel', '15');
  await app.until(() => app.db.agencies[0].commission_bps === 1500, 'the new percentage in the records');
  await app.until(() => /^Saved$/.test(toast()), 'the message "Saved"');
  assert.deepEqual(agencies(), [['White Angel', 1500]], 'the same agency, not a second one');
  await app.until(() => /15% commission/.test(card().textContent), 'the list to show 15%');
  assert.deepEqual(boxes(), ['', ''], 'the boxes are empty again');
  // stays that are already in the records keep what they were saved with
  assert.deepEqual(writes('bookings'), [], 'no stay was written');
  assert.deepEqual(app.db.bookings.filter(b => b.agency_id === 'a1').map(b => [b.commission_bps, b.commission_cents]), [[1200, 96000], [1200, 96000], [1200, 96000]]);
});

test('fault 14: the same agency with no percentage, or with the percentage it has, is not "Added": the app says it is there', async () => {
  const before = writes('agencies').length;
  await add('White Angel', '');
  await app.until(() => /White Angel is already in the list/.test(toast()), 'the message that it is already there');
  await add('White Angel', '15');
  await sleep(120);
  assert.equal(writes('agencies').length, before, 'nothing was written');
  assert.deepEqual(agencies(), [['White Angel', 1500]]);
});

test('fault 14: a percentage that is not a number above 0 and up to 100 is refused, and what was typed stays in the boxes', async () => {
  // the reviewer: "0" for an agency in the list wiped its usual rate and said "Saved"
  const rate = app.db.agencies.find(x => x.name === 'White Angel').commission_bps;
  await add('White Angel', '0');
  await app.until(() => /must be a number above 0 and up to 100/.test(toast()), 'the refusal of 0');
  await sleep(60);
  assert.equal(app.db.agencies.find(x => x.name === 'White Angel').commission_bps, rate, 'the usual rate is as it was');
  const before = writes('agencies').length;
  for (const bad of ['abc', '150', '-5', '12,5,5', '0']) {
    await add('Nueva', bad);
    await app.until(() => /must be a number above 0 and up to 100/.test(toast()), 'the refusal of "' + bad + '"');
    await sleep(60);
    assert.equal(writes('agencies').length, before, '"' + bad + '" wrote nothing');
    assert.deepEqual(boxes(), ['Nueva', bad]);
  }
  await add('Nueva', '12,5');
  await app.until(() => app.db.agencies.length === 2, 'the new agency');
  await app.until(() => /^Added$/.test(toast()), 'the message "Added"');
  await add('Ibiza Lux', '20 %');
  await app.until(() => app.db.agencies.length === 3, 'the third agency');
  await add('No Percent', '');
  await app.until(() => app.db.agencies.length === 4, 'an agency with no percentage');
  assert.deepEqual(agencies(), [['White Angel', 1500], ['Nueva', 1250], ['Ibiza Lux', 2000], ['No Percent', null]]);
});

const removeLink = name => [...app.$$('.full section.card .row').find(r => r.querySelector('.t').textContent.trim() === name).querySelectorAll('button')].find(b => /^Remove$/.test(b.textContent.trim()));
const question = () => app.$('.scrim .sheet');

test('fault 15: "Remove" asks first and says how many stays use the agency; "Keep it" removes nothing', async () => {
  app.click(removeLink('White Angel'));
  await app.until(() => question() && /Remove this agency\?/.test(question().textContent), 'the question');
  await sleep(60);
  assert.equal(app.db.agencies.some(a => a.id === 'a1'), true, 'not removed by the first tap');
  assert.deepEqual(writes('agencies').filter(w => w.op === 'delete'), []);
  assert.match(question().textContent, /White Angel/);
  assert.match(question().textContent, /Stays booked through it: 2\./, 'the two stays that count; the cancelled one is not counted');
  assert.match(question().textContent, /listed as direct bookings/);
  app.click(app.byText('.scrim .sheet button', /^Keep it$/));
  await app.until(() => !question(), 'the question to close');
  assert.equal(app.db.agencies.some(a => a.id === 'a1'), true);
});

test('fault 15: "Yes, remove it" removes the agency; the stays keep their commission', async () => {
  app.click(removeLink('White Angel'));
  app.click(await app.until(() => question() && app.byText('.scrim .sheet button', /^Yes, remove it$/), 'the question'));
  await app.until(() => !app.db.agencies.some(a => a.id === 'a1'), 'the agency to be removed');
  await app.until(() => !question() && /^Removed$/.test(toast()), 'the message "Removed"');
  assert.deepEqual(app.db.bookings.filter(b => b.id === 'b1').map(b => [b.rent_cents, b.commission_bps, b.commission_cents]), [[800000, 1200, 96000]]);
  // an agency no stay uses is asked about too, in fewer words
  app.click(removeLink('No Percent'));
  await app.until(() => question() && /Stays booked through it: 0\./.test(question().textContent), 'the question for an unused agency');
  assert.doesNotMatch(question().textContent, /direct bookings/);
  app.click(app.byText('.scrim .sheet button', /^Keep it$/));
});

test('an agency is found by its exact name: "White_Angel" is a new agency, not another spelling of White Angel', async () => {
  // In the live database "_" in a pattern stands for any letter, so the percentage typed for "White_Angel" would have
  // been written on White Angel. The name is now compared here, letter for letter, whatever the capitals.
  const src = (await import('node:fs')).readFileSync(new URL('../site/db.js', import.meta.url), 'utf8');
  assert.ok(!/ilike\('name'/.test(src), 'no agency is looked up with a pattern any more');
  await add('Sol Rentals', '10');
  await app.until(() => app.db.agencies.some(x => x.name === 'Sol Rentals'), 'the agency to compare with');
  const n = app.db.agencies.length;
  await add('Sol_Rentals', '30');
  await app.until(() => app.db.agencies.length === n + 1, 'a new agency');
  assert.equal(app.db.agencies.find(x => x.name === 'Sol Rentals').commission_bps, 1000, 'the other agency keeps its rate');
  assert.equal(app.db.agencies.find(x => x.name === 'Sol_Rentals').commission_bps, 3000);
  await add('SOL RENTALS', '10');
  await app.until(() => /is already in the list/.test(toast()), 'capitals do not make a new agency');
  assert.equal(app.db.agencies.length, n + 1);
});
