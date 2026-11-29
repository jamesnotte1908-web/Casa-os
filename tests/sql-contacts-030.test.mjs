// Migration 030 (one list of people, and notes) against the findings of the independent review of 29 November 2026.
// The data below is what a workspace looks like on live BEFORE the migration: the old assistant's facts and memories,
// guest records, agencies and a job. Then every migration runs, and the forms are used as the signed-in owner.
//   B. a guest or agency record added later made a SECOND contact for a person 030 had already carried over;
//   C. a job given to someone else on the To-do screen still counted as the first person's;
//   D. two different people with the same name became ONE contact, with the phone of one and the email of the other;
//   E. people and facts the live Worker keeps in "memories" ("Carlos is my plumber", a gate code) were not carried;
//   F. a second run brought back contacts that had been renamed or removed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startStack, BASELINE, migrations, MIGRATION_FILES } from './stack/mini.mjs';

const sqlText = f => readFileSync(new URL('../sql/migrations/' + f + '.sql', import.meta.url), 'utf8');
let stack, ws, house, owner, guests = {}, jobId;
const contacts = async name => (await stack.sql('select id, name, kind, role, phone, email, guest_id, agency_id, deleted_at, source_ref from contacts where workspace_id = $1 and public.casa_fold(name) = public.casa_fold($2) order by kind, role nulls first, created_at', [ws, name])).rows;
const find = async q => (await stack.rpc(owner.token, 'assistant_find_contacts', { p_workspace: ws, p: { query: q, limit: 10 } })).rows;
const jobsFor = async contactId => (await stack.rpc(owner.token, 'assistant_open_jobs_for', { p_workspace: ws, p_contact: contactId })).map(j => j.title);

before(async () => {
  stack = await startStack({ name: 'contacts030', sql: BASELINE.concat(migrations('020_status')) });
  owner = await stack.createUser({ email: 'owner@test' });
  ws = (await stack.sql('insert into workspaces (name, owner_id) values ($1,$2) returning id', ['W', owner.id])).rows[0].id;
  await stack.sql("insert into members (workspace_id, email, role, user_id) values ($1,'owner@test','owner',$2)", [ws, owner.id]);
  house = (await stack.sql("insert into houses (workspace_id, name, short_name) values ($1,'Villa Sol','Sol') returning id", [ws])).rows[0].id;
  const guest = async (name, phone, email) => (await stack.sql('insert into guests (workspace_id, name, phone, email) values ($1,$2,$3,$4) returning id', [ws, name, phone, email])).rows[0].id;
  guests.maria = await guest('Maria', null, 'maria.guest@example.com');           // a guest called Maria: not the cleaner
  guests.smith1 = await guest('Smith', '+44 111', null);
  guests.smith2 = await guest('Smith', null, 'other.smith@example.com');
  await stack.sql(`insert into facts (workspace_id, label, value, active) values
    ($1,'Dupont — guest','{"people_name":"Dupont","people_role":"guest"}',true),
    ($1,'Blue Door','{"people_name":"Blue Door","people_role":""}',true),
    ($1,'Maria — cleaner','{"people_name":"Maria","people_role":"cleaner"}',true),
    ($1,'Maria WhatsApp: +34 600 111 222','{"channel":"whatsapp","to":"+34 600 111 222"}',true),
    ($1,'Bob — gardener','{"people_name":"Bob","people_role":"gardener"}',true),
    ($1,'Juan — pool','{"people_name":"Juan","people_role":"vendor:pool"}',true),
    ($1,'+34699888777 WhatsApp: +34699888777','{"channel":"whatsapp","to":"+34699888777"}',true)`, [ws]);
  // what the Worker that is live today writes for "remember ..."
  await stack.sql(`insert into memories (workspace_id, kind, subject, predicate, value, text, confirmed, active) values
    ($1,'relationship','Carlos','role','{"people_role":"plumber"}','Carlos is my plumber',true,true),
    ($1,'relationship','Ophelia','role','{"people_role":"mum"}','Ophelia is my mum',true,true),
    ($1,'contact','Ophelia','email','"ophelia@example.com"','Ophelia email',true,true),
    ($1,'fact','Villa Sol','says_gate','"4321"','The gate code at Sol is 4321',true,true),
    ($1,'rule','Owner','says_15','"15"','White Angel is always 15%',true,true),
    ($1,'relationship','Ghost','role','{"people_role":"spy"}','a guess nobody confirmed',false,false)`, [ws]);
  jobId = (await stack.sql("insert into tasks (workspace_id, title, assignee) values ($1,'Fix the pool pump','Bob') returning id", [ws])).rows[0].id;
  for (const f of MIGRATION_FILES.filter(f => f > '020_status')) await stack.sql(sqlText(f));
});
after(async () => { await stack.close(); });

