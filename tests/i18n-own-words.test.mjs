// Found in the phone sweep of 30 November 2026, with the language set to French: the app rewrote words inside the
// owner's own text. A task "Pool and beach towels for fourteen guests" became "... for fourteen invités", a chat
// message "120 in cash" became "120 dans cash", and the app's own label "Add the standard check-in and check-out tasks"
// became "check-dans". Cause: the live translator replaced a list of English words in every text on the page.
// Now it replaces them only in a piece the app itself made of those words and figures ("7 nights", "· you keep").
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const OWN = ['Pool and beach towels for fourteen guests', 'Check air conditioning in every bedroom', 'Ask the Smiths about their stay of ten nights'];
const app = await bootApp({ tab: 'ops', lang: 'fr',
  tables: { bookings: [{ id: 'b1', workspace_id: WS, house_id: HOUSE, guest_name: 'Alexander', status: 'confirmed', friend: false, agency_id: null, arrival: plus(1), departure: plus(8), rent_cents: 500000, commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct', guest_count: 4 }],
    stay_tasks: OWN.map((title, i) => ({ id: 's' + i, workspace_id: WS, booking_id: 'b1', event_id: null, phase: 'checkin', title, status: 'pending', sort_order: i })) } });
after(() => app.close());

test('French: the owner\'s own words are shown as written; the app\'s own small phrases are still translated', async () => {
  await app.until(() => /Alexander/.test(app.text()), 'the stay in Operations');
  await app.sleep(120);                                              // the translator works one frame later
  for (const line of OWN) assert.ok(app.text().includes(line), 'shown as written: "' + line + '"\npage: ' + app.text().slice(0, 600));
  assert.doesNotMatch(app.text(), /invités about|fourteen invités|dans every|séjour of|sur ten|check-dans/);
  // the app's own phrases, made of the listed words and figures only, are still translated
  const root = app.doc.getElementById('root');
  const probe = app.doc.createElement('div');
  probe.innerHTML = '<p id="a">7 nights</p><p id="b">· you keep</p><p id="c">3 of 12 nights booked</p><p id="d">guests · leaves</p><p id="e">120 in cash</p><p id="f">Add the standard check-in and check-out tasks</p><p id="g">2 Dec · overdue</p>';
  root.appendChild(probe);
  await app.sleep(120);
  const got = id => app.doc.getElementById(id).textContent;
  assert.equal(got('a'), '7 nuits');
  assert.equal(got('b'), '· vous gardez');
  assert.equal(got('c'), '3 sur 12 nuits réservés');
  assert.equal(got('d'), 'invités · part le');
  assert.equal(got('e'), '120 in cash', 'somebody\'s own sentence');
  assert.equal(got('f'), 'Add the standard check-in and check-out tasks', 'a label without a translation stays English; it is not half translated');
  assert.equal(got('g'), '2 Dec · en retard');
  probe.remove();
});
