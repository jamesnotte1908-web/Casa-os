// A season of three large Ibiza villas, written into the local database (all migrations, to 060), for the tests that
// prove the browser's own sums follow migration 040 (James, 5 December 2026: faults 29, 30 and 31). Dates are around
// the day the test runs (Europe/Madrid), so "this month" always has something in it. Nothing here is real.
//
// What is in it: confirmed, in stay, finished, option, enquiry, cancelled, friends and deleted stays; money received
// that belongs to no stay (bookings.source 'income'), one of them with a line that is not the whole amount; extras on
// the stay and services (one cancelled); agency commission, and an agency stay paid out net of it with an extra still
// unpaid (Henderson: 200,000 at 20%, 160,000 received, a 3,000 chef); partial payments; a confirmed stay with no payment line;
// an overpaid stay; a malformed payment line; a security deposit held, and one given back with part kept; expenses of
// each villa, shared ones and a deleted one.
import { WS } from './helpers/app.mjs';

export const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const Y = Number(T.slice(0, 4)), M = Number(T.slice(5, 7));
const ym = (y, m) => new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 7);
export const THIS = T.slice(0, 7), PREV = ym(Y, M - 1), NEXT = ym(Y, M + 1);
export const day = (mon, n) => mon + '-' + String(n).padStart(2, '0');
export const monthEnd = mon => { const [y, m] = mon.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
// the periods compared: the three of Accounts (this month, this year, all time), the months around, other years, a season
export const PERIODS = [
  ['this month', THIS + '-01', monthEnd(THIS)], ['last month', PREV + '-01', monthEnd(PREV)], ['next month', NEXT + '-01', monthEnd(NEXT)],
  ['this year', Y + '-01-01', Y + '-12-31'], ['last year', (Y - 1) + '-01-01', (Y - 1) + '-12-31'], ['next year', (Y + 1) + '-01-01', (Y + 1) + '-12-31'],
  ['all time', '2000-01-01', '2099-12-31'], ['two seasons', (Y - 1) + '-06-01', (Y + 1) + '-08-31']];

const c = eur => Math.round(eur * 100);
const line = (id, label, eur, due, received) => ({ id, label, amount: typeof eur === 'number' ? c(eur) : eur, due: due || null, received: received || null, method: received ? 'transfer' : null });

export async function seedSeason(stack) {
  const q = (text, params) => stack.sql(text, params);
  const one = async (text, params) => (await q(text, params)).rows[0];
  const owner = await stack.createUser({ email: 'owner@casa.test', name: 'Olive Owner' });
  await q('insert into workspaces (id, name, owner_id) values ($1, $2, $3)', [WS, 'Ibiza villas', owner.id]);
  await q("insert into members (workspace_id, email, role, user_id) values ($1, $2, 'owner', $3)", [WS, owner.email, owner.id]);
  const villa = {};
  for (const [k, name, short, accent, i] of [['xumeu', 'Can Xumeu', 'Xumeu', '#2F5D74', 0], ['punta', 'Villa Sa Punta', 'Sa Punta', '#6F7A48', 1], ['talaia', 'Sa Talaia Estate', 'Sa Talaia', '#9E4A63', 2]])
    villa[k] = (await one('insert into houses (workspace_id, name, short_name, accent, sort_order) values ($1,$2,$3,$4,$5) returning id', [WS, name, short, accent, i])).id;
  const agency = {
    prestige: (await one("insert into agencies (workspace_id, name, commission_bps) values ($1, 'Ibiza Prestige Rentals', 2000) returning id", [WS])).id,
    collectionist: (await one("insert into agencies (workspace_id, name, commission_bps) values ($1, 'Le Collectionist', 1800) returning id", [WS])).id
  };
  const stay = {};
  const add = async (key, house, guest, status, arrival, departure, rentEur, o) => {
    o = o || {}; const bps = o.agency === agency.prestige ? 2000 : o.agency === agency.collectionist ? 1800 : null;
    const cols = { workspace_id: WS, house_id: house, guest_name: guest, status, arrival, departure, rent_cents: c(rentEur), friend: !!o.friend, agency_id: o.agency || null,
      commission_bps: bps, commission_cents: bps ? Math.round(c(rentEur) * bps / 10000) : 0, payments: JSON.stringify(o.payments || []), extras: JSON.stringify(o.extras || []),
      source: o.source || 'manual', guest_count: o.guests || 12, deposit_cents: o.deposit ? c(o.deposit.agreed) : 0, created_by: owner.id };
    if (o.deposit && o.deposit.on) Object.assign(cols, { deposit_received_on: o.deposit.on, deposit_received_cents: c(o.deposit.agreed), deposit_method: 'transfer' });
    if (o.deposit && o.deposit.back) Object.assign(cols, { deposit_returned_on: o.deposit.back, deposit_returned_cents: c(o.deposit.agreed - o.deposit.kept), deposit_kept_cents: c(o.deposit.kept), deposit_kept_note: o.deposit.note });
    if (o.deleted) cols.deleted_at = new Date().toISOString();
    const keys = Object.keys(cols);
    stay[key] = (await one('insert into bookings (' + keys.join(', ') + ') values (' + keys.map((k, i) => '$' + (i + 1)).join(', ') + ') returning id', keys.map(k => cols[k]))).id;
  };
  // Can Xumeu
  await add('alrashid', villa.xumeu, 'Al-Rashid family', 'confirmed', day(THIS, 3), day(THIS, 17), 196000, { agency: agency.prestige, guests: 16,
    payments: [line('ar1', 'First half', 98000, day(PREV, 10), day(PREV, 9)), line('ar2', 'Second half', 98000, day(THIS, 1))],
    extras: [{ id: 'x1', label: 'Sunseeker day charter', price: c(7800), cost: c(6200) }], deposit: { agreed: 30000, on: day(THIS, 2) } });
  await add('rossi', villa.xumeu, 'Rossi family', 'completed', (Y - 1) + '-07-10', (Y - 1) + '-07-24', 252000, { agency: agency.collectionist,
    payments: [line('ro1', 'Full', 252000, (Y - 1) + '-06-01', (Y - 1) + '-06-01')], deposit: { agreed: 25000, on: (Y - 1) + '-07-01', back: (Y - 1) + '-07-30', kept: 1200, note: 'Glass table by the pool' } });
  await add('villeneuve', villa.xumeu, 'Famille de Villeneuve', 'option', day(NEXT, 10), day(NEXT, 20), 148000, { agency: agency.collectionist,
    payments: [line('vi1', 'Deposit 30%', 44400, day(THIS, 4), day(THIS, 4)), line('vi2', 'Balance', 103600, day(NEXT, 1))] });
  await add('weber', villa.xumeu, 'WEBER KLAUS', 'completed', day(THIS, 6), day(THIS, 7), 45000, { source: 'income', guests: null,
    payments: [line('we1', 'Payment', 45000, day(THIS, 6), day(THIS, 6))] });
  // Villa Sa Punta
  await add('ashcombe', villa.punta, 'Lord and Lady Ashcombe', 'confirmed', day(THIS, 12), day(THIS, 26), 133000, { guests: 8 });
  await add('morgan', villa.punta, 'Morgan', 'cancelled', day(THIS, 20), day(THIS, 27), 98000, { payments: [line('mo1', 'Deposit', 20000, day(THIS, 2), day(THIS, 2))] });
  await add('friends', villa.punta, 'Tom and Kate', 'confirmed', day(NEXT, 3), day(NEXT, 7), 0, { friend: true, guests: 4,
    payments: [line('tk1', 'Cleaning contribution', 300, day(THIS, 5), day(THIS, 5))], extras: [{ id: 'x2', label: 'Chef one night', price: c(500), cost: c(400) }] });
  await add('klein', villa.punta, 'The Kleins', 'completed', day(PREV, 5), day(PREV, 19), 238000, {
    payments: [line('kl1', 'Deposit', 119000, day(PREV, 1), day(PREV, 1)), line('kl2', 'Balance', 100000, day(PREV, 18), day(PREV, 18)), line('kl3', 'Rest of balance', 19000, day(PREV, 19))] });
  await add('loose', villa.punta, 'Payment received', 'completed', day(PREV, 25), day(PREV, 26), 2500, { source: 'income', guests: null,
    payments: [line('lo1', 'Payment', 2000, day(PREV, 25), day(PREV, 25))] });
  // Sa Talaia Estate
  await add('althani', villa.talaia, 'Sheikha Al-Thani', 'confirmed', (Y + 1) + '-07-01', (Y + 1) + '-07-29', 560000, { agency: agency.prestige, guests: 22,
    payments: [line('at1', 'Deposit', 168000, day(THIS, 1), day(THIS, 1)), line('at2', 'Balance', 392000, (Y + 1) + '-06-01')], deposit: { agreed: 75000 } });
  await add('novak', villa.talaia, 'Novak family', 'completed', Y + '-03-10', Y + '-03-24', 310000, {
    payments: [line('no1', 'Deposit', 155000, Y + '-01-10', Y + '-01-10'), line('no2', 'Balance', 165000, Y + '-03-01', Y + '-03-02')] });
  await add('volkov', villa.talaia, 'Mr Volkov', 'in_stay', day(PREV, 20), day(NEXT, 20), 1400000, { guests: 6,
    payments: [line('vo1', 'On signing', 350000, day(PREV, 15), day(PREV, 15)), line('vo2', 'Monthly', 350000, day(THIS, 1), day(THIS, 3)), line('vo3', 'Monthly', 350000, day(NEXT, 1)),
      { id: 'vo4', label: 'x', amount: 'oops', received: 'not-a-date' }],
    extras: [{ id: 'x3', label: 'Wine cellar', price: '15000', cost: '9000' }] });
  // through an agency that collects the guest's money and pays the owner the rent less its 20% (James's decision of 5
  // December 2026): its payout of 160,000 came in after the stay; the chef charged on top, 3,000, is not paid yet
  await add('henderson', villa.talaia, 'Henderson family', 'completed', day(PREV, 2), day(PREV, 16), 200000, { agency: agency.prestige, guests: 14,
    payments: [line('he1', 'Payout Ibiza Prestige Rentals', 160000, day(PREV, 18), day(PREV, 18))], extras: [{ id: 'x4', label: 'Private chef', price: c(3000), cost: c(2100) }] });
  await add('ghost', villa.talaia, 'Deleted Guest', 'confirmed', day(THIS, 8), day(THIS, 15), 999000, { deleted: true, payments: [line('gh1', 'Deposit', 1000, day(THIS, 8), day(THIS, 8))] });
  await add('enquiry', villa.talaia, 'Enquiry Smith', 'enquiry', day(NEXT, 22), day(NEXT, 28), 80000);
  // services: charged to the guest on top of the rent (one cancelled, so it counts for nothing)
  for (const [k, name, status, price, cost] of [['alrashid', 'Private chef', 'confirmed', 4500, 3000], ['alrashid', 'Yoga', 'cancelled', 600, 400], ['klein', 'Boat day', 'delivered', 12000, 9000], ['ghost', 'Spa', 'booked', 700, 500]])
    await q('insert into guest_services (workspace_id, booking_id, name, status, price_cents, cost_cents, date) values ($1,$2,$3,$4,$5,$6,$7)', [WS, stay[k], name, status, c(price), c(cost), T]);
  // expenses of each villa, shared ones (no villa) and a deleted one
  for (const [house, cat, vendor, eur, date, deleted] of [[villa.xumeu, 'pool', 'Antonio', 420, day(THIS, 2)], [villa.xumeu, 'electricity', 'Endesa', 2894.10, day(PREV, 10)], [villa.xumeu, 'staff_wages', 'María', 6500, day(THIS, 1)],
    [villa.punta, 'garden', 'Jardins Ibiza', 965, day(THIS, 3)], [villa.punta, 'maintenance_repairs', 'Obras Sant Josep', 18730, day(PREV, 5)],
    [villa.talaia, 'chef_catering', 'Chef Marc', 2200, day(THIS, 4)], [villa.talaia, 'insurance', 'Mapfre', 12000, Y + '-01-15'],
    [null, 'professional_fees', 'Gestoría Ibiza', 1500, day(THIS, 2)], [null, 'bank_fees', 'CaixaBank', 30, day(PREV, 2)], [villa.xumeu, 'pool', 'Antonio', 999, day(THIS, 2), true]])
    await q('insert into expenses (workspace_id, house_id, category, vendor, description, gross_cents, date, deleted_at) values ($1,$2,$3,$4,$5,$6,$7,$8)', [WS, house, cat, vendor, vendor, c(eur), date, deleted ? new Date().toISOString() : null]);
  return { owner, villa, agency, stay };
}

// The records as the site loads them (select * of the workspace, as JSON: dates as text, money as numbers).
export async function recordsOf(stack) {
  const rows = async t => JSON.parse(JSON.stringify((await stack.sql('select * from ' + t + ' where workspace_id = $1 order by created_at, id', [WS])).rows));
  return { houses: await rows('houses'), agencies: await rows('agencies'), bookings: await rows('bookings'), expenses: await rows('expenses'), guest_services: await rows('guest_services') };
}

// What the database says, for every period, every villa (null: all) and each villa's share: get_totals, get_owed and
// casa_stay_money, asked as the owner.
export async function databaseFigures(stack, f) {
  const villas = [null].concat(Object.values(f.villa));
  const totals = {}, byVilla = {}, owed = {};
  for (const [name, from, to] of PERIODS) {
    for (const h of villas) totals[name + '|' + (h || 'all')] = (await stack.rpc(f.owner.token, 'get_totals', { p_workspace: WS, p_from: from, p_to: to, p_house: h, p_group: 'none' })).totals;
    byVilla[name] = (await stack.rpc(f.owner.token, 'get_totals', { p_workspace: WS, p_from: from, p_to: to, p_house: null, p_group: 'villa' })).groups;
  }
  for (const h of villas) owed[h || 'all'] = await stack.rpc(f.owner.token, 'get_owed', { p_workspace: WS, p_house: h });
  const money = JSON.parse(JSON.stringify((await stack.sql('select * from casa_stay_money($1)', [WS])).rows));
  return { totals, byVilla, owed, money };
}
