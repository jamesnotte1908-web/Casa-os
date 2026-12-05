// James, 5 December 2026 (decision 31, "Still owed"): what the two checks of that change found left to do.
//   1  The live chat (/ai/intake) could not answer "what does Sa Punta still owe?": it was told the all-villa total and
//      the five biggest stays only. It is now told each villa's own figure (still_owed.by_villa, worked out by
//      owedStays for that villa), and with one villa chosen on screen its "still owed" is that villa's, as Accounts
//      shows it. Kept short: a longer list pushes stays out of the Worker's context budget.
//   2  A payment line that cannot be read (amount "oops", received "not-a-date", due "soon") showed "x €NaN · due no
//      date" in the Still owed card, and opening that stay's sheet threw (forms.js fmtDay) and froze the app. It now
//      shows what can be read and "check this line", and counts exactly as the sums count it (assistant/totals.js).
//   3  " · €X received" in the card goes through t(): French and Spanish.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import * as lib from '../site/lib.js';
import { villaData } from './fixtures-villas.mjs';
import { bootApp, WS, answer, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const PLUS = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// three large villas (tests/fixtures-villas.mjs), with security deposits as on live, and two lines that cannot be read:
// the checker's own (Mr Volkov, Sa Talaia) and one with a due day that is no day (the Henderson party, Xumeu; the old
// screen showed it as "due 14 Feb")
const R = villaData(WS, PLUS, { deposits: true });
R.bookings.find(b => b.id === 'b7').payments.push({ id: 'vo4', label: 'x', amount: 'oops', received: 'not-a-date' });
R.bookings.find(b => b.id === 'b4').payments.push({ id: 'h9', label: 'Late fee', amount: '12,5', due: '2026-13-45', received: null });
const SA_PUNTA = R.H(2);
const owed = (houseId, bookings) => lib.owedStays(bookings || R.bookings, R.guest_services, houseId);
const summary = houseId => lib.moneySummary(R.bookings, R.expenses, R.houses, T, R.guest_services, houseId).still_owed;
const cents = s => { const m = String(s).match(/(−)?€([\d.]+)(?:,(\d{2}))?/); assert.ok(m, 'a figure in "' + s + '"'); return (Number(m[2].replace(/\./g, '')) * 100 + Number(m[3] || 0)) * (m[1] ? -1 : 1); };

test('1. the chat is told what each villa still owes: by_villa, worked out by owedStays for that villa', () => {
  const s = summary(null);
  assert.deepEqual(s.by_villa, R.houses.map(h => { const o = owed(h.id); return { villa: h.short_name, total: o.total / 100, stays_owing: o.stays.length }; }), 'every villa, in the order of the villas, each its own figure');
  assert.deepEqual(s.by_villa.map(v => v.villa), ['Xumeu', 'Sa Punta', 'Sa Talaia']);
  assert.equal(Math.round(s.total * 100), owed(null).total, 'total is still every villa');
  assert.equal(s.by_villa.reduce((n, v) => n + Math.round(v.total * 100), 0), owed(null).total, '(worked out by code: the villas add up to the total)');
  assert.ok(!('villa' in s) && !('all_villas' in s), 'no villa chosen: nothing says one is');
  assert.match(s.how_to_read, /say total, never add up/);
  assert.match(s.how_to_read, /by_villa: each villa on its own/);
  // a rent line called 'Deposit 30%' is in Still owed: only security deposits are left out, and the words say so
  assert.match(s.how_to_read, /security deposits/);
  // a villa with nothing owed is said to owe nothing, not left out
  const none = lib.moneySummary(R.bookings.filter(b => b.house_id !== SA_PUNTA), R.expenses, R.houses, T, R.guest_services).still_owed;
  assert.deepEqual(none.by_villa.find(v => v.villa === 'Sa Punta'), { villa: 'Sa Punta', total: 0, stays_owing: 0 });
  // kept short: a longer list here pushes stays out of the Worker's context budget (deposit row r9-2 broke on it)
  for (const h of [null].concat(R.houses.map(x => x.id))) {
    const n = JSON.stringify(summary(h)).length;
    assert.ok(n <= 960, 'still_owed for ' + (h || 'all villas') + ' is ' + n + ' characters');
  }
});

test('1. one villa chosen on screen: "still owed" is that villa\'s, as the card on Accounts shows it; all_villas is every villa', () => {
  const s = summary(SA_PUNTA), o = owed(SA_PUNTA);
  assert.equal(s.villa, 'Sa Punta');
  assert.equal(Math.round(s.total * 100), o.total);
  assert.equal(s.stays_owing, o.stays.length);
  assert.deepEqual(s.biggest.map(x => [x.guest, Math.round(x.owed * 100)]), o.stays.slice(0, 5).map(x => [x.booking.guest_name, x.owed]), 'only Sa Punta\'s stays');
  assert.deepEqual(s.all_villas, { total: owed(null).total / 100, stays_owing: owed(null).stays.length });
  assert.deepEqual(s.by_villa, summary(null).by_villa);
  assert.match(s.how_to_read, /Still owed for Sa Punta, the villa open on screen/);
  assert.match(s.how_to_read, /say total, never add up/);
  // an id that is no villa: every villa, never a guess
  const z = summary('00000000-0000-4000-8000-0000000000ff');
  assert.equal(Math.round(z.total * 100), owed(null).total);
  assert.ok(!('villa' in z) && !('all_villas' in z));
});

test('2. a payment line is read as the sums read it (lib.js lineOf): what cannot be read is null, and says so', () => {
  assert.equal(typeof lib.lineOf, 'function', 'lib.js lineOf');
  assert.deepEqual(lib.lineOf({ id: 'vo4', label: 'x', amount: 'oops', received: 'not-a-date' }), { amount: null, received: null, due: null, odd: true });
  assert.deepEqual(lib.lineOf({ label: 'Late fee', amount: '12,5', due: 'soon', received: null }), { amount: null, received: null, due: null, odd: true });
  assert.deepEqual(lib.lineOf({ label: 'Late fee', amount: 1250, due: '2026-13-45', received: null }), { amount: 1250, received: null, due: null, odd: true });
  assert.deepEqual(lib.lineOf({ label: 'Balance', amount: 6650000, due: PLUS(-14), received: null }), { amount: 6650000, received: null, due: PLUS(-14), odd: false });
  assert.deepEqual(lib.lineOf({ label: 'Deposit', amount: 100000, received: PLUS(-2) + 'T10:00:00Z' }), { amount: 100000, received: PLUS(-2), due: null, odd: false });
  assert.deepEqual(lib.lineOf({ label: 'No amount yet', amount: null, due: null, received: null }), { amount: null, received: null, due: null, odd: false });
  // what a screen shows as received adds up to the stay's money received, for every stay (assistant/totals.js)
  for (const b of R.bookings) {
    const L = (b.payments || []).map(lib.lineOf), m = lib.stayMoney(b, R.guest_services);
    assert.equal(L.filter(l => l.received).reduce((n, l) => n + (l.amount || 0), 0), m.received, b.guest_name + ': received');
    assert.equal(L.filter(l => !l.received).reduce((n, l) => n + (l.amount || 0), 0), m.unpaid, b.guest_name + ': not received');
  }
});

// ---- the real site, on these records ----
let asked = null;
const app = await bootApp({ tab: 'money', house: 'all', tables: R, intake: body => { asked = body; return answer('Sa Punta still owes what Accounts shows.'); } });
after(() => app.close());
const card = () => app.$('.main section.card.owed');
const rowOf = re => [...card().querySelectorAll('.row')].find(r => re.test(r.querySelector('.t').textContent));
const villa = async label => { app.click(app.byText('.pill', new RegExp('^' + label + '$'))); await sleep(80); };
const nav = async name => { app.click(app.byText('.nav button', new RegExp('^' + name + '$'))); await sleep(80); };
// each test starts on Accounts, all villas, in English
const toAccounts = async () => { await nav('Accounts'); await villa('All villas'); return app.until(() => card() && card().querySelector('.owed-total'), 'the Still owed card'); };

test('2. Accounts > Still owed: a line that cannot be read shows what can be read and "check this line", never €NaN or "due no date"; the figures are the sums', async () => {
  await toAccounts();
  const text = card().textContent;
  assert.doesNotMatch(text, /NaN|undefined/);
  const volkov = rowOf(/^Mr Volkov$/);
  assert.match(volkov.textContent, /x · check this line/, 'the label, and that the line needs a look');
  assert.doesNotMatch(volkov.textContent, /due no date/, 'its "received" is written, only not a day: it is not a line with no date');
  const hend = rowOf(/^Henderson party$/);
  assert.match(hend.textContent, /Late fee · check this line/);
  assert.match(hend.textContent, /Balance €120\.400 · due \d+ \w+/, 'a line that can be read shows as before');
  assert.match(rowOf(/Ashcombe/).textContent, /Balance €66\.500 · due \d+ \w+ · overdue/);
  assert.equal(rowOf(/Ashcombe/).querySelector('.amt').className, 'amt bad', 'overdue as before');
  assert.notEqual(hend.querySelector('.amt').className, 'amt bad', 'a due day that is no day is never overdue');
  // the figures are those of the sums: every stay, biggest first, and the total
  const rows = [...card().querySelectorAll('.row')].map(r => [r.querySelector('.t').textContent.trim(), cents(r.querySelector('.amt').textContent)]);
  assert.deepEqual(rows, owed(null).stays.map(s => [s.booking.guest_name, s.owed]));
  assert.equal(cents(card().querySelector('.owed-total').textContent), owed(null).total);
  assert.equal(rows.find(r => r[0] === 'Mr Volkov')[1], 140000000 - 35000000, 'its unreadable amount counts 0 and it is not received');
  assert.equal(app.log.errors.length, 0, app.log.errors.join('\n'));
});

test('1. the chat with Sa Punta chosen: its "still owed" is the figure Accounts shows for Sa Punta, with each villa\'s, and the Worker hands it to the model', async () => {
  await toAccounts(); await villa('Sa Punta');
  const shown = cents(await app.until(() => card() && card().querySelector('.owed-total') && card().querySelector('.owed-total').textContent, 'Sa Punta\'s Still owed'));
  await nav('Chat');
  await app.send('What does Sa Punta still owe?');
  await app.until(() => asked, 'the request to the assistant');
  const so = asked.context.money_summary.still_owed;
  assert.equal(so.villa, 'Sa Punta');
  assert.equal(Math.round(so.total * 100), shown, 'the figure on Accounts for Sa Punta');
  assert.equal(Math.round(so.total * 100), owed(SA_PUNTA, app.db.bookings).total);
  assert.deepEqual(so.by_villa.map(v => [v.villa, Math.round(v.total * 100), v.stays_owing]), R.houses.map(h => { const o = owed(h.id, app.db.bookings); return [h.short_name, o.total, o.stays.length]; }));
  assert.equal(Math.round(so.all_villas.total * 100), owed(null, app.db.bookings).total);
  // the Worker (the old /ai/intake) puts it in what the model reads
  const { fakeNet, call, toolReply } = await import('./helpers/worker.mjs');
  const net = fakeNet({ model: () => toolReply({ kind: 'answer', reply: 'See Accounts.', summary: '', done: true, confidence: 1, fields: {}, field_sources: [], unresolved: [] }) });
  let sys;
  try {
    const r = await call('/ai/intake', asked);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const sent = net.model().find(c => c.body && c.body.tools && c.body.tools[0] && c.body.tools[0].name === 'file_record').body;
    sys = Array.isArray(sent.system) ? sent.system.map(b => b.text || '').join('\n') : String(sent.system);
  } finally { net.restore(); }
  const money = JSON.parse(sys.match(/^MONEY SUMMARY \(.*?\): (\{.*\})$/m)[1]);
  assert.deepEqual(money.still_owed, so, 'still_owed reaches the model as the app worked it out');
});

test('3. " · €X received" in the card is said in French and Spanish, and so is "check this line"', async () => {
  await toAccounts();
  const lang = async l => { app.win.localStorage.setItem('casa.lang', l); app.win.dispatchEvent(new app.win.Event('casa:lang')); await sleep(150); };
  try {
    for (const [l, got, check] of [['fr', /€350\.000 reçus/, /ligne à vérifier/], ['es', /€350\.000 recibidos/, /revisa esta línea/], ['en', /€350\.000 received/, /check this line/]]) {
      await lang(l);
      const row = rowOf(/^Mr Volkov$/);
      assert.match(row.textContent, got, l + ': ' + row.textContent);
      assert.match(row.textContent, check, l);
    }
  } finally { await lang('en'); }
});

// last: on the old site, opening this sheet threw and froze the app
test('2. that stay\'s sheet opens: the line shows what can be read, money received is the sum of the lines that are received', async () => {
  await toAccounts();
  app.click(rowOf(/^Mr Volkov$/));
  const sheet = await app.until(() => app.$$('.sheet').find(s => /Mr Volkov/.test(s.textContent) && /Payments/.test(s.textContent)), 'the sheet of Mr Volkov');
  const text = sheet.textContent.replace(/\s+/g, ' ');
  assert.doesNotMatch(text, /NaN|undefined/);
  assert.match(text, /€350\.000 \/ €1\.400\.000 received/, 'money received: the line received on a day, not the unreadable one');
  assert.match(text, /€1\.050\.000 still owed/, 'the same as Accounts');
  assert.match(text, /Received — · check this line/, 'its "received" is written but is no day');
  assert.equal(app.log.errors.length, 0, app.log.errors.join('\n'));
  // and the stay's Operations sheet
  app.click([...sheet.querySelectorAll('button')].find(b => /^Operations$/.test(b.textContent.trim())));
  const ops = await app.until(() => app.$$('.sheet').find(s => /Mr Volkov/.test(s.textContent) && /Payments · /.test(s.textContent)), 'the Operations sheet of Mr Volkov');
  const otext = ops.textContent.replace(/\s+/g, ' ');
  assert.doesNotMatch(otext, /NaN|undefined/);
  assert.match(otext, /Payments · €350\.000 \/ €1\.400\.000/);
  assert.match(otext, /Received — · check this line/);
  assert.match(otext, /€1\.050\.000 still owed/);
  assert.equal(app.log.errors.length, 0, app.log.errors.join('\n'));
  const close = [...ops.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Close' || /^Close$/.test(b.textContent.trim()));
  if (close) app.click(close);
  await sleep(80);
});
