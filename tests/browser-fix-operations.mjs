// Not part of `npm test`: run with `node tests/browser-fix-operations.mjs` (needs Playwright with Chromium).
// The faults two testers found in the stay sheet of Operations (1 December 2026), where a simulated DOM cannot tell:
// what a real date box shows after a date was refused, whether a question really lies on top of the sheet under it
// and can be tapped, and whether the payment lines and the line that opens fit a phone, also in French on a small one.
// The records themselves are checked by tests/fix-operations-*.test.mjs. The app runs at schema 0, as the owner has it.
// CASA_SITE_DIR=<older copy of site/> shows that these checks fail without the fix.
import assert from 'node:assert/strict';
import { boot, WS, PLUS } from './helpers/phone.mjs';

const H1 = '00000000-0000-4000-8000-0000000000c1';
const stay = (id, guest, a, d, rent, more) => Object.assign({ id, workspace_id: WS, house_id: H1, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: PLUS(a), departure: PLUS(d), rent_cents: rent, commission_bps: null, commission_cents: 0, deposit_cents: 0,
  payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct', guest_count: 6, notes: null, check_in_time: '15:00', check_out_time: '11:00', ops_status: null, guest_id: null }, more || {});
const data = () => ({ houses: [{ id: H1, workspace_id: WS, name: 'Finca Santa Gertrudis de Fruitera', short_name: 'Santa Gertrudis', accent: '#2F5D74', sort_order: 1, photo_path: null }], bookings: [
  stay('A', 'Alfa Guest', 4, 11, 800000),
  stay('B', 'Familie von Hohenlohe-Langenburg', 13, 17, 10500050, { payments: [{ id: 'p1', label: 'Deposit', due: PLUS(-45), amount: 3150015, received: PLUS(-45) }, { id: 'p2', label: 'Balance', due: PLUS(-10), amount: 7350035, received: null }, { id: 'p3', label: 'Balance', due: null, amount: 10000, received: null }] })] });

let failed = 0;
async function check(name, opts, fn) {
  const app = await boot(Object.assign({ schema: 0, tab: 'ops', house: H1 }, opts));
  try { await fn(app.page, app); assert.deepEqual(app.errors, [], 'the page reported an error'); console.log('ok  ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e && e.message || e).split('\n').slice(0, 6).join('\n     ')); }
  finally { await app.close(); }
}
const openStay = async page => { await page.locator('.main .chip').nth(3).click(); await page.locator('.ops-grid section', { hasText: 'Hohenlohe' }).locator('button.small').last().click(); await page.waitForSelector('.scrim > .sheet'); await page.waitForTimeout(450); };
// the sheet on top: its title, and whether the button with this number in it is what a finger meets at its middle
const top = page => page.evaluate(() => { const all = [...document.querySelectorAll('.scrim .sheet')]; const sh = all[all.length - 1]; return { count: all.length, title: sh.querySelector('.sheet-head h2').textContent.trim() }; });
const reachable = (page, cls, nth) => page.evaluate(([c, n]) => { const all = [...document.querySelectorAll('.scrim .sheet')]; const sh = all[all.length - 1]; const b = [...sh.querySelectorAll('button.' + c)][n || 0]; if (!b) return 'no such button'; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return hit === b || b.contains(hit) ? true : 'covered by ' + (hit ? hit.tagName + '.' + hit.className : 'nothing'); }, [cls, nth]);

for (const [w, h, lang] of [[390, 844, 'en'], [375, 667, 'fr']]) {
  await check('Stay sheet at ' + w + ' (' + lang + '): a refused date is put back in its box, and nights that are taken bring up a question that can be tapped', { width: w, height: h, lang, tables: data() }, async (page, app) => {
    await openStay(page);
    const ci = page.locator('.scrim > .sheet input[type=date]').first(), co = page.locator('.scrim > .sheet input[type=date]').nth(1);
    await co.fill(PLUS(2)); await co.blur(); await page.waitForTimeout(400);                    // a check-out before the check-in
    assert.equal(await co.inputValue(), PLUS(17), 'the check-out box shows the saved date again');
    assert.ok(await page.locator('.toast').count(), 'and a message says why');
    await ci.fill(PLUS(7)); await ci.blur(); await page.waitForTimeout(500);                    // onto Alfa Guest's nights
    const q = await top(page);
    assert.equal(q.count, 2, 'a question lies on the stay sheet: ' + JSON.stringify(q));
    assert.equal(await ci.inputValue(), PLUS(13), 'the check-in box shows the saved date while the question is open');
    assert.deepEqual(app.writes, [], 'nothing is written before the answer');
    for (const [cls, n] of [['primary', 0], ['danger', 0], ['soft', 0]]) assert.equal(await reachable(page, cls, n), true, 'the answer "' + cls + '" can be tapped');
    await page.locator('.scrim .scrim .sheet button.soft').last().click(); await page.waitForTimeout(300);
    assert.equal((await top(page)).count, 1, '"Pick different dates" closes the question');
    assert.deepEqual(app.writes, []);
    // "Cancelled" in the picker: its question is on top too
    await page.locator('.scrim > .sheet select[aria-label="Status"]').selectOption('cancelled'); await page.waitForTimeout(400);
    assert.equal((await top(page)).count, 2, 'the question before a stay is cancelled');
    assert.equal(await reachable(page, 'primary', 0), true); assert.equal(await reachable(page, 'soft', 0), true);
    assert.equal(await page.locator('.scrim > .sheet select[aria-label="Status"]').inputValue(), 'deposit_paid', 'the picker shows what is saved');
    assert.deepEqual(app.writes, []);
  });

  await check('Stay sheet at ' + w + ' (' + lang + '): the payment lines fit, and the line that opens can be filled in and saved', { width: w, height: h, lang, tables: data() }, async (page, app) => {
    await openStay(page);
    const rows = await page.evaluate(() => { const sh = document.querySelector('.scrim > .sheet'); const card = sh.querySelector('section.card'); const cr = card.getBoundingClientRect();
      return { sw: sh.scrollWidth, cw: sh.clientWidth, rows: [...card.querySelectorAll('.row')].map(r => { const b = r.getBoundingClientRect(), a = r.querySelector('button.amt').getBoundingClientRect(), tk = r.querySelector('button.tick').getBoundingClientRect(), g = r.querySelector('.grow').getBoundingClientRect();
        return { inCard: b.left >= cr.left - 0.5 && b.right <= cr.right + 0.5, amtH: Math.round(a.height), amtRight: a.right <= cr.right + 0.5, tick: Math.round(tk.width), grow: Math.round(g.width), edit: !!r.querySelector('.grow u') }; }) }; });
    assert.ok(rows.sw <= rows.cw + 1, 'nothing in the sheet is wider than the sheet: ' + rows.sw + ' against ' + rows.cw);
    assert.equal(rows.rows.length, 3);
    for (const r of rows.rows) { assert.ok(r.inCard && r.amtRight, 'a payment line stays inside its card: ' + JSON.stringify(r)); assert.ok(r.amtH <= 40, 'the amount is on one line: ' + JSON.stringify(r)); assert.equal(r.tick, 30); assert.ok(r.grow >= 110, 'the name and the date of the line have room: ' + JSON.stringify(r)); assert.ok(r.edit, 'the line shows that it can be changed'); }
    // a tap on the tick of the open balance opens the line; nothing is written yet
    await page.locator('.scrim > .sheet button[aria-label="Received"]').nth(1).click(); await page.waitForTimeout(400);
    assert.equal((await top(page)).count, 2, 'the payment line opens on top of the stay sheet');
    assert.deepEqual(app.writes, [], 'the tick writes nothing by itself');
    const boxes = await page.evaluate(() => { const all = [...document.querySelectorAll('.scrim .sheet')]; const sh = all[all.length - 1], s = sh.getBoundingClientRect(); return { sw: sh.scrollWidth, cw: sh.clientWidth, inputs: [...sh.querySelectorAll('input')].map(i => { const r = i.getBoundingClientRect(); return { type: i.type, value: i.value, inside: r.left >= s.left + 10 && r.right <= s.right - 10, h: Math.round(r.height) }; }) }; });
    assert.ok(boxes.sw <= boxes.cw + 1, 'nothing in the opened line is wider than its sheet');
    assert.deepEqual(boxes.inputs.map(i => i.type), ['text', 'date', 'date'], 'amount, due date, and the day it was received');
    assert.deepEqual(boxes.inputs.map(i => i.value), ['73500.35', PLUS(-10), PLUS(0)], 'today is filled in as the day the money came in');
    for (const i of boxes.inputs) assert.ok(i.inside && i.h >= 44, 'a box is inside the sheet and big enough for a finger: ' + JSON.stringify(i));
    assert.equal(await reachable(page, 'primary', 0), true, 'Save can be reached');
    assert.equal(await reachable(page, 'danger', 0), true, '"Remove this line" can be reached');
    // the day is changed in the real date box, then Save: that day is what is written
    const day = page.locator('.scrim .scrim .sheet input[type=date]').nth(1);
    await day.fill(PLUS(-20)); await page.waitForTimeout(200);
    await page.locator('.scrim .scrim .sheet button.primary').click(); await page.waitForTimeout(500);
    assert.equal(app.writes.length, 1);
    assert.deepEqual(app.db.bookings[1].payments.map(p => [p.amount, p.received]), [[3150015, PLUS(-45)], [7350035, PLUS(-20)], [10000, null]]);
    assert.equal((await top(page)).count, 1, 'the line closes after Save');
    // removing a line: the question is on top of the opened line
    await page.locator('.scrim > .sheet section.card .row .grow').nth(2).click(); await page.waitForTimeout(400);
    await page.locator('.scrim .scrim .sheet button.danger').click(); await page.waitForTimeout(400);
    assert.equal((await top(page)).count, 3, 'the question before a line is removed');
    assert.equal(await reachable(page, 'primary', 0), true); assert.equal(await reachable(page, 'soft', 0), true);
    await page.locator('.scrim .scrim .sheet button.primary').last().click(); await page.waitForTimeout(500);
    assert.equal(app.db.bookings[1].payments.length, 2, 'the line is gone after "Yes, remove it"');
    assert.equal((await top(page)).count, 1, 'and the stay sheet is what is left');
  });
}

console.log(failed ? '\n' + failed + ' check(s) FAILED' : '\nall checks passed');
process.exit(failed ? 1 : 0);
