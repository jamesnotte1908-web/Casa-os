// Checker B round 5: K3card in Chromium. Typed 121/100/21; "the base was 110, not 100"; taps 131; "sorry, I mixed them
// up: the base was 100 and the IVA 31" (card 131/100/31); RELOAD; card Total 135 (typo), then 131; Confirm.
// His own figures make 131 (HEAD writes them: 13100/10000/3100/2100); never the 110 + 21 he took back.
await check('K3card in Chromium: 131 chosen with base 110, then his base 100 + IVA 31, RELOAD, card Total 135 then 131, Confirm', {}, async (page, app) => {
  await send(page, 'Agua SL invoice 121, base 100, IVA 21', rec({ amount: 121, net: 100, vat: 21, vat_pct: 21, vendor: 'Agua SL', category: 'water', house_id: H, date: T, method: 'transfer', invoice_number: 'AG-9', description: 'Water' }));
  await send(page, 'the base was 110, not 100', echo({ net: 110 }));
  const b = await bubbles(page); assert.match(b[b.length - 1], /Is the total 131 €\?$/, JSON.stringify(b.slice(-2)));
  await tap(page, '131');
  console.log('   after tap 131', JSON.stringify(money(await lastCard(page))));
  await send(page, 'sorry, I mixed them up: the base was 100 and the IVA 31', echo({ net: 100, vat: 31 }));
  console.log('   after his 100 + 31', JSON.stringify(money(await lastCard(page))));
  await page.reload(); await page.waitForSelector('.shell'); await wait(800);
  await editTotal(page, '135'); console.log('   after 135', JSON.stringify(money(await lastCard(page))));
  await editTotal(page, '131'); console.log('   after 131', JSON.stringify(money(await lastCard(page))));
  const w = await confirm(page, app, 'Agua SL'); console.log('   WRITTEN', JSON.stringify(w)); console.log('   EXPORT', exportOf(app, 'Agua SL'));
  assert.notDeepEqual(w, [13100, 11000, 2100, 2100], 'the base and IVA he took back');
});
console.log(failed ? 'FAILED ' + failed : 'ALL OK');
process.exit(failed ? 1 : 0);
