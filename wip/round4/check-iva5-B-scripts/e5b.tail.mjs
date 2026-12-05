// ---- round 5 attacks (checker B, iva5) P: his own base and IVA corrected at the same total, then a typo and the total
// again: the figures as read come back over his correction?
for (const mode of MODES) {
  T4(mode + ' P1 photo 121/100/21, "the base was 110 and the IVA 11", typo 125, then "no, 121"', async () => {
    const vendor = 'Agua P1 ' + mode + ' SL';
    script.push(opening(vendor, 'P1-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the base was 110 and the IVA 11', play(mode, { net: 110, vat: 11 })); console.log(mode, 'P1 after his 110 + 11', JSON.stringify(money()));
    await say('the total was 125', play(mode, { amount: 125 })); console.log(mode, 'P1 after 125', JSON.stringify(money()), JSON.stringify(app.bubbles().slice(-1)));
    await say('no, 121', play(mode, { amount: 121 })); console.log(mode, 'P1 after 121', JSON.stringify(money()));
    console.log(mode, 'P1 WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'P1 EXPORT', exportLine(vendor));
  });
  T4(mode + ' P1card same, 125 then 121 typed in the card Total', async () => {
    const vendor = 'Agua P1c ' + mode + ' SL';
    script.push(opening(vendor, 'P1c-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the base was 110 and the IVA 11', play(mode, { net: 110, vat: 11 })); console.log(mode, 'P1card after his 110 + 11', JSON.stringify(money()));
    await edit('Total', '125'); console.log(mode, 'P1card after card 125', JSON.stringify(money()));
    await edit('Total', '121'); console.log(mode, 'P1card after card 121', JSON.stringify(money()));
    console.log(mode, 'P1card WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'P1card EXPORT', exportLine(vendor));
  });
  T4(mode + ' P2 "the IVA was at 10%: base 110 and IVA 11", typo 125, then "no, 121"', async () => {
    const vendor = 'Agua P2 ' + mode + ' SL';
    script.push(opening(vendor, 'P2-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the IVA was at 10%: base 110 and IVA 11', play(mode, { net: 110, vat: 11, vat_pct: 10 })); console.log(mode, 'P2 after his 110 + 11 at 10%', JSON.stringify(money()));
    await say('the total was 125', play(mode, { amount: 125 }));
    await say('no, 121', play(mode, { amount: 121 })); console.log(mode, 'P2 after 121', JSON.stringify(money()));
    console.log(mode, 'P2 WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'P2 EXPORT', exportLine(vendor));
  });
}
