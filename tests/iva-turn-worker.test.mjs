// (4/24) James, 5 December 2026: THE rule for the base, IVA and rate of an expense in the chat on live (/ai/intake, the
// shared core site/assistant-core.js finalize, the rule in site/assistant/invoices.js figuresTurn, totalByHand and
// figuresFor), rounds 4 to 10 (rounds 9-10 at the end: the model's figures are his only when his words carry them; the figures as read come back only through the question "Which base and IVA?"). Round 7 replaced the figures remembered per total (round 4 to 6: offers, 'kept', his
// last figures) with ONE HELD SET of his base, IVA and rate and ONE TEST (they fit the total, or none):
// HELD: as read, then each one his words carry; at a total that stays, the model's reading of his message (round 8:
//     "the IVA is as printed", 110 + 11 worked out from "the IVA was 10%"); with a total that moves, the figures as
//     read when the model gives both back ("everything as printed", round 8); a rate he states (a percentage in his
//     words, round 8); the model's rate when it goes with the held base and IVA, or with an IVA or a base alone at the
//     total that stays. A new total never empties them.
// BESIDE A TOTAL: the held figures when they fit it; beside the total as read, the figures as read while unchanged;
//     otherwise none (null, never 0) with his stated rate, the card saying why. A message that leaves held figures that
//     do not make the total that stays asks "Is the total X?" once; a base or an IVA he corrects while it is open is
//     made at the total as it stood (round 8, ivaStood).
// (d) a rate in his own words counts as his in any message of a typed expense, the first one too.
// Every message is played twice: the model returning the complete draft the [STATE] prompt shows it, with his change
// ('complete'), and only what changed ('changed'). Rows marked GUARD give on the code before (live, v70) what they give
// now, and must keep doing so; the round blocks fail on the round before. Screens, Confirm and the accountant's file:
// iva-turn-e2e.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNet, call, intakeBody, toolReply } from './helpers/worker.mjs';
import { MODES, stateDraft, played } from './helpers/model-draft.mjs';

// imported as a whole, so that this file still runs on the code before (where the rule does not exist)
const inv = await import('../site/assistant/invoices.js');

const toolName = body => body && body.tools && body.tools[0] && body.tools[0].name;
const base = { vendor: 'Endesa', category: 'electricity', house_id: 'h1', date: '2026-11-20', method: 'transfer', invoice_number: 'FE-9', description: 'Electricity' };
const IMAGE = { mime: 'image/jpeg', data: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==' };
// one message of his. change: the fields the model gives (a function: the whole record it returns, from the [STATE]
// draft); more: other parts of the model's answer (revises_draft false: a new record)
async function turn(mode, words, change, extra, more) {
  const net = fakeNet({ model: body => {
    if (toolName(body) !== 'file_record') return toolReply({ candidates: [] });
    const fields = typeof change === 'function' ? change(stateDraft(body)) : played(mode, body, change);
    return toolReply(Object.assign({ kind: 'create_expense', revises_draft: true, reply: '', summary: 'Expense', done: true, confidence: 0.95, fields, field_sources: [], unresolved: [] }, more || {}));
  } });
  try {
    const r = await call('/ai/intake', intakeBody(words, extra || {}));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json;
  } finally { net.restore(); }
}
const nul = x => x === undefined ? null : x;
const split = p => [p.fields.amount, nul(p.fields.net), nul(p.fields.vat), nul(p.fields.vat_pct)];
// a conversation: each message after the first goes with the state the last answer gave and the thread so far.
// o.tap: the button he taps (the field asked); o.image: a photo with the message; o.more: as in turn
function chat(mode) {
  let last = null; const thread = [];
  const say = async (words, change, o) => {
    o = o || {}; thread.push({ role: 'user', text: words });
    const extra = Object.assign({ messages: thread.slice() }, last ? { state: last.state } : {}, o.tap ? { answerField: last.state.field || 'amount', answerValue: o.tap } : {}, o.image ? { image: IMAGE } : {});
    last = await turn(mode, words, change, extra, o.more);
    thread.push({ role: 'assistant', text: last.proposal.question ? last.proposal.question.text : '(showed a card to confirm: ' + (last.proposal.summary || '') + ')' });
    return last.proposal;
  };
  return { say, state: () => last.state };
}
const read121 = Object.assign({ amount: 121, net: 100, vat: 21, vat_pct: 21 }, base);
const opened = async mode => { const c = chat(mode); assert.deepEqual(split(await c.say('Endesa invoice 121, base 100, IVA 21', read121)), [121, 100, 21, 21]); return c; };

for (const mode of MODES) {
  // (a) the total stays and the model works out a new base and IVA that make it: taken, with the rate that goes with them
  test(mode + ' GUARD (a): the total stays; a base and IVA the model works out that make it are taken, with the rate that goes with them (R1 R2 R4 R6 of the check of round 3)', async () => {
    for (const [words, change, want] of [
      ['the IVA was 10%, not 21%', { net: 110, vat: 11, vat_pct: 10 }, [121, 110, 11, 10]],
      ['there is no IVA on this one', { net: 121, vat: 0, vat_pct: 0 }, [121, 121, 0, 0]],
      ['the base was 110, not 100', { net: 110, vat: 11, vat_pct: 10 }, [121, 110, 11, 10]],
      ['the IVA was 11 euros', { net: 110, vat: 11, vat_pct: 10 }, [121, 110, 11, 10]]
    ]) {
      const p = await (await opened(mode)).say(words, change);
      assert.equal(p.question, null, words + ': nothing to ask (round 3 asked about a mismatch it made itself): ' + JSON.stringify(p.question));
      assert.deepEqual(split(p), want, words + ' (round 3 put back the base and IVA as read)');
    }
    // read with no base or IVA: "it has IVA at 21% in it", the model works them out
    const c = chat(mode);
    await c.say('Pool SL invoice 242', Object.assign({}, base, { amount: 242, vendor: 'Pool SL' }));
    assert.deepEqual(split(await c.say('it has IVA at 21% in it', { net: 200, vat: 42, vat_pct: 21 })), [242, 200, 42, 21], 'round 3 left them empty (R3)');
  });

  // (a) the total stays and the model brings back figures read with another total: not taken
  test(mode + ' (a): after the total became 125, base, IVA and rate the model brings back from 121 are not taken (A6 of the check of round 3)', async () => {
    const c = await opened(mode);
    assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null], 'a third total: null, never 0');
    const card = await c.say('paid by card', { method: 'card', net: 100, vat: 21, vat_pct: 21 });
    assert.equal(card.fields.method, 'card');
    assert.deepEqual(split(card), [125, null, null, null], '100 + 21 do not make 125, and 21 % goes with no base and IVA (round 3 put the rate back)');
    assert.deepEqual(split(await c.say('the invoice number is FE-10', { invoice_number: 'FE-10', vat_pct: 21 })), [125, null, null, null], 'a rate alone the model adds: not taken');
    // (round 12) 103,31 + 21,69 is 21 % of 125 as a supplier rounds it (21 % of 103,31 is 21,6951): the rate as read goes
    // with them (round 11 wanted the IVA to the cent, and no 21 % split of 125 exists to the cent)
    assert.deepEqual(split(await c.say('the base is 103,31 and the IVA 21,69', { net: 103.31, vat: 21.69 })), [125, 103.31, 21.69, 21], 'his own, that make it: taken');
  });

  // (b) "Is the total X?" after his base or IVA: the figure offered carries what it was worked out from
  // round 7 (decision 4/24: the accountant's file never shows a base and an IVA that do not make the total): 121 tapped,
  // the total as it stood, leaves his base and IVA empty beside it (they make 131; the card says so). Live wrote them
  // beside 121, flagged. The 131 rows are GUARD rows.
  test(mode + ' GUARD (b): "the base was 110, not 100", "Is the total 131 €?": 131 tapped gives base 110; 121 tapped leaves base and IVA empty (R7 P11 of the check of round 3)', async () => {
    for (const [words, change, ask, tap131, tap121] of [
      ['the base was 110, not 100', { net: 110 }, /The base of 110 € and the IVA of 21 € make 131 €, not 121 €\. Is the total 131 €\?$/, [131, 110, 21, 21], [121, null, null, null]],
      ['the IVA was 31 euros', { vat: 31 }, /The base of 100 € and the IVA of 31 € make 131 €, not 121 €\. Is the total 131 €\?$/, [131, 100, 31, 21], [121, null, null, null]]
    ]) {
      for (const [tap, want] of [['131', tap131], ['121', tap121]]) {
        const c = await opened(mode);
        const q = await c.say(words, change);
        assert.ok(q.question && q.question.field === 'amount', words + ': asked: ' + JSON.stringify(q.question));
        assert.match(q.question.text, ask);
        assert.deepEqual(q.question.options.map(o => o.id), ['131', '121']);
        assert.deepEqual(split(await c.say(tap, null, { tap })), want, words + ', ' + tap + ' tapped (round 3 brought back the figures as first read)');
        assert.deepEqual(split(await c.say('paid by card', { method: 'card' })), want, words + ', ' + tap + ' tapped, then another line: nothing changes');
      }
    }
  });

  test(mode + ' (b): the figure offered, typed again after a typo, brings back the figures it was worked out from', async () => {
    const c = await opened(mode);
    await c.say('the base was 110, not 100', { net: 110 });
    assert.deepEqual(split(await c.say('131', null, { tap: '131' })), [131, 110, 21, 21]);
    assert.deepEqual(split(await c.say('sorry, the total was 1310', { amount: 1310 })), [1310, null, null, null], 'a typo: null');
    assert.deepEqual(split(await c.say('no, 131', { amount: 131 })), [131, 110, 21, 21], 'his base 110 comes back with 131, not the 100 first read');
    // after the question, the offer he turned down (121 with his base 110) is gone (round 4 kept 110 + 21 beside 121, a
    // base and IVA that do not make it); and he said the base was 110, not 100: the 100 as read never comes back
    // (round 6: check of round 5, B). Base and IVA are left empty for him to give.
    assert.deepEqual(split(await c.say('the total was 121 after all', { amount: 121 })), [121, null, null, null], 'the total as read, but he corrected the base as read: none');
  });

  // round 5 (check of round 4, B: V2, V3, N2): an offered total counts only as the answer to its question. Afterwards
  // only the new total he chose stays offered; one he turned down, whose IVA he then called his mistake, never brings
  // that IVA back (round 4 wrote 12100/10000/3100, base + IVA 131 beside 121, into the accountant's file).
  test(mode + ' (b): an offer he turned down never comes back: IVA 31 said, 121 tapped, "IVA 21 is right", a typo, then 121 or 131', async () => {
    for (const [last, change, want] of [['sorry, 121 as on the invoice', { amount: 121 }, [121, 100, 21, 21]], ['the total was 131 though', { amount: 131 }, [131, null, null, null]]]) {
      const c = await opened(mode);
      const q = await c.say('the IVA was 31 euros', { vat: 31 });
      assert.ok(q.question && q.question.field === 'amount', 'asked: ' + JSON.stringify(q.question));
      assert.deepEqual(q.question.options.map(o => o.id), ['131', '121']);
      assert.deepEqual(split(await c.say('121', null, { tap: '121' })), [121, null, null, null], 'the total as it stood: 100 + 31 do not make it, so none (round 7; the card says they make 131)');
      assert.deepEqual(split(await c.say('my mistake, IVA 21 is right', { vat: 21 })), [121, 100, 21, 21]);
      assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null]);
      assert.deepEqual(split(await c.say(last, change)), want, last + ': the total as read gives the figures as read; any other total, none');
    }
  });

  // a clearer photo of the same invoice, read as a correction of its card: read, not set by hand
  test(mode + ' GUARD: a clearer photo of the same invoice while its card is open keeps the base and IVA read off it (Q1 Q2 of the check of round 3)', async () => {
    for (const [change, want] of [[{ amount: 131, net: 110 }, [131, 110, 21, 21]], [{ amount: 131, net: 108.26, vat: 22.74 }, [131, 108.26, 22.74, 21]]]) {
      const c = chat(mode);
      assert.deepEqual(split(await c.say('(photo)', read121, { image: true })), [121, 100, 21, 21]);
      const p = await c.say('this photo is clearer', change, { image: true });
      assert.deepEqual(split(p), want, 'round 3 emptied them: 131/null/null/null');
      assert.equal(p.question, null);
    }
  });

  // (d) a rate in his own words, in the first message of a typed expense
  test(mode + ' GUARD (d): "Plumber 300 with IVA 21% included", then "no, it was 350": his 21 % stays (probe 5 of the check of round 3)', async () => {
    const plumber = Object.assign({}, base, { vendor: 'Toni Fontanero', category: 'maintenance_repairs', invoice_number: null, description: 'Plumber' });
    const c = chat(mode);
    assert.deepEqual(split(await c.say('Plumber 300 with IVA 21% included', Object.assign({ amount: 300, vat_pct: 21 }, plumber))), [300, null, null, 21]);
    assert.deepEqual(split(await c.say('no, it was 350', { amount: 350 })), [350, null, null, 21], 'round 3 dropped it');
  });

  test(mode + ' (d): his rate in the first message stays with a new total; the base and IVA worked out for the old one go', async () => {
    const plumber = Object.assign({}, base, { vendor: 'Toni Fontanero', category: 'maintenance_repairs', invoice_number: null, description: 'Plumber' });
    const c = chat(mode);
    assert.deepEqual(split(await c.say('Plumber 363 with IVA 21% included', Object.assign({ amount: 363, net: 300, vat: 63, vat_pct: 21 }, plumber))), [363, 300, 63, 21]);
    assert.deepEqual(split(await c.say('no, it was 350', { amount: 350 })), [350, null, null, 21], 'the code before kept 300 + 63 beside 350');
    assert.deepEqual(split(await c.say('paid in cash', { method: 'cash' })), [350, null, null, 21]);
  });

  // (e) his own base and IVA that make a new total, no rate
  test(mode + ' GUARD (e): "total 242, base 200, IVA 42": his base and IVA, and the rate beside them, which goes with them', async () => {
    const c = await opened(mode);
    assert.deepEqual(split(await c.say('the total was 242, base 200, IVA 42', { amount: 242, net: 200, vat: 42 })), [242, 200, 42, 21]);
    assert.deepEqual(split(await c.say('paid by card', { method: 'card' })), [242, 200, 42, 21]);
  });

  test(mode + ' (e): "total 220, base 200, IVA 20": the rate beside them does not go with them and is left empty; a rate he states is his', async () => {
    assert.deepEqual(split(await (await opened(mode)).say('the total was 220, base 200, IVA 20', { amount: 220, net: 200, vat: 20 })), [220, 200, 20, null], 'the code before kept 21 % beside an IVA of 10 %');
    assert.deepEqual(split(await (await opened(mode)).say('the total was 220, base 200, IVA 20, IVA at 10%', { amount: 220, net: 200, vat: 20, vat_pct: 10 })), [220, 200, 20, 10]);
  });

  // (f) the rate he states in other words and languages
  test(mode + ' (f): a rate he states with a new total in Spanish, French or German is his; base and IVA read for 121 go (C2 of the check of round 3)', async () => {
    for (const words of ['el total era 110, IVA al 10%', 'el total era 110, IVA al 10 %', 'el total era 110 con el IVA del 10', 'le total était 110, TVA à 10 %', 'le total était 110, TVA a 10', 'die Summe war 110, 10 % MwSt', 'total 110, 10 per cent VAT']) {
      assert.deepEqual(split(await (await opened(mode)).say(words, { amount: 110, vat_pct: 10 })), [110, null, null, 10], words);
    }
  });

  // a new expense the model files under another one's question: its own figures
  test(mode + ' GUARD: a new expense typed under another expense\'s "Which villa?" keeps its own base, IVA and rate (C1 of the check of round 3)', async () => {
    const c = chat(mode);
    const q = await c.say('Endesa invoice', Object.assign({}, read121, { house_id: null }));
    assert.equal(q.question && q.question.field, 'house_id');
    const gas = { amount: 242, net: 200, vat: 42, vat_pct: 21, vendor: 'Gas SL', category: 'gas', house_id: 'h1', date: '2026-11-21', method: 'card' };
    const p = await c.say('also the gas bill for Blau, 242 with IVA 42', () => Object.assign({}, gas), { more: { revises_draft: false } });
    assert.equal(p.fields.vendor, 'Gas SL');
    assert.deepEqual(split(p), [242, 200, 42, 21], 'round 3 emptied them: 242/null/null/null');
    // the same payee, its total given under "How much was it?" with revises_draft false: the same expense, not a new one
    const d = chat(mode);
    const how = await d.say('Endesa invoice, base 100, IVA 21', Object.assign({}, read121, { amount: null }));
    assert.equal(how.question && how.question.field, 'amount');
    const ans = await d.say('the total on it is 121 euros, and it was paid by card', { amount: 121, method: 'card' }, { more: { revises_draft: false } });
    assert.deepEqual(split(ans), [121, 100, 21, 21], 'base + IVA as read make it: they stay');
  });
}

test('(f) rateSaid: "IVA del 10", "IVA al 10 %", "TVA a 10" are rates; "el IVA de 21" may be euros', () => {
  assert.equal(typeof inv.rateSaid, 'function', 'rateSaid in site/assistant/invoices.js');
  for (const [words, pct, want] of [
    ['el total era 110 con el IVA del 10', 10, true], ['IVA del 21 por ciento', 21, true], ['el total era 110, IVA al 10 %', 10, true],
    ['le total était 110, TVA a 10', 10, true], ['le total était 110, TVA au 10', 10, true], ['el IVA de 21', 21, false], ['total 130, IVA 21', 21, false],
    ['IVA del 10', 21, false]
  ]) assert.equal(inv.rateSaid(words, pct), want, words + ' / ' + pct);
});

test('the rule itself, one place: figuresTurn (a) and (e), totalByHand (b) with the figures an offered total carries', () => {
  assert.equal(typeof inv.figuresTurn, 'function', 'figuresTurn in site/assistant/invoices.js');
  assert.equal(typeof inv.rateFits, 'function', 'rateFits in site/assistant/invoices.js');
  const before = { amount: 121, net: 100, vat: 21, vat_pct: 21 }, asRead = { amount: 121, net: 100, vat: 21, vat_pct: 21 };
  const run = (fresh, opts, b, r) => { const m = Object.assign({}, b || before); for (const k of Object.keys(fresh)) if (fresh[k] !== null && fresh[k] !== undefined && fresh[k] !== '') m[k] = fresh[k]; inv.figuresTurn(m, b || before, fresh, r || asRead, opts); return [m.amount, m.net, m.vat, m.vat_pct]; };
  const said = (...c) => ({ said: x => c.includes(x) });
  assert.deepEqual(run({ net: 110, vat: 11, vat_pct: 10 }), [121, 110, 11, 10], '(a) they make the total; the rate goes with them');
  assert.deepEqual(run({ amount: 121, net: 110, vat: 11, vat_pct: 10 }), [121, 110, 11, 10], '(a) the same, the total repeated');
  assert.deepEqual(run({ net: 110 }, said(11000)), [121, null, null, null], '(a) his base that does not make it: held (the chat then asks "Is the total 131?"), none beside 121 (round 7)');
  { const m = Object.assign({}, before, { net: 110 }); const h = inv.figuresTurn(m, before, { net: 110 }, asRead, said(11000)); assert.deepEqual(h, { net: 110, vat: 21, vat_pct: 21 }, '...his base 110 is held with the IVA 21'); }
  assert.deepEqual(run({ net: 110 }), [121, null, null, null], '(a) the model\'s base at the total that stays, not in his words ("the base is as on the quote"): held, as on live, so a figure he takes back without a number never stays (round 8; round 7 kept 100 + 21); none beside 121, and the chat asks "Is the total 131?"');
  { const m = Object.assign({}, before, { net: 110 }); const h = inv.figuresTurn(m, before, { net: 110 }, asRead, {}); assert.deepEqual(h, { net: 110, vat: 21, vat_pct: 21 }, '...held with the IVA 21'); }
  assert.deepEqual(run({ amount: 131, net: 108.26, vat: 22.74 }), [131, null, null, null], '(4/24) a base and IVA the model works out for a total he sets are not his: none beside it');
  // rounds 9-10 (checks of rounds 8-9): the figures as read the model gives back in place of his are never taken unasked,
  // whatever his words: the chat asks which (opts.onPick), and until he picks, and after that question (opts.asked), his
  // figures stand; words that point back to them (opts.back) ask it once more
  const mine110 = Object.assign({}, asRead, { held: { net: 110, vat: 11, vat_pct: 10 } }), at125 = { amount: 125, net: null, vat: null, vat_pct: null };
  { let picked = null; assert.deepEqual(run({ amount: 121, net: 100, vat: 21 }, { back: true, onPick: p => { picked = p; } }, at125, mine110), [121, 110, 11, 10], '(round 10) "forget all that, everything as printed" (or "forget my last message, it is 121"): his figures stand while asked (round 8 and 9 took the figures as read)');
    assert.ok(picked, '...and the chat asks which'); }
  { let picked = null; run({ amount: 121, net: 100, vat: 21 }, { back: true, asked: true, onPick: p => { picked = p; } }, at125, mine110); assert.ok(picked, '(round 10) after the question, words that point back ask it once more'); }
  { let picked = null; assert.deepEqual(run({ amount: 121, net: 100, vat: 21 }, { onPick: p => { picked = p; } }, at125, mine110), [121, 110, 11, 10], '(round 9) "no, 121" and the model fills the empty base and IVA from the invoice: his figures stand (round 8 wrote 100 + 21)');
    assert.deepEqual(picked && [picked.shown.mine.net, picked.shown.mine.vat, picked.shown.read.net, picked.shown.read.vat, picked.read.vat_pct], [110, 11, 100, 21, 21], '...and the chat asks which: his 110 + 11, or 100 + 21 as read with their 21 %'); }
  { let picked = null; assert.deepEqual(run({ amount: 121, net: 100, vat: 21 }, { asked: true, onPick: p => { picked = p; } }, at125, mine110), [121, 110, 11, 10], '(round 9) after that question his figures stand'); assert.equal(picked, null, '...and it is not asked again'); }
  { let picked = null; run({ amount: 131, net: 100, vat: 21 }, { onPick: p => { picked = p; } }, at125, mine110); assert.equal(picked, null, '(round 9) at a total neither makes, nothing to ask'); }
  assert.deepEqual(run({ amount: 131, net: 108.26, vat: 22.74, vat_pct: 21 }, {}, { amount: 131, net: null, vat: null, vat_pct: null }), [131, null, null, null], '(round 9, check B C1) at a total he set, the base and IVA the model works out one message later, where the draft shows none: not taken (round 8 took them)');
  assert.deepEqual(run({ amount: 242, net: 200, vat: 42, vat_pct: 21 }, { rateNow: 21 }, { amount: 242, net: null, vat: null, vat_pct: 21 }), [242, null, null, 21], '(round 9, check B T242R twice) the model\'s arithmetic never replaces the base and IVA held (100 + 21 as read)');
  assert.deepEqual(run({ net: 200, vat: 42, vat_pct: 21 }, { rateNow: 21 }, { amount: 242, net: null, vat: null, vat_pct: null }, { amount: 242, net: null, vat: null, vat_pct: null }), [242, 200, 42, 21], '(GUARD) none held: worked out from the rate he states and the total that stays, checked by the code: taken, as on live');
  assert.deepEqual(run({ net: 200, vat: 41, vat_pct: 21 }, { rateNow: 21 }, { amount: 242, net: null, vat: null, vat_pct: null }, { amount: 242, net: null, vat: null, vat_pct: null }), [242, null, null, 21], '(round 9) ...not when they do not make it at that rate');
  // round 10: words that may point back to the figures as read (they only ever lead to the question, so broad on purpose)
  if (inv.backSaid) {
    for (const t of ['as printed', 'forget what I said about the IVA', 'el IVA es el de la factura', 'the IVA as on the invoice', 'the original figures', 'la TVA comme sur la facture', 'die MwSt wie auf der Rechnung', 'de btw zoals op de factuur', 'olvida lo que dije', 'oublie ce que j\'ai dit', 'vergiss was ich gesagt habe', 'vergeet wat ik zei', 'forget my last message, it is 121'])
      assert.equal(inv.backSaid(t), true, t);
  }
  assert.deepEqual(run({ vat: 11, vat_pct: 10 }, said(1100), { amount: 121, net: null, vat: 21, vat_pct: 21 }, { amount: 121, net: null, vat: 21, vat_pct: 21 }), [121, null, 11, 10], '(round 8) his IVA alone with the model\'s rate that makes the total: kept (IVA 11 at 10 % of 110 = 121)');
  assert.deepEqual(run({ vat_pct: 10 }), [121, 100, 21, 21], '(a) a rate that does not go with them and is not his: not taken');
  assert.deepEqual(run({ vat_pct: 10 }, { rateNow: 10 }), [121, 100, 21, 10], '(a) his rate: taken');
  assert.deepEqual(run({ amount: 220, net: 200, vat: 20 }, said(20000, 2000)), [220, 200, 20, null], '(e) his base and IVA; 21 % does not go with them');
  assert.deepEqual(run({ amount: 242, net: 200, vat: 42 }, said(20000, 4200)), [242, 200, 42, 21], '(e) 21 % goes with them');
  assert.deepEqual(run({ amount: 125 }, { rate: 10 }), [125, null, null, 10], '(c) a third total, his rate kept');
  assert.equal(inv.rateFits(108.26, 22.73, 21), true); assert.equal(inv.rateFits(100, 21, 10), false); assert.equal(inv.rateFits(null, 21, 21), false);
  // (b) "Is the total X?" after his base 110: his figures held go beside the total they fit (round 7: held, not offers)
  const offered = Object.assign({}, asRead, { held: { net: 110, vat: 21, vat_pct: 21 } });
  const tap = (amount, rateNow) => { const f = { amount, net: 110, vat: 21, vat_pct: 21 }; inv.totalByHand(f, { amount: null, net: 110, vat: 21, vat_pct: 21 }, offered, { rate: 10, rateNow }); return [f.amount, f.net, f.vat, f.vat_pct]; };
  assert.deepEqual(tap(131), [131, 110, 21, 21], 'exactly those beside it, never the figures as first read (an earlier rate of his does not change them)');
  assert.deepEqual(tap(121), [121, null, null, 10], 'the other figure, the total as it stood: 110 + 21 do not make it, so none, with his rate (round 7; the card says what they make)');
  assert.deepEqual(tap(125), [125, null, null, 10], 'a third total');
});

