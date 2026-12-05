// James, 5 December 2026 (faults 29, 30, 31), the screens: on live the site adds the money figures up itself (the
// database has no get_totals yet). Today, Calendar, Accounts, the stay's sheet and what the old assistant is told must
// show what get_totals and get_owed give for the same records, so nothing changes on the day migration 040 runs.
// The season of tests/owed-040-season.mjs is written into the local database (every migration, to 060); the REAL site
// is then started on exactly those records, as on live today (no database function: the browser's own sums).
//   29  "Income by villa" adds up to "Income booked": money received on an option is in neither, only in Money received.
//   30  Money received that belongs to no stay is in "Income booked" on Today and Calendar too, as on Accounts.
//   31  "Still owed" lists the stays (biggest first, with their open payment lines), rent + extras - received.
//   and James's decision of the same day: it is what should still reach him, so an agency stay counts the rent less the
//   commission the agency keeps (rent - commission + extras - received), and its sheet says "still to come".
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack } from './stack/mini.mjs';
import { bootApp, answer, sleep } from './helpers/app.mjs';
import { seedSeason, recordsOf, databaseFigures, PERIODS, PREV, NEXT } from './owed-040-season.mjs';

let stack, f, R, D, app, asked = null;
before(async () => {
  stack = await startStack({ name: 'owed040app' }); f = await seedSeason(stack); R = await recordsOf(stack); D = await databaseFigures(stack, f);
  await stack.close(); stack = null;   // every figure the screens must show is known now
  app = await bootApp({ tab: 'today', house: 'all', tables: R, intake: body => { asked = body; return answer('Still owed: see Accounts.'); } });
});
after(async () => { if (stack) await stack.close(); if (app) app.close(); });

const cents = s => { const m = String(s).match(/(−)?€([\d.]+)(?:,(\d{2}))?/); assert.ok(m, 'a figure in "' + s + '"'); return (Number(m[2].replace(/\./g, '')) * 100 + Number(m[3] || 0)) * (m[1] ? -1 : 1); };
const kpis = () => Object.fromEntries(app.$$('.main .kpi').filter(k => k.querySelector('.muted') && k.querySelector('.big')).map(k => [k.querySelector('.muted').textContent.trim(), cents(k.querySelector('.big').textContent)]));
const fromDb = t => ({ 'Income booked': t.booked_cents, 'Money received': t.received_cents, 'Agency commission': -t.commission_cents, 'Expenses': -t.expenses_cents });
const four = k => ({ 'Income booked': k['Income booked'], 'Money received': k['Money received'], 'Agency commission': k['Agency commission'], 'Expenses': k['Expenses'] });
const nav = async name => { app.click(app.byText('.nav button', new RegExp('^' + name + '$'))); await sleep(80); };
const villa = async label => { app.click(app.byText('.pill', new RegExp('^' + label + '$'))); await sleep(80); };
const key = (period, h) => period + '|' + (h || 'all');
const villas = () => [[null, 'All villas']].concat(R.houses.map(h => [h.id, h.short_name]));
const section = re => app.$$('.main section.card').find(s => re.test(s.textContent.trim()));

test('Today: "This month" is get_totals for this month, for all villas and for each villa (30)', async () => {
  await app.until(() => app.$$('.main .kpi').length, 'Today');
  for (const [h, label] of villas()) {
    await villa(label);
    assert.deepEqual(four(kpis()), fromDb(D.totals[key('this month', h)]), label);
  }
  await villa('All villas');
  assert.ok(D.totals[key('this month', null)].booked_cents >= 4500000, 'WEBER KLAUS\'s 45,000 of no stay is in it');
});

