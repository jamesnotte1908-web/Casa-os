// Not part of `npm test`: run with `npm run smoke:layout` (needs Playwright with Chromium on the machine).
// Every check here is a fault that was found on a phone-sized screen on 30 November 2026, by going through every screen
// with long, realistic data (long names, long e-mail addresses, pasted links, French and Spanish, a small iPhone).
// Each one failed before its fix. They measure real positions in a real browser, which the simulated-DOM tests cannot.
import assert from 'node:assert/strict';
import { boot, WS, PLUS } from './helpers/phone.mjs';

const H = i => '00000000-0000-4000-8000-0000000000c' + i;
const house = (i, name, short_name, accent) => ({ id: H(i), workspace_id: WS, name, short_name, accent: accent || '#2F5D74', sort_order: i, photo_path: null });
const HOUSES = [house(1, 'Finca Santa Gertrudis de Fruitera', 'Santa Gertrudis'), house(2, 'Villa Cala Jondal', 'Cala Jondal', '#6F7A48')];
const stay = (id, h, guest, a, d, more) => Object.assign({ id, workspace_id: WS, house_id: H(h), guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: PLUS(a), departure: PLUS(d), rent_cents: 1250000, commission_bps: null, commission_cents: 0,
  payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct', guest_count: 6, checked_in_at: null, checked_out_at: null, notes: null }, more || {});
const LONG_JOB = 'Call the pool company about the broken filter pump and ask for a written quote before Friday';
const LINK = 'https://maps.app.goo.gl/Xk3RvQ8mZpT2bLcW9aQ7rT5uV1nB4';

let failed = 0;
async function check(name, opts, fn) {
  const app = await boot(opts);
  try { await fn(app.page, app); assert.deepEqual(app.errors, [], 'the page reported an error'); console.log('ok  ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e && e.message || e).split('\n').slice(0, 6).join('\n     ')); }
  finally { await app.close(); }
}
// helpers that run in the page
const rect = (page, sel, nth) => page.evaluate(([s, n]) => { const el = document.querySelectorAll(s)[n || 0]; if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, [sel, nth]);
const lines = (page, handle) => handle.evaluate(el => { const range = document.createRange(); range.selectNodeContents(el); return new Set([...range.getClientRects()].filter(r => r.width > 0.5).map(r => Math.round(r.top))).size; });

// ---------------- To do ----------------
const jobs = Array.from({ length: 30 }, (_, i) => ({ id: 'tk' + i, workspace_id: WS, house_id: H(1 + (i % 2)), title: i === 0 ? LONG_JOB : 'Job number ' + (i + 1), category: 'pool', due: PLUS(i < 3 ? -2 : i), priority: 'normal', status: 'open', assignee: null, completed_at: null, deleted_at: null }));
await check('To do: "Make a work list" covers the screen, and prints on as many pages as it needs', { tab: 'tasks', tables: { houses: HOUSES, tasks: jobs } }, async page => {
  await page.locator('button', { hasText: /^Make a work list$/ }).click();
  await page.waitForSelector('.printsheet');
  await page.waitForTimeout(400);
  const r = await rect(page, '.printsheet');
  assert.ok(r.t <= 1 && r.h >= 843, 'the work list covers the screen, top ' + r.t + ' height ' + r.h);
  assert.ok(await page.evaluate(() => { const hit = document.elementFromPoint(195, 300); return !!hit && !!hit.closest('.printsheet'); }), 'and is what you see in the middle of the screen');
  await page.emulateMedia({ media: 'print' });
  const paper = await page.evaluate(() => ({ pos: getComputedStyle(document.querySelector('.printsheet')).position, header: getComputedStyle(document.querySelector('.header')).display, rows: document.querySelectorAll('.printsheet .row').length }));
  assert.equal(paper.pos, 'static', 'on paper the list is ordinary flowing text'); assert.equal(paper.header, 'none'); assert.equal(paper.rows, 30);
  const pdf = (await page.pdf({ format: 'A4' })).toString('latin1');
  const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
  assert.ok(pages >= 2, '30 jobs need more than one page; the PDF has ' + pages);
  await page.emulateMedia({ media: 'screen' });
  await page.locator('.printsheet button', { hasText: /^Close$/ }).click();
  await page.waitForFunction(() => !document.querySelector('.printsheet'));
});
await check('To do: a long job name shows whole, changing it says "Saved", the tick box takes a tap just beside it', { tab: 'tasks', tables: { houses: HOUSES, tasks: jobs } }, async (page, app) => {
  const ta = page.locator('textarea[aria-label="Job name"]').first();
  const box = await ta.evaluate(el => ({ value: el.value, ch: el.clientHeight, sh: el.scrollHeight }));
  assert.equal(box.value, LONG_JOB);
  assert.ok(box.sh > 40 && box.ch >= box.sh - 1, 'all lines of the name are shown from the start: ' + JSON.stringify(box));
  const hit = await page.evaluate(() => { const b = document.querySelector('button[aria-label="Mark job done"]'); const r = b.getBoundingClientRect(); return { size: r.width, beside: document.elementFromPoint(r.left - 4, r.top + r.height / 2) === b, below: document.elementFromPoint(r.left + r.width / 2, r.bottom + 4) === b }; });
  assert.ok(hit.beside && hit.below, 'a tap 4px beside the ' + hit.size + 'px box still ticks it: ' + JSON.stringify(hit));
  await ta.click(); await page.keyboard.press('Control+End'); await page.keyboard.type(' today');
  await page.locator('.header .title').click();                       // tap elsewhere: the field loses focus and saves
  await page.waitForFunction(() => /Saved/.test((document.querySelector('.toast') || {}).textContent || ''), null, { timeout: 4000 });
  for (let i = 0; i < 40 && app.db.tasks[0].title === LONG_JOB; i++) await page.waitForTimeout(50);
  assert.equal(app.db.tasks[0].title, LONG_JOB + ' today');
});

// ---------------- header and tabs ----------------
await check('Header: a long villa name does not push Settings out of line (small iPhone)', { tab: 'today', width: 375, height: 667, house: H(1), lang: 'fr', tables: { houses: HOUSES } }, async page => {
  const b = await page.evaluate(() => { const r = [...document.querySelectorAll('.header .titlebar button')].pop().getBoundingClientRect(); return { r: r.right, vw: innerWidth }; });
  assert.ok(b.r <= b.vw - 15.5, 'Settings ends at ' + b.r + ' on a ' + b.vw + ' wide screen (16px margin)');
});
for (const [w, h] of [[390, 844], [375, 667], [320, 568]]) {
  await check('Tabs in French do not run together at ' + w + ' wide', { tab: 'today', width: w, height: h, lang: 'fr', tables: { houses: HOUSES } }, async page => {
    const nav = await page.evaluate(() => { const n = document.querySelector('.nav'); const spans = [...n.querySelectorAll('button')].map(b => b.querySelector('span:last-child').getBoundingClientRect()); const gaps = spans.slice(1).map((r, i) => +(r.left - spans[i].right).toFixed(1)); return { gaps, sw: n.scrollWidth, cw: n.clientWidth, heights: [...n.querySelectorAll('button')].map(b => Math.round(b.getBoundingClientRect().height)), last: [...n.querySelectorAll('button')].pop().getBoundingClientRect().right, vw: innerWidth }; });
    assert.ok(nav.sw <= nav.cw + 1 && nav.last <= nav.vw + 0.5, 'the tabs fit on the screen: ' + JSON.stringify(nav));
    if (w >= 375) assert.ok(Math.min(...nav.gaps) >= 8, 'at least 8px between two tab names: ' + JSON.stringify(nav.gaps));
    else assert.ok(Math.min(...nav.gaps) >= 3, 'no two tab names touch: ' + JSON.stringify(nav.gaps));
  });
}

// ---------------- Calendar ----------------
// one calendar per villa: a "+1" is now only two stays of the SAME villa on one night (c5 is an option on nights c4 has)
const calStays = [stay('c1', 1, 'Marc and Sophie Dubois-Laurent', 0, 6, { friend: true, rent_cents: 0 }), stay('c2', 2, 'Fernández', 0, 5), stay('c3', 1, 'Anderson', 8, 12), stay('c4', 2, 'Hohenstein-Schwarzenberg', 8, 13), stay('c5', 2, 'Okafor', 9, 11, { status: 'option' })];
for (const [w, h, lang] of [[375, 667, 'fr'], [390, 844, 'en']]) {
  await check('Calendar at ' + w + ' (' + lang + '): the list of stays stays inside its card, the stay sheet\'s buttons fit', { tab: 'calendar', width: w, height: h, lang, tables: { houses: HOUSES, bookings: calStays } }, async page => {
    const list = await page.evaluate(() => { const box = [...document.querySelectorAll('.legend.stays')].pop(); const card = box.closest('.card'); const cs = getComputedStyle(card); const edge = card.getBoundingClientRect().right - parseFloat(cs.paddingRight);
      return { edge, rows: [...box.children].map(row => ({ right: +row.getBoundingClientRect().right.toFixed(1), dateH: Math.round(row.lastElementChild.getBoundingClientRect().height) })) }; });
    assert.ok(list.rows.length >= 2, 'the month must list stays, or this proves nothing');
    for (const r of list.rows) { assert.ok(r.right <= list.edge + 0.5, 'a row ends at ' + r.right + ', the card\'s content at ' + list.edge); assert.ok(r.dateH < 30, 'the dates of a stay stay on one line (height ' + r.dateH + ')'); }
    if (w >= 390) {
      const cells = await page.evaluate(() => [...document.querySelectorAll('.day .g .gc')].map(c => { const a = c.getBoundingClientRect(), d = c.closest('.day').getBoundingClientRect(); return { text: c.textContent, inside: a.right <= d.right + 0.5 && a.left >= d.left - 0.5 && a.width > 4 }; }));
      assert.ok(cells.length > 0 && cells.every(c => c.inside), 'the "+1" of a day shared by two stays is inside its cell: ' + JSON.stringify(cells.slice(0, 4)));
    }
    await page.evaluate(() => [...document.querySelectorAll('.legend.stays')].pop().firstElementChild.click());
    await page.waitForSelector('.scrim .sheet .btn.danger'); await page.waitForTimeout(450);
    const btns = await page.evaluate(() => [...document.querySelector('.scrim .sheet .btn.danger').parentElement.children].map(b => { const r = b.getBoundingClientRect(); return { text: b.textContent.trim(), right: +r.right.toFixed(1), h: Math.round(r.height) }; }));
    for (const b of btns) { assert.ok(b.right <= w - 17.5, '"' + b.text + '" ends at ' + b.right + ' on a ' + w + ' wide screen'); assert.ok(b.h <= 52, '"' + b.text + '" is one line high (' + b.h + ')'); }
  });
}

// ---------------- Operations and the stay sheet ----------------
const opsData = () => {
  const b = stay('b-main', 1, 'Familie von Hohenlohe', 0, 7, { guest_id: 'g1', source_channel: 'returning', guest_count: 14, rent_cents: 2850000, check_in_time: '16:00:00', payments: [{ id: 'p1', label: 'Deposit', due: PLUS(-30), amount: 1425000, received: PLUS(-28) }, { id: 'p2', label: 'Balance', due: PLUS(-2), amount: 1425000, received: null }] });
  let n = 0; const task = (phase, title, more) => Object.assign({ id: 'st' + (++n), workspace_id: WS, booking_id: 'b-main', event_id: null, phase, title, status: 'pending', assignee: null, sort_order: n }, more || {});
  return { houses: HOUSES, bookings: [b],
    guests: [{ id: 'g1', workspace_id: WS, name: 'Familie von Hohenlohe', email: 'christopher.anderson.hohenlohe@langenburg-stiftung.example', phone: '+49 171 2345 6789', vip: true, notes: '', photo_path: null, preferences: [], deleted_at: null }],
    stay_tasks: Array.from({ length: 9 }, (_, i) => task('checkin', 'Check-in job ' + (i + 1))).concat(Array.from({ length: 9 }, (_, i) => task('checkout', 'Check-out job ' + (i + 1)))).concat([task('event', 'Order the flowers', { event_id: 'e1' })]),
    guest_services: [{ id: 's1', workspace_id: WS, booking_id: 'b-main', name: 'Airport transfer', date: PLUS(0), time: '14:10:00', provider: 'reservas@ibizachauffeurservicepremium.example', price_cents: 48000, cost_cents: 36000, notes: null, status: 'requested' }],
    stay_events: [{ id: 'e1', workspace_id: WS, booking_id: 'b-main', name: "Maximilian's 50th birthday dinner for forty guests", date: PLUS(4), start_time: '19:00:00', end_time: '02:00:00', location: LINK, notes: null, status: 'planned' }, { id: 'e2', workspace_id: WS, booking_id: 'b-main', name: 'Welcome drinks', date: PLUS(0), start_time: '18:00:00', end_time: null, location: null, notes: null, status: 'planned' }],
    guest_requests: [{ id: 'r1', workspace_id: WS, booking_id: 'b-main', text: 'Table for fourteen, see ' + LINK, status: 'received', assignee: null, requested_at: new Date().toISOString() }] };
};
const openStay = async page => { await page.locator('.ops-grid').getByText('Familie von Hohenlohe').first().click(); await page.waitForSelector('.scrim > .sheet'); await page.waitForTimeout(450); };
for (const [w, h, lang] of [[375, 667, 'fr'], [390, 844, 'en']]) {
  await check('Operations at ' + w + ' (' + lang + '): nothing in the stay sheet lies over something else or runs off the screen', { tab: 'ops', width: w, height: h, lang, tables: opsData() }, async page => {
    await page.waitForSelector('.ops-grid');
    const main = await page.evaluate(() => { const m = document.querySelector('.main'); return [m.scrollWidth, m.clientWidth]; });
    assert.ok(main[0] <= main[1] + 1, 'the Operations page cannot be dragged sideways: ' + main);
    await openStay(page);
    const s = await page.evaluate(() => {
      const sh = document.querySelector('.scrim > .sheet'), box = sh.getBoundingClientRect(), R = el => { const r = el.getBoundingClientRect(); return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), t: +r.top.toFixed(1), b: +r.bottom.toFixed(1), h: Math.round(r.height), w: Math.round(r.width) }; };
      const fields = [...sh.querySelectorAll('input[type=date], input[type=time]')].slice(0, 4).map(R);
      const overlap = fields.some((a, i) => fields.some((b, j) => j > i && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5));
      const pill = R(sh.querySelector('.guest-avatar').parentElement.lastElementChild);
      const pay = R([...sh.querySelectorAll('button.small')].find(b => /^\+ /.test(b.textContent.trim()) && b.previousElementSibling && b.previousElementSibling.classList.contains('label')));
      const cvs = document.createElement('canvas').getContext('2d');
      const picks = [...sh.querySelectorAll('select')].map(el => { const cs = getComputedStyle(el); cvs.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; const text = el.options[el.selectedIndex].textContent; return { text, need: Math.ceil(cvs.measureText(text).width), room: Math.floor(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) }; });
      return { sw: sh.scrollWidth, cw: sh.clientWidth, left: box.left + 18, right: box.right - 18, fields, overlap, pill, pay, picks };
    });
    assert.ok(s.sw <= s.cw + 1, 'nothing in the sheet is wider than the sheet: ' + s.sw + ' against ' + s.cw);
    assert.equal(s.fields.length, 4); assert.equal(s.overlap, false, 'the date and time fields do not lie over each other: ' + JSON.stringify(s.fields));
    for (const f of s.fields) assert.ok(f.l >= s.left - 5 && f.r <= s.right + 0.5, 'a date or time field is inside the sheet: ' + JSON.stringify(f));
    assert.ok(s.pill.r <= s.right + 0.5 && s.pill.w > 30, 'the status label is fully on screen next to a long e-mail address: ' + JSON.stringify(s.pill));
    assert.ok(s.pay.h <= 40, '"+ Payment" is one line: ' + JSON.stringify(s.pay));
    for (const p of s.picks) assert.ok(p.need <= p.room, 'the chosen "' + p.text + '" fits its picker: needs ' + p.need + ', has ' + p.room);
    // events: "+ Task" one line, at the right edge; the x to remove an event on screen and reachable
    const ev = await page.evaluate(() => { const sh = document.querySelector('.scrim > .sheet'); const xs = [...sh.querySelectorAll('button.link')].filter(b => b.textContent.trim() === '×'); const out = [];
      for (const x of xs) { x.scrollIntoView({ block: 'center' }); const r = x.getBoundingClientRect(); const task = x.previousElementSibling; const tr = task.getBoundingClientRect(); out.push({ right: +r.right.toFixed(1), w: Math.round(r.width), hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === x, taskH: Math.round(tr.height), vw: innerWidth }); } return out; });
    assert.ok(ev.length >= 3, 'three x buttons: one service, two events');
    for (const e of ev) { assert.ok(e.right <= e.vw - 17.5 && e.hit && e.w >= 36, 'the x of a row is on screen, 36px wide, and takes the tap: ' + JSON.stringify(e)); assert.ok(e.taskH <= 40, 'the button before it is one line: ' + JSON.stringify(e)); }
  });
}
await check('Stay sheet: a tick leaves the sheet where it is and keeps its cards; tick boxes take a tap just beside them', { tab: 'ops', tables: opsData() }, async (page, app) => {
  await openStay(page);
  const before = await page.evaluate(() => { const sh = document.querySelector('.scrim > .sheet'); window.__cards = [...sh.querySelectorAll('section.card')]; const sec = window.__cards.find(x => /Check-out/.test(x.querySelector('h3').textContent)); const b = sec.querySelectorAll('button[aria-label="Done"]')[4];
    sh.scrollTop += b.getBoundingClientRect().top - innerHeight / 2; const r = b.getBoundingClientRect(); return { top: Math.round(sh.scrollTop), x: r.left - 4, y: r.top + r.height / 2, beside: document.elementFromPoint(r.left - 4, r.top + r.height / 2) === b, cards: window.__cards.length }; });
  assert.ok(before.top > 300, 'the sheet must be scrolled for this to prove anything: ' + before.top);
  assert.ok(before.beside, 'a tap 4px beside the tick box reaches it');
  await page.touchscreen.tap(before.x, before.y);
  await page.waitForFunction(() => document.querySelectorAll('.scrim > .sheet button[aria-label="Done"]').length && [...document.querySelectorAll('.scrim > .sheet section.card h3')].some(h => /Check-out · 1\/9/.test(h.textContent.replace(/\s+/g, ' '))), null, { timeout: 4000 });
  const after = await page.evaluate(() => { const sh = document.querySelector('.scrim > .sheet'); const now = [...sh.querySelectorAll('section.card')]; return { top: Math.round(sh.scrollTop), kept: now.filter(c => window.__cards.includes(c)).length, cards: now.length }; });
  assert.equal(after.top, before.top, 'the sheet did not jump');
  assert.equal(after.kept, before.cards, 'the same cards are still there, not rebuilt copies');
  assert.equal(app.db.stay_tasks.filter(t => t.status === 'completed').length, 1);
});
await check('Stay sheet: the guest profile gives the e-mail address a full line; after a change in the sheet a tap beside it still closes it', { tab: 'ops', tables: opsData() }, async page => {
  await openStay(page);
  // the stay sheet saves each change at once: after choosing another source, a tap beside the sheet closes it
  await page.locator('.scrim > .sheet select').nth(1).selectOption('referral');
  await page.waitForTimeout(300);
  const top = await page.evaluate(() => document.querySelector('.scrim > .sheet').getBoundingClientRect().top);
  await page.mouse.click(195, Math.floor(top / 2));
  await page.waitForFunction(() => !document.querySelector('.scrim'), null, { timeout: 4000 });
  await openStay(page);
  await page.locator('.scrim > .sheet .guest-avatar').first().click();
  await page.waitForSelector('input[type=email]'); await page.waitForTimeout(450);
  const mail = await page.evaluate(() => { const el = document.querySelector('input[type=email]'); return { w: Math.round(el.getBoundingClientRect().width), sheet: Math.round(el.closest('.sheet').getBoundingClientRect().width) }; });
  assert.ok(mail.w >= mail.sheet - 40, 'the e-mail field is as wide as the sheet allows: ' + JSON.stringify(mail));
});
await check('A sheet is open and Settings is tapped: the sheet closes, Settings never opens behind it', { tab: 'ops', tables: opsData() }, async page => {
  await openStay(page);
  const b = await page.evaluate(() => { const r = document.querySelector('.header .titlebar button').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.touchscreen.tap(b.x, b.y);
  await page.waitForTimeout(500);
  const state = await page.evaluate(() => ({ sheet: !!document.querySelector('.scrim > .sheet'), settings: !!document.querySelector('.shell > .full, body > .full') }));
  assert.ok(!(state.sheet && state.settings), 'never both: ' + JSON.stringify(state));
  assert.equal(state.sheet, false, 'the tap beside the sheet closed it');
});

// ---------------- Chat (the new assistant's screen) ----------------
const USERID = '00000000-0000-4000-8000-0000000000a1';
let pn = 0;
const pcard = o => Object.assign({ id: 'p' + (++pn), workspace_id: WS, tool: 'propose_expense', action: 'create', status: 'pending', summary: 'Gardener, €120 cash', warnings: [], result: null, patch: {},
  card: { title: 'New expense', confirm: 'Confirm expense', subject: 'Bob', rows: [{ key: 'amount', label: 'Amount', type: 'money', old: null, new: 12000 }, { key: 'method', label: 'Paid by', type: 'enum', old: null, new: 'cash' }] } }, o || {});
const turn = (i, o) => Object.assign({ id: 't' + i, at: new Date(Date.now() - (200 - i) * 60000).toISOString(), user_id: USERID, text: 'Message number ' + i + ' about the villa and what happened there today', attachment_path: null, reply: 'Answer number ' + i + '. Noted, nothing to confirm.', question: null, status: 'done', proposals: [] }, o || {});
const OPTIONS = ['The Johnsons · Casa Blanca · 20 to 27 December', 'Alexandra Konstantinopoulou-Fitzgerald · Can Roca · 12 to 26 December', 'Familie von Hohenlohe-Langenburg · Villa Sol · 2 to 9 January', 'None of these'];
const chatRpc = thread => ({ assistant_thread: a => (a.p_before ? [] : thread), apply_proposal: () => ({ ok: true, status: 'applied', result: { table: 'expenses', id: 'e1', after: { id: 'e1', workspace_id: WS } } }) });
const atBottom = page => page.evaluate(() => { const m = document.querySelector('.main'); return Math.round(m.scrollHeight - m.clientHeight - m.scrollTop); });
for (const [w, h, lang] of [[375, 667, 'fr'], [390, 844, 'en']]) {
  const thread = Array.from({ length: 12 }, (_, i) => turn(i)).concat([
    turn(12, { reply: 'Here is the message to the agency.', proposals: [pcard({ tool: 'propose_message', summary: 'E-mail to the agency', card: { title: 'Message', confirm: 'Open e-mail', subject: 'Agency', rows: [{ key: 'to', label: 'To', type: 'text', old: null, new: 'reservas@administraciondefincasibiza-villas.example' }, { key: 'body', label: 'Message', type: 'long', old: null, new: 'See ' + LINK }] } })] }),
    turn(13, { attachment_path: WS + '/receipts/x.png', text: '', reply: 'Here is the expense from the invoice.', proposals: [pcard()] }),
    turn(14, { reply: 'Which stay do you mean?', question: { text: 'Which stay do you mean?', options: OPTIONS } })]);
  await check('Chat at ' + w + ' (' + lang + '): answer buttons and card values stay on the screen; the "waiting" line is in view; the chat opens at its end', { tab: 'chat', width: w, height: h, lang, tables: { houses: HOUSES }, photoDelay: 400, rpc: chatRpc(thread) }, async page => {
    await page.waitForSelector('.msg .chips .chip'); await page.waitForTimeout(1200);         // the photo arrives 400ms after the page
    const c = await page.evaluate(() => { const m = document.querySelector('.main'), vw = innerWidth;
      const chips = [...document.querySelectorAll('.msg .chips .chip')].map(b => +b.getBoundingClientRect().right.toFixed(1));
      const vals = [...document.querySelectorAll('.aicard .fld .v')].map(v => { const r = v.getBoundingClientRect(), k = v.closest('.aicard').getBoundingClientRect(); return +(r.right - k.right).toFixed(1); });
      const strip = document.querySelector('.main.chat > .strip.amber'), head = document.querySelector('.header').getBoundingClientRect(), comp = document.querySelector('.composer').getBoundingClientRect();
      const sr = strip ? strip.getBoundingClientRect() : null; const img = document.querySelector('.msg img'); const ir = img ? img.getBoundingClientRect() : null;
      return { vw, sw: m.scrollWidth, cw: m.clientWidth, chips, vals, strip: sr ? { top: Math.round(sr.top), bottom: Math.round(sr.bottom) } : null, head: Math.round(head.bottom), comp: Math.round(comp.top), img: ir ? [Math.round(ir.width), Math.round(ir.height)] : null }; });
    assert.ok(c.sw <= c.cw + 1, 'the chat cannot be dragged sideways: ' + c.sw + ' against ' + c.cw);
    assert.ok(c.chips.length === 4 && c.chips.every(r => r <= c.vw - 15), 'every answer button ends on the screen: ' + JSON.stringify(c.chips));
    assert.ok(c.vals.length >= 4 && c.vals.every(d => d <= 0), 'no value sticks out of its card: ' + JSON.stringify(c.vals));
    assert.ok(c.strip && c.strip.top >= c.head - 2 && c.strip.bottom < c.head + 110, 'the line "cards are waiting" is at the top of the window: ' + JSON.stringify(c.strip) + ', header ends at ' + c.head);
    assert.deepEqual(c.img, [210, 280], 'a photo has one size, before and after it arrives');
    assert.ok(await atBottom(page) <= 2, 'the chat is at its newest message after the photo arrived, ' + await atBottom(page) + 'px short');
  });
}
await check('Chat: the message box grows with a long message; a card that arrives early is followed; the "saved" message does not cover the message bar', { tab: 'chat', tables: { houses: HOUSES },
  rpc: Object.assign(chatRpc([]), { assistant_report: () => ({ ok: true }) }),
  chatQueue: [{ lines: [{ type: 'status', text: 'Thinking…' }, { type: 'proposal', proposal: pcard({ id: 'early1', card: { title: 'New booking', confirm: 'Confirm booking', subject: 'The Johnsons', rows: Array.from({ length: 13 }, (_, i) => ({ key: 'k' + i, label: 'Field ' + (i + 1), type: 'text', old: null, new: 'Value ' + (i + 1) })) } }) }, { type: 'status', text: 'Preparing the card…' }], hold: true,
    final: { type: 'final', status: 200, turnId: 'tz1', reply: 'Here is the card.', question: null, proposals: [] } },
    { lines: [{ type: 'status', text: 'Thinking…' }], final: { type: 'final', status: 200, turnId: 'tz2', reply: 'You are welcome.', question: null, proposals: [] } }] }, async page => {
  const box = page.locator('textarea[aria-label="What happened"]');
  await box.fill('The Müllers called again about the late check-out on the 19th.\nThey want the chef for the last evening, twelve people.\nThe boat for the 12th is confirmed with Captain Toni.\nAntonio says the heat pump needs a new part.\nAnd remind me to send the contract.');
  await page.waitForTimeout(200);
  const b = await box.evaluate(el => ({ ch: el.clientHeight, sh: el.scrollHeight }));
  assert.ok(b.ch >= 120, 'five lines of a long message can be seen while typing (box height ' + b.ch + ')');
  await page.locator('button[aria-label="Send"]').click();
  await page.waitForSelector('.aicard'); await page.waitForTimeout(500);
  const work = await page.evaluate(() => { const w = document.querySelector('.working'); const c = document.querySelector('.composer').getBoundingClientRect(); const r = w ? w.getBoundingClientRect() : null; return { dots: r ? Math.round(r.bottom) : null, bar: Math.round(c.top) }; });
  assert.ok(work.dots !== null && work.dots <= work.bar + 2, 'the three dots are in view above the message bar while the assistant works: ' + JSON.stringify(work));
  await page.evaluate(() => window.__release());
  await page.waitForFunction(() => !document.querySelector('.working'), null, { timeout: 5000 });
  // a second message with a plain answer, then "This was wrong" and the report: the app answers with a message at the bottom
  await box.fill('Thanks'); await page.locator('button[aria-label="Send"]').click();
  await page.locator('.link.wrong').last().click();
  await page.locator('.scrim .sheet .btn.primary').click();
  await page.waitForSelector('.toast', { timeout: 5000 });
  const t = await page.evaluate(() => { const a = document.querySelector('.toast').getBoundingClientRect(), c = document.querySelector('.composer').getBoundingClientRect(); const send = document.querySelector('button[aria-label="Send"]'), r = send.getBoundingClientRect(); return { toast: Math.round(a.bottom), bar: Math.round(c.top), sendHit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === send || send.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }; });
  assert.ok(t.toast <= t.bar && t.sendHit, 'the message sits above the message bar and Send still takes the tap: ' + JSON.stringify(t));
});
{
  const newer = Array.from({ length: 40 }, (_, i) => turn(100 + i)), older = Array.from({ length: 40 }, (_, i) => turn(i));
  await check('Chat: "Earlier messages" keeps the place he was reading', { tab: 'chat', tables: { houses: HOUSES }, rpc: { assistant_thread: a => (a.p_before ? older : newer) } }, async page => {
    await page.waitForSelector('.msg'); await page.waitForTimeout(600);
    await page.evaluate(() => { document.querySelector('.main').scrollTop = 0; });
    await page.locator('button', { hasText: /^Earlier messages$/ }).click();
    await page.waitForFunction(() => /Message number 39 /.test(document.querySelector('.main').textContent), null, { timeout: 5000 });
    await page.waitForTimeout(400);
    const seen = await page.evaluate(() => { const el = [...document.querySelectorAll('.bubble')].find(b => /^Message number 100 /.test(b.textContent)); const r = el.getBoundingClientRect(); return { top: Math.round(r.top), vh: innerHeight }; });
    assert.ok(seen.top > 0 && seen.top < seen.vh, 'the message that was at the top is still on screen (at y ' + seen.top + ')');
  });
}

// ---------------- before the app: first-run setup ----------------
for (const [w, h] of [[375, 667], [390, 844]]) {
  await check('A new owner at ' + w + ': the setup page scrolls, so "Next" can be reached with two villas, and the workspace opens', { wait: '.auth', width: w, height: h, tables: { members: [], workspaces: [], houses: [] } }, async (page, app) => {
    await page.locator('.auth input').first().fill('Test villas');
    await page.locator('button', { hasText: /^Next — the villas$/ }).click();
    await page.locator('.auth input[placeholder="Can Blau"]').first().fill('Villa Fake de Sa Talaia');
    await page.locator('button', { hasText: /^Add another villa$/ }).click();
    await page.locator('.auth input[placeholder="Can Blau"]').nth(1).fill('Casa Prueba');
    const name = await page.evaluate(() => Math.round(document.querySelector('.auth input[placeholder="Can Blau"]').getBoundingClientRect().width));
    assert.ok(name >= 180, 'the box for the villa name has room for a name (' + name + 'px)');
    // drag the page up with a finger, as he would
    const before = await page.evaluate(() => { const b = [...document.querySelectorAll('.auth button')].find(x => /^Next — who can get in$/.test(x.textContent.trim())).getBoundingClientRect(); return { bottom: Math.round(b.bottom), vh: innerHeight }; });
    assert.ok(before.bottom > before.vh, 'with two villas the button starts below the screen (' + before.bottom + ' on ' + before.vh + '), or this proves nothing');
    const cdp = await page.context().newCDPSession(page);
    const x = Math.round(w / 2);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: h - 120 }] });
    for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: Math.round(h - 120 - (h - 240) * i / 12) }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(500);
    const after = await page.evaluate(() => { const el = [...document.querySelectorAll('.auth button')].find(x => /^Next — who can get in$/.test(x.textContent.trim())); const b = el.getBoundingClientRect(); return { bottom: Math.round(b.bottom), vh: innerHeight, hit: document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === el }; });
    assert.ok(after.bottom <= after.vh && after.hit, 'after the drag the button is on screen and takes the tap: ' + JSON.stringify(after));
    await page.locator('button', { hasText: /^Next — who can get in$/ }).click();
    await page.locator('button', { hasText: /^Open Casa OS$/ }).click();
    await page.waitForSelector('.shell', { timeout: 10000 });
    assert.deepEqual(app.db.houses.map(x => x.name), ['Villa Fake de Sa Talaia', 'Casa Prueba']);
    assert.equal(app.db.workspaces.length, 1); assert.equal(app.db.members.length, 1);
    await page.waitForFunction(() => document.querySelectorAll('.pills .pill').length === 3, null, { timeout: 5000 });   // All villas + the two
  });
}

