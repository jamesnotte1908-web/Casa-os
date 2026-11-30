// James, 30 November 2026, about the sheets that slide up (a stay in Operations, the edit forms):
//   * "the close button should always be visible when I scroll down": the title row of a sheet now stays in view;
//   * "when I tap outside the box, like in real apps, it should also exit": it does, unless something was typed in it;
//   * "match phone ... takes a long time to actually change": the chosen appearance button only followed when the
//     "Saved" message appeared or went away. It follows the tap now.
// tests/browser-smoke.mjs checks the first two in a real browser (scrolling and tapping at real positions).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const app = await bootApp({ tab: 'ops',
  tables: { bookings: [{ id: 'b1', workspace_id: WS, house_id: HOUSE, guest_name: 'Alexander', status: 'option', friend: true, agency_id: null, arrival: plus(2), departure: plus(8), rent_cents: 0, commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'chat', source_channel: 'direct' }],
    stay_tasks: Array.from({ length: 12 }, (_, i) => ({ id: 's' + i, workspace_id: WS, booking_id: 'b1', event_id: null, phase: i < 6 ? 'checkin' : 'checkout', title: 'Task ' + (i + 1), status: 'pending', sort_order: i })) } });
after(() => app.close());
const tapOutside = () => app.click(app.$('.scrim'));           // the tap lands on the area beside the sheet itself

test('a sheet that only shows something closes on a tap beside it', async () => {
  await app.until(() => /Alexander/.test(app.text()), 'the stay in Operations');
  app.click(app.byText('.main *', /^Alexander$/));
  const sheet = await app.until(() => app.$('.scrim .sheet'), 'the stay sheet');
  assert.match(sheet.querySelector('.sheet-head').textContent, /Alexander.*Close/s);
  app.click(sheet.querySelector('.sheet-head h2'));                 // a tap INSIDE the sheet does not close it
  await sleep(30); assert.ok(app.$('.scrim .sheet'));
  tapOutside();
  await app.until(() => !app.$('.scrim'), 'the sheet to close');
});

test('a form in which something was typed does not vanish on a tap beside it; its own button closes it', async () => {
  app.click(app.byText('.nav button', /^Accounts$/));
  app.click(await app.until(() => app.byText('button', /^Add an expense$/), 'Add an expense'));
  const sheet = await app.until(() => app.$('.scrim .sheet'), 'the expense form');
  // untouched: a tap beside it closes it, there is nothing to lose
  tapOutside();
  await app.until(() => !app.$('.scrim'), 'the untouched form to close');
  app.click(app.byText('button', /^Add an expense$/));
  const form = await app.until(() => app.$('.scrim .sheet'), 'the expense form again');
  const field = form.querySelector('input, textarea');
  field.value = '120'; field.dispatchEvent(new app.win.Event('input', { bubbles: true }));
  await sleep(20);
  tapOutside(); await sleep(60);
  assert.ok(app.$('.scrim .sheet'), 'the form is still there: what he typed is not thrown away by a slip');
  app.click(app.$('.scrim .sheet-head button'));
  await app.until(() => !app.$('.scrim'), 'Close to close it');
});

test('the title row with Close stays in view, in sheets and in Settings; on a phone a tap beside a sheet reaches it', async () => {
  const css = fs.readFileSync(new URL('../site/styles.css', import.meta.url), 'utf8');
  const win = new Window({ width: 390, height: 844 });
  win.document.head.innerHTML = '<style>' + css + '</style>';
  win.document.body.innerHTML = '<div class="scrim"><div class="sheet"><div class="sheet-head"><h2>Alexander</h2><button class="small">Close</button></div><p>long content</p></div></div><div class="full"><div class="inner"><div class="titlebar"><h2 class="title">Settings</h2><button class="small">Done</button></div></div></div>';
  const style = sel => win.getComputedStyle(win.document.querySelector(sel));
  for (const sel of ['.sheet-head', '.full .titlebar']) {
    assert.equal(style(sel).position, 'sticky', sel); assert.equal(style(sel).top, sel === '.sheet-head' ? '-18px' : '0px', sel);
    assert.ok(style(sel).backgroundColor, sel + ' needs its own background, or what scrolls under it shows through');
  }
  assert.match(style('.sheet').overflowY, /auto|scroll/, 'the sheet is what scrolls, so the title row sticks to its top');
  assert.match(css, /@media \(max-width: 899px\) \{ \.scrim \{[^}]*pointer-events: auto !important/, 'on a phone the area beside a sheet takes the tap');
  assert.doesNotMatch(css, /\.scrim \{[^}]*pointer-events: none/, 'nowhere is a tap beside a sheet let through to the page behind');
  await win.happyDOM.close();
});

test('appearance: the chosen button follows every tap at once, not when the "Saved" message comes or goes', async () => {
  app.click(app.byText('button', /^Settings$/));
  await app.until(() => app.$('.full'), 'Settings');
  const chosen = () => app.$$('.full .chip.on').map(c => c.textContent.trim()).filter(x => /^(Light|Dark|Match phone)$/.test(x));
  const tap = label => app.click(app.$$('.full .chip').find(c => c.textContent.trim() === label));
  assert.deepEqual(chosen(), ['Light']);
  for (const label of ['Dark', 'Match phone', 'Light', 'Match phone', 'Dark']) {   // quick taps, as someone trying them out
    tap(label); await sleep(15);
    assert.deepEqual(chosen(), [label], 'after tapping ' + label);
    assert.equal(app.win.localStorage.getItem('casa.theme'), { Dark: 'dark', Light: 'light', 'Match phone': 'auto' }[label]);
  }
  assert.equal(app.doc.documentElement.classList.contains('dark'), true, 'and the page itself is dark after "Dark"');
  tap('Light'); await sleep(15);
  assert.equal(app.doc.documentElement.classList.contains('dark'), false);
});