// rounds 6 and 7 (checks of round 5, B): his figures held. A base and IVA he gives stay held through a typo total, so
// that total again finds them, never the figures as read he corrected (round 5 wrote 12100/10000/2100 after "the base
// was 110 and the IVA 11", 125, 121) nor an offer's figures he changed since (round 5 wrote 13100/11000/2100 after 131
// tapped with base 110, then "base 100 and IVA 31", 135, 131). Each fails on round 5.
for (const mode of MODES) {
  test(mode + ' (f): his base and IVA at the total, a typo, then that total again: his figures, never those as read (P1 P2 P3 R1)', async () => {
    for (const [words, change, want, typo, photo] of [
      ['the base was 110 and the IVA 11', { net: 110, vat: 11 }, [121, 110, 11, 21], [125, null, null, null], true],
      ['IVA at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }, [121, 110, 11, 10], [125, null, null, 10], true],
      ['the base was 110 and the IVA 11', { net: 110, vat: 11 }, [121, 110, 11, 21], [125, null, null, null], false],
      ['the IVA was 10%, not 21%', { net: 110, vat: 11, vat_pct: 10 }, [121, 110, 11, 10], [125, null, null, 10], false]
    ]) {
      const c = chat(mode);
      assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Endesa invoice 121, base 100, IVA 21', read121, photo ? { image: true } : {})), [121, 100, 21, 21]);
      assert.deepEqual(split(await c.say(words, change)), want, words);
      assert.deepEqual(split(await c.say('the total was ' + typo[0], { amount: typo[0] })), typo, words + ', a typo');
      assert.deepEqual(split(await c.say('no, 121', { amount: 121 })), want, words + ', then 121 again: his figures (round 5 brought back 100 + 21 as read)');
    }
  });

  test(mode + ' (f): the total he chose in "Is the total X?", then his own base and IVA at it, a typo, then that total again: his last figures (K3 K3c K10)', async () => {
    for (const [first, fc, at131, words, change, want] of [
      ['the base was 110, not 100', { net: 110 }, [131, 110, 21, 21], 'sorry: base 100 and IVA 31', { net: 100, vat: 31 }, [131, 100, 31, 21]],
      ['the IVA was 31 euros', { vat: 31 }, [131, 100, 31, 21], 'actually base 110 and IVA 21', { net: 110, vat: 21 }, [131, 110, 21, 21]],
      ['the base was 110, not 100', { net: 110 }, [131, 110, 21, 21], 'the IVA was 10%, base 119,09 and IVA 11,91', { net: 119.09, vat: 11.91, vat_pct: 10 }, [131, 119.09, 11.91, 10]]
    ]) {
      const c = await opened(mode);
      const q = await c.say(first, fc);
      assert.deepEqual(q.question.options.map(o => o.id), ['131', '121'], first + ': asked');
      assert.deepEqual(split(await c.say('131', null, { tap: '131' })), at131, first + ', 131 tapped');
      assert.deepEqual(split(await c.say(words, change)), want, words);
      assert.deepEqual(split(await c.say('the total was 135', { amount: 135 })), [135, null, null, want[3] === 10 ? 10 : null], words + ', a typo');
      assert.deepEqual(split(await c.say('no, 131', { amount: 131 })), want, words + ', then 131 again: his last figures (round 5 brought back the offer\'s)');
    }
  });

  test(mode + ' (f): an IVA he took back never comes back with its total: IVA 31 said, 131 tapped, "IVA 21, total 121", then 131 (K1b)', async () => {
    const c = await opened(mode);
    await c.say('the IVA was 31 euros', { vat: 31 });
    assert.deepEqual(split(await c.say('131', null, { tap: '131' })), [131, 100, 31, 21]);
    assert.deepEqual(split(await c.say('no sorry, IVA 21, total 121 as on the invoice', { amount: 121, vat: 21 })), [121, 100, 21, 21]);
    assert.deepEqual(split(await c.say('the total was 131', { amount: 131 })), [131, null, null, null], 'none: the 31 he took back never comes back (round 5 wrote 13100/10000/3100)');
  });

  // check of round 5 (A minor, B Q2 S1): a reply that does not answer "Is the total X?", or Skip, keeps its offers
  test(mode + ' (b): a reply that leaves "Is the total X?" open, or Skip, keeps the figures offered: 131 typed after it gives base 110 (Q2 S1)', async () => {
    for (const [words, change, o] of [['it was paid by card', { method: 'card' }, {}], ['skip', null, { tap: '__skip' }]]) {
      const c = await opened(mode);
      const q = await c.say('the base was 110, not 100', { net: 110 });
      assert.equal(q.question.field, 'amount');
      const p = await c.say(words, change, o);
      assert.equal(p.fields.amount, null, words + ': the question stays open');
      assert.deepEqual(split(await c.say('the total is 131', { amount: 131 })), [131, 110, 21, 21], words + ', then 131: the figure offered, with base 110 (round 5 emptied them)');
    }
  });
}

// round 7 (checks of round 6, A and B): one held set of figures, one test (they fit the total, or none). After Skip,
// figures he gives then are his (round 6 brought back the skipped offer's IVA 31); his own base and IVA that make a new
// total stay (round 6 emptied 110 + 11 beside 121); a rate he states at a typo total is his when the total comes back
// (round 6 brought back the rate held); his base and IVA given again at a typo total stay for the right one (round 6
// emptied them). Each fails on round 6.
for (const mode of MODES) {
  test(mode + ' round 7: after Skip, the base and IVA he gives then go beside the total they make (A: S1 S2)', async () => {
    for (const [first, fc, words, change, want] of [
      ['the IVA was 31 euros', { vat: 31 }, 'sorry, base 100 and IVA 21 as printed', { net: 100, vat: 21 }, [121, 100, 21, 21]],
      ['the base was 110, not 100', { net: 110 }, 'base 110 and IVA 11', { net: 110, vat: 11 }, [121, 110, 11, 21]]
    ]) {
      const c = await opened(mode);
      const q = await c.say(first, fc);
      assert.equal(q.question && q.question.field, 'amount', first + ': asked');
      await c.say('skip', null, { tap: '__skip' });
      await c.say(words, change);
      assert.deepEqual(split(await c.say('the total is 121', { amount: 121 })), want, first + ', Skip, ' + words + ', 121 (round 6 wrote the skipped offer\'s figures)');
    }
  });

  test(mode + ' round 7: his own base and IVA that make a new total stay beside it (A: L1 L3)', async () => {
    const c = await opened(mode);
    await c.say('the base was 110, not 100', { net: 110 });
    assert.deepEqual(split(await c.say('131', null, { tap: '131' })), [131, 110, 21, 21]);
    await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    assert.deepEqual(split(await c.say('the total is 121', { amount: 121 })), [121, 110, 11, 21], '110 + 11 make 121 (round 6 wrote none)');
    const d = await opened(mode);
    await d.say('the base was 110, not 100', { net: 110 });
    assert.deepEqual(split(await d.say('121', null, { tap: '121' })), [121, null, null, null], '121 tapped: 110 + 21 do not make it');
    assert.deepEqual(split(await d.say('the total is 131', { amount: 131 })), [131, 110, 21, 21], '110 + 21 make 131 (round 6 wrote none)');
  });

  test(mode + ' round 7: a rate he states at a typo total is his when the right total comes back (B: O1 O5)', async () => {
    const c = await opened(mode);
    await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    assert.deepEqual(split(await c.say('the total was 125, IVA at 10%', { amount: 125, vat_pct: 10 })), [125, null, null, 10]);
    assert.deepEqual(split(await c.say('sorry, 121', { amount: 121 })), [121, 110, 11, 10], 'his 10 % (round 6 wrote 21)');
    const d = await opened(mode);
    assert.deepEqual(split(await d.say('the IVA rate was 10%', { vat_pct: 10 })), [121, 100, 21, 10]);
    assert.deepEqual(split(await d.say('total 1210 and IVA 21% after all', { amount: 1210, vat_pct: 21 })), [1210, null, null, 21]);
    assert.deepEqual(split(await d.say('no, 121', { amount: 121 })), [121, 100, 21, 21], 'his 21 % again (round 6 wrote the 10 he took back)');
  });

  test(mode + ' round 7: his base and IVA given again at a typo total stay for the right total (B: H1 H4)', async () => {
    const c = await opened(mode);
    await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null]);
    assert.deepEqual(split(await c.say('and yes, the IVA was 11', { vat: 11 })), [125, null, null, null]);
    assert.deepEqual(split(await c.say('sorry, the total was 121', { amount: 121 })), [121, 110, 11, 21], 'H1: round 6 wrote none');
    const d = await opened(mode);
    await d.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    await d.say('the total was 125', { amount: 125 });
    assert.deepEqual(split(await d.say('base 110 and IVA 11, as I said', { net: 110, vat: 11 })), [125, null, null, null], 'they make 121, not 125: none beside 125');
    assert.deepEqual(split(await d.say('sorry, the total was 121', { amount: 121 })), [121, 110, 11, 21], 'H4: round 6 wrote none');
  });
}

// round 8 (checks of round 7, A and B): a figure he takes back without a number never stays. At a total that stays the
// model's reading of his message is taken, as on live ("the IVA is as printed" asks "Is the total 131?" again, round 7
// kept the IVA 11 he took back); "forget all that, everything as printed" with the total gives the figures as read
// (round 7 kept 110 + 11); a percentage in his words is his rate ("sorry, the rate is 21% after all": round 7 kept 10);
// an IVA alone that makes the total with the model's rate stays (round 7 emptied it); a base or an IVA he corrects while
// "Is the total X?" is open is made at the total as it stood (round 7 and live dropped it). Each fails on round 7.
const readVat = Object.assign({ amount: 121, net: null, vat: 21, vat_pct: 21 }, base);
for (const mode of MODES) {
  test(mode + ' round 8: a base or an IVA taken back without a number, at the total that stays: asked again, never kept (A: BV11 VPR)', async () => {
    for (const [words, change] of [
      ['sorry, the IVA is as printed on the invoice', { vat: 21 }],
      ['forget what I said about the IVA', { vat: 21 }],
      ['el IVA es el de la factura', { vat: 21 }]
    ]) {
      const c = await opened(mode);
      assert.deepEqual(split(await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 })), [121, 110, 11, 21]);
      // (round 10) the IVA as read comes back only through the question, which names only the IVA
      const f = await c.say(words, change);
      assert.equal(f.question && f.question.field, 'figures', words + ': ' + JSON.stringify(f.question));
      assert.equal(f.question.text, 'Which base and IVA: IVA 11 € as you said, or IVA 21 € as in your first message?');
      const q = await c.say('__read', null);
      assert.equal(q.question && q.question.field, 'amount', words + ': "Is the total 131 €?" (round 7 kept 110 + 11 with no word)');
      assert.ok(/131/.test(q.question.text), q.question.text);
      assert.deepEqual(split(await c.say('the total was 131', { amount: 131 })), [131, 110, 21, 21], words + ', then 131: his base and the IVA as printed');
    }
  });

  test(mode + ' round 8: "forget all that, everything as printed" gives the figures as read, with the total or while asked (B: Z3 Z3b Z9)', async () => {
    const c = await opened(mode);
    await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null]);
    const z3 = await c.say('forget all that, everything as printed on the invoice', { amount: 121, net: 100, vat: 21 });
    assert.equal(z3.question && z3.question.field, 'figures', 'Z3 (round 10): asked which, never taken unasked');
    assert.deepEqual(split(await c.say('__read', null)), [121, 100, 21, 21], 'Z3: round 7 wrote 110 + 11');
    const d = await opened(mode);
    await d.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    await d.say('the total was 125', { amount: 125 });
    const z3b = await d.say('sorry, the invoice was right after all: 121 as printed', { amount: 121, net: 100, vat: 21 });
    assert.equal(z3b.question && z3b.question.field, 'figures', 'Z3b (round 10)');
    assert.deepEqual(split(await d.say('as printed', null)), [121, 100, 21, 21], 'Z3b');
    const e = await opened(mode);
    const q = await e.say('the base was 110, not 100', { net: 110 });
    assert.equal(q.question && q.question.field, 'amount');
    const z9 = await e.say('forget all that, everything as printed on the invoice', { amount: 121, net: 100, vat: 21, vat_pct: 21 });
    assert.equal(z9.question && z9.question.field, 'figures', 'Z9 (round 10): ' + JSON.stringify(z9.question));
    assert.deepEqual(split(await e.say('the invoice', null)), [121, 100, 21, 21], 'Z9: round 7 left them empty');
  });

  test(mode + ' round 8: a rate he takes back in words, without a word for the tax, is the rate (B: Z1 Z7 Z10)', async () => {
    const c = await opened(mode);
    await c.say('the IVA was 10%', { vat_pct: 10 });
    assert.deepEqual(split(await c.say('sorry, the rate is 21%, as printed', { vat_pct: 21 })), [121, 100, 21, 21]);
    assert.deepEqual(split(await c.say('the total was 131 actually', { amount: 131 })), [131, null, null, 21], 'Z1: round 7 wrote 10');
    const d = await opened(mode);
    await d.say('IVA at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 });
    // (round 11) "21 as printed" carries no word for the IVA: a number equal to the IVA as read goes to the question
    const z7 = await d.say('no, 21%, base 100 and 21 as printed', { net: 100, vat: 21, vat_pct: 21 });
    assert.equal(z7.question && z7.question.field, 'figures', 'Z7 (round 11): asked which IVA');
    assert.deepEqual(split(await d.say('__read', null)), [121, 100, 21, 21]);
    assert.deepEqual(split(await d.say('the total was 140', { amount: 140 })), [140, null, null, 21], 'Z7: round 7 wrote 10');
    const e = await opened(mode);
    await e.say('the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 });
    // (round 11) 21 % goes with the invoice's 100 + 21, not with his 110 + 11 (10 %): asked which, never 110 + 11 kept
    // beside 21 % (round 8) nor the 21 % he states dropped (check A of round 10)
    const z10 = await e.say('sorry, the rate is 21% after all', { vat_pct: 21 });
    assert.equal(z10.question && z10.question.field, 'figures', 'Z10 (round 11): asked which');
    assert.deepEqual(split(await e.say('__read', null)), [121, 100, 21, 21], 'Z10: round 7 wrote 10 beside 100 + 21');
    const e2 = await opened(mode);
    await e2.say('the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 });
    await e2.say('sorry, the rate is 21% after all', { vat_pct: 21 });
    assert.deepEqual(split(await e2.say('__mine', null)), [121, 110, 11, 10], 'Z10: his 110 + 11 with the rate they go with');
    assert.equal(inv.pctSaid('a 10% discount on it', 10), false, 'a discount is not the rate');
    assert.equal(inv.pctSaid('con un descuento del 10 %', 10), false);
    assert.equal(inv.pctSaid('no, 21%', 21), true);
  });

  test(mode + ' round 8: his IVA alone that makes the total with the model\'s rate stays (B: Z4b)', async () => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say('Obras invoice', readVat, { image: true })), [121, null, 21, 21]);
    assert.deepEqual(split(await c.say('the IVA was 11', { vat: 11, vat_pct: 10 })), [121, null, 11, 10], 'IVA 11 at 10 % of 110 makes 121 (round 7 emptied it)');
  });

  test(mode + ' round 8: a base or an IVA he corrects while "Is the total X?" is open is made at the total as it stood', async () => {
    const c = await opened(mode);
    await c.say('the total was 125', { amount: 125 });
    const q1 = await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    assert.equal(q1.question && q1.question.field, 'amount'); assert.ok(/121/.test(q1.question.text), q1.question.text);
    const q2 = await c.say('sorry, base 100 and IVA 21 as printed', { net: 100, vat: 21 });
    assert.equal(q2.question && q2.question.field, 'amount', 'asked again from 100 + 21 (round 7 and live dropped them)');
    assert.deepEqual(q2.question.options.map(o => o.id), ['121', '125']);
    assert.deepEqual(split(await c.say('no, 121', { amount: 121 })), [121, 100, 21, 21], 'round 7 wrote the 110 + 11 he took back');
    const d = await opened(mode);
    const q3 = await d.say('the base was 110', { net: 110 });
    assert.ok(q3.question && /131/.test(q3.question.text));
    assert.deepEqual(split(await d.say('and the IVA was 11', { vat: 11 })), [121, 110, 11, 21], '110 + 11 make the total as it stood: the card, no question (round 7 asked again and lost the 11)');
    const e = await opened(mode);
    await e.say('the total was 125', { amount: 125 });
    await e.say('the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 });
    // (round 11) a rate alone that only the figures as read go with (21 % of 100 is 21; his 110 + 11 are 10 %): asked
    // which, never 110 + 11 written beside 21 % (round 8) nor his 21 % dropped (check A of round 10)
    // (round 13, checks of round 12) asked where a choice makes the total: at 125 neither does, so "Is the total 121?"
    // first, and "Which base and IVA?" at 121; the same end results
    const q4 = await e.say('no, the IVA was 21% after all', { vat_pct: 21 });
    assert.equal(q4.question && q4.question.field, 'amount', 'his 110 + 11 do not make 125: Is the total 121?');
    assert.deepEqual(split(q4), [null, 110, 11, 10], 'while asked, his held 110 + 11 with the rate that goes with them; his 21 % kept for the question at 121');
    const q5 = await e.say('no, 121', { amount: 121 });
    assert.equal(q5.question && q5.question.field, 'figures', 'at 121 both choices make the total: asked which base and IVA');
    assert.deepEqual(split(await e.say('__mine', null)), [121, 110, 11, 10], 'his figures with the rate that goes with them');
    const g = await opened(mode);
    await g.say('the total was 125', { amount: 125 });
    await g.say('the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 });
    await g.say('no, the IVA was 21% after all', { vat_pct: 21 });
    const q6 = await g.say('no, 121', { amount: 121 });
    assert.equal(q6.question && q6.question.field, 'figures');
    assert.deepEqual(split(await g.say('__read', null)), [121, 100, 21, 21], 'the figures as read with 21 %');
  });
}

// round 9 (checks of round 8, A and B): the model's figures are his only when his words carry them. A base and an IVA
// as read the model gives back in place of his (it fills the empty base and IVA from the invoice, or from his first
// message) are his when his words point back to them ("as printed", "forget what I said"); otherwise the chat asks
// once "Which base and IVA: ... as you said, or ... as on the invoice?", and after that his figures stand. A base and an
// IVA the model works out where the draft shows none are not his, unless none is held and they make the total that
// stays at the rate he states in that message. While "Is the total X?" is open, only a correction of THIS expense in
// his words is made at the total as it stood: never another expense, a photo, or a reply that is not one. Each test
// fails on round 8 (wip/round5/iva8.patch).
const readObras = Object.assign({}, read121, { vendor: 'Obras SL', category: 'maintenance_repairs', invoice_number: 'OB-1' });
for (const mode of MODES) {
  test(mode + ' round 9: the model fills the empty base and IVA from the invoice after a total he set: asked which, never taken (B: F1 F2 F3)', async () => {
    for (const photo of [true, false]) {
      for (const [pick, want] of [['__mine', [121, 110, 11, 21]], ['__read', [121, 100, 21, 21]], ['as printed', [121, 100, 21, 21]], ['110 and 11', [121, 110, 11, 21]]]) {
        const c = chat(mode);
        assert.deepEqual(split(await c.say(photo ? 'Endesa invoice' : 'Endesa invoice 121, base 100, IVA 21', read121, photo ? { image: true } : {})), [121, 100, 21, 21]);
        assert.deepEqual(split(await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 })), [121, 110, 11, 21]);
        assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null]);
        const q = await c.say('no, 121', { amount: 121, net: 100, vat: 21 });
        assert.equal(q.question && q.question.field, 'figures', 'F1: round 8 wrote 100 + 21 with no word: ' + JSON.stringify(q.question));
        assert.equal(q.question.text, 'Which base and IVA: base 110 € and IVA 11 € as you said, or base 100 € and IVA 21 € as ' + (photo ? 'on the invoice?' : 'in your first message?'));
        assert.deepEqual(q.question.options.map(o => o.id), ['__mine', '__read']);
        assert.deepEqual(split(q), [121, 110, 11, 21], 'while asked, the card shows his');
        const card = await c.say(pick, null);
        assert.equal(card.question, null, pick + ': answered');
        assert.deepEqual(split(card), want, pick);
        assert.deepEqual(split(await c.say('paid by card', { method: 'card', net: 100, vat: 21 })), want, pick + ': not asked again, and his pick stands');
      }
    }
    // his words point back to them: his, no question
    const d = await opened(mode);
    await d.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    await d.say('the total was 125', { amount: 125 });
    const back = await d.say('no, 121, the base and IVA as on the invoice', { amount: 121, net: 100, vat: 21 });
    assert.equal(back.question && back.question.field, 'figures', '(round 10) asked which, never taken unasked'); assert.deepEqual(split(back), [121, 110, 11, 21]);
    assert.deepEqual(split(await d.say('__read', null)), [121, 100, 21, 21]);
    // "as on the invoice" with no word for a figure may be about the total alone: asked which (never a guess)
    const d2 = await opened(mode);
    await d2.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    await d2.say('the total was 125', { amount: 125 });
    const q2 = await d2.say('no, 121, as on the invoice', { amount: 121, net: 100, vat: 21 });
    assert.equal(q2.question && q2.question.field, 'figures'); assert.deepEqual(split(q2), [121, 110, 11, 21]);
    // F3: "IVA at 10%: base 110 and IVA 11", a typo, "sorry, 121", the model filling 100/21/21: asked, his 10 % with his
    const e = await opened(mode);
    await e.say('IVA at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 });
    assert.deepEqual(split(await e.say('the total was 1210', { amount: 1210 })), [1210, null, null, 10]);
    const q3 = await e.say('sorry, 121', { amount: 121, net: 100, vat: 21, vat_pct: 21 });
    assert.equal(q3.question && q3.question.field, 'figures');
    assert.deepEqual(split(q3), [121, 110, 11, 10], 'F3: round 8 wrote 100 + 21 at 21 %');
    assert.deepEqual(split(await e.say('mine', null)), [121, 110, 11, 10]);
    // F4: "the base was 110", 131 tapped, a typo, "sorry, 131" with the model filling 100/21: his 110 + 21 make 131
    const f = await opened(mode);
    await f.say('the base was 110', { net: 110 });
    assert.deepEqual(split(await f.say('131', null)), [131, 110, 21, 21]);
    await f.say('the total was 1310', { amount: 1310 });
    assert.deepEqual(split(await f.say('sorry, 131', { amount: 131, net: 100, vat: 21 })), [131, 110, 21, 21], 'F4: round 8 left them empty');
  });

  test(mode + ' round 9: "Which base and IVA?" open: a reply that is not an answer asks it again with its buttons; his own correction is made and it is not asked again', async () => {
    const start = async () => { const c = await opened(mode); await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 }); await c.say('the total was 125', { amount: 125 }); const q = await c.say('no, 121', { amount: 121, net: 100, vat: 21 }); assert.equal(q.question && q.question.field, 'figures'); return c; };
    const c = await start();
    const again = await c.say('hmm, let me check', { amount: 121, net: 100, vat: 21 });
    assert.equal(again.question && again.question.field, 'figures', 'asked again: ' + JSON.stringify(again.question));
    assert.deepEqual(again.question.options.map(o => o.id), ['__mine', '__read']);
    assert.deepEqual(split(again), [121, 110, 11, 21]);
    assert.deepEqual(split(await c.say('the invoice', null)), [121, 100, 21, 21]);
    const d = await start();
    const moved = await d.say('no wait, the total was 131', { amount: 131, net: 100, vat: 21 });
    assert.equal(moved.question, null, 'his new total: made, not asked again'); assert.deepEqual(split(moved), [131, null, null, null]);
    const e = await start();
    const own = await e.say('base 120 and IVA 1', { net: 120, vat: 1 });
    assert.equal(own.question, null); assert.deepEqual(split(own), [121, 120, 1, 21], 'his own new base and IVA (the rate the card showed stays at the total that stays, as on live)');
  });

  test(mode + ' round 9: a base and an IVA the model works out are not taken where the draft shows none (B: C1 C2, T242R twice)', async () => {
    const c = await opened(mode);
    assert.deepEqual(split(await c.say('the total was 131', { amount: 131 })), [131, null, null, null]);
    assert.deepEqual(split(await c.say('it was on the 18th', { date: '2026-11-18', net: 108.26, vat: 22.74, vat_pct: 21 })), [131, null, null, null], 'C2: round 8 wrote 108.26 + 22.74');
    const d = await opened(mode);
    assert.deepEqual(split(await d.say('the total was 125', { amount: 125 })), [125, null, null, null]);
    assert.deepEqual(split(await d.say('paid by card', { method: 'card', net: 103.31, vat: 21.69 })), [125, null, null, null], 'C1: round 8 wrote 103.31 + 21.69');
    const e = await opened(mode);
    assert.deepEqual(split(await e.say('no, it was 242 with IVA at 21%', { amount: 242, net: 200, vat: 42, vat_pct: 21 })), [242, null, null, 21]);
    assert.deepEqual(split(await e.say('no, it was 242 with IVA at 21%', { amount: 242, net: 200, vat: 42, vat_pct: 21 })), [242, null, null, 21], 'T242R again: round 8 took the model\'s 200 + 42');
    assert.deepEqual(split(await e.say('no, 121', { amount: 121 })), [121, 100, 21, 21], 'the figures as read make 121 (round 8 left them empty)');
    const p = await opened(mode);
    assert.deepEqual(split(await p.say('the IRPF retention was 15%', { vat_pct: 15 })), [121, 100, 21, 21], 'a retention is not the IVA rate');
    assert.deepEqual(split(await p.say('we paid 50% of it upfront', { vat_pct: 50 })), [121, 100, 21, 21], 'nor a part paid upfront');
  });

  test(mode + ' round 9: while "Is the total X?" is open, another expense, a photo or a reply that is not a correction is never made into this one (A: P12 P13 P1)', async () => {
    for (const [words, o] of [['also the electricity bill from Luz SA: base 50 and IVA 10,50', {}], ['(photo)', { image: true }]]) {
      const c = chat(mode);
      await c.say('Obras invoice', readObras, { image: true });
      const q = await c.say('the base was 110', { net: 110 });
      assert.ok(q.question && /131/.test(q.question.text));
      const again = await c.say(words, { vendor: 'Luz SA', category: 'electricity', invoice_number: null, net: 50, vat: 10.5 }, Object.assign({ more: { revises_draft: false } }, o));
      assert.equal(again.question && again.question.field, 'amount', words + ': the Obras question again (round 8 made Luz SA into the Obras expense)');
      assert.ok(/131/.test(again.question.text), again.question.text);
      assert.deepEqual(again.question.options.map(x => x.id), ['131', '121'], 'with its buttons');
      assert.equal(c.state().draft.vendor, 'Obras SL');
      assert.deepEqual(split(await c.say('131', null)), [131, 110, 21, 21]);
      assert.equal(c.state().draft.invoice_number, 'OB-1');
    }
    const d = await opened(mode);
    await d.say('the base was 110', { net: 110 });
    const hm = await d.say('hmm, let me check', { net: 100, vat: 21 });
    assert.equal(hm.question && hm.question.field, 'amount', 'P1: round 8 closed the question on the figures as read');
    assert.deepEqual(hm.question.options.map(x => x.id), ['131', '121']);
  });

  test(mode + ' round 9: everyday words that only look like a take-back ("I forgot to say", "de la factura", "never mind") never swap his base and IVA for those as read: asked which', async () => {
    for (const words of ['I forgot to say, it was paid by card', 'pagué el total de la factura con tarjeta', 'never mind, it was paid by card', 'according to the invoice it was paid on the 18th', 'the invoice says it was paid by card', "j'ai oublié de dire que j'ai payé par carte"]) {
      const c = await opened(mode);
      assert.deepEqual(split(await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 })), [121, 110, 11, 21]);
      const q = await c.say(words, { method: 'card', net: 100, vat: 21 });
      assert.equal(q.question && q.question.field, 'figures', words + ': asked which (the round 9 word list took them as "as printed" and wrote 100 + 21): ' + JSON.stringify(q.question));
      assert.deepEqual(split(q), [121, 110, 11, 21], words + ': his, while asked');
    }
    const d = await opened(mode);
    await d.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    const back = await d.say('sorry, the base and the IVA as on the invoice', { net: 100, vat: 21 });
    assert.equal(back.question && back.question.field, 'figures', '(round 10) his words point back to them: asked, and his tap gives them'); assert.deepEqual(split(back), [121, 110, 11, 21]);
    assert.deepEqual(split(await d.say('__read', null)), [121, 100, 21, 21]);
  });
}

