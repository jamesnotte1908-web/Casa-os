// ---- round 5 attacks (checker B, iva5): a total he CHOSE stays offered (kept) after he corrects the base or IVA it was
// worked out from; typed again after a typo it brings those back.
for (const mode of MODES) {
  T4(mode + ' K3 base 110 said, 131 tapped, "base 100 and IVA 31", typo 135, then "no, 131"', async () => {
    const vendor = 'Agua K3 ' + mode + ' SL';
    script.push(opening(vendor, 'K3-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the base was 110, not 100', play(mode, { net: 110 }));
    await tapFig('131'); console.log(mode, 'K3 after tap 131', JSON.stringify(money()));
    await say('sorry, I mixed them up: the base was 100 and the IVA 31', play(mode, { net: 100, vat: 31 })); console.log(mode, 'K3 after his 100 + 31', JSON.stringify(money()));
    await say('the total was 135', play(mode, { amount: 135 })); console.log(mode, 'K3 after 135', JSON.stringify(money()));
    await say('no, 131', play(mode, { amount: 131 })); console.log(mode, 'K3 after 131', JSON.stringify(money()), 'card', txt(cur()).slice(0, 300));
    console.log(mode, 'K3 WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'K3 EXPORT', exportLine(vendor));
  });
  T4(mode + ' K3card same, typo and 131 typed in the card Total', async () => {
    const vendor = 'Agua K3c ' + mode + ' SL';
    script.push(opening(vendor, 'K3c-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the base was 110, not 100', play(mode, { net: 110 }));
    await tapFig('131');
    await say('sorry, I mixed them up: the base was 100 and the IVA 31', play(mode, { net: 100, vat: 31 })); console.log(mode, 'K3card after his 100 + 31', JSON.stringify(money()));
    await edit('Total', '135'); console.log(mode, 'K3card after card 135', JSON.stringify(money()));
    await edit('Total', '131'); console.log(mode, 'K3card after card 131', JSON.stringify(money()), 'card', txt(cur()).slice(0, 300));
    console.log(mode, 'K3card WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'K3card EXPORT', exportLine(vendor));
  });
  T4(mode + ' K1b IVA 31 said, 131 tapped, "no sorry, IVA 21, total 121 as on the invoice", then "the total was 131"', async () => {
    const vendor = 'Agua K1b ' + mode + ' SL';
    script.push(opening(vendor, 'K1b-' + mode));
    await say(vendor + ' invoice 121, base 100, IVA 21');
    await say('the IVA was 31 euros', play(mode, { vat: 31 }));
    await tapFig('131');
    await say('no sorry, IVA 21, total 121 as on the invoice', play(mode, { amount: 121, vat: 21 })); console.log(mode, 'K1b after take-back', JSON.stringify(money()));
    await say('the total was 131', play(mode, { amount: 131 })); console.log(mode, 'K1b after 131', JSON.stringify(money()), 'card', txt(cur()).slice(0, 300));
    console.log(mode, 'K1b WRITTEN', JSON.stringify(await confirmed(vendor)));
    console.log(mode, 'K1b EXPORT', exportLine(vendor));
  });
}
