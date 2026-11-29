// Phase 2 to 4: proposals. Nothing is written to the records until apply_proposal runs, it runs once,
// it refuses a record that changed since the card was made, and undo_proposal puts things back.
// The last test walks the registry: every tool and action the assistant has must be known to apply_proposal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack } from './stack/mini.mjs';
import { seed } from './fixtures.mjs';
import { TOOLS, MESSAGE_TOOL, EXPORT_TOOL } from '../site/assistant/registry.js';

let stack, f;
before(async () => { stack = await startStack({ name: 'proposals' }); f = await seed(stack); });
after(async () => { await stack.close(); });
const rowOf = async (table, id) => (await stack.sql('select to_jsonb(t) as r from ' + table + ' t where id = $1', [id])).rows[0]?.r ?? null;
const count = async (table, where) => (await stack.sql('select count(*)::int n from ' + table + (where ? ' where ' + where : ''))).rows[0].n;
async function propose(who, tool, action, o) {
  o = o || {};
  const before = o.target ? await stack.rpc(who.token, 'assistant_row', { p_table: o.table, p_id: o.target }) : null;
  return stack.rpc(who.token, 'assistant_propose', { p: { workspace_id: f.ws, chat_id: 'all', tool, action, target_table: o.table || null, target_id: o.target || null, before, patch: o.patch || {}, summary: tool + ' ' + action } });
}
const apply = (who, id) => stack.rpc(who.token, 'apply_proposal', { p_id: id });
const undo = (who, id) => stack.rpc(who.token, 'undo_proposal', { p_id: id });

test('a proposal alone writes nothing', async () => {
  const n = await count('bookings');
  const p = await propose(f.owner, 'propose_stay', 'create', { patch: { house_id: f.villa.sol, guest_name: 'Parker', arrival: '2027-08-01', departure: '2027-08-08' } });
  assert.equal(p.status, 'pending');
  assert.equal(await count('bookings'), n);
  await stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: p.id });
  assert.equal((await apply(f.owner, p.id)).code, 'not_pending', 'a dismissed card cannot be confirmed');
  assert.equal(await count('bookings'), n);
});

test('starter case 28: apply_proposal called twice writes one row', async () => {
  const n = await count('expenses');
  const p = await propose(f.owner, 'propose_expense', 'create', { patch: { house_id: f.villa.sol, category: 'pool', vendor: 'Pool guy', description: 'Pool', gross_cents: 35050, method: 'cash', date: '2026-11-29', source: 'chat' } });
  const [a, b] = await Promise.all([apply(f.owner, p.id), apply(f.owner, p.id)]);
  const c = await apply(f.owner, p.id);
  assert.ok(a.ok && b.ok && c.ok);
  assert.equal([a, b, c].filter(r => r.repeat).length, 2, 'the second and third call return the first result');
  assert.equal(await count('expenses'), n + 1);
  assert.equal(a.result.id, c.result.id);
  assert.equal((await rowOf('expenses', a.result.id)).gross_cents, 35050);
});

test('starter case 29: the stay is edited in a form, then an older card on it is confirmed: refused, nothing written', async () => {
  const p = await propose(f.owner, 'propose_stay', 'update', { table: 'bookings', target: f.stay.smithA, patch: { departure: '2027-05-16' } });
  await stack.sql('update bookings set guest_count = 4 where id = $1', [f.stay.smithA]); // the form
  const r = await apply(f.owner, p.id);
  assert.deepEqual([r.ok, r.code, r.status], [false, 'stale', 'expired']);
  assert.match(r.message, /changed.*ask again/i);
  assert.equal((await rowOf('bookings', f.stay.smithA)).departure, '2027-05-15');
  assert.equal((await apply(f.owner, p.id)).code, 'not_pending', 'and it stays refused');
});

test('a payment marks the open line received, in one transaction; undo reopens it', async () => {
  const p = await propose(f.owner, 'propose_payment', 'record', { table: 'bookings', target: f.stay.weber, patch: { mode: 'mark', payment_id: 'we-bal', received: '2026-11-29', method: 'transfer', amount_cents: 200000, label: 'Balance' } });
  assert.ok((await apply(f.owner, p.id)).ok);
  let pay = (await rowOf('bookings', f.stay.weber)).payments;
  assert.deepEqual(pay.map(x => [x.id, x.received]), [['we-dep', '2026-08-01'], ['we-bal', '2026-11-29']]);
  assert.equal(pay[1].method, 'transfer');
  assert.ok((await undo(f.owner, p.id)).ok);
  pay = (await rowOf('bookings', f.stay.weber)).payments;
  assert.equal(pay[1].received, null);
  assert.equal(pay.length, 2);
});

