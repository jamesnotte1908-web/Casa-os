// Follow-ups to James's agency decision (5 December 2026: an agency or a platform collects the guest's money and pays him
// the rent less its commission, so the commission is owed by nobody; a stay's Still owed is rent - commission + extras -
// received, never below zero, site/assistant/totals.js stayMoney). Three places still worked from the rent alone:
//   1. the old assistant's over-payment warning on a payment card (pay10) compared the money received with rent less
//      commission and left the extras out: the Hendersons (200,000 through an agency at 20%, the 160,000 payout received,
//      a 3,000 chef unpaid) paying the chef were told "more than the 160,000 € left after the agency's commission", and so
//      were the Al-Rashids paying exactly the 71,100 they still owe. The card now compares the payment with what the
//      stay still has to bring him by stayMoney (its balance before this payment, extras counted). It only warns: the
//      amount is never changed. A stay that left is offered for money said in the chat by the same balance, so the
//      chef paid after the Hendersons left still finds their stay.
//   2. "+ Payment" (Operations) and "Add a payment line" (the sheet opened from the Calendar) offered the rent less the
//      lines planned: on an agency stay that is the agency's commission. They now offer rent - commission - lines (never
//      below 0, empty at 0); a direct stay is offered what it was.
//   3. the old assistant's prompt says what "the balance" or "the rest" is: the stay's open line, or its owed; never the
//      rent less what was paid, which on an agency stay is the commission.
// Each test failed before the change.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.js';
import { ENV, USER, toolReply, intakeBody } from './helpers/worker.mjs';
import { bootApp, WS, HOUSE, sleep } from './helpers/app.mjs';
import * as payments from '../site/assistant/payments.js';
const lineOffer = b => payments.lineOffer(b);

// ---------- the Worker (the old /ai/intake), with only the model played ----------
const SB = ENV.SUPABASE_URL;
const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } });
async function viaWorker(body, model) {
  const prev = globalThis.fetch; const pending = []; const system = [];
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === SB + '/auth/v1/user') return J(USER);
    if (url.startsWith(SB + '/rest/v1/')) { const t = url.slice((SB + '/rest/v1/').length).split('?')[0]; if (t.startsWith('rpc/')) return J({ code: 'PGRST202', message: 'no such function' }, 404); if (t === 'members') return J([{ role: 'owner' }]); return J(init && init.method && init.method !== 'GET' ? [{ id: 'x' }] : []); }
    if (url.startsWith('https://api.anthropic.com/')) {
      const b = JSON.parse(init.body); const name = b.tools && b.tools[0] && b.tools[0].name;
      if (name === 'file_record') system.push(Array.isArray(b.system) ? b.system.map(x => x.text || '').join('\n') : String(b.system));
      return J(toolReply(name === 'file_record' ? model(b) : { candidates: [], digest: '', open_threads: [] }));
    }
    return prev(input, init);
  };
  try {
    const req = new Request('https://worker.test/ai/intake', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://casa.test', Authorization: 'Bearer tok' }, body: JSON.stringify(body) });
    const res = await worker.fetch(req, ENV, { waitUntil: p => pending.push(Promise.resolve(p).catch(() => {})) });
    await Promise.all(pending);
    return { status: res.status, json: await res.json(), system };
  } finally { globalThis.fetch = prev; }
}
const HOUSES = [{ id: 'h-blau', name: 'Can Blau', short: 'Blau' }, { id: 'h-roca', name: 'Can Roca', short: 'Roca' }, { id: 'h-sol', name: 'Villa Sol', short: 'Sol' }];
// a stay as the site sends it (site/chat.js moneyOf): rent, commission and extras in euros, the lines in euros
const wS = (id, guest, house, arrival, departure, more) => Object.assign({ id, status: 'confirmed', guest, house, villa: house, arrival, departure, check_in: '16:00', check_out: '10:00', friend: false, ops_status: 'confirmed', source: 'direct' }, more || {});
const rec = (kind, fields) => ({ kind, reply: '', summary: '', done: true, confidence: 0.9, fields, field_sources: [], unresolved: [] });
const pay = f => rec('record_payment', Object.assign({ date: '2026-12-01', method: 'transfer' }, f));
async function said(text, model, o) {
  o = o || {};
  const body = intakeBody('', { messages: [{ role: 'user', text }] });
  Object.assign(body.context, { today: '2026-12-03', houses: HOUSES, bookings: o.bookings || [] }, o.left ? { left_stays: o.left } : {});
  const r = await viaWorker(body, () => model);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return Object.assign(r.json, { system: r.system });
}
const warned = r => (r.proposal.unresolved || []).filter(u => /more than/.test(u));

