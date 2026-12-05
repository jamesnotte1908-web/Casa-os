// Phase 3 and 4: what the assistant may look up. Every read runs as the caller, so row-level security decides.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack } from './stack/mini.mjs';
import { seed, TODAY } from './fixtures.mjs';

let stack, f;
before(async () => { stack = await startStack({ name: 'read' }); f = await seed(stack); });
after(async () => { await stack.close(); });
const stays = (p, who) => stack.rpc((who || f.owner).token, 'assistant_find_stays', { p_workspace: f.ws, p: Object.assign({ today: TODAY }, p) });
const guests = r => r.rows.map(x => x.guest);

test('find_stays: "Smith" finds both Smiths, and only those of this workspace', async () => {
  const r = await stays({ query: 'Smith' });
  assert.deepEqual(guests(r).sort(), ['Anna Smith', 'James Smith']);
  assert.equal(r.total, 2);
  assert.deepEqual(guests(await stays({ query: 'the Smith family' })).sort(), ['Anna Smith', 'James Smith'], 'filler words are ignored');
  assert.deepEqual(guests(await stays({ query: 'Smith', house_id: f.villa.sol })), ['Anna Smith'], 'a villa narrows it to one');
});

test('find_stays: accents, case and plurals do not matter', async () => {
  for (const q of ['Müller', 'muller', 'MULLER', 'the Müllers', 'Mullers', 'famille muller'].slice(0, 5)) assert.deepEqual(guests(await stays({ query: q })), ['Familie Müller'], q);
  assert.deepEqual(guests(await stays({ query: 'Riccis' })), ['Famiglia Ricci']);
  assert.deepEqual(guests(await stays({ query: 'los garcia' })), ['Familia García']);
  assert.equal((await stays({ query: 'Nobody' })).total, 0);
});

test('find_stays: a stay that ended last month is found, with what it still owes (fix 4)', async () => {
  const r = await stays({ query: 'Weber' });
  assert.equal(r.rows.length, 1);
  const w = r.rows[0];
  assert.equal(w.id, f.stay.weber); assert.equal(w.stage, 'completed');
  assert.deepEqual([w.rent_cents, w.paid_cents, w.owed_cents], [800000, 600000, 80000], 'what should still reach him: 8,000 less White Angel\'s 15% (1,200) less the 6,000 received (decision of 5 December 2026)');
  assert.equal(w.agency, 'White Angel'); assert.equal(w.villa, 'Villa Sol'); assert.equal(w.nights, 7);
});

test('find_stays: defaults, filters and the order (current and upcoming first, nearest first)', async () => {
  const all = await stays({ limit: 25 });
  assert.ok(!guests(all).includes('Dupont'), 'cancelled stays are left out unless asked for');
  assert.ok(!guests(all).includes('Garden rental'), 'money that belongs to no stay is not a stay');
  assert.deepEqual(guests(all).slice(0, 4), ['James Smith', 'Familie Müller', 'Anna Smith', 'Famiglia Ricci']);
  assert.deepEqual(guests(await stays({ status: 'cancelled' })), ['Dupont']);
  assert.deepEqual(guests(await stays({ when: 'past', limit: 25 })).sort(), ['Familia García', 'Familie Weber', 'Famille Lambert', 'Tom and Kate']);
  assert.deepEqual(guests(await stays({ owing_only: true, limit: 25 })).sort(), ['Famiglia Ricci', 'Familie Müller', 'Familie Weber', 'James Smith'], 'not the Lamberts: 16,000 less White Angel\'s 2,400 + the 900 boat day is less than the 16,000 received');
  assert.deepEqual(guests(await stays({ from: '2027-06-01', to: '2027-06-30' })), ['Familie Müller']);
  const two = await stays({ limit: 2 });
  assert.equal(two.rows.length, 2); assert.equal(two.more, two.total - 2);
  assert.deepEqual(guests(await stays({ include_income: true, query: 'garden' })), ['Garden rental']);
});

test('find_stays: a stay that ended more than a year ago is only found when asked for', async () => {
  const old = (await stack.sql("insert into bookings (workspace_id, house_id, status, guest_name, arrival, departure, rent_cents) values ($1,$2,'confirmed','Oldman','2025-06-01','2025-06-08',100) returning id", [f.ws, f.villa.sol])).rows[0].id;
  assert.equal((await stays({ query: 'Oldman' })).total, 0);
  assert.equal((await stays({ query: 'Oldman', when: 'past' })).total, 1);
  await stack.sql('delete from bookings where id = $1', [old]);
});

test('get_stay: one stay in full, with payment line ids, prep tasks and times', async () => {
  const s = await stack.rpc(f.owner.token, 'assistant_get_stay', { p_workspace: f.ws, p_id: f.stay.weber, p_today: TODAY });
  assert.deepEqual(s.payments.map(p => [p.id, p.label, p.amount_cents, p.received]), [['we-dep', 'Deposit', 600000, '2026-08-01'], ['we-bal', 'Balance', 200000, null]]);
  assert.equal(s.check_in_time, '15:00'); assert.equal(s.owed_cents, 80000, 'the rent less White Angel\'s commission, less what was received');
  const m = await stack.rpc(f.owner.token, 'assistant_get_stay', { p_workspace: f.ws, p_id: f.stay.muller, p_today: TODAY });
  assert.equal(m.prep_tasks.length, 3); assert.equal(m.stage, 'deposit_paid');
  assert.equal(await stack.rpc(f.owner.token, 'assistant_get_stay', { p_workspace: f.ws, p_id: f.otherStay, p_today: TODAY }), null, 'a stay of another workspace does not exist for him');
});

