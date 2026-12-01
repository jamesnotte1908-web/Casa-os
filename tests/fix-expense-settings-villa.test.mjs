// Settings > Villas > Edit, two faults the testers found on 1 December 2026.
// 16. A villa set up without a short name gets its full name as short name. After the villa was renamed, the form
//     saved the old name back as short name, and the short name is what the villa button and every list show.
// 19. The warning before a villa is deleted said its expenses and jobs "go too". In the database they are kept and
//     become shared across all villas (sql/schema-observed.sql: expenses and tasks "on delete set null"); only the
//     bookings are deleted with the villa. The warning now says what will happen.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, sleep } from './helpers/app.mjs';

const H = i => '00000000-0000-4000-8000-0000000000c' + i;
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const house = (i, name, short_name) => ({ id: H(i), workspace_id: WS, name, short_name, accent: '#2F5D74', sort_order: i, notes: null, photo_path: null, description: null });
const app = await bootApp({ tab: 'today', house: H(1), tables: {
  houses: [house(1, 'Villa Uno de Prueba', 'Villa Uno de Prueba'), house(2, 'Casa Dos Inventada', 'Dos'), house(3, 'Villa Tres', 'Villa Tres')],
  bookings: [{ id: 'b1', workspace_id: WS, house_id: H(2), guest_name: 'Dos Guest', status: 'confirmed', friend: false, agency_id: null, arrival: T, departure: T.slice(0, 8) + '28', rent_cents: 500000, commission_bps: null, commission_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: 'direct' }],
  expenses: [{ id: 'e1', workspace_id: WS, house_id: H(2), date: T, vendor: 'Dos vendor', description: 'x', category: 'garden', gross_cents: 10000, method: 'cash', deleted_at: null, needs_review: false, source: 'manual' }, { id: 'e2', workspace_id: WS, house_id: H(2), date: T, vendor: 'Dos pool', description: 'y', category: 'pool', gross_cents: 4000, method: 'cash', deleted_at: null, needs_review: false, source: 'manual' }],
  tasks: [{ id: 'k1', workspace_id: WS, house_id: H(2), title: 'Dos job', category: 'pool', due: null, priority: 'normal', status: 'open', assignee: null, completed_at: null, deleted_at: null }] } });
after(() => app.close());
const type = (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); };
const sheet = () => app.$('.scrim .sheet');
const field = label => { const f = [...sheet().querySelectorAll('.field')].find(x => x.querySelector('.label').textContent.trim() === label); return f.querySelector('input, textarea'); };
const editVilla = async name => {
  if (sheet()) { app.click(app.byText('.scrim .sheet button', /^Close$/)); await app.until(() => !sheet(), 'the form of the test before to close'); }
  const row = await app.until(() => app.$$('.full section.card .row').find(r => r.querySelector('.t') && r.querySelector('.t').textContent.trim() === name), 'the villa ' + name);
  app.click([...row.querySelectorAll('button')].find(b => /^Edit$/.test(b.textContent.trim())));
  await app.until(() => sheet() && field('Name'), 'the villa form');
};
const save = async () => { await sleep(30); app.click(app.byText('.scrim .sheet button', /^Save villa$/)); await app.until(() => !sheet(), 'the form to close'); };
const pills = () => app.$$('.pills .pill').map(p => p.textContent.trim());
const villa = i => { const h = app.db.houses.find(x => x.id === H(i)); return [h.name, h.short_name]; };

test('fault 16: a villa whose short name was never set apart is renamed everywhere', async () => {
  assert.deepEqual(pills(), ['All villas', 'Villa Uno de Prueba', 'Dos', 'Villa Tres']);
  app.click(await app.until(() => app.byText('button', /^Settings$/), 'the Settings button'));
  await editVilla('Villa Uno de Prueba');
  type(field('Name'), 'Can Nuevo Nombre'); await sleep(30);
  assert.equal(field('Short name for the switcher').value, 'Can Nuevo Nombre', 'the short name follows the name while it is typed, so the owner sees it');
  await save();
  assert.deepEqual(villa(1), ['Can Nuevo Nombre', 'Can Nuevo Nombre']);
  await app.until(() => pills()[1] === 'Can Nuevo Nombre', 'the villa button to show the new name');
});

test('fault 16: a short name the owner chose stays as it is when the villa is renamed', async () => {
  await editVilla('Casa Dos Inventada');
  type(field('Name'), 'Casa Dos Nueva'); await sleep(30);
  assert.equal(field('Short name for the switcher').value, 'Dos');
  await save();
  assert.deepEqual(villa(2), ['Casa Dos Nueva', 'Dos']);
  // and one set apart in the same visit to the form is not written over by the name typed after it
  await editVilla('Villa Tres');
  type(field('Short name for the switcher'), 'Tres'); await sleep(30);
  type(field('Name'), 'Villa Tres Grande'); await sleep(30);
  await save();
  assert.deepEqual(villa(3), ['Villa Tres Grande', 'Tres']);
  assert.deepEqual(pills().slice(2), ['Dos', 'Tres']);
});

test('fault 19: the warning before a villa is deleted says what is deleted and what is kept', async () => {
  await editVilla('Casa Dos Nueva');
  app.click(app.byText('.scrim .sheet button', /^Delete this villa$/));
  await app.until(() => /Delete Casa Dos Nueva\?/.test(sheet().textContent), 'the first question');
  const first = sheet().textContent.replace(/\s+/g, ' ');
  assert.doesNotMatch(first, /Everything filed under it goes too/, 'expenses and jobs do not go');
  assert.match(first, /Its bookings are deleted for good, with the payments on them\. Bookings: 1/);
  assert.match(first, /Its expenses and jobs are kept\. From then on they are shared across all villas\. Expenses: 2 · Jobs: 1/);
  app.click(app.byText('.scrim .sheet button', /^Yes, continue$/));
  await app.until(() => /This cannot be undone/.test(sheet().textContent), 'the last question');
  const last = sheet().textContent.replace(/\s+/g, ' ');
  assert.doesNotMatch(last, /all its records/, 'not all its records are removed');
  assert.match(last, /The villa and its bookings are removed permanently/);
  app.click(app.byText('.scrim .sheet button', /^Cancel$/));
  await sleep(60);
  assert.equal(app.db.houses.length, 3, 'asking deletes nothing');
  assert.deepEqual(app.log.writes.filter(w => w.op === 'delete'), []);
  app.click(app.byText('.scrim .sheet button', /^Close$/));
});
