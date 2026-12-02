// To do > Add a job, three faults the testers found on 1 December 2026 (driven through the real site in a DOM).
// 13. The type chosen for one new job stayed on: every job typed after a Gas job was saved as a Gas job too.
// 1.  A second tap on Save, or a second return, before the first save had come back saved the job twice.
// 20. A day word in the middle of a job's name was cut out of the name: "Order the Sunday papers for the guests"
//     was saved as "Order the papers for the guests".
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep } from './helpers/app.mjs';
import { quickParse } from '../site/lib.js';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = (from, n) => { const d = new Date(from + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// the next day with this number (0 Sunday … 6 Saturday) after `from`; the same day of the week means a week later
const next = (from, dow) => { const cur = new Date(from + 'T00:00:00Z').getUTCDay(); return plus(from, ((dow - cur + 7) % 7) || 7); };

let refuse = false;   // the database refuses a new job while this is on
const app = await bootApp({ tab: 'tasks', house: 'all', failInsert: table => table === 'tasks' && refuse });
after(() => app.close());

// every answer from the database arrives this much later, as on a phone with a weak signal
const realText = Response.prototype.text; let delay = 0;
Response.prototype.text = async function () { if (delay) await sleep(delay); return realText.call(this); };
const box = () => app.$('.main input[placeholder="gas check friday"]');
const card = () => box().closest('.card');
const type = value => { box().value = value; box().dispatchEvent(new app.win.Event('input', { bubbles: true })); };
const enter = () => box().dispatchEvent(new app.win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
const saveButton = () => [...card().querySelectorAll('button.btn')].find(b => /^(Save|Saving…)$/.test(b.textContent.trim()));
const typeChip = label => [...card().querySelectorAll('.chip')].find(c => c.textContent.trim() === label);
const chosen = () => [...card().querySelectorAll('.chip.on')].map(c => c.textContent.trim());
const jobs = () => app.db.tasks.map(x => [x.title, x.category, x.due, x.priority]);
const inserts = () => app.log.writes.filter(w => w.table === 'tasks' && w.op === 'insert');

test('fault 13: the type chosen for one job is not put on the jobs typed after it', async () => {
  app.click(await app.until(() => app.byText('.main button', /^Add a job$/), 'the Add a job button'));
  await app.until(() => box(), 'the box for a new job');
  type('gas check friday'); await sleep(30);
  app.click(typeChip('Gas')); await sleep(30);
  assert.deepEqual(chosen(), ['Gas']);
  enter();
  await app.until(() => app.db.tasks.length === 1, 'the first job');
  await app.until(() => box().value === '', 'the box to be empty for the next job');
  assert.deepEqual(chosen(), [], 'no type is chosen for the next job');
  type('call the plumber tomorrow !!'); await sleep(30);
  app.click(saveButton());
  await app.until(() => app.db.tasks.length === 2, 'the second job');
  await app.until(() => box().value === '', 'the box to be empty again');
  type('Clean the pool today'); await sleep(30);
  enter();
  await app.until(() => app.db.tasks.length === 3, 'the third job');
  assert.deepEqual(jobs(), [['Gas check', 'gas', next(T, 5), 'normal'], ['Call the plumber', null, plus(T, 1), 'high'], ['Clean the pool', null, T, 'normal']], 'only the first one is a Gas job');
  await app.until(() => box().value === '', 'the box to be empty again');
});

test('fault 1: two taps on Save while the first save is under way save one job', async () => {
  const before = inserts().length;
  type('Double job'); await sleep(30);
  delay = 250;
  app.click(saveButton());
  await sleep(60);   // the first save is on its way; the answer comes 250 ms later
  const again = saveButton();
  assert.equal(again.disabled, true, 'the button does not take a second tap');
  assert.equal(again.textContent.trim(), 'Saving…', 'and it says that the save is under way');
  app.click(again);
  enter();           // a second return on the keyboard is the same slip
  await app.until(() => box().value === '', 'the save to come back');
  await sleep(400); delay = 0;
  assert.deepEqual(inserts().slice(before).map(w => w.row.title), ['Double job'], 'one job');
  assert.equal(saveButton().disabled, false, 'the button takes the next job');
  assert.equal(saveButton().textContent.trim(), 'Save');
});

test('fault 1: two taps in the same instant, and two returns, also save one job each', async () => {
  const before = inserts().length;
  type('Same instant'); await sleep(30);
  const b = saveButton(); app.click(b); app.click(b);
  await app.until(() => box().value === '', 'the save to come back');
  type('Two returns'); await sleep(30);
  enter(); enter();
  await app.until(() => box().value === '', 'the save to come back');
  await sleep(120);
  assert.deepEqual(inserts().slice(before).map(w => w.row.title), ['Same instant', 'Two returns']);
});

// not a fault of its own: the stop against a second tap must let go again when the database says no
test('fault 1: a save that fails leaves the words in the box and the button ready for another try', async () => {
  const before = inserts().length;
  type('Refused once'); await sleep(30);
  refuse = true; delay = 120;
  enter();
  await app.until(() => /ask the owner for edit rights/.test((app.$('.toast') || { textContent: '' }).textContent), 'the refusal in plain words');
  refuse = false; delay = 0;
  assert.equal(box().value, 'Refused once', 'what was typed is still there');
  assert.equal(saveButton().disabled, false);
  assert.equal(saveButton().textContent.trim(), 'Save');
  app.click(saveButton());
  await app.until(() => box().value === '', 'the second try to be saved');
  assert.deepEqual(inserts().slice(before).map(w => w.row.title), ['Refused once']);
});

test('fault 20: a day word inside the name stays in the name; the date is still read from it', async () => {
  const before = app.db.tasks.length;
  type('Order the Sunday papers for the guests'); await sleep(30);
  assert.match(card().textContent, /Due /, 'the date that was read is shown before saving');
  enter();
  await app.until(() => app.db.tasks.length === before + 1 || app.db.tasks.some(x => /papers/.test(x.title)), 'the job');
  const job = app.db.tasks.find(x => /papers/.test(x.title));
  assert.deepEqual([job.title, job.due], ['Order the Sunday papers for the guests', next(T, 0)]);
});

test('fault 20: the day is only taken out of the name where it stands by itself at the end or at the start', () => {
  const MON = '2026-11-30';   // a Monday
  const q = s => { const r = quickParse(s, MON); return [r.title, r.due, r.priority]; };
  // at the end, as the grey example in the box shows: the day is the date, not part of the name
  assert.deepEqual(q('gas check friday'), ['Gas check', '2026-12-04', 'normal']);
  assert.deepEqual(q('gas check on Friday'), ['Gas check', '2026-12-04', 'normal']);
  assert.deepEqual(q('pay the IBI by friday'), ['Pay the IBI', '2026-12-04', 'normal']);
  assert.deepEqual(q('call the plumber tomorrow !!'), ['Call the plumber', '2026-12-01', 'high']);
  assert.deepEqual(q('Clean the pool today'), ['Clean the pool', MON, 'normal']);
  assert.deepEqual(q('water the plants monday'), ['Water the plants', '2026-12-07', 'normal'], 'the same day of the week is next week');
  // at the start
  assert.deepEqual(q('Tomorrow: call the plumber'), ['Call the plumber', '2026-12-01', 'normal']);
  // ... but only when a colon or a comma sets it apart (the reviewer: "Sunday papers for the guests" lost its first word)
  assert.deepEqual(q('Sunday papers for the guests'), ['Sunday papers for the guests', '2026-12-06', 'normal']);
  assert.deepEqual(q('Friday night dinner booking'), ['Friday night dinner booking', '2026-12-04', 'normal']);
  assert.deepEqual(q('Monday, market run'), ['Market run', '2026-12-07', 'normal']);
  // a full stop or an exclamation mark after the day at the end; a line that would be left as "on" keeps its words
  assert.deepEqual(q('Gas check friday.'), ['Gas check.', '2026-12-04', 'normal']);
  assert.deepEqual(q('on friday'), ['On friday', '2026-12-04', 'normal']);
  // in the middle it belongs to the name
  assert.deepEqual(q('Order the Sunday papers for the guests'), ['Order the Sunday papers for the guests', '2026-12-06', 'normal']);
  assert.deepEqual(q('Tell today\'s guests about the boat'), ['Tell today\'s guests about the boat', MON, 'normal'], 'it used to be saved as "Tell \'s guests about the boat"');
  assert.deepEqual(q('Today\'s laundry'), ['Today\'s laundry', MON, 'normal']);
  // two day words: nothing is cut, so no half sentence is left ("Check the pool monday and")
  assert.deepEqual(q('check the pool monday and friday'), ['Check the pool monday and friday', '2026-12-04', 'normal']);
  // a line that is only a day keeps its word: a job needs a name
  assert.deepEqual(q('friday'), ['Friday', '2026-12-04', 'normal']);
  // no day word: nothing is read, nothing is cut
  assert.deepEqual(q('buy sunscreen'), ['Buy sunscreen', null, 'normal']);
  assert.deepEqual(q('fridays are for the gardener'), ['Fridays are for the gardener', null, 'normal']);
});
