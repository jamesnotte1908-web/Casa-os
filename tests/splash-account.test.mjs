// The loading screen shows the workspace being opened, never another account's (James, 14 December 2026: "when I go from
// account to account ... it still says AB Civilis for the other one ... the name with the wrong picture until it loads
// back properly next time"). One value was kept for every account and never forgotten; now each workspace has its own,
// and sign-out forgets them all.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, USER, HOUSE, sleep } from './helpers/app.mjs';

const WS2 = '00000000-0000-4000-8000-0000000000b2';
let hold = null;   // while set, that workspace's stays do not arrive: the loading screen stays up
const holdFor = ws => { let open; hold = { ws, p: new Promise(r => { open = r; }) }; return () => { hold = null; open(); }; };
let release = holdFor(WS);
let signHold = null;   // while set, the villa photo's link does not arrive
const app = await bootApp({
  tab: 'today', noShell: true,
  // what the account signed in before left on this phone, as the site kept it until now
  storage: { 'casa.splash': JSON.stringify({ name: 'AB Civilis', url: 'https://example.invalid/pau.jpg' }) },
  tables: {
    workspaces: [{ id: WS, name: 'Test villas', owner_id: USER.id }, { id: WS2, name: 'AB Civilis', owner_id: USER.id }],
    members: [{ id: 'm1', workspace_id: WS, email: USER.email, role: 'owner', user_id: USER.id }, { id: 'm2', workspace_id: WS2, email: USER.email, role: 'owner', user_id: USER.id }],
    houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: 'p/blau.jpg' },
      { id: '00000000-0000-4000-8000-0000000000c2', workspace_id: WS2, name: 'Can Pau', short_name: 'Pau', accent: '#7A4E2D', sort_order: 0, notes: null, photo_path: null },
      { id: '00000000-0000-4000-8000-0000000000c3', workspace_id: WS2, name: 'Can Roig', short_name: 'Roig', accent: '#8C3B2E', sort_order: 1, notes: null, photo_path: null }]
  },
  net: async url => { if (hold && url.includes('/rest/v1/bookings') && url.includes('workspace_id=eq.' + hold.ws)) await hold.p; if (signHold && url.includes('/storage/v1/object/sign/')) await signHold.p; }
});
after(() => app.close());
let reloads = 0;
try { Object.defineProperty(app.win.location, 'reload', { value: () => { reloads++; }, configurable: true }); } catch (e) { app.win.location.reload = () => { reloads++; }; }
const splash = () => app.$('.splash');
const shown = () => { const s = splash(); return s ? { name: s.querySelector('.name').textContent.trim(), img: (s.querySelector('img') || {}).src || null } : null; };
const kept = () => Object.keys(app.win.localStorage).filter(k => /^casa\.splash/.test(k)).sort();
const entry = id => JSON.parse(app.win.localStorage.getItem('casa.splash.' + id) || 'null');
async function switchTo(id) {
  const sel = await app.until(() => app.$('.shell select'), 'the workspace list');
  sel.value = id; sel.dispatchEvent(new app.win.Event('change', { bubbles: true }));
  return app.until(() => splash(), 'the loading screen');
}

test('first open after another account: the plain loading screen, not that account\'s name and photo', async () => {
  await app.until(() => splash(), 'the loading screen');
  await sleep(80);
  assert.deepEqual(shown(), { name: 'Casa OS', img: null });
  release();
  await app.until(() => app.$('.shell'), 'the app');
  await app.until(() => entry(WS), 'this workspace remembered');
  assert.equal(entry(WS).name, 'Can Blau', 'one villa: its name');
  assert.match(entry(WS).url, /blau\.jpg/, 'and its photo');
  assert.equal(app.win.localStorage.getItem('casa.splash.last'), WS);
});

test('switching workspace shows the one being opened: plain the first time, its own name and photo after', async () => {
  release = holdFor(WS2);
  await switchTo(WS2);
  await sleep(60);
  assert.deepEqual(shown(), { name: 'Casa OS', img: null }, 'AB Civilis was never loaded here: not Can Blau');
  release();
  await app.until(() => app.$('.shell') && entry(WS2), 'AB Civilis loaded');
  assert.deepEqual(entry(WS2), { name: 'AB Civilis', url: null }, 'two villas: the workspace name');
  release = holdFor(WS);
  await switchTo(WS);
  await sleep(60);
  const s = shown();
  assert.equal(s.name, 'Can Blau', 'its own name, not AB Civilis');
  assert.match(s.img, /blau\.jpg/, 'its own photo');
  release();
  await app.until(() => app.$('.shell'), 'back in Test villas');
  assert.equal(app.win.localStorage.getItem('casa.splash.last'), WS);
});

test('sign-out forgets every name and photo, so the next account on this phone sees none of them', async () => {
  // the photo's link of a workspace still on its way when he signs out must not write it back (review of 14 December)
  release = holdFor(WS2); await switchTo(WS2); release(); await app.until(() => app.$('.shell'), 'AB Civilis');
  let openSign; signHold = { p: new Promise(r => { openSign = r; }) };
  release = holdFor(WS); await switchTo(WS); release(); await app.until(() => app.$('.shell'), 'Test villas, its photo link still coming');
  assert.ok(kept().length >= 3, JSON.stringify(kept()));
  app.click(app.byText('button', /^Settings$/));
  const btn = await app.until(() => [...app.$$('.full button')].find(b => /^Sign out$/.test(b.textContent.trim())), 'Sign out');
  app.click(btn);
  const yes = await app.until(() => [...app.$$('.scrim .sheet button')].find(b => /^Yes, sign out$/.test(b.textContent.trim())), 'the question');
  app.click(yes);
  await app.until(() => reloads === 1, 'the page reloads');
  assert.deepEqual(kept(), []);
  signHold = null; openSign(); await sleep(150);
  assert.deepEqual(kept(), [], 'the late photo link wrote nothing back');
});