// round 10 (checks of round 9, A and B): the figures as read never replace his without the question, whatever his words
// ("forget my last message, it is 121" takes back the typo total, not his base and IVA; "the date is the one on the
// invoice"); a percentage or a day in his words is not an amount he gives ("the IVA was 21% after all", "paid on the
// 21st"); a typed reply to "Which base and IVA?" that turns a figure down or gives a total is no pick. Each test fails on
// round 9 (wip/round5/iva9.patch).
for (const mode of MODES) {
  const typo = async photo => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {})), [121, 100, 21, 21]);
    assert.deepEqual(split(await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 })), [121, 110, 11, 21]);
    assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null]);
    return c;
  };
  test(mode + ' round 10: words that take back the typo total never swap his base and IVA for those as read: asked which (A: B1, B: B1)', async () => {
    for (const photo of [true, false]) {
      for (const words of ['forget what I said about the total, it is 121', 'sorry, ignore my last message, it was 121', 'forget my last message, it is 121', 'disregard my previous message, 121', 'olvida eso, son 121', 'perdona, olvida lo que dije del total, son 121', "oublie ça, c'est 121", "oublie ce que j'ai dit sur le total, c'est 121", 'vergiss das, es waren 121', 'vergeet dat, het was 121', 'negeer wat ik zei, het is 121', 'no, the invoice says 121, I typed the amount wrong', 'no, 121, I misread the printed total', 'no, 121 including VAT, as per the invoice', 'no, 121 IVA incluido, como en la factura']) {
        const c = await typo(photo);
        const q = await c.say(words, { amount: 121, net: 100, vat: 21 });
        assert.equal(q.question && q.question.field, 'figures', words + ': asked which (round 9 wrote 100 + 21 with no question): ' + JSON.stringify(q.question));
        assert.deepEqual(split(q), [121, 110, 11, 21], words + ': his, while asked');
        assert.deepEqual(split(await c.say('__mine', null)), [121, 110, 11, 21], words + ': his tap');
      }
    }
  });

  test(mode + ' round 10: a sentence about the date, or that the IVA is included, never makes the figures as read his (B: B2)', async () => {
    for (const words of ['la fecha es la de la factura', 'la date est celle de la facture', 'das Datum ist das auf der Rechnung', 'de datum is die op de factuur', 'el IVA ya está incluido en la factura', 'the bill says the tax is included']) {
      const c = await typo(true);
      assert.deepEqual(split(await c.say(words, { net: 100, vat: 21 })), [125, null, null, null], words);
      assert.deepEqual(split(await c.say('no, 121', { amount: 121 })), [121, 110, 11, 21], words + ', then "no, 121": his 110 + 11 (round 9 took 100 + 21)');
    }
  });

  test(mode + ' round 10: a typed reply to "Which base and IVA?" that turns a figure down or gives a total is no pick (B: B3)', async () => {
    const asked = async () => { const c = await typo(true); const q = await c.say('no, 121', { amount: 121, net: 100, vat: 21 }); assert.equal(q.question && q.question.field, 'figures'); return c; };
    for (const words of ['not 110', '110 is wrong', 'the 110 was a mistake', 'el 110 estaba mal', 'pas 110', 'no 11', 'not 110, the invoice']) {
      const c = await asked();
      const again = await c.say(words, null);
      assert.equal(again.question && again.question.field, 'figures', words + ': asked again (round 9 took it as his 110 + 11): ' + JSON.stringify(again.question));
      assert.deepEqual(again.question.options.map(o => o.id), ['__mine', '__read']);
    }
    const t = await asked();
    const total = await t.say('the total was 100, no IVA', { amount: 100 });
    assert.equal(total.question, null, 'his new total is made'); assert.equal(split(total)[0], 100, 'round 9 dropped his total 100');
    const u = await asked();
    assert.equal(split(await u.say('actually the total is 110', { amount: 110 }))[0], 110, 'round 9 dropped his total 110');
    const v = await asked();
    assert.deepEqual(split(await v.say('110 and 11', null)), [121, 110, 11, 21], 'his figures typed: still a pick');
  });

  test(mode + ' round 10: a total he gives while "Which base and IVA?" is open, one choice making it and his not: asked again, never his words dropped (x7 X1, x9)', async () => {
    for (const photo of [true, false]) {
      const c = chat(mode);
      await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {});
      assert.deepEqual(split(await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 })), [121, 110, 11, 21]);
      const q = await c.say('sorry, the IVA is as printed on the invoice', { vat: 21 });
      assert.equal(q.question && q.question.field, 'figures');
      const again = await c.say('the total was 131', { amount: 131 });
      assert.equal(again.question && again.question.field, 'figures', 'round 10 before this: the question dropped and base and IVA left empty at 131: ' + JSON.stringify(again.question));
      assert.deepEqual(again.question.options.map(o => o.id), ['__mine', '__read']);
      assert.deepEqual(split(await c.say('__read', null)), [131, 110, 21, 21], 'his base with the IVA as printed make his 131');
      // his own new figures, or a total neither choice makes: the question is withdrawn and his figures stand (round 9)
      const d = chat(mode);
      await d.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {});
      await d.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
      await d.say('sorry, the IVA is as printed on the invoice', { vat: 21 });
      const none = await d.say('the total was 140', { amount: 140 });
      assert.equal(none.question, null, 'neither 110 + 11 nor 110 + 21 make 140'); assert.deepEqual(split(none).slice(0, 3), [140, null, null]);
      const e = chat(mode);
      await e.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {});
      await e.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
      await e.say('sorry, the IVA is as printed on the invoice', { vat: 21 });
      const own = await e.say('the total was 132, base 120 and IVA 12', { amount: 132, net: 120, vat: 12 });
      assert.equal(own.question, null, 'his own new figures'); assert.deepEqual(split(own), [132, 120, 12, null]);
    }
  });

  test(mode + ' round 10: a rate or a day in his words is not an IVA he gives (A: B2, B: B4)', async () => {
    for (const [first, change] of [['the base was 110 and the IVA 11', { net: 110, vat: 11 }], ['the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }]]) {
      for (const [words, fill] of [['no, the IVA was 21% after all', { net: 100, vat: 21, vat_pct: 21 }], ['and the IVA rate is 21%', { net: 100, vat: 21, vat_pct: 21 }], ['IVA al 21%', { net: 100, vat: 21, vat_pct: 21 }], ['la TVA est à 21 %', { net: 100, vat: 21, vat_pct: 21 }], ['it was paid on the 21st', { net: 100, vat: 21 }]]) {
        const c = chat(mode);
        await c.say('Obras invoice', readObras, { image: true });
        await c.say(first, change);
        assert.deepEqual(split(await c.say('the total was 131', { amount: 131 })).slice(0, 3), [131, null, null]);
        const r = split(await c.say(words, fill));
        assert.deepEqual(r.slice(0, 3), [131, null, null], first + ' / ' + words + ': round 9 wrote his 110 beside the invoice\'s IVA 21: ' + JSON.stringify(r));
        assert.deepEqual(split(await c.say('no, 121', { amount: 121 })).slice(0, 3), [121, 110, 11], first + ' / ' + words + ': his 110 + 11 still held');
      }
    }
  });
}

// round 11 (checks of round 10, A and B): an amount he gives is never dropped as a day or a month ("the 22", "komt op
// 22", "dice 22", "may I add"); a number in his words equal to a figure as read is that figure only beside a word for
// it ("IVA 21 is right"), else it goes to the question ("paid 21 days late", "el IVA era al 21"); a rate he states that
// only the other choice goes with asks, whatever the total; "non", "nein", "nee" turn a figure down. Each test fails on
// round 10 (wip/round5/iva10.patch).
for (const mode of MODES) {
  const obras = async photo => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {})), [121, 100, 21, 21]);
    return c;
  };
  test(mode + ' round 11: a base or an IVA he gives is never dropped as a day or a month (A: B1, B: B1)', async () => {
    for (const photo of [true, false]) {
      for (const words of ['the total was 132: the 110 base and the 22 IVA', 'sorry, 132: 110 plus the 22 of IVA', 'het totaal is 132, de basis 110 en de btw komt op 22', 'son 132, la factura dice 22 de IVA y 110 de base', 'the total is 132, base 110, the IVA declared 22', 'total 132, base 110 and IVA 22 separately', 'de basis was 110 en de btw 22 maar het totaal klopt niet, het is 132', 'son 132, base 110 e IVA 22 dice el gestor', 'total 132, base 110, IVA 22 may I add', 'son 132, la base 110 y el IVA 22 junto']) {
        const c = await obras(photo);
        const r = await c.say(words, { amount: 132, net: 110, vat: 22 });
        assert.equal(r.question, null, words + ': ' + JSON.stringify(r.question));
        assert.deepEqual(split(r).slice(0, 3), [132, 110, 22], words + ': round 10 left base and IVA empty');
      }
      for (const words of ['nee, 121: de basis komt op 110 en de btw op 11', 'no, 121, base 110 and the 11 is IVA', 'nee 121, btw 11 maar basis 110']) {
        const c = await obras(photo);
        await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
        assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })).slice(0, 3), [125, null, null]);
        assert.deepEqual(split(await c.say(words, { amount: 121, net: 110, vat: 11 })).slice(0, 3), [121, 110, 11], words + ': round 10 left them empty');
      }
    }
  });

  test(mode + ' round 11: a day or a count equal to the IVA as read never replaces his IVA (B: B2)', async () => {
    for (const photo of [true, false]) {
      for (const words of ['sorry, it was paid 21 days late', 'the plumber worked 21 hours', 'room 21 was the one they fixed']) {
        const c = await obras(photo);
        assert.deepEqual(split(await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 })), [121, 110, 11, 21]);
        const r = await c.say(words, { net: 100, vat: 21 });
        assert.deepEqual(split(r).slice(1, 3), [110, 11], words + ': round 10 took 21 as his IVA');
        assert.equal(r.question && r.question.field, 'figures', words + ': asked which');
        assert.deepEqual(split(await c.say('__mine', null)).slice(0, 3), [121, 110, 11], words);
      }
      for (const words of ['el IVA era al 21', 'no, the IVA was at 21 after all', 'la TVA était à 21', 'IVA del 21']) {
        const c = await obras(photo);
        await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
        assert.deepEqual(split(await c.say('the total was 131', { amount: 131 })).slice(0, 3), [131, null, null]);
        await c.say(words, { net: 100, vat: 21 });
        const r = await c.say('no, 121', { amount: 121 });
        const end = r.question && r.question.field === 'figures' ? await c.say('__mine', null) : r;
        assert.deepEqual(split(end).slice(0, 3), [121, 110, 11], words + ': his 110 + 11 still held (round 10 held 110 + 21)');
      }
    }
  });

  test(mode + ' round 11: his words beside a word for the figure take it, even when it equals the one as read', async () => {
    for (const [words, change, want] of [['IVA 21 is right', { vat: 21 }, [null, 110, 21, 21]], ['no, la factura dice 21 de IVA', { vat: 21 }, [null, 110, 21, 21]], ['the IVA was 21', { vat: 21 }, [null, 110, 21, 21]], ['base 100 then', { net: 100 }, [null, 100, 11, 21]]]) {
      const c = await obras(true);
      await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
      const r = await c.say(words, change);
      assert.equal(r.question && r.question.field, 'amount', words + ': his figure taken, then "Is the total X?": ' + JSON.stringify(r.question));
      assert.deepEqual(split(r), want, words);
    }
  });

  test(mode + ' round 11: a rate he states that only the other choice goes with keeps asking (A: B2)', async () => {
    for (const photo of [true, false]) {
      for (const tap of [null, '__mine']) {
        for (const fill of [{ vat_pct: 21 }, { net: 100, vat: 21, vat_pct: 21 }]) {
          const c = await obras(photo);
          await c.say('the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 });
          const q = await c.say('sorry, the IVA is as printed on the invoice', { vat: 21 });
          assert.equal(q.question && q.question.field, 'figures');
          if (tap) assert.deepEqual(split(await c.say(tap, null)), [121, 110, 11, 10]);
          const r = await c.say('no, the IVA was 21% after all', fill);
          assert.equal(r.question && r.question.field, 'figures', (tap || 'open') + ': round 10 closed it on 110 + 11 at 21 %: ' + JSON.stringify(r.question));
          assert.deepEqual(split(await c.say('__read', null)), [121, 100, 21, 21]);
        }
      }
    }
  });

  test(mode + ' round 11: typed replies to "Which base and IVA?": "the 21" is a pick, "non 11" is not', async () => {
    const asked = async () => { const c = await obras(true); await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 }); const q = await c.say('sorry, the IVA is as printed on the invoice', { vat: 21 }); assert.equal(q.question && q.question.field, 'figures'); return c; };
    const a = await asked();
    const t21 = await a.say('the 21', { vat: 21 });
    assert.equal(t21.question && t21.question.field, 'amount', '"the 21": the IVA as printed, then Is the total 131? (round 10 asked again)'); assert.deepEqual(split(t21), [null, 110, 21, 21]);
    const b = await asked();
    const t11 = await b.say('the 11', { vat: 11 });
    assert.equal(t11.question, null, '"the 11": his (round 10 asked again)'); assert.deepEqual(split(t11), [121, 110, 11, 21]);
    for (const words of ['non 11', 'nein 11', 'nee 11']) {
      const c = await asked();
      const again = await c.say(words, null);
      assert.equal(again.question && again.question.field, 'figures', words + ': no pick (round 10 took his 11)');
    }
  });
}

test('round 11: amountsIn keeps amounts that only look like days or months; labelledIn reads the figure beside its word', async () => {
  const core = await import('../site/assistant-core.js');
  const eur = s => [...s].map(c => c / 100).sort((x, y) => x - y);
  for (const [t, want] of [['the 22', [22]], ['komt op 22', [22]], ['dice 22', [22]], ['IVA 12 may I add', [12]], ['22 de energia', [22]], ['the IVA declared 22', [22]], ['IVA 22 separately', [22]], ['junto 12', [12]], ['maar 12', [12]], ['10.50', [10.5]], ['2000 €', [2000]], ['IVA 21,00', [21]], ['paid on 21/11, base 110 and IVA 22', [22, 110]], ['on the 21st I paid 132', [132]], ['21%', []], ['21 por ciento', []], ['21 de noviembre', []], ['November 21', []], ['21º', []]]) assert.deepEqual(eur(core.amountsIn(t)), want, t);
  for (const [t, k, want] of [['IVA 21 is right', 'vat', [21]], ['the IVA was 21', 'vat', [21]], ['21 de IVA', 'vat', [21]], ['la TVA est de 21', 'vat', [21]], ['base 110 and IVA 11', 'net', [110]], ['the 22 IVA', 'vat', [22]], ['21 € de IVA', 'vat', [21]], ['the IVA was at 21 after all', 'vat', []], ['el IVA era al 21', 'vat', []], ['IVA del 21', 'vat', []], ['la TVA était à 21', 'vat', []], ['sorry, it was paid 21 days late', 'vat', []], ['room 21', 'vat', []], ['IVA 21 por ciento', 'vat', []]]) assert.deepEqual(eur(core.labelledIn(t, k)), want, t + ' / ' + k);
});

