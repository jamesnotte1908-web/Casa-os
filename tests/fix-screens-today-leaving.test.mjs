// Today, fault 28 of the testers (1 December 2026): on the morning a guest leaves, Today said "Villa Sol is empty
// today" and "Next departure: Nothing booked — No departures ahead", while Operations said "Leaving today 1".
// And an option nobody had confirmed was shown as the next departure, on a screen that said the villas were empty.
// Only what Today SAYS is checked and changed here; no money figure is touched.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, sleep } from './helpers/app.mjs';
import { fmtDay } from '../site/lib.js';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const H1 = '00000000-0000-4000-8000-0000000000c1', H2 = '00000000-0000-4000-8000-0000000000c2', H3 = '00000000-0000-4000-8000-0000000000c3';
const house = (id, name, short, i) => ({ id, workspace_id: WS, name, short_name: short, accent: '#2F5D74', sort_order: i, notes: null, photo_path: null });
const stay = (id, h, guest, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: h, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: plus(a), departure: plus(d), rent_cents: 840000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct', guest_count: 4 }, more || {});
const app = await bootApp({ tab: 'today', house: 'all', tables: {
  houses: [house(H1, 'Can Blau', 'Blau', 0), house(H2, 'Villa Sol', 'Sol', 1), house(H3, 'Casa Tres', 'Tres', 2)],
  bookings: [
    stay('b-opt', H1, 'Anderson', -2, 5, { status: 'option' }),          // an option whose dates include today: nobody confirmed it
    stay('b-done', H1, 'Done Guest', -6, 0, { status: 'completed' }),    // already marked finished this morning: gone
    stay('b-gone', H1, 'Cancelled Guest', -3, 0, { status: 'cancelled' }),
    stay('b-smith', H2, 'Smith', -7, 0),                                 // leaves today
    stay('b-out', H3, 'Out Guest', -4, 0, { status: 'in_stay' }),        // leaves today, and the next guest arrives the same day
    stay('b-in', H3, 'In Guest', 0, 7)
  ] } });
after(() => app.close());

const hero = () => app.$('.hero-sub').textContent.replace(/\s+/g, ' ').trim();
const pair = i => app.$$('.main .pair .card')[i].textContent.replace(/\s+/g, ' ').trim();
const pill = label => app.click(app.byText('.pills .pill', new RegExp('^' + label + '$')));
const inVillas = () => { const c = app.$$('.main section.card').find(s => /^In the villas? now/.test(s.textContent.trim())); return c ? c.textContent.replace(/\s+/g, ' ') : ''; };

test('a villa whose guest leaves today is not called empty: Today names the guest and says he leaves today', async () => {
  await app.until(() => app.$('.hero-sub'), 'Today');
  pill('Sol');
  await app.until(() => /Sol/.test(hero()) && !/Tres/.test(hero()), 'Villa Sol');
  assert.equal(hero(), 'Smith leaves Sol today');
  assert.doesNotMatch(app.text(), /empty today/);
  assert.equal(pair(1), 'Next departure' + fmtDay(T) + ' · todaySmithSol', 'he is the next departure (guest and villa on two lines), today (it said "Nothing booked — No departures ahead")');
});

test('an option nobody confirmed is not a departure, and a stay already marked finished or cancelled is not leaving', async () => {
  pill('Blau');
  await app.until(() => /Blau/.test(hero()), 'Can Blau');
  assert.equal(hero(), 'Can Blau is empty today', 'as before: the option does not fill the villa');
  assert.equal(pair(1), 'Next departureNothing bookedNo departures ahead', 'it named the option as the next departure');
});

test('a changeover day: the guest who leaves and the guest who arrives are both named', async () => {
  pill('Tres');
  await app.until(() => /Tres/.test(hero()), 'Casa Tres');
  assert.equal(hero(), 'Out Guest leaves Tres today; In Guest at Tres');
  assert.equal(pair(1), 'Next departure' + fmtDay(T) + ' · todayOut GuestTres');
  assert.match(inVillas(), /In Guest/, 'the guest who arrives is in the list, as before');
  assert.doesNotMatch(inVillas(), /Out Guest/, 'no "Day 5 of 4" for the guest who leaves');
});

test('with all villas: everyone who leaves today, then everyone who is in; "empty" only when both lists are empty', async () => {
  pill('All villas');
  await app.until(() => /Smith/.test(hero()) && /Tres/.test(hero()), 'all villas');
  assert.equal(hero(), 'Smith leaves Sol today; Out Guest leaves Tres today; In Guest at Tres');
  assert.match(pair(1), /^Next departure.* · today(SmithSol|Out GuestTres)$/);
  await sleep(60);
  assert.deepEqual(app.log.writes.filter(w => w.table === 'bookings'), [], 'looking at Today changes no stay');
});
