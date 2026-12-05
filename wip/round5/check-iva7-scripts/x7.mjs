// Checker A round 7 (iva7): new probes of the held set, through the real Worker /ai/intake, only the model played,
// both model modes. node x7.mjs <treeRoot>/
import { chat, show, r121, base } from './h.mjs';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const run = (name, fn) => (!ONLY || ONLY.test(name)) ? fn() : null;
const st = c => '   held=' + JSON.stringify((c.state().read || {}).held || null) + ' asked=' + JSON.stringify(c.state().asked) + ' skipped=' + JSON.stringify(c.state().skipped);
for (const mode of ['complete', 'changed']) {
  // X1: he takes the IVA back with words carrying no figure ("as printed"), at the tapped total, then the total as read
  await run('X1', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'X1 "the IVA was 31"', await c.say('the IVA was 31 euros', { vat: 31 }));
    show(mode, 'X1 tap 131', await c.say('131', null, { tap: '131' }));
    show(mode, 'X1 "sorry, the IVA is as printed"', await c.say('sorry, the IVA is as printed on the invoice', { vat: 21 }));
    show(mode, 'X1 "the total is 121 then"', await c.say('so the total is 121 then', { amount: 121 })); console.log(st(c));
  });
  // X2: the same after Skip
  await run('X2', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'X2 "the IVA was 31"', await c.say('the IVA was 31 euros', { vat: 31 }));
    show(mode, 'X2 Skip', await c.say('skip', null, { tap: '__skip' }));
    show(mode, 'X2 "sorry, the IVA is as printed"', await c.say('sorry, the IVA is as printed on the invoice', { vat: 21 }));
    show(mode, 'X2 "the total is 121"', await c.say('the total is 121', { amount: 121 })); console.log(st(c));
  });
  // X3: a document whose printed figures do not make its total: he taps the total as read
  await run('X3', async () => { const c = chat(mode);
    show(mode, 'X3 read 130/100/21', await c.say('Obras invoice', Object.assign({}, r121, { amount: 130 }), { image: true }));
    show(mode, 'X3 tap 130', await c.say('130', null, { tap: '130' })); console.log(st(c));
  });
  // X4: a new total with his rate, the model working out base and IVA for it (they make it, IVA = base x rate)
  await run('X4', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'X4 "it was 242 with IVA at 21%"', await c.say('no, it was 242 with IVA at 21%', { amount: 242, net: 200, vat: 42, vat_pct: 21 })); console.log(st(c));
  });
  // X5: Spanish number formats in his words: "base 1.100,00 e IVA 110,00" at total 1.210
  await run('X5', async () => { const c = chat(mode);
    await c.say('Obras invoice', Object.assign({}, r121, { amount: 1210, net: 1000, vat: 210 }), { image: true });
    show(mode, 'X5 "la base era 1.100,00 y el IVA 110,00"', await c.say('la base era 1.100,00 y el IVA 110,00', { net: 1100, vat: 110 }));
    show(mode, 'X5 "el total 1.250"', await c.say('el total era 1.250', { amount: 1250 }));
    show(mode, 'X5 "no, 1.210"', await c.say('no, 1.210', { amount: 1210 })); console.log(st(c));
  });
  // X6: villa scale: 82.644,63 + 17.355,37 = 100.000; he corrects the base to 82.644,62 and IVA 17.355,38
  await run('X6', async () => { const c = chat(mode);
    await c.say('Obras invoice', Object.assign({}, r121, { amount: 100000, net: 82644.63, vat: 17355.37 }), { image: true });
    show(mode, 'X6 "base 82.644,62 and IVA 17.355,38"', await c.say('the base was 82.644,62 and the IVA 17.355,38', { net: 82644.62, vat: 17355.38 }));
    show(mode, 'X6 "total 1.000.000"', await c.say('the total was 1.000.000', { amount: 1000000 }));
    show(mode, 'X6 "sorry 100.000"', await c.say('sorry, 100.000', { amount: 100000 })); console.log(st(c));
  });
  // X7: he gives only the IVA at a typo total, then the right total: the IVA alone with the read base
  await run('X7', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'X7 "the total was 131"', await c.say('the total was 131', { amount: 131 }));
    show(mode, 'X7 "and the IVA 31"', await c.say('and the IVA was 31', { vat: 31 }));
    show(mode, 'X7 "yes 131"', await c.say('yes, 131', { amount: 131 })); console.log(st(c));
  });
  // X8: base and IVA he gives make the total; then he states a rate that does not go with them; then a typo and back
  await run('X8', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'X8 "base 110 and IVA 11"', await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 }));
    show(mode, 'X8 "IVA at 21%"', await c.say('the IVA was at 21%', { vat_pct: 21 }));
    show(mode, 'X8 "1210"', await c.say('the total was 1210', { amount: 1210 }));
    show(mode, 'X8 "121"', await c.say('no, 121', { amount: 121 })); console.log(st(c));
  });
  // X9: he gives a base and IVA that make a new total in the same message, then the old total: never the new ones beside the old
  await run('X9', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'X9 "242: base 200 IVA 42"', await c.say('the total was 242: base 200 and IVA 42', { amount: 242, net: 200, vat: 42 }));
    show(mode, 'X9 "no 121 as printed"', await c.say('no, 121 as printed', { amount: 121 })); console.log(st(c));
  });
  // X10: "Is the total X?" loop: he keeps changing the base at the same tapped total
  await run('X10', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'X10 "base 110"', await c.say('the base was 110', { net: 110 }));
    show(mode, 'X10 tap 131', await c.say('131', null, { tap: '131' }));
    show(mode, 'X10 "base 120"', await c.say('no, the base was 120', { net: 120 }));
    show(mode, 'X10 "base 130"', await c.say('no, the base was 130', { net: 130 }));
    show(mode, 'X10 "IVA 1"', await c.say('and IVA 1', { vat: 1 })); console.log(st(c));
  });
  // X11: base changed at the same total, he then says the IVA (his words) so they make it again
  await run('X11', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'X11 "base 110"', await c.say('the base was 110', { net: 110 }));
    show(mode, 'X11 "IVA 11" (question open)', await c.say('and the IVA 11', { vat: 11 }));
    show(mode, 'X11 tap 121', await c.say('121', null, { tap: '121' })); console.log(st(c));
  });
}
process.exit(0);
