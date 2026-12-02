// Not part of `npm test`: run with `node tests/browser-fix-screens.mjs` (needs Playwright with Chromium on the machine).
// The faults the testers found on 1 December 2026 in Today, To do and Accounts, checked where a simulated DOM cannot:
// real taps a quarter of a second apart on a slow line, and where the new words land on a phone-sized screen.
// The same faults are tested without a browser in tests/fix-screens-*.test.mjs.
import assert from 'node:assert/strict';
import { boot, WS, PLUS, madridToday } from './helpers/phone.mjs';

const H = i => '00000000-0000-4000-8000-0000000000c' + i;
const house = (i, name, short_name, accent) => ({ id: H(i), workspace_id: WS, name, short_name, accent: accent || '#2F5D74', sort_order: i, photo_path: null, notes: null });
const HOUSES = [house(1, 'Finca Santa Gertrudis de Fruitera', 'Santa Gertrudis'), house(2, 'Villa Cala Jondal', 'Cala Jondal', '#6F7A48'), house(3, 'Sa Talaia Estate', 'Sa Talaia', '#A0495F')];
const stay = (id, h, guest, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: H(h), guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: PLUS(a), departure: PLUS(d), rent_cents: 1250000, commission_bps: null, commission_cents: 0,
  deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct', guest_count: 6, notes: null }, more || {});

let failed = 0;
async function check(name, opts, fn) {
  const app = await boot(Object.assign({ schema: 0 }, opts));
  try { await fn(app.page, app); assert.deepEqual(app.errors, [], 'the page reported an error'); console.log('ok  ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e && e.message || e).split('\n').slice(0, 6).join('\n     ')); }
  finally { await app.close(); }
}
const box = (page, sel) => page.evaluate(s => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, sel);
const sideways = page => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

// ---------------- Today: the morning guests leave ----------------
await check('Today on a changeover morning: the line under the greeting names who leaves and who is in, inside the picture, and nothing scrolls sideways', { tab: 'today', tables: { houses: HOUSES,
  bookings: [stay('a', 1, 'Familie von Hohenlohe-Langenburg', -7, 0), stay('b', 1, 'Mr and Mrs Fitzwilliam-Darcy', 0, 7), stay('c', 2, 'Lord Ashcombe of Pemberley', -3, 0, { status: 'in_stay' }), stay('d', 3, 'Famille de Villeneuve', -2, 4)] } }, async page => {
  const line = await page.evaluate(() => document.querySelector('.hero-sub').innerText);
  assert.equal(line, 'Familie von Hohenlohe-Langenburg leaves today · Santa Gertrudis · Lord Ashcombe of Pemberley leaves today · Cala Jondal · Mr and Mrs Fitzwilliam-Darcy · Santa Gertrudis · Famille de Villeneuve · Sa Talaia');
  const hero = await box(page, '.hero'), sub = await box(page, '.hero-sub'), title = await box(page, '.hero-title');
  assert.ok(sub.l >= hero.l && sub.r <= hero.r + 0.5, 'the line is not wider than the picture: ' + JSON.stringify([sub, hero]));
  assert.ok(sub.b <= hero.b + 0.5 && title.t >= hero.t - 0.5, 'the greeting and the whole line are inside the picture: ' + JSON.stringify([title, sub, hero]));
  assert.ok(sub.t >= title.b - 1, 'the line starts under the greeting');
  assert.ok(await sideways(page) <= 0, 'the page does not scroll sideways');
  const dep = await page.evaluate(() => [...document.querySelectorAll('.main .pair .card')][1].innerText.replace(/\s*\n\s*/g, ' | '));
  assert.match(dep, /^NEXT DEPARTURE \| .+ · today \| (Familie von Hohenlohe-Langenburg · Santa Gertrudis|Lord Ashcombe of Pemberley · Cala Jondal)$/i);
  const cards = await page.evaluate(() => [...document.querySelectorAll('.main .pair .card')].map(c => { const r = c.getBoundingClientRect(); return { l: r.left, r: r.right, sw: c.scrollWidth, cw: c.clientWidth }; }));
  cards.forEach(c => assert.ok(c.r <= 390 && c.sw <= c.cw + 1, 'the two small cards keep their text inside: ' + JSON.stringify(c)));
});

// ---------------- To do: two taps on Save on a slow line ----------------
await check('To do: two taps on Save a quarter of a second apart, on a line that takes 0.6 s, save one job; the button greys and says "Saving…"', { tab: 'tasks', tables: { houses: HOUSES } }, async (page, app) => {
  await page.route('**/rest/v1/*', async route => { if (route.request().method() !== 'GET') await new Promise(r => setTimeout(r, 600)); return route.fallback(); });
  await page.locator('.main button', { hasText: /^Add a job$/ }).click();
  const input = page.locator('.main input[placeholder="gas check friday"]');
  await input.fill('Double job');
  await page.locator('.main .card .chip', { hasText: /^Gas$/ }).click();
  const save = page.locator('.main .card button.btn', { hasText: /^(Save|Saving…)$/ });
  const b = await save.boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(250);
  const during = await save.evaluate(el => ({ text: el.innerText, disabled: el.disabled, opacity: getComputedStyle(el).opacity, w: el.getBoundingClientRect().width }));
  assert.deepEqual([during.text, during.disabled], ['Saving…', true], 'while the save is under way');
  assert.ok(Number(during.opacity) < 1, 'and it looks greyed (opacity ' + during.opacity + ')');
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(600 * 2 + 600);
  assert.deepEqual(app.db.tasks.map(t => [t.title, t.category]), [['Double job', 'gas']], 'one job in the records');
  const after = await page.evaluate(() => ({ box: document.querySelector('.main input[placeholder="gas check friday"]').value, on: [...document.querySelectorAll('.main .card .chip.on')].filter(c => !c.closest('.chips.scroll')).map(c => c.innerText) }));
  assert.deepEqual(after, { box: '', on: [] }, 'the box is empty and no type is chosen for the next job');
  assert.equal(await save.evaluate(el => el.innerText + '|' + el.disabled), 'Save|false');
});

// ---------------- Accounts: what the screen says about the file for the accountant ----------------
const m = madridToday().slice(0, 7);
const exp = (id, h, category, gross_cents, vendor, more) => Object.assign({ id, workspace_id: WS, house_id: H(h), date: m + '-01', category, gross_cents, vendor, description: 'For ' + category, method: 'transfer', receipt_path: null, needs_review: false, deleted_at: null, invoice_number: null, source: 'manual', net_cents: null, vat_cents: null }, more || {});
await check('Accounts: with a category picked the card for the accountant says the file holds everything, and the message after the export fits the screen', { tab: 'money', house: H(1), tables: { houses: HOUSES,
  expenses: [exp('e1', 1, 'garden', 12000, 'Antonio Torres'), exp('e2', 1, 'pool', 35050, 'Piscinas Ibiza'), exp('e3', 1, 'electricity', 123456, 'Endesa'), exp('e4', 1, 'garden', 9999, 'Removed Vendor', { deleted_at: m + '-01T08:00:00Z' }), exp('e5', 2, 'cleaning', 48000, 'Maria Limpieza')] } }, async page => {
  const expenses = page.locator('.main section.card', { has: page.locator('h2', { hasText: /^Expenses$/ }) });
  await expenses.locator('.chip', { hasText: /^Garden$/ }).click();
  const card = page.locator('.main section.card', { has: page.locator('h2', { hasText: /^For your accountant$/ }) });
  const note = card.locator('p', { hasText: 'The file holds every expense of this period, not only the ones picked above.' });
  await note.waitFor();
  await card.scrollIntoViewIfNeeded();
  const pos = await page.evaluate(() => { const c = [...document.querySelectorAll('.main section.card')].find(s => /^For your accountant/i.test(s.innerText)); const ps = [...c.querySelectorAll('p')].map(p => p.getBoundingClientRect()); const b = c.querySelector('button').getBoundingClientRect(); const r = c.getBoundingClientRect(); return { card: [r.left, r.right], note: [ps[1].left, ps[1].right, ps[1].top, ps[1].bottom], first: ps[0].bottom, button: b.top }; });
  assert.ok(pos.note[0] >= pos.card[0] && pos.note[1] <= pos.card[1], 'the new line is inside the card: ' + JSON.stringify(pos));
  assert.ok(pos.note[2] >= pos.first - 1 && pos.note[3] <= pos.button + 1, 'between the explanation and the button, touching neither: ' + JSON.stringify(pos));
  const down = page.waitForEvent('download');
  await card.locator('button', { hasText: /^Export for Excel$/ }).click();
  await down;
  await page.waitForSelector('.toast');
  const toast = await page.evaluate(() => { const t = document.querySelector('.toast'); const r = t.getBoundingClientRect(); return { text: t.innerText, l: r.left, r: r.right, sw: t.scrollWidth, cw: t.clientWidth }; });
  assert.match(toast.text, /^3 lines for .+, and 1 removed \(marked VOID\) — file ready$/);
  assert.ok(toast.l >= 0 && toast.r <= 390 && toast.sw <= toast.cw + 1, 'the message is whole on the screen: ' + JSON.stringify(toast));
  // the other villa has no garden expense: its expenses are listed and "All expenses" is lit
  await page.locator('.pills .pill', { hasText: /^Cala Jondal$/ }).click();
  await page.waitForFunction(() => /Maria Limpieza/.test(document.querySelector('.main').innerText));
  assert.deepEqual(await expenses.locator('.chip.on').allInnerTexts(), ['All expenses']);
});

console.log(failed ? '\n' + failed + ' check(s) FAILED' : '\nall checks passed');
process.exit(failed ? 1 : 0);