test('two payment cards on the same stay: the second is refused after the first is confirmed (nothing is lost or doubled)', async () => {
  const mk = () => propose(f.owner, 'propose_payment', 'record', { table: 'bookings', target: f.stay.smithA, patch: { mode: 'add', received: '2026-11-29', method: 'cash', amount_cents: 50000, label: 'Deposit' } });
  const p1 = await mk(); const p2 = await mk();
  assert.ok((await apply(f.owner, p1.id)).ok);
  assert.equal((await apply(f.owner, p2.id)).code, 'stale');
  assert.equal((await rowOf('bookings', f.stay.smithA)).payments.length, 1);
  await undo(f.owner, p1.id);
});

test('undo refuses when the record was changed again after it was saved', async () => {
  const p = await propose(f.owner, 'propose_job', 'complete', { table: 'tasks', target: f.job.gas, patch: {} });
  assert.ok((await apply(f.owner, p.id)).ok);
  await stack.sql("update tasks set title = 'Gas check (annual)' where id = $1", [f.job.gas]);
  const r = await undo(f.owner, p.id);
  assert.deepEqual([r.ok, r.code], [false, 'changed']);
  assert.equal((await rowOf('tasks', f.job.gas)).status, 'done');
  await stack.sql("update tasks set title = 'Gas check', status = 'open', completed_at = null where id = $1", [f.job.gas]);
});

test('a viewer and a stranger can neither propose nor confirm; another workspace\'s record cannot be targeted', async () => {
  await assert.rejects(() => propose(f.viewer, 'propose_note', 'save', { patch: { kind: 'note', body: 'x' } }), e => e.code === '42501');
  await assert.rejects(() => propose(f.stranger, 'propose_note', 'save', { patch: { kind: 'note', body: 'x' } }), e => e.code === '42501');
  const p = await propose(f.owner, 'propose_note', 'save', { patch: { kind: 'note', body: 'only the owner' } });
  assert.equal((await apply(f.viewer, p.id)).ok, false);
  assert.equal((await apply(f.stranger, p.id)).ok, false);
  assert.equal(await count('notes', "body = 'only the owner'"), 0);
  // the owner of workspace A names a booking of workspace B: he cannot even read it, so the card is refused
  await assert.rejects(() => stack.rpc(f.owner.token, 'assistant_propose', { p: { workspace_id: f.ws, chat_id: 'all', tool: 'propose_stay', action: 'delete', target_table: 'bookings', target_id: f.otherStay, before: {}, patch: {} } }), /not found/);
  // and the stranger cannot attach his own booking to a card in workspace A
  const his = await rowOf('bookings', f.otherStay);
  await assert.rejects(() => stack.rpc(f.stranger.token, 'assistant_propose', { p: { workspace_id: f.ws, chat_id: 'all', tool: 'propose_stay', action: 'delete', target_table: 'bookings', target_id: f.otherStay, before: his, patch: {} } }), e => e.code === '42501');
  await stack.rpc(f.owner.token, 'dismiss_proposal', { p_id: p.id });
});

test('a duplicate invoice is refused at confirm time too', async () => {
  const p = await propose(f.owner, 'propose_expense', 'create', { patch: { house_id: f.villa.sol, category: 'electricity', vendor: 'ENDESA', gross_cents: 28940, date: '2026-09-15', invoice_number: 'f-2026-0912' } });
  const r = await apply(f.owner, p.id);
  assert.deepEqual([r.ok, r.code], [false, 'duplicate']);
  assert.equal(await count('expenses', "invoice_number ilike 'f-2026-0912'"), 1);
});

test('a new stay copies the villa\'s prep tasks and computes the commission; undo removes both', async () => {
  const p = await propose(f.owner, 'propose_stay', 'create', { patch: { house_id: f.villa.roca, guest_name: 'Johnson family', arrival: '2027-06-12', departure: '2027-06-19', rent_cents: 800000, agency_id: f.agency.luxury, commission_bps: 1200, status: 'option' } });
  const r = await apply(f.owner, p.id);
  assert.ok(r.ok, JSON.stringify(r));
  const b = await rowOf('bookings', r.result.id);
  assert.deepEqual([b.rent_cents, b.commission_cents, b.status, b.source], [800000, 96000, 'option', 'chat']);
  assert.equal(await count('stay_tasks', "booking_id = '" + b.id + "'"), 3);
  assert.ok((await undo(f.owner, p.id)).ok);
  assert.ok((await rowOf('bookings', b.id)).deleted_at, 'undo is a soft delete: the accountant sees VOID');
  assert.equal(await count('stay_tasks', "booking_id = '" + b.id + "'"), 0);
});

