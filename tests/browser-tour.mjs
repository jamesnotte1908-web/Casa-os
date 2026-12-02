// Not part of `npm test`: run with `npm run smoke:tour` (needs Playwright with Chromium on the machine).
// A walk through every screen of the real site at phone size, with made-up records for an owner of three large
// villas (tests/fixtures-villas.mjs): rents of 100,000 and more, a season let of 1.4 million, a 185,000 invoice.
// It takes a picture of each screen (default folder: tests/.shots/tour, not in git) and checks the two things that
// can be checked without eyes: nothing can be dragged sideways, and no figure is cut by the edge of its box.
// The pictures are for a person to look at: does it look clean, and is it useful to that owner?
//   node tests/browser-tour.mjs [folder] [schema 0|60] [lang en|fr|es]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { boot, WS, PLUS, ROOT, runAudit } from './helpers/phone.mjs';
import { villaData } from './fixtures-villas.mjs';

const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'tests', '.shots', 'tour'));
const schema = Number(process.argv[3] || 0), lang = process.argv[4] || 'en';
fs.mkdirSync(OUT, { recursive: true });
// CASA_DEPOSITS=1: as after the database step 007, with security deposits arrived, held and settled
const d = villaData(WS, PLUS, { schema, deposits: !!process.env.CASA_DEPOSITS });
const tables = Object.assign({}, d); delete tables.H;
const problems = [];
let shotN = 0;

