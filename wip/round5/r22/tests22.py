# IVA round 22 tests: appended to tests/iva-turn-worker.test.mjs. python3 tests22.py <tree>
import sys
p = sys.argv[1] + '/tests/iva-turn-worker.test.mjs'; s = open(p).read()
assert 'round 22' not in s
s = s.rstrip('\n') + '\n' + r"""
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
"""
open(p, 'w').write(s)
print('r22 tests appended')
