// Fix 20 and rule 4: money is integer cents, and ONE function turns text into cents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { site, read, ROOT } from './helpers/site.mjs';
import { parseMoney, parseToolMoney, toolMoney, moneyCandidates, applyBps } from '../site/assistant/money.js';
import { normalise } from '../worker/src/normalise.js';

test('parseMoney reads what people and invoices write', () => {
  const cases = [
    ['350.50', 35050], ['350,50', 35050], ['1.234,56', 123456], ['1,234.56', 123456], ['6.500', 650000], ['8,000', 800000],
    ['8k', 800000], ['12,5k', 1250000], ['12.5k', 1250000], ['€ 2 000', 200000], [350.5, 35050], ['2000', 200000], ['0,5', 50],
    ['1.234.567,89', 123456789], ['1,234,567', 123456700], ['3,5', 350], ['10.5', 1050], ['8.000 €', 800000], ['120 euros', 12000],
    ['-120', -12000], [1.005, 101], [0.1 + 0.2, 30], ['abc', null], ['', null], [null, null], ['1.2.3', null], ['12abc', null]
  ];
  for (const [input, cents] of cases) assert.equal(parseMoney(input), cents, JSON.stringify(input));
});

test('the tool format is strict: a plain decimal with a dot', () => {
  assert.equal(parseToolMoney('1500.50'), 150050);
  assert.equal(parseToolMoney('1500'), 150000);
  for (const bad of ['1,500', '1.500,50', '1500.505', '', '€1500', '-5', '1e3']) assert.equal(parseToolMoney(bad), null, bad);
  assert.equal(toolMoney(150050), '1500.50 EUR');
});

test('amounts are found in free text', () => {
  assert.deepEqual([...moneyCandidates('350.50 for the pool guy')], [35050]);
  assert.ok(moneyCandidates('Los García llegan el 3 de julio y se van el 10, 6.500 euros, directo').has(650000));
  assert.ok(moneyCandidates('Weber paid the 2,000 balance by transfer').has(200000));
  assert.ok(moneyCandidates('rent 8k').has(800000));
  assert.ok(moneyCandidates('paid 1 234,56 € today').has(123456));
});

test('the site, the legacy core and the Worker all use that one function', async () => {
  const lib = await site('lib.js');
  const core = await site('assistant-core.js');
  assert.equal(lib.parseMoney, parseMoney, 'lib.js re-exports the same function');
  assert.equal(lib.applyBps, applyBps);
  assert.equal(core.parseMoney('350.50'), 350.5);
  assert.equal(core.parseMoney('1.234,56'), 1234.56);
  // no second implementation anywhere in the shipped code
  const files = ['site', 'site/assistant', 'worker', 'worker/src'].flatMap(d => readdirSync(path.join(ROOT, d)).filter(f => f.endsWith('.js')).map(f => d + '/' + f));
  const defining = files.filter(f => /function parseMoney\s*\(/.test(read(f)));
  assert.deepEqual(defining.sort(), ['site/assistant-core.js', 'site/assistant/money.js']);
  assert.match(read('site/assistant-core.js'), /export function parseMoney\(str\) \{ const c = parseCents\(str\)/, 'the core only wraps the one parser');
  for (const f of files.filter(f => f.startsWith('worker'))) assert.doesNotMatch(read(f), /replace\(\/\\\.\/g, ''\)\.replace\(',', '\.'\)/, f + ' strips dots from a number');
});

test('fix 20: the Worker keeps "350.50" as 350.50 (it used to become 35050)', () => {
  const p = normalise({ kind: 'create_expense', fields: { amount: '350.50', net: '1.234,56', vat: '259,26', rent: '8,000', price: '400', commission_pct: '15.5', vat_pct: '21', guest_count: '6' } });
  assert.equal(p.fields.amount, 350.5);
  assert.equal(p.fields.net, 1234.56);
  assert.equal(p.fields.vat, 259.26);
  assert.equal(p.fields.rent, 8000);
  assert.equal(p.fields.price, 400);
  assert.equal(p.fields.commission_pct, 15.5);
  assert.equal(p.fields.vat_pct, 21);
  assert.equal(p.fields.guest_count, 6);
  assert.equal(normalise({ fields: { amount: 'lots' } }).fields.amount, null);
});