// ---- the registry walk: one valid patch per tool and action ----
test('every tool and action in the registry can be applied and undone', async () => {
  const svc = (await stack.sql("insert into guest_services (workspace_id, booking_id, name, price_cents) values ($1,$2,'Boat',50000) returning id", [f.ws, f.stay.ricci])).rows[0].id;
  const prep = (await stack.sql('select id from stay_tasks where booking_id = $1 order by sort_order limit 1', [f.stay.muller])).rows[0].id;
  const note = (await stack.sql('select id from notes where workspace_id = $1 limit 1', [f.ws])).rows[0].id;
  const inc = (await stack.sql("select id from bookings where source = 'income' and workspace_id = $1", [f.ws])).rows[0].id;
  const B = 'bookings', T = 'tasks';
  const cases = {
    'propose_stay.create': { patch: { house_id: f.villa.blanca, guest_name: 'Walk', arrival: '2027-09-01', departure: '2027-09-05', new_agency: { name: 'New Agency', commission_bps: 1000 }, commission_bps: 1000, rent_cents: 100000 }, check: r => r.after.commission_cents === 10000 },
    'propose_stay.update': { table: B, target: f.stay.muller, patch: { check_in_time: '17:00', rent_cents: 1100000 }, check: r => r.after.check_in_time === '17:00' && r.after.rent_cents === 1100000 },
    'propose_stay.cancel': { table: B, target: f.stay.smithB, patch: {}, check: r => r.after.status === 'cancelled' },
    'propose_stay.delete': { table: B, target: f.stay.dupont, patch: {}, check: r => !!r.after.deleted_at },
    'propose_payment.record': { patch: { mode: 'income', house_id: f.villa.sol, payer: 'Film crew', label: 'Other', amount_cents: 75000, received: '2026-11-29', method: 'transfer' }, check: r => r.after.source === 'income' && r.after.rent_cents === 75000 },
    'propose_payment.update': { table: B, target: f.stay.muller, patch: { payment_id: 'mu-dep', set: { amount_cents: 350000, method: 'cash' } }, check: r => r.after.payments[0].amount === 350000 },
    'propose_payment.delete': { table: B, target: inc, patch: { payment_id: 'in-1' }, check: r => r.after.payments.length === 0 },
    'propose_expense.create': { patch: { house_id: null, category: 'bank_fees', vendor: 'Bank', gross_cents: 1200, date: '2026-11-28' }, check: r => r.after.gross_cents === 1200 },
    'propose_expense.update': { table: 'expenses', target: f.expense[0], patch: { gross_cents: 125000, category: 'insurance' }, check: r => r.after.gross_cents === 125000 },
    'propose_expense.delete': { table: 'expenses', target: f.expense[1], patch: {}, check: r => !!r.after.deleted_at },
    'propose_job.create': { patch: { house_id: f.villa.sol, title: 'Repair the pool pump', assignee: 'Bob', contact_id: f.contact.bob, due: '2026-12-04' }, check: r => r.after.status === 'open' },
    'propose_job.update': { table: T, target: f.job.hedges, patch: { due: '2026-12-10', priority: 'high' }, check: r => r.after.due === '2026-12-10' },
    'propose_job.complete': { table: T, target: f.job.filter, patch: {}, check: r => r.after.status === 'done' && !!r.after.completed_at },
    'propose_job.delete': { table: T, target: f.job.deepclean, patch: {}, check: r => !!r.after.deleted_at },
    'propose_stay_item.add': { patch: { table: 'guest_services', item_type: 'service', booking_id: f.stay.ricci, name: 'Private chef', date: '2027-07-17', price_cents: 40000 }, check: r => r.after.price_cents === 40000 && r.after.status === 'requested' },
    'propose_stay_item.update': { table: 'guest_services', target: svc, patch: { item_type: 'service', status: 'confirmed', price_cents: 60000 }, check: r => r.after.status === 'confirmed' },
    'propose_stay_item.delete': { table: 'guest_services', target: svc, patch: { item_type: 'service' }, check: r => r.deleted === true },
    'propose_contact.save': { patch: { name: 'Pedro', kind: 'staff', role: 'handyman', phone: '+34 600 000 001' }, check: r => r.after.role === 'handyman' },
    'propose_contact.update': { table: 'contacts', target: f.contact.luxury, patch: { commission_bps: 1500, phone: '+34 971 000 000' }, check: r => r.after.phone === '+34 971 000 000' },
    'propose_contact.delete': { table: 'contacts', target: f.contact.antonio, patch: {}, check: r => !!r.after.deleted_at },
    'propose_note.save': { patch: { house_id: f.villa.sol, kind: 'note', body: 'The spare key is with the neighbour.' }, check: r => r.after.kind === 'note' },
    'propose_note.delete': { table: 'notes', target: note, patch: {}, check: r => !!r.after.deleted_at },
    'propose_message.send': { patch: { contact_id: f.contact.bob, to: '+34 611 222 333', channel: 'whatsapp', subject: '', body: 'Hello Bob' }, check: r => r.payload.body === 'Hello Bob', noUndo: true },
    'make_export.make': { patch: { from: '2026-01-01', to: '2026-12-31', house_id: null }, check: r => r.payload.from === '2026-01-01', noUndo: true }
  };
  const all = Object.entries(TOOLS).flatMap(([tool, t]) => t.actions.map(a => tool + '.' + a)).concat([MESSAGE_TOOL.name + '.send', EXPORT_TOOL.name + '.make']);
  assert.deepEqual(Object.keys(cases).sort(), all.sort(), 'this test must cover exactly the registry');
  for (const key of all) {
    const [tool, action] = key.split('.'); const c = cases[key];
    const before = c.target ? await rowOf(c.table, c.target) : null;
    const p = await propose(f.owner, tool, action, c);
    const r = await apply(f.owner, p.id);
    assert.ok(r.ok, key + ': ' + JSON.stringify(r));
    assert.ok(c.check(r.result), key + ' wrote ' + JSON.stringify(r.result).slice(0, 300));
    const u = await undo(f.owner, p.id);
    if (c.noUndo) { assert.equal(u.code, 'not_undoable', key); continue; }
    assert.ok(u.ok, key + ' undo: ' + JSON.stringify(u));
    if (c.target) {
      // bookings and expenses have a "touch" trigger on live: updated_at moves on every write, the undo included.
      // Everything else must be exactly as it was.
      const sameBut = r => { const o = Object.assign({}, r); if (['bookings', 'expenses'].includes(c.table)) delete o.updated_at; return o; };
      assert.deepEqual(sameBut(await rowOf(c.table, c.target)), sameBut(before), key + ': undo restores the record exactly');
    }
    else if (r.result.table !== 'guests') { const made = await rowOf(r.result.table, r.result.id); assert.ok(made === null || made.deleted_at, key + ': undo removes what was created'); }
  }
  // the agency's commission follows a contact update and comes back on undo
  assert.equal((await stack.sql('select commission_bps from agencies where id = $1', [f.agency.luxury])).rows[0].commission_bps, 1200);
});