// The Hendersons: 200,000 through an agency at 20% (40,000 kept by the agency), its payout of 160,000 received, a chef
// of 3,000 charged to them and not paid yet. Their sheet says "€3.000 still to come".
const henderson = more => wS('b-hend', 'Henderson family', 'Roca', '2026-11-28', '2026-12-12', Object.assign({ status: 'in_stay', source: 'agency', rent: 200000, commission: 40000, extras: 3000,
  payments: [{ id: 'p-out', label: 'Payout', amount: 160000, due: '2026-11-20', received: '2026-11-20' }] }, more || {}));
// The Al-Rashids: 196,000 through an agency at 20% (39,200), 12,300 of extras, the first half (98,000) received: 71,100
// should still reach him.
const alRashid = wS('b-rash', 'Al-Rashid family', 'Sol', '2027-07-03', '2027-07-17', { source: 'agency', rent: 196000, commission: 39200, extras: 12300,
  payments: [{ id: 'p-r1', label: 'First half', amount: 98000, due: '2026-11-01', received: '2026-11-02' }, { id: 'p-r2', label: 'Second half', amount: 98000, due: '2027-06-01', received: null }] });

test('1: the chef paid after the agency\'s payout is no over-payment; more than the stay still has to bring is, with its figure', async () => {
  const chef = await said('The Hendersons paid the 3,000 for the chef', pay({ booking_id: 'b-hend', guest_name: 'Henderson', amount: 3000, payment_label: 'Extra' }), { bookings: [henderson()] });
  assert.deepEqual([chef.proposal.kind, chef.proposal.fields.booking_id, chef.proposal.fields.amount], ['record_payment', 'b-hend', 3000]);
  assert.deepEqual(warned(chef), [], 'what their sheet calls "still to come" is not more than the stay brings: ' + JSON.stringify(chef.proposal.unresolved));
  // 5,000 is 2,000 more than the stay still has to bring: said with the right figures, the amount kept as he said it
  const over = await said('The Hendersons paid 5,000 for the chef', pay({ booking_id: 'b-hend', guest_name: 'Henderson', amount: 5000, payment_label: 'Extra' }), { bookings: [henderson()] });
  assert.equal(over.proposal.fields.amount, 5000, 'a warning never changes the amount');
  assert.equal(over.proposal.done, true, 'a warning only');
  assert.deepEqual(warned(over), ['Money received on this stay would come to 165,000 €, more than the 163,000 € that should reach you: the rent less the agency’s commission of 40,000 €, plus 3,000 € of extras. Check the amount.']);
});

test('1: the Al-Rashids paying exactly what they still owe get no warning; a cent more does', async () => {
  const exact = await said('The Al-Rashids paid 71,100', pay({ booking_id: 'b-rash', guest_name: 'Al-Rashid', amount: 71100, payment_label: 'Balance' }), { bookings: [alRashid] });
  assert.deepEqual([exact.proposal.fields.booking_id, exact.proposal.fields.amount], ['b-rash', 71100]);
  assert.deepEqual(warned(exact), [], JSON.stringify(exact.proposal.unresolved));
  const more = await said('The Al-Rashids paid 71,100.50', pay({ booking_id: 'b-rash', guest_name: 'Al-Rashid', amount: 71100.5, payment_label: 'Balance' }), { bookings: [alRashid] });
  assert.equal(warned(more).length, 1, JSON.stringify(more.proposal.unresolved));
  assert.match(warned(more)[0], /would come to 169,100\.5 €, more than the 169,100 € that should reach you/);
});

