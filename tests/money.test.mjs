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

// 30 November 2026, stand-in run of case 329: "three hundred and twenty euros, cash" was refused ("the amount 320 does
// not appear in the owner's words"), the model then tried a one-button question, was refused again, and ended with
// "I could not match the amount from your words. Please type it in numbers". Four rounds for nothing. The check that an
// amount was really said by the owner now reads amounts written in words, in English, Spanish and French.
test('an amount written in words counts as said by the owner', async () => {
  const { wordAmounts } = await import('../site/assistant/money.js');
  const cents = t => [...moneyCandidates(t)].sort((a, b) => a - b);
  assert.deepEqual(cents('The pool guy Antonio came to Villa Sol, three hundred and twenty euros, cash'), [32000]);
  assert.deepEqual(cents('two thousand five hundred'), [250000]);
  assert.deepEqual(cents('a hundred euros'), [10000]);
  assert.deepEqual(cents('Pagué a María ciento cincuenta euros en efectivo'), [15000]);
  assert.deepEqual(cents('dos mil quinientos'), [250000]);
  assert.deepEqual(cents('mil doscientos treinta y cuatro'), [123400]);
  assert.deepEqual(cents('veinticinco'), [2500]);
  assert.deepEqual(cents("J'ai payé quatre-vingt-quinze euros par carte"), [9500]);
  assert.deepEqual(cents('soixante-dix-huit'), [7800]);
  assert.deepEqual(cents('mille neuf cent quatre-vingt-dix-neuf'), [199900]);
  assert.deepEqual(cents('six cent soixante et onze'), [67100]);
  assert.deepEqual(cents('Paid Bob 280 cash and María one hundred'), [10000, 28000], 'figures and words in one message');
  // strict on purpose: what is not clearly an amount is not one
  assert.deepEqual(wordAmounts('two fifty'), [2, 50], '"two fifty" is not read as 250');
  for (const none of ['the other one', 'I paid once and that is it', 'un plombier est venu', 'una vez', 'a grand piano', 'one of them']) assert.deepEqual(wordAmounts(none), [], none);
});

// An attack on the reading of amounts in words (2 December 2026) found sentences read wrongly: sums across sentences,
// "twelve hundred", "2 mil quinientos", millions, "mil gracias", "per cent", "three nights". What a sentence says now:
test('amounts in words: sentence ends, teens and figures before a hundred or a thousand, millions, and what is not money', async () => {
  const { wordAmounts } = await import('../site/assistant/money.js');
  const cases = [
    ['Paid the plumber at Can Roca three hundred. Twenty for the parts, cash.', [300, 20]],
    ['Anna Smith paid two thousand, two thousand still to come', [2000, 2000]], ['two hundred two hundred', [200, 200]],
    ['twelve hundred and fifty for the new pump', [1250]], ['fifteen hundred for the pump', [1500]], ['twenty five hundred', [2500]], ['douze cents', [1200]],
    ['Le he pagado al fontanero 2 mil quinientos por la caldera', [2500]], ['3 mil doscientos', [3200]], ['2 thousand 500', [2500]], ['Paid the builder 3 hundred', [300]], ['1 hundred and 50', [150]],
    ['one million two hundred thousand', [1200000]], ['un millón doscientos mil', [1200000]], ['two million', [2000000]],
    ['mil gracias', []], ['mille mercis', []], ['a thousand thanks', []], ['not a cent more', []], ['every cent', []], ['veinte por ciento', []], ['twenty per cent', []], ['three nights at Can Roca', []], ['twenty guests', []],
    ['Pagué once euros al jardinero', [11]], ['three hundred and twenty euros', [320]], ['mil quinientos', [1500]], ['quatre-vingt-dix-sept', [97]], ['soixante et onze', [71]], ['a grand piano', []], ['two grand', [2000]]
  ];
  for (const [said, want] of cases) assert.deepEqual(wordAmounts(said), want, said);
});
