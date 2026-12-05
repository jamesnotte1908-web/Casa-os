// Checker B round 5 (iva5): his base and IVA corrected at the same total, then a typo and the total again.
// node w5c.mjs <treeRoot>
import { chat, show, r121, base } from './h.mjs';
for (const mode of ['complete', 'changed']) {
  // P1: photo read 121/100/21; he corrects base and IVA at the same total (they make 121); typo 125; 121 again
  { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'P1 "the base was 110 and the IVA 11"', await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 }));
    show(mode, 'P1 "the total was 125"', await c.say('the total was 125', { amount: 125 }));
    show(mode, 'P1 "no, 121"', await c.say('no, 121', { amount: 121 }));
  }
  // P2: same with the rate in his words: "IVA 10%: base 110, IVA 11"
  { const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'P2 "IVA at 10%: base 110 and IVA 11"', await c.say('the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }));
    show(mode, 'P2 "the total was 125"', await c.say('the total was 125', { amount: 125 }));
    show(mode, 'P2 "no, 121"', await c.say('no, 121', { amount: 121 }));
  }
  // P3: typed (no photo) expense, same
  { const c = chat(mode);
    await c.say('Obras invoice 121, base 100, IVA 21', r121);
    show(mode, 'P3 typed: "the base was 110 and the IVA 11"', await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 }));
    show(mode, 'P3 "the total was 1210"', await c.say('the total was 1210', { amount: 1210 }));
    show(mode, 'P3 "sorry, 121"', await c.say('sorry, 121', { amount: 121 }));
  }
}
process.exit(0);
