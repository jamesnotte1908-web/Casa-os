// Checker A round 7 (iva7): his base or IVA in words other than digits (number words, other languages, "as printed"),
// at the same total where they do not make it, then the total they make. node x8.mjs <treeRoot>/
import { chat, show, r121 } from './h.mjs';
const CASES = [
  ['the IVA was twenty-one euros', { vat: 21 }],
  ['el IVA era de veintiún euros', { vat: 21 }],
  ['la TVA était de vingt et un euros', { vat: 21 }],
  ['IVA 21,00 €', { vat: 21 }],
  ['IVA €21', { vat: 21 }],
  ['the IVA was 21 as printed', { vat: 21 }],
  ['the IVA is as printed on the invoice', { vat: 21 }],
  ['forget what I said about the IVA', { vat: 21 }],
  ['el IVA es el de la factura', { vat: 21 }]
];
for (const mode of ['complete', 'changed']) {
  for (const [w, ch] of CASES) {
    const c = chat(mode);
    await c.say('Obras invoice', r121, { image: true });
    await c.say('the base was 110 and the IVA 11', { net: 110, vat: 11 });
    const p1 = await c.say(w, ch);
    const p2 = await c.say('then the total was 131', { amount: 131 });
    show(mode, (w + ' | then 131').slice(0, 68), p1);
    show(mode, '   -> 131', p2);
  }
}
process.exit(0);
