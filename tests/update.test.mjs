// A site on a phone's home screen keeps its page in memory for days and then runs old code: James kept seeing the grey
// Today screen a day after it was fixed. The app now asks, each time it comes back to the front, whether a newer version
// is on the server (site/update.js). The version is the stamp tools/stamp.mjs puts on every file of the site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Window } from 'happy-dom';
import { versionIn, versionOfUrl, safeToReload, checkForUpdate } from '../site/update.js';
import { currentToken } from '../tools/stamp.mjs';

const SITE = new URL('../site/', import.meta.url);
const read = f => readFileSync(new URL(f, SITE), 'utf8');
const page = body => { const w = new Window(); w.document.body.innerHTML = body; return w.document; };
const memory = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test('the version is the stamp: the same token on every stamped file, and index.html says which one is newest', () => {
  const token = currentToken();
  assert.match(token, /^[a-z0-9]{6,12}$/);
  assert.equal(versionIn(read('index.html')), token);
  assert.equal(versionOfUrl('https://casa-os3.netlify.app/update.js?v' + token), token);
  assert.equal(versionOfUrl('https://casa-os3.netlify.app/update.js'), null, 'no stamp: no version, and then nothing is ever reloaded');
  // every reference to a site file carries the SAME stamp, so a page never runs a mix of two versions
  for (const f of readdirSync(SITE).filter(x => /\.(js|html)$/.test(x) && !/^(test|check|live|stress)\.html$/.test(x))) {
    const stamps = [...read(f).matchAll(/\.(?:js|css)\?v([a-z0-9]{6,12})(?![a-z0-9])/g)].map(m => m[1]);
    assert.deepEqual([...new Set(stamps)].filter(s => s !== token), [], f + ' carries another stamp');
  }
  assert.match(read('app.js'), new RegExp("from './update\\.js\\?v" + token + "'"), 'the check itself is loaded with the stamp');
});

test('reloading is safe only when nothing the person is doing would be lost', () => {
  assert.equal(safeToReload(page('<main><section class="card">Today</section><textarea></textarea><input type="checkbox" checked value="on"></main>')), true);
  assert.equal(safeToReload(page('<main><textarea>The Parkers booked</textarea></main>')), false, 'words typed in the chat box');
  assert.equal(safeToReload(page('<main><input class="input" value="Can Blau"></main>')), false, 'a field being filled in');
  assert.equal(safeToReload(page('<div class="scrim"><div class="sheet">Booking</div></div>')), false, 'a sheet is open');
  assert.equal(safeToReload(page('<div class="full">Settings</div>')), false, 'Settings is open');
  assert.equal(safeToReload(page('<div class="typing"></div>')), false, 'the assistant is answering');
  assert.equal(safeToReload(null), false);
});

test('coming back to the front: a newer version is loaded by itself when that is safe, and offered when it is not', async () => {
  const index = v => async () => '<script type="module" src="./app.js?v' + v + '"></script>';
  let reloads = 0; const reload = () => { reloads += 1; };
  const idle = page('<main><textarea></textarea></main>'), typing = page('<main><textarea>half a sentence</textarea></main>');
  assert.equal(await checkForUpdate({ mine: 'aaaaaa111', fetchHtml: index('aaaaaa111'), doc: idle, reload, auto: true, store: memory() }), 'same');
  assert.equal(reloads, 0, 'the same version: nothing happens');
  assert.equal(await checkForUpdate({ mine: 'aaaaaa111', fetchHtml: index('bbbbbb222'), doc: idle, reload, auto: true, store: memory() }), 'reloaded');
  assert.equal(reloads, 1);
  assert.equal(await checkForUpdate({ mine: 'aaaaaa111', fetchHtml: index('bbbbbb222'), doc: typing, reload, auto: true, store: memory() }), 'offer');
  assert.equal(reloads, 1, 'he is typing: the page is not pulled away from under him');
  assert.equal(await checkForUpdate({ mine: 'aaaaaa111', fetchHtml: index('bbbbbb222'), doc: idle, reload, auto: false, store: memory() }), 'offer', 'the timed check never reloads by itself');
  assert.equal(reloads, 1);
});

test('it can never loop, and a check that fails changes nothing', async () => {
  let reloads = 0; const reload = () => { reloads += 1; }; const store = memory();
  const newer = async () => 'x app.js?vbbbbbb222 y'; const idle = page('<main></main>');
  assert.equal(await checkForUpdate({ mine: 'aaaaaa111', fetchHtml: newer, doc: idle, reload, auto: true, store }), 'reloaded');
  // the reload did not bring the newer page (a phone that kept the old one): no second reload for that version, a button instead
  assert.equal(await checkForUpdate({ mine: 'aaaaaa111', fetchHtml: newer, doc: idle, reload, auto: true, store }), 'offer');
  assert.equal(reloads, 1);
  assert.equal(await checkForUpdate({ mine: 'aaaaaa111', fetchHtml: async () => { throw new Error('offline'); }, doc: idle, reload, auto: true, store: memory() }), 'same');
  assert.equal(await checkForUpdate({ mine: 'aaaaaa111', fetchHtml: async () => '<html>no script here</html>', doc: idle, reload, auto: true, store: memory() }), 'same');
  assert.equal(await checkForUpdate({ mine: null, fetchHtml: newer, doc: idle, reload, auto: true, store: memory() }), 'same', 'a page that does not know its own version leaves itself alone');
  assert.equal(reloads, 1);
});