// round 12 (checks of round 11, A and B): a new total with a rate that neither choice makes asks nothing and the rate he
// states with it stands; a rate goes with a base and an IVA a supplier rounded ("base 10.00 and IVA 2.12, at 21%"); a
// typed reply to "Which base and IVA?" is a pick only when it holds nothing but figures and a few plain words (never "the
// invoice ones, paid on the 11", "and the date is the 21", "for 21 guests"); a base and an IVA written with a slash are
// never a date ("50/10,50"). Each test fails on round 11 (wip/round5/iva11.patch).
const read1210 = Object.assign({}, base, { vendor: 'Obras SL', category: 'maintenance_repairs', invoice_number: 'OB-2', amount: 1210, net: 1000, vat: 210, vat_pct: 21 });
for (const mode of MODES) {
  const obras = async photo => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {})), [121, 100, 21, 21]);
    return c;
  };
  test(mode + ' round 12: a new total with a rate that neither choice makes: nothing asked, his rate stands (A: 1, B: 3)', async () => {
    for (const photo of [true, false]) {
      for (const [first, fig] of [['the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }], ['base 110 e IVA 11', { net: 110, vat: 11 }]]) {
        for (const [words, fill] of [['no, it was 242 with IVA at 21%', { amount: 242, net: 200, vat: 42, vat_pct: 21 }], ['no, it was 242 with IVA at 21%', { amount: 242, vat_pct: 21 }], ['no, eran 242 con el IVA al 21%', { amount: 242, net: 100, vat: 21, vat_pct: 21 }], ['nee, het was 242 met 21% btw', { amount: 242, net: 200, vat: 42, vat_pct: 21 }]]) {
          const c = await obras(photo);
          await c.say(first, fig);
          const r = await c.say(words, fill);
          assert.equal(r.question, null, first + ' / ' + words + ': neither choice makes 242 (round 11 asked which): ' + JSON.stringify(r.question));
          assert.deepEqual(split(r), [242, null, null, 21], first + ' / ' + words + ': his 21 % (round 11 wrote 10 or none after the tap)');
        }
      }
    }
  });

  test(mode + ' round 12: a rate goes with a base and an IVA the supplier rounded (A: 2)', async () => {
    const c = chat(mode);
    assert.equal(split(await c.say('Ferreteria 12.12 with IVA 21% included', Object.assign({}, base, { vendor: 'Ferreteria', category: 'maintenance_repairs', amount: 12.12, net: 10.02, vat: 2.1, vat_pct: 21 })))[0], 12.12);
    const r = await c.say('the ticket says base 10.00 and IVA 2.12, at 21%', { net: 10, vat: 2.12, vat_pct: 21 });
    assert.equal(r.question, null, 'his own figures and rate (round 11 asked which): ' + JSON.stringify(r.question));
    assert.deepEqual(split(r), [12.12, 10, 2.12, 21], 'round 11 dropped the rate after the tap');
    for (const photo of [true, false]) {
      const d = chat(mode);
      assert.deepEqual(split(await d.say(photo ? 'Obras invoice' : 'Obras invoice 1210, base 1000, IVA 210', read1210, photo ? { image: true } : {})), [1210, 1000, 210, 21]);
      const e = await d.say('no, the total was 1337.65: base 1105.50 and IVA 232.15 at 21%', { amount: 1337.65, net: 1105.5, vat: 232.15, vat_pct: 21 });
      assert.equal(e.question, null, '1105.50 x 21 % is 232.155 (round 11 asked which): ' + JSON.stringify(e.question));
      assert.deepEqual(split(e), [1337.65, 1105.5, 232.15, 21]);
    }
  });

  test(mode + ' round 12: a typed reply to "Which base and IVA?" with a day, a count or a choice word beside a number is no pick (A: 3, B: 1)', async () => {
    const asked = async photo => { const c = await obras(photo); await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 }); const q = await c.say('sorry, the IVA is as printed on the invoice', { vat: 21 }); assert.equal(q.question && q.question.field, 'figures'); return c; };
    for (const photo of [true, false]) {
      for (const [words, fill] of [['the invoice ones, paid on the 11', { vat: 21 }], ['como en la factura, la pagué el 11', { vat: 21 }], ['mine, it was paid on the 21', { vat: 21 }], ['and the date is the 21', { vat: 21 }], ['it was for room 21', { vat: 21 }], ['for 21 guests', { vat: 21 }], ['betaald op 21', { vat: 21 }], ['the invoice ones, paid on the 11', null], ['and the date is the 21', null], ['for 21 guests', null], ['mine, the 21', null], ['the invoice ones, 11', null]]) {
        const c = await asked(photo);
        const r = await c.say(words, fill);
        assert.equal(r.question && r.question.field, 'figures', words + ' (' + JSON.stringify(fill) + '): asked again (round 11 picked from the number): ' + JSON.stringify(r.question));
        assert.deepEqual(split(r).slice(1, 3), [110, 11], words + ': his figures still on the card');
      }
      // his word for a choice beside a number of that same choice: a pick
      const m = await asked(photo);
      const mine = await m.say('mine, the 11', null);
      assert.equal(mine.question, null, '"mine, the 11": ' + JSON.stringify(mine.question)); assert.deepEqual(split(mine), [121, 110, 11, 21]);
      for (const [words, fill, want] of [['eleven', { vat: 11 }, 'mine'], ['11 is right', { vat: 11 }, 'mine'], ['as I said, 11', null, 'mine'], ['21 as printed', { vat: 21 }, 'read']]) {
        const a = await asked(photo);
        const r = await a.say(words, fill);
        if (want === 'mine') { assert.equal(r.question, null, words + ': ' + JSON.stringify(r.question)); assert.deepEqual(split(r), [121, 110, 11, 21], words); }
        else { assert.equal(r.question && r.question.field, 'amount', words + ': ' + JSON.stringify(r.question)); assert.deepEqual(split(r), [null, 110, 21, 21], words); }
      }
      const i = await asked(photo);
      const inv21 = await i.say('the invoice ones, 21', { vat: 21 });
      assert.equal(inv21.question && inv21.question.field, 'amount', '"the invoice ones, 21": the IVA as printed, then Is the total 131?'); assert.deepEqual(split(inv21), [null, 110, 21, 21]);
    }
  });

  test(mode + ' round 12: a base and an IVA written with a slash are never a date (B: 2)', async () => {
    for (const photo of [true, false]) {
      for (const [words, fill, want] of [['no, 60,50: base/IVA 50/10,50', { amount: 60.5, net: 50, vat: 10.5 }, [60.5, 50, 10.5]], ['the total is 48,40, base and IVA 40/8,40', { amount: 48.4, net: 40, vat: 8.4 }, [48.4, 40, 8.4]]]) {
        const c = await obras(photo);
        const r = await c.say(words, fill);
        assert.equal(r.question, null, words + ': ' + JSON.stringify(r.question));
        assert.deepEqual(split(r).slice(0, 3), want, words + ': round 11 left base and IVA empty');
      }
    }
  });
}

test('round 12: a date with a slash is a day and a month; labelledIn never reads a rate; a rate allows a supplier\'s rounding', async () => {
  const core = await import('../site/assistant-core.js');
  const eur = s => [...s].map(c => c / 100).sort((x, y) => x - y);
  for (const [t, want] of [['50/10,50', [10.5, 50]], ['40/8,40', [8.4, 40]], ['21/11', []], ['31/12/2026', []], ['paid on 21/11, base 110 and IVA 22', [22, 110]], ['32/12', [12, 32]]]) assert.deepEqual(eur(core.amountsIn(t)), want, t);
  for (const [t, k, want] of [['IVA 21 incluido', 'vat', []], ['TVA 21 comprise', 'vat', []], ['inkl. 21 MwSt', 'vat', []], ['lleva el 21 de IVA', 'vat', []], ['base 100 IVA 21', 'vat', [21]], ['base 100 IVA 21', 'net', [100]], ['IVA 21 is right', 'vat', [21]], ['21 de IVA', 'vat', [21]], ['base and IVA 40/8,40', 'vat', []], ['base/IVA 90/18,90', 'vat', []]]) assert.deepEqual(eur(core.labelledIn(t, k)), want, t + ' / ' + k);
  for (const [n, v, p, want] of [[10, 2.12, 21, true], [1105.5, 232.15, 21, true], [103.31, 21.69, 21, true], [100, 21, 21, true], [110, 11, 21, false], [100, 21, 20, false], [100, 20, 21, false], [1000, 200, 21, false], [100000, 21000, 21, true], [100000, 20000, 21, false]]) assert.equal(inv.rateFits(n, v, p), want, [n, v, p].join(' / '));
});

// round 13 (checks of round 12, A and B): "Which base and IVA?" over a rate comes only where a choice makes the total
// of the message: a rate he gives in a later message at a total that neither choice makes asks nothing and stands; a rate
// he stated there asks it when the total comes back to one a choice makes ("sorry, it was 121 after all"); a typed reply
// with a word for a figure that has no number of its own ("the base is right, IVA 21") keeps one figure and gives
// another, and is asked again; a pair right after the words base and IVA is never a date ("base/IVA 20/2"); a base and an
// IVA the model works out from a total and a rate must be right to the cent; "mes" in "el 11 del mes" is no word for his
// choice. Each test fails on round 12 (wip/round5/iva12.patch).
for (const mode of MODES) {
  const obras13 = async photo => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {})), [121, 100, 21, 21]);
    await c.say('the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 });
    return c;
  };
  test(mode + ' round 13: a rate in a later message at a total that neither choice makes: nothing asked, his rate stands, the second time too (B: B)', async () => {
    for (const photo of [true, false]) {
      for (const fill of [{ vat_pct: 21 }, { net: 200, vat: 42, vat_pct: 21 }, { net: 100, vat: 21, vat_pct: 21 }]) {
        const c = await obras13(photo);
        await c.say('no, it was 242', { amount: 242 });
        for (const words of ['the IVA is at 21%', 'IVA at 21%']) {
          const r = await c.say(words, fill);
          assert.equal(r.question, null, words + ' ' + JSON.stringify(fill) + ': neither choice makes 242 (round 12 asked which): ' + JSON.stringify(r.question));
          assert.deepEqual(split(r), [242, null, null, 21], words + ' ' + JSON.stringify(fill));
        }
      }
    }
  });

  test(mode + ' round 13: back to a total a choice makes after his rate at one neither made: asked which, his tap decides (A: minor)', async () => {
    for (const photo of [true, false]) for (const [tap, want] of [['__mine', [121, 110, 11, 10]], ['__read', [121, 100, 21, 21]]]) {
      const c = await obras13(photo);
      assert.deepEqual(split(await c.say('no, it was 242 with IVA at 21%', { amount: 242, vat_pct: 21 })), [242, null, null, 21]);
      const q = await c.say('sorry, it was 121 after all', { amount: 121 });
      assert.equal(q.question && q.question.field, 'figures', 'his 110 + 11 make 121 at 10 %, the invoice 100 + 21 at the 21 % he gave (round 12 wrote 121/110/11/21): ' + JSON.stringify(q.question));
      assert.deepEqual(split(await c.say(tap, null)), want, tap);
    }
  });

  test(mode + ' round 13: "the base is right, IVA 21" and the like, typed to "Which base and IVA?", keep one figure and give another: asked again (A: A)', async () => {
    // "Which base and IVA: base 110 and IVA 11 as you said, or base 100 and IVA 21 as on the invoice?"
    const asked = async photo => { const c = await obras13(photo); const q = await c.say('no, the IVA was 21% after all', { vat_pct: 21 }); assert.equal(q.question && q.question.field, 'figures'); return c; };
    for (const photo of [true, false]) {
      for (const [words, fill] of [['the base is right, IVA 21', { vat: 21 }], ['the base is right, IVA 21', { net: 100, vat: 21 }], ['keep the base, IVA 21', { vat: 21 }], ['la base es correcta, IVA 21', { vat: 21 }], ['de basis klopt, btw 21', { vat: 21 }],
        ['the IVA is right, base 100', { net: 100 }], ['the base is right, IVA 21', null], ['el 11 del mes', { vat: 21 }]]) {
        const c = await asked(photo);
        const r = await c.say(words, fill);
        // asked again, or his own words taken as his correction beside his own other figure, then asked about the total
        // they make ("Is the total 131?", "Is the total 111?"); never the invoice's choice taken without a word
        const q = r.question && r.question.field;
        assert.ok(q === 'figures' || (q === 'amount' && (split(r)[1] === 110 || split(r)[2] === 11)), words + ' (' + JSON.stringify(fill) + '): asked (round 12 took the invoice\'s choice): ' + JSON.stringify(r.question) + ' ' + JSON.stringify(split(r)));
        if (q === 'figures') assert.deepEqual(split(r).slice(1, 3), [110, 11], words + ': his figures still on the card');
      }
      // a word for a figure with its own number: still a pick
      for (const [words, fill, want] of [['base 110 and IVA 11', null, [121, 110, 11, 10]], ['base and IVA 110 and 11', null, [121, 110, 11, 10]], ['the IVA is 11', { vat: 11 }, [121, 110, 11, 10]], ['base 100, IVA 21', null, [121, 100, 21, 21]]]) {
        const a = await asked(photo);
        const r = await a.say(words, fill);
        assert.equal(r.question, null, words + ': ' + JSON.stringify(r.question)); assert.deepEqual(split(r), want, words);
      }
    }
  });

  test(mode + ' round 13: a pair right after the words base and IVA is a base and an IVA, never a date (B: minor)', async () => {
    for (const photo of [true, false]) {
      const c = chat(mode);
      assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {})), [121, 100, 21, 21]);
      const r = await c.say('no, 22: base/IVA 20/2', { amount: 22, net: 20, vat: 2 });
      assert.equal(r.question, null, JSON.stringify(r.question));
      assert.deepEqual(split(r).slice(0, 3), [22, 20, 2], 'round 12 read 20/2 as a date and left the base and IVA empty');
    }
  });

  test(mode + ' round 13: a base and an IVA the model works out from a total and a rate are taken only when right to the cent (A: minor)', async () => {
    for (const [fill, want] of [[{ net: 50040, vat: 10460, vat_pct: 21 }, [60500, null, null, 21]], [{ net: 50000, vat: 10500, vat_pct: 21 }, [60500, 50000, 10500, 21]]]) {
      const c = chat(mode);
      await c.say('Constructora invoice 60500', Object.assign({}, base, { amount: 60500, vendor: 'Constructora', category: 'maintenance_repairs' }));
      assert.deepEqual(split(await c.say('it has IVA at 21% in it', fill)), want, JSON.stringify(fill) + ' (round 12 took a split 40 € off)');
    }
  });
}

test('round 13: base/IVA pairs, a decimal never split for the IVA, figure words bound to a number, a rate to the cent for a split worked out', async () => {
  const core = await import('../site/assistant-core.js');
  const eur = s => [...s].map(c => c / 100).sort((x, y) => x - y);
  for (const [t, want] of [['base/IVA 20/2', [2, 20]], ['IVA/base 2/20', [2, 20]], ['paid 20/2, 110 and 11', [11, 110]]]) assert.deepEqual(eur(core.amountsIn(t)), want, t);
  for (const [t, k, want] of [['base 10,50 IVA 2,21', 'vat', [2.21]], ['base 10,50 IVA 2,21', 'net', [10.5]], ['10,50 base and 2,21 IVA', 'vat', [2.21]]]) assert.deepEqual(eur(core.labelledIn(t, k)), want, t + ' ' + k);
  const st = { figures: { mine: { net: 110, vat: 11, vat_pct: 10 }, read: { net: 100, vat: 21, vat_pct: 21 } } };
  for (const [t, want] of [['the base is right, IVA 21', null], ['keep the base, IVA 21', null], ['la base es correcta, IVA 21', null], ['de basis klopt, btw 21', null], ['the IVA is right, base 100', null], ['keep the IVA, base 110', null],
    ['el 11 del mes', null], ['IVA 21', 'read'], ['21 IVA', 'read'], ['the IVA is 21', 'read'], ['21 de IVA', 'read'], ['base and IVA 110 and 11', 'mine'], ['base 100, IVA 21', 'read'], ['110 and 11', 'mine'], ['mine, the 11', 'mine']])
    assert.equal(core.figuresPicked(t, st), want, t);
  for (const [n, v, p, strict, want] of [[50040, 10460, 21, false, false], [50040, 10460, 21, true, false], [50000, 10500, 21, true, true], [103.31, 21.69, 21, true, true], [10, 2.12, 21, true, false], [10, 2.12, 21, false, true]])
    assert.equal(inv.rateFits(n, v, p, strict), want, [n, v, p, strict].join(' '));
});