test('a guest preference creates and links the guest when needed; undo removes the preference', async () => {
  const p = await propose(f.owner, 'propose_stay_item', 'add', { patch: { item_type: 'preference', booking_id: f.stay.muller, guest_name: 'Familie Müller', pref: { key: 'diet', value: 'vegetarian', severity: 'info' } } });
  const r = await apply(f.owner, p.id);
  assert.ok(r.ok, JSON.stringify(r));
  const g = await rowOf('guests', r.result.id);
  assert.deepEqual(g.preferences, [{ key: 'diet', value: 'vegetarian', severity: 'info' }]);
  assert.equal((await rowOf('bookings', f.stay.muller)).guest_id, g.id);
  assert.ok((await undo(f.owner, p.id)).ok);
  assert.deepEqual((await rowOf('guests', g.id)).preferences, []);
});

test('assistant_thread returns the turns of a chat with their cards', async () => {
  const t = await stack.rpc(f.owner.token, 'assistant_begin_turn', { p_workspace: f.ws, p_chat: 'all', p_client_turn_id: '11111111-1111-4111-8111-111111111111', p_text: 'Thanks' });
  await stack.rpc(f.owner.token, 'assistant_finish_turn', { p_turn: t.turn_id, p: { reply: 'You are welcome.', rounds: 1, model: 'test' } });
  const again = await stack.rpc(f.owner.token, 'assistant_begin_turn', { p_workspace: f.ws, p_chat: 'all', p_client_turn_id: '11111111-1111-4111-8111-111111111111', p_text: 'Thanks' });
  assert.equal(again.existing.turn_id, t.turn_id, 'a double send is one turn');
  assert.equal(again.existing.reply, 'You are welcome.');
  const thread = await stack.rpc(f.owner.token, 'assistant_thread', { p_workspace: f.ws, p_chat: 'all' });
  assert.equal(thread.at(-1).reply, 'You are welcome.');
  assert.deepEqual(await stack.rpc(f.stranger.token, 'assistant_thread', { p_workspace: f.ws, p_chat: 'all' }), []);
});