test('D. two people with the same name stay two contacts: the guest Maria and Maria the cleaner; two guests called Smith', async () => {
  const maria = await contacts('Maria');
  assert.equal(maria.length, 2, JSON.stringify(maria));
  const guest = maria.find(c => c.guest_id), cleaner = maria.find(c => !c.guest_id);
  assert.deepEqual([guest.kind, guest.email, guest.phone, guest.guest_id], ['guest', 'maria.guest@example.com', null, guests.maria], 'the guest keeps her own email and does not get the cleaner\'s number');
  assert.deepEqual([cleaner.kind, cleaner.role, cleaner.phone, cleaner.email], ['other', 'cleaner', '+34 600 111 222', null], 'the cleaner has her WhatsApp number and not the guest\'s email');
  assert.equal((await find('Maria')).length, 2, 'so the assistant finds two and has to ask which one');
  const smith = await contacts('Smith');
  assert.equal(smith.length, 2);
  assert.deepEqual(smith.map(c => [c.guest_id, c.phone, c.email]).sort(), [[guests.smith1, '+44 111', null], [guests.smith2, null, 'other.smith@example.com']].sort());
});

test('E. what the live Worker keeps in memories is carried: a plumber, a mum with her email, a gate code, a rule', async () => {
  const carlos = await contacts('Carlos');
  assert.deepEqual(carlos.map(c => [c.kind, c.role]), [['other', 'plumber']]);
  assert.deepEqual((await find('plumber')).map(c => c.name), ['Carlos'], 'the assistant finds him by what he does');
  const ophelia = await contacts('Ophelia');
  assert.deepEqual(ophelia.map(c => [c.role, c.email]), [['mum', 'ophelia@example.com']], 'who she is and her address, from two memories, in one contact');
  const notes = (await stack.sql('select kind, body from notes where workspace_id = $1 order by body', [ws])).rows;
  assert.deepEqual(notes, [{ kind: 'note', body: 'The gate code at Sol is 4321' }, { kind: 'rule', body: 'White Angel is always 15%' }]);
  assert.deepEqual(await contacts('Ghost'), [], 'a guess the owner never confirmed is not carried');
});

test('B. a guest or agency record added later adopts the contact that is already there instead of making a second one', async () => {
  assert.deepEqual((await contacts('Dupont')).map(c => [c.kind, c.guest_id]), [['guest', null]], 'before: the old assistant\'s "Dupont, guest", with no guest record');
  // the Guest profile form (site/ops.js): insert into guests
  const g = (await stack.sqlAs(owner.token, "insert into guests (workspace_id, name, phone, preferences) values ($1, 'Dupont', '+33 6 00', '[]') returning id", [ws])).rows[0].id;
  const dupont = await contacts('Dupont');
  assert.equal(dupont.length, 1, 'one Dupont, not two');
  assert.deepEqual([dupont[0].kind, dupont[0].guest_id, dupont[0].phone], ['guest', g, '+33 6 00']);
  // Settings, Agencies, Add
  const a = (await stack.sqlAs(owner.token, "insert into agencies (workspace_id, name, commission_bps) values ($1, 'Blue Door', 1200) returning id", [ws])).rows[0].id;
  const blue = await contacts('Blue Door');
  assert.equal(blue.length, 1); assert.deepEqual([blue[0].kind, blue[0].agency_id], ['agency', a]);
  // but a contact that is someone else is never adopted: a new guest called Maria is a third Maria, not the cleaner
  await stack.sqlAs(owner.token, "insert into guests (workspace_id, name, preferences) values ($1, 'Maria', '[]')", [ws]);
  const maria = await contacts('Maria');
  assert.equal(maria.length, 3);
  assert.deepEqual(maria.filter(c => c.role === 'cleaner').map(c => [c.kind, c.guest_id]), [['other', null]], 'the cleaner is still the cleaner');
});

