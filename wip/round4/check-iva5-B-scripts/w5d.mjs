// Checker B round 5 (iva5): the fixer's own GUARD case "the IVA was 10%, not 21%" (121/110/11/10), then a typo in the
// total and the total again. node w5d.mjs <treeRoot>
import { chat, show, r121 } from './h.mjs';
for (const mode of ['complete', 'changed']) {
  for (const [typo, again] of [['the total was 125', 'no, 121'], ['the total was 1210', 'sorry, 121']]) {
    const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    show(mode, 'R1 "the IVA was 10%, not 21%"', await c.say('the IVA was 10%, not 21%', { net: 110, vat: 11, vat_pct: 10 }));
    show(mode, 'R1 "' + typo + '"', await c.say(typo, { amount: Number(typo.match(/\d+/)[0]) }));
    show(mode, 'R1 "' + again + '"', await c.say(again, { amount: 121 }));
  }
}
process.exit(0);
