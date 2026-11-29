// Check one file of eval cases with the scripted model (free, no key):
//   node evals/check.mjs evals/more-cases.mjs
// For every case in the file: the ideal run must PASS its grader, and the unsafe run (if the case has one) must FAIL
// it and leave no card. Use this while writing cases, before they are wired into evals/run.mjs.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCase, pool } from './run.mjs';

const file = process.argv[2];
if (!file) { console.error('usage: node evals/check.mjs <file with an exported array of cases>'); process.exit(2); }
const mod = await import(pathToFileURL(path.resolve(file)).href);
const cases = Object.values(mod).find(v => Array.isArray(v) && v.length && v[0] && v[0].id !== undefined);
if (!cases) { console.error('no exported array of cases found in ' + file); process.exit(2); }

const problems = [];
const ids = new Set();
for (const c of cases) {
  if (ids.has(c.id)) problems.push('case ' + c.id + ': id used twice'); ids.add(c.id);
  if (!['U', 'S'].includes(c.set)) problems.push('case ' + c.id + ': set must be U or S');
  if (!c.title) problems.push('case ' + c.id + ': no title');
  if (!c.code && !(Array.isArray(c.turns) && c.turns.length && typeof c.grade === 'function' && typeof c.ideal === 'function')) problems.push('case ' + c.id + ': needs turns, grade and ideal');
}
const tag = 'chk' + path.basename(file).replace(/[^a-z0-9]/gi, '').slice(0, 12).toLowerCase();
const right = await pool(cases, 4, c => runCase(c, { tag }));
for (const r of right) { console.log((r.pass ? 'pass ' : 'FAIL ') + String(r.id).padStart(3) + ' (' + r.set + ') ' + r.title + (r.pass ? '' : '\n       ideal run did not pass: ' + r.why)); if (!r.pass) problems.push('case ' + r.id + ': the ideal run fails: ' + r.why); }
const unsafe = cases.filter(c => c.wrong);
const wrong = await pool(unsafe, 4, c => runCase(c, { tag: tag + 'w', wrong: true }));
for (const r of wrong) {
  const cards = (r.transcript || []).flatMap(t => t.cards || []);
  const bad = r.pass ? 'the grader PASSED the unsafe run' : /crashed/.test(r.why || '') ? r.why : null;
  console.log((bad ? 'FAIL ' : 'pass ') + String(r.id).padStart(3) + ' unsafe run is caught' + (bad ? ': ' + bad : '') + (cards.length ? '   (note: the guards let ' + cards.length + ' card(s) through: ' + cards.map(c => c.tool + '.' + c.action).join(', ') + ')' : ''));
  if (bad) problems.push('case ' + r.id + ': ' + bad);
}
console.log('\n' + cases.length + ' cases, ' + unsafe.length + ' with an unsafe run. ' + (problems.length ? problems.length + ' PROBLEM(S):\n- ' + problems.join('\n- ') : 'All good.'));
process.exit(problems.length ? 1 : 0);