// a fifth argument "2x" takes the pictures at twice the size, for showing them to a person
const app = await boot({ schema, lang, width: 390, height: 844, tab: 'today', house: 'all', tables, scale: process.argv[5] === '2x' ? 2 : 1 });
const { page } = app;
const settle = ms => page.waitForTimeout(ms || 450);
// a picture of what is on screen now, and one more per screenful of the given scroller
async function shots(name, scrollerSel, max) {
  const file = n => path.join(OUT, String(++shotN).padStart(2, '0') + '-' + name + (n ? '-' + n : '') + '.png');
  const info = scrollerSel ? await page.evaluate(sel => { const els = [...document.querySelectorAll(sel)]; const s = els[els.length - 1]; if (!s) return null; s.scrollTop = 0; return { sh: s.scrollHeight, ch: s.clientHeight }; }, scrollerSel) : null;
  if (!info) { await page.screenshot({ path: file(0) }); return; }
  const steps = Math.min(max || 4, Math.max(1, Math.ceil((info.sh - 40) / Math.max(1, info.ch - 80))));
  for (let i = 0; i < steps; i++) {
    await page.evaluate(([sel, y]) => { const els = [...document.querySelectorAll(sel)]; els[els.length - 1].scrollTop = y; }, [scrollerSel, i * (info.ch - 80)]);
    await settle(150); await page.screenshot({ path: file(steps > 1 ? i + 1 : 0) });
  }
  await page.evaluate(sel => { const els = [...document.querySelectorAll(sel)]; els[els.length - 1].scrollTop = 0; }, scrollerSel);
}
// nothing wider than the screen, no amount cut by its box
async function check(name, rootSel) {
  const a = await runAudit(page, rootSel || '.shell', { noTap: true });
  // the row of villa buttons and the rows of filter buttons scroll sideways on purpose
  const side = (a.sideways || []).filter(x => !/^div\.(pills|chips)/.test(x.el)), off = (a.offscreen || []).filter(x => !/toast|updatebar/.test(x.el));
  const cut = await page.evaluate(sel => [...document.querySelectorAll((sel || '.shell') + ' .amt, ' + (sel || '.shell') + ' .big, ' + (sel || '.shell') + ' .kpi span')].filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible').map(el => el.textContent.trim().slice(0, 40)), rootSel);
  if (side.length) problems.push(name + ': can be dragged sideways: ' + JSON.stringify(side).slice(0, 200));
  if (off.length) problems.push(name + ': off the screen: ' + JSON.stringify(off.slice(0, 3)).slice(0, 300));
  if (cut.length) problems.push(name + ': a figure is cut: ' + JSON.stringify(cut.slice(0, 5)));
}
const tab = async re => { await page.locator('.nav button', { hasText: re }).click(); await settle(); };
const pill = async re => { await page.locator('.pills .pill', { hasText: re }).click(); await settle(); };
const closeSheet = async () => { const b = page.locator('.scrim .sheet-head button').last(); if (await b.count()) { await b.click(); await settle(300); } };

try {
  // ---- Today ----
  await settle(600);
  await shots('today-all', '.main', 3); await check('Today, all villas');
  await pill(/^Sa Talaia$/); await shots('today-one-villa', '.main', 2); await check('Today, one villa'); await pill(/^All villas$/);
  // ---- Operations ----
  await tab(/^Operations$/);
  await shots('operations-week', '.main', 3); await check('Operations');
  await page.locator('.chip', { hasText: /^Everything ahead$/ }).click().catch(() => {}); await settle();
  await shots('operations-everything', '.main', 4); await check('Operations, everything ahead');
  await page.locator('.ops-grid').getByText('Petrov family').first().click(); await page.waitForSelector('.scrim > .sheet'); await settle(500);
  await shots('stay-sheet', '.scrim > .sheet', 5); await check('Stay sheet', '.scrim > .sheet');
  await closeSheet();
  // ---- Calendar ----
  await tab(/^Calendar$/);
  await shots('calendar-all-villas', '.main', 5); await check('Calendar, one per villa');
  await pill(/^Sa Talaia$/); await shots('calendar-one-villa', '.main', 2); await check('Calendar, one villa'); await pill(/^All villas$/);
  await page.evaluate(() => { const l = [...document.querySelectorAll('.legend.stays')].pop(); if (l && l.firstElementChild) l.firstElementChild.click(); }); await settle(500);
  if (await page.locator('.scrim > .sheet').count()) { await shots('calendar-stay', '.scrim > .sheet', 2); await check('Calendar stay sheet', '.scrim > .sheet'); await closeSheet(); }
  // ---- To do ----
  await tab(/^To do$/);
  await shots('todo', '.main', 3); await check('To do');
  // ---- Accounts ----
  await tab(/^Accounts$/);
  await shots('accounts-month', '.main', 4); await check('Accounts, this month');
  await page.locator('.chip', { hasText: /^This year$/ }).click(); await settle();
  await shots('accounts-year', '.main', 4); await check('Accounts, this year');
  await page.locator('.chip', { hasText: /^All time$/ }).click(); await settle();
  await shots('accounts-all', '.main', 2); await check('Accounts, all time');
  await page.locator('button', { hasText: /^Add an expense$/ }).click(); await page.waitForSelector('.scrim > .sheet'); await settle(400);
  await shots('expense-form', '.scrim > .sheet', 2); await check('Expense form', '.scrim > .sheet'); await closeSheet();
  // ---- Chat ----
  await tab(/^Chat$/);
  await shots('chat', '.main', 1); await check('Chat');
  // ---- Settings ----
  await page.locator('.header .titlebar button').click(); await page.waitForSelector('.full'); await settle(400);
  await shots('settings-villas', '.full', 2); await check('Settings', '.full');
  for (const name of ['Access', 'Agencies']) {
    await page.evaluate(n => { const c = [...document.querySelectorAll('.full .chip')].find(x => x.textContent.trim() === n); if (c) { c.scrollIntoView({ inline: 'center' }); c.click(); } }, name); await settle(350);
    await shots('settings-' + name.toLowerCase(), '.full', 1);
  }
  assert.deepEqual(app.errors, [], 'the page reported errors');
} catch (e) { problems.push('the tour stopped: ' + String(e && e.message || e).split('\n')[0]); await page.screenshot({ path: path.join(OUT, 'stopped.png') }).catch(() => {}); }
await app.close();
console.log(shotN + ' pictures in ' + OUT);
console.log(problems.length ? 'PROBLEMS:\n- ' + problems.join('\n- ') : 'no screen can be dragged sideways and no figure is cut');
process.exit(problems.length ? 1 : 0);
