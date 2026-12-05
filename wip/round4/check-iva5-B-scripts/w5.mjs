// Checker B round 5 (iva5): kept offers through the real Worker /ai/intake, only the model played, both modes.
// node w5.mjs <treeRoot>
import { chat, show, r121, base } from './h.mjs';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const run = (name, fn) => (!ONLY || ONLY.test(name)) ? fn() : null;
for (const mode of ['complete', 'changed']) {
  // K1: like V2 but he CHOSE 131 first, then took the IVA 31 back, went to 121, typo, then 131
  await run('K1', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'K1 "the IVA was 31"', await c.say('the IVA was 31 euros', { vat: 31 }));
    show(mode, 'K1 tap 131 (new total, kept)', await c.say('131', null, { tap: '131' }));
    show(mode, 'K1 "my mistake, IVA 21 is right"', await c.say('my mistake, IVA 21 is right', { vat: 21 }));
    show(mode, 'K1 "so the total is 121"', await c.say('so the total is 121', { amount: 121 }));
    show(mode, 'K1 "the total was 125"', await c.say('the total was 125', { amount: 125 }));
    show(mode, 'K1 "the total was 131 though"', await c.say('the total was 131 though', { amount: 131 }));
    console.log('   read:', JSON.stringify(c.state().read));
  });
  // K1b: shortest: chose 131, "no, IVA 21 and total 121 as on the invoice", then "the total was 131"
  await run('K1b', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    await c.say('the IVA was 31 euros', { vat: 31 });
    show(mode, 'K1b tap 131', await c.say('131', null, { tap: '131' }));
    show(mode, 'K1b "no sorry, IVA 21, total 121 as on the invoice"', await c.say('no sorry, IVA 21, total 121 as on the invoice', { amount: 121, vat: 21 }));
    show(mode, 'K1b "the total was 131"', await c.say('the total was 131', { amount: 131 }));
  });
  // K3: chose 131 (base 110), then gave base 100 and IVA 31 at the same total, typo 135, then 131
  await run('K3', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'K3 "the base was 110, not 100"', await c.say('the base was 110, not 100', { net: 110 }));
    show(mode, 'K3 tap 131', await c.say('131', null, { tap: '131' }));
    show(mode, 'K3 "sorry: base 100 and IVA 31"', await c.say('sorry, I mixed them up: the base was 100 and the IVA 31', { net: 100, vat: 31 }));
    show(mode, 'K3 "the total was 135"', await c.say('the total was 135', { amount: 135 }));
    show(mode, 'K3 "no, 131"', await c.say('no, 131', { amount: 131 }));
  });
  // K3c: chose 131 (IVA 31), then "the base was 110 and the IVA 21" (same total), typo, then 131
  await run('K3c', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    await c.say('the IVA was 31 euros', { vat: 31 });
    show(mode, 'K3c tap 131', await c.say('131', null, { tap: '131' }));
    show(mode, 'K3c "actually base 110 and IVA 21"', await c.say('actually the base was 110 and the IVA 21', { net: 110, vat: 21 }));
    show(mode, 'K3c "the total was 1310"', await c.say('the total was 1310', { amount: 1310 }));
    show(mode, 'K3c "sorry, 131"', await c.say('sorry, 131', { amount: 131 }));
  });
}
process.exit(0);
