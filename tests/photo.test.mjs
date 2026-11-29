// Fix 27: the Today screen showed a grey box where the villa photo should be.
//   - the hero always has the villa's colour behind it, so a slow or missing photo never leaves an empty box
//   - villa photos are shrunk before they are stored (onboarding uploaded them as taken)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS } from './helpers/app.mjs';
import { site, read } from './helpers/site.mjs';

const app = await bootApp({ tab: 'today', tables: { houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: WS + '/houses/p.jpg' }] } });
after(() => app.close());

test('the hero keeps the villa colour behind the photo', async () => {
  const hero = await app.until(() => { const h = app.$('.hero'); return h && /background-image/.test(h.getAttribute('style') || '') ? h : null; }, 'the hero with its photo');
  const style = hero.getAttribute('style');
  assert.match(style, /background-color:\s*#2F5D74/i);
  assert.match(style, /background-image:\s*url\(/);
  assert.match(read('site/styles.css'), /\.hero \{[^}]*background-color: #1C1A17/);
});

test('a villa photo is shrunk to 1400 px before it is stored', async () => {
  const ai = await site('ai.js');
  // stand-ins for the browser's image decoder and canvas
  let drawn = null;
  globalThis.Image = class { set src(v) { this.width = 4032; this.height = 3024; setTimeout(() => this.onload && this.onload(), 0); } };
  const realCreate = app.doc.createElement.bind(app.doc);
  app.doc.createElement = tag => tag === 'canvas'
    ? { width: 0, height: 0, getContext: () => ({ drawImage() {} }), toBlob(cb, type) { drawn = { width: this.width, height: this.height, type }; cb(new app.win.Blob([new Uint8Array(1000)], { type })); } }
    : realCreate(tag);
  try {
    const blob = await ai.shrinkForUpload(new app.win.File([new Uint8Array(5000)], 'villa.jpg', { type: 'image/jpeg' }), 1400);
    assert.ok(blob, 'a blob comes back');
    assert.equal(blob.type, 'image/jpeg');
    assert.deepEqual([drawn.width, drawn.height], [1400, 1050]);
    // a file the browser cannot read gives null: nothing unshrunk is ever uploaded
    globalThis.Image = class { set src(v) { setTimeout(() => this.onerror && this.onerror(), 0); } };
    assert.equal(await ai.shrinkForUpload(new app.win.File([new Uint8Array(10)], 'x.heic', { type: 'image/heic' }), 1400), null);
    assert.equal(await ai.shrinkForUpload(null), null);
  } finally { app.doc.createElement = realCreate; }
});

test('onboarding shrinks every villa photo before creating the workspace', () => {
  const src = read('site/app.js');
  const finish = src.slice(src.indexOf('async function finish()'), src.indexOf('return html`<div class="auth"><div class="box" style="max-width:520px;">'));
  assert.match(finish, /shrinkForUpload\(h\.file, 1400\)/);
  assert.ok(finish.indexOf('shrinkForUpload') < finish.indexOf('db.createWorkspace'), 'shrink happens before the upload');
  assert.match(finish, /db\.createWorkspace\(user, .*withPhotos, invites\)/);
});
