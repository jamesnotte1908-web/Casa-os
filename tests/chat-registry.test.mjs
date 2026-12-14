// Phase 4: every feature is reachable by chat through the one registry.
// Each action of each tool is walked end to end: the (scripted) model looks records up and proposes, the Worker's guards
// build a card, the database stores it, Confirm writes the record, a second Confirm writes nothing, Undo takes it back.
// The last test fails when the registry holds an action this file did not walk.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults, idsIn } from './stack/fake-anthropic.mjs';
import { TOOLS, MESSAGE_TOOL, EXPORT_TOOL } from '../site/assistant/registry.js';

let t, f;
const walked = new Set();
before(async () => { t = await chatStack({ name: 'registry' }); f = t.f; });
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const one = async (sql, params) => (await t.stack.sql(sql, params || [])).rows[0];
const first = texts => idsIn(texts[texts.length - 1])[0];
const rec = (tool, action, target, fields, summary) => use(tool, { action, target_id: target || '', set: set(fields || {}), summary: summary || tool + ' ' + action });

// One owner message. stages: functions that get the tool results so far and return the model's tool calls for that round.
async function turn(words, stages, c) {
  const texts = [];
  const steps = stages.map((stage, i) => body => { if (i > 0) texts.push(...lastResults(body).map(r => String(r.content))); return calls([].concat(stage(texts))); });
  steps.push(body => { texts.push(...lastResults(body).map(r => String(r.content))); return text('Here is the card.'); });
  const r = await t.say(words, steps, c);
  r.texts = texts;
  return r;
}
// One action, end to end.
async function walk(key, words, stages, check, o) {
  o = o || {};
  const [tool, action] = key.split('.');
  const r = await turn(words, stages, o.c);
  assert.equal(r.proposals.length, 1, key + ' made no card: ' + r.texts[r.texts.length - 1]);
  const p = r.proposals[0];
  assert.deepEqual([p.tool, p.action, p.status], [tool, action, 'pending'], key);
  assert.ok(p.card.title && p.card.confirm && p.card.rows.length && p.summary, key + ': a card has a title, a button, rows and a summary');
  assert.ok(p.card.rows.every(x => x.label && x.type && 'old' in x && 'new' in x), key + ': every row has a label and both values');
  if (check.before) await check.before(p);
  const c1 = await t.confirm(p.id);
  assert.ok(c1.ok, key + ' confirm: ' + JSON.stringify(c1));
  await check.applied(c1, p);
  const again = await t.confirm(p.id);
  assert.deepEqual([again.ok, again.repeat], [true, true], key + ': a second tap changes nothing');
  await check.applied(c1, p);
  if (o.undo !== false) {
    const u = await t.stack.rpc(f.owner.token, 'undo_proposal', { p_id: p.id });
    assert.ok(u.ok, key + ' undo: ' + JSON.stringify(u));
    await check.undone(c1, p);
  }
  walked.add(key);
  return { r, p, c: c1 };
}

