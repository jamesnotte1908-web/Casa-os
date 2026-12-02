// Fault 1 (testers, 1 December 2026): on a phone a save takes a third to half a second. A second tap on "Save booking"
// in that time saved the stay twice: two identical stays, the income doubled, one message "Booking added". The check
// for taken nights could not see the first one, which was not back yet.
// Now the first tap is taken at once: the button says "Saving…" and takes no second tap until the answer is there.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep } from './helpers/app.mjs';
import { day, typed, hands } from './fix-booking-kit.mjs';

let refuse = false;
const app = await bootApp({ tab: 'calendar', failInsert: table => table === 'bookings' && refuse });
after(() => app.close());
const h = hands(app);
// a slow line: while `slow` is set, no answer of the database reaches the app (the request itself has arrived)
let slow = null;
for (const k of ['text', 'json']) { const real = Response.prototype[k]; Response.prototype[k] = async function () { if (slow) await slow; return real.call(this); }; }
const named = name => app.db.bookings.filter(b => b.guest_name === name);
const fill = async (name, from, to) => {
  await h.tap(/^Add a booking$/, app.doc);
  await app.until(() => h.title() === 'New booking', 'the form');
  await h.typeDate('First night', typed(from)); await h.typeDate('Leaves', typed(to));
  await h.type(h.field('Name'), name); await h.type(h.field('Rent for the stay'), '8000'); await h.chip('Confirmed');
};

test('a second tap on Save a quarter of a second later, before the first has come back: one stay, not two', async () => {
  await app.until(() => h.button(/^Add a booking$/, app.doc), 'the calendar');
  await fill('Double Tap', day(5), day(12));
  let open; slow = new Promise(r => { open = r; });
  const save = h.button(/^Save booking$/);
  app.click(save);
  await sleep(250);
  const seen = { reached: named('Double Tap').length, formOpen: !!app.$('.scrim .sheet'), label: save.textContent, disabled: save.disabled };
  app.click(save);
  await sleep(120);
  open(); slow = null;
  assert.equal(seen.reached, 1, 'the first tap had reached the database');
  assert.ok(seen.formOpen, 'and its answer was not back yet: the form was still open');
  await h.closed();
  await sleep(150);
  assert.equal(named('Double Tap').length, 1, 'one stay in the records');
  assert.equal(h.writes().filter(w => w.op === 'insert').length, 1, 'one write');
  assert.equal(named('Double Tap')[0].rent_cents, 800000);
  assert.match(h.toast(), /Booking added/);
  assert.match(seen.label, /Saving…/, 'while it was under way the button showed that the tap was taken');
  assert.equal(seen.disabled, true, 'and took no second one');
});

test('two taps in the same instant: still one stay', async () => {
  await fill('Same Instant', day(14), day(16));
  const save = h.button(/^Save booking$/);
  app.click(save); app.click(save);
  await h.closed();
  await sleep(150);
  assert.equal(named('Same Instant').length, 1);
});

test('a save that failed gives the button back, and the next tap saves once', async () => {
  await fill('After A Failure', day(18), day(20));
  refuse = true;
  await h.tap(/^Save booking$/);
  await app.until(() => /edit rights/.test(h.toast()), 'the message that it could not be saved');
  const save = h.button(/^Save booking$/);
  assert.ok(save && !save.disabled, 'the button is there again');
  assert.equal(named('After A Failure').length, 0);
  refuse = false;
  app.click(save);
  await h.closed();
  assert.equal(named('After A Failure').length, 1);
});

test('a tap that only asks something (nights taken) does not lock the button', async () => {
  await fill('Asks First', day(18), day(19));                    // "After A Failure" has those nights
  await h.tap(/^Save booking$/);
  await app.until(() => h.title() === 'Those dates are taken', 'the question');
  await h.tap(/^Pick different dates$/);
  await app.until(() => h.title() === 'New booking', 'the form again');
  await h.typeDate('First night', typed(day(22))); await h.typeDate('Leaves', typed(day(24)));
  const save = h.button(/^Save booking$/);
  assert.equal(save.disabled, false);
  app.click(save);
  await h.closed();
  assert.equal(named('Asks First').length, 1);
  assert.deepEqual([named('Asks First')[0].arrival, named('Asks First')[0].departure], [day(22), day(24)]);
});
