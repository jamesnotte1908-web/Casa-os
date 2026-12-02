// Security deposits on screen (site/deposit-ui.js): the section on a stay, the card in Accounts, the lines on Today.
// The pieces are drawn here on their own, with the real site code, the real write path (db.update) and a stand-in
// database; tests/deposits.test.mjs proves the figures and the database step.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, sleep } from './helpers/app.mjs';
import { site } from './helpers/site.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const NO = { deposit_received_on: null, deposit_received_cents: null, deposit_method: null, deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deposit_kept_note: null };
const stay = (id, guest, a, d, deposit, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: plus(a), departure: plus(d), rent_cents: 9600000, commission_bps: null, commission_cents: 0, deposit_cents: deposit, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }, NO, more || {});
const app = await bootApp({ tab: 'today', tables: { bookings: [
  stay('due', 'Petrov family', 3, 31, 5000000),
  stay('left', 'Rossi family', -21, -7, 2500000, { deposit_received_on: plus(-23), deposit_received_cents: 2500000, deposit_method: 'transfer' }),
  stay('in', 'Al-Rashid family', -9, 5, 3000000, { deposit_received_on: plus(-11), deposit_received_cents: 3000000, deposit_method: 'card_hold' }),
  stay('plain', 'Parker', 40, 47, 0),
  stay('friend', 'Tom and Kate', 16, 20, 0, { friend: true, rent_cents: 0 }),
  stay('far', 'Sheikha Al-Thani', 230, 258, 7500000)
] } });
after(() => app.close());

const { DepositSection, DepositsCard, DepositAlerts } = await site('deposit-ui.js');
const { html } = await site('h.js');
const { render } = await import('preact');
const host = app.doc.createElement('div'); app.doc.body.appendChild(host);
const toasts = [], opened = [];
const S = more => Object.assign({ bookings: app.db.bookings, houses: app.db.houses, canWrite: true, activeHouse: 'all' }, more || {});
const row = id => app.db.bookings.find(b => b.id === id);
const section = (id, more) => { render(null, host); render(html`<${DepositSection} S=${S(more)} b=${row(id)} toast=${m => toasts.push(m)} />`, host); };
const txt = () => (host.textContent || '').replace(/\s+/g, ' ').trim();
const btn = re => [...host.querySelectorAll('button')].find(b => re.test((b.textContent || '').trim()));
const type = (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); };
const field = label => { const f = [...host.querySelectorAll('.field')].find(x => x.querySelector('.label').textContent.trim() === label); return f && f.querySelector('input'); };
const writes = () => app.log.writes.filter(w => w.table === 'bookings').length;
const lastToast = () => toasts[toasts.length - 1];

test('in the app: Today says what needs doing, Accounts says what he is holding', async () => {
  const main = () => (app.$('.main').textContent || '').replace(/\s+/g, ' ');
  await app.until(() => /Security deposits/.test(main()), 'the deposit lines on Today');
  assert.match(main(), /Give back €25\.000 · Rossi family, Blau · they left 7 days ago/);
  assert.match(main(), /€50\.000 not received · Petrov family, Blau · they arrive in 3 days/);
  app.click(app.byText('.nav button', /^Accounts$/));
  await app.until(() => /You are holding/.test(main()), 'the deposit card in Accounts');
  assert.match(main(), /You are holding\s*€55\.000/, 'Rossi 25,000 and Al-Rashid 30,000');
  assert.match(main(), /Not received yet\s*€50\.000/);
  // not rent: the figures of the month do not know about it
  assert.ok(!/55\.000/.test(app.$('.main .card').textContent), 'the deposits are not in the first card, where income and net are');
  app.click(app.byText('.nav button', /^Today$/));
  await app.until(() => /Give back €25\.000/.test(main()), 'Today again');
});

test('a deposit that has not arrived: one tap opens the question, Save writes the day, the amount and how', async () => {
  section('due');
  assert.match(txt(), /Security deposit\s*Not received yet\s*Agreed\s*€50\.000/);
  const before = writes();
  app.click(btn(/^It has arrived$/)); await sleep(20);
  assert.equal(field('Amount').value, '50000', 'the amount agreed is offered');
  assert.equal(writes(), before, 'opening the question writes nothing');
  app.click(btn(/^Hold on a card$/)); await sleep(20);
  assert.match(txt(), /No money has moved/);
  app.click(btn(/^Transfer$/)); await sleep(20);
  const save = btn(/^Save: it has arrived$/);
  app.click(save); app.click(save);                              // a second tap while the first is under way
  await app.until(() => row('due').deposit_received_on, 'the deposit to be saved');
  await sleep(60);
  assert.equal(writes(), before + 1, 'saved once');
  assert.deepEqual([row('due').deposit_received_on, row('due').deposit_received_cents, row('due').deposit_method, row('due').deposit_cents, row('due').rent_cents], [T, 5000000, 'transfer', 5000000, 9600000], 'the rent is not touched');
  assert.equal(lastToast(), 'Security deposit marked as received', 'said after the write');
  section('due');
  assert.match(txt(), /You are holding it.*Received .* · Transfer\s*€50\.000/);
});

