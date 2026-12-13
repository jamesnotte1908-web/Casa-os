# IVA round 22 tests, part 2 (check B of round 21): appended to tests/iva-turn-worker.test.mjs after tests22.py
import sys
p = sys.argv[1] + '/tests/iva-turn-worker.test.mjs'; s = open(p).read()
assert 'round 22' in s and 'check B of round 21' not in s
s = s.rstrip('\n') + '\n' + r"""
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
"""
open(p, 'w').write(s)
print('r22 tests part 2 appended')
