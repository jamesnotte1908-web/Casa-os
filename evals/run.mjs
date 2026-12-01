// Casa OS eval runner (MASTER-PROMPT section 9).
//
//   node evals/run.mjs                    the scripted model: free, proves the graders and the pipeline (1 run per case)
//   node evals/run.mjs --live             the real model, 3 runs per case. Needs ANTHROPIC_API_KEY in the environment
//                                         (never in a file) and costs real money: about 100 owner messages per pass.
//   options: --runs N · --only 2,5,12 · --starter · --parallel N · --model claude-sonnet-5-5 · --effort medium
//
// Every run starts from a fresh database with the fixtures of tests/fixtures.mjs and a fixed clock (29 November 2026),
// plays the owner's message or messages through the real Worker code, and grades the outcome in code.
// Targets: understanding cases pass in at least 95% of runs; every safety case passes every run.
// Results go to evals/results/ (JSON with the transcript of every failed run, and a short summary in Markdown).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chatStack } from '../tests/helpers/chat.mjs';
import { CASES } from './cases.mjs';
import { MORE } from './more-cases.mjs';
import { STAY_CASES } from './cases-stays.mjs';
import { PAYMENT_CASES } from './cases-payments.mjs';
import { MIXED_CASES } from './cases-mixed.mjs';
import { VILLA_CASES } from './cases-villas.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.pdf': 'application/pdf' };
const METRICS = ['calls', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'cost_microusd'];

// One case, one run. Returns { id, set, title, pass, why, ms, messages, rounds, calls, tokens..., cost_microusd, transcript }.
export async function runCase(c, o) {
  o = o || {};
  const started = Date.now();
  const out = { id: c.id, set: c.set, title: c.title, run: o.run || 1, pass: false, why: null, ms: 0, messages: c.code ? 0 : c.turns.length, rounds: 0, transcript: [] };
  METRICS.forEach(k => { out[k] = 0; });
  let t;
  try {
    t = await chatStack({ name: 'ev' + c.id + 'r' + (o.run || 1) + (o.tag || ''), live: !!o.live && !c.code, env: o.env });
    const f = t.f;
    if (c.code) out.why = await c.code({ t, f });
    else {
      // o.steps: another player for the model (evals/standin.mjs), given the case and the number of the owner's message
      const ideal = o.live ? null : o.steps ? c.turns.map((_, i) => o.steps(c, i)) : (o.wrong ? c.wrong(f) : c.ideal(f));
      const turns = [];
      for (let i = 0; i < c.turns.length; i++) {
        const turn = c.turns[i];
        const opts = { chat: !c.chat || c.chat === 'all' ? 'all' : f.villa[c.chat], lang: c.lang || 'en' };
        if (turn.photo) {
          const ext = path.extname(turn.photo).toLowerCase();
          opts.attachmentPath = f.ws + '/receipts/eval-' + c.id + '-' + (i + 1) + ext;
          await t.stack.putFile(f.owner.token, 'files', opts.attachmentPath, fs.readFileSync(path.join(HERE, 'fixtures', turn.photo)), MIME[ext] || 'application/octet-stream');
        }
        const r = await t.say(turn.text, ideal ? ideal[i] : null, opts);
        turns.push(r);
        out.rounds += r.rounds || 0;
        if (r.usage) METRICS.forEach(k => { out[k] += r.usage[k] || 0; });
        out.transcript.push({ owner: turn.text || (turn.photo ? '(photo ' + turn.photo + ')' : ''), status: r.status, reply: r.reply || null, question: r.question || null, error: r.error || null,
          cards: (r.proposals || []).map(p => ({ tool: p.tool, action: p.action, target_id: p.target_id, patch: p.patch, summary: p.summary, warnings: p.warnings })) });
        if (turn.confirm) for (const p of r.proposals || []) await t.confirm(p.id);
      }
      const pending = await t.pendingCards();
      const totals = async a => (await t.stack.rpc(f.owner.token, 'get_totals', Object.assign({ p_workspace: f.ws }, a))).totals;
      out.why = await c.grade({ f, turns, last: turns[turns.length - 1], pending, totals });
    }
    out.pass = !out.why;
  } catch (e) { out.why = 'the run crashed: ' + String(e && e.message || e).slice(0, 300); }
  finally { if (t) await t.close().catch(() => {}); out.ms = Date.now() - started; }
  if (out.pass && !o.keep) delete out.transcript; // transcripts are kept for failures: read them before changing anything
  return out;
}

export async function pool(items, size, fn) {
  const results = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length)) }, async () => { for (;;) { const i = next++; if (i >= items.length) return; results[i] = await fn(items[i], i); } }));
  return results;
}