// ---------------- Settings and Accounts ----------------
{
  const LONG = 'White Angel always takes 15% commission and pays the deposit by bank transfer within seven days of the contract';
  const tables = { houses: HOUSES, agencies: [{ id: 'ag1', workspace_id: WS, name: 'Ibiza Luxury Villas & Concierge Collection', commission_bps: 2000 }],
    members: [{ id: 'm1', workspace_id: WS, email: 'owner@example.com', role: 'owner', user_id: USERID }, { id: 'm2', workspace_id: WS, email: 'maria.fernandez.contabilidad@gestoria-fernandez.example.es', role: 'viewer', user_id: null }],
    memories: [{ id: 'me1', workspace_id: WS, kind: 'fact', text: LONG, subject: 'White Angel', active: true, confirmed: true, times_used: 2 }],
    bookings: [stay('ac1', 1, 'Familie von Hohenlohe', 0, 7, { agency_id: 'ag1', rent_cents: 24875050, commission_bps: 2000, commission_cents: 4975010 })],
    expenses: [{ id: 'ex1', workspace_id: WS, house_id: H(1), date: PLUS(0), vendor: 'Climatización y Fontanería Pitiusas S.L.', description: 'Replacement of the heat pump compressor', category: 'maintenance_repairs', gross_cents: 18425075, method: 'transfer', receipt_path: WS + '/receipts/a.png', needs_review: true, deleted_at: null, invoice_number: null }] };
  for (const [w, h, lang] of [[375, 667, 'es'], [390, 844, 'en']]) {
    await check('Accounts at ' + w + ' (' + lang + '): the labels under an expense do not run into the amount; a commission keeps its minus sign', { tab: 'money', width: w, height: h, lang, tables }, async page => {
      await page.waitForSelector('.main .row'); await page.waitForTimeout(400);
      const a = await page.evaluate(() => { const out = { labels: null, minus: null };
        const row = [...document.querySelectorAll('.main .row')].find(r => /Pitiusas/.test(r.textContent)); const col = row.querySelector('.grow').getBoundingClientRect(); const tags = [...row.querySelector('.grow').lastElementChild.children].map(x => x.getBoundingClientRect());
        out.labels = { past: +Math.max(...tags.map(t => t.right - col.right)).toFixed(1), n: tags.length };
        const span = [...document.querySelectorAll('.main .row span')].find(x => /^−/.test(x.textContent.trim()) && /\d/.test(x.textContent)); if (span) { const range = document.createRange(); range.selectNodeContents(span); out.minus = new Set([...range.getClientRects()].map(r => Math.round(r.top))).size; }
        return out; });
      assert.ok(a.labels.n >= 2 && a.labels.past <= 0.5, 'the labels end inside their column: ' + JSON.stringify(a.labels));
      assert.equal(a.minus, 1, 'the minus sign and the amount are on one line');
    });
  }
  await check('Settings at 375: an address has its own line, a remembered sentence shows whole, an agency name has room', { tab: 'today', width: 375, height: 667, tables }, async page => {
    await page.locator('.header .titlebar button').click(); await page.waitForSelector('.full');
    const tabTo = async re => { await page.evaluate(src => { const c = [...document.querySelectorAll('.full .chip')].find(x => new RegExp(src).test(x.textContent.trim())); c.scrollIntoView({ inline: 'center' }); c.click(); }, re.source); await page.waitForTimeout(350); };
    await tabTo(/^Access$/);
    const mail = await page.evaluate(() => { const e = [...document.querySelectorAll('.full .member .e')].find(x => /maria/.test(x.textContent)); return { sw: e.scrollWidth, cw: e.clientWidth, w: Math.round(e.getBoundingClientRect().width) }; });
    assert.ok(mail.w >= 300, 'the address gets the full line (' + mail.w + 'px)');
    await tabTo(/^Agencies$/);
    const ag = await page.evaluate(() => { const el = document.querySelector('.full input[placeholder="Agency name"]'); return Math.round(el.getBoundingClientRect().width); });
    assert.ok(ag >= 110, 'the box for a new agency name is ' + ag + 'px wide');
    await tabTo(/^What it has learned$/);
    const mem = await page.evaluate(() => { const el = document.querySelector('.full textarea'); return el ? { ch: el.clientHeight, sh: el.scrollHeight, value: el.value.length } : null; });
    assert.ok(mem && mem.value > 100 && mem.ch >= mem.sh - 1 && mem.sh > 60, 'the whole sentence is shown: ' + JSON.stringify(mem));
  });
}