// round 14 (checks of round 13, A and B): a rate he stated is never lost or replaced without a word. Figures he picks
// that carry no rate ("base 110 as you said") leave his rate beside the empty base and IVA; a total that comes back to
// the figures held, with no choice going with his rate, keeps his rate beside them (as on live); a total he taps or types
// alone ("Is the total 121?": 121) asks "Which base and IVA?" where the same total in a sentence does. A word for a
// figure reaches only a number in its own clause, one number each, and only that figure of a choice ("IVA 21, the base
// is right", "the base, 21", "IVA 100": asked again). Each test fails on round 13 (wip/round5/iva13.patch).
for (const mode of MODES) {
  const obras14 = async photo => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {})), [121, 100, 21, 21]);
    return c;
  };
  const play = async (c, seq) => { let p = null; for (const [w, f] of seq) p = w.startsWith('TAP') ? await c.say(w.slice(3), null, { tap: w.slice(3) }) : await c.say(w, f); return p; };

  test(mode + ' round 14: his figures picked with no rate of their own leave his rate beside the empty base and IVA (A: A1)', async () => {
    for (const photo of [true, false]) {
      for (const [name, seq, want] of [
        ['base, three messages', [['the base was 110', { net: 110 }], ['no, it was 242 with IVA at 21%', { amount: 242, vat_pct: 21 }], ['the total was 121', { amount: 121 }]], [121, null, null, 21]],
        ['IVA, three messages', [['the IVA was 31', { vat: 31 }], ['no, it was 242 with IVA at 21%', { amount: 242, vat_pct: 21 }], ['the total was 121', { amount: 121 }]], [121, null, null, 21]],
        ['base, same message', [['the base was 110', { net: 110 }], ['no, 121 with IVA at 21%', { amount: 121, vat_pct: 21 }]], [121, null, null, 21]]]) {
        const c = await obras14(photo);
        const q = await play(c, seq);
        assert.equal(q.question && q.question.field, 'figures', name + ': ' + JSON.stringify(q.question));
        const r = await c.say('__mine', null, { tap: '__mine' });
        assert.deepEqual(split(r), want, name + ': his 21 % beside the empty base and IVA (round 13 dropped it)');
      }
      const c = await obras14(photo);
      await play(c, [['the base was 110', { net: 110 }], ['no, it was 242 with IVA at 21%', { amount: 242, vat_pct: 21 }], ['the total was 121', { amount: 121 }]]);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [121, 100, 21, 21], 'the invoice\'s choice');
    }
  });

  test(mode + ' round 14: back to a total the figures held make, no choice going with his rate: his rate stays beside them (A: A2)', async () => {
    for (const photo of [true, false]) {
      for (const [name, seq, want] of [
        ['110 at 10 %, then 121', [['the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 }], ['no, 121 after all', { amount: 121 }]], [121, 100, 21, 10]],
        ['an invoice number between', [['the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 }], ['the invoice number is AG-7', { invoice_number: 'AG-7' }], ['no, 121 after all', { amount: 121 }]], [121, 100, 21, 10]],
        ['es', [['el total era 110, IVA al 10%', { amount: 110, vat_pct: 10 }], ['no, eran 121 al final', { amount: 121 }]], [121, 100, 21, 10]],
        ['125, then 10 %, then 121', [['the total was 125', { amount: 125 }], ['the IVA was 10%', { vat_pct: 10 }], ['no, 121', { amount: 121 }]], [121, 100, 21, 10]],
        ['242 at 21 %, then 10 %, then 121', [['no, it was 242 with IVA at 21%', { amount: 242, vat_pct: 21 }], ['the IVA was 10%', { vat_pct: 10 }], ['no, 121', { amount: 121 }]], [121, 100, 21, 10]],
        ['his base, 10 %, then 131 typed', [['the base was 110', { net: 110 }], ['the IVA was 10%', { vat_pct: 10 }], ['the total was 131', { amount: 131 }]], [131, 110, 21, 10]],
        ['his base, 10 %, then 131 tapped', [['the base was 110', { net: 110 }], ['the IVA was 10%', { vat_pct: 10 }], ['TAP131']], [131, 110, 21, 10]]]) {
        const c = await obras14(photo);
        const r = await play(c, seq);
        assert.equal(r.question, null, name + ': ' + JSON.stringify(r.question));
        assert.deepEqual(split(r), want, name + ': his rate kept (round 13 put the rate of the figures in its place, or none)');
      }
    }
  });

  test(mode + ' round 14: a total tapped or typed alone to "Is the total 121?" asks which base and IVA, as in a sentence (B: B2, A: A3)', async () => {
    const asked = [['the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }], ['no, the IVA was 21% after all', { vat_pct: 21 }]];
    for (const photo of [true, false]) {
      for (const [name, seq, answer, want] of [
        ['125, tap 121, his', [['the total was 125', { amount: 125 }]].concat(asked, [['TAP121']]), '__mine', [121, 110, 11, 10]],
        ['125, 121 typed, the invoice\'s', [['the total was 125', { amount: 125 }]].concat(asked, [['121', null]]), '__read', [121, 100, 21, 21]],
        ['131, tap 121, his', [['the total was 131', { amount: 131 }]].concat(asked, [['TAP121']]), '__mine', [121, 110, 11, 10]],
        ['his figures with no rate, tap 121, the invoice\'s', [['the total was 125', { amount: 125 }], ['the base was 110 and the IVA 11', { net: 110, vat: 11 }], ['no, the IVA was 21% after all', { vat_pct: 21 }], ['TAP121']], '__read', [121, 100, 21, 21]]]) {
        const c = await obras14(photo);
        const q = await play(c, seq);
        assert.equal(q.question && q.question.field, 'figures', name + ': asked (round 13 wrote his 110 + 11 at 10 % with no word of his 21 %): ' + JSON.stringify(q.question) + ' ' + JSON.stringify(split(q)));
        assert.deepEqual(split(q).slice(0, 3), [121, 110, 11], name + ': his figures on the card while asked');
        assert.deepEqual(split(await c.say(answer, null, { tap: answer })), want, name + ' ' + answer);
      }
      // the other figure of the question, which neither choice makes: nothing asked, his rate beside the empty base and IVA
      const c = await obras14(photo);
      const r = await play(c, [['the total was 125', { amount: 125 }]].concat(asked, [['TAP125']]));
      assert.equal(r.question, null, JSON.stringify(r.question)); assert.deepEqual(split(r), [125, null, null, 21]);
    }
  });

  test(mode + ' round 14: a figure word reaches a number in its own clause only, one each, of that figure: asked again (B: B1, A: A4)', async () => {
    const asked = async photo => { const c = await obras14(photo); await c.say('the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }); const q = await c.say('no, the IVA was 21% after all', { vat_pct: 21 }); assert.equal(q.question && q.question.field, 'figures'); return c; };
    for (const photo of [true, false]) {
      for (const words of ['IVA 21, the base is right', 'IVA 21, base is fine', 'IVA is 21, base is right', 'el IVA 21, la base es correcta', 'TVA 21, la base est juste', 'MwSt 21, die Basis stimmt', 'btw 21, de basis klopt',
        'base 100, the IVA is right', '21, base right', 'IVA 21. Base right.', 'iva 21 the base is right', 'the base, 21', 'la base, el 21', 'die Basis, 21', 'the base is 21', 'IVA 100']) {
        for (const fill of [null, { vat: 21 }, { net: 100, vat: 21 }]) {
          const c = await asked(photo);
          const r = await c.say(words, fill), q = r.question && r.question.field;
          assert.ok(q === 'figures' || (q === 'amount' && (split(r)[1] === 110 || split(r)[2] === 11)), words + ' (' + JSON.stringify(fill) + '): asked (round 13 took the invoice\'s choice): ' + JSON.stringify(r.question) + ' ' + JSON.stringify(split(r)));
          if (q === 'figures') assert.deepEqual(split(r).slice(1, 3), [110, 11], words + ': his figures still on the card');
        }
      }
      for (const [words, want] of [['IVA 21, base 100', [121, 100, 21, 21]], ['base/IVA 110/11', [121, 110, 11, 10]], ['iva 21 the base 100', [121, 100, 21, 21]]]) {
        const c = await asked(photo);
        const r = await c.say(words, null);
        assert.equal(r.question, null, words + ': ' + JSON.stringify(r.question)); assert.deepEqual(split(r), want, words);
      }
    }
  });
}

test('round 14: figure words in their own clause, one number each, of that figure', async () => {
  const core = await import('../site/assistant-core.js');
  const st = { figures: { mine: { net: 110, vat: 11, vat_pct: 10 }, read: { net: 100, vat: 21, vat_pct: 21 } } };
  for (const t of ['IVA 21, the base is right', 'IVA 21, base is fine', 'IVA 21, base ok', 'IVA is 21, base is right', 'IVA 21, la base es correcta', 'el IVA 21, la base es correcta', 'TVA 21, la base est juste', 'MwSt 21, die Basis stimmt', 'btw 21, de basis klopt',
    'base 100, the IVA is right', 'base 100, el IVA es correcto', '21, base right', 'IVA 21. Base right.', 'iva 21 the base is right', 'IVA 21 base is fine', 'the base, 21', 'base, 21', 'la base, 21', 'la base, el 21', 'die Basis, 21', 'de basis, 21', 'the base is 21', 'base 21', 'IVA 100', 'IVA 110', 'base 11'])
    assert.equal(core.figuresPicked(t, st), null, t);
  for (const [t, want] of [['IVA 21', 'read'], ['21 IVA', 'read'], ['the IVA is 21', 'read'], ['21 de IVA', 'read'], ['IVA: 21', 'read'], ['base 100, IVA 21', 'read'], ['IVA 21 base 100', 'read'], ['21 IVA 100 base', 'read'], ['iva 21 the base 100', 'read'], ['IVA 21 €, base 100 €', 'read'],
    ['base and IVA 110 and 11', 'mine'], ['base/IVA 110/11', 'mine'], ['IVA/base 11/110', 'mine'], ['base 110 and IVA 11', 'mine'], ['the IVA is 11', 'mine'], ['IVA eleven', 'mine'], ['110 and 11', 'mine'], ['mine, the 11', 'mine']])
    assert.equal(core.figuresPicked(t, st), want, t);
  // a rate he stated stays on the card beside figures it does not go with; the question's two choices
  assert.deepEqual(inv.rateKept({ net: 100, vat: 21, vat_pct: 21 }, 10), { net: 100, vat: 21, vat_pct: 10 });
  assert.deepEqual(inv.rateKept({ net: 110, vat: 11, vat_pct: 10 }, 10), { net: 110, vat: 11, vat_pct: 10 });
  assert.deepEqual(inv.rateKept({ net: null, vat: null, vat_pct: 21 }, 10), { net: null, vat: null, vat_pct: 21 });
  assert.deepEqual(inv.rateBack(121, { amount: null, net: 110, vat: 11, vat_pct: 10 }, { amount: 121, net: 100, vat: 21, vat_pct: 21, held: { net: 110, vat: 11, vat_pct: 10 } }, 21), { mine: { net: 110, vat: 11, vat_pct: 10 }, read: { net: 100, vat: 21, vat_pct: 21 } });
  assert.equal(inv.rateBack(125, { amount: null, net: 110, vat: 11, vat_pct: 10 }, { amount: 121, net: 100, vat: 21, vat_pct: 21, held: { net: 110, vat: 11, vat_pct: 10 } }, 21), null);
  assert.equal(inv.rateBack(121, { amount: 110, net: null, vat: null, vat_pct: 10 }, { amount: 121, net: 100, vat: 21, vat_pct: 21, held: { net: 100, vat: 21, vat_pct: 21 } }, 10), null);
});

// round 15 (check B of round 14): his words point to the invoice ("sorry, forget that, everything as printed on the
// invoice", "no wait, the IVA rate is as on the invoice", in five languages) and the model gives the invoice's rate: that
// rate is his from then on, as when he says it ("the IVA is at 21%"): never the rate he took back kept beside the
// invoice's base and IVA, never dropped at a total of his. Where his own base and IVA are held, the question "Which base
// and IVA?" decides. The model giving no rate, or his old one, changes nothing (as on live). Each test but the last fails
// on round 14 (wip/round5/iva14.patch).
// (round 17, checks of round 16) such words and the model's rate never make the invoice's rate his without his answer:
// each take-back asks "Which IVA rate: 10 % as you said, or 21 % as on the invoice?" (or "Which base and IVA?" where his
// base and IVA differ), his rate on the card meanwhile. The rows are round 15's, each now asked and answered: tapping the
// invoice's gives what round 15 gave at once, tapping his keeps his. The last row of the last test changes too: "the IVA
// was 10%" beside the invoice's 100 + 21, then "everything as printed" took 21 as the rate going with them (round 8);
// it now asks.
const RATE_Q = /^Which IVA rate: 10 % as you said, or 21 % as (on the invoice|in your first message)\?$/;
const NONE_Q = /^Which IVA rate: none, or 21 % as (on the invoice|in your first message)\?$/;
const FIGS_Q = /^Which base and IVA: base 110 € and IVA 11 € as you said, or base 100 € and IVA 21 € as (on the invoice|in your first message)\?$/;
const asked = (p, label, re) => { assert.equal(p.question && p.question.field, 'figures', label + ': ' + JSON.stringify(p.question)); if (re) assert.match(p.question.text, re, label); return p; };
for (const mode of MODES) {
  const obras15 = async photo => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {})), [121, 100, 21, 21]);
    return c;
  };
  const play = async (c, seq) => { let p = null; for (const [w, f] of seq) p = w.startsWith('TAP') ? await c.say(w.slice(3), null, { tap: w.slice(3) }) : await c.say(w, f); return p; };
  const BACKS = {
    en: ['sorry, forget that, everything as printed on the invoice', { net: 100, vat: 21, vat_pct: 21 }],
    'en, the rate alone': ['sorry, forget that, everything as printed on the invoice', { vat_pct: 21 }],
    'en, the total too': ['sorry, forget that, everything as printed on the invoice', { amount: 121, net: 100, vat: 21, vat_pct: 21 }],
    'en, the rate': ['no wait, the IVA rate is as on the invoice', { vat_pct: 21 }],
    'en, forget': ['forget what I said about the IVA, it is all as printed', { net: 100, vat: 21, vat_pct: 21 }],
    es: ['perdona, olvida eso, todo como viene en la factura', { net: 100, vat: 21, vat_pct: 21 }],
    fr: ['pardon, oublie ça, tout comme sur la facture', { net: 100, vat: 21, vat_pct: 21 }],
    de: ['sorry, vergiss das, alles wie auf der Rechnung', { net: 100, vat: 21, vat_pct: 21 }],
    nl: ['sorry, vergeet dat, alles zoals op de factuur', { net: 100, vat: 21, vat_pct: 21 }],
  };

  test(mode + ' round 15: his rate kept beside the invoice\'s base and IVA, then taken back: the invoice\'s rate once he answers (check B: a; round 17: asked)', async () => {
    const FIRST = {
      '110 at 10 %, then 121': [['the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 }], ['no, 121 after all', { amount: 121 }]],
      'an invoice number between': [['the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 }], ['the invoice number is AG-7', { invoice_number: 'AG-7' }], ['no, 121 after all', { amount: 121 }]],
      es: [['el total era 110, IVA al 10%', { amount: 110, vat_pct: 10 }], ['no, eran 121 al final', { amount: 121 }]],
      '125, then 10 %, then 121': [['the total was 125', { amount: 125 }], ['the IVA was 10%', { vat_pct: 10 }], ['no, 121', { amount: 121 }]],
      '242 at 21 %, then 10 %, then 121': [['no, it was 242 with IVA at 21%', { amount: 242, vat_pct: 21 }], ['the IVA was 10%', { vat_pct: 10 }], ['no, 121', { amount: 121 }]],
    };
    for (const photo of [true, false]) for (const [fn, seq] of Object.entries(FIRST)) for (const [bn, back] of Object.entries(BACKS)) {
      const label = fn + ' / ' + bn;
      const c = await obras15(photo);
      assert.deepEqual(split(await play(c, seq)), [121, 100, 21, 10], fn + ': his rate kept (round 14)');
      const r = asked(await c.say(back[0], back[1]), label, RATE_Q);
      assert.deepEqual(split(r), [121, 100, 21, 10], label + ': his rate while asked (round 15: 21 at once)');
      assert.equal(c.state().rate_said, 10, label);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [121, 100, 21, 21], label + ': the invoice\'s 21 % tapped (round 14 kept the 10 % he took back)');
      // and it stays his: a later total keeps 21 %, never the 10 % again
      assert.deepEqual(split(await c.say('no, it was 242', { amount: 242 })), [242, null, null, 21], label + ': later total');
      if (bn !== 'en' && bn !== 'es') continue;
      // his own tapped: his 10 % stays, for a later total too
      const d = await obras15(photo);
      await play(d, seq); await d.say(back[0], back[1]);
      assert.deepEqual(split(await d.say('__mine', null, { tap: '__mine' })), [121, 100, 21, 10], label + ': his 10 % tapped');
      assert.deepEqual(split(await d.say('no, it was 242', { amount: 242 })), [242, null, null, 10], label + ': his, then 242');
    }
  });

  test(mode + ' round 15: his rate beside a total of his, then taken back: the invoice\'s rate once he answers (check B: b, c; round 17: asked)', async () => {
    for (const photo of [true, false]) for (const [fn, seq, total] of [
      ['125, then 10 %', [['the total was 125', { amount: 125 }], ['the IVA was 10%', { vat_pct: 10 }]], 125],
      ['110 at 10 %', [['the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 }]], 110]]) {
      for (const [bn, back, want] of [
        ['en, all four as printed', ['sorry, forget that, everything as printed on the invoice', { amount: 121, net: 100, vat: 21, vat_pct: 21 }], [121, 100, 21, 21]],
        ['es, all four as printed', ['perdona, olvida eso, todo como viene en la factura', { amount: 121, net: 100, vat: 21, vat_pct: 21 }], [121, 100, 21, 21]],
        ['en, the rate as on the invoice', ['no wait, the IVA rate is as on the invoice', { vat_pct: 21 }], [total, null, null, 21]],
        ['en, as printed, the rate alone', ['sorry, forget that, everything as printed on the invoice', { vat_pct: 21 }], [total, null, null, 21]],
        ['fr, base and IVA as printed', ['pardon, oublie ça, tout comme sur la facture', { net: 100, vat: 21, vat_pct: 21 }], [total, null, null, 21]]]) {
        const label = fn + ' / ' + bn;
        const c = await obras15(photo);
        assert.deepEqual(split(await play(c, seq)), [total, null, null, 10], fn);
        const r = asked(await c.say(back[0], back[1]), label, RATE_Q);
        assert.deepEqual(split(r), want.slice(0, 3).concat([10]), label + ': his rate while asked (round 15: 21 at once)');
        assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), want, label + ': the invoice\'s 21 % tapped (round 14 kept the 10 % he took back)');
      }
    }
  });

  test(mode + ' round 15: his own base and IVA held, his rate taken back: "Which base and IVA?" decides', async () => {
    const his = ['the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }];
    for (const photo of [true, false]) {
      for (const [tap, want] of [['__read', [121, 100, 21, 21]], ['__mine', [121, 110, 11, 10]]]) {
        const c = await obras15(photo);
        const q = await play(c, [his, ['no wait, the IVA rate is as on the invoice', { vat_pct: 21 }]]);
        asked(q, 'round 14 kept his 110 + 11 at 10 % without a word', FIGS_Q);
        assert.deepEqual(split(await c.say(tap, null, { tap })), want, tap);
      }
      // (round 17) at a total neither makes, his rate stays and he is asked which rate (round 15: the invoice's at once);
      // back to 121 instead of an answer, "Which base and IVA?"
      const c = await obras15(photo);
      const r = asked(await play(c, [his, ['the total was 125', { amount: 125 }], ['sorry, forget that, everything as printed on the invoice', { net: 100, vat: 21, vat_pct: 21 }]]), 'at 125', RATE_Q);
      assert.deepEqual(split(r), [125, null, null, 10]);
      const q = await c.say('no, 121', { amount: 121 });
      asked(q, 'round 14 wrote his 110 + 11 at 10 % after "everything as printed"', FIGS_Q);
    }
  });

  test(mode + ' round 15: no rate stated before: the invoice\'s rate his words point to, the model changing the card to it, is on the card once he answers (round 17: asked)', async () => {
    const back2 = ['no wait, the IVA rate is as on the invoice', { vat_pct: 21 }];
    for (const photo of [true, false]) {
      for (const [bn, back] of [['the rate', back2], ['as printed', ['sorry, forget that, everything as printed on the invoice', { net: 100, vat: 21, vat_pct: 21 }]], ['es', ['perdona, olvida eso, todo como viene en la factura', { vat_pct: 21 }]]]) {
        const c = await obras15(photo);
        assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null]);
        const r = asked(await c.say(back[0], back[1]), bn, NONE_Q);
        assert.deepEqual(split(r), [125, null, null, null], bn + ': no rate while asked (round 15: 21 at once)');
        assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [125, null, null, 21], bn + ': the invoice\'s 21 % tapped, beside the empty base and IVA (round 14: none)');
        assert.deepEqual(split(await c.say('no, 121', { amount: 121 })), [121, 100, 21, 21], bn + ': back to 121');
      }
      // his own base and IVA, a total neither makes: asked; the invoice's rate tapped, beside the empty base and IVA; back
      // to 121, "Which base and IVA?"
      const c = await obras15(photo);
      await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
      assert.deepEqual(split(await c.say('the total was 131', { amount: 131 })), [131, null, null, null]);
      asked(await c.say(back2[0], back2[1]), 'his 110 + 11 and 131', NONE_Q);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [131, null, null, 21], 'his 110 + 11 and 131: the invoice\'s 21 % tapped (round 14: none)');
      const q = await c.say('no, 121', { amount: 121 });
      asked(q, 'his 110 + 11, then 121', FIGS_Q);
    }
  });

  test(mode + ' round 15: "as printed" with no rate from the model, or his own, changes no rate (as on live)', async () => {
    const A8b = [['the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 }], ['no, 121 after all', { amount: 121 }]];
    for (const photo of [true, false]) {
      for (const [bn, back] of [['nothing', ['forget what I said, it is all as printed', {}]], ['his 10 %', ['sorry, forget that, everything as printed on the invoice', { vat_pct: 10 }]]]) {
        const c = await obras15(photo);
        await play(c, A8b);
        const r = await c.say(back[0], back[1]);
        assert.deepEqual(split(r), [121, 100, 21, 10], bn);
        assert.equal(r.question, null, bn);
      }
      // (round 17) "the IVA was 10%" beside the invoice's 100 + 21, then "everything as printed" with the invoice's figures
      // and rate: asked (rounds 8-16: 21 as the rate going with them, without a word); the invoice's tapped: 21
      const c = await obras15(photo);
      const r = asked(await play(c, [['the IVA was 10%', { vat_pct: 10 }], ['sorry, forget that, everything as printed on the invoice', { net: 100, vat: 21, vat_pct: 21 }]]), 'the IVA was 10 %, then as printed', RATE_Q);
      assert.deepEqual(split(r), [121, 100, 21, 10], 'the IVA was 10 %, then as printed: his rate while asked');
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [121, 100, 21, 21], 'the IVA was 10 %, then as printed, the invoice\'s tapped');
    }
  });
}

// round 16 (checks of round 15). A: only words that take back his rate make the invoice's rate his without a question
// (rateBackSaid: about the rate or everything, or right after the message that stated it), never the broad words that
// only ever ask ("the date is as printed on the invoice", "el numero de la factura es AG-7", "I forgot to say, it was paid
// by card", "el IVA ya esta incluido en la factura"), even with a model that fills the empty base and IVA from the
// invoice. B: a rate he states in a reply that leaves "Which base and IVA?" or "Is the total X?" open is his from then
// on, never the rate he has just turned down beside a later total; and beside his own base and IVA the rate his take-back
// points to waits for his answer to "Which base and IVA?" (a reply that leaves the question, or Skip, keeps his rate);
// with "Is the total X?" open it is as in round 15 (the total he gives asks "Which base and IVA?").
// Each test but the guards fails on round 15
// (wip/round5/iva15-on-v71.patch).
// (round 17, checks of round 16) rateBackSaid is gone: the checks of round 16 found words it read wrong both ways. No
// word list decides any more: where the rows below gave the invoice's rate at once, he is now asked, his rate on the card
// until he answers (the rows check both answers); where they kept his rate, they still do, and he is asked as well.
test('round 16: rateBackSaid is gone (round 17: no word list decides a take-back of his rate)', () => {
  assert.equal(inv.rateBackSaid, undefined, 'round 16 decided take-backs of his rate from words');
});
for (const mode of MODES) {
  const obras16 = async photo => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {})), [121, 100, 21, 21]);
    return c;
  };
  const play = async (c, seq) => { let p = null; for (const [w, f] of seq) p = w.startsWith('TAP') ? await c.say(w.slice(3), null, { tap: w.slice(3) }) : await c.say(w, f); return p; };
  const FILL = { net: 100, vat: 21, vat_pct: 21 };
  const T110 = ['the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 }];
  const MINE = ['the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }];

  test(mode + ' round 16: a sentence naming the invoice but not the rate keeps his rate, the model filling the invoice\'s figures (check A; round 17: and asks)', async () => {
    const SAID = [['the date is as printed on the invoice', {}], ['la fecha es la de la factura', {}], ['la date est celle de la facture', {}], ['das Datum ist das auf der Rechnung', {}],
      ['de datum is die op de factuur', {}], ['el numero de la factura es AG-7', { invoice_number: 'AG-7' }], ['forget the invoice number, it is AG-7', { invoice_number: 'AG-7' }],
      ['le fournisseur est comme sur la facture', {}], ['die Beschreibung wie auf der Rechnung', {}], ['I forgot to say, it was paid by card', { method: 'card' }],
      ['the bill says the tax is included', {}], ['el IVA ya esta incluido en la factura', {}], ['the IVA is not as on the invoice', {}]];
    for (const photo of [true, false]) for (const [w, f] of SAID) {
      const c = await obras16(photo);
      assert.deepEqual(split(await c.say(T110[0], T110[1])), [110, null, null, 10]);
      const q = await c.say(w, Object.assign({}, f, FILL));
      assert.deepEqual(split(q), [110, null, null, 10], w + ': his 10 % (round 15: the invoice\'s 21 %)');
      assert.equal(c.state().rate_said, 10, w);
      // (round 17) his words point to the invoice and the model gives its rate: he is asked (an extra question is never a
      // wrong figure)
      asked(q, w, RATE_Q);
      assert.equal(split(await c.say('no, 121', { amount: 121 }))[3], 10, w + ', then 121: his 10 % (round 15: 21 %)');
    }
  });

  test(mode + ' round 16: "forget that" after his rate (round 17: asked, right after the message that stated it or not)', async () => {
    for (const photo of [true, false]) for (const w of ['sorry, forget that', 'perdona, olvida eso', 'pardon, oublie ça', 'sorry, vergiss das', 'sorry, vergeet dat']) {
      for (const [between, seq] of [['right after his rate', [['the total was 125', { amount: 125 }], ['the IVA was 10%', { vat_pct: 10 }]]],
        ['after the invoice number', [['the total was 125', { amount: 125 }], ['the IVA was 10%', { vat_pct: 10 }], ['the invoice number is AG-7', { invoice_number: 'AG-7' }]]]]) {
        for (const [tap, want] of [['__read', 21], ['__mine', 10]]) {
          const label = w + ' ' + between + ' / ' + tap;
          const c = await obras16(photo);
          await play(c, seq);
          const q = asked(await c.say(w, { vat_pct: 21 }), label, RATE_Q);
          assert.deepEqual(split(q), [125, null, null, 10], label + ': his 10 % while asked (round 16: 21 at once right after his rate)');
          assert.deepEqual(split(await c.say(tap, null, { tap })), [125, null, null, want], label);
        }
      }
    }
  });

  test(mode + ' round 16: his rate restated while "Which base and IVA?" is open is his for a later total (check B)', async () => {
    const BACKS = [['sorry, forget that, everything as printed on the invoice', FILL], ['no wait, the IVA rate is as on the invoice', { vat_pct: 21 }], ['perdona, olvida eso, todo como viene en la factura', FILL]];
    const AGAIN = ['no, the IVA was 10%, not 21', 'the IVA rate was 10%', 'no, el IVA era del 10%', 'my figures, IVA at 10%'];
    for (const photo of [true, false]) for (const [bw, bf] of BACKS) for (const again of AGAIN) for (const [tn, then, want] of [
      ['131', [['the total was 131', { amount: 131 }]], [131, null, null, 10]],
      ['242', [['no, it was 242', { amount: 242 }]], [242, null, null, 10]],
      ['Skip, 131', [['TAP__skip', null], ['the total was 131', { amount: 131 }]], [131, null, null, 10]]]) {
      const label = bw + ' / ' + again + ' / ' + tn;
      const c = await obras16(photo);
      await c.say(MINE[0], MINE[1]);
      const q = await c.say(bw, bf);
      assert.equal(q.question && q.question.field, 'figures', label + ': ' + JSON.stringify(q.question));
      const q2 = await c.say(again, { vat_pct: 10 });
      assert.equal(q2.question && q2.question.field, 'figures', label + ': asked again');
      assert.equal(c.state().rate_said, 10, label + ': his rate (round 15: 21)');
      assert.deepEqual(split(await play(c, then)), want, label + ' (round 15: at 21 %)');
    }
  });

  test(mode + ' round 16: his rate restated while "Is the total X?" is open is his for a later total (check B; round 17: "Which IVA rate?" first, answered by it)', async () => {
    for (const photo of [true, false]) for (const again of ['no, the IVA was 10%, not 21', 'no, el IVA era del 10%']) {
      const c = await obras16(photo);
      await play(c, [T110, MINE]);
      // (round 17) the take-back asks "Which IVA rate?" (round 16: "Is the total X?" again, the invoice's rate at once)
      asked(await c.say('sorry, forget that, everything as printed on the invoice', FILL), again, RATE_Q);
      // his rate restated is his answer: then "Is the total X?" again
      const q2 = await c.say(again, { vat_pct: 10 });
      assert.equal(q2.question && q2.question.field, 'amount', again + ': "Is the total X?" again');
      assert.equal(c.state().rate_said, 10, again);
      assert.deepEqual(split(await c.say('the total was 110', { amount: 110 })), [110, null, null, 10], again + ' (round 15: 110 at 21 %)');
    }
  });

  test(mode + ' round 16: a total taken back, the model filling the invoice\'s figures, sets no rate (round 9 F1w, check B of round 15)', async () => {
    for (const photo of [true, false]) for (const w of ['sorry, ignore my last message, it was 121', 'olvida eso, son 121', 'el total de la factura es 121, con IVA']) {
      const c = await obras16(photo);
      await play(c, [['the base was 110 and the IVA 11', { net: 110, vat: 11 }], ['the total was 125', { amount: 125 }]]);
      const q = await c.say(w, { amount: 121, net: 100, vat: 21, vat_pct: 21 });
      assert.equal(q.question && q.question.field, 'figures', w + ': ' + JSON.stringify(q.question));
      assert.equal(c.state().rate_said, undefined, w + ': no rate of his (round 15: 21)');
      assert.deepEqual(split(await c.say('the total was 131', { amount: 131 })), [131, null, null, null], w + ', then 131 (round 15: at 21 %)');
    }
  });

  test(mode + ' round 16: words that take back his rate give the invoice\'s rate once he answers (round 15-16: at once; round 17: asked)', async () => {
    for (const photo of [true, false]) for (const [w, f, want] of [
      ['sorry, forget that, everything as printed on the invoice', FILL, [110, null, null, 21]],
      ['el IVA es el de la factura', FILL, [110, null, null, 21]],
      ['the figures are as printed', FILL, [110, null, null, 21]],
      ['no wait, the IVA rate is as on the invoice', { vat_pct: 21 }, [110, null, null, 21]]]) {
      const c = await obras16(photo);
      await c.say(T110[0], T110[1]);
      const q = asked(await c.say(w, f), w, RATE_Q);
      assert.deepEqual(split(q), [110, null, null, 10], w + ': his rate while asked');
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), want, w);
    }
  });

  test(mode + ' round 16: beside his own base and IVA, the rate his take-back points to waits for his answer (check B)', async () => {
    const BACKS = [['sorry, forget that, everything as printed on the invoice', FILL], ['no wait, the IVA rate is as on the invoice', { vat_pct: 21 }]];
    for (const photo of [true, false]) for (const [bw, bf] of BACKS) {
      // the question open: his rate stays his (round 15 moved it to 21 before he answered)
      const ask = async () => { const c = await obras16(photo); await c.say(MINE[0], MINE[1]); const q = await c.say(bw, bf); assert.equal(q.question && q.question.field, 'figures', bw); assert.equal(c.state().rate_said, 10, bw + ': his rate while asked (round 15: 21)'); return c; };
      // a reply that leaves the question, or Skip, keeps his figures and his rate for a later total (round 15: 21)
      for (const [rn, reply] of [['keep my figures', ['no, keep my figures', {}]], ['forget that, the model 21', ['sorry, forget that', { vat_pct: 21 }]], ['forget that', ['sorry, forget that', {}]], ['Skip', ['TAP__skip', null]], ['a total', null]]) {
        const c = await ask();
        if (reply) await play(c, [reply]);
        assert.deepEqual(split(await c.say('the total was 131', { amount: 131 })), [131, null, null, 10], bw + ' / ' + rn + ', then 131 (round 15: at 21 %)');
      }
      // GUARD: tapping the invoice's figures makes its rate his; tapping his keeps his (round 15 the same)
      let c = await ask();
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [121, 100, 21, 21], bw + ' / the invoice\'s');
      assert.deepEqual(split(await c.say('no, it was 242', { amount: 242 })), [242, null, null, 21], bw + ' / the invoice\'s, then 242');
      c = await ask();
      assert.deepEqual(split(await c.say('__mine', null, { tap: '__mine' })), [121, 110, 11, 10], bw + ' / his');
      assert.deepEqual(split(await c.say('no, it was 242', { amount: 242 })), [242, null, null, 10], bw + ' / his, then 242');
    }
  });

  test(mode + ' round 16: with "Is the total X?" open, his take-back never brings back his figures without a word: a total both make asks "Which base and IVA?" (GUARD; round 17: "Which IVA rate?" first)', async () => {
    const BACKS = [['sorry, forget that, everything as printed on the invoice', FILL], ['no wait, the IVA rate is as on the invoice', { vat_pct: 21 }]];
    for (const photo of [true, false]) for (const [bw, bf] of BACKS) {
      const open = async () => {
        const c = await obras16(photo);
        assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null]);
        const q = await c.say(MINE[0], MINE[1]); assert.equal(q.question && q.question.field, 'amount', 'Is the total 121?');
        // (round 17) the take-back asks which rate, his on the card meanwhile (round 16: "Is the total X?" again at 21)
        assert.deepEqual(split(asked(await c.say(bw, bf), bw, RATE_Q)), [125, null, null, 10], bw);
        return c;
      };
      // 121 instead of an answer, which his 110 + 11 and the invoice's 100 + 21 both make: asked, never his figures he
      // took back without a word (a version of round 16 that kept his rate here wrote 121/110/11 at 10 with no question)
      for (const how of ['no, 121', '121']) asked(await (await open()).say(how, { amount: 121 }), bw + ' / ' + how, FIGS_Q);
      // the invoice's rate tapped: "Is the total 121?" again, then 121 tapped: "Which base and IVA?" (round 15 the same)
      let c = await open();
      const p = await c.say('__read', null, { tap: '__read' });
      assert.equal(p.question && p.question.field, 'amount', bw + ' / the invoice\'s rate: ' + JSON.stringify(p.question));
      assert.equal(c.state().rate_said, 21, bw);
      const id = p.question.options[0].id;
      asked(await c.say(id, null, { tap: id }), bw + ' / the invoice\'s rate, then 121 tapped', FIGS_Q);
      // a total neither makes instead of an answer: asked again at it, his rate on the card meanwhile; the invoice's
      // tapped: 21 (round 15: 21 at once)
      c = await open();
      assert.deepEqual(split(asked(await c.say('the total was 242', { amount: 242 }), bw + ' / 242', RATE_Q)), [242, null, null, 10], bw + ' / 242');
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [242, null, null, 21], bw + ' / 242, the invoice\'s');
    }
  });
}

