// Checker A round 7 (iva7): a correction typed while "Is the total X?" is open, after the fix opened the question one
// message later than HEAD (the total by hand no longer asks). node x9.mjs <treeRoot>/
import { chat, show, r121 } from './h.mjs';
const SEQ = [
  ['T125 BV11 BV21 T121', [['the total was 125', { amount: 125 }], ['the base was 110 and the IVA 11', { net: 110, vat: 11 }], ['sorry, base 100 and IVA 21 as printed', { net: 100, vat: 21 }], ['no, 121', { amount: 121 }]]],
  ['T125 R10BV R21 T121', [['the total was 125', { amount: 125 }], ['the IVA was at 10%: base 110 and IVA 11', { net: 110, vat: 11, vat_pct: 10 }], ['no, the IVA was 21% after all', { vat_pct: 21 }], ['no, 121', { amount: 121 }]]],
  ['T125 V31 BV21 T131', [['the total was 125', { amount: 125 }], ['the IVA was 31 euros', { vat: 31 }], ['sorry, base 100 and IVA 21 as printed', { net: 100, vat: 21 }], ['the total was 131', { amount: 131 }]]],
  ['T125 B110 BV21 T121', [['the total was 125', { amount: 125 }], ['the base was 110, not 100', { net: 110 }], ['sorry, base 100 and IVA 21 as printed', { net: 100, vat: 21 }], ['no, 121', { amount: 121 }]]],
  ['BV11 VPR', [['the base was 110 and the IVA 11', { net: 110, vat: 11 }], ['sorry, the IVA is as printed on the invoice', { vat: 21 }], ['the total was 131', { amount: 131 }]]]
];
for (const mode of ['complete', 'changed']) for (const [name, steps] of SEQ) {
  const c = chat(mode);
  await c.say('Obras invoice', r121, { image: true });
  console.log('--', mode, name);
  for (const [w, ch] of steps) { const p = await c.say(w, ch); show(mode, '  ' + w, p); if (p.reply) console.log('           reply:', String(p.reply).slice(0, 160)); }
}
process.exit(0);
