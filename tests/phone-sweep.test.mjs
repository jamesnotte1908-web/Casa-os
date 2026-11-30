// The phone sweep of 30 November 2026 went through every screen at phone size with long, realistic data.
// The faults that are about positions on a real screen are checked in a real browser (npm run smoke:layout).
// The ones below can be checked here, on every `npm test`:
//   * a job in To do: changing its name, date or person, or deleting it, saved the change and then crashed
//     ("t is not a function") instead of saying "Saved": inside that row "t" was the job, not the translate function;
//   * the stay sheet in Operations rebuilt every one of its cards at each tick, so the sheet jumped back up;
//   * "Make a work list" opened the list at the very end of the To do page instead of over the screen.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const errors = [];
const app = await bootApp({ tab: 'tasks',
  tables: { tasks: [{ id: 'k1', workspace_id: WS, house_id: HOUSE, title: 'Gas check', category: 'maintenance_repairs', due: plus(2), priority: 'normal', status: 'open', assignee: null, completed_at: null, deleted_at: null },
      { id: 'k2', workspace_id: WS, house_id: HOUSE, title: 'Order towels', category: 'supplies_consumables', due: null, priority: 'normal', status: 'open', assignee: null, completed_at: null, deleted_at: null }],
    bookings: [{ id: 'b1', workspace_id: WS, house_id: HOUSE, guest_name: 'Alexander', status: 'confirmed', friend: false, agency_id: null, arrival: plus(1), departure: plus(8), rent_cents: 500000, commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }],
    stay_tasks: Array.from({ length: 8 }, (_, i) => ({ id: 's' + i, workspace_id: WS, booking_id: 'b1', event_id: null, phase: i < 4 ? 'checkin' : 'checkout', title: 'Task ' + (i + 1), status: 'pending', sort_order: i })) } });
app.win.addEventListener('error', e => errors.push(String(e.message || e.error)));
after(() => app.close());
const toastText = () => (app.$('.toast') || { textContent: '' }).textContent;

test('To do: changing a job says "Saved" and deleting it says so too, without an error', async () => {
  const before = app.win.console.error; const logged = []; app.win.console.error = (...a) => { logged.push(a.map(String).join(' ')); };
  const field = await app.until(() => app.$$('textarea[aria-label="Job name"]').find(x => x.value === 'Gas check'), 'the job in To do');
  field.value = 'Gas check and regulator';
  let threw = null;
  try { field.dispatchEvent(new app.win.Event('blur')); field.dispatchEvent(new app.win.Event('focusout', { bubbles: true })); } catch (e) { threw = e; }
  await app.until(() => /Saved/.test(toastText()), 'the "Saved" message');
  assert.equal(threw, null);
  await app.until(() => app.db.tasks.find(r => r.id === 'k1').title === 'Gas check and regulator', 'the new name in the records');
  const del = app.$$('button.link').find(b => b.textContent.trim() === 'Delete');
  app.click(del);
  await app.until(() => /Deleted/.test(toastText()), 'the "Deleted" message');
  await sleep(30);
  app.win.console.error = before;
  assert.deepEqual(errors.concat(logged).filter(x => /is not a function/.test(x)), [], 'no "t is not a function"');
});

test('the stay sheet keeps its cards when a task is ticked (it used to rebuild all of them, and jumped)', async () => {
  app.click(app.byText('.nav button', /^Operations$/));
  app.click(await app.until(() => app.byText('.main *', /^Alexander$/), 'the stay in Operations'));
  const sheet = await app.until(() => app.$('.scrim .sheet'), 'the stay sheet');
  const cards = [...sheet.querySelectorAll('section.card')];
  assert.ok(cards.length >= 5, 'money, check-in, check-out, services, events, requests: ' + cards.length);
  const tick = sheet.querySelector('button[aria-label="Done"]');
  assert.ok(tick.classList.contains('tick'), 'tick boxes take a tap a little beside them (class "tick")');
  app.click(tick);
  await app.until(() => app.db.stay_tasks.some(r => r.status === 'completed'), 'the tick in the records');
  await app.until(() => /1\/4/.test(app.$('.scrim .sheet').textContent), 'the count on the card');
  const now = [...app.$('.scrim .sheet').querySelectorAll('section.card')];
  assert.equal(now.length, cards.length);
  now.forEach((c, i) => assert.ok(c === cards[i], 'card ' + (i + 1) + ' is the same element as before the tick, not a rebuilt copy'));
  // this sheet saves every change at once, so a change in it does not stop a tap beside it from closing it
  const pick = app.$('.scrim .sheet select');
  pick.dispatchEvent(new app.win.Event('input', { bubbles: true }));
  app.click(app.$('.scrim'));
  await app.until(() => !app.$('.scrim'), 'the stay sheet to close on a tap beside it');
});

test('styles: the work list covers the screen; on paper it flows over pages; long words break', async () => {
  const css = fs.readFileSync(new URL('../site/styles.css', import.meta.url), 'utf8');
  const win = new Window({ width: 390, height: 844 });
  win.document.head.innerHTML = '<style>' + css + '</style>';
  win.document.body.innerHTML = '<div class="shell"><main class="main"><section class="card">x</section><div class="full printsheet"><div class="inner">list</div></div></main></div><div class="scrim"><div class="sheet">y</div></div>';
  const style = sel => win.getComputedStyle(win.document.querySelector(sel));
  assert.equal(style('.main > .full').position, 'fixed', 'the work list is laid over the screen, not put at the end of the page');
  assert.equal(style('.main > .card').position, 'static');
  for (const sel of ['.main', '.sheet', '.full']) assert.equal(style(sel).overflowWrap, 'break-word', sel + ': a pasted link or a long address breaks instead of pushing the page sideways');
  // the screens before the app scroll (with two villas the Next button of the setup was below the screen and out of reach)
  win.document.body.insertAdjacentHTML('beforeend', '<div class="auth"><div class="box">setup</div></div><div class="toast">Saved</div>');
  assert.equal(style('.auth').position, 'fixed'); assert.equal(style('.auth').overflowY, 'auto');
  assert.equal(style('.toast').pointerEvents, 'none', 'the message at the bottom never takes a tap meant for the button under it');
  const print = css.slice(css.indexOf('@media print'));
  assert.match(print, /\.main > \.printsheet \{[^}]*position: static !important/, 'on paper the list is ordinary text, so it continues on the next page');
  assert.match(print, /html, body, #root, \.shell, \.main \{[^}]*overflow: visible !important/, 'and nothing around it cuts it off at one screen');
  await win.happyDOM.close();
});