// ---------------- Holding a message; the email sheet (13 December 2026) ----------------
// A real touch hold (Chrome DevTools touch events, as a phone sends them), not simulated pointer events.
const touchHold = async (page, pt, ms) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(700);
};
const centre = (page, sel, re) => page.evaluate(([s, src]) => { const r0 = new RegExp(src); const el = [...document.querySelectorAll(s)].find(x => r0.test(x.textContent.trim())); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, [sel, re.source]);
{
  const calls = [];
  const mailCard = pcard({ id: 'pm1', tool: 'propose_message', action: 'send', summary: 'E-mail to Vincent', patch: { channel: 'email', to: 'vincent.longname@example.com', subject: 'Rental car', body: 'Just if he needs it' },
    card: { title: 'Message', confirm: 'Open and send', subject: 'Vincent', rows: [{ key: 'to', label: 'To', type: 'text', old: null, new: 'vincent.longname@example.com' }] } });
  const thread = [turn(1, { reply: 'Here is the expense.', proposals: [pcard({ id: 'pe1' })] }), turn(2, { reply: 'Noted for the villa.\nAnything else?' }), turn(3, { reply: 'Here is the e-mail.', proposals: [mailCard] })];
  const rpc = Object.assign(chatRpc(thread), {
    apply_proposal: a => { calls.push('apply:' + a.p_id); return a.p_id === 'pm1' ? { ok: true, status: 'applied', result: { table: null, id: null, after: null, payload: mailCard.patch } } : { ok: true, status: 'applied', result: { table: 'expenses', id: 'e1', after: { id: 'e1', workspace_id: WS } } }; },
    dismiss_proposal: a => { calls.push('dismiss:' + a.p_id); return { ok: true, status: 'dismissed' }; } });
  await check('Chat: a slow press on Dismiss dismisses (never Confirm); holding a reply opens the menu and presses nothing', { tab: 'chat', tables: { houses: HOUSES }, rpc }, async page => {
    await page.waitForSelector('.aicard .btn.soft'); await page.waitForTimeout(400);
    await touchHold(page, await centre(page, '.aicard button', /^Dismiss$/), 800);
    assert.ok(calls.includes('dismiss:pe1') && !calls.some(c => c.startsWith('apply')), 'a held Dismiss dismisses and confirms nothing: ' + JSON.stringify(calls));
    assert.equal(await page.evaluate(() => !!document.querySelector('.msgactions')), false, 'holding a button opens no menu');
    await touchHold(page, await centre(page, '.bubble', /^Noted for the villa/), 800);
    const after = await page.evaluate(() => ({ menu: [...document.querySelectorAll('.msgactions button')].map(b => b.textContent.trim()), toast: (document.querySelector('.toast') || {}).textContent || '' }));
    assert.deepEqual(after.menu, ['Copy', 'Cancel'], 'the menu is open and waits for a tap: ' + JSON.stringify(after));
    assert.doesNotMatch(after.toast, /copied/i, 'the finger lifting copied nothing');
  });
  // On an iPhone the chat's scrolling area keeps a sheet opened inside it below the tab bar (Safari: a scrolling
  // area with -webkit-overflow-scrolling makes its own layer). James, 13 December 2026: the last mail app was under
  // the tabs and could not be reached. The same layer is made here, so Chromium shows what the iPhone showed.
  for (const [w, h] of [[375, 667], [390, 844]]) await check('Chat at ' + w + ': the email sheet opened inside the chat is not under the tab bar (as on an iPhone)', { tab: 'chat', width: w, height: h, tables: { houses: HOUSES }, rpc }, async page => {
    await page.addStyleTag({ content: '.main { position: relative; z-index: 0; }' });
    await page.waitForSelector('.aicard'); await page.waitForTimeout(300);
    await page.locator('.aicard button', { hasText: /^Open and send$/ }).click();
    await page.waitForSelector('.mailpick a'); await page.waitForTimeout(400);
    const r = await page.evaluate(() => { const links = [...document.querySelectorAll('.mailpick a')]; const last = links[links.length - 1]; last.scrollIntoView({ block: 'nearest' }); const b = last.getBoundingClientRect(); const x = b.left + b.width / 2, y = b.top + b.height / 2; const hit = document.elementFromPoint(x, y); const nav = document.querySelector('.nav'); const nr = nav.getBoundingClientRect(); return { n: links.length, hitLast: !!hit && hit.closest('a') === last, under: hit ? (hit.closest('.nav') ? 'tab bar' : hit.className) : null, navShown: getComputedStyle(nav).display !== 'none' && nr.height > 0, navTop: Math.round(nr.top), lastBottom: Math.round(b.bottom), vh: innerHeight }; });
    assert.equal(r.n, 4, 'four mail choices');
    assert.ok(r.hitLast, 'the last choice takes the tap (what is there: ' + r.under + ') ' + JSON.stringify(r));
    assert.ok(!r.navShown || r.lastBottom <= r.navTop, 'no choice lies under the tab bar: ' + JSON.stringify(r));
    assert.ok(r.lastBottom <= r.vh, 'the last choice is on the screen: ' + JSON.stringify(r));
  });
  // The tab bar is hidden while the sheet is open, so closing it makes the chat's window shorter again: the chat must
  // stay at its last message, not end up 61 px short under the message bar (check A, 13 December 2026).
  await check('Chat at 375: after the email sheet closes, the chat is still at its last message', { tab: 'chat', width: 375, height: 667, tables: { houses: HOUSES }, rpc }, async page => {
    await page.waitForSelector('.aicard'); await page.waitForTimeout(300);
    const gap = () => page.evaluate(() => { const m = document.querySelector('.main'); return Math.round(m.scrollHeight - m.scrollTop - m.clientHeight); });
    await page.evaluate(() => { const m = document.querySelector('.main'); m.scrollTop = m.scrollHeight; }); await page.waitForTimeout(200);
    assert.ok(await gap() <= 4, 'the chat starts at its end');
    await page.locator('.aicard button', { hasText: /^Open and send$/ }).click();
    await page.waitForSelector('.mailpick a'); await page.waitForTimeout(300);
    await page.locator('.sheet-head button', { hasText: /^Close$/ }).click();
    await page.waitForFunction(() => !document.querySelector('.mailpick')); await page.waitForTimeout(400);
    const g = await gap();
    assert.ok(g <= 4, 'the chat is at its last message after Close (' + g + ' px short)');
  });
}

// ---------------- Sign out in dark mode (13 December 2026) ----------------
// James asked for Sign out in a slight red "so you can clearly see it", and for a question before it. In dark mode the
// question's lines were nearly invisible and both reds were lost ("Yes, sign out" looked like "Stay signed in").
await check('Settings at 390, dark: Sign out is red, its question is readable, and Yes stands apart from Stay signed in', { tab: 'today', width: 390, height: 844, tables: { houses: HOUSES } }, async page => {
  await page.locator('button', { hasText: /^Settings$/ }).first().click();
  await page.locator('.full .chip', { hasText: /^Dark$/ }).click();
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'));
  const rgb = s => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  const out = page.locator('.full button', { hasText: /^Sign out$/ });
  await out.scrollIntoViewIfNeeded();
  const c = rgb(await out.evaluate(b => getComputedStyle(b).color));
  assert.ok(c[0] > c[1] + 40 && c[0] > c[2] + 40, 'the Sign out button is red in dark mode: rgb(' + c + ')');
  await out.click();
  await page.waitForSelector('.scrim .sheet'); await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const lum = s => { const [r, g, b] = (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const sheet = document.querySelector('.scrim .sheet'); const bg = getComputedStyle(sheet).backgroundColor;
    const lines = [...sheet.querySelectorAll('p')].map(p => ({ t: p.textContent.trim().slice(0, 30), ratio: Math.round(ratio(getComputedStyle(p).color, bg) * 10) / 10 }));
    const btn = re => [...sheet.querySelectorAll('button')].find(b => re.test(b.textContent.trim()));
    const yes = getComputedStyle(btn(/^Yes, sign out$/)), stay = getComputedStyle(btn(/^Stay signed in$/));
    return { lines, yesBg: yes.backgroundColor, stayBg: stay.backgroundColor, yesText: ratio(yes.color, yes.backgroundColor) };
  });
  assert.ok(r.lines.length >= 2 && r.lines.every(l => l.ratio >= 4.5), 'the question\'s lines are readable: ' + JSON.stringify(r.lines));
  assert.notEqual(r.yesBg, r.stayBg, '"Yes, sign out" does not look like "Stay signed in": ' + JSON.stringify(r));
  const y = rgb(r.yesBg);
  assert.ok(y[0] > y[1] + 40, '"Yes, sign out" is red: ' + r.yesBg);
  assert.ok(r.yesText >= 4.5, 'its words are readable: ' + r.yesText);
});

// The Admin page (migration 061) at phone size: a long workspace name or address wraps instead of pushing the page
// sideways, every button stays on the screen and is big enough to tap, and the spend bar is readable in dark mode.
const ADMIN_OVERVIEW = { month: '2026-12', spend: { month_microusd: 16750000, last_month_microusd: 7000000, calls: 41, by_kind: { chat: 12000000, photo: 3500000, transcribe: 250000 } },
  accounts: [{ id: 'a1', name: 'Ibiza villas', owner_email: 'owner@casa.test', villas: 3, people: 2, new_assistant: true, cap_cents: 2000, spent_microusd: 19000000, messages: 120, failed: 2, last_active: '2026-12-12T10:00:00Z', created_at: '2026-11-01T10:00:00Z' },
    { id: 'a2', name: 'A very long workspace name that goes on and on for the layout', owner_email: 'someone.with.a.very.long.address.indeed@example-company-with-a-long-name.co.uk', villas: 1, people: 1, new_assistant: true, cap_cents: 5000, spent_microusd: 0, messages: 0, failed: 0, last_active: null, created_at: '2026-12-10T10:00:00Z' }],
  invites: [{ email: 'a.really.long.invited.address.for.testing@example.com', note: 'a note that is also rather long, to see it wrap on a phone', created_at: '2026-12-01T10:00:00Z', used_at: null, max_workspaces: 2, workspaces: 0 }],
  admins: ['boss@casa.test'] };
for (const dark of [false, true]) {
  await check('Admin page at 390' + (dark ? ', dark' : '') + ': nothing wider than the screen, long addresses wrap, buttons can be tapped', { tab: 'today', width: 390, height: 844, schema: 61, tables: { houses: HOUSES }, rpc: { casa_is_admin: () => true, admin_overview: () => ADMIN_OVERVIEW } }, async page => {
    await page.locator('button', { hasText: /^Settings$/ }).first().click();
    if (dark) { await page.locator('.full .chip', { hasText: /^Dark$/ }).click(); await page.waitForFunction(() => document.documentElement.classList.contains('dark')); }
    await page.locator('.full button', { hasText: /^Open the admin page$/ }).click();
    await page.waitForSelector('.full.admin .row.invite');
    const r = await page.evaluate(() => {
      const W = document.documentElement.clientWidth, root = document.querySelector('.full.admin');
      const wide = [...root.querySelectorAll('*')].filter(el => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.right > W + 1 || b.left < -1); }).map(el => el.className + ': ' + (el.textContent || '').trim().slice(0, 30));
      const small = [...root.querySelectorAll('button')].filter(b => { const x = b.getBoundingClientRect(); return x.width > 0 && (x.height < 36 || x.width < 36); }).map(b => b.textContent.trim());
      const lum = s => { const [r, g, b] = (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const card = getComputedStyle(root.querySelector('.card')).backgroundColor;
      const texts = [...root.querySelectorAll('.row .t, .row .m, .kpi span, button.link, a.ext')].map(e => ({ t: e.textContent.trim().slice(0, 24), r: Math.round(ratio(getComputedStyle(e).color, card) * 10) / 10 })).filter(x => x.r < 4.5);
      const track = getComputedStyle(root.querySelector('.meter')).backgroundColor;
      return { W, scroll: root.scrollWidth > root.clientWidth + 1, wide, small, texts, trackVsCard: Math.round(ratio(track, card) * 100) / 100 };
    });
    assert.deepEqual(r.wide, [], 'pieces wider than the screen');
    assert.equal(r.scroll, false, 'the page scrolls sideways');
    assert.deepEqual(r.small, [], 'buttons too small to tap');
    assert.deepEqual(r.texts, [], 'text too faint to read');
    assert.ok(r.trackVsCard > 1.05 && r.trackVsCard < 3, 'the empty part of the spend bar is visible but quiet: ' + r.trackVsCard);
  });
}

console.log(failed ? '\n' + failed + ' layout check(s) FAILED' : '\nall layout checks passed');
process.exit(failed ? 1 : 0);
