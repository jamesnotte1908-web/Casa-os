// Settings > Assistant usage, in the app as the owner has it today (before the database updates).
// Found by a tester on 1 December 2026: the estimated cost is worked out with prices in US dollars and was shown with
// a euro sign, and the note under it always named the Gemini price list, also when every call went to Claude.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, USER, sleep } from './helpers/app.mjs';
import { site } from './helpers/site.mjs';

const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const lastMonth = (() => { const d = new Date(T.slice(0, 7) + '-01T00:00:00Z'); d.setUTCDate(0); return d.toISOString().slice(0, 10); })();
const call = (id, day, model, input, output) => ({ id, workspace_id: WS, user_id: USER.id, model, input_tokens: input, output_tokens: output, latency_ms: 900, created_at: day + 'T10:00:00Z' });
const app = await bootApp({ tab: 'today', tables: { ai_log: [call('u1', T, 'claude-sonnet-4-6', 1000000, 100000), call('u2', T, 'claude-sonnet-4-6', 500000, 50000), call('u0', lastMonth, 'claude-sonnet-4-6', 9000000, 900000)] } });
after(() => app.close());
const card = () => app.$$('.full section.card').find(c => /^Assistant usage this month/.test(c.textContent.trim()));
const rows = () => Object.fromEntries([...card().querySelectorAll('.kpi')].map(k => [k.children[0].textContent.trim(), k.children[1].textContent.trim()]));
const note = () => card().querySelector('p.muted').textContent.trim();

test('fault 37: the cost of Claude calls is shown in dollars, and the note does not name another price list', async () => {
  app.click(await app.until(() => app.byText('button', /^Settings$/), 'the Settings button'));
  app.click(await app.until(() => app.$$('.full .chip').find(c => c.textContent.trim() === 'Assistant usage'), 'the usage tab'));
  await app.until(() => card(), 'the usage card');
  const r = rows();
  assert.equal(r['Calls'], '2', 'last month is left out');
  assert.equal(r['Tokens'], '1.650.000');
  // 1.5 million in at $3 + 0.15 million out at $15 = $6.75
  assert.equal(r['Estimated spend'], '$6,75');
  assert.equal(r['Pricing basis'], 'Claude Sonnet: $3 in / $15 out per million tokens');
  assert.doesNotMatch(note(), /Gemini/);
  assert.match(note(), /US dollars/);
});

test('a month with Gemini calls only keeps its own note; a month with both names both price lists', async () => {
  const db = await site('db.js');
  app.db.ai_log = [call('g1', T, 'gemini-2.5-flash', 1000000, 100000)];
  db.requestReload();
  // 1 million in at $0.30 + 0.1 million out at $2.50 = $0.55
  await app.until(() => rows()['Estimated spend'] === '$0,55', 'the Gemini month');
  assert.equal(rows()['Pricing basis'], 'Gemini Flash paid tier');
  assert.match(note(), /Gemini Flash paid pricing/);
  app.db.ai_log = [call('g1', T, 'gemini-2.5-flash', 1000000, 100000), call('u1', T, 'claude-sonnet-4-6', 1000000, 100000)];
  db.requestReload();
  await app.until(() => rows()['Estimated spend'] === '$5,05', 'the month with both');
  assert.equal(rows()['Pricing basis'], 'Claude Sonnet: $3 in / $15 out per million tokens · Gemini Flash paid tier');
  assert.doesNotMatch(note(), /Gemini/);
  await sleep(10);
});