// round 17 (checks of round 16). No word list decides whether his words take back the rate he stated: where his words
// point back to the invoice (backSaid, broad on purpose) and the model gives the invoice's rate in place of his, the app
// asks "Which IVA rate: 10 % as you said, or 21 % as on the invoice?" (or "Which base and IVA?" where his base and IVA
// differ), his rate on the card until he answers; a total he gives instead asks again at that total. A rate he restates
// while its figures are asked about counts only for this expense, and answers "Which IVA rate?" when it is one of its two
// rates. Each test fails on round 16 (wip/round5/iva16-on-v71.patch).
test('round 17: a percentage the agency takes is not a rate (pctSaid)', () => {
  for (const t of ['the agency takes 10%', 'la agencia cobra el 10%', 'l\'agence prend 10 %', 'die Agentur nimmt 10 %', 'the broker takes 10%']) assert.equal(inv.pctSaid(t, 10), false, t);
  for (const t of ['no, 10%', 'sorry, the rate is 10% after all']) assert.equal(inv.pctSaid(t, 10), true, t);
});
test('round 17: words that take something back point back to the invoice (backSaid): asked, never decided', () => {
  for (const t of ['scrap that', 'cancel what I said about the IVA', 'sorry, the IVA was the one on the invoice after all', 'the IVA on the invoice is right', 'laisse tomber', 'laat maar']) assert.equal(inv.backSaid(t), true, t);
});
for (const mode of MODES) {
  const obras17 = async photo => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', readObras, photo ? { image: true } : {})), [121, 100, 21, 21]);
    return c;
  };
  const play = async (c, seq) => { let p = null; for (const [w, f] of seq) p = w.startsWith('TAP') ? await c.say(w.slice(3), null, { tap: w.slice(3) }) : await c.say(w, f); return p; };
  const FILL = { net: 100, vat: 21, vat_pct: 21 };
  const T110 = ['the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 }];
  const MINE = ['the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }];
  // his rate stays on the card and in the state; asked when his words point back (a question is never a wrong figure)
  const kept = (c, p, label, card) => { assert.deepEqual(split(p), card, label + ': his 10 %'); assert.equal(c.state().rate_said, 10, label); if (p.question) asked(p, label, RATE_Q); };

  test(mode + ' round 17: a take-back that names the rate he takes back asks, never keeps that rate without a word (check B of round 16: G1-G4)', async () => {
    const G = ['sorry, forget the 10%, it is as on the invoice', 'no, not 10%, the IVA is as printed', 'forget the 10%', 'ignore the 10%, the IVA is as printed', 'the 10% was wrong, the IVA is as printed',
      'perdona, olvida el 10%, el IVA es el de la factura', 'no, no es el 10%, es el de la factura', 'pardon, oublie les 10 %, la TVA est comme sur la facture', 'non, pas 10 %, la TVA est celle de la facture',
      'sorry, vergiss die 10 %, die MwSt wie auf der Rechnung', 'nein, nicht 10 %, die MwSt wie auf der Rechnung', 'sorry, vergeet die 10%, de btw zoals op de factuur', 'nee, niet 10%, de btw zoals op de factuur'];
    for (const photo of [true, false]) for (const w of G) for (const f of [{ vat_pct: 21 }, FILL]) {
      const c = await obras17(photo);
      await c.say(T110[0], T110[1]);
      const q = asked(await c.say(w, f), w, RATE_Q);
      assert.deepEqual(split(q), [110, null, null, 10], w + ': his rate while asked');
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [110, null, null, 21], w + ': the invoice\'s tapped (round 16: his 10 % kept without a word)');
      assert.deepEqual(split(await c.say('the total was 131', { amount: 131 })), [131, null, null, 21], w + ': then 131');
    }
    // his own 110 + 11 first: "Which base and IVA?" (round 16: no question, 121/110/11 at 10)
    for (const photo of [true, false]) for (const w of G.slice(0, 4)) {
      const c = await obras17(photo);
      await c.say(MINE[0], MINE[1]);
      asked(await c.say(w, { vat_pct: 21 }), w + ' beside his 110 + 11', FIGS_Q);
    }
  });

  test(mode + ' round 17: words for another field right after his rate, the model filling the invoice\'s figures, keep his rate (check B of round 16: I1-I4)', async () => {
    const I = [['die Summe war 110, MwSt 10%', 'vergiss die Rechnungsnummer, sie ist AG-7', { invoice_number: 'AG-7' }], ['die Summe war 110, MwSt 10%', 'vergiss die Zahlungsart, es war bar', { method: 'cash' }],
      ['die Summe war 110, MwSt 10%', 'das Rechnungsdatum ist wie auf der Rechnung', {}], ['die Summe war 110, MwSt 10%', 'vergiss den Lieferanten, es war Obras Ruiz', {}],
      ['het totaal was 110, btw 10%', 'de factuurdatum is zoals op de factuur', {}], ['het totaal was 110, btw 10%', 'vergeet het factuurnummer, het is AG-7', { invoice_number: 'AG-7' }],
      ['het totaal was 110, btw 10%', 'vergeet de leveranciersnaam', {}], [T110[0], 'forget the invoice no., it is AG-7', { invoice_number: 'AG-7' }], ['el total era 110, IVA al 10%', 'olvida el nº de factura, es AG-7', { invoice_number: 'AG-7' }]];
    for (const photo of [true, false]) for (const [first, w, f] of I) {
      const c = await obras17(photo);
      assert.deepEqual(split(await c.say(first, { amount: 110, vat_pct: 10 })), [110, null, null, 10], first);
      kept(c, await c.say(w, Object.assign({}, f, FILL)), w, [110, null, null, 10]);
      assert.equal(split(await c.say('no, 121', { amount: 121 }))[3], 10, w + ', then 121: his 10 % (round 16: 21)');
    }
  });

  test(mode + ' round 17: "everything else as printed", "except the IVA", "the rest as on the invoice" keep his rate (check B of round 16: H1-H5)', async () => {
    const H = ['everything as printed except the IVA', 'everything else as printed on the invoice', 'the rest is as on the invoice', 'lo demás como en la factura', 'todo como en la factura menos el IVA',
      'tout comme sur la facture sauf la TVA', 'alles wie auf der Rechnung außer der MwSt', 'alles zoals op de factuur behalve de btw', 'keep my IVA rate, everything else as printed',
      'tout le reste comme sur la facture', 'alles andere wie auf der Rechnung', 'de rest zoals op de factuur'];
    for (const photo of [true, false]) for (const w of H) {
      const c = await obras17(photo);
      await c.say(T110[0], T110[1]);
      kept(c, await c.say(w, FILL), w, [110, null, null, 10]);
      assert.deepEqual(split(await c.say('the total was 131', { amount: 131 })), [131, null, null, 10], w + ', then 131 (round 16: 21)');
    }
  });

  test(mode + ' round 17: words that keep his rate or turn the invoice\'s down never give the invoice\'s rate (check A of round 16: N1-N13)', async () => {
    const N = ['keep my rate, forget the invoice', 'olvida el IVA de la factura', 'vergiss die MwSt auf der Rechnung', 'mi IVA, no el de la factura', 'de btw op de factuur klopt niet', 'oublie la TVA de la facture',
      'ignore the invoice IVA', 'everything except the IVA is as printed', 'don\'t forget my IVA', 'n\'oublie pas ma TVA', 'vergiss meine MwSt nicht', 'el IVA impreso está mal'];
    for (const photo of [true, false]) for (const w of N) for (const f of [FILL, { vat_pct: 21 }]) {
      const c = await obras17(photo);
      await c.say(T110[0], T110[1]);
      kept(c, await c.say(w, f), w, [110, null, null, 10]);
      assert.equal(split(await c.say('no, 121', { amount: 121 }))[3], 10, w + ', then 121: his 10 % (round 16: 21)');
    }
  });

  test(mode + ' round 17: a take-back\'s question left by a total of his asks again at that total; a total both choices make, "Which base and IVA?" (check B of round 16: 4)', async () => {
    const BACKS = [['sorry, forget that, everything as printed on the invoice', FILL], ['perdona, olvida eso, todo como viene en la factura', FILL], ['no wait, the IVA rate is as on the invoice', { vat_pct: 21 }]];
    for (const photo of [true, false]) for (const [bw, bf] of BACKS) for (const [tw, total] of [['the total was 125', 125], ['no, it was 242', 242]]) for (const again of ['no, 121', '121']) {
      const label = bw + ' / ' + tw + ' / ' + again;
      const c = await obras17(photo);
      await c.say(MINE[0], MINE[1]);
      asked(await c.say(bw, bf), label, FIGS_Q);
      const q = asked(await c.say(tw, { amount: total }), label + ': a total neither makes', RATE_Q);
      assert.deepEqual(split(q), [total, null, null, 10], label + ': his rate while asked (round 16: no question)');
      asked(await c.say(again, { amount: 121 }), label + ': 121 (round 16: his 110 + 11 at 10 with no question)', FIGS_Q);
    }
  });

  test(mode + ' round 17: another expense\'s rate typed while its figures are asked about is not this one\'s (check A of round 16: O1-O3)', async () => {
    const OTHER = [['and 300 cash at Piscinas Sol, IVA al 4%', { vendor: 'Piscinas Sol', amount: 300, vat_pct: 4, method: 'cash' }, { revises_draft: false }],
      ['and 300 cash at Piscinas Sol, IVA al 4%', { vendor: 'Piscinas Sol', amount: 300, vat_pct: 4, method: 'cash' }, {}]];
    for (const photo of [true, false]) for (const [w, f, more] of OTHER) for (const [tn, then, want] of [['131', ['the total was 131', { amount: 131 }], [131, null, null, 10]], ['Skip', ['TAP__skip', null], [121, 110, 11, 10]]]) {
      const label = w + ' ' + JSON.stringify(more) + ' / ' + tn;
      const c = await obras17(photo);
      await c.say(MINE[0], MINE[1]);
      asked(await c.say('sorry, forget that, everything as printed on the invoice', FILL), label, FIGS_Q);
      await c.say(w, f, { more });
      assert.equal(c.state().rate_said, 10, label + ': his 10 % (round 16: 4)');
      assert.deepEqual(split(await play(c, [then])), want, label);
    }
  });

  test(mode + ' round 17: "Which IVA rate?" answered in words, or asked again', async () => {
    const ask = async photo => { const c = await obras17(photo); await c.say(T110[0], T110[1]); asked(await c.say('the date is as printed on the invoice', FILL), 'the date', RATE_Q); return c; };
    for (const photo of [true, false]) {
      for (const [w, f, want] of [['10%', { vat_pct: 10 }, 10], ['no, el IVA era del 10%', { vat_pct: 10 }, 10], ['the IVA was 10%, not 21', { vat_pct: 10 }, 10], ['21%', { vat_pct: 21 }, 21],
        ['as I said', {}, 10], ['as on the invoice', {}, 21], ['the invoice', {}, 21], ['mine', {}, 10]]) {
        const c = await ask(photo);
        const p = await c.say(w, f);
        assert.equal(p.question, null, w + ': ' + JSON.stringify(p.question));
        assert.deepEqual(split(p), [110, null, null, want], w);
        assert.equal(c.state().rate_said, want, w);
      }
      // a reply that does not answer it: the same question again, with its two buttons; Skip keeps his rate
      const c = await ask(photo);
      const p = asked(await c.say('hmm, let me check the paper', {}), 'not an answer', RATE_Q);
      assert.deepEqual(p.question.options.map(o => o.id), ['__mine', '__read']);
      assert.deepEqual(split(await c.say('__skip', null, { tap: '__skip' })), [110, null, null, 10], 'Skip');
    }
  });

  test(mode + ' round 17: take-backs no rule saw before ask too (check B of round 16, minor)', async () => {
    for (const photo of [true, false]) for (const w of ['scrap that', 'cancel what I said about the IVA', 'sorry, the IVA was the one on the invoice after all', 'the IVA on the invoice is right']) {
      const c = await obras17(photo);
      await c.say(T110[0], T110[1]);
      const q = asked(await c.say(w, { vat_pct: 21 }), w, RATE_Q);
      assert.deepEqual(split(q), [110, null, null, 10], w);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [110, null, null, 21], w + ': the invoice\'s tapped (round 16: his 10 % kept without a word)');
    }
  });
  // (round 17, found by the shipper's 4-message explore) the take-back's question asked in place of "Is the total X?"
  // (stood): his base and IVA said again without answering it bring "Is the total X?" back, as a tap does (round 16 asked
  // it again too), never his total kept and his base and IVA dropped without a word; a reply about something else asks
  // the take-back's question again
  test(mode + ' round 17: the take-back\'s question in place of "Is the total X?": his figures said again bring "Is the total X?" back', async () => {
    const open = async photo => {
      const c = await obras17(photo);
      assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null]);
      const q = await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 }); assert.equal(q.question && q.question.field, 'amount', 'Is the total 121?');
      asked(await c.say('sorry, forget that, everything as printed on the invoice', FILL), 'the take-back', NONE_Q);
      return c;
    };
    for (const photo of [true, false]) {
      let c = await open(photo);
      const p = await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
      assert.equal(p.question && p.question.field, 'amount', 'his figures again: ' + JSON.stringify(p.question));
      const id = p.question.options.find(o => o.id === '121' || /121/.test(o.label || '')).id;
      // 121: his 110 + 11, said after the take-back, with no rate (he stated none)
      assert.deepEqual(split(await c.say(id, null, { tap: id })), [121, 110, 11, null], 'his figures again, then 121');
      c = await open(photo);
      asked(await c.say('the invoice number is AG-7', { invoice_number: 'AG-7' }), 'another field', NONE_Q);
    }
  });
  // (round 17, found by the shipper's 4-message explore) words that point back to the invoice again while the take-back's
  // question is open, the model giving the invoice's IVA but no rate ("sorry, the IVA is as printed on the invoice"):
  // asked again, his rate on the card, never the question dropped and the rate he took back kept without a word
  test(mode + ' round 17: words pointing back again while the take-back\'s question is open ask it again', async () => {
    const VPR = [['sorry, the IVA is as printed on the invoice', { vat: 21 }], ['perdona, el IVA es el de la factura', { vat: 21 }], ['forget that, the IVA is the one on the invoice', {}]];
    for (const photo of [true, false]) for (const [w, f] of VPR) for (const first of [[T110], [['the IVA was 10%', { vat_pct: 10 }], ['the total was 125', { amount: 125 }]]]) {
      const c = await obras17(photo);
      const a = split(await play(c, first));
      asked(await c.say('sorry, forget that, everything as printed on the invoice', FILL), 'the take-back', RATE_Q);
      const q = asked(await c.say(w, f), w, RATE_Q);
      assert.deepEqual(split(q), a, w + ': his rate on the card meanwhile');
      assert.equal(c.state().rate_said, 10, w);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [a[0], null, null, 21], w + ': the invoice\'s tapped');
    }
  });
}
// round 18 (check B of round 17). (1) An invoice read without its rate (a receipt with a base and an IVA but no %, or
// "Obras invoice 121, base 100, IVA 21" typed): the rate its base and IVA carry is the invoice's, so his 10 % is never
// replaced by 21 without his answer: a message about something else ("paid by card", the model filling in 21) keeps 10,
// and a take-back asks "Which IVA rate?" as with a rate read (round 17 wrote 21 with no question). (2) While a question
// about the figures is open, his own base and IVA said with words that point back ("forget what I said, the base was 105
// and the IVA 10.50") are his correction (round 17 asked the same question again and dropped them). (3) Words that point
// back with nothing of his own while "Which base and IVA?" is open after "no, the IVA was 21% after all" ask it again
// (round 17 dropped it and wrote the 10 % he took back).
for (const mode of MODES) {
  const FILL18 = { net: 100, vat: 21, vat_pct: 21 };
  const readNoPct = Object.assign({}, readObras, { vat_pct: null });
  const start18 = async (photo, rd, want) => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', rd, photo ? { image: true } : {})), want);
    return c;
  };
  const noPct = async photo => {
    const c = await start18(photo, readNoPct, [121, 100, 21, null]);
    assert.deepEqual(split(await c.say('the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 })), [110, null, null, 10]);
    return c;
  };
  test(mode + ' round 18: an invoice read without its rate: his 10 % is never replaced by the 21 its figures carry without his answer', async () => {
    const OTHER = [
      ['paid by card', Object.assign({ method: 'card' }, FILL18)],
      ['paid by card', { method: 'card', vat_pct: 21 }],
      ['vergiss die Rechnungsnummer, sie ist AG-7', Object.assign({ invoice_number: 'AG-7' }, FILL18)],
      ['everything else as printed on the invoice', FILL18],
      ['the date is as printed on the invoice', { vat_pct: 21 }],
      ['de factuurdatum is zoals op de factuur', FILL18],
    ];
    for (const photo of [true, false]) for (const [w, f] of OTHER) {
      const c = await noPct(photo);
      const p = await c.say(w, f);
      if (p.question) asked(p, w, RATE_Q);
      assert.deepEqual(split(p), [110, null, null, 10], w + ': his 10 % (round 17: 21 with no question)');
      assert.equal(c.state().rate_said, 10, w);
    }
    // a real take-back: asked as with a rate read; each answer
    for (const photo of [true, false]) for (const [tap, want] of [['__read', 21], ['__mine', 10]]) {
      const c = await noPct(photo);
      const q = asked(await c.say('sorry, forget that, the IVA is as on the invoice', { vat_pct: 21 }), 'take-back', RATE_Q);
      assert.deepEqual(split(q), [110, null, null, 10], 'his rate while asked');
      assert.deepEqual(split(await c.say(tap, null, { tap })), [110, null, null, want], tap);
    }
  });

  const withRate = async (photo, first) => {
    const c = await start18(photo, readObras, [121, 100, 21, 21]);
    for (const [w, f] of first) await c.say(w, f);
    return c;
  };
  const HIS18 = ['the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }];
  const OWN18 = [
    ['forget what I said, the base was 105 and the IVA 10.50', { net: 105, vat: 10.5 }],
    ['no, ignore both, base 105 and IVA 10.50', { net: 105, vat: 10.5 }],
    ['scrap that, the base is 105 and the IVA 10.50', { net: 105, vat: 10.5 }],
    ['olvida lo anterior, la base era 105 y el IVA 10,50', { net: 105, vat: 10.5 }],
    ['oublie ça, la base était 105 et la TVA 10,50', { net: 105, vat: 10.5 }],
    ['vergiss das, die Basis war 105 und die MwSt 10,50', { net: 105, vat: 10.5 }],
    ['vergeet dat, de basis was 105 en de btw 10,50', { net: 105, vat: 10.5 }],
  ];
  const total115 = (p, label) => { assert.equal(p.question && p.question.field, 'amount', label + ': ' + JSON.stringify(p.question)); assert.match(p.question.text, /115[.,]5/, label); return p.question.options.find(o => /115/.test(o.id)).id; };
  test(mode + ' round 18: his own base and IVA said with words that point back, while the take-back\'s question is open, are his correction', async () => {
    for (const photo of [true, false]) for (const back of [['sorry, forget that, the IVA is as on the invoice', { vat_pct: 21 }], ['sorry, forget that, everything as printed on the invoice', FILL18]]) for (const [w, f] of OWN18) {
      const c = await withRate(photo, [HIS18]);
      asked(await c.say(back[0], back[1]), 'take-back', FIGS_Q);
      const id = total115(await c.say(w, f), w + ' (round 17: the same question, his 105 + 10.50 dropped)');
      assert.deepEqual(split(await c.say(id, null, { tap: id })), [115.5, 105, 10.5, 10], w);
    }
    // one figure of his: never the same question again with it dropped
    for (const photo of [true, false]) for (const [w, f, k, v] of [['forget the 110, the base was 105', { net: 105 }, 'net', 105], ['ignore the 11, the IVA was 12', { vat: 12 }, 'vat', 12]]) {
      const c = await withRate(photo, [HIS18]);
      asked(await c.say('sorry, forget that, the IVA is as on the invoice', { vat_pct: 21 }), 'take-back', FIGS_Q);
      const p = await c.say(w, f);
      assert.ok(!(p.question && FIGS_Q.test(p.question.text)), w + ': asked the same question again: ' + JSON.stringify(p.question));
      assert.equal(c.state().read.held[k], v, w + ': his figure held');
    }
    // after "Which IVA rate?" at his total 110
    for (const photo of [true, false]) {
      const c = await withRate(photo, [['the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 }]]);
      asked(await c.say('sorry, forget that, the IVA is as on the invoice', { vat_pct: 21 }), 'take-back', RATE_Q);
      total115(await c.say('forget that, the base was 105 and the IVA 10.50', { net: 105, vat: 10.5 }), 'after the rate question');
    }
  });

  test(mode + ' round 18: "Which base and IVA?" open after "21% after all": words that point back with nothing of his own ask it again', async () => {
    const BACK18 = ['no wait, the IVA rate is as on the invoice', 'no, el IVA es el de la factura', 'non, la TVA est celle de la facture', 'nein, die MwSt wie auf der Rechnung', 'nee, de btw zoals op de factuur', 'the IVA as printed', 'the rate on the invoice is right', 'everything else as printed'];
    for (const photo of [true, false]) for (const first of [HIS18, ['the base was 110 and the IVA 11', { net: 110, vat: 11 }]]) for (const w of BACK18) {
      const c = await withRate(photo, [first]);
      const q0 = asked(await c.say('no, the IVA was 21% after all', { vat_pct: 21 }), '21 after all', FIGS_Q);
      const q = await c.say(w, { vat_pct: 21 });
      asked(q, w + ' (round 17: dropped, the 10 % he took back or no rate written)', FIGS_Q);
      assert.deepEqual(split(q), split(q0), w + ': the card as it stood');
      assert.equal(c.state().rate_said, 21, w);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [121, 100, 21, 21], w + ': the invoice\'s tapped');
    }
  });
}
// round 19 (checks of round 18). (1) His rate restated in words the code does not read as a rate ("no, 21", "twenty-one
// percent", "es el tipo general", "the invoice is right") after his 10 % beside the invoice's 100 + 21, the model giving
// 21: asked as a take-back ("Which IVA rate?", or "Which base and IVA?" beside his own 110 + 11), the card keeping 10
// meanwhile (round 18 kept 10 with no question, his "no, 21" lost). Once he has answered, the model filling in 21 again
// asks again (round 20, check B of round 19: round 19 kept his answer against it, also against "no, the other one"); his
// 10 stays on the card meanwhile. (2) While "Which IVA
// rate?" is open, words that point back carrying the invoice's own base and IVA ("no, as on the invoice: base 100 and IVA
// 21") are not new figures of his: the question stays (round 18 dropped it and wrote 10). (3) A take-back said while a
// figures question that is not a take-back's is open is asked as one, and a total of his after it keeps that question
// (round 18: the same question again, then 125 written at 10). (4) Words that point back naming his old figure ("no
// wait, not 11, the IVA rate is as on the invoice"), the model echoing his 110 + 11 with 21: never his own figures, the
// question stays (round 18 dropped it).
for (const mode of MODES) {
  const readNoPct19 = Object.assign({}, readObras, { vat_pct: null });
  const start19 = async (photo, rd, want, first) => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', rd, photo ? { image: true } : {})), want);
    for (const [w, f, cardWant] of first) { const p = await c.say(w, f); if (cardWant) assert.deepEqual(split(p), cardWant, w); }
    return c;
  };
  const R10 = ['the IVA was at 10%', { vat_pct: 10 }, [121, 100, 21, 10]];
  const HIS19 = ['the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }, [121, 110, 11, 10]];
  const T110R = ['the total was 110, IVA at 10%', { amount: 110, vat_pct: 10 }, [110, null, null, 10]];
  const RR = ['no, 21', '21', 'sorry, it was twenty-one percent after all', 'no, es el tipo general', 'the invoice is right', 'it is the normal rate', 'nee, 21', 'non, 21'];
  test(mode + ' round 19: his rate restated without a % the code reads is asked about, never kept or taken without his answer', async () => {
    for (const photo of [true, false]) for (const w of RR) {
      const c = await start19(photo, readObras, [121, 100, 21, 21], [R10]);
      const q = asked(await c.say(w, { vat_pct: 21 }), w + ' (round 18: 10 kept with no question)', RATE_Q);
      assert.deepEqual(split(q), [121, 100, 21, 10], w + ': his rate while asked');
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [121, 100, 21, 21], w + ': the invoice\'s tapped');
    }
    for (const photo of [true, false]) {
      // his own 110 + 11 at 10 %
      let c = await start19(photo, readObras, [121, 100, 21, 21], [HIS19]);
      assert.deepEqual(split(asked(await c.say('no, 21', { vat_pct: 21 }), 'beside his 110 + 11', FIGS_Q)), [121, 110, 11, 10]);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [121, 100, 21, 21]);
      // an invoice read without its rate, his total 110 at 10 %
      c = await start19(photo, readNoPct19, [121, 100, 21, null], [T110R]);
      assert.deepEqual(split(asked(await c.say('no, 21', { vat_pct: 21 }), 'read without a rate (round 18: 110 at 10)', RATE_Q)), [110, null, null, 10]);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [110, null, null, 21]);
      // after his answer, the model filling in 21 again asks again, his 10 on the card meanwhile (round 20; round 19 kept
      // his answer with no question); "no, 21" again asks again
      c = await start19(photo, readObras, [121, 100, 21, 21], [R10]);
      asked(await c.say('no, 21', { vat_pct: 21 }), 'no, 21', RATE_Q);
      assert.deepEqual(split(await c.say('__mine', null, { tap: '__mine' })), [121, 100, 21, 10], 'his 10 tapped');
      const card = await c.say('paid by card', { method: 'card', vat_pct: 21 });
      assert.deepEqual(split(asked(card, 'paid by card after his answer (round 20: asked again)', RATE_Q)), [121, 100, 21, 10], 'paid by card: his 10 while asked');
      assert.equal(card.fields.method, 'card', 'paid by card: on the card');
      assert.deepEqual(split(await c.say('__mine', null, { tap: '__mine' })), [121, 100, 21, 10], 'his 10 tapped again');
      assert.deepEqual(split(asked(await c.say('no, 21', { vat_pct: 21 }), 'no, 21 again', RATE_Q)), [121, 100, 21, 10]);
    }
    // words about something else beside his 10 % (the model leaving the rate alone): no question
    for (const photo of [true, false]) {
      const c = await start19(photo, readObras, [121, 100, 21, 21], [R10]);
      const p = await c.say('paid by card', { method: 'card' });
      assert.ok(!p.question, JSON.stringify(p.question));
      assert.deepEqual(split(p), [121, 100, 21, 10]);
    }
  });

  test(mode + ' round 19: "Which IVA rate?" open: words that point back with the invoice\'s own base and IVA keep the question', async () => {
    const Y = [
      [false, T110R, 'sorry, forget that, the IVA is as on the invoice', { vat_pct: 21 }, 'no, as on the invoice: base 100 and IVA 21', { net: 100, vat: 21 }],
      [false, T110R, 'sorry, forget that, everything as printed on the invoice', { net: 100, vat: 21, vat_pct: 21 }, 'olvida lo que dije, base 100 e IVA 21 como en la factura', { net: 100, vat: 21 }],
      [true, T110R, 'sorry, forget that, the IVA is as on the invoice', { vat_pct: 21 }, 'forget my figures, the invoice\'s 100 and 21 are right', { net: 100, vat: 21 }],
      [false, ['the total was 125, IVA at 10%', { amount: 125, vat_pct: 10 }, [125, null, null, 10]], 'sorry, forget that, the IVA is as on the invoice', { vat_pct: 21 }, 'forget that, the IVA is 21 as on the invoice', { vat: 21 }],
    ];
    for (const photo of [true, false]) for (const [np, first, back, backF, w, f] of Y) {
      const c = await start19(photo, np ? readNoPct19 : readObras, np ? [121, 100, 21, null] : [121, 100, 21, 21], [first]);
      const q0 = asked(await c.say(back, backF), 'take-back', RATE_Q);
      const q = asked(await c.say(w, f), w + ' (round 18: dropped, 10 written)', RATE_Q);
      assert.deepEqual(split(q), split(q0), w + ': the card as it stood');
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [first[2][0], null, null, 21], w + ': the invoice\'s rate tapped');
    }
  });

  test(mode + ' round 19: a take-back while another figures question is open is asked as one, and a total of his after it keeps it', async () => {
    for (const photo of [true, false]) for (const [qw, qf] of [['sorry, the IVA is as printed on the invoice', { vat: 21 }], ['it was paid by card', { method: 'card', net: 100, vat: 21 }]]) for (const [bw, bf] of [['sorry, forget that, everything as printed on the invoice', { net: 100, vat: 21, vat_pct: 21 }], ['forget the 10%, the IVA rate is the one on the invoice', { vat_pct: 21 }]]) {
      const c = await start19(photo, readObras, [121, 100, 21, 21], [HIS19]);
      const q1 = asked(await c.say(qw, qf), qw);
      assert.deepEqual(split(q1), [121, 110, 11, 10], qw);
      const q2 = asked(await c.say(bw, bf), bw + ' (round 18: the same question again)', FIGS_Q);
      assert.deepEqual(split(q2), [121, 110, 11, 10], bw + ': his figures while asked');
      const q3 = asked(await c.say('the total was 125', { amount: 125 }), '125 (round 18: 125 written at 10)', RATE_Q);
      assert.deepEqual(split(q3), [125, null, null, 10], '125');
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [125, null, null, 21], '125: the invoice\'s rate tapped');
    }
  });

  test(mode + ' round 19: words that point back naming his old figure, the model echoing it with the invoice\'s rate: the question stays', async () => {
    const X = ['no wait, not 11, the IVA rate is as on the invoice', 'forget the 11, the IVA is as on the invoice', 'the IVA is as on the invoice, not the 11 I said', 'olvida el 11, el IVA es el de la factura', 'vergiss die 11, die MwSt wie auf der Rechnung'];
    for (const photo of [true, false]) for (const w of X) for (const [tap, want] of [['__read', [121, 100, 21, 21]], ['__mine', [121, 110, 11, 10]]]) {
      const c = await start19(photo, readObras, [121, 100, 21, 21], [HIS19]);
      const q0 = asked(await c.say('no, the IVA was 21% after all', { vat_pct: 21 }), '21 after all', FIGS_Q);
      const q = asked(await c.say(w, { net: 110, vat: 11, vat_pct: 21 }), w + ' (round 18: dropped)', FIGS_Q);
      assert.deepEqual(split(q), split(q0), w + ': the card as it stood');
      assert.deepEqual(split(await c.say(tap, null, { tap })), want, w + ' ' + tap);
    }
  });
}

