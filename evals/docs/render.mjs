// Turns the made-up documents of evals/docs/documents.mjs into pictures (evals/docs/img/<id>.jpg, not in git).
// Needs Playwright with Chromium on the machine.   node evals/docs/render.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { DOCUMENTS } from './documents.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'img');
fs.mkdirSync(OUT, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 880, height: 900 }, deviceScaleFactor: 1.6 });
for (const d of DOCUMENTS) {
  await page.setContent(d.html, { waitUntil: 'load' });
  await page.screenshot({ path: path.join(OUT, d.id + '.jpg'), fullPage: true, type: 'jpeg', quality: 82 });
}
await browser.close();
console.log(DOCUMENTS.length + ' documents in ' + OUT);
