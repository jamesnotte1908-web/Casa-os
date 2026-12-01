// What James hit on his phone in the night of 1 December 2026, in the chat he uses today (the old assistant):
//   * "Change Alexander's check in time to be 8 am": the card was right, "Apply the change" answered
//     "Cannot coerce the result to a single JSON object". The site never sent a time: it sent an EMPTY change, and the
//     database answers an empty change with that sentence.
//   * "What's the revenue I made this year": "There is no recorded revenue", while Accounts showed 1.000 received. The
//     assistant was told only the rent of confirmed stays, and the Worker rebuilt even that from stays without rent.
//   * the answer buttons "Direct" and "direct";
//   * "Shall I remember: ...?" stuck at the top of the chat, on top of the "Waiting on you" line.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';
import { bootApp, card, answer, HOUSE, WS, sleep } from './helpers/app.mjs';
import { site } from './helpers/site.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const Y = T.slice(0, 4);
let next = null;
const mem = (id, text) => ({ id, workspace_id: WS, kind: 'contact', subject: 'Ophelia', predicate: 'email', value: { email: text }, text, confidence: 1, confirmed: false, active: false, superseded_by: null, times_used: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
const app = await bootApp({ intake: body => next(body),
  tables: { bookings: [{ id: 'b1', workspace_id: WS, house_id: HOUSE, guest_name: 'Alexander', status: 'option', friend: false, agency_id: null, arrival: plus(1), departure: plus(7), rent_cents: 700000, commission_bps: null, commission_cents: 0,
      payments: [{ id: 'p1', label: 'Deposit', amount: 100000, due: T, received: T }], extras: [], deleted_at: null, source: 'chat', source_channel: 'direct', check_in_time: null, check_out_time: null }],
    expenses: [{ id: 'e1', workspace_id: WS, house_id: HOUSE, vendor: 'Endesa', category: 'electricity', description: '', gross_cents: 145000, method: 'transfer', date: T, deleted_at: null }],
    messages: [{ id: 'msg-old', workspace_id: WS, house_id: HOUSE, chat_id: null, role: 'user', kind: 'text', body: { text: 'old message' }, created_at: new Date(Date.now() - 3600e3).toISOString() },
      { id: 'msg-later', workspace_id: WS, house_id: HOUSE, chat_id: null, role: 'user', kind: 'text', body: { text: 'later message' }, created_at: new Date(Date.now() - 1800e3).toISOString() }],
    memories: [Object.assign(mem('m1', "Ophelia's email is Ophelia@gmail.com"), { created_at: new Date(Date.now() - 3590e3).toISOString() }), mem('m2', "Ophelia's email is o@example.com"), // m3 carries a later time than anything said in this test: it is always the last line of the conversation, so the test of
      // the answer buttons below also shows that an open question keeps its buttons when such a line follows it
      Object.assign(mem('m3', "Ophelia's email is third@example.com"), { created_at: new Date(Date.now() + 86400e3).toISOString() })], memory_suppressions: [] } });
after(() => app.close());
const confirmCard = async (re, label) => { const c = await app.until(() => app.cards().find(x => re.test(x.textContent)), 'card ' + re); app.click(app.cardButton(c, label)); };
const toastText = () => (app.$('.toast') || {}).textContent || '';

test('a new check-in time is on the card, is saved, and can be undone', async () => {
  next = () => card('update_booking', { booking_id: 'b1', check_in_time: '08:00' }, 'Update Alexander’s stay check-in time to 08:00.');
  await app.send('Change Alexander’s check in time to be 8 am');
  const c = await app.until(() => app.cards().find(x => /check-in time to 08:00/.test(x.textContent)), 'the card');
  assert.match(c.textContent, /New check-in time\s*08:00/, 'the card shows what will change, not only which booking');
  app.click(app.cardButton(c, /Apply the change/));
  await app.until(() => app.db.bookings[0].check_in_time === '08:00', 'the time in the records');
  await sleep(40);
  assert.doesNotMatch(toastText(), /Cannot coerce|could not be saved/);
  assert.equal(app.log.errors.length, 0, app.log.errors.join('\n'));
});

test('a card with nothing on it that can be changed says so and sends nothing', async () => {
  const toBookings = () => app.log.writes.filter(w => w.table === 'bookings').length; const before = toBookings();
  next = () => card('update_booking', { booking_id: 'b1', smoking: 'no' }, 'Update Alexander’s stay: no smoking.');
  await app.send('Alexander must not smoke inside');
  await confirmCard(/no smoking/, /Apply the change/);
  await app.until(() => /nothing on this card that I can change/.test(toastText()), 'the plain message');
  assert.doesNotMatch(toastText(), /Cannot coerce/);
  assert.equal(toBookings(), before, 'no change to the booking was sent to the database');
  const d = app.cards().find(x => /no smoking/.test(x.textContent)); const drop = d && app.cardButton(d, /Discard|Cancel|No/); if (drop) app.click(drop);
});

test('the assistant is told the figures of Accounts: money received on a tentative stay is not "no revenue"', async () => {
  let sent = null;
  next = body => { sent = body; return answer('Nothing is booked as confirmed yet. You received €1.000 on Alexander’s stay, which is still tentative.'); };
  await app.send('What’s the revenue I made this year from all the villas');
  await app.until(() => sent, 'the request to the assistant');
  const m = sent.context.money_summary;
  assert.deepEqual(m.this_year, { period: Y, income_booked: 0, money_received: 1000, commission: 0, expenses: 1450, net: -1450 }, 'exactly what Accounts shows for this year');
  assert.deepEqual(m.received_this_year_on_stays_not_confirmed, [{ guest: 'Alexander', status: 'option', received: 1000 }]);
  assert.equal(m.all_time.money_received, 1000); assert.equal(m.this_month.expenses, 1450);
  assert.ok(Object.values(m.by_villa_this_year)[0].money_received === 1000);
  assert.match(m.how_to_read, /income_booked is the rent of CONFIRMED stays/);
  // and Accounts shows the same numbers (one function works them out for both)
  const { moneyFigures } = await site('lib.js');
  assert.deepEqual(moneyFigures(app.db.bookings, app.db.expenses, Y + '-01-01', Y + '-12-31', null), { revenue: 0, comm: 0, exp: 145000, received: 100000, net: -145000 });
  app.click(app.byText('.nav button', /^Accounts$/));
  app.click(await app.until(() => app.byText('.chip', /^This year$/), 'the period buttons'));
  await app.until(() => /Money received\s*€1\.000/.test(app.text()) && /Income booked\s*€0/.test(app.text()), 'the figures on Accounts');
  // and the screen says in words why the two differ, with the way to the stay
  const hint = app.$('.strip.notyet');
  assert.match(hint.textContent.replace(/\s+/g, ' '), /€1\.000 received from Alexander\. That stay is still tentative, so its rent is not in Income booked or Net yet\. Open it and confirm it to count it\./);
  app.click(app.byText('.nav button', /^Chat$/));
});

test('answer buttons: the same answer is one button, whatever its capitals', async () => {
  next = () => ({ proposal: { kind: 'create_booking', reply: 'Got it.', summary: '', done: false, confidence: 0.9, question: { field: 'agency_name', text: 'Through an agency, or direct?', options: ['Direct', 'direct', 'White Angel'] }, fields: { guest_name: 'Noah Martin' }, field_sources: [], unresolved: [] },
    state: { mode: 'gathering', kind: 'create_booking', draft: { guest_name: 'Noah Martin' }, asked: ['agency_name'], skipped: [], field: 'agency_name', questions: 1 } });
  await app.send('Noah Martin, paying guests, 1000 per night');
  await app.until(() => /Through an agency, or direct\?/.test(app.text()), 'the question');
  const chips = () => app.$$('.msg .chips .chip').map(c => c.textContent.trim()).filter(x => /direct|angel/i.test(x));
  await app.until(() => chips().length > 0, 'the answer buttons');
  assert.deepEqual(chips(), ['Direct', 'White Angel']);
});

test('"Shall I remember ...?" is a message in the conversation, where it came up; it waits there and Yes and No make it leave', async () => {
  // James: "should just be in the box after the chat like all the other ones we had before; if I don't respond it stays
  // there until I ever do or don't". No box of its own, at the top or at the bottom.
  assert.equal(app.$$('.main .strip.memq').length, 0, 'no box of its own');
  assert.ok(!/Shall I remember/.test((app.$('.main').firstElementChild || {}).textContent || ''), 'nothing on top of the conversation');
  const asks = () => app.$$('.thread .msg').filter(m => /Shall I remember:/.test(m.textContent));
  await app.until(() => asks().length === 3, 'the three questions, as messages');
  // in its place: after the message it came from (m1 was stored right after "old message"), before what was said later
  const order = app.$$('.thread .msg').map(m => m.textContent.replace(/\s+/g, ' ').trim());
  const iOld = order.findIndex(x => /^old message$/.test(x)), iAsk = order.findIndex(x => /Ophelia@gmail\.com/.test(x)), iLater = order.findIndex(x => /^later message$/.test(x));
  assert.ok(iOld >= 0 && iAsk === iOld + 1 && iLater > iAsk, 'the question sits where it came up: ' + JSON.stringify([iOld, iAsk, iLater]));
  assert.deepEqual([...asks()[0].querySelectorAll('.chips .chip')].map(b => b.textContent.trim()), ['Yes', 'No'], 'with its two answers under it, like any question');
  const tap = (re, label) => app.click([...asks().find(m => re.test(m.textContent)).querySelectorAll('.chip')].find(b => b.textContent.trim() === label));
  // Yes
  tap(/Ophelia@gmail\.com/, 'Yes');
  await app.until(() => app.db.memories.find(m => m.id === 'm1').active === true, 'the note to be kept');
  await app.until(() => asks().length === 2, 'its line to leave');
  // No, when "do not offer this again" is already on file from an earlier tap: the note still goes
  app.db.memory_suppressions.push({ workspace_id: WS, subject: 'Ophelia', predicate: 'email', value_hash: 'x' });
  tap(/o@example\.com/, 'No');
  await app.until(() => !app.db.memories.some(m => m.id === 'm2'), 'the note to be removed');
  await app.until(() => asks().length === 1, 'its line to leave');
  // Yes on a note that is no longer in the database (removed on another device): the line leaves instead of an error
  app.db.memories.splice(app.db.memories.findIndex(m => m.id === 'm3'), 1);
  tap(/third@example\.com/, 'Yes');
  await app.until(() => asks().length === 0, 'the last line to leave');
  await sleep(30);
  assert.doesNotMatch(toastText(), /Cannot coerce/);
});

test('styles: only the "waiting" line sticks to the top of Chat; the two lines can no longer lie on each other', async () => {
  const css = fs.readFileSync(new URL('../site/styles.css', import.meta.url), 'utf8');
  const win = new Window({ width: 390, height: 844 });
  win.document.head.innerHTML = '<style>' + css + '</style>';
  win.document.body.innerHTML = '<main class="main chat"><div class="strip amber">Waiting on you</div><div class="thread"></div><div class="strip sand">another line</div></main>';
  const pos = sel => win.getComputedStyle(win.document.querySelector(sel)).position;
  assert.equal(pos('.strip.amber'), 'sticky'); assert.equal(pos('.strip.sand'), 'static', 'no other line stays on top');
  await win.happyDOM.close();
});
