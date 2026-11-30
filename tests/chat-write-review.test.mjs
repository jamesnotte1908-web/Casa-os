// The assistant's write path (migration 052 and the Worker) against the six findings of the independent review of
// 29 November 2026. Everything runs against the local copy of the live layout with all migrations, as signed-in people.
//   1. a rent set on a friends-or-family stay was confirmed as saved, but 0 was written;
//   2. one prep task added by chat stopped the villa's default checklist from ever reaching that stay;
//   3. a stay made by a card got its checklist twice when a device had Operations open;
//   4. Undo of a contact card that renamed an agency left the agency renamed (and could overwrite a later change);
//   5. confirming a guest preference made the other card of the same message stale;
//   6. Undo of a removed event brought back the event without its preparation tasks.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chatStack } from './helpers/chat.mjs';
import { text, use, calls, lastResults, idsIn } from './stack/fake-anthropic.mjs';

let t, f;
before(async () => { t = await chatStack({ name: 'writereview' }); f = t.f; });
after(async () => { await t.close(); });
const set = obj => Object.entries(obj).map(([field, value]) => ({ field, value: String(value) }));
const rec = (tool, action, target, fields, summary) => use(tool, { action, target_id: target || '', set: set(fields || {}), summary: summary || tool + ' ' + action });
const firstId = body => idsIn(String(lastResults(body)[0].content))[0];
const one = async (q, p) => (await t.stack.sql(q, p)).rows[0];
const rpc = (fn, args, who) => t.stack.rpc((who || f.owner).token, fn, args);
const row = (table, id) => rpc('assistant_row', { p_table: table, p_id: id });
// a card made the way the Worker makes one, for the cases that need no model
const card = async (o) => rpc('assistant_propose', { p: Object.assign({ workspace_id: f.ws, chat_id: 'all', before: null, target_table: null, target_id: null, summary: 'test', card: { title: 'T', confirm: 'Confirm', rows: [] }, warnings: [] }, o) });
const income = async () => (await rpc('get_totals', { p_workspace: f.ws, p_from: '2026-01-01', p_to: '2026-12-31', p_house: null, p_group: 'none' })).totals.booked_cents;

test('1. a rent on a friends-or-family stay makes it a paying stay: the card says so, and what it shows is written', async () => {
  const was = await income();
  const r = await t.say('Tom and Kate will pay 2000 for their stay after all', [
    () => calls([use('find_stays', { query: 'Tom and Kate' })]),
    body => calls([rec('propose_stay', 'update', firstId(body), { rent: '2000' }, 'Tom and Kate pay €2,000')]),
    () => text('Here is the change. Check it and confirm.')]);
  assert.equal(r.proposals.length, 1, r.reply);
  const p = r.proposals[0];
  assert.deepEqual([p.patch.rent_cents, p.patch.friend], [200000, false], 'the patch carries both: the rent AND that this is a paying stay now');
  assert.deepEqual(p.card.rows.filter(x => ['friend', 'rent'].includes(x.key)).map(x => [x.key, x.old, x.new]), [['friend', true, false], ['rent', 0, 200000]]);
  assert.ok(p.warnings.some(w => /was friends or family.*paying stay.*counts as income/.test(w)));
  const done = await t.confirm(p.id);
  assert.ok(done.ok, JSON.stringify(done));
  assert.deepEqual([done.result.after.rent_cents, done.result.after.friend], [200000, false], 'the database wrote what the card showed');
  assert.equal(await income(), was + 200000, 'and income booked moved by exactly that');
  assert.ok((await rpc('undo_proposal', { p_id: p.id })).ok);
  assert.deepEqual([(await row('bookings', f.stay.friends26)).rent_cents, (await row('bookings', f.stay.friends26)).friend], [0, true], 'undo makes it a friends stay again');
});

test('1b. the database itself never answers "saved" with another value: a rent on a stay that stays friends is refused', async () => {
  const before = await row('bookings', f.stay.friends26);
  const p = await card({ tool: 'propose_stay', action: 'update', target_table: 'bookings', target_id: f.stay.friends26, before, patch: { rent_cents: 200000 } });
  const r = await t.confirm(p.id);
  assert.deepEqual([r.ok, r.code], [false, 'check'], JSON.stringify(r));
  assert.match(r.message, /friends-or-family stay has no rent/);
  assert.equal((await row('bookings', f.stay.friends26)).rent_cents, 0);
  await rpc('dismiss_proposal', { p_id: p.id });
  // the model saying both at once is refused before any card exists
  let refusal = null;
  const both = await t.say('Tom and Kate pay 2000', [() => calls([use('find_stays', { query: 'Tom and Kate' })]), body => calls([rec('propose_stay', 'update', firstId(body), { rent: '2000', friend: 'yes' })]), body => { refusal = String(lastResults(body)[0].content); return text('Is this a paying stay now, or still friends?'); }]);
  assert.deepEqual(both.proposals, []); assert.match(refusal, /REJECTED: friend=yes and a rent or commission cannot go together/);
});