test('Calendar: each villa\'s figure is its income booked for the month, and "All villas" adds them up (30)', async () => {
  await nav('Calendar');
  const figure = el => cents(el.textContent.match(/(€[\d.,]+) in stays that start this month/)[1]);
  const card = name => app.$$('.main > .card').find(c => c.querySelector('.villa-head') && c.querySelector('.villa-head').textContent.trim() === name);
  const month = async (name, step) => {
    for (const h of R.houses) assert.equal(figure(card(h.name)), D.totals[key(name, h.id)].booked_cents, name + ', ' + h.name);
    assert.equal(figure(app.$('.calsum')), D.totals[key(name, null)].booked_cents, name + ', all villas');
    if (step) { app.click(app.$('button[aria-label="' + step + '"]')); await sleep(80); }
  };
  await app.until(() => app.$('.calsum'), 'the calendar of every villa');
  await month('this month', 'Previous month');
  await month('last month', 'Next month');
  app.click(app.$('button[aria-label="Next month"]')); await sleep(80);
  await month('next month', 'Previous month');
  // one villa chosen: its own month only
  await villa(R.houses[0].short_name);
  assert.equal(figure(app.$('.main')), D.totals[key('this month', R.houses[0].id)].booked_cents);
  await villa('All villas');
  assert.ok(PREV && NEXT);
});

test('Accounts: the figures of every period and villa, and Income by villa adding up to Income booked (29, 30)', async () => {
  await nav('Accounts');
  await app.until(() => app.$$('.main .kpi').length, 'Accounts');
  for (const [period, chip] of [['this month', 'This month'], ['this year', 'This year'], ['all time', 'All time']]) {
    app.click(app.byText('.main .chip', new RegExp('^' + chip + '$'))); await sleep(80);
    for (const [h, label] of villas()) {
      await villa(label);
      assert.deepEqual(four(kpis()), fromDb(D.totals[key(period, h)]), period + ', ' + label);
    }
    await villa('All villas');
    const card = section(/^Income by villa/);
    const shown = R.houses.map(h => cents(card.textContent.match(new RegExp(h.name + '(€[\\d.,]+)'))[1]));
    assert.deepEqual(shown, R.houses.map(h => { const g = D.byVilla[period].find(x => x.key === h.id); return g ? g.booked_cents : 0; }), period + ': each villa is get_totals by villa');
    assert.equal(shown.reduce((n, x) => n + x, 0), kpis()['Income booked'], period + ': the villas add up to Income booked');
  }
  app.click(app.byText('.main .chip', /^This month$/)); await sleep(80);
  assert.ok(PERIODS.length);
});

test('Accounts: "Still owed" lists the stays behind get_owed, biggest first, with the total, for all villas and each villa (31)', async () => {
  for (const [h, label] of villas()) {
    await villa(label);
    const card = section(/^Still owed/), db = D.owed[h || 'all'];
    const rows = [...card.querySelectorAll('.row')].map(r => [r.querySelector('.t').textContent.trim(), cents(r.querySelector('.amt').textContent)]);
    assert.deepEqual(rows, db.stays.map(s => [s.guest, s.owed_cents]), label);
    if (db.total_cents) assert.equal(cents(card.querySelector('.owed-total').textContent), db.total_cents, label + ': the total');
    else assert.match(card.textContent, /Nothing outstanding/);
  }
  await villa('All villas');
  const card = section(/^Still owed/);
  const ashcombe = [...card.querySelectorAll('.row')].find(r => /Ashcombe/.test(r.textContent));
  assert.ok(ashcombe, 'a confirmed stay with no payment line and nothing received is owed its whole rent');
  const kleins = [...card.querySelectorAll('.row')].find(r => /The Kleins/.test(r.textContent));
  assert.match(kleins.textContent, /Rest of balance €19\.000 · due/, 'the payment line not yet received is shown under its stay');
  assert.doesNotMatch(card.textContent, /Villeneuve|Tom and Kate|Morgan/, 'an option, friends and a cancelled stay owe nothing in it');
});