test('giving it back: what is kept needs a reason, cannot be more than arrived, and the rest goes back', async () => {
  section('left');
  assert.match(txt(), /The guests left 7 days ago\. Give it back, or say what you keep\./);
  const before = writes();
  app.click(btn(/^Give it back$/)); await sleep(20);
  assert.match(txt(), /€25\.000 goes back to the guest/);
  type(field('You keep'), '1200'); await sleep(20);
  assert.match(txt(), /€23\.800 goes back to the guest · you keep €1\.200/, 'worked out by the app');
  app.click(btn(/^Save: it is settled$/)); await sleep(40);
  assert.equal(lastToast(), 'Say in a few words why something was kept.');
  type(field('You keep'), '30000'); await sleep(20);
  assert.match(txt(), /You cannot keep more than the deposit that arrived\./);
  app.click(btn(/^Save: it is settled$/)); await sleep(40);
  assert.equal(lastToast(), 'You cannot keep more than the deposit that arrived.');
  type(field('You keep'), 'a lot'); await sleep(20);
  app.click(btn(/^Save: it is settled$/)); await sleep(40);
  assert.equal(lastToast(), 'Type the amount as a plain number, like 25000');
  assert.equal(writes(), before, 'none of these wrote anything');
  type(field('You keep'), '1.200'); await sleep(20);
  type(field('Why you keep it'), 'Broken glass table'); await sleep(20);
  app.click(btn(/^Save: it is settled$/));
  await app.until(() => row('left').deposit_returned_on, 'the settlement to be saved');
  assert.deepEqual([row('left').deposit_returned_on, row('left').deposit_returned_cents, row('left').deposit_kept_cents, row('left').deposit_kept_note], [T, 2380000, 120000, 'Broken glass table']);
  section('left');
  assert.match(txt(), /Given back in part.*Given back .*€23\.800\s*Kept: Broken glass table\s*€1\.200/);
  // a slip of the thumb can be taken back, after a question
  app.click(btn(/^This is not right, change it$/)); await sleep(20);
  assert.equal(row('left').deposit_returned_on, T, 'the question first');
  app.click(btn(/^Yes, take it back$/));
  await app.until(() => row('left').deposit_returned_on === null, 'held again');
  assert.deepEqual([row('left').deposit_returned_cents, row('left').deposit_kept_cents, row('left').deposit_kept_note, row('left').deposit_received_cents], [null, 0, null, 2500000]);
});

test('a stay with no deposit agreed: one that arrives becomes the deposit; friends and people who may only look see no buttons', async () => {
  section('plain');
  assert.match(txt(), /None agreed for this stay\./);
  app.click(btn(/^A deposit arrived$/)); await sleep(20);
  app.click(btn(/^Save: it has arrived$/)); await sleep(40);
  assert.equal(lastToast(), 'The amount is missing.');
  type(field('Amount'), '10000'); await sleep(20);
  app.click(btn(/^Cash$/)); await sleep(20);
  app.click(btn(/^Save: it has arrived$/));
  await app.until(() => row('plain').deposit_received_on, 'saved');
  assert.deepEqual([row('plain').deposit_cents, row('plain').deposit_received_cents, row('plain').deposit_method], [1000000, 1000000, 'cash']);
  section('friend');
  assert.equal(txt(), '', 'friends and family without a deposit: nothing is shown');
  section('in', { canWrite: false });
  assert.match(txt(), /You are holding it.*Hold on a card\s*€30\.000/);
  assert.equal(host.querySelectorAll('button').length, 0, 'someone who may only look gets no buttons');
});

test('before the database step has run, nothing about deposits is shown anywhere', () => {
  const old = app.db.bookings.map(b => { const c = Object.assign({}, b); for (const k of Object.keys(NO)) delete c[k]; return c; });
  render(null, host);
  render(html`<div><${DepositSection} S=${S({ bookings: old })} b=${old[0]} toast=${() => {}} /><${DepositsCard} S=${S({ bookings: old })} open=${() => {}} /><${DepositAlerts} S=${S({ bookings: old })} open=${() => {}} /></div>`, host);
  assert.equal(txt(), '');
});

