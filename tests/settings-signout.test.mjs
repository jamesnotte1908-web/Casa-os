// Settings > Sign out asks first (James, 13 December 2026: "so it's not just one accidental click"). Closing the question
// or "Stay signed in" keeps him in; "Yes, sign out" signs out and reloads the page.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, USER, sleep } from './helpers/app.mjs';

const app = await bootApp({ tab: 'today' });
after(() => app.close());
const sheet = () => app.$$('.scrim .sheet').pop();
const inSheet = re => [...(sheet() ? sheet().querySelectorAll('button') : [])].find(b => re.test(b.textContent.trim()));
const signOutBtn = () => [...app.$$('.full button')].find(b => /^Sign out$/.test(b.textContent.trim()));
const signedIn = () => Object.keys(app.win.localStorage).some(k => /^sb-.*-auth-token$/.test(k));
let reloads = 0;
try { Object.defineProperty(app.win.location, 'reload', { value: () => { reloads++; }, configurable: true }); } catch (e) { app.win.location.reload = () => { reloads++; }; }

test('Sign out asks first; "Stay signed in" and closing keep him in; "Yes, sign out" signs out', async () => {
  app.click(app.byText('button', /^Settings$/));
  await app.until(() => signOutBtn(), 'Settings with its Sign out button');
  assert.ok(signedIn(), 'signed in to start with');
  assert.ok(signOutBtn().classList.contains('danger'), 'Sign out is in the soft red of careful actions (James: so you can clearly see it)');

  app.click(signOutBtn());
  await app.until(() => sheet() && /Sign out\?/.test(sheet().textContent), 'the question');
  assert.match(sheet().textContent, new RegExp(USER.email.replace(/[.+]/g, '\\$&')), 'it names the account');
  await sleep(60);
  assert.ok(signedIn(), 'still signed in while the question is open');
  assert.equal(reloads, 0);

  app.click(inSheet(/^Stay signed in$/));
  await app.until(() => !sheet(), 'the question closed');
  await sleep(60);
  assert.ok(signedIn(), '"Stay signed in" keeps him in');

  app.click(signOutBtn());
  await app.until(() => sheet(), 'the question again');
  app.click([...sheet().querySelectorAll('.sheet-head button')].pop());
  await app.until(() => !sheet(), 'closed with the sheet\'s own button');
  await sleep(60);
  assert.ok(signedIn() && reloads === 0, 'closing the question keeps him in');

  app.click(signOutBtn());
  await app.until(() => sheet(), 'the question a third time');
  assert.ok(inSheet(/^Yes, sign out$/).classList.contains('danger'), '"Yes, sign out" is red too');
  app.click(inSheet(/^Yes, sign out$/));
  await app.until(() => reloads === 1, 'the page reloads');
  assert.ok(!signedIn(), 'signed out');
});

