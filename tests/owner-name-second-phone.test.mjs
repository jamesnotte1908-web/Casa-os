// Review of 14 December 2026: a phone keeps the login it saved at sign-in for up to an hour. He typed "James" on the
// home-screen app; Safari, with its own older copy, asked again with "Ibiza" filled in, and one tap on Continue put
// "Ibiza" back everywhere. Before asking, the app now asks Supabase for the login as it is now.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, USER, sleep } from './helpers/app.mjs';

const google = { full_name: 'Ibiza James Notte' };
let held = null, down = false;
const authCall = (url, init) => /\/auth\/v1\/(user|token)/.test(url) && (init.method || 'GET').toUpperCase() !== 'PUT';
const app = await bootApp({
  tab: 'today', noShell: true,
  user: Object.assign({}, USER, { user_metadata: google }),
  serverUser: Object.assign({}, USER, { user_metadata: Object.assign({ display_name: 'James' }, google) }),
  // the first look-up of the login is slow; with down, every look-up fails (no connection)
  net: async (url, init) => {
    if (!authCall(url, init)) return;
    if (down) throw new TypeError('Load failed');
    if (!held) { held = true; await sleep(400); }
  }
});
after(() => app.close());
const hero = () => ((app.$('.hero-title') || {}).textContent || '').trim();

test('a name typed on another phone: not asked again, nothing saved over it', async () => {
  const seen = [];
  const end = Date.now() + 4000;
  while (!app.$('.shell') && Date.now() < end) {
    const go = app.byText('.auth button', /^Continue$/);
    if (go) seen.push(go.disabled ? 'waiting' : 'open');
    await sleep(20);
  }
  assert.ok(app.$('.shell'), 'the app opened');
  assert.ok(!seen.includes('open'), 'never offered a Continue that would save the Google guess: ' + seen.join(','));
  assert.deepEqual(app.log.auth || [], [], 'nothing saved');
  await app.until(() => /, James$/.test(hero()), 'Today greets him by the name he typed: ' + hero());
  assert.doesNotMatch(app.text(), /Ibiza/);
});

test('back to the app later, offline: the app stays as it was, never the name question again', async () => {
  // Supabase reads the login this phone kept each time the app comes back on screen; that copy must carry the name
  const shell = app.$('.shell');
  down = true;
  Object.defineProperty(app.win.document, 'visibilityState', { configurable: true, get: () => 'visible' });
  app.win.dispatchEvent(new app.win.Event('visibilitychange'));   // Supabase listens on the window
  await sleep(600);
  assert.ok(!app.$('.auth input[aria-label="Your name"]'), 'not asked again');
  assert.equal(app.$('.shell'), shell, 'the same screen: nothing half typed is lost');
  assert.deepEqual(app.log.auth || [], [], 'nothing saved');
  down = false;
});