test('the stay\'s sheet says what get_owed says that stay still owes, extras included (an agency stay: still to come)', async () => {
  const card = section(/^Still owed/);
  app.click([...card.querySelectorAll('.row')].find(r => /Al-Rashid/.test(r.textContent)));
  const sheet = await app.until(() => app.$$('.sheet').find(s => /Al-Rashid/.test(s.textContent)), 'the sheet of the Al-Rashid stay');
  const owed = D.owed.all.stays.find(s => s.guest === 'Al-Rashid family').owed_cents;
  assert.equal(owed, 19600000 - 3920000 + 780000 + 450000 - 9800000, 'rent less Ibiza Prestige Rentals\' 20%, + the extras, - received');
  assert.match(sheet.textContent.replace(/\s+/g, ' '), new RegExp('€' + String(owed / 100).replace(/\B(?=(\d{3})+(?!\d))/g, '\\.') + ' still to come'));
  const close = [...sheet.querySelectorAll('button')].find(b => /^Close$/.test(b.textContent.trim()) || b.getAttribute('aria-label') === 'Close');
  if (close) app.click(close); await sleep(80);
});

// James, 5 December 2026 ("decide what's most realistic, how pros would do it"): an agency collects the guest's money and
// pays him the rent less its commission, so Still owed counts what should still reach him. The Hendersons: 200,000 through
// Ibiza Prestige Rentals at 20%, its payout of 160,000 received, a 3,000 chef charged and not paid: 3,000 (it was 43,000).
test('an agency stay: the card, both stay sheets and their words in three languages count what should still reach him', async () => {
  const words = el => el.textContent.replace(/\s+/g, ' ');
  const dbOwed = name => D.owed.all.stays.find(s => s.guest === name).owed_cents;
  assert.equal(dbOwed('Henderson family'), 300000);
  assert.equal(dbOwed('Sheikha Al-Thani'), 56000000 - 11200000 - 16800000);
  await nav('Accounts');
  await villa('Sa Talaia');
  const row = name => [...section(/^Still owed/).querySelectorAll('.row')].find(r => r.querySelector('.t').textContent.trim() === name);
  assert.equal(cents(row('Henderson family').querySelector('.amt').textContent), 300000, 'the card: the chef only, not the 40,000 the agency kept');
  assert.equal(cents(row('Sheikha Al-Thani').querySelector('.amt').textContent), 28000000, 'the card: 560,000 less 112,000 commission less 168,000 received');
  assert.equal(cents(section(/^Still owed/).querySelector('.owed-total').textContent), D.owed[f.villa.talaia].total_cents, 'the villa\'s total');
  // the stay's sheet, opened from the card: "still to come", in English, French and Spanish
  app.click(row('Henderson family'));
  const sheet = await app.until(() => app.$$('.sheet').find(s => /Henderson family/.test(s.textContent)), 'the sheet of the Henderson stay');
  assert.match(words(sheet), /€3\.000 still to come/);
  assert.doesNotMatch(words(sheet), /still owed/);
  const lang = async l => { app.win.localStorage.setItem('casa.lang', l); app.win.dispatchEvent(new app.win.Event('casa:lang')); await sleep(150); };
  try {
    await lang('fr'); assert.match(words(app.$$('.sheet').find(s => /Henderson family/.test(s.textContent))), /€3\.000 encore à recevoir/);
    await lang('es'); assert.match(words(app.$$('.sheet').find(s => /Henderson family/.test(s.textContent))), /€3\.000 aún por recibir/);
  } finally { await lang('en'); }
  const closeAll = async () => { for (let i = 0; i < 4 && app.$('.scrim .sheet'); i++) { app.click([...app.$('.scrim .sheet').querySelectorAll('.sheet-head button')].find(b => /^Close$/.test(b.textContent.trim()))); await sleep(80); } };
  await closeAll();
  // a direct stay is unchanged and keeps its words
  await villa('Sa Punta');
  app.click(row('Lord and Lady Ashcombe'));
  const direct = await app.until(() => app.$$('.sheet').find(s => /Ashcombe/.test(s.textContent)), 'the sheet of the Ashcombe stay');
  assert.match(words(direct), /€133\.000 still owed/);
  await closeAll();
  await villa('All villas');
  // the stay's sheet in Operations says the same
  await nav('Operations');
  app.click(await app.until(() => app.byText('.main .chip', /^Everything ahead$/), 'the range Everything ahead')); await sleep(80);
  const opsSheet = async guest => {
    const c = await app.until(() => app.$$('.ops-grid > section').find(x => (x.textContent || '').includes(guest)), guest + ' in Operations');
    app.click([...c.querySelectorAll('button')].find(b => /^Open stay$/.test(b.textContent.trim())));
    return app.until(() => app.$$('.scrim .sheet').find(x => x.querySelector('.sheet-head h2') && x.querySelector('.sheet-head h2').textContent.trim() === guest), 'the Operations sheet of ' + guest);
  };
  assert.match(words(await opsSheet('Sheikha Al-Thani')), /Money€280\.000 still to come/);
  await closeAll();
  assert.match(words(await opsSheet('Lord and Lady Ashcombe')), /Money€133\.000 still owed/);
  await closeAll();
});

