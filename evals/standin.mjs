// A stand-in run of the eval cases: the model's seat is taken by whoever answers through a folder on disk.
//
// Why it exists: `npm run evals:live` needs ANTHROPIC_API_KEY, and the place where this code is developed has none.
// Here the real Worker code, the real local database and the real graders run as always, and each request the Worker
// would send to the Claude API (the real system prompt, the real tool definitions, the conversation so far) is written
// to a file. Another Claude model reads it, writes the answer the assistant would give, and the run goes on.
// It is NOT the live assistant: the model that answers may be another one, it knows it is being tested, and one run per
// case says little about how often something goes wrong. A failure here is a real gap in the instructions or the
// guards; a pass is weaker evidence than a pass of evals:live. Results go to evals/results/standin-*.json and .md.
//
//   node evals/standin.mjs --dir <folder> --only 301,302,304        (runs in the background of the one who answers)
//   node evals/standin.mjs --step <folder> [answer.json]            hands in an answer (if given), then waits for the
//                                                                    next request and prints it; prints DONE at the end
//
// The folder: system-<k>.txt and tools-<k>.json (written once per different prompt), next.json (the request that waits
// for an answer), answer.json (the answer: { "content": [ { "type": "text", "text": "..." },
// { "type": "tool_use", "name": "find_stays", "input": { ... } } ] }), done.json (the graded results).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const WAIT_MS = 25 * 60 * 1000;

if (arg('step')) {
  // ---- the answering side: one call per answer ----
  const dir = path.resolve(String(arg('step')));
  const i = process.argv.indexOf('--step'); const answer = process.argv[i + 2] && !process.argv[i + 2].startsWith('--') ? process.argv[i + 2] : null;
  const next = path.join(dir, 'next.json'), ans = path.join(dir, 'answer.json'), done = path.join(dir, 'done.json');
  if (answer) {
    const body = JSON.parse(fs.readFileSync(answer, 'utf8'));          // fails loudly on JSON that does not parse
    if (!Array.isArray(body.content) || !body.content.length) { console.log('NOT ACCEPTED: the answer needs { "content": [ ... ] } with at least one text or tool_use block.'); process.exit(1); }
    if (!fs.existsSync(next)) { console.log('NOT ACCEPTED: no request is waiting.'); process.exit(1); }
    fs.writeFileSync(ans + '.tmp', JSON.stringify(body)); fs.renameSync(ans + '.tmp', ans);
    for (let t = 0; fs.existsSync(ans) && t < 600; t++) await sleep(100);   // the runner takes it and removes both files
  }
  for (let t = 0; t < WAIT_MS / 200; t++) {
    if (fs.existsSync(next) && !fs.existsSync(ans)) { console.log(fs.readFileSync(next, 'utf8')); process.exit(0); }
    if (fs.existsSync(done)) { const r = JSON.parse(fs.readFileSync(done, 'utf8')); console.log('DONE. ' + r.results.length + ' cases were run. Results: ' + done); process.exit(0); }
    await sleep(200);
  }
  console.log('NOTHING HAPPENED for a long time: is the runner still going?'); process.exit(1);
}

// ---- the runner ----
const { runCase, summarise, report } = await import('./run.mjs');
const { CASES } = await import('./cases.mjs');
const { MORE } = await import('./more-cases.mjs');
const { STAY_CASES } = await import('./cases-stays.mjs');
const { PAYMENT_CASES } = await import('./cases-payments.mjs');
const { MIXED_CASES } = await import('./cases-mixed.mjs');
const { VILLA_CASES } = await import('./cases-villas.mjs');
const { msg, use } = await import('../tests/stack/fake-anthropic.mjs');

const dir = path.resolve(String(arg('dir') || path.join(HERE, 'results', 'standin-box')));
fs.mkdirSync(dir, { recursive: true });
for (const f of ['next.json', 'answer.json', 'done.json']) fs.rmSync(path.join(dir, f), { force: true });
const only = arg('only') ? String(arg('only')).split(',').map(Number) : null;
const cases = CASES.concat(MORE, STAY_CASES, PAYMENT_CASES, MIXED_CASES, VILLA_CASES).filter(c => !c.code && (!only || only.includes(c.id)));
const known = new Map();                                      // text -> file name, so a prompt is written once
const keep = (text, ext) => { const k = crypto.createHash('sha1').update(text).digest('hex').slice(0, 8); if (!known.has(k)) { const name = (ext === 'txt' ? 'system-' : 'tools-') + k + '.' + ext; fs.writeFileSync(path.join(dir, name), text); known.set(k, name); } return known.get(k); };
let seq = 0;
// one request of the Worker to the model: write it down, wait for the answer, hand it back in the API's shape
const mailbox = c => async body => {
  seq += 1;
  const system = Array.isArray(body.system) ? body.system.map(b => b.text || '').join('\n\n') : String(body.system || '');
  const req = { request: seq, case: c.id, read_first: { system: keep(system, 'txt'), tools: keep(JSON.stringify((body.tools || []).map(t => ({ name: t.name, description: t.description, input_schema: t.input_schema })), null, 1), 'json') }, messages: body.messages };
  fs.writeFileSync(path.join(dir, 'next.json.tmp'), JSON.stringify(req, null, 1)); fs.renameSync(path.join(dir, 'next.json.tmp'), path.join(dir, 'next.json'));
  const ans = path.join(dir, 'answer.json');
  for (let t = 0; !fs.existsSync(ans); t++) { if (t > WAIT_MS / 200) throw new Error('no answer arrived for request ' + seq); await sleep(200); }
  const given = JSON.parse(fs.readFileSync(ans, 'utf8'));
  fs.rmSync(path.join(dir, 'next.json'), { force: true }); fs.rmSync(ans, { force: true });
  const content = given.content.map(b => b.type === 'tool_use' ? use(String(b.name), b.input || {}) : { type: 'text', text: String(b.text || '') });
  return msg(content, content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn');
};
const results = [];
for (const c of cases) {
  // the database of a run is named after its case; two batches that hold the same case must not share one
  const r = await runCase(c, { tag: 'si' + String(arg('save') === true || !arg('save') ? '' : arg('save')).replace(/[^a-z0-9]/gi, ''), keep: true, steps: () => Array.from({ length: 12 }, () => mailbox(c)), env: { ANTHROPIC_TIMEOUT_MS: String(WAIT_MS) } });
  results.push(r);
  console.log((r.pass ? 'pass' : 'FAIL') + '  case ' + r.id + (r.pass ? '' : '  ' + r.why));
}
const s = summarise(results, 1);
const when = new Date().toISOString();
const who = String(arg('who') || 'a Claude model answering through files');
fs.writeFileSync(path.join(dir, 'done.json'), JSON.stringify({ when, standin: who, summary: s, results }, null, 2));
if (arg('save')) {
  const out = path.join(HERE, 'results'); fs.mkdirSync(out, { recursive: true });
  const name = 'standin-' + when.slice(0, 10) + '-' + String(arg('save') === true ? 'run' : arg('save'));
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify({ when, standin: who, summary: s, results }, null, 2));
  fs.writeFileSync(path.join(out, name + '.md'), report(s, { when, live: false, model: who, effort: '' }).replace('scripted model (checks the graders and the pipeline, not the model)', 'STAND-IN run, not the live assistant: ' + who));
}
process.exit(0);