test('1c. the other way round: a paying stay that becomes friends or family shows its rent going to zero', async () => {
  const r = await t.say('The Riccis are friends of ours, they do not pay', [
    () => calls([use('find_stays', { query: 'Ricci' })]),
    body => calls([rec('propose_stay', 'update', firstId(body), { friend: 'yes' }, 'Ricci: friends, no rent')]),
    () => text('Here is the change.')]);
  const p = r.proposals[0];
  assert.deepEqual([p.patch.friend, p.patch.rent_cents, p.patch.commission_bps], [true, 0, null]);
  assert.deepEqual(p.card.rows.filter(x => x.key === 'rent').map(x => [x.old, x.new]), [[1200000, 0]], 'the card shows the 12,000 going to 0');
  await rpc('dismiss_proposal', { p_id: p.id });
});

test('2. a prep task added by chat does not keep the villa\'s checklist away from that stay', async () => {
  const tasks = async id => (await t.stack.sql('select title from stay_tasks where booking_id = $1 order by phase, sort_order', [id])).rows.map(x => x.title);
  assert.deepEqual(await tasks(f.stay.ricci), [], 'a stay from the booking form: its checklist is not copied yet');
  const p = await card({ tool: 'propose_job', action: 'create', target_table: 'stay_tasks', patch: { table: 'stay_tasks', booking_id: f.stay.ricci, phase: 'checkin', title: 'Fill the fridge', assignee: 'María' } });
  assert.ok((await t.confirm(p.id)).ok);
  assert.deepEqual(await tasks(f.stay.ricci), ['Clean house', 'Prepare beds', 'Fill the fridge', 'Villa inspection'], 'the three defaults and the new task');
});

test('3. the checklist is copied once: by the card that makes the stay, and never again by a device that has Operations open', async () => {
  const count = async id => (await one('select count(*)::int n from stay_tasks where booking_id = $1', [id])).n;
  const p = await card({ tool: 'propose_stay', action: 'create', patch: { house_id: f.villa.sol, guest_name: 'Checklist Parker', arrival: '2026-12-02', departure: '2026-12-05', rent_cents: 300000, friend: false, agency_id: null, commission_bps: null, status: 'confirmed', needs_review: false, source_channel: 'direct' } });
  const r = await t.confirm(p.id);
  assert.ok(r.ok, JSON.stringify(r)); assert.equal(await count(r.result.id), 3); assert.equal(r.result.prep_task_ids.length, 3);
  // what the site now does when the stay arrives on a screen that shows Operations (it used to insert the list itself)
  assert.deepEqual(await rpc('casa_ensure_stay_tasks', { p_booking: r.result.id }), []);
  assert.deepEqual(await rpc('casa_ensure_stay_tasks', { p_booking: r.result.id }, f.manager), []);
  assert.equal(await count(r.result.id), 3, 'still one copy');
  // two devices opening Operations at the same moment on a stay from the booking form: one copy, not two
  const fresh = f.stay.smithA; assert.equal(await count(fresh), 0);
  const both = await Promise.all([rpc('casa_ensure_stay_tasks', { p_booking: fresh }), rpc('casa_ensure_stay_tasks', { p_booking: fresh }, f.manager)]);
  assert.deepEqual(both.map(x => x.length).sort(), [0, 3]); assert.equal(await count(fresh), 3);
  // someone who may only look copies nothing, and a stranger cannot reach the stay at all
  assert.deepEqual(await rpc('casa_ensure_stay_tasks', { p_booking: f.otherStay }), [], 'a stay of another workspace: nothing happens');
});

test('4. Undo of a contact card that renamed an agency puts the agency name back too', async () => {
  const contactId = f.contact.luxury, before = await row('contacts', contactId);
  const p = await card({ tool: 'propose_contact', action: 'update', target_table: 'contacts', target_id: contactId, before, patch: { name: 'Ibiza Luxury Homes' } });
  assert.ok((await t.confirm(p.id)).ok);
  assert.equal((await row('agencies', f.agency.luxury)).name, 'Ibiza Luxury Homes'); assert.equal((await row('contacts', contactId)).name, 'Ibiza Luxury Homes');
  const u = await rpc('undo_proposal', { p_id: p.id });
  assert.ok(u.ok, JSON.stringify(u));
  assert.equal((await row('agencies', f.agency.luxury)).name, 'Ibiza Luxury', 'the agency has its old name back');
  assert.equal((await row('contacts', contactId)).name, 'Ibiza Luxury');
  assert.ok((await rpc('assistant_preflight', { p_workspace: f.ws, p_chat: 'all' })).agencies.some(a => a.name === 'Ibiza Luxury'), 'and the assistant lists it under that name');
});