test('stays: create, update, cancel, delete', async () => {
  const count = async () => (await one("select count(*)::int n from bookings where guest_name = 'Parker' and deleted_at is null")).n;
  await walk('propose_stay.create', 'Booking for the Parkers in Villa Sol, 1 to 8 August, 9000, confirmed, via White Angel',
    [() => rec('propose_stay', 'create', '', { villa: f.villa.sol, guest: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: '9000', status: 'confirmed', agency: f.agency.angel })],
    { before: async () => assert.equal(await count(), 0, 'nothing exists before Confirm'),
      applied: async c => { const b = await one('select house_id, guest_name, arrival::text, departure::text, rent_cents::int rent, status, agency_id, commission_bps::int bps from bookings where id = $1', [c.result.id]);
        assert.deepEqual(b, { house_id: f.villa.sol, guest_name: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', rent: 900000, status: 'confirmed', agency_id: f.agency.angel, bps: 1500 }); assert.equal(await count(), 1); },
      undone: async () => assert.equal(await count(), 0) });

  const rent = async () => (await one('select rent_cents::int r, departure::text d from bookings where id = $1', [f.stay.ricci]));
  await walk('propose_stay.update', 'The Ricci booking is now 12500 and they leave on the 22nd',
    [() => use('find_stays', { query: 'Ricci' }), x => rec('propose_stay', 'update', first(x), { rent: '12500', departure: '2027-07-22' })],
    { applied: async () => assert.deepEqual(await rent(), { r: 1250000, d: '2027-07-22' }), undone: async () => assert.deepEqual(await rent(), { r: 1200000, d: '2027-07-21' }) });

  const status = async () => (await one('select status, deleted_at from bookings where id = $1', [f.stay.smithB]));
  await walk('propose_stay.cancel', 'Cancel Anna Smith',
    [() => use('find_stays', { query: 'Anna Smith' }), x => rec('propose_stay', 'cancel', first(x))],
    { applied: async () => assert.equal((await status()).status, 'cancelled'), undone: async () => assert.equal((await status()).status, 'option') });
  await walk('propose_stay.delete', 'Delete the Anna Smith booking, it was a mistake',
    [() => use('find_stays', { query: 'Anna Smith' }), x => rec('propose_stay', 'delete', first(x))],
    { applied: async () => assert.ok((await status()).deleted_at), undone: async () => assert.equal((await status()).deleted_at, null) });
});

test('payments: record, update, delete', async () => {
  const lines = async () => (await one('select payments from bookings where id = $1', [f.stay.muller])).payments.map(l => [l.label, Number(l.amount), !!l.received]);
  const start = await lines();
  await walk('propose_payment.record', 'The Müllers paid another 2000 by transfer',
    [() => use('find_stays', { query: 'Müller' }), x => rec('propose_payment', 'record', first(x), { amount: '2000', method: 'transfer' })],
    { applied: async () => assert.deepEqual(await lines(), start.concat([['Balance', 200000, true]])), undone: async () => assert.deepEqual(await lines(), start) });
  const lineId = x => (x[x.length - 1].match(/- id (\S+) \| Deposit/) || [])[1];
  await walk('propose_payment.update', 'The Müller deposit was actually 3500',
    [() => use('find_stays', { query: 'Müller' }), x => use('get_stay', { stay_id: first(x) }), x => rec('propose_payment', 'update', lineId(x), { amount: '3500' })],
    { applied: async () => assert.deepEqual((await lines())[0], ['Deposit', 350000, true]), undone: async () => assert.deepEqual(await lines(), start) });
  await walk('propose_payment.delete', 'Remove the Müller deposit, it bounced',
    [() => use('find_stays', { query: 'Müller' }), x => use('get_stay', { stay_id: first(x) }), x => rec('propose_payment', 'delete', lineId(x))],
    { applied: async () => assert.equal((await lines()).some(l => l[0] === 'Deposit'), false), undone: async () => assert.deepEqual(await lines(), start) });
});

test('expenses: create, update, delete', async () => {
  const count = async () => (await one("select count(*)::int n from expenses where vendor = 'Pinturas Sant Jordi' and deleted_at is null")).n;
  await walk('propose_expense.create', 'Paid 95.40 to Pinturas Sant Jordi for paint, Can Roca, by card',
    [() => rec('propose_expense', 'create', '', { amount: '95.40', vendor: 'Pinturas Sant Jordi', category: 'maintenance_repairs', villa: f.villa.roca, method: 'card', description: 'Paint' })],
    { before: async () => assert.equal(await count(), 0),
      applied: async c => { assert.deepEqual(await one('select house_id, gross_cents::int g, category, method, date::text, source from expenses where id = $1', [c.result.id]), { house_id: f.villa.roca, g: 9540, category: 'maintenance_repairs', method: 'card', date: '2026-11-29', source: 'chat' }); },
      undone: async () => assert.equal(await count(), 0) });
  const id = f.expense[f.expense.length - 1];
  const was = await one('select gross_cents::int g, description, deleted_at from expenses where id = $1', [id]);
  const now = async () => one('select gross_cents::int g, description, deleted_at from expenses where id = $1', [id]);
  await walk('propose_expense.update', 'The last expense should be 61.80 and say "Corrected"',
    [() => use('find_expenses', { limit: 1 }), x => rec('propose_expense', 'update', first(x), { amount: '61.80', description: 'Corrected' })],
    { before: async p => assert.equal(p.target_id, id, 'the last expense is the newest one'), applied: async () => assert.deepEqual(await now(), { g: 6180, description: 'Corrected', deleted_at: null }), undone: async () => assert.deepEqual(await now(), was) });
  await walk('propose_expense.delete', 'Delete the last expense',
    [() => use('find_expenses', { limit: 1 }), x => rec('propose_expense', 'delete', first(x))],
    { applied: async () => assert.ok((await now()).deleted_at), undone: async () => assert.deepEqual(await now(), was) });
});

test('jobs: create, update, complete, delete; a prep task on a stay', async () => {
  const count = async () => (await one("select count(*)::int n from tasks where title = 'Check the roof' and deleted_at is null")).n;
  await walk('propose_job.create', 'Bob should check the roof of Can Roca by 10 December',
    [() => rec('propose_job', 'create', '', { title: 'Check the roof', villa: f.villa.roca, person: 'Bob', due: '2026-12-10' })],
    { applied: async c => assert.deepEqual(await one('select house_id, assignee, contact_id, due::text, status from tasks where id = $1', [c.result.id]), { house_id: f.villa.roca, assignee: 'Bob', contact_id: f.contact.bob, due: '2026-12-10', status: 'open' }),
      undone: async () => assert.equal(await count(), 0) });
  const job = async () => one('select due::text, status, deleted_at from tasks where id = $1', [f.job.hedges]);
  const was = await job();
  const hedges = x => (x[x.length - 1].match(/id (\S+) \| job \| Trim the hedges/) || [])[1];
  await walk('propose_job.update', 'Move the hedges job to 9 December',
    [() => use('find_jobs', { query: 'hedges' }), x => rec('propose_job', 'update', hedges(x), { due: '2026-12-09' })],
    { applied: async () => assert.equal((await job()).due, '2026-12-09'), undone: async () => assert.deepEqual(await job(), was) });
  await walk('propose_job.complete', 'Bob trimmed the hedges',
    [() => use('find_jobs', { query: 'hedges' }), x => rec('propose_job', 'complete', hedges(x))],
    { applied: async () => assert.equal((await job()).status, 'done'), undone: async () => assert.deepEqual(await job(), was) });
  await walk('propose_job.delete', 'Remove the hedges job',
    [() => use('find_jobs', { query: 'hedges' }), x => rec('propose_job', 'delete', hedges(x))],
    { applied: async () => assert.ok((await job()).deleted_at), undone: async () => assert.deepEqual(await job(), was) });
  // a prep task belongs to a stay and lives in its own table; it goes through the same tool
  const prep = async () => (await one("select count(*)::int n from stay_tasks where booking_id = $1 and title = 'Fill the fridge'", [f.stay.muller])).n;
  const r = await turn('For the Müllers: María fills the fridge before they arrive',
    [() => use('find_stays', { query: 'Müller' }), x => rec('propose_job', 'create', '', { title: 'Fill the fridge', kind: 'prep', stay: first(x), phase: 'checkin', person: 'María' })]);
  assert.equal(r.proposals.length, 1, r.texts[r.texts.length - 1]);
  assert.ok((await t.confirm(r.proposals[0].id)).ok); assert.equal(await prep(), 1);
  assert.ok((await t.stack.rpc(f.owner.token, 'undo_proposal', { p_id: r.proposals[0].id })).ok); assert.equal(await prep(), 0);
});

test('services, events, requests and preferences on a stay: add, update, delete', async () => {
  const svc = async () => (await t.stack.sql('select name, price_cents::int p, status from guest_services where booking_id = $1 order by created_at', [f.stay.muller])).rows;
  const start = await svc();
  const add = { name: 'Private chef', item_type: 'service', date: '2027-06-14', time: '20:00', price: '450', provider: 'Antonio' };
  await walk('propose_stay_item.add', 'Private chef for the Müllers on 14 June at 8pm, 450, Antonio cooks',
    [() => use('find_stays', { query: 'Müller' }), x => rec('propose_stay_item', 'add', '', Object.assign({ stay: first(x) }, add))],
    { applied: async () => assert.deepEqual((await svc()).slice(start.length).map(s => [s.name, s.p]), [['Private chef', 45000]]), undone: async () => assert.deepEqual(await svc(), start) });
  // keep one to change and remove
  const kept = await turn('Private chef for the Müllers on 14 June at 8pm, 450, Antonio cooks', [() => use('find_stays', { query: 'Müller' }), x => rec('propose_stay_item', 'add', '', Object.assign({ stay: first(x) }, add))]);
  assert.ok((await t.confirm(kept.proposals[0].id)).ok);
  const chef = x => (x[x.length - 1].match(/- id (\S+) \| Private chef/) || [])[1];
  const withChef = await svc();
  await walk('propose_stay_item.update', 'The chef for the Müllers is 500 and confirmed',
    [() => use('find_stays', { query: 'Müller' }), x => use('get_stay', { stay_id: first(x) }), x => rec('propose_stay_item', 'update', chef(x), { price: '500', status: 'confirmed' })],
    { applied: async () => assert.deepEqual((await svc()).slice(-1).map(s => [s.p, s.status]), [[50000, 'confirmed']]), undone: async () => assert.deepEqual(await svc(), withChef) });
  await walk('propose_stay_item.delete', 'The Müllers do not want the chef after all',
    [() => use('find_stays', { query: 'Müller' }), x => use('get_stay', { stay_id: first(x) }), x => rec('propose_stay_item', 'delete', chef(x))],
    { applied: async () => assert.deepEqual(await svc(), start), undone: async () => assert.deepEqual(await svc(), withChef) });
  // the other three kinds of item go through the same tool
  for (const [fields, table, col] of [[{ item_type: 'event', name: 'Birthday dinner', date: '2027-06-15', time: '19:30', guests: '12' }, 'stay_events', 'name'], [{ item_type: 'request', name: 'Extra towels by the pool' }, 'guest_requests', 'text']]) {
    const n = async () => (await one('select count(*)::int n from ' + table + ' where booking_id = $1 and ' + col + ' = $2', [f.stay.muller, fields.name])).n;
    const r = await turn('For the Müllers: ' + fields.name + (fields.date ? ' on 15 June at 19:30 for 12' : ''), [() => use('find_stays', { query: 'Müller' }), x => rec('propose_stay_item', 'add', '', Object.assign({ stay: first(x) }, fields))]);
    assert.equal(r.proposals.length, 1, r.texts[r.texts.length - 1]);
    assert.ok((await t.confirm(r.proposals[0].id)).ok); assert.equal(await n(), 1, table);
    assert.ok((await t.stack.rpc(f.owner.token, 'undo_proposal', { p_id: r.proposals[0].id })).ok); assert.equal(await n(), 0, table + ' undone');
  }
  const prefs = async () => ((await one("select preferences from guests where workspace_id = $1 and name = 'Familie Müller'", [f.ws])) || { preferences: [] }).preferences.map(p => p.key + ':' + p.value);
  const pr = await turn('One of the Müllers has a nut allergy', [() => use('find_stays', { query: 'Müller' }), x => rec('propose_stay_item', 'add', '', { stay: first(x), item_type: 'preference', name: 'Nut allergy', pref_key: 'allergy' })]);
  assert.equal(pr.proposals.length, 1, pr.texts[pr.texts.length - 1]);
  assert.ok((await t.confirm(pr.proposals[0].id)).ok); assert.ok((await prefs()).includes('allergy:Nut allergy'));
  assert.ok((await t.stack.rpc(f.owner.token, 'undo_proposal', { p_id: pr.proposals[0].id })).ok); assert.ok(!(await prefs()).includes('allergy:Nut allergy'));
});

test('contacts: save, update, delete', async () => {
  const count = async () => (await one("select count(*)::int n from contacts where name = 'Carlos' and deleted_at is null")).n;
  await walk('propose_contact.save', 'Save Carlos the electrician, +34 622 333 444, carlos@luz.example',
    [() => rec('propose_contact', 'save', '', { name: 'Carlos', kind: 'vendor', role: 'electrician', phone: '+34 622 333 444', email: 'carlos@luz.example' })],
    { applied: async c => assert.deepEqual(await one('select kind, role, phone, email from contacts where id = $1', [c.result.id]), { kind: 'vendor', role: 'electrician', phone: '+34 622 333 444', email: 'carlos@luz.example' }), undone: async () => assert.equal(await count(), 0) });
  const bob = async () => one('select phone, deleted_at from contacts where id = $1', [f.contact.bob]);
  await walk('propose_contact.update', 'Bob has a new number: +34 600 111 222',
    [() => use('find_contacts', { query: 'Bob' }), x => rec('propose_contact', 'update', first(x), { phone: '+34 600 111 222' })],
    { applied: async () => assert.equal((await bob()).phone, '+34 600 111 222'), undone: async () => assert.equal((await bob()).phone, '+34 611 222 333') });
  await walk('propose_contact.delete', 'Remove Bob from my contacts',
    [() => use('find_contacts', { query: 'Bob' }), x => rec('propose_contact', 'delete', first(x))],
    { applied: async () => assert.ok((await bob()).deleted_at), undone: async () => assert.equal((await bob()).deleted_at, null) });
  // an agency's commission is changed on the contact and lands on the agency
  const pct = async () => (await one('select commission_bps::int p from agencies where id = $1', [f.agency.luxury])).p;
  const a = await turn('Ibiza Luxury now takes 14 percent', [() => use('find_contacts', { query: 'Ibiza Luxury' }), x => rec('propose_contact', 'update', first(x), { commission_pct: '14' })]);
  assert.equal(a.proposals.length, 1, a.texts[a.texts.length - 1]);
  assert.ok((await t.confirm(a.proposals[0].id)).ok); assert.equal(await pct(), 1400);
  assert.ok((await t.stack.rpc(f.owner.token, 'undo_proposal', { p_id: a.proposals[0].id })).ok); assert.equal(await pct(), 1200);
});

test('notes and standing rules: save, delete; a rule reaches the next turn', async () => {
  const note = async () => one("select kind, house_id, deleted_at from notes where body = 'The gate code of Can Roca is 4471.'");
  await walk('propose_note.save', 'Remember: the gate code of Can Roca is 4471',
    [() => rec('propose_note', 'save', '', { text: 'The gate code of Can Roca is 4471.', kind: 'note', villa: f.villa.roca })],
    { applied: async () => assert.deepEqual(await note(), { kind: 'note', house_id: f.villa.roca, deleted_at: null }), undone: async () => assert.equal(await note(), undefined) }, { undo: false });
  await walk('propose_note.delete', 'Forget the gate code note',
    [() => use('search_history', { query: 'gate code' }), x => rec('propose_note', 'delete', first(x))],
    { applied: async () => assert.ok((await note()).deleted_at), undone: async () => assert.equal((await note()).deleted_at, null) });
  const rule = await turn('From now on, cleaning invoices always go to Villa Sol', [() => rec('propose_note', 'save', '', { text: 'Cleaning invoices always go to Villa Sol.', kind: 'rule', villa: 'shared' })]);
  assert.equal(rule.proposals[0].card.title, 'Standing rule');
  let map = '';
  await t.say('Hello', [body => { map = body.system[1].text; return text('Hello.'); }]);
  assert.doesNotMatch(map, /Cleaning invoices always go to Villa Sol/, 'a rule that is still a card is not followed');
  assert.ok((await t.confirm(rule.proposals[0].id)).ok);
  await t.say('Hello', [body => { map = body.system[1].text; return text('Hello.'); }]);
  assert.match(map, /THE OWNER'S STANDING RULES.*\n(- .*\n)*- Cleaning invoices always go to Villa Sol\./);
});

test('message and export: a card, and nothing is written', async () => {
  const rows = async () => (await one('select (select count(*) from bookings) + (select count(*) from expenses) + (select count(*) from tasks) + (select count(*) from contacts) + (select count(*) from notes) as n')).n;
  const n = await rows();
  const m = await turn('Email María: the linen for Casa Blanca is ready', [() => use('find_contacts', { query: 'María' }), x => use('propose_message', { contact_id: first(x), channel: 'email', subject: 'Linen', body: 'Hola María, the linen for Casa Blanca is ready.', include: 'none', summary: 'Email to María about the linen' })]);
  assert.equal(m.proposals.length, 1, m.texts[m.texts.length - 1]);
  assert.deepEqual([m.proposals[0].tool, m.proposals[0].action, m.proposals[0].card.confirm], ['propose_message', 'send', MESSAGE_TOOL.confirm]);
  const sent = await t.confirm(m.proposals[0].id);
  assert.deepEqual([sent.ok, sent.result.table, sent.result.payload.channel, sent.result.payload.subject], [true, null, 'email', 'Linen']);
  assert.match(sent.result.payload.to, /@/);
  assert.equal((await t.stack.rpc(f.owner.token, 'undo_proposal', { p_id: m.proposals[0].id })).code, 'not_undoable');
  walked.add('propose_message.send');
  const e = await turn('Make the file for my accountant for 2026, Villa Sol only', [() => use('make_export', { period: 'this_year', from: '', to: '', villa_id: f.villa.sol, summary: 'Expenses 2026, Villa Sol' })]);
  assert.equal(e.proposals.length, 1, e.texts[e.texts.length - 1]);
  assert.deepEqual([e.proposals[0].tool, e.proposals[0].action, e.proposals[0].card.confirm], ['make_export', 'make', EXPORT_TOOL.confirm]);
  const made = await t.confirm(e.proposals[0].id);
  assert.deepEqual([made.ok, made.result.payload.from, made.result.payload.to, made.result.payload.house_id], [true, '2026-01-01', '2026-12-31', f.villa.sol]);
  walked.add('make_export.make');
  assert.equal(await rows(), n, 'no record was added or removed');
});

test('every action in the registry was walked above', () => {
  const all = Object.entries(TOOLS).flatMap(([name, tool]) => tool.actions.map(a => name + '.' + a)).concat([MESSAGE_TOOL.name + '.send', EXPORT_TOOL.name + '.make']);
  assert.deepEqual([...walked].sort(), all.sort(), 'an action in the registry has no end-to-end walk in this file, or the other way round');
  assert.equal(all.length, 24);
});

test('live layout: columns that are NOT NULL with a default take their default when the owner gave nothing', async () => {
  // expenses.description is NOT NULL on live. An expense with no description must still be saved.
  const e = await turn('Paid 18 for stamps, shared', [() => rec('propose_expense', 'create', '', { amount: '18', villa: 'shared' })]);
  assert.equal(e.proposals.length, 1, e.texts[e.texts.length - 1]);
  assert.equal(e.proposals[0].patch.description, '', 'never null');
  const c = await t.confirm(e.proposals[0].id);
  assert.ok(c.ok, JSON.stringify(c));
  assert.deepEqual(await one('select description, category, source, needs_review from expenses where id = $1', [c.result.id]), { description: '', category: 'other', source: 'chat', needs_review: true });
  // a direct booking has no commission: commission_cents is NOT NULL on live and must be 0, deposit_cents keeps its default
  const s = await turn('The Okafors booked Casa Blanca from 2 to 9 October, 6,000, direct', [() => rec('propose_stay', 'create', '', { villa: f.villa.blanca, guest: 'Okafor', arrival: '2027-10-02', departure: '2027-10-09', rent: '6000', agency: 'none' })]);
  assert.equal(s.proposals.length, 1, s.texts[s.texts.length - 1]);
  const cs = await t.confirm(s.proposals[0].id);
  assert.ok(cs.ok, JSON.stringify(cs));
  assert.deepEqual(await one('select commission_cents::int c, deposit_cents::int d, commission_bps, source, guest_name from bookings where id = $1', [cs.result.id]), { c: 0, d: 0, commission_bps: null, source: 'chat', guest_name: 'Okafor' });
  // money that belongs to no stay becomes a booking row with source "income": it must satisfy every rule of the live table
  await t.say('Got 250 cash from the neighbour for parking at Villa Sol', [() => calls([use('ask_choice', { question: 'Is the 250 from the neighbour for a stay, or does it belong to no stay?', options: ['It belongs to no stay', 'It is for a stay'] })])]);
  const inc = await turn('It belongs to no stay', [() => rec('propose_payment', 'record', '', { amount: '250', method: 'cash', payer: 'Neighbour', villa: f.villa.sol })]);
  assert.equal(inc.proposals.length, 1, inc.texts[inc.texts.length - 1]);
  const ci = await t.confirm(inc.proposals[0].id);
  assert.ok(ci.ok, JSON.stringify(ci));
  const row = await one('select source, status, house_id, guest_name, rent_cents::int r, (departure > arrival) as ok_dates, jsonb_array_length(payments) n from bookings where id = $1', [ci.result.id]);
  assert.deepEqual([row.source, row.house_id, row.guest_name, row.ok_dates, row.n], ['income', f.villa.sol, 'Neighbour', true, 1]);
  assert.ok((await t.stack.rpc(f.owner.token, 'undo_proposal', { p_id: ci.proposals ? ci.proposals[0].id : inc.proposals[0].id })).ok);
});

test('a stay moved by a week keeps its 7 nights: the card says 7, not "(was 7) 7" (James, 14 December 2026); a change of length still shows the old figure', async () => {
  const r = await turn('Move the Riccis to the week after', [() => use('find_stays', { query: 'Ricci' }), x => rec('propose_stay', 'update', first(x), { arrival: '2027-07-21', departure: '2027-07-28' })]);
  assert.equal(r.proposals.length, 1, r.texts.join('\n'));
  const n1 = r.proposals[0].card.rows.find(x => x.key === 'nights');
  assert.deepEqual([n1.old, n1.new], [null, 7]);
  await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: r.proposals[0].id });
  const r2 = await turn('The Riccis leave a day later', [() => use('find_stays', { query: 'Ricci' }), x => rec('propose_stay', 'update', first(x), { departure: '2027-07-22' })]);
  assert.equal(r2.proposals.length, 1, r2.texts.join('\n'));
  const n2 = r2.proposals[0].card.rows.find(x => x.key === 'nights');
  assert.deepEqual([n2.old, n2.new], [7, 8]);
  await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: r2.proposals[0].id });
});

