// Checker B round 5 (iva5): more attacks through the real Worker /ai/intake, only the model played, both modes.
// node w5b.mjs <treeRoot>
import { chat, show, r121, base } from './h.mjs';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const run = (name, fn) => (!ONLY || ONLY.test(name)) ? fn() : null;
const noVilla = Object.assign({}, r121, { house_id: null });
for (const mode of ['complete', 'changed']) {
  // S1: "Is the total 131?" skipped, then a total typed in a sentence
  await run('S1', async () => { for (const [w, ch] of [['the total is 121', { amount: 121 }], ['the total is 131', { amount: 131 }], ['the total is 125', { amount: 125 }]]) { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    await c.say('the base was 110, not 100', { net: 110 });
    const s = await c.say('skip', null, { tap: '__skip' });
    show(mode, 'S1 skip', s); console.log('   state field', c.state().field, 'skipped', JSON.stringify(c.state().skipped), 'read', JSON.stringify(c.state().read));
    show(mode, 'S1 then "' + w + '"', await c.say(w, ch));
  } });
  // Q2: the question open, he answers something else (no total): then "How much"? then 131
  await run('Q2', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'Q2 "the base was 110, not 100"', await c.say('the base was 110, not 100', { net: 110 }));
    show(mode, 'Q2 "it was paid by card"', await c.say('it was paid by card', { method: 'card' }));
    console.log('   read', JSON.stringify(c.state().read), 'field', c.state().field);
    show(mode, 'Q2 then typed 131', await c.say('131', { amount: 131 }));
  });
  // Q3: the question open, he says "yes"
  await run('Q3', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    await c.say('the base was 110, not 100', { net: 110 });
    show(mode, 'Q3 "yes"', await c.say('yes', { amount: 131 }));
    show(mode, 'Q3 then "the total was 1310" (typo)', await c.say('the total was 1310', { amount: 1310 }));
    show(mode, 'Q3 then "131"', await c.say('sorry, 131', { amount: 131 }));
  });
  // K9: inconsistent document 130/100/21, "Is the total 121?", 121 tapped (kept 121/100/21); "the base was 110" (same
  // total), typo 125, then 121: the base he corrected comes back?
  await run('K9', async () => { const c = chat(mode);
    show(mode, 'K9 read 130/100/21', await c.say('Obras invoice', Object.assign({}, r121, { amount: 130 }), { image: true }));
    show(mode, 'K9 tap 121', await c.say('121', null, { tap: '121' }));
    show(mode, 'K9 "the base was 110 and the IVA 11"', await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 }));
    show(mode, 'K9 "the total was 125"', await c.say('the total was 125', { amount: 125 }));
    show(mode, 'K9 "no, 121"', await c.say('no, 121', { amount: 121 }));
  });
  // K10: chose 131 (base 110); then the rate in his words at the same total, the model recomputes; typo; 131
  await run('K10', async () => { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    await c.say('the base was 110, not 100', { net: 110 });
    show(mode, 'K10 tap 131', await c.say('131', null, { tap: '131' }));
    show(mode, 'K10 "the IVA was 10%, base 119.09"', await c.say('the IVA was 10%: base 119,09 and IVA 11,91', { net: 119.09, vat: 11.91, vat_pct: 10 }));
    show(mode, 'K10 "the total was 1310"', await c.say('the total was 1310', { amount: 1310 }));
    show(mode, 'K10 "sorry, 131"', await c.say('sorry, 131', { amount: 131 }));
  });
  // V: villa asked first (no villa), then the IVA question
  await run('V', async () => { const c = chat(mode);
    show(mode, 'V read no villa', await c.say('Obras invoice', noVilla, { image: true }));
    show(mode, 'V villa', await c.say('Can Blau', { house_id: 'h1' }));
  });
}
process.exit(0);