// round 20 (check B of round 19). (1) After his answer to "Which IVA rate?", words that take it back ("no, the other one",
// "wrong button", "oops", "einundzwanzig") with the model giving the other rate: asked again, his answer on the card
// meanwhile (round 19 kept his answer with no question: read.kept). (2) A rate he changes toward one that is not the
// invoice's, in words the code does not read as a rate ("the rate is 10, not 21", "IVA reducido", "no, 4", "no, está
// exento"): asked with the rates alone, "Which IVA rate: 21 %, or 10 %?" ("10 % as you said, or 4 %?" beside his 10), the
// card's rate meanwhile (round 19 kept the card's rate with no question; live wrote the model's). A receipt read without
// its rate: "none, or 10 %?". (3) A take-back in a message that also asks another question ("forget that, the IVA is as on
// the invoice, and it was for Can Nova", "no, 21, and the total was 600000"): that question first, then the rate question
// (round 19 wrote his 10 % with no question after the villa's answer).
for (const mode of MODES) {
  const R10s = ['the IVA was at 10%', { vat_pct: 10 }, [121, 100, 21, 10]];
  const start20 = async (photo, rd, want, first) => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', rd, photo ? { image: true } : {})), want);
    for (const [w, f, cardWant] of first) { const p = await c.say(w, f); if (cardWant) assert.deepEqual(split(p), cardWant, w); }
    return c;
  };
  const tapRead = async (c, want, label) => assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), want, label + ': the other tapped');
  test(mode + ' round 20: after his answer, words that take it back with the other rate ask again', async () => {
    const AF = ['no, the other one', 'sorry, I was wrong', 'wrong button', 'I tapped the wrong one', 'oops', 'go with the other one', 'einundzwanzig', 'eenentwintig', 'perdona, la otra', "non, l'autre", 'nein, das andere', 'nee, de andere'];
    for (const photo of [true, false]) for (const w of AF) {
      const c = await start20(photo, readObras, [121, 100, 21, 21], [R10s]);
      asked(await c.say('no, 21', { vat_pct: 21 }), 'no, 21', RATE_Q);
      assert.deepEqual(split(await c.say('__mine', null, { tap: '__mine' })), [121, 100, 21, 10], w + ': his 10 tapped');
      const q = asked(await c.say(w, { vat_pct: 21 }), w + ' after his tap (round 19: 10 kept with no question)', RATE_Q);
      assert.deepEqual(split(q), [121, 100, 21, 10], w + ': his tap while asked');
      await tapRead(c, [121, 100, 21, 21], w);
    }
    // the other way: the invoice's 21 tapped, then words that take it back with the model giving 10
    for (const photo of [true, false]) for (const w of ['no, the other one', 'sorry, I was wrong', 'diez']) {
      const c = await start20(photo, readObras, [121, 100, 21, 21], [R10s]);
      asked(await c.say('no, 21', { vat_pct: 21 }), 'no, 21', RATE_Q);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [121, 100, 21, 21], w + ': 21 tapped');
      // round 21: the 21 he tapped is not "as you said" (round 20 asserted that label)
      const q = asked(await c.say(w, { vat_pct: 10 }), w + ' after 21 tapped (round 19: 21 kept with no question)', /^Which IVA rate: 21 %, or 10 %\?$/);
      assert.deepEqual(split(q), [121, 100, 21, 21], w + ': 21 while asked');
      await tapRead(c, [121, 100, 21, 10], w);
    }
  });
  test(mode + ' round 20: a rate changed toward one that is not the invoice\'s, in words the code does not read as a rate, is asked', async () => {
    // no rate of his: the invoice's 21 on the card
    for (const photo of [true, false]) for (const w of ['the rate is 10, not 21', 'el tipo es el 10', 'le taux est de 10', 'IVA reducido', 'no, 10', 'no, es el reducido', 'the IVA is 10, not 21']) {
      for (const [tap, want] of [['__mine', [121, 100, 21, 21]], ['__read', [121, 100, 21, 10]]]) {
        const c = await start20(photo, readObras, [121, 100, 21, 21], []);
        const q = asked(await c.say(w, { vat_pct: 10 }), w + ' (round 19: 21 kept with no question)', /^Which IVA rate: 21 %, or 10 %\?$/);
        assert.deepEqual(split(q), [121, 100, 21, 21], w + ': the card\'s rate while asked');
        assert.deepEqual(q.question.options.map(o => o.label), ['21 %', '10 %']);
        assert.deepEqual(split(await c.say(tap, null, { tap })), want, w + ' ' + tap);
      }
    }
    // his 10 %, then another rate: "10 % as you said, or 4 %?"
    for (const photo of [true, false]) for (const [w, r] of [['no, 4', 4], ['sorry, it was 4 after all', 4], ['perdona, era el 4', 4], ['no, it is the super-reduced one', 4], ['no, 0', 0], ['no, this one is exempt', 0], ['no, está exento', 0]]) {
      const c = await start20(photo, readObras, [121, 100, 21, 21], [R10s]);
      const q = asked(await c.say(w, { vat_pct: r }), w + ' (round 19: 10 kept with no question)', new RegExp('^Which IVA rate: 10 % as you said, or ' + r + ' %\\?$'));
      assert.deepEqual(split(q), [121, 100, 21, 10], w + ': his 10 while asked');
      await tapRead(c, [121, 100, 21, r], w);
    }
    // a receipt read without its rate: "none, or 10 %?"
    for (const photo of [true, false]) for (const w of ['no, 10', 'IVA reducido', 'the rate is 10']) {
      const c = await start20(photo, Object.assign({}, readObras, { vat_pct: null }), [121, 100, 21, null], []);
      const q = asked(await c.say(w, { vat_pct: 10 }), w + ' (round 19: left empty with no question)', /^Which IVA rate: none, or 10 %\?$/);
      assert.deepEqual(split(q), [121, 100, 21, null], w + ': empty while asked');
      await tapRead(c, [121, 100, 21, 10], w);
    }
    // his 10 %, "no, 21", the invoice's tapped, then "no, 10": asked again
    for (const photo of [true, false]) {
      const c = await start20(photo, readObras, [121, 100, 21, 21], [R10s]);
      asked(await c.say('no, 21', { vat_pct: 21 }), 'no, 21', RATE_Q);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [121, 100, 21, 21]);
      // round 21: the 21 he tapped is not "as you said" (round 20 asserted that label)
      assert.deepEqual(split(asked(await c.say('no, 10', { vat_pct: 10 }), 'no, 10 after 21 tapped', /^Which IVA rate: 21 %, or 10 %\?$/)), [121, 100, 21, 21]);
      await tapRead(c, [121, 100, 21, 10], 'no, 10');
    }
  });
  test(mode + ' round 20: a take-back with another question in the same message: that question first, then the rate question', async () => {
    for (const photo of [true, false]) for (const w of ['forget that, the IVA is as on the invoice, and it was for Can Nova', 'no, 21, and it was for Can Nova', 'olvida eso, el IVA es como en la factura, y era para Can Nova']) {
      for (const [tap, want] of [['__mine', [121, 100, 21, 10]], ['__read', [121, 100, 21, 21]]]) {
        const c = await start20(photo, readObras, [121, 100, 21, 21], [R10s]);
        const v = await c.say(w, { vat_pct: 21, house_id: 'Can Nova' });
        assert.equal(v.question && v.question.field, 'house_id', w + ': the villa first: ' + JSON.stringify(v.question));
        assert.deepEqual(split(v), [121, 100, 21, 10], w + ': his 10 while the villa is asked');
        const o = v.question.options[0];
        const q = asked(await c.say(o.label, null, { tap: o.id }), w + ': after the villa (round 19: 10 written with no question)', RATE_Q);
        assert.deepEqual(split(q), [121, 100, 21, 10], w + ': his 10 while asked');
        assert.deepEqual(split(await c.say(tap, null, { tap })), want, w + ' ' + tap);
      }
    }
    // the limit on questions never drops it: "no, 21" eight times in one chat, his 10 tapped each time, is asked each
    // time (round 19: the seventh kept his 10 with no question)
    for (const photo of [true, false]) {
      const c = await start20(photo, readObras, [121, 100, 21, 21], [R10s]);
      for (let i = 1; i <= 8; i++) {
        assert.deepEqual(split(asked(await c.say('no, 21', { vat_pct: 21 }), 'no, 21 #' + i, RATE_Q)), [121, 100, 21, 10], 'no, 21 #' + i);
        if (i < 8) assert.deepEqual(split(await c.say('__mine', null, { tap: '__mine' })), [121, 100, 21, 10], 'his 10 tapped #' + i);
      }
      await tapRead(c, [121, 100, 21, 21], 'no, 21 #8');
    }
    // a total the app finds too large: "Is the total 600,000 €?" first, then the rate question at that total
    for (const photo of [true, false]) {
      const c = await start20(photo, readObras, [121, 100, 21, 21], [R10s]);
      const t = await c.say('no, 21, and the total was 600000', { vat_pct: 21, amount: 600000 });
      assert.equal(t.question && t.question.field, 'amount', 'the total first: ' + JSON.stringify(t.question));
      const o = t.question.options.find(x => Number(x.id) === 600000);
      assert.ok(o, JSON.stringify(t.question.options));
      assert.deepEqual(split(asked(await c.say(o.label, null, { tap: o.id }), '600000 tapped (round 19: 10 written with no question)', RATE_Q)), [600000, null, null, 10]);
      await tapRead(c, [600000, null, null, 21], '600000');
    }
  });
}

