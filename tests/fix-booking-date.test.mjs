// Fault 2 (testers, 1 December 2026): a date typed as day and month only ("5/1") was taken as THIS year even when that day
// had passed. On 30 November a stay for 5 to 12 January was saved in January of the year that was nearly over: not on the
// calendar ahead, not under Next arrival, its rent counted in the wrong year. A job typed "15/1" came out "overdue".
// The product rule (MASTER-PROMPT.md): a day and month without a year mean the NEXT such date. A year he types is his.
// The date on an invoice lies behind: there day and month mean the most recent such date (the box's `past` switch).
// Seen on the way and mended with it, for the stay form: a text that is no date ("5 jan", "31/02") made the box go back
// to the date it held without a word, and the stay was saved on that old date. And the box asks the phone for its number
// keys; where those have no "/" (not checked on the owner's iPhone) a date could not be typed at all, so the figures
// alone are now read as a date too.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';
import { T, plus, typed, hands } from './fix-booking-kit.mjs';

const app = await bootApp({ tab: 'calendar', tables: { tasks: [{ id: 'k1', workspace_id: WS, house_id: HOUSE, title: 'Service the boiler', category: null, due: null, priority: 'normal', status: 'open', assignee: null, completed_at: null, deleted_at: null }] } });
after(() => app.close());
const h = hands(app);
const short = iso => Number(iso.slice(8)) + '/' + Number(iso.slice(5, 7));          // "5/1": as he types it, no year
const isDate = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d; };
const isoOf = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
// the rule, worked out here on its own: the first year from this one on (or back) in which that day exists and is not behind (ahead of) today
const such = (iso, dir) => { const m = Number(iso.slice(5, 7)), d = Number(iso.slice(8)); for (let y = Number(T.slice(0, 4)); ; y += dir) { const c = isoOf(y, m, d); if (isDate(y, m, d) && (dir > 0 ? c >= T : c <= T)) return c; } };
const gone = plus(-40).slice(5) === '02-29' ? plus(-41) : plus(-40), goneLeaves = plus(-33), ahead = plus(10);   // 40 days ago (never a 29 February), a week after that, in ten days

test('a stay typed with day and month only, for a day that has passed this year, is saved on the next such date', async () => {
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.typeDate('First night', short(gone)); await h.typeDate('Leaves', short(goneLeaves));
  assert.equal(h.field('First night').value, typed(such(gone, 1)), 'the box shows the year that was taken');
  assert.ok(such(gone, 1) > T, 'which is ahead, not behind');
  await h.type(h.field('Name'), 'Next January'); await h.type(h.field('Rent for the stay'), '7000'); await h.chip('Confirmed');
  await h.tap(/^Save booking$/);
  await app.until(() => app.db.bookings.length === 1, 'the stay');
  await h.closed();
  const b = app.db.bookings[0];
  assert.deepEqual([b.arrival, b.departure, b.rent_cents], [such(gone, 1), such(goneLeaves, 1), 700000]);
  assert.ok(b.arrival >= T && b.departure > b.arrival, 'the stay is ahead and leaves after it arrives');
});

test('a day still to come this year stays in this year; today is today; a year he types is kept, also a past one', async () => {
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.typeDate('First night', short(ahead));
  assert.equal(h.field('First night').value, typed(ahead));
  await h.typeDate('First night', short(T));
  assert.equal(h.field('First night').value, typed(T));
  await h.typeDate('First night', typed(gone));
  assert.equal(h.field('First night').value, typed(gone), 'typed with its year: taken as typed');
  await h.typeDate('First night', short(gone) + '/' + gone.slice(2, 4));
  assert.equal(h.field('First night').value, typed(gone), 'a year of two figures too');
});

test('a day that does not exist, or a text that is no date, is not taken: the form says which box, and saves nothing until it is a date', async () => {
  await h.typeDate('First night', typed(ahead));
  const n = app.log.writes.length;
  for (const text of ['31/02/' + T.slice(0, 4), '31/4', '5 jan', '1/13', '05/01/2207', '050']) {
    await h.typeDate('First night', text);
    assert.equal(h.field('First night').value, text, '"' + text + '" stays in the box for him to correct (it used to turn back into the old date without a word)');
    assert.match(h.sheetText(), /First night: Type it like this: \d\d\/\d\d\/\d{4}/, '"' + text + '": said under the boxes');
    await h.tap(/^Save booking$/); await sleep(100);
    assert.equal(h.title(), 'New booking', '"' + text + '": the form is still open');
    assert.equal(app.log.writes.length, n, '"' + text + '": nothing was written');
    assert.equal(h.toast(), 'First night: I could not read that date.');
  }
  await h.typeDate('First night', '29/2');
  const leap = h.field('First night').value;
  assert.match(leap, /^29\/02\/\d{4}$/);
  assert.ok(isDate(Number(leap.slice(6)), 2, 29) && isoOf(Number(leap.slice(6)), 2, 29) >= T, leap + ' exists and is not behind');
  assert.doesNotMatch(h.sheetText(), /Type it like this/, 'a date that can be read: the note is gone');
});

