// Phase 2: one list of people. An agency or guest that a FORM adds after the migration must be a contact the assistant
// can find, and a contact card that makes an agency must not end up with two contacts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack } from './stack/mini.mjs';
import { seed } from './fixtures.mjs';

let stack, f;
before(async () => { stack = await startStack({ name: 'contacts' }); f = await seed(stack); });
after(async () => { await stack.close(); });
const find = async q => (await stack.rpc(f.owner.token, 'assistant_find_contacts', { p_workspace: f.ws, p: { query: q, limit: 5 } })).rows;
const rows = async name => (await stack.sql('select kind, phone, email, agency_id, guest_id, deleted_at from contacts where workspace_id = $1 and name = $2 order by created_at', [f.ws, name])).rows;

test('an agency added in a form is a contact; renamed with it; gone with it', async () => {
  const id = (await stack.sql("insert into agencies (workspace_id, name, commission_bps) values ($1, 'Sunset Villas', 1800) returning id", [f.ws])).rows[0].id;
  const hit = await find('Sunset');
  assert.equal(hit.length, 1); assert.deepEqual([hit[0].name, hit[0].kind, hit[0].commission_pct], ['Sunset Villas', 'agency', 18]);
  await stack.sql("update agencies set name = 'Sunset Villas Ibiza' where id = $1", [id]);
  assert.equal((await find('Sunset'))[0].name, 'Sunset Villas Ibiza');
  await stack.sql('update agencies set commission_bps = 2000 where id = $1', [id]);
  assert.equal((await rows('Sunset Villas Ibiza')).length, 1, 'a change that is not the name makes no second contact');
  await stack.sql('delete from agencies where id = $1', [id]);
  assert.deepEqual(await find('Sunset'), [], 'the assistant no longer offers an agency that was removed');
  assert.ok((await rows('Sunset Villas Ibiza'))[0].deleted_at);
});

test('the phone and email the Agencies form holds reach the agency\'s contact', async () => {
  const id = (await stack.sql("insert into agencies (workspace_id, name, commission_bps, contact_email) values ($1, 'Harbour Lettings', 1000, 'hello@harbour.example') returning id", [f.ws])).rows[0].id;
  assert.deepEqual((await find('Harbour')).map(c => [c.kind, c.email, c.phone]), [['agency', 'hello@harbour.example', null]]);
  await stack.sql("update agencies set contact_phone = '+34 971 000 111' where id = $1", [id]);
  assert.deepEqual((await find('Harbour')).map(c => [c.email, c.phone]), [['hello@harbour.example', '+34 971 000 111']]);
  await stack.sql('delete from agencies where id = $1', [id]);
});

test('a guest added in a form is a contact, with the phone and email the form holds', async () => {
  const id = (await stack.sql("insert into guests (workspace_id, name, phone) values ($1, 'Familie Braun', '+49 170 1234567') returning id", [f.ws])).rows[0].id;
  assert.deepEqual((await find('Braun')).map(c => [c.name, c.kind, c.phone]), [['Familie Braun', 'guest', '+49 170 1234567']]);
  await stack.sql("update guests set email = 'braun@example.com', phone = null where id = $1", [id]);
  const c = (await rows('Familie Braun'))[0];
  assert.deepEqual([c.email, c.phone], ['braun@example.com', '+49 170 1234567'], 'an emptied field in the form does not wipe what the contact holds');
  await stack.sql('delete from guests where id = $1', [id]);
  assert.deepEqual(await find('Braun'), []);
});

test('a contact card for a new agency makes one agency and one contact, and undo removes both', async () => {
  const p = await stack.rpc(f.owner.token, 'assistant_propose', { p: { workspace_id: f.ws, chat_id: 'all', tool: 'propose_contact', action: 'save', target_table: null, target_id: null, before: null,
    patch: { name: 'Blue Door Rentals', kind: 'agency', commission_bps: 1000 }, summary: 'New agency', card: { title: 'New contact', confirm: 'Save', rows: [] }, warnings: [] } });
  const r = await stack.rpc(f.owner.token, 'apply_proposal', { p_id: p.id });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal((await rows('Blue Door Rentals')).length, 1, 'exactly one contact');
  assert.equal((await stack.sql("select count(*)::int n from agencies where name = 'Blue Door Rentals'")).rows[0].n, 1);
  const u = await stack.rpc(f.owner.token, 'undo_proposal', { p_id: p.id });
  assert.ok(u.ok, JSON.stringify(u));
  assert.deepEqual(await find('Blue Door'), []);
  assert.equal((await stack.sql("select count(*)::int n from agencies where name = 'Blue Door Rentals'")).rows[0].n, 0);
});

test('a stay card that brings a new agency makes that agency a contact too', async () => {
  const p = await stack.rpc(f.owner.token, 'assistant_propose', { p: { workspace_id: f.ws, chat_id: 'all', tool: 'propose_stay', action: 'create', target_table: null, target_id: null, before: null,
    patch: { house_id: f.villa.roca, guest_name: 'Okafor', arrival: '2027-09-01', departure: '2027-09-08', rent_cents: 700000, friend: false, agency_id: null, commission_bps: 1200, status: 'confirmed', needs_review: false, source_channel: 'agency', new_agency: { name: 'Island Keys', commission_bps: 1200 } },
    summary: 'Okafor', card: { title: 'New stay', confirm: 'Confirm', rows: [] }, warnings: [] } });
  const r = await stack.rpc(f.owner.token, 'apply_proposal', { p_id: p.id });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual((await find('Island Keys')).map(c => [c.kind, c.commission_pct]), [['agency', 12]]);
  // undo takes the stay back; the agency it brought stays (the undone stay is kept in "Removed" and still names it)
  assert.ok((await stack.rpc(f.owner.token, 'undo_proposal', { p_id: p.id })).ok);
  assert.ok((await stack.sql("select deleted_at from bookings where guest_name = 'Okafor'")).rows[0].deleted_at);
  assert.equal((await find('Island Keys')).length, 1);
});