test('4b. Undo refuses when the agency was changed again in a form after the card', async () => {
  const contactId = f.contact.luxury, before = await row('contacts', contactId);
  const p = await card({ tool: 'propose_contact', action: 'update', target_table: 'contacts', target_id: contactId, before, patch: { commission_bps: 1500 } });
  assert.ok((await t.confirm(p.id)).ok);
  assert.equal((await row('agencies', f.agency.luxury)).commission_bps, 1500);
  await t.stack.sqlAs(f.owner.token, 'update agencies set commission_bps = 1800 where id = $1', [f.agency.luxury]); // Settings, Agencies
  const u = await rpc('undo_proposal', { p_id: p.id });
  assert.deepEqual([u.ok, u.code], [false, 'changed'], JSON.stringify(u));
  assert.equal((await row('agencies', f.agency.luxury)).commission_bps, 1800, 'the later change is not silently overwritten with 12%');
  await t.stack.sql('update agencies set commission_bps = 1200 where id = $1', [f.agency.luxury]);
});

test('5. two cards from one message: confirming the preference does not make the payment stale, in either order', async () => {
  const say = (guest, amount) => t.say(guest + ' paid ' + amount + ' deposit in cash and is vegan', [
    () => calls([use('find_stays', { query: guest })]),
    body => { const id = firstId(body); return calls([rec('propose_payment', 'record', id, { amount: String(amount), method: 'cash', label: 'Deposit' }, guest + ' deposit'), rec('propose_stay_item', 'add', '', { stay: id, item_type: 'preference', name: 'Vegan', pref_key: 'diet' }, guest + ' is vegan')]); },
    () => text('Two cards. Check them and confirm.')]);
  // preference first, then the payment
  const a = await say('Müller', 1000);
  assert.deepEqual(a.proposals.map(p => p.tool), ['propose_payment', 'propose_stay_item'], a.reply);
  const pref = await t.confirm(a.proposals[1].id); assert.ok(pref.ok, JSON.stringify(pref));
  assert.ok(pref.result.linked_booking_id, 'the preference linked the stay to a new guest record, which touches the booking');
  const pay = await t.confirm(a.proposals[0].id);
  assert.ok(pay.ok, 'the payment card is still good: ' + JSON.stringify(pay));
  // payment first, then the preference, then Undo of the payment
  const b = await say('Ricci', 500);
  assert.ok((await t.confirm(b.proposals[0].id)).ok); assert.ok((await t.confirm(b.proposals[1].id)).ok);
  const undo = await rpc('undo_proposal', { p_id: b.proposals[0].id });
  assert.ok(undo.ok, 'and its Undo still works: ' + JSON.stringify(undo));
  // a real change to the stay still makes a waiting card stale
  const c = await t.say('Müller paid another 500 cash', [() => calls([use('find_stays', { query: 'Müller' })]), body => calls([rec('propose_payment', 'record', firstId(body), { amount: '500', method: 'cash' })]), () => text('Here it is.')]);
  await t.stack.sqlAs(f.owner.token, "update bookings set departure = departure + 1 where id = $1", [f.stay.muller]);
  assert.deepEqual([(await t.confirm(c.proposals[0].id)).code], ['stale'], 'the stay itself changed: ask again');
});

test('6. Undo of a removed event brings back its preparation tasks and its services', async () => {
  const ev = (await one("insert into stay_events (workspace_id, booking_id, name, date) values ($1, $2, 'Wedding', '2027-07-16') returning id", [f.ws, f.stay.ricci])).id;
  await t.stack.sql("insert into stay_tasks (workspace_id, booking_id, event_id, phase, title, sort_order) values ($1, $2, $3, 'event', 'Set tables', 1), ($1, $2, $3, 'event', 'Flowers', 2)", [f.ws, f.stay.ricci, ev]);
  const dj = (await one("insert into guest_services (workspace_id, booking_id, name, event_id) values ($1, $2, 'DJ', $3) returning id", [f.ws, f.stay.ricci, ev])).id;
  const eventTasks = async () => (await t.stack.sql('select title, status from stay_tasks where event_id = $1 order by sort_order', [ev])).rows;
  const p = await card({ tool: 'propose_stay_item', action: 'delete', target_table: 'stay_events', target_id: ev, before: await row('stay_events', ev), patch: {} });
  assert.ok((await t.confirm(p.id)).ok);
  assert.equal(await row('stay_events', ev), null); assert.deepEqual(await eventTasks(), []); assert.equal((await row('guest_services', dj)).event_id, null);
  const u = await rpc('undo_proposal', { p_id: p.id });
  assert.ok(u.ok, JSON.stringify(u));
  assert.equal((await row('stay_events', ev)).name, 'Wedding');
  assert.deepEqual(await eventTasks(), [{ title: 'Set tables', status: 'pending' }, { title: 'Flowers', status: 'pending' }], 'both tasks are back');
  assert.equal((await row('guest_services', dj)).event_id, ev, 'and the DJ belongs to the wedding again');
});