// round 21 (the shipper's rerun of the round-8 checks on round 20). The labels of "Which IVA rate?" say only what is so:
// "as you said" only on the rate he stated, "as on the invoice" / "as in your first message" only on the invoice's own
// rate. A percent the model takes for the rate ("he charged 10% extra for the urgency") is asked with the rates alone,
// and a total of his after it asks again at that total with the rates alone (round 20: "none, or 10 % as on the
// invoice?", the invoice at 21 %); his own take-back keeps both labels at a new total.
for (const mode of MODES) {
  const R10t = ['the IVA was at 10%', { vat_pct: 10 }, [121, 100, 21, 10]];
  const start21 = async (photo, rd, want, first) => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', rd, photo ? { image: true } : {})), want);
    for (const [w, f, cardWant] of first) { const p = await c.say(w, f); if (cardWant) assert.deepEqual(split(p), cardWant, w); }
    return c;
  };
  test(mode + ' round 21: a rate that is not the invoice\'s is never labelled as the invoice\'s, also asked again at a new total', async () => {
    const P = [['he charged 10% extra for the urgency', 10], ['there is a 15% retention on it', 15], ['and we paid 50% of it upfront', 50]];
    for (const photo of [true, false]) for (const [w, r] of P) for (const tap of ['__mine', '__read']) {
      const c = await start21(photo, readObras, [121, 100, 21, 21], []);
      const q1 = asked(await c.say(w, { vat_pct: r }), w, new RegExp('^Which IVA rate: 21 %, or ' + r + ' %\\?$'));
      assert.deepEqual(split(q1), [121, 100, 21, 21], w + ': the invoice\'s rate while asked');
      const q2 = asked(await c.say('the total was 125', { amount: 125 }), w + ', then 125 (round 20: "' + r + ' % as on the invoice")', new RegExp('^Which IVA rate: none, or ' + r + ' %\\?$'));
      assert.deepEqual(split(q2), [125, null, null, null], w + ': 125 while asked');
      assert.deepEqual(split(await c.say(tap, null, { tap })), [125, null, null, tap === '__mine' ? null : r], w + ' ' + tap);
    }
    // his own take-back, then a total of his: still "10 % as you said, or 21 % as on the invoice?"
    for (const photo of [true, false]) for (const tap of ['__mine', '__read']) {
      const c = await start21(photo, readObras, [121, 100, 21, 21], [R10t]);
      asked(await c.say('sorry, forget that, the IVA is as on the invoice', { vat_pct: 21 }), 'take-back', RATE_Q);
      const q = asked(await c.say('the total was 125', { amount: 125 }), 'take-back, then 125', RATE_Q);
      assert.deepEqual(split(q), [125, null, null, 10], 'take-back, then 125: his 10 while asked');
      assert.deepEqual(split(await c.say(tap, null, { tap })), [125, null, null, tap === '__mine' ? 10 : 21], 'take-back, then 125 ' + tap);
    }
  });
  // check A of round 20: "Which IVA rate?" open and his own base and IVA as the reply, his words stating no rate. His
  // figures answer it where they carry one of its two rates (round 20 dropped the question and wrote 110 + 11 at 21, also
  // with the model echoing 21; live wrote 10); where they carry neither it is asked again beside them, each tap writing
  // the rate it names
  test(mode + ' round 21: "Which IVA rate?" open, his own base and IVA answer it where they carry one of its rates, else it is asked again', async () => {
    const RQ = /^Which IVA rate: 21 %, or 10 %\?$/;
    for (const photo of [true, false]) for (const f of [{ net: 110, vat: 11 }, { net: 110, vat: 11, vat_pct: 21 }]) {
      const c = await start21(photo, readObras, [121, 100, 21, 21], []);
      assert.deepEqual(split(asked(await c.say('no, 10', { vat_pct: 10 }), 'no, 10', RQ)), [121, 100, 21, 21], 'no, 10: the card while asked');
      const p = await c.say('the base was 110 and the IVA 11', f);
      assert.ok(!p.question, 'his 110 + 11 answer it: ' + JSON.stringify(p.question));
      assert.deepEqual(split(p), [121, 110, 11, 10], 'his 110 + 11 ' + JSON.stringify(f) + ' (round 20: at 21)');
    }
    for (const photo of [true, false]) {
      let c = await start21(photo, readObras, [121, 100, 21, 21], [R10t]);
      asked(await c.say('no, 4', { vat_pct: 4 }), 'no, 4', /^Which IVA rate: 10 % as you said, or 4 %\?$/);
      assert.deepEqual(split(await c.say('the base was 116.35 and the IVA 4.65', { net: 116.35, vat: 4.65 })), [121, 116.35, 4.65, 4], 'his 116.35 + 4.65 (round 20: at 10)');
      c = await start21(photo, readObras, [121, 100, 21, 21], [R10t]);
      asked(await c.say('no, this one is exempt', { vat_pct: 0 }), 'exempt', /^Which IVA rate: 10 % as you said, or 0 %\?$/);
      assert.deepEqual(split(await c.say('the base was 121 and the IVA 0', { net: 121, vat: 0 })), [121, 121, 0, 0], 'his 121 + 0 (round 20: at 10)');
    }
    for (const photo of [true, false]) for (const tap of ['__mine', '__read']) {
      const c = await start21(photo, readObras, [121, 100, 21, 21], []);
      asked(await c.say('no, 10', { vat_pct: 10 }), 'no, 10', RQ);
      const q = asked(await c.say('the base was 105 and the IVA 16', { net: 105, vat: 16 }), 'his 105 + 16 carry neither rate (round 20: written at 21 with no question)', RQ);
      assert.deepEqual(split(q), [121, 105, 16, 21], 'his 105 + 16 while asked');
      assert.deepEqual(split(await c.say(tap, null, { tap })), [121, 105, 16, tap === '__mine' ? 21 : 10], '105 + 16 ' + tap);
    }
  });
  // check A of round 20, item 2: "as you said" only on a rate in his own words, never on one he only tapped (round 20:
  // "21 % as you said, or 10 %?" after he tapped 21 and typed 10); a rate he said and then tapped keeps it
  test(mode + ' round 21: "as you said" is never the label of a rate he only tapped', async () => {
    const PLAIN = /^Which IVA rate: 21 %, or 10 %\?$/;
    for (const photo of [true, false]) for (const tap of ['__mine', '__read']) {
      // 'no, 10', 21 tapped, 'no, 10' again
      let c = await start21(photo, readObras, [121, 100, 21, 21], []);
      asked(await c.say('no, 10', { vat_pct: 10 }), 'no, 10', PLAIN);
      assert.deepEqual(split(await c.say('__mine', null, { tap: '__mine' })), [121, 100, 21, 21], '21 tapped');
      assert.deepEqual(split(asked(await c.say('no, 10', { vat_pct: 10 }), 'no, 10 after 21 tapped (round 20: "21 % as you said")', PLAIN)), [121, 100, 21, 21]);
      assert.deepEqual(split(await c.say(tap, null, { tap })), [121, 100, 21, tap === '__mine' ? 21 : 10], 'no, 10 again ' + tap);
      // his 10, the invoice's 21 tapped, then the model slipping 10
      c = await start21(photo, readObras, [121, 100, 21, 21], [R10t]);
      asked(await c.say('paid by card', { method: 'card', vat_pct: 21 }), 'paid by card, 21', RATE_Q);
      assert.deepEqual(split(await c.say('__read', null, { tap: '__read' })), [121, 100, 21, 21], 'the invoice\'s 21 tapped');
      assert.deepEqual(split(asked(await c.say('it was in November', { vat_pct: 10 }), 'the model slipping 10 after 21 tapped (round 20: "21 % as you said")', PLAIN)), [121, 100, 21, 21]);
      assert.deepEqual(split(await c.say(tap, null, { tap })), [121, 100, 21, tap === '__mine' ? 21 : 10], 'slip 10 ' + tap);
    }
    // his 10 in words, tapped as his: still "10 % as you said"
    for (const photo of [true, false]) {
      const c = await start21(photo, readObras, [121, 100, 21, 21], [R10t]);
      asked(await c.say('no, 21', { vat_pct: 21 }), 'no, 21', RATE_Q);
      assert.deepEqual(split(await c.say('__mine', null, { tap: '__mine' })), [121, 100, 21, 10], 'his 10 tapped');
      asked(await c.say('no, 21', { vat_pct: 21 }), 'no, 21 again', RATE_Q);
    }
  });
}

// round 22 (check A of round 21). "Which IVA rate?" is never closed by a reply that does not answer it: his own base and
// IVA that carry neither of its rates and do not make the total keep it, asked once "Is the total X?" is answered, or at
// once when that is not asked (round 21 wrote the rate he had taken back or turned down with no question); and the rate
// question owed behind "Which villa?" is answered by his base and IVA in the same reply as the villa, as the open one is
// (round 21 wrote 110 + 11 at 21, or with no rate on a receipt read without one; live wrote 10)
for (const mode of MODES) {
  const R10u = ['the IVA was at 10%', { vat_pct: 10 }, [121, 100, 21, 10]];
  const RQ = /^Which IVA rate: 21 %, or 10 %\?$/, RQnone = /^Which IVA rate: none, or 10 %\?$/;
  const start22 = async (photo, rd, want, first) => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', rd, photo ? { image: true } : {})), want);
    for (const [w, f, cardWant] of first) { const p = await c.say(w, f); if (cardWant) assert.deepEqual(split(p), cardWant, w); }
    return c;
  };
  test(mode + ' round 22: his base and IVA that carry neither rate and do not make the total keep "Which IVA rate?", after the total', async () => {
    for (const photo of [true, false]) for (const tap of ['__mine', '__read']) {
      // "no, 10", then 200 + 30 (15 %): "Is the total 230 €?", 230 tapped, then the rate question beside them
      let c = await start22(photo, readObras, [121, 100, 21, 21], []);
      asked(await c.say('no, 10', { vat_pct: 10 }), 'no, 10', RQ);
      const t = await c.say('the base was 200 and the IVA 30', { net: 200, vat: 30 });
      assert.equal(t.question && t.question.field, 'amount', '200 + 30: the total first: ' + JSON.stringify(t.question));
      const o = t.question.options.find(x => Number(x.id) === 230);
      assert.ok(o, JSON.stringify(t.question.options));
      const q = asked(await c.say(o.label, null, { tap: o.id }), '230 tapped (round 21: 21 written with no question)', RQ);
      assert.deepEqual(split(q), [230, 200, 30, 21], '230: the card while asked');
      assert.deepEqual(split(await c.say(tap, null, { tap })), [230, 200, 30, tap === '__mine' ? 21 : 10], '230 ' + tap);
      // his 10, his take-back, then 200 + 8 (4 %) and the total typed: the take-back's question again at 208
      c = await start22(photo, readObras, [121, 100, 21, 21], [R10u]);
      asked(await c.say('sorry, forget that, the IVA is as on the invoice', { vat_pct: 21 }), 'take-back', RATE_Q);
      const t2 = await c.say('the base was 200 and the IVA 8', { net: 200, vat: 8 });
      assert.equal(t2.question && t2.question.field, 'amount', '200 + 8: the total first: ' + JSON.stringify(t2.question));
      const q2 = asked(await c.say('the total was 208', { amount: 208 }), '208 typed (round 21: his 10 written with no question)', RATE_Q);
      assert.deepEqual(split(q2), [208, 200, 8, 10], '208: his 10 while asked');
      assert.deepEqual(split(await c.say(tap, null, { tap })), [208, 200, 8, tap === '__mine' ? 10 : 21], '208 ' + tap);
      // 110 + 11.50, off the total by 0.50 (no "Is the total X?"): the rate question at once, base and IVA left empty
      c = await start22(photo, readObras, [121, 100, 21, 21], []);
      asked(await c.say('no, 10', { vat_pct: 10 }), 'no, 10', RQ);
      const q3 = asked(await c.say('the base was 110 and the IVA 11.50', { net: 110, vat: 11.5 }), '110 + 11.50 (round 21: no question)', RQ);
      assert.deepEqual(split(q3).slice(0, 3), [121, null, null], '110 + 11.50 do not make 121: left empty while asked');
      assert.deepEqual(split(await c.say(tap, null, { tap })), [121, null, null, tap === '__mine' ? 21 : 10], '110 + 11.50 ' + tap);
    }
  });
  test(mode + ' round 22: the rate question owed behind "Which villa?" is answered by his base and IVA given with the villa', async () => {
    for (const photo of [true, false]) for (const [rd, want0, q0] of [[readObras, [121, 100, 21, 21], RQ], [Object.assign({}, readObras, { vat_pct: null }), [121, 100, 21, null], RQnone]]) {
      const label = rd.vat_pct === null ? 'no rate read: ' : '';
      // 110 + 11 carry the 10 he said: taken with no question
      let c = await start22(photo, rd, want0, []);
      let v = await c.say('no, 10, and it was for Can Nova', { vat_pct: 10, house_id: 'Can Nova' });
      assert.equal(v.question && v.question.field, 'house_id', label + 'the villa first: ' + JSON.stringify(v.question));
      const p = await c.say('Can Blau, and the base was 110 and the IVA 11', { house_id: 'h1', net: 110, vat: 11 });
      assert.ok(!p.question, label + 'his 110 + 11 answer it: ' + JSON.stringify(p.question));
      assert.deepEqual(split(p), [121, 110, 11, 10], label + 'Can Blau with 110 + 11 (round 21: at ' + (rd.vat_pct === null ? 'no rate' : '21') + ')');
      // 105 + 16 carry neither rate and make the total: asked beside them
      for (const tap of ['__mine', '__read']) {
        c = await start22(photo, rd, want0, []);
        v = await c.say('no, 10, and it was for Can Nova', { vat_pct: 10, house_id: 'Can Nova' });
        assert.equal(v.question && v.question.field, 'house_id', label + 'the villa first');
        const q = asked(await c.say('Can Blau, and the base was 105 and the IVA 16', { house_id: 'h1', net: 105, vat: 16 }), label + 'Can Blau with 105 + 16 (round 21: no question)', q0);
        assert.deepEqual(split(q), [121, 105, 16, rd.vat_pct === null ? null : 21], label + '105 + 16 while asked');
        assert.deepEqual(split(await c.say(tap, null, { tap })), [121, 105, 16, tap === '__read' ? 10 : rd.vat_pct === null ? null : 21], label + '105 + 16 ' + tap);
      }
    }
  });
}

// round 22 (check B of round 21). The rate he taps on "Which IVA rate?" is the rate written, also beside his own base and
// IVA that carry neither rate (round 21 wrote the 10 he had taken back whichever button he tapped); his base and IVA
// given in two messages answer it as in one; it waits behind "Is the total X?" also when the total he taps empties the
// card's rate; 0 + 0 tells no rate; and "as in your first message" is said only of a rate his first message held
for (const mode of MODES) {
  const R10u = ['the IVA was at 10%', { vat_pct: 10 }, null];
  const RQ = /^Which IVA rate: 21 %, or 10 %\?$/, RQnone = /^Which IVA rate: none, or 10 %\?$/;
  const rdNone = Object.assign({}, readObras, { vat_pct: null });
  const begin = async (photo, rd, want) => {
    const c = chat(mode);
    assert.deepEqual(split(await c.say(photo ? 'Obras invoice' : 'Obras invoice 121, base 100, IVA 21', rd, photo ? { image: true } : {})), want);
    return c;
  };
  test(mode + ' round 22: the rate tapped on the take-back\'s question asked again beside his base and IVA is the rate written', async () => {
    for (const photo of [true, false]) for (const [rd, want0] of [[readObras, [121, 100, 21, 21]], [rdNone, [121, 100, 21, null]]]) for (const [w, f] of [['the base was 105 and the IVA 16', { net: 105, vat: 16 }], ['the base was 116.35 and the IVA 4.65', { net: 116.35, vat: 4.65 }]]) for (const tap of ['__mine', '__read']) {
      const label = (rd.vat_pct === null ? 'no rate read: ' : '') + w;
      const c = await begin(photo, rd, want0);
      await c.say(R10u[0], R10u[1]);
      asked(await c.say('sorry, forget that, the IVA is as on the invoice', { vat_pct: 21 }), label + ': take-back', RATE_Q);
      const q = asked(await c.say(w, f), label + ': asked again beside them', RATE_Q);
      assert.deepEqual(split(q), [121, f.net, f.vat, 10], label + ': his 10 while asked');
      assert.deepEqual(split(await c.say(tap, null, { tap })), [121, f.net, f.vat, tap === '__mine' ? 10 : 21], label + ' ' + tap + ' (round 21: 10 either way)');
    }
  });
  test(mode + ' round 22: his base and IVA given in two messages answer "Which IVA rate?" as in one', async () => {
    for (const photo of [true, false]) {
      // the IVA, "Is the total 111 €?" left open, then the base: 110 + 11 carry the 10 he said
      let c = await begin(photo, readObras, [121, 100, 21, 21]);
      asked(await c.say('no, 10', { vat_pct: 10 }), 'no, 10', RQ);
      const t = await c.say('the IVA was 11', { vat: 11 });
      assert.equal(t.question && t.question.field, 'amount', 'the IVA alone: the total first: ' + JSON.stringify(t.question));
      const p = await c.say('the base was 110', { net: 110 });
      assert.ok(!p.question, 'his 110 + 11 answer it: ' + JSON.stringify(p.question));
      assert.deepEqual(split(p), [121, 110, 11, 10], 'the IVA, then the base (round 21: 110 + 11 at 21)');
      // 116.35 + 4.65 carry neither: asked beside them
      for (const tap of ['__mine', '__read']) {
        c = await begin(photo, readObras, [121, 100, 21, 21]);
        asked(await c.say('no, 10', { vat_pct: 10 }), 'no, 10', RQ);
        const t2 = await c.say('the IVA was 4.65', { vat: 4.65 });
        assert.equal(t2.question && t2.question.field, 'amount', 'the IVA alone: the total first');
        const q = asked(await c.say('the base was 116.35', { net: 116.35 }), '116.35 + 4.65 (round 21: no question)', RQ);
        assert.deepEqual(split(q), [121, 116.35, 4.65, 21], '116.35 + 4.65 while asked');
        assert.deepEqual(split(await c.say(tap, null, { tap })), [121, 116.35, 4.65, tap === '__mine' ? 21 : 10], '116.35 + 4.65 ' + tap);
      }
    }
  });
  test(mode + ' round 22: "Which IVA rate?" waits behind "Is the total X?" also when the total he taps empties the card\'s rate', async () => {
    for (const photo of [true, false]) for (const tap of ['__mine', '__read']) {
      const c = await begin(photo, readObras, [121, 100, 21, 21]);
      asked(await c.say('no, 10', { vat_pct: 10 }), 'no, 10', RQ);
      const t = await c.say('the base was 110 and the IVA 16', { net: 110, vat: 16 });
      assert.equal(t.question && t.question.field, 'amount', '110 + 16: the total first');
      const o = t.question.options.find(x => Number(x.id) === 121);
      assert.ok(o, JSON.stringify(t.question.options));
      const q = asked(await c.say(o.label, null, { tap: o.id }), '121 tapped (round 21: rate left empty, no question)', RQ);
      assert.deepEqual(split(q), [121, null, null, null], '121: base, IVA and rate empty while asked (4/24)');
      assert.deepEqual(split(await c.say(tap, null, { tap })), [121, null, null, tap === '__mine' ? 21 : 10], '121 ' + tap);
    }
  });
  test(mode + ' round 22: a base and an IVA of 0 tell no rate: "Which IVA rate?" is asked again', async () => {
    for (const photo of [true, false]) for (const [rd, want0, q0] of [[readObras, [121, 100, 21, 21], RQ], [rdNone, [121, 100, 21, null], RQnone]]) for (const tap of ['__mine', '__read']) {
      const label = rd.vat_pct === null ? 'no rate read: ' : '';
      const c = await begin(photo, rd, want0);
      asked(await c.say('no, 10', { vat_pct: 10 }), label + 'no, 10', q0);
      const q = asked(await c.say('the base was 0 and the IVA 0', { net: 0, vat: 0 }), label + '0 + 0 (round 21: 10 written with no question)', q0);
      assert.deepEqual(split(q).slice(0, 3), [121, null, null], label + '0 + 0 do not make 121: left empty while asked');
      assert.deepEqual(split(await c.say(tap, null, { tap })), [121, null, null, tap === '__read' ? 10 : rd.vat_pct === null ? null : 21], label + '0 + 0 ' + tap);
    }
  });
  test(mode + ' round 22: his base and IVA that carry the other rate but not the total: that rate kept as his, the total asked first', async () => {
    for (const photo of [true, false]) for (const tot of [121, 125]) {
      // a receipt read without its rate, his total 125, "IVA reducido": "none, or 10 %?"; then 110 + 11 (10 %, 121)
      const c = await begin(photo, rdNone, [121, 100, 21, null]);
      assert.deepEqual(split(await c.say('the total was 125', { amount: 125 })), [125, null, null, null], 'his 125');
      asked(await c.say('IVA reducido', { vat_pct: 10 }), 'IVA reducido', RQnone);
      const t = await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
      assert.equal(t.question && t.question.field, 'amount', '110 + 11 at 125: the total first: ' + JSON.stringify(t.question));
      const o = t.question.options.find(x => Number(x.id) === tot);
      assert.ok(o, JSON.stringify(t.question.options));
      const r = await c.say(o.label, null, { tap: o.id });
      assert.equal(r.question, null, tot + ' tapped: the 10 his base and IVA carry answered the rate question (round 21: none kept): ' + JSON.stringify(r.question));
      assert.deepEqual(split(r), tot === 121 ? [121, 110, 11, 10] : [125, null, null, 10], tot + ' tapped');
    }
  });
  test(mode + ' round 22: his base and IVA stated again after a total of his emptied them answer "Which IVA rate?" as when given new', async () => {
    for (const photo of [true, false]) for (const tot of [121, 125]) {
      const c = await begin(photo, readObras, [121, 100, 21, 21]);
      assert.deepEqual(split(await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 })).slice(0, 3), [121, 110, 11], '110 + 11');
      asked(await c.say('paid by card', { method: 'card', vat_pct: 10 }), 'the model gives 10', RQ);
      const q = asked(await c.say('the total was 125', { amount: 125 }), 'his 125', RQnone);
      assert.deepEqual(split(q), [125, null, null, null], 'his 125: base and IVA emptied (4/24)');
      const t = await c.say('la base era 110 y el IVA 11', { net: 110, vat: 11 });
      assert.equal(t.question && t.question.field, 'amount', '110 + 11 again at 125: the total first (round 21: question dropped, rate left empty): ' + JSON.stringify(t.question));
      const o = t.question.options.find(x => Number(x.id) === tot);
      assert.ok(o, JSON.stringify(t.question.options));
      const r = await c.say(o.label, null, { tap: o.id });
      assert.equal(r.question, null, tot + ' tapped: the 10 his base and IVA carry answered the rate question: ' + JSON.stringify(r.question));
      assert.deepEqual(split(r), tot === 121 ? [121, 110, 11, 10] : [125, null, null, 10], tot + ' tapped');
    }
  });
  test(mode + ' round 22: the invoice\'s rate tapped while "Is the total X?" waits, beside his base and IVA that carry his rate: his figures keep it', async () => {
    for (const photo of [true, false]) for (const last of ['__mine', '__read']) {
      const c = await begin(photo, readObras, [121, 100, 21, 21]);
      await c.say('the total was 125', { amount: 125 });
      const s0 = await c.say('the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 });
      assert.equal(s0.question && s0.question.field, 'amount', 'his 110 + 11 at 125: ' + JSON.stringify(s0.question));
      asked(await c.say('sorry, forget the 10%, the IVA is as on the invoice', { vat_pct: 21 }), 'take-back', RATE_Q);
      const t = await c.say('__read', null, { tap: '__read' });
      assert.equal(t.question && t.question.field, 'amount', '21 tapped: "Is the total 121?" again: ' + JSON.stringify(t.question));
      const o = t.question.options.find(x => Number(x.id) === 121);
      assert.ok(o, JSON.stringify(t.question.options));
      const f = await c.say(o.label, null, { tap: o.id });
      assert.equal(f.question && f.question.field, 'figures', '121: "Which base and IVA?": ' + JSON.stringify(f.question));
      assert.deepEqual(split(await c.say(last, null, { tap: last })), last === '__mine' ? [121, 110, 11, 10] : [121, 100, 21, 21], last + ' (round 22 before this: his 110 + 11 with the rate left empty)');
    }
  });
  test(mode + ' round 22: "as in your first message" only on a rate his first message held, never one the model filled in', async () => {
    const rdP = Object.assign({}, base, { vendor: 'Plumber', category: 'maintenance_repairs', amount: 121, net: 100, vat: 21, vat_pct: 21 });
    for (const [first, re] of [['Plumber 121', /^Which IVA rate: 10 % as you said, or 21 %\?$/], ['Plumber 121 with IVA 21% included', /^Which IVA rate: 10 % as you said, or 21 % as in your first message\?$/]]) for (const tap of ['__mine', '__read']) {
      const c = chat(mode);
      assert.deepEqual(split(await c.say(first, rdP)), [121, 100, 21, 21], first);
      await c.say('the IVA was at 10%', { vat_pct: 10 });
      asked(await c.say('paid by card', { method: 'card', vat_pct: 21 }), first + ': the model gives 21 again (round 21: "21 % as in your first message" after "Plumber 121")', re);
      assert.deepEqual(split(await c.say(tap, null, { tap })), [121, 100, 21, tap === '__mine' ? 10 : 21], first + ' ' + tap);
    }
  });
}
