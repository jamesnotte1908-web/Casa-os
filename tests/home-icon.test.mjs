// The icon on the phone's home screen (James, 14 December 2026: "now it's just gray and looks bad ... like the one we had
// before, black and white with a C in the middle"). The phone rounds the corners itself, so the icon is a full square
// with nothing see-through: the old one had see-through rounded corners, which iPhones do not draw as intended.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { SITE, read } from './helpers/site.mjs';

// width, height, colour type and whether a see-through colour is set, from the PNG's own header
function png(file) {
  const b = readFileSync(path.join(SITE, file));
  assert.equal(b.toString('latin1', 1, 4), 'PNG', file + ' is a PNG');
  const out = { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colour: b[25], trns: false };
  for (let i = 8; i < b.length;) { const len = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8); if (type === 'tRNS') out.trns = true; if (type === 'IEND') break; i += 12 + len; }
  return out;
}
const solid = (file, size) => { const p = png(file); assert.deepEqual([p.w, p.h], [size, size], file + ' size'); assert.ok([0, 2, 3].includes(p.colour) && !p.trns, file + ' has nothing see-through (colour type ' + p.colour + ')'); };

test('the iPhone home-screen icon is a solid 180 x 180 square', () => {
  const html = read('site/index.html');
  const links = [...html.matchAll(/<link rel="apple-touch-icon"[^>]*href="\.\/([^"?]+)"/g)].map(m => m[1]);
  assert.equal(links.length, 1, 'one apple-touch-icon');
  solid(links[0], 180);
  solid('apple-touch-icon.png', 180);   // the address an iPhone tries when a page names none
});

test('the Android icon that is cut to shape (maskable) is a solid square; the manifest is served as a manifest', () => {
  const m = JSON.parse(read('site/manifest.webmanifest'));
  const masked = m.icons.filter(i => /maskable/.test(i.purpose || ''));
  assert.equal(masked.length, 1, JSON.stringify(m.icons));
  solid(masked[0].src.replace(/^\.\//, ''), 512);
  assert.match(read('site/_headers'), /\/manifest\.webmanifest\n\s+Content-Type: application\/manifest\+json/);
});