test('Accounts: what he is holding and what has not arrived; Today: only what needs doing', async () => {
  render(null, host);
  render(html`<${DepositsCard} S=${S()} open=${x => opened.push(x)} />`, host);
  // held: Petrov 50,000 (marked above), Rossi 25,000 (they left), Al-Rashid 30,000 (in the villa), Parker 10,000
  assert.match(txt(), /Security deposits\s*You are holding\s*€115\.000/);
  assert.match(txt(), /Rossi family.*left on .* · to give back\s*€25\.000/);
  assert.match(txt(), /This money belongs to your guests\. It is not in your income or your net\./);
  assert.ok(!/Sheikha/.test(txt()), 'a stay next summer is not chased yet');
  app.click(host.querySelector('.deprow'));
  assert.equal(opened[0].kind, 'booking');
  // take Petrov's back to "not received": it shows under "Not received yet"
  section('due'); app.click(btn(/^It did not arrive after all$/)); await sleep(20); app.click(btn(/^Yes, take it back$/));
  await app.until(() => row('due').deposit_received_on === null, 'not received again');
  render(null, host);
  render(html`<div><${DepositsCard} S=${S()} open=${() => {}} /><${DepositAlerts} S=${S()} open=${() => {}} /></div>`, host);
  assert.match(txt(), /You are holding\s*€65\.000/);
  assert.match(txt(), /Not received yet\s*€50\.000\s*Petrov family.*arrives on /);
  assert.match(txt(), /Give back €25\.000 · Rossi family, Blau · they left 7 days ago/);
  assert.match(txt(), /€50\.000 not received · Petrov family, Blau · they arrive in 3 days/);
  // another villa chosen at the top: nothing of this villa
  render(null, host);
  render(html`<div><${DepositsCard} S=${S({ activeHouse: 'some-other-villa' })} open=${() => {}} /><${DepositAlerts} S=${S({ activeHouse: 'some-other-villa' })} open=${() => {}} /></div>`, host);
  assert.equal(txt(), '');
});

test('in the app: the section is on the stay\'s sheet in Operations and on the one opened from the Calendar, and writes from there', async () => {
  render(null, host);
  const sheet = () => app.$$('.scrim .sheet').pop();
  const inSheet = re => [...sheet().querySelectorAll('button')].find(b => re.test((b.textContent || '').trim()));
  const closeAll = async () => { while (sheet()) { app.click([...sheet().querySelectorAll('.sheet-head button')].pop()); await sleep(40); } };
  // Operations
  app.click(app.byText('.nav button', /^Operations$/));
  app.click(await app.until(() => app.byText('.main .chip', /^Everything ahead$/), 'the range'));
  const card = await app.until(() => app.$$('.ops-grid > section').find(s => /Sheikha Al-Thani/.test(s.textContent)), 'the stay in Operations');
  app.click([...card.querySelectorAll('button')].find(b => /^Open stay$/.test(b.textContent.trim())));
  await app.until(() => sheet() && sheet().querySelector('.card.deposit'), 'the deposit section on the sheet');
  const sec = () => sheet().querySelector('.card.deposit');
  assert.match(sec().textContent, /Not received yet\s*Agreed\s*€75\.000/);
  assert.equal([...sheet().querySelectorAll('.kpi')].filter(k => /^Security deposit/.test(k.textContent)).length, 0, 'the old one-line "Security deposit" in the Money card has given way to the section');
  const before = app.log.writes.filter(w => w.table === 'bookings').length;
  app.click(inSheet(/^It has arrived$/)); await sleep(30);
  app.click(inSheet(/^Save: it has arrived$/));
  await app.until(() => row('far').deposit_received_on === T, 'the deposit saved from the sheet');
  assert.equal(app.log.writes.filter(w => w.table === 'bookings').length, before + 1);
  await app.until(() => /You are holding it/.test(sec().textContent), 'the sheet shows it at once');
  await closeAll();
  // the sheet opened from Accounts' deposit card (the same one the Calendar opens)
  app.click(app.byText('.nav button', /^Accounts$/));
  const line = await app.until(() => app.$$('.card.deposits .deprow').find(r => /Sheikha Al-Thani/.test(r.textContent)), 'the stay among the deposits held');
  app.click(line);
  await app.until(() => sheet() && sheet().querySelector('.card.deposit'), 'the stay\'s sheet with its deposit section');
  assert.match(sheet().querySelector('.card.deposit').textContent, /You are holding it.*€75\.000/);
  assert.ok(!/Security deposit: /.test(sheet().textContent), 'the old line has given way here too');
  await closeAll();
});