test('find_expenses: the last expense comes first; vendor, invoice number, amount and dates narrow it', async () => {
  const ex = p => stack.rpc(f.owner.token, 'assistant_find_expenses', { p_workspace: f.ws, p });
  const last = await ex({ limit: 1 });
  assert.equal(last.rows[0].vendor, 'Ferretería Ibiza'); assert.equal(last.total, 15);
  assert.deepEqual((await ex({ query: 'endesa' })).rows.map(e => e.invoice_number).sort(), ['F-2026-0912', 'F-2026-1011']);
  assert.equal((await ex({ invoice_number: 'f-2026-0912' })).rows[0].gross_cents, 28940);
  assert.equal((await ex({ amount_cents: 31275 })).rows[0].vendor, 'Endesa');
  assert.equal((await ex({ category: 'cleaning' })).total, 3);
  assert.equal((await ex({ query: 'ferreteria' })).total, 1, 'accents do not matter');
  assert.equal((await ex({ from: '2026-10-01', to: '2026-10-31' })).total, 3);
  assert.equal((await ex({ house_id: f.villa.blanca })).total, 3);
  assert.equal((await ex({ order: 'date', limit: 1 })).rows[0].date, '2026-11-27');
});

test('find_jobs: Bob has exactly two open jobs; done jobs and prep tasks are separate', async () => {
  const jobs = p => stack.rpc(f.owner.token, 'assistant_find_jobs', { p_workspace: f.ws, p });
  assert.deepEqual((await jobs({ contact_id: f.contact.bob })).rows.map(j => j.title), ['Trim the hedges', 'Clean the pool filter']);
  assert.deepEqual((await jobs({ person: 'bob' })).rows.map(j => j.title), ['Trim the hedges', 'Clean the pool filter']);
  assert.deepEqual((await jobs({ person: 'Bob', status: 'done' })).rows.map(j => j.title), ['Mow the lawn']);
  assert.equal((await jobs({ type: 'prep' })).total, 3);
  assert.equal((await jobs({ type: 'job', limit: 25 })).total, 4);
  assert.equal((await jobs({ query: 'pool filter' })).rows[0].id, f.job.filter);
  assert.deepEqual((await jobs({ house_id: f.villa.sol, type: 'job' })).rows.map(j => j.title).sort(), ['Clean the pool filter', 'Gas check']);
  const prep = (await jobs({ type: 'prep' })).rows[0];
  assert.equal(prep.stay.guest, 'Familie Müller');
});

test('find_contacts: by name, by role, with an agency\'s commission', async () => {
  const c = p => stack.rpc(f.owner.token, 'assistant_find_contacts', { p_workspace: f.ws, p });
  const bob = (await c({ query: 'Bob' })).rows;
  assert.equal(bob.length, 1); assert.equal(bob[0].phone, '+34 611 222 333'); assert.equal(bob[0].role, 'gardener');
  assert.deepEqual((await c({ query: 'gardener' })).rows.map(x => x.name), ['Bob']);
  assert.deepEqual((await c({ query: 'maria' })).rows.map(x => x.name), ['María']);
  const lux = (await c({ query: 'ibiza luxury' })).rows[0];
  assert.equal(lux.kind, 'agency'); assert.equal(lux.commission_pct, 12);
  assert.equal((await c({ kind: 'agency' })).total, 2);
});

test('search_history: villa notes and standing rules are found', async () => {
  const h = q => stack.rpc(f.owner.token, 'assistant_search_history', { p_workspace: f.ws, p_chat: 'all', p: { query: q } });
  assert.match((await h('gate code')).rows[0].text, /4321/);
  assert.equal((await h('friends charged')).rows[0].kind, 'rule');
  assert.equal((await h('zebra')).rows.length, 0);
});

test('a stranger can read nothing of this workspace through any function', async () => {
  for (const [fn, args] of [['assistant_find_stays', { p_workspace: f.ws, p: {} }], ['assistant_find_expenses', { p_workspace: f.ws, p: {} }], ['assistant_find_jobs', { p_workspace: f.ws, p: {} }],
    ['assistant_find_contacts', { p_workspace: f.ws, p: {} }], ['assistant_search_history', { p_workspace: f.ws, p_chat: 'all', p: { query: 'gate' } }], ['assistant_get_stay', { p_workspace: f.ws, p_id: f.stay.weber }]])
    await assert.rejects(() => stack.rpc(f.stranger.token, fn, args), e => e.code === '42501', fn);
  assert.equal(await stack.rpc(f.stranger.token, 'assistant_row', { p_table: 'bookings', p_id: f.stay.weber }), null);
  assert.deepEqual(await stack.rpc(f.stranger.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' }), { member: false });
  await assert.rejects(() => stack.rpc(f.owner.token, 'assistant_row', { p_table: 'auth.users', p_id: f.owner.id }), /not allowed/);
});

test('preflight: one call gives role, switch, cap and the small map', async () => {
  const p = await stack.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: f.villa.sol, p_today: TODAY });
  assert.deepEqual([p.member, p.role, p.can_write, p.enabled], [true, 'owner', true, true]);
  assert.deepEqual(p.cap, { limit_cents: 2000, used_cents: 0, over: false });
  assert.deepEqual(p.villas.map(v => v.name), ['Can Roca', 'Villa Sol', 'Casa Blanca']);
  assert.deepEqual(p.agencies.map(a => [a.name, a.commission_pct]), [['Ibiza Luxury', 12], ['White Angel', 15]]);
  assert.deepEqual(p.rules, ['Bookings from friends are never charged.']);
  assert.equal((await stack.rpc(f.viewer.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' })).can_write, false);
  assert.equal((await stack.rpc(f.manager.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' })).role, 'manager');
  assert.equal((await stack.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: f.otherHouse })).error, 'unknown_chat');
});
