// Settings for what the new assistant knows and costs: Contacts, Notes and rules, Assistant usage (site/settings2.js).
// They read and write the same tables the assistant's cards write, so the two cannot drift apart.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, USER, sleep } from './helpers/app.mjs';

const app = await bootApp({ tab: 'today',
  tables: {
    contacts: [{ id: 'c1', workspace_id: WS, name: 'Bob', kind: 'staff', role: 'gardener', phone: '+34 611 222 333', email: null, notes: null, agency_id: null, guest_id: null, deleted_at: null },
      { id: 'c2', workspace_id: WS, name: 'Ibiza Luxury', kind: 'agency', role: null, phone: null, email: null, notes: null, agency_id: 'a1', guest_id: null, deleted_at: null },
      { id: 'c3', workspace_id: WS, name: 'Old plumber', kind: 'vendor', role: 'plumber', phone: null, email: null, notes: null, agency_id: null, guest_id: null, deleted_at: '2026-01-01T00:00:00Z' }],
    notes: [{ id: 'n1', workspace_id: WS, house_id: null, kind: 'rule', body: 'Bookings from friends are never charged.', deleted_at: null }, { id: 'n2', workspace_id: WS, house_id: HOUSE, kind: 'note', body: 'The gate code is 4471.', deleted_at: null }]
  },
  rpc: (fn, args) => {
    if (fn === 'casa_schema_version') return 52;
    if (fn === 'assistant_usage_summary') return { cap_cents: 2000, this_month: '2026-11', months: [{ month: '2026-11', calls: 37, input_tokens: 400000, output_tokens: 9000, cache_read_tokens: 300000, cost_cents: 42 }, { month: '2026-10', calls: 120, input_tokens: 1, output_tokens: 1, cache_read_tokens: 0, cost_cents: 131 }] };
    return undefined;
  } });
after(() => app.close());
const tab = async re => { app.click(await app.until(() => app.byText('.chip', re), 'the tab ' + re)); await sleep(60); };
const type = (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); };
const writes = table => app.log.writes.filter(w => w.table === table);

test('Contacts: the list the assistant reads, editable in Settings', async () => {
  app.click(await app.until(() => app.byText('button', /^Settings$/), 'the Settings button'));
  await tab(/^Contacts$/);
  await app.until(() => /Bob/.test(app.text()) && /gardener/.test(app.text()), 'the contact list');
  assert.match(app.text(), /\+34 611 222 333/);
  assert.match(app.text(), /Ibiza Luxury/); assert.doesNotMatch(app.text(), /Old plumber/, 'a removed contact is not listed');
  // change Bob's number
  const bobRow = app.$$('.row').find(r => /Bob/.test(r.textContent));
  app.click([...bobRow.querySelectorAll('button')].find(b => /^Edit$/.test(b.textContent.trim())));
  const phone = await app.until(() => app.$('.sheet input[type="tel"]'), 'the phone field');
  type(phone, '+34 600 111 222'); await sleep(20);
  app.click(app.byText('.sheet button', /^Save$/));
  await app.until(() => writes('contacts').length === 1, 'the contact to be saved');
  const w = writes('contacts')[0];
  assert.deepEqual([w.op, w.id, w.patch.phone, w.patch.name, w.patch.kind], ['update', 'c1', '+34 600 111 222', 'Bob', 'staff']);
  await app.until(() => /\+34 600 111 222/.test(app.text()), 'the list to show the new number');
  // an agency keeps its name here: that is changed under Agencies
  const agRow = app.$$('.row').find(r => /Ibiza Luxury/.test(r.textContent));
  app.click([...agRow.querySelectorAll('button')].find(b => /^Edit$/.test(b.textContent.trim())));
  await app.until(() => /Its name and commission are changed under Agencies/.test(app.text()));
  type(app.$('.sheet input[type="email"]'), 'bookings@ibizaluxury.example'); await sleep(20);
  app.click(app.byText('.sheet button', /^Save$/));
  await app.until(() => writes('contacts').length === 2);
  assert.deepEqual([writes('contacts')[1].patch.email, writes('contacts')[1].patch.name], ['bookings@ibizaluxury.example', undefined]);
  // a new one
  app.click(await app.until(() => app.byText('button', /^Add a contact$/)));
  const name = await app.until(() => app.$('.sheet input[placeholder="Bob"]'), 'the name field');
  type(name, 'Carlos'); type(app.$('.sheet input[type="email"]'), 'not an email'); await sleep(20);
  app.click(app.byText('.sheet button', /^Save$/)); await sleep(80);
  assert.equal(writes('contacts').length, 2, 'a bad email address is not saved');
  type(app.$('.sheet input[type="email"]'), 'carlos@luz.example'); await sleep(20);
  app.click(app.byText('.sheet button', /^Save$/));
  await app.until(() => writes('contacts').length === 3);
  const made = writes('contacts')[2];
  assert.deepEqual([made.op, made.row.workspace_id, made.row.name, made.row.kind, made.row.email, made.row.phone], ['insert', WS, 'Carlos', 'staff', 'carlos@luz.example', null]);
});

test('Notes and rules: what the assistant follows is listed, can be added and removed', async () => {
  await tab(/^Notes and rules$/);
  await app.until(() => /Bookings from friends are never charged\./.test(app.text()), 'the rules');
  assert.match(app.text(), /The gate code is 4471\./); assert.match(app.text(), /Can Blau/);
  type(await app.until(() => app.$('textarea.input'), 'the new rule box'), 'Cleaning invoices always go to Can Blau'); await sleep(20);
  app.click(app.byText('button', /^Add$/));
  await app.until(() => writes('notes').length === 1, 'the rule to be saved');
  assert.deepEqual([writes('notes')[0].op, writes('notes')[0].row.kind, writes('notes')[0].row.body, writes('notes')[0].row.house_id, writes('notes')[0].row.created_by], ['insert', 'rule', 'Cleaning invoices always go to Can Blau', null, USER.id]);
  const row = app.$$('.row').find(r => /gate code/.test(r.textContent));
  app.click([...row.querySelectorAll('button')].find(b => /^Remove$/.test(b.textContent.trim())));
  await app.until(() => writes('notes').length === 2);
  assert.deepEqual([writes('notes')[1].op, writes('notes')[1].id, typeof writes('notes')[1].patch.deleted_at], ['update', 'n2', 'string'], 'removed means kept and marked, never erased');
  await app.until(() => !/The gate code is 4471\./.test(app.text()));
});

test('Assistant usage: what the Worker logged, against the monthly limit', async () => {
  await tab(/^Assistant usage$/);
  await app.until(() => /\$0\.42 of the monthly limit of \$20\.00 · 37 calls to the model/.test(app.text()), 'this month\'s usage');
  assert.match(app.text(), /2026-10\$1\.31 · 120/);
  assert.match(app.text(), /At the limit the assistant stops until next month\. Forms keep working\./);
  assert.doesNotMatch(app.text(), /Gemini Flash paid tier/, 'the old estimate is gone once the real log exists');
  assert.deepEqual(app.log.rpc.filter(c => c.fn === 'assistant_usage_summary').map(c => c.args), [{ p_workspace: WS }]);
});