test('1: a direct stay is measured the same way: rent + extras - received', async () => {
  // the Smiths: 96,000 direct, all of it received, a boat day of 2,000 charged and not paid
  const smith = wS('b-smith', 'Smith family', 'Blau', '2026-11-25', '2026-12-09', { status: 'in_stay', rent: 96000, extras: 2000,
    payments: [{ id: 'p-s1', label: 'Deposit', amount: 48000, due: '2026-10-01', received: '2026-10-01' }, { id: 'p-s2', label: 'Balance', amount: 48000, due: '2026-11-20', received: '2026-11-20' }] });
  const boat = await said('The Smiths paid the 2,000 for the boat', pay({ booking_id: 'b-smith', guest_name: 'Smith', amount: 2000, payment_label: 'Extra' }), { bookings: [smith] });
  assert.deepEqual(warned(boat), [], JSON.stringify(boat.proposal.unresolved));
  const over = await said('The Smiths paid 2,500 for the boat', pay({ booking_id: 'b-smith', guest_name: 'Smith', amount: 2500, payment_label: 'Extra' }), { bookings: [smith] });
  assert.deepEqual(warned(over), ['Money received on this stay would come to 98,500 €, more than the 98,000 € it brings: the rent of 96,000 € plus 2,000 € of extras. Check the amount.']);
  // without extras the words are the ones it always had
  const plain = wS('b-dup', 'Dupont family', 'Sol', '2027-07-10', '2027-07-24', { rent: 80000, commission: 16000, source: 'agency' });
  const gross = await said('The Duponts paid 80,000', pay({ booking_id: 'b-dup', guest_name: 'Dupont', amount: 80000, payment_label: 'Balance' }), { bookings: [plain] });
  assert.deepEqual(warned(gross), ['Money received on this stay would come to 80,000 €, more than the 64,000 € left after the agency’s commission of 16,000 €. Check the amount: an agency pays out the rent less its commission.']);
});

