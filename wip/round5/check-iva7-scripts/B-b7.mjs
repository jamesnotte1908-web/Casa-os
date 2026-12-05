// Checker B round 7 (iva7): new attacks through the real Worker /ai/intake, only the model played, both modes.
// node b7.mjs <treeRoot>
import { chat, show, r121, base } from './h.mjs';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const run = (name, fn) => (!ONLY || ONLY.test(name)) ? fn() : null;
const rd = c => { const s = c.state(); return '   read: ' + JSON.stringify(s.read) + ' rate_said ' + s.rate_said + ' asked ' + JSON.stringify(s.asked); };
for (const mode of ['complete', 'changed']) {
  // Z1: a rate taken back in words without a tax word ("the rate is 21%"), then a new total: rate_said is the one he took back
  await run('Z1', async () => { const c = chat(mode);
    await c.say('Agua invoice', r121, { image: true });
    show(mode, 'Z1 "the IVA was 10%"', await c.say('the IVA was 10%', { vat_pct: 10 }));
    show(mode, 'Z1 "sorry, the rate is 21%, as printed"', await c.say('sorry, the rate is 21%, as printed', { vat_pct: 21 }));
    console.log(rd(c));
    show(mode, 'Z1 "the total was 131 actually"', await c.say('the total was 131 actually', { amount: 131 }));
    console.log(rd(c));
  });
  // Z2: his base and IVA taken back at a typo total, in words that carry no figure ("as printed"); then the right total
  await run('Z2', async () => { const c = chat(mode);
    await c.say('Agua invoice', r121, { image: true });
    show(mode, 'Z2 "the base was 110 and the IVA 11"', await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 }));
    show(mode, 'Z2 "the total was 125"', await c.say('the total was 125', { amount: 125 }));
    show(mode, 'Z2 "no, base and IVA as printed on the invoice"', await c.say('no wait, the base and IVA as printed on the invoice', { net: 100, vat: 21 }));
    console.log(rd(c));
    show(mode, 'Z2 "and the total 121"', await c.say('and the total was 121', { amount: 121 }));
    console.log(rd(c));
  });
  // Z3: same as Z2, the model also gives the total as printed in the same message (moved): his words carry none
  await run('Z3', async () => { const c = chat(mode);
    await c.say('Agua invoice', r121, { image: true });
    show(mode, 'Z3 "the base was 110 and the IVA 11"', await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 }));
    show(mode, 'Z3 "the total was 125"', await c.say('the total was 125', { amount: 125 }));
    show(mode, 'Z3 "forget all that, everything as printed"', await c.say('forget all that, everything as printed', { amount: 121, net: 100, vat: 21 }));
    console.log(rd(c));
  });
  // Z4: IVA only read (no base); he corrects the IVA at the same total (T9) with and without a rate
  await run('Z4', async () => { const c = chat(mode);
    await c.say('Agua invoice', Object.assign({}, r121, { net: null }), { image: true });
    show(mode, 'Z4 "the IVA was 11" (model echoes 21 %)', await c.say('the IVA was 11', { vat: 11 }));
    console.log(rd(c));
  });
  await run('Z4b', async () => { const c = chat(mode);
    await c.say('Agua invoice', Object.assign({}, r121, { net: null }), { image: true });
    show(mode, 'Z4b "the IVA was 11" (model works out 10 %)', await c.say('the IVA was 11', { vat: 11, vat_pct: 10 }));
    console.log(rd(c));
  });
  await run('Z4c', async () => { const c = chat(mode);
    await c.say('Agua invoice', Object.assign({}, r121, { net: null, vat_pct: null }), { image: true });
    show(mode, 'Z4c no rate read: "the IVA was 11"', await c.say('the IVA was 11', { vat: 11 }));
    console.log(rd(c));
  });
  // Z5: base only read (no IVA); he corrects the base at the same total
  await run('Z5', async () => { const c = chat(mode);
    await c.say('Agua invoice', Object.assign({}, r121, { vat: null }), { image: true });
    show(mode, 'Z5 "the base was 110"', await c.say('the base was 110', { net: 110 }));
    console.log(rd(c));
  });
  // Z6: typed with rate in words (rate_said 21), base and IVA at 10 % that make the total (model gives 10 %), then a new total
  await run('Z6', async () => { const c = chat(mode);
    show(mode, 'Z6 "Plumber 300 with IVA 21% included"', await c.say('Plumber 300 with IVA 21% included', Object.assign({}, base, { vendor: 'Plumber', amount: 300, net: 247.93, vat: 52.07, vat_pct: 21 })));
    show(mode, 'Z6 "base 272.73 and IVA 27.27"', await c.say('sorry, base 272.73 and IVA 27.27', { net: 272.73, vat: 27.27, vat_pct: 10 }));
    console.log(rd(c));
    show(mode, 'Z6 "and the total was 350"', await c.say('and the total was 350', { amount: 350 }));
    console.log(rd(c));
  });
  // Z7: a rate he states in a typo-total message, the model's rate taken back with no tax word: "21 not 10" (no word)
  await run('Z7', async () => { const c = chat(mode);
    await c.say('Agua invoice', r121, { image: true });
    show(mode, 'Z7 "IVA at 10%: base 110 and IVA 11"', await c.say('the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }));
    show(mode, 'Z7 "no, 21%, base 100 and 21 as printed"', await c.say('no, 21%, base 100 and 21 as printed', { net: 100, vat: 21, vat_pct: 21 }));
    console.log(rd(c));
    show(mode, 'Z7 "the total was 140"', await c.say('the total was 140', { amount: 140 }));
    console.log(rd(c));
  });
}
process.exit(0);
