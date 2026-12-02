// James, 30 November 2026, three things on his phone:
//   * "Operations today" sat on top of Today, above the greeting. It belongs below.
//   * in Chat, messages scrolling under the pinned bar ("General") showed through beside it: the bar stopped 32px short;
//   * the fix for the grey Today screen had not reached his phone: the app now says when a newer version is ready
//     (tests/update.test.mjs has the rules; this file shows it on the screen).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';
import { STAMP } from './helpers/site.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let served = STAMP.replace(/^v/, '');   // the version the "server" has
const app = await bootApp({ tab: 'today', indexHtml: () => '<script type="module" src="./app.js?v' + served + '"></script>',
  tables: { bookings: [{ id: 'b1', workspace_id: WS, house_id: HOUSE, guest_name: 'Alexander', status: 'option', friend: true, agency_id: null, arrival: plus(1), departure: plus(7), rent_cents: 0, commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'chat' }],
    stay_tasks: [1, 2, 3].map(i => ({ id: 's' + i, workspace_id: WS, booking_id: 'b1', event_id: null, phase: 'checkin', title: 'Task ' + i, status: 'pending', sort_order: i })) } });
after(() => app.close());

test('Today: the greeting comes first, then the next arrival; "Operations today" is below them', async () => {
  await app.until(() => /Operations today/i.test(app.text()), 'the Operations card');
  const main = app.$('.main'); const kids = [...main.children];
  const at = re => kids.findIndex(k => re.test(k.textContent || ''));
  const hero = kids.findIndex(k => k.classList.contains('hero'));
  assert.equal(hero, 0, 'the greeting is the first thing on the page');
  assert.ok(at(/Next arrival/i) > hero && at(/Operations today/i) > at(/Next arrival/i), 'order: ' + kids.map(k => (k.textContent || '').trim().slice(0, 18)).join(' | '));
  assert.ok(at(/This month/i) > at(/Operations today/i));
  assert.match(kids[at(/Operations today/i)].textContent, /Alexander3 check-in tasks open/);
});

test('Chat: the pinned bar spans the whole width, so nothing scrolling under it shows beside it', async () => {
  const css = fs.readFileSync(new URL('../site/styles.css', import.meta.url), 'utf8');
  const win = new Window({ width: 390, height: 844 });
  win.document.head.innerHTML = '<style>' + css + '</style>';
  win.document.body.innerHTML = '<div class="shell"><div class="body"><main class="main chat"><div class="chatbar pinned">General</div><div class="msg user"><div class="bubble">Who is Ophelia</div></div></main></div></div>';
  const bar = win.getComputedStyle(win.document.querySelector('.chatbar.pinned'));
  assert.equal(bar.maxWidth, 'none', 'not capped at the width of the text column');
  assert.equal(bar.position, 'sticky'); assert.match(bar.marginRight || bar.margin, /-16px/);
  await win.happyDOM.close();
});

test('a row that scrolls sideways is never squashed when the page is taller than the screen', async () => {
  const css = fs.readFileSync(new URL('../site/styles.css', import.meta.url), 'utf8');
  const win = new Window({ width: 390, height: 844 });
  win.document.head.innerHTML = '<style>' + css + '</style>';
  win.document.body.innerHTML = '<div class="shell"><div class="body"><main class="main"><div class="chips scroll"><button class="chip">Today</button></div><section class="card">a long page</section></main></div></div>';
  const style = sel => win.getComputedStyle(win.document.querySelector(sel));
  assert.equal(style('.main').display, 'flex'); assert.equal(style('.main').flexDirection, 'column');
  assert.equal(style('.chips.scroll').flexShrink, '0', 'the filter rows of Operations: a scrolling row has no minimum height, so it must not be allowed to shrink');
  assert.equal(style('.card').flexShrink, '0');
  await win.happyDOM.close();
});

test('a newer version on the server: the app says so and offers one button; Settings shows which version is running', async () => {
  assert.equal(app.$('.updatebar'), null, 'nothing newer: no bar');
  app.click(app.byText('button', /^Settings$/));
  await app.until(() => app.$('.full'), 'Settings');
  assert.match(app.text(), new RegExp('Version ' + served), 'the running version, to read out when something looks old');
  served = 'zzzzzz999';                                  // the site was updated while this page stayed open
  app.doc.dispatchEvent(new app.win.Event('visibilitychange'));   // the phone brings the app back to the front
  const bar = await app.until(() => app.$('.updatebar'), 'the update bar');
  assert.match(bar.textContent, /A newer version of Casa OS is ready\.Update/);
  assert.ok(app.$('.full'), 'Settings was open, so the page was not reloaded from under him');
  await sleep(20);
});