test('the old assistant is told the same: "still owed" by stay and its total, and each stay\'s own balance with its extras', async () => {
  await nav('Chat');
  await app.send('What is still owed?');
  await app.until(() => asked, 'the request to the assistant');
  const so = asked.context.money_summary.still_owed;
  assert.equal(Math.round(so.total * 100), D.owed.all.total_cents);
  assert.equal(so.stays_owing, D.owed.all.stays.length);
  assert.deepEqual(so.biggest.map(s => [s.guest, Math.round(s.owed * 100)]), D.owed.all.stays.slice(0, 5).map(s => [s.guest, s.owed_cents]));
  assert.ok(!('payments_still_owed' in asked.context.money_summary), 'the unticked lines are no longer what it reads as still owed');
  // the Worker (the old /ai/intake) builds what the model reads from that request
  const { fakeNet, call, toolReply } = await import('./helpers/worker.mjs');
  const net = fakeNet({ model: () => toolReply({ kind: 'answer', reply: 'See Accounts.', summary: '', done: true, confidence: 1, fields: {}, field_sources: [], unresolved: [] }) });
  let sys;
  try {
    const r = await call('/ai/intake', asked);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const sent = net.model().find(c => c.body && c.body.tools && c.body.tools[0] && c.body.tools[0].name === 'file_record').body;
    sys = Array.isArray(sent.system) ? sent.system.map(b => b.text || '').join('\n') : String(sent.system);
  } finally { net.restore(); }
  assert.match(sys, /what is still owed or the result/);
  assert.ok(sys.includes('"total":' + D.owed.all.total_cents / 100), 'the total worked out by the app reaches the model');
  const upcoming = JSON.parse(sys.match(/^STAYS \(upcoming;[^)]*\): (\[.*\])$/m)[1]);
  const left = JSON.parse(sys.match(/^STAYS THAT LEFT IN THE LAST YEAR .*?owed\): (\[.*\])$/m)[1]);
  const balance = id => D.money.find(m => m.booking_id === id).balance_cents;
  const seen = upcoming.concat(left);
  assert.ok(seen.length >= 5, 'the stays to come and those that left');
  for (const s of seen) assert.equal(Math.round(s.owed * 100), balance(s.id), 'what ' + (s.label || s.guest) + ' has left to pay');
  const volkov = seen.find(s => /Volkov/.test(s.label || s.guest));
  assert.equal(Math.round(volkov.owed * 100), 140000000 + 15000 - 70000000, 'his wine cellar (an extra) is in it');
  // an agency stay: what should still reach him (James, 5 December 2026), in what the model reads and in what it is told
  const henderson = seen.find(s => /Henderson/.test(s.label || s.guest)), althani = seen.find(s => /Al-Thani/.test(s.label || s.guest));
  assert.equal(Math.round(henderson.owed * 100), 300000, 'the Hendersons: the chef only, the payout of 160,000 being the rent less the 20%');
  assert.equal(Math.round(althani.owed * 100), 28000000, 'Sheikha Al-Thani: 560,000 less 112,000 commission less 168,000 received');
  assert.match(sys, /It is what should still reach him: an agency stay counts the rent less the agency's commission/);
  assert.match(sys, /not money still owed \(a stay's owed already leaves it out\)/);
  assert.match(so.how_to_read, /rent - agency commission \+ extras - received/);
});