test('money for a stay with no label: the first line is the Deposit, a later one the Balance, as the forms name them (James, 14 December 2026: "4,000 rent" showed "For: Other")', async () => {
  const label = async (who, amount) => {
    const r = await turn('Got ' + amount + ' rent from the ' + who, [() => use('find_stays', { query: who }), x => rec('propose_payment', 'record', first(x), { amount: String(amount) })]);
    assert.equal(r.proposals.length, 1, r.texts.join('\n'));
    const p = r.proposals[0]; await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: p.id });
    return [p.patch.label, p.card.rows.find(x => x.key === 'label').new];
  };
  const lines = async id => ((await one('select payments from bookings where id = $1', [id])).payments || []).length;
  assert.ok(await lines(f.stay.muller) > 0, 'the Müllers already have a payment line');
  assert.deepEqual(await label('Müller', 1500), ['Balance', 'Balance']);
  let none = null;
  for (const [k, id] of Object.entries(f.stay)) if (!none && await lines(id) === 0) none = k;
  assert.ok(none, 'a stay with no payment line in the fixtures');
  const guest = (await one('select guest_name from bookings where id = $1', [f.stay[none]])).guest_name;
  assert.deepEqual(await label(guest, 1500), ['Deposit', 'Deposit']);
  // two sums for that stay in one message: a Deposit and a Balance, not two Deposits (review of v75)
  const two = await turn('Got 1500 and later 2000 rent from the ' + guest, [() => use('find_stays', { query: guest }), x => [rec('propose_payment', 'record', first(x), { amount: '1500' }), rec('propose_payment', 'record', first(x), { amount: '2000' })]]);
  assert.equal(two.proposals.length, 2, two.texts.join('\n'));
  assert.deepEqual(two.proposals.map(p => p.patch.label), ['Deposit', 'Balance']);
  for (const p of two.proposals) await t.stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: p.id });
});
