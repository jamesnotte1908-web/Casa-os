// Sign in with Google always shows Google's account list (James, 13 December 2026: two Google accounts, one per set of
// villas; after Sign out the button signed him straight back into the last account, with no way to pick the other).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp } from './helpers/app.mjs';

test('Sign in with Google asks Google for the account list, and comes back to this page', async () => {
  const app = await bootApp({ signedOut: true, noShell: true });
  try {
    const btn = await app.until(() => app.$('button.gbtn'), 'the Sign in with Google button');
    const went = [];
    const loc = app.win.location;
    // the real supabase-js builds the address and hands it to the page: catch it instead of leaving the page
    try { Object.defineProperty(loc, 'assign', { value: u => went.push(String(u)), configurable: true }); } catch (e) { loc.assign = u => went.push(String(u)); }
    try { Object.defineProperty(loc, 'replace', { value: u => went.push(String(u)), configurable: true }); } catch (e) { /* not used */ }
    app.click(btn);
    await app.until(() => went.length, 'the Google address');
    const u = new URL(went[0]);
    assert.match(u.pathname, /\/auth\/v1\/authorize$/);
    assert.equal(u.searchParams.get('provider'), 'google');
    assert.equal(u.searchParams.get('prompt'), 'select_account', 'Google shows its account list instead of reusing the last account');
    assert.equal(u.searchParams.get('redirect_to'), 'https://casa.test/', 'back to the address he signed in from');
  } finally { app.close(); }
});
