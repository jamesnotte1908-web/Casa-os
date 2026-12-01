// Made-up records for an owner of three large villas in Ibiza (about ten million each): the kind of client the app is
// first shown to. Rents of 60,000 to 140,000 a week in season, agencies at 15 to 20%, security deposits, a chef, a
// boat, staff, and invoices from a few hundred to a few hundred thousand. Used by tests/browser-tour.mjs to look at
// every screen with figures of that size. Nothing here is real: names and firms are invented.
// Dates are relative to the day the tour runs, so every screen has something on it in any month.
export function villaData(WS, PLUS, opts) {
  const o = Object.assign({ schema: 0 }, opts || {});
  const H = i => '00000000-0000-4000-8000-0000000000c' + i;
  const houses = [
    { id: H(1), workspace_id: WS, name: 'Can Xumeu', short_name: 'Xumeu', accent: '#2F5D74', sort_order: 0, photo_path: null, description: '8 suites, Es Cubells, sea view, sleeps 16', notes: 'Gate code 4417. Staff entrance by the lower road. Helipad: call Javier 24h before.' },
    { id: H(2), workspace_id: WS, name: 'Villa Sa Punta', short_name: 'Sa Punta', accent: '#6F7A48', sort_order: 1, photo_path: null, description: '7 suites, Cala Jondal, private jetty, sleeps 14', notes: null },
    { id: H(3), workspace_id: WS, name: 'Sa Talaia Estate', short_name: 'Sa Talaia', accent: '#9E4A63', sort_order: 2, photo_path: null, description: '10 suites and guest house, Sant Josep, sleeps 22', notes: null }
  ];
  const agencies = [
    { id: 'ag1', workspace_id: WS, name: 'Ibiza Prestige Rentals', commission_bps: 2000 },
    { id: 'ag2', workspace_id: WS, name: 'Dynamic Lives', commission_bps: 1500 },
    { id: 'ag3', workspace_id: WS, name: 'Le Collectionist', commission_bps: 1800 }
  ];
  const one = o.schema >= 20 ? { checked_in_at: null, checked_out_at: null } : {};
  const pay = (id, label, eur, due, received, method) => ({ id, label, amount: Math.round(eur * 100), due: due === null ? null : PLUS(due), received: received === null || received === undefined ? null : PLUS(received), method: method || (received === null || received === undefined ? null : 'transfer') });
  const bk = (id, house, guest, a, d, rent, more) => {
    const m = more || {}; const ag = agencies.find(x => x.id === m.agency_id); const bps = m.friend ? null : (m.commission_bps !== undefined ? m.commission_bps : (ag ? ag.commission_bps : null));
    return Object.assign({ id, workspace_id: WS, house_id: H(house), guest_name: guest, status: 'confirmed', friend: false, agency_id: null, arrival: PLUS(a), departure: PLUS(d), rent_cents: Math.round(rent * 100),
      commission_bps: bps, commission_cents: bps ? Math.round(rent * 100 * bps / 10000) : 0, deposit_cents: 0, payments: [], extras: [], deleted_at: null, source: 'manual', source_channel: ag ? 'agency' : 'direct', guest_count: 12,
      check_in_time: null, check_out_time: null, notes: null, guest_id: null }, one, m);
  };
  const bookings = [
    // in the villas now, leaving and arriving this week
    bk('b1', 1, 'Al-Rashid family', -9, 5, 196000, { agency_id: 'ag1', guest_count: 16, guest_id: 'g1', deposit_cents: 3000000, check_in_time: '16:00:00', status: o.schema >= 20 ? 'confirmed' : 'in_stay',
      payments: [pay('p1', 'First half', 98000, -70, -68), pay('p2', 'Second half', 98000, -30, -29)], extras: [{ id: 'x1', label: 'Sunseeker day charter', price: 780000, cost: 620000 }],
      notes: 'Three generations. Halal kitchen. The grandparents take the ground-floor suite. Two security staff of their own stay in the guest house.' }),
    bk('b2', 2, 'Lord and Lady Ashcombe', -2, 12, 133000, { guest_count: 8, deposit_cents: 2500000, status: o.schema >= 20 ? 'confirmed' : 'in_stay', payments: [pay('p3', 'Deposit 50%', 66500, -60, -58), pay('p4', 'Balance', 66500, -14, null)] }),
    bk('b3', 3, 'Petrov family', 3, 31, 420000, { agency_id: 'ag1', guest_count: 20, guest_id: 'g2', deposit_cents: 5000000, payments: [pay('p5', 'First half', 210000, -45, -44), pay('p6', 'Second half', 210000, -5, null)],
      notes: 'New Year. Sixteen people plus four staff. Chef every night, boat twice, fireworks on the 31st (licence!).' }),
    // further ahead
    bk('b4', 1, 'Henderson party', 9, 23, 172000, { agency_id: 'ag2', guest_count: 14, deposit_cents: 3000000, payments: [pay('p7', 'Deposit 30%', 51600, -20, -19), pay('p8', 'Balance', 120400, 1, null)] }),
    bk('b5', 2, 'Tom and Kate', 16, 20, 0, { friend: true, guest_count: 4 }),
    bk('b6', 2, 'Famille de Villeneuve', 24, 38, 148000, { agency_id: 'ag3', status: 'option', guest_count: 10 }),
    bk('b7', 3, 'Mr Volkov', 60, 181, 1400000, { guest_count: 6, deposit_cents: 10000000, payments: [pay('p9', 'On signing', 350000, -3, -2), pay('p10', 'Monthly', 350000, 60, null), pay('p11', 'Monthly', 350000, 90, null), pay('p12', 'Monthly', 350000, 120, null)] }),
    bk('b8', 1, 'The Bergman wedding', 190, 197, 138000, { agency_id: 'ag1', guest_count: 16, deposit_cents: 4000000, status: 'option' }),
    bk('b9', 1, 'Familia Fernández de Córdoba y Martínez-Bordiú', 205, 219, 280000, { guest_count: 14, deposit_cents: 3000000, payments: [pay('p13', 'Deposit', 84000, -1, -1)] }),
    bk('b10', 3, 'Sheikha Al-Thani', 230, 258, 560000, { agency_id: 'ag1', guest_count: 22, deposit_cents: 7500000 }),
    // the season behind
    bk('b11', 1, 'Rossi family', -120, -106, 252000, { agency_id: 'ag3', status: 'completed', payments: [pay('p14', 'Full', 252000, -150, -148)] }),
    bk('b12', 2, 'The Kleins', -95, -81, 238000, { status: 'completed', payments: [pay('p15', 'Deposit', 119000, -130, -129), pay('p16', 'Balance', 119000, -100, -99)] }),
    bk('b13', 3, 'Novak family', -80, -66, 310000, { agency_id: 'ag2', status: 'completed', payments: [pay('p17', 'Deposit', 155000, -110, -110), pay('p18', 'Balance', 155000, -85, -80)] }),
    bk('b14', 2, 'Morgan', -40, -33, 98000, { status: 'cancelled' })
  ];
  // { deposits: true }: the database step 007 has run. Every stay carries the deposit fields; some deposits have
  // arrived, one is still held although the guests left, one was settled with something kept.
  if (o.deposits) {
    const dep = { b1: { on: -11, how: 'transfer' }, b2: { on: -4, how: 'card_hold' }, b12: { on: -97, how: 'transfer', amount: 2500000, back: -78, kept: 120000, note: 'Glass table by the pool' }, b13: { on: -82, how: 'transfer', amount: 3000000 } };
    for (const b of bookings) {
      const d = dep[b.id];
      if (d && d.amount) b.deposit_cents = d.amount;
      Object.assign(b, { deposit_received_on: d ? PLUS(d.on) : null, deposit_received_cents: d ? b.deposit_cents : null, deposit_method: d ? d.how : null,
        deposit_returned_on: d && d.back !== undefined ? PLUS(d.back) : null, deposit_returned_cents: d && d.back !== undefined ? b.deposit_cents - d.kept : null, deposit_kept_cents: d && d.kept ? d.kept : 0, deposit_kept_note: d && d.note ? d.note : null });
    }
  }
  let n = 0;
  const task = (booking, phase, title, more) => Object.assign({ id: 'st' + (++n), workspace_id: WS, booking_id: booking, event_id: null, phase, title, status: 'pending', assignee: null, sort_order: n }, more || {});
  const CI = ['Deep clean, all suites and guest house', 'Beds: Egyptian cotton, turn-down set', 'Pool at 28°, check chemistry', 'Check air conditioning in every suite', 'Wi-Fi and Sonos test', 'Flowers in hall and suites', 'Stock the kitchen from the guest list', 'Welcome hamper and champagne'];
  const CO = ['Keys and remotes back', 'Walk-through with the house manager', 'Damage check against the inventory', 'Laundry out', 'Deep clean', 'Maintenance round: pool, boiler, garden', 'Security deposit: release or deduct'];
  const stay_tasks = []
    .concat(CI.map((x, i) => task('b3', 'checkin', x, i < 3 ? { status: 'completed', assignee: 'Marisol' } : i === 3 ? { status: 'problem', assignee: 'Climatización Pitiusa' } : {})))
    .concat(CO.map(x => task('b3', 'checkout', x)))
    .concat(CO.map((x, i) => task('b1', 'checkout', x, i === 0 ? { assignee: 'Javier' } : {})))
    .concat(CI.map(x => task('b1', 'checkin', x, { status: 'completed' })))
    .concat(CI.map(x => task('b2', 'checkin', x, { status: 'completed' }))).concat(CO.map(x => task('b2', 'checkout', x)))
    .concat(CI.map(x => task('b4', 'checkin', x))).concat(CO.map(x => task('b4', 'checkout', x)));
  const guests = [
    { id: 'g1', workspace_id: WS, name: 'Al-Rashid family', email: 'office@alrashid-family-office.example', phone: '+971 50 123 4567', vip: true, notes: 'Third winter with us. Always tips the staff.', photo_path: null,
      preferences: [{ key: 'diet', value: 'Halal kitchen, no alcohol on display', severity: 'warning' }, { key: 'allergy', value: 'Youngest son: severe nut allergy', severity: 'warning' }, { key: 'room', value: 'Grandparents in the ground-floor suite', severity: 'info' }], deleted_at: null },
    { id: 'g2', workspace_id: WS, name: 'Petrov family', email: 'pa@petrov.example', phone: '+44 7700 900123', vip: true, notes: '', photo_path: null, preferences: [{ key: 'other', value: 'Fireworks on New Year\'s Eve', severity: 'info' }], deleted_at: null }
  ];
  const svc = (id, booking, name, day, time, provider, price, cost, status) => ({ id, workspace_id: WS, booking_id: booking, name, date: day === null ? null : PLUS(day), time, provider, price_cents: Math.round(price * 100), cost_cents: Math.round(cost * 100), notes: null, status });
  const guest_services = [
    svc('s1', 'b3', 'Private chef, every evening', 3, '19:30:00', 'Marc Vidal Catering', 42000, 31000, 'confirmed'),
    svc('s2', 'b3', 'Sunseeker 88, two days', 6, '10:00:00', 'Smart Charter Ibiza', 19600, 15400, 'booked'),
    svc('s3', 'b3', 'Fireworks, New Year\'s Eve', 30, '23:55:00', 'Pirotecnia Balear', 12500, 9800, 'requested'),
    svc('s4', 'b3', 'Helicopter transfer from the airport', 3, '15:00:00', 'Heli Ibiza', 3900, 3200, 'confirmed'),
    svc('s5', 'b1', 'Security, two guards at night', -9, '20:00:00', 'Guardian Balear', 9800, 7600, 'delivered'),
    svc('s6', 'b2', 'Massage, twice a week', 1, '17:00:00', null, 1440, 960, 'booked')
  ];
  const stay_events = [{ id: 'e1', workspace_id: WS, booking_id: 'b3', name: 'New Year\'s Eve dinner for forty', date: PLUS(30), start_time: '20:30:00', end_time: '03:00:00', location: 'Main terrace', notes: null, status: 'planned' }];
  stay_tasks.push(task('b3', 'event', 'Sound limiter and town hall licence', { event_id: 'e1', assignee: 'Javier' }), task('b3', 'event', 'Tables, linen and candles for forty', { event_id: 'e1' }));
  const guest_requests = [
    { id: 'r1', workspace_id: WS, booking_id: 'b1', text: 'Second nanny from Thursday, English speaking', status: 'received', assignee: null, requested_at: new Date(Date.now() - 2 * 86400e3).toISOString() },
    { id: 'r2', workspace_id: WS, booking_id: 'b2', text: 'Table for eight at Es Torrent, Saturday lunch', status: 'in_progress', assignee: 'Javier', requested_at: new Date(Date.now() - 86400e3).toISOString() }
  ];
  const DT = (house, phase, list) => list.map((title, i) => ({ id: 'dt-' + house + phase + i, workspace_id: WS, house_id: H(house), phase, title, sort_order: i + 1 }));
  const house_default_tasks = [1, 2, 3].flatMap(h => DT(h, 'checkin', CI).concat(DT(h, 'checkout', CO)));
  let en = 0;
  const ex = (house, day, vendor, description, category, eur, method, more) => Object.assign({ id: 'ex' + (++en), workspace_id: WS, house_id: house ? H(house) : null, date: PLUS(day), vendor, description, category, gross_cents: Math.round(eur * 100), net_cents: null, vat_cents: null, vat_bps: null,
    method, receipt_path: null, needs_review: false, deleted_at: null, invoice_number: null, source: 'manual' }, more || {});
  const expenses = [
    ex(1, 0, 'Endesa Energía XXI', 'Electricity November', 'electricity', 6842.37, 'direct_debit', { invoice_number: 'P1M601N0998877', net_cents: 565485, vat_cents: 118752, vat_bps: 2100 }),
    ex(3, 0, 'Construcciones Marí e Hijos S.L.', 'Pool deck, second instalment', 'maintenance_repairs', 185000, 'transfer', { invoice_number: 'CM-2026-0412', net_cents: 15289256, vat_cents: 3210744, vat_bps: 2100, needs_review: true, receipt_path: WS + '/receipts/a.png' }),
    ex(2, 0, 'Piscinas Pitiusas', 'Pool service, monthly', 'pool', 1450, 'transfer'),
    ex(null, 0, 'Mapfre', 'Insurance, three villas, yearly', 'insurance', 38400, 'direct_debit', { invoice_number: 'MP-2026-88123' }),
    ex(1, -1, 'Jardinería Can Marí', 'Gardens, monthly', 'garden', 2400, 'transfer'),
    ex(null, -1, 'Gestoría Pitiusa', 'Quarterly accounts', 'professional_fees', 2904, 'transfer'),
    ex(3, -2, 'Lavandería Ibiza Blanca', 'Linen service', 'cleaning', 3180.5, 'card'),
    ex(2, -3, 'Aqualia', 'Water', 'water', 1287.3, 'direct_debit'),
    ex(1, -4, 'Marisol (housekeeping)', 'Housekeeping team, November', 'cleaning', 7800, 'transfer'),
    ex(3, -6, 'Ajuntament de Sant Josep', 'IBI, second half', 'taxes', 14260, 'transfer'),
    ex(1, -35, 'Endesa Energía XXI', 'Electricity October', 'electricity', 7120.11, 'direct_debit'),
    ex(2, -40, 'Climatización Pitiusa', 'Heat pump compressor', 'maintenance_repairs', 18425.75, 'transfer'),
    ex(3, -65, 'Movistar', 'Fibre and TV', 'internet_tv', 189.9, 'direct_debit'),
    ex(1, -100, 'Javier Torres (house manager)', 'Salary September', 'staff', 5200, 'transfer')
  ];
  let kn = 0;
  const jb = (house, title, due, more) => Object.assign({ id: 'tk' + (++kn), workspace_id: WS, house_id: house ? H(house) : null, title, category: 'maintenance_repairs', due: due === null ? null : PLUS(due), priority: 'normal', status: 'open', assignee: null, completed_at: null, deleted_at: null }, more || {});
  const tasks = [
    jb(3, 'Fireworks licence from the town hall', -1, { assignee: 'Javier', category: 'professional_fees' }),
    jb(1, 'Service the generator before the Hendersons arrive', 0, { assignee: 'Climatización Pitiusa' }),
    jb(2, 'Re-grout the jetty steps', 2, { category: 'maintenance_repairs' }),
    jb(null, 'Send the gestor the fourth-quarter invoices', 5, { category: 'professional_fees' }),
    jb(3, 'Order 40 champagne flutes', 6, { category: 'supplies_consumables' }),
    jb(1, 'Pool heat exchanger: second quote', 12, { category: 'pool' }),
    jb(2, 'Repaint guest house shutters', null, { category: 'maintenance_repairs' }),
    jb(1, 'Winter pruning, lower terraces', 20, { category: 'garden', assignee: 'Jardinería Can Marí' }),
    jb(3, 'Renew tourist licence ETV', 45, { category: 'professional_fees', priority: 'high' })
  ];
  return { houses, agencies, bookings, stay_tasks, guests, guest_services, stay_events, guest_requests, house_default_tasks, expenses, tasks, H };
}
