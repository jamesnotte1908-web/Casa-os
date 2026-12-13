// Sign out with no connection (check of 13 December 2026): the sign-out call fails, Supabase then keeps the session, and
// after the reload he was still signed in. The phone must forget the login all the same (site/db.js signOut).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp } from './helpers/app.mjs';

let tried = 0;
const app = await bootApp({ tab: 'today', net: url => { if (/\/auth\/v1\/logout/.test(url)) { tried++; throw new TypeError('Load failed'); } } });
after(() => app.close());
let reloads = 0;
try { Object.defineProperty(app.win.location, 'reload', { value: () => { reloads++; }, configurable: true }); } catch (e) { app.win.location.reload = () => { reloads++; }; }
const signedIn = () => Object.keys(app.win.localStorage).some(k => /^sb-.*-auth-token$/.test(k));

test('Sign out with no connection still signs this phone out', async () => {
  app.click(app.byText('button', /^Settings$/));
  const out = await app.until(() => [...app.$$('.full button')].find(b => /^Sign out$/.test(b.textContent.trim())), 'Sign out');
  assert.ok(signedIn(), 'signed in to start with');
  app.click(out);
  const sh = await app.until(() => app.$$('.scrim .sheet').pop(), 'the question');
  app.click([...sh.querySelectorAll('button')].find(b => /^Yes, sign out$/.test(b.textContent.trim())));
  await app.until(() => reloads === 1, 'the page reloads');
  assert.ok(tried >= 1, 'the server was tried');
  assert.ok(!signedIn(), 'the login is gone from the phone, so the reload shows the sign-in screen');
});