test('the figures alone, as a phone\'s number keys give them, are a date too: 0501, 050127, 05012027', async () => {
  const dm = ahead.slice(8) + ahead.slice(5, 7);
  for (const text of [dm, dm + ahead.slice(2, 4), dm + ahead.slice(0, 4)]) {
    await h.typeDate('First night', typed(T));
    await h.typeDate('First night', text);
    assert.equal(h.field('First night').value, typed(ahead), text);
  }
  await h.typeDate('Leaves', typed(plus(14)));
  await h.type(h.field('Name'), 'Typed In Figures');
  await h.tap(/^Save booking$/);
  await h.closed();
  const b = app.db.bookings.find(x => x.guest_name === 'Typed In Figures');
  assert.deepEqual([b.arrival, b.departure], [ahead, plus(14)]);
});

test('To do: a job dated "day/month" for a day that has passed is due on the next such date, not overdue', async () => {
  await h.nav('To do');
  const jobRow = await app.until(() => app.$$('.main .row').find(r => r.querySelector('textarea[aria-label="Job name"]')), 'the job');
  app.click([...jobRow.querySelectorAll('button.small')].find(b => b.textContent.trim() === 'No date'));
  const box = await app.until(() => jobRow.querySelector('input[placeholder="dd/mm/yyyy"]'), 'the date box');
  await h.type(box, short(gone)); box.dispatchEvent(new app.win.Event('blur'));
  await app.until(() => app.db.tasks[0].due, 'the date of the job');
  assert.equal(app.db.tasks[0].due, such(gone, 1));
  await sleep(60);
  assert.doesNotMatch(app.$('.main').textContent, /overdue/);
});

test('the date on an invoice lies behind: day and month there mean the most recent such date, never one ahead', async () => {
  await h.nav('Accounts');
  await h.tap(/^Add an expense$/, app.doc);
  await app.until(() => h.sheet() && h.field('Date on the invoice'), 'the expense form');
  await h.typeDate('Date on the invoice', short(ahead));
  assert.equal(h.field('Date on the invoice').value, typed(such(ahead, -1)), 'a day still to come this year: last year\'s');
  assert.ok(such(ahead, -1) < T);
  await h.typeDate('Date on the invoice', short(T));
  assert.equal(h.field('Date on the invoice').value, typed(T), 'today is today');
  await h.typeDate('Date on the invoice', typed(ahead));
  assert.equal(h.field('Date on the invoice').value, typed(ahead), 'a year he types is kept');
  await h.typeDate('Date on the invoice', short(gone));
  assert.equal(h.field('Date on the invoice').value, typed(such(gone, -1)), 'a day that has passed: the last one');
  await h.type(h.field('Total on the invoice'), '120'); await h.type(h.field('Paid to'), 'Invoice Dated');
  await h.tap(/^Save expense$/);
  await h.closed();
  const e = app.db.expenses.find(x => x.vendor === 'Invoice Dated');
  assert.deepEqual([e.date, e.gross_cents], [such(gone, -1), 12000]);
  assert.ok(e.date <= T, 'the invoice is not dated in the year to come');
});

// The reviewer of this fix: "Leaves" typed without a year was looked for from today, not from the first night. A stay
// that is already over and gets its last day corrected ("20/11") jumped a year ahead and was saved 375 nights long;
// "28/12 to 3/1" of the year after next ended before it began.
test('the day a stay ends, typed without a year, is the first such day after its first night', async () => {
  const Y = Number(T.slice(0, 4));
  await h.nav('Calendar');
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.typeDate('First night', '10/11/' + (Y - 1)); await h.typeDate('Leaves', '20/11');
  assert.equal(h.field('Leaves').value, '20/11/' + (Y - 1), 'a stay that lies behind ends in its own year');
  await h.typeDate('First night', '28/12/' + (Y + 1)); await h.typeDate('Leaves', '3/1');
  assert.equal(h.field('Leaves').value, '03/01/' + (Y + 2), 'over the turn of a year that is not this one');
  await h.typeDate('First night', '28/12/' + (Y + 1)); await h.typeDate('Leaves', '30/12');
  assert.equal(h.field('Leaves').value, '30/12/' + (Y + 1));
  await h.tap(/^Close$/);
  await h.closed();
});