test('1: French and Spanish say the same', async () => {
  const lang = async (language, text) => {
    const body = intakeBody('', { messages: [{ role: 'user', text }] });
    Object.assign(body.context, { today: '2026-12-03', language, houses: HOUSES, bookings: [henderson()] });
    const r = await viaWorker(body, () => pay({ booking_id: 'b-hend', guest_name: 'Henderson', amount: 5000, payment_label: 'Extra' }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return (r.json.proposal.unresolved || []).map(s => s.replace(/[\u202f\u00a0]/g, ' '));
  };
  assert.deepEqual(await lang('French', 'Les Henderson ont payé 5 000 pour le chef'), ['L’argent reçu sur ce séjour ferait 165 000 €, plus que les 163 000 € qui doivent vous revenir : le loyer moins la commission de l’agence de 40 000 €, plus 3 000 € d’extras. Vérifiez le montant.']);
  assert.deepEqual(await lang('Spanish', 'Los Henderson pagaron 5.000 por el chef'), ['El dinero recibido en esta estancia sumaría 165.000 €, más que los 163.000 € que deben llegarte: el alquiler menos la comisión de la agencia de 40.000 €, más 3000 € de extras. Revisa el importe.']);
});

test('1: a stay that left is offered for money said in the chat while it still has something to bring, extras counted', async () => {
  // the Hendersons left on 1 December; the chef is paid two days later
  const gone = henderson({ status: 'completed', arrival: '2026-11-17', departure: '2026-12-01' });
  const r = await said('The Hendersons paid the 3,000 for the chef', pay({ booking_id: 'b-hend', guest_name: 'Henderson', amount: 3000, payment_label: 'Extra' }), { bookings: [], left: [gone] });
  assert.deepEqual([r.proposal.kind, r.proposal.fields.booking_id, (r.proposal.question && r.proposal.question.field) || null], ['record_payment', 'b-hend', null], JSON.stringify(r.proposal));
  assert.deepEqual(warned(r), []);
  // paid in full (the chef too): not offered, as before
  const done = henderson({ status: 'completed', arrival: '2026-11-17', departure: '2026-12-01', payments: [{ id: 'p-out', label: 'Payout', amount: 160000, due: '2026-11-20', received: '2026-11-20' }, { id: 'p-chef', label: 'Extra', amount: 3000, due: '2026-12-02', received: '2026-12-02' }] });
  const again = await said('The Hendersons paid 3,000', pay({ booking_id: 'b-hend', guest_name: 'Henderson', amount: 3000, payment_label: 'Extra' }), { bookings: [], left: [done] });
  assert.notEqual(again.proposal.fields.booking_id, 'b-hend', JSON.stringify(again.proposal));
});

test('3: the old assistant is told what "the balance" and "the rest" are, never the rent less what was paid', async () => {
  const r = await said('The agency paid the rest', rec('answer', {}), { bookings: [henderson()] });
  const sys = r.system[0];
  assert.match(sys, /"the balance" or "the rest"/);
  assert.match(sys, /the stay's open payment line .*or its owed when it has no open line/);
  // a Deposit and a Balance both open: "the balance" is the line called Balance, never the owed of both; none called so: ask
  assert.match(sys, /the one called Balance .*else the only open line/);
  assert.match(sys, /When several lines are open and none is called so, ask which/);
  assert.match(sys, /Never the rent less what was paid: on an agency stay that is the agency's commission, which nobody owes/);
});

// ---------- the amount a new payment line is offered ----------
test('2: lineOffer: rent - the agency\'s commission - the lines already on the stay, never below 0; a direct stay as before', () => {
  assert.equal(lineOffer({ rent_cents: 20000000, commission_cents: 4000000, payments: [] }), 16000000);
  assert.equal(lineOffer({ rent_cents: 20000000, commission_cents: 4000000, payments: [{ id: 'a', amount: 4800000, received: null }] }), 11200000);
  assert.equal(lineOffer({ rent_cents: 20000000, commission_cents: 4000000, payments: [{ id: 'a', amount: 16000000, received: '2026-11-20' }] }), 0, 'the payout covers what the agency pays him');
  assert.equal(lineOffer({ rent_cents: 20000000, commission_cents: 4000000, payments: [{ id: 'a', amount: 6000000, received: '2026-11-20' }, { id: 'b', amount: 14000000, received: null }] }), 0, 'a plan of the full rent: nothing more, never below 0');
  assert.equal(lineOffer({ rent_cents: 1050050, commission_cents: 0, payments: [] }), 1050050);
  assert.equal(lineOffer({ rent_cents: 840000, payments: [{ id: 'a', amount: 252000 }] }), 588000);
  assert.equal(lineOffer({ rent_cents: 0, friend: true, payments: [] }), 0);
  assert.equal(lineOffer(null), 0);
});

const plusDays = n => { const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const NEXT = (() => { const T = plusDays(0); const [y, m] = T.split('-').map(Number); return (m === 12 ? y + 1 : y) + '-' + String(m === 12 ? 1 : m + 1).padStart(2, '0') + '-01'; })();
const day = n => { const d = new Date(NEXT + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n - 1); return d.toISOString().slice(0, 10); };
const stay = (id, guest, arrival, departure, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, guest_count: 6, status: 'confirmed', friend: false, agency_id: null, arrival, departure,
  rent_cents: 800000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], notes: null, deleted_at: null, source: 'manual', source_channel: 'direct', check_in_time: '15:00', check_out_time: '11:00', ops_status: null, guest_id: null }, more || {});
const app = await bootApp({ tab: 'ops', tables: { agencies: [{ id: 'ag1', workspace_id: WS, name: 'Ibiza Prestige Rentals', commission_bps: 2000 }], bookings: [
  stay('b-ag', 'Henderson family', day(12), day(26), { agency_id: 'ag1', source_channel: 'agency', rent_cents: 20000000, commission_bps: 2000, commission_cents: 4000000 }),
  stay('b-ag2', 'Weber family', day(3), day(10), { agency_id: 'ag1', source_channel: 'agency', rent_cents: 8000000, commission_bps: 2000, commission_cents: 1600000, payments: [{ id: 'w1', label: 'Deposit', due: day(1), amount: 2400000, received: null }] }),
  stay('b-dir', 'Laurent family', day(14), day(21), { rent_cents: 1050050 }),
  // the agency's payout of the rent less its 20% already received: nothing is left for a new line to offer
  stay('b-ag3', 'Moreau family', day(24), day(28), { agency_id: 'ag1', source_channel: 'agency', rent_cents: 12000000, commission_bps: 2000, commission_cents: 2400000, payments: [{ id: 'm1', label: 'Payout', due: day(1), amount: 9600000, received: plusDays(-1) }] })] } });
after(() => app.close());
const sheets = () => app.$$('.scrim .sheet');
const sheet = () => sheets().pop();
const title = () => { const s = sheet(); return s ? s.querySelector('.sheet-head h2').textContent.trim() : null; };
const button = (re, scope) => [...(scope || sheet() || app.doc).querySelectorAll('button')].find(b => re.test((b.textContent || '').trim()));
const field = label => { const f = [...sheet().querySelectorAll('.field')].filter(x => { const l = x.querySelector('.label'); return l && l.textContent.trim() === label; }).pop(); return f ? f.querySelector('input, select, textarea') : null; };
const closeAll = async () => { while (sheet()) { app.click(button(/^Close$/, sheet().querySelector('.sheet-head'))); await sleep(40); } };

test('2: Operations, "+ Payment" on an agency stay offers the rent less the commission and the lines planned, not the commission', async () => {
  const offered = async guest => {
    app.click(await app.until(() => app.byText('.main .chip', /^Everything ahead$/), 'Everything ahead')); await sleep(40);
    const c = await app.until(() => app.$$('.ops-grid > section').find(s => (s.textContent || '').includes(guest)), guest + ' in Operations');
    app.click(button(/^Open stay$/, c)); await app.until(() => title() === guest, 'the sheet of ' + guest); await sleep(40);
    const money = [...sheets()[0].querySelectorAll('section.card')].find(s => /^Money/.test(s.querySelector('h3').textContent.trim()));
    app.click(button(/^\+ Payment$/, money)); await app.until(() => /^Payment/.test(title() || ''), 'the new line'); await sleep(40);
    const v = field('Amount').value; await closeAll(); return v;
  };
  assert.equal(await offered('Henderson family'), '160000', '200,000 less the 40,000 the agency keeps');
  assert.equal(await offered('Weber family'), '40000', '80,000 less 16,000 commission less the 24,000 deposit planned');
  assert.equal(await offered('Laurent family'), '10500.5', 'a direct stay: what no line covers yet, as before');
  assert.equal(await offered('Moreau family'), '', 'the payout received covers what the agency pays him: nothing offered, not its 24,000 commission');
  assert.equal(app.log.writes.filter(w => w.table === 'bookings').length, 0, 'nothing written');
});

test('2: the sheet opened from the Calendar, "Add a payment line" offers the same', async () => {
  app.click(app.byText('.nav button', /^Calendar$/)); await sleep(80);
  await app.until(() => app.$('button[aria-label="Next month"]'), 'the calendar');
  app.click(app.$('button[aria-label="Next month"]')); await sleep(80);
  const offered = async guest => {
    app.click((await app.until(() => [...app.$$('.main .row')].find(r => r.textContent.includes(guest)), guest)).querySelector('.grow'));
    await app.until(() => title() === guest, 'the sheet of ' + guest);
    const payments = () => [...sheet().querySelectorAll('section.card')].find(s => /^Payments/.test(s.textContent.trim()));
    app.click(await app.until(() => button(/^Add a payment line$/, payments()), 'Add a payment line'));
    const box = () => { const f = [...payments().querySelectorAll('.field')].find(x => x.querySelector('.label').textContent.trim() === 'Amount'); return f ? f.querySelector('input') : null; };
    await app.until(() => box(), 'the new line');
    const v = box().value; await closeAll(); return v;
  };
  assert.equal(await offered('Henderson family'), '160000');
  assert.equal(await offered('Weber family'), '40000');
  assert.equal(await offered('Laurent family'), '10500.5');
  assert.equal(await offered('Moreau family'), '');
  assert.equal(app.log.writes.filter(w => w.table === 'bookings').length, 0, 'nothing written');
});