test('C. a job follows the name on it: given to someone else on the To-do screen, it leaves the first person\'s list', async () => {
  const bob = (await contacts('Bob'))[0], juan = (await contacts('Juan'))[0];
  const link = async () => (await stack.sql('select contact_id from tasks where id = $1', [jobId])).rows[0].contact_id;
  assert.equal(await link(), bob.id); assert.deepEqual(await jobsFor(bob.id), ['Fix the pool pump']);
  await stack.sqlAs(owner.token, "update tasks set assignee = 'Juan' where id = $1", [jobId]);        // exactly what site/screens.js writes
  assert.equal(await link(), juan.id);
  assert.deepEqual(await jobsFor(bob.id), [], 'Bob\'s WhatsApp list no longer shows it');
  assert.deepEqual(await jobsFor(juan.id), ['Fix the pool pump']);
  await stack.sqlAs(owner.token, 'update tasks set assignee = null where id = $1', [jobId]);
  assert.equal(await link(), null); assert.deepEqual(await jobsFor(juan.id), []);
  await stack.sqlAs(owner.token, "update tasks set assignee = 'Maria' where id = $1", [jobId]);
  assert.equal(await link(), null, 'three Marias: the job is linked to none of them rather than to a guess');
  // a write that names the contact itself (the assistant's job card) is left alone
  await stack.sqlAs(owner.token, "update tasks set assignee = 'Bobby', contact_id = $2 where id = $1", [jobId, bob.id]);
  assert.equal(await link(), bob.id);
  // a new job from the form is linked by its name
  const n = (await stack.sqlAs(owner.token, "insert into tasks (workspace_id, title, assignee) values ($1, 'Check the chlorine', 'juan') returning contact_id", [ws])).rows[0];
  assert.equal(n.contact_id, juan.id);
  // a title or status change does not touch the link
  await stack.sqlAs(owner.token, "update tasks set title = 'Fix the pump' where id = $1", [jobId]);
  assert.equal(await link(), bob.id);
});

test('F. a second run adds nothing twice, never brings back what was renamed or removed, and carries only what is new', async () => {
  const number = (await contacts('+34699888777'))[0];
  assert.ok(number, 'a WhatsApp number the card named nobody for was carried under the number');
  await stack.sqlAs(owner.token, "update contacts set name = 'Carla' where id = $1", [number.id]);                 // Settings, Contacts: rename
  await stack.sqlAs(owner.token, 'update contacts set deleted_at = now() where id = $1', [(await contacts('Carlos'))[0].id]); // and remove
  await stack.sqlAs(owner.token, "update notes set body = 'Gate code at Sol: 4321 (changed in May)' where body = 'The gate code at Sol is 4321'");
  // the old assistant is told one more thing before the workspace is switched over
  await stack.sql(`insert into memories (workspace_id, kind, subject, predicate, value, text, confirmed, active) values ($1,'relationship','Pedro','role','{"people_role":"electrician"}','Pedro is my electrician',true,true)`, [ws]);
  const count = async () => (await stack.sql('select (select count(*)::int from contacts where workspace_id = $1) c, (select count(*)::int from notes where workspace_id = $1) n', [ws])).rows[0];
  const was = await count();
  await stack.sql(sqlText('030_contacts'));
  assert.deepEqual(await count(), { c: was.c + 1, n: was.n }, 'exactly one new contact (Pedro), no note twice');
  assert.deepEqual((await contacts('Pedro')).map(c => c.role), ['electrician']);
  assert.deepEqual(await contacts('+34699888777'), [], 'the renamed contact did not come back under its old name');
  assert.equal((await contacts('Carla')).length, 1);
  assert.deepEqual((await contacts('Carlos')).map(c => !!c.deleted_at), [true], 'the removed contact stays removed, and there is no second Carlos');
  assert.equal((await contacts('Dupont')).length, 1); assert.equal((await contacts('Maria')).length, 3); assert.equal((await contacts('Smith')).length, 2);
  await stack.sql(sqlText('030_contacts'));
  assert.deepEqual(await count(), { c: was.c + 1, n: was.n }, 'and a third run changes nothing at all');
});

test('nothing old was changed: facts, memories, guests and agencies are as they were', async () => {
  const n = (await stack.sql('select (select count(*)::int from facts where workspace_id = $1) f, (select count(*)::int from memories where workspace_id = $1) m, (select count(*)::int from guests where workspace_id = $1 and name in (\'Smith\')) s', [ws])).rows[0];
  assert.deepEqual(n, { f: 7, m: 7, s: 2 });
});
