// The icon on the phone's home screen (James, 14 December 2026: "now it's just gray and looks bad ... like the one we had
// before, black and white with a C in the middle"). The phone rounds the corners itself, so the icon is a full square
// with nothing see-through: the old one had see-through rounded corners, which iPhones do not draw as intended.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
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
// the pixels of an 8-bit PNG (grey, RGB or RGBA, not interlaced): enough to find the C
function pixels(file) {
  const b = readFileSync(path.join(SITE, file)), w = b.readUInt32BE(16), h = b.readUInt32BE(20), ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[b[25]];
  assert.ok(b[24] === 8 && ch && b[28] === 0, file + ': 8-bit, not interlaced');
  const parts = []; for (let i = 8; i < b.length;) { const len = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8); if (type === 'IDAT') parts.push(b.subarray(i + 8, i + 8 + len)); if (type === 'IEND') break; i += 12 + len; }
  const raw = inflateSync(Buffer.concat(parts)), stride = w * ch, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? out[y * stride + x - ch] : 0, up = y ? out[(y - 1) * stride + x] : 0, ul = y && x >= ch ? out[(y - 1) * stride + x - ch] : 0;
      const p = a + up - ul, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - ul);
      out[y * stride + x] = (row[x] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : ul][f]) & 255;
    }
  }
  return { w, h, at: (x, y) => out.subarray((y * w + x) * ch, (y * w + x) * ch + ch) };
}
// the middle of the light letter, against the middle of the picture
function centre(file) {
  const p = pixels(file); let x0 = p.w, x1 = -1, y0 = p.h, y1 = -1;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const c = p.at(x, y); if (c[0] > 128 && (c.length < 4 || c[3] > 0)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
  assert.ok(x1 > x0 && y1 > y0, file + ': a light letter');
  return { dx: (x0 + x1) / 2 - (p.w - 1) / 2, dy: (y0 + y1) / 2 - (p.h - 1) / 2, w: p.w };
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

test('the C sits in the middle of every home-screen icon (James: "make sure the C is centered properly")', () => {
  for (const f of ['home-icon-180.png', 'apple-touch-icon.png', 'home-icon-512.png', 'home-icon-any-512.png', 'favicon-192.png']) {
    const c = centre(f), most = Math.max(1, c.w / 180);
    assert.ok(Math.abs(c.dx) <= most && Math.abs(c.dy) <= most, f + ': the C is off the middle by ' + c.dx + ' across and ' + c.dy + ' down');
  }
});