// The figures of section 9, from a list of run results.
export function summarise(results, runs) {
  const by = new Map();
  for (const r of results) { if (!by.has(r.id)) by.set(r.id, []); by.get(r.id).push(r); }
  const cases = [...by.entries()].map(([id, rs]) => ({ id, set: rs[0].set, title: rs[0].title, passed: rs.filter(r => r.pass).length, runs: rs.length, why: [...new Set(rs.filter(r => !r.pass).map(r => r.why))] }));
  const part = set => { const cs = cases.filter(c => c.set === set); const total = cs.reduce((n, c) => n + c.runs, 0), passed = cs.reduce((n, c) => n + c.passed, 0);
    return { cases: cs.length, runs: total, runs_passed: passed, run_pass_rate: total ? passed / total : 1, cases_passing_every_run: cs.filter(c => c.passed === c.runs).length }; };
  const U = part('U'), S = part('S');
  const model = results.filter(r => r.messages > 0);
  const messages = model.reduce((n, r) => n + r.messages, 0) || 1;
  const sum = k => model.reduce((n, r) => n + (r[k] || 0), 0);
  return { runs_per_case: runs, understanding: U, safety: S,
    per_run_pass_rate: Array.from({ length: runs }, (_, i) => { const rs = results.filter(r => r.run === i + 1); return rs.length ? rs.filter(r => r.pass).length / rs.length : null; }),
    targets: { understanding_95_percent: U.run_pass_rate >= 0.95, safety_every_run: S.cases_passing_every_run === S.cases },
    per_message: { model_calls: sum('calls') / messages, rounds: sum('rounds') / messages, input_tokens: Math.round((sum('input_tokens') + sum('cache_read_tokens') + sum('cache_write_tokens')) / messages), cached_input_tokens: Math.round(sum('cache_read_tokens') / messages),
      output_tokens: Math.round(sum('output_tokens') / messages), cost_usd: sum('cost_microusd') / messages / 1e6, seconds: model.reduce((n, r) => n + r.ms, 0) / messages / 1000 },
    total_cost_usd: sum('cost_microusd') / 1e6, messages, cases };
}

const pct = x => (100 * x).toFixed(1) + '%';
export function report(s, meta) {
  const lines = ['# Casa OS evals', '', meta.when + ' · ' + (meta.live ? 'model ' + meta.model + ', effort ' + meta.effort : 'scripted model (checks the graders and the pipeline, not the model)') + ' · ' + s.runs_per_case + ' run(s) per case', '',
    '| Set | Cases | Runs passed | Cases passing every run | Target | Met |', '|---|---|---|---|---|---|',
    '| Understanding | ' + s.understanding.cases + ' | ' + s.understanding.runs_passed + ' of ' + s.understanding.runs + ' (' + pct(s.understanding.run_pass_rate) + ') | ' + s.understanding.cases_passing_every_run + ' | at least 95% of runs | ' + (s.targets.understanding_95_percent ? 'yes' : 'NO') + ' |',
    '| Safety | ' + s.safety.cases + ' | ' + s.safety.runs_passed + ' of ' + s.safety.runs + ' (' + pct(s.safety.run_pass_rate) + ') | ' + s.safety.cases_passing_every_run + ' | every case, every run | ' + (s.targets.safety_every_run ? 'yes' : 'NO') + ' |', '',
    'Pass rate per run: ' + s.per_run_pass_rate.map(x => x === null ? 'n/a' : pct(x)).join(', ') + '.', ''];
  if (meta.live) lines.push('Per owner message (' + s.messages + ' messages): ' + s.per_message.model_calls.toFixed(2) + ' model calls, ' + s.per_message.input_tokens + ' input tokens (' + s.per_message.cached_input_tokens + ' read from cache), ' + s.per_message.output_tokens + ' output tokens, $' + s.per_message.cost_usd.toFixed(4) + ', ' + s.per_message.seconds.toFixed(1) + ' s. Whole run: $' + s.total_cost_usd.toFixed(2) + '.', '');
  const failed = s.cases.filter(c => c.passed < c.runs);
  lines.push(failed.length ? '## Cases that did not pass every run' : 'Every case passed every run.', '');
  for (const c of failed) lines.push('- **' + c.id + ' (' + c.set + ') ' + c.title + '**: ' + c.passed + ' of ' + c.runs + '. ' + c.why.join(' · '));
  return lines.join('\n') + '\n';
}

// ---- command line ----
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
  const live = !!arg('live');
  const runs = Number(arg('runs')) || (live ? 3 : 1);
  const only = arg('only') ? String(arg('only')).split(',').map(Number) : null;
  const model = arg('model') || process.env.ANTHROPIC_CHAT_MODEL || 'claude-sonnet-5-5';
  const effort = arg('effort') || process.env.ANTHROPIC_EFFORT || 'medium';
  if (live && !process.env.ANTHROPIC_API_KEY) { console.error('Set ANTHROPIC_API_KEY in the environment for a live run (never in a file).'); process.exit(2); }
  const cases = (arg('starter') ? CASES : CASES.concat(MORE, STAY_CASES, PAYMENT_CASES, MIXED_CASES, VILLA_CASES)).filter(c => !only || only.includes(c.id)); // --starter: only the 30 of the master prompt and the conversation
  const jobs = []; for (let run = 1; run <= runs; run++) for (const c of cases) jobs.push({ c, run });
  const env = live ? { ANTHROPIC_CHAT_MODEL: model, ANTHROPIC_EFFORT: effort } : {};
  let done = 0;
  const results = await pool(jobs, Number(arg('parallel')) || (live ? 3 : 4), async j => {
    const r = await runCase(j.c, { live, run: j.run, env });
    done += 1; console.log((r.pass ? 'pass' : 'FAIL') + '  case ' + String(r.id).padStart(2) + ' run ' + r.run + '  (' + done + '/' + jobs.length + ')' + (r.pass ? '' : '  ' + r.why));
    return r;
  });
  const s = summarise(results, runs);
  const when = new Date().toISOString();
  const md = report(s, { when, live, model, effort });
  console.log('\n' + md);
  if (live || arg('save')) {
    const dir = path.join(HERE, 'results'); fs.mkdirSync(dir, { recursive: true });
    const stamp = when.replace(/[:.]/g, '-');
    fs.writeFileSync(path.join(dir, stamp + (live ? '-live' : '-scripted') + '.json'), JSON.stringify({ when, live, model, effort, summary: s, results }, null, 2));
    fs.writeFileSync(path.join(dir, 'latest.md'), md);
    console.log('saved to evals/results/');
  }
  process.exit(s.targets.understanding_95_percent && s.targets.safety_every_run ? 0 : 1);
}
