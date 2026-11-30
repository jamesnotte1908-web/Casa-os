#!/usr/bin/env node
// Version stamp for the site: gives every asset reference a fresh "?v<token>" so phones never run a stale mix of files.
// RULE (MASTER-PROMPT 6.10): the stamp may only touch a "?v<token>" that directly follows an asset file name
// (.js, .css, .ico, .png, .svg). The old stamp replaced every "?v..." it found and corrupted two lines
// ("?view=cm" in the Gmail link and "I'?ve" in a rule). This one cannot: no file extension before it, no change.
// Files in site/assistant/ are imported without a stamp on purpose and are left alone.
//
// The stamp is also the site's VERSION: the running app compares its own stamp with the one in index.html to notice
// that a newer site is on the server (site/update.js). So every change to site/ needs a new stamp. tools/site.lock
// remembers what the site looked like when it was last stamped, and a test fails when site/ has changed since.
//
// Usage: node tools/stamp.mjs            stamp site/ with a new random token
//        node tools/stamp.mjs abc123     stamp with a given token (6 to 12 of a-z 0-9)
//        node tools/stamp.mjs --check    exit 1 if any "?v<token>" in site/ is not on an asset reference
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const STAMPED = /(\.(?:js|css|ico|png|svg))\?v[a-z0-9]{6,12}(?![a-z0-9])/g;
export function stampText(text, token) {
  if (!/^[a-z0-9]{6,12}$/.test(token)) throw new Error('token must be 6 to 12 characters of a-z and 0-9');
  return text.replace(STAMPED, '$1?v' + token);
}
// every "?v<letters or digits>" that is NOT a stamp on an asset reference (these are what the old stamp corrupted)
export function strayStamps(text, token) {
  const out = []; const re = new RegExp('\\?v' + token.replace(/^v/, ''), 'g'); let m;
  while ((m = re.exec(text))) { if (!/\.(?:js|css|ico|png|svg)$/.test(text.slice(Math.max(0, m.index - 5), m.index))) out.push(text.slice(Math.max(0, m.index - 30), m.index + 30)); }
  return out;
}
const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site');
export const siteFiles = () => readdirSync(SITE).filter(f => /\.(js|html|css|webmanifest)$/.test(f)).map(f => path.join(SITE, f));
// What the site is, apart from its stamp: every file the page can load, with the stamps blanked out.
export const LOCK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site.lock');
export function siteHash() {
  const h = createHash('sha256');
  const files = siteFiles().concat(readdirSync(path.join(SITE, 'assistant')).filter(f => f.endsWith('.js')).map(f => path.join(SITE, 'assistant', f))).sort();
  for (const f of files) { h.update(path.relative(SITE, f) + '\n'); h.update(readFileSync(f, 'utf8').replace(STAMPED, '$1?v')); h.update('\n'); }
  return h.digest('hex');
}
export const readLock = () => (existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, 'utf8')) : null);
export const currentToken = () => (readFileSync(path.join(SITE, 'index.html'), 'utf8').match(/app\.js\?v([a-z0-9]{6,12})/) || [])[1] || null;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  if (arg === '--check') {
    const tok = currentToken(); let bad = 0;
    for (const f of siteFiles()) for (const s of strayStamps(readFileSync(f, 'utf8'), tok || 'x')) { bad++; console.error(path.basename(f) + ': ' + s); }
    process.exit(bad ? 1 : 0);
  }
  const token = arg || Math.random().toString(36).slice(2, 11).padEnd(9, '0');
  let n = 0;
  for (const f of siteFiles()) { const a = readFileSync(f, 'utf8'); const b = stampText(a, token); if (a !== b) { writeFileSync(f, b); n++; } }
  writeFileSync(LOCK, JSON.stringify({ token, hash: siteHash() }, null, 2) + '\n');
  console.log('stamped ' + n + ' files with ?v' + token);
}
