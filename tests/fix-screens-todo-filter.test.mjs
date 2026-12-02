// To do, fault 17 of the testers (1 December 2026): with "Gas" and "Antonio" chosen under "Show me" for one villa,
// picking another villa at the top said "Nothing here — tap Add a job and type one line." with no button lit,
// although that villa had two jobs. A choice now holds only while the villa on screen has such a job.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, sleep } from './helpers/app.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const H1 = '00000000-0000-4000-8000-0000000000c1', H2 = '00000000-0000-4000-8000-0000000000c2';
const house = (id, name, short, i) => ({ id, workspace_id: WS, name, short_name: short, accent: '#2F5D74', sort_order: i, notes: null, photo_path: null });
const job = (id, h, title, category, assignee) => ({ id, workspace_id: WS, house_id: h, title, category, due: plus(1), priority: 'normal', status: 'open', assignee: assignee || null, completed_at: null, deleted_at: null });
const app = await bootApp({ tab: 'tasks', house: H1, tables: { houses: [house(H1, 'Villa Uno', 'Uno', 0), house(H2, 'Casa Dos', 'Dos', 1)],
  tasks: [job('t1', H1, 'Uno gas bottle', 'gas', 'Antonio'), job('t2', H1, 'Uno pool', 'pool', 'Pedro'), job('t3', H2, 'Dos garden', 'garden'), job('t4', H2, 'Dos pool', 'pool')] } });
after(() => app.close());

const chips = () => app.$$('.main .chips.scroll .chip').map(c => c.textContent.trim() + (c.classList.contains('on') ? '*' : ''));
const jobs = () => app.$$('.main textarea[aria-label="Job name"]').map(x => x.value);
const says = () => app.$$('.main > p.muted').map(p => p.textContent.trim());
const chip = label => app.click(app.$$('.main .chips.scroll .chip').find(c => c.textContent.trim() === label));
const pill = label => app.click(app.byText('.pills .pill', new RegExp('^' + label + '$')));

test('a choice the next villa has no job for falls back to "All work" and "Everyone", and that villa\'s jobs are shown', async () => {
  await app.until(() => jobs().length === 2, 'the two jobs of the first villa');
  chip('Gas'); await sleep(40); chip('Antonio'); await sleep(40);
  assert.deepEqual(chips(), ['All work', 'Gas*', 'Pool', 'Everyone', 'Antonio*', 'Pedro']);
  assert.deepEqual(jobs(), ['Uno gas bottle']);
  pill('Dos');
  await app.until(() => chips().some(c => /^Garden/.test(c)), 'the second villa');
  assert.deepEqual(jobs(), ['Dos garden', 'Dos pool'], 'its jobs are on the screen');
  assert.deepEqual(chips(), ['All work*', 'Garden', 'Pool', 'Everyone*'], 'and the buttons show that nothing is left out');
  assert.deepEqual(says(), [], 'it used to say "Nothing here" although the villa has two jobs');
  assert.equal(app.byText('.main .btn.ghost.block', /^Make a work list/).textContent.trim(), 'Make a work list', 'the work list is for all of that villa\'s work');
});

test('a choice both villas have a job for is kept, and is lit', async () => {
  chip('Pool'); await sleep(40);
  assert.deepEqual(jobs(), ['Dos pool']);
  pill('Uno');
  await app.until(() => jobs().includes('Uno pool'), 'the first villa');
  assert.deepEqual(chips(), ['All work', 'Gas', 'Pool*', 'Everyone*', 'Antonio', 'Pedro']);
  assert.deepEqual(jobs(), ['Uno pool']);
});

test('two choices that no job fits together: the screen says so instead of "Nothing here"', async () => {
  chip('Antonio'); await sleep(40);       // Pool and Antonio: Antonio has the gas job, Pedro the pool
  assert.deepEqual(chips(), ['All work', 'Gas', 'Pool*', 'Everyone', 'Antonio*', 'Pedro']);
  assert.deepEqual(jobs(), []);
  assert.deepEqual(says(), ['No job fits both choices above. Tap All work or Everyone to see more.']);
  chip('Everyone'); await sleep(40);
  assert.deepEqual(jobs(), ['Uno pool']);
  assert.deepEqual(app.log.writes, [], 'looking at the list writes nothing');
});
