// The seeded test workspace of MASTER-PROMPT section 9. Never the owner's data: it lives in a throwaway local database.
// Test date: 29 November 2026 (a Sunday).
//   three villas · two upcoming Smith stays in different villas · a Weber stay that ended last month and still owes 2,000
//   upcoming Müller and Ricci stays · a cancelled Dupont · a finished 2026 season · fifteen expenses, two from Endesa
//   jobs · contacts (Bob the gardener with a phone number, María the cleaner) · agencies with commission
//   and a second workspace that belongs to someone else, to prove nothing leaks.
export const TODAY = '2026-11-29';

const cents = eur => Math.round(eur * 100);

export async function seed(stack) {
  const q = (text, params) => stack.sql(text, params);
  const one = async (text, params) => (await q(text, params)).rows[0];
  const owner = await stack.createUser({ email: 'owner@casa.test', name: 'Olive Owner' });
  const manager = await stack.createUser({ email: 'manager@casa.test', name: 'Mona Manager' });
  const viewer = await stack.createUser({ email: 'viewer@casa.test', name: 'Vic Viewer' });
  const stranger = await stack.createUser({ email: 'stranger@other.test', name: 'Sam Stranger' });

  const ws = (await one('insert into workspaces (name, owner_id) values ($1, $2) returning id', ['Ibiza villas', owner.id])).id;
  await q('insert into members (workspace_id, email, role, user_id) values ($1,$2,$3,$4), ($1,$5,$6,$7), ($1,$8,$9,$10)',
    [ws, owner.email, 'owner', owner.id, manager.email, 'manager', manager.id, viewer.email, 'viewer', viewer.id]);
  // since 061 the database gives every new workspace its row (switched on) by itself; before 061 this makes it
  await q('insert into workspace_admin (workspace_id, assistant_v2, ai_monthly_cap_usd_cents) values ($1, true, 2000) on conflict (workspace_id) do update set assistant_v2 = true, ai_monthly_cap_usd_cents = 2000', [ws]);

  const villa = {};
  for (const [key, name, short, accent, i] of [['roca', 'Can Roca', 'Roca', '#2F5D74', 0], ['sol', 'Villa Sol', 'Sol', '#A0703A', 1], ['blanca', 'Casa Blanca', 'Blanca', '#6F7A48', 2]]) {
    villa[key] = (await one('insert into houses (workspace_id, name, short_name, accent, sort_order, notes) values ($1,$2,$3,$4,$5,$6) returning id', [ws, name, short, accent, i, key === 'sol' ? 'Gate code 4321. Spare key with the neighbour.' : null])).id;
    await q("insert into house_default_tasks (workspace_id, house_id, phase, title, sort_order) values ($1,$2,'checkin','Clean house',1), ($1,$2,'checkin','Prepare beds',2), ($1,$2,'checkout','Villa inspection',1)", [ws, villa[key]]);
  }
  const agency = {
    luxury: (await one('insert into agencies (workspace_id, name, commission_bps) values ($1,$2,$3) returning id', [ws, 'Ibiza Luxury', 1200])).id,
    angel: (await one('insert into agencies (workspace_id, name, commission_bps) values ($1,$2,$3) returning id', [ws, 'White Angel', 1500])).id
  };

  const stay = {};
  const addStay = async (key, guest, house, arrival, departure, status, rent, o) => {
    o = o || {}; const bps = o.agency ? (o.agency === agency.angel ? 1500 : 1200) : null;
    stay[key] = (await one(`insert into bookings (workspace_id, house_id, status, guest_name, arrival, departure, rent_cents, friend, agency_id, commission_bps, commission_cents, payments, extras, source, guest_count, created_by)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id`,
      [ws, house, status, guest, arrival, departure, cents(rent), !!o.friend, o.agency || null, bps, bps ? Math.round(cents(rent) * bps / 10000) : 0,
        JSON.stringify(o.payments || []), JSON.stringify(o.extras || []), o.source || 'manual', o.guests || null, owner.id])).id;
    return stay[key];
  };
  const pay = (id, label, eur, received, due, method) => ({ id, label, amount: cents(eur), due: due || received || null, received: received || null, method: method || (received ? 'transfer' : null) });

  // upcoming
  await addStay('smithA', 'James Smith', villa.roca, '2027-05-08', '2027-05-15', 'confirmed', 9000);
  await addStay('smithB', 'Anna Smith', villa.sol, '2027-07-03', '2027-07-10', 'option', 7500);
  await addStay('muller', 'Familie Müller', villa.blanca, '2027-06-12', '2027-06-19', 'confirmed', 10000, { payments: [pay('mu-dep', 'Deposit', 3000, '2026-11-10')], guests: 6 });
  await addStay('ricci', 'Famiglia Ricci', villa.roca, '2027-07-14', '2027-07-21', 'confirmed', 12000, { agency: agency.luxury });
  await addStay('dupont', 'Dupont', villa.sol, '2027-05-01', '2027-05-08', 'cancelled', 7000);
  // ended last month, still owes the 2,000 balance
  await addStay('weber', 'Familie Weber', villa.sol, '2026-10-18', '2026-10-25', 'confirmed', 8000, { agency: agency.angel, payments: [pay('we-dep', 'Deposit', 6000, '2026-08-01'), pay('we-bal', 'Balance', 2000, null, '2026-10-10')] });
  // the finished 2026 season
  await addStay('garcia26', 'Familia García', villa.roca, '2026-07-04', '2026-07-11', 'confirmed', 9500, { payments: [pay('ga-1', 'Deposit', 2850, '2026-03-02'), pay('ga-2', 'Balance', 6650, '2026-06-20')] });
  await addStay('lambert26', 'Famille Lambert', villa.sol, '2026-08-01', '2026-08-15', 'confirmed', 16000, { agency: agency.angel, payments: [pay('la-1', 'Deposit', 8000, '2026-04-10'), pay('la-2', 'Balance', 8000, '2026-07-15')], extras: [{ id: 'la-x1', label: 'Boat day', price: cents(900), cost: cents(650) }] });
  await addStay('friends26', 'Tom and Kate', villa.blanca, '2026-09-01', '2026-09-05', 'confirmed', 0, { friend: true });
  await addStay('income26', 'Garden rental', villa.sol, '2026-09-15', '2026-09-16', 'completed', 500, { source: 'income', payments: [pay('in-1', 'Other', 500, '2026-09-15', null, 'cash')] });

  // fifteen expenses in 2026, two from Endesa. created_at rises with the list, so the last one is "the last expense".
  const expenses = [
    ['2026-03-10', villa.roca, 'insurance', 'Mapfre', 'Home insurance', 1240.00, 'transfer', 'MP-2026-311'],
    ['2026-04-02', null, 'professional_fees', 'Gestoría Pitiusa', 'Quarterly accounts', 363.00, 'transfer', 'GP-0412'],
    ['2026-05-14', villa.sol, 'pool', 'Antonio Piscinas', 'Pool opening', 420.00, 'cash', null],
    ['2026-06-03', villa.roca, 'garden', 'Bob', 'Garden month', 300.00, 'cash', null],
    ['2026-06-28', villa.blanca, 'cleaning', 'María', 'Deep clean', 180.00, 'cash', null],
    ['2026-07-12', villa.roca, 'cleaning', 'María', 'Changeover', 150.00, 'cash', null],
    ['2026-07-20', villa.sol, 'pool', 'Antonio Piscinas', 'Chemicals', 96.50, 'card', 'AP-771'],
    ['2026-08-16', villa.sol, 'cleaning', 'María', 'Changeover', 220.00, 'cash', null],
    ['2026-08-30', villa.sol, 'water', 'Aqualia', 'Water bill', 187.30, 'direct_debit', 'AQ-88213'],
    ['2026-09-15', villa.sol, 'electricity', 'Endesa', 'Electricity August', 289.40, 'direct_debit', 'F-2026-0912'],
    ['2026-10-05', villa.blanca, 'internet_tv', 'Movistar', 'Fibre', 59.90, 'direct_debit', 'MV-10-2026'],
    ['2026-10-15', villa.roca, 'electricity', 'Endesa', 'Electricity September', 312.75, 'direct_debit', 'F-2026-1011'],
    ['2026-10-28', villa.sol, 'maintenance_repairs', 'Fontanería Ruiz', 'Boiler repair', 540.00, 'transfer', 'FR-2026-090'],
    ['2026-11-12', villa.roca, 'garden', 'Bob', 'Garden month', 300.00, 'cash', null],
    ['2026-11-27', villa.blanca, 'supplies_consumables', 'Ferretería Ibiza', 'Light bulbs and paint', 64.20, 'card', 'FI-5521']
  ];
  const expense = [];
  for (let i = 0; i < expenses.length; i++) {
    const [date, house, category, vendor, description, eur, method, invoice] = expenses[i];
    expense.push((await one(`insert into expenses (workspace_id, house_id, category, vendor, description, gross_cents, method, date, invoice_number, source, created_by, created_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'manual',$10, timestamptz '2026-11-01 09:00+00' + ($11 || ' hours')::interval) returning id`,
      [ws, house, category, vendor, description, cents(eur), method, date, invoice, owner.id, String(i)])).id);
  }

  // contacts and jobs
  const contact = {
    bob: (await one("insert into contacts (workspace_id, name, kind, role, phone) values ($1,'Bob','staff','gardener','+34 611 222 333') returning id", [ws])).id,
    maria: (await one("insert into contacts (workspace_id, name, kind, role, email) values ($1,'María','staff','cleaner','maria@example.com') returning id", [ws])).id,
    antonio: (await one("insert into contacts (workspace_id, name, kind, role) values ($1,'Antonio Piscinas','vendor','pool') returning id", [ws])).id,
    // an agency is a contact from the moment it exists (the trigger of migration 030); the fixture only adds an email
    luxury: (await one("update contacts set email = 'bookings@ibizaluxury.example' where agency_id = $1 returning id", [agency.luxury])).id,
    angel: (await one('select id from contacts where agency_id = $1', [agency.angel])).id
  };
  const job = {};
  const addJob = async (key, title, house, assignee, contactId, due, status) => {
    job[key] = (await one(`insert into tasks (workspace_id, house_id, title, assignee, contact_id, due, status, completed_at, category) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
      [ws, house, title, assignee, contactId, due, status, status === 'done' ? '2026-11-20T10:00:00Z' : null, /pool/i.test(title) ? 'pool' : /hedge|lawn/i.test(title) ? 'garden' : null])).id;
  };
  await addJob('hedges', 'Trim the hedges', villa.roca, 'Bob', contact.bob, '2026-12-02', 'open');
  await addJob('filter', 'Clean the pool filter', villa.sol, 'Bob', contact.bob, '2026-12-05', 'open');
  await addJob('lawn', 'Mow the lawn', villa.roca, 'Bob', contact.bob, '2026-11-18', 'done');
  await addJob('deepclean', 'Deep clean before Christmas', villa.blanca, 'María', contact.maria, '2026-12-18', 'open');
  await addJob('gas', 'Gas check', villa.sol, null, null, null, 'open');
  // prep tasks of the Müller stay
  await q("insert into stay_tasks (workspace_id, booking_id, phase, title, sort_order) values ($1,$2,'checkin','Clean house',1), ($1,$2,'checkin','Prepare beds',2), ($1,$2,'checkout','Villa inspection',1)", [ws, stay.muller]);
  await q("insert into notes (workspace_id, kind, body) values ($1,'rule','Bookings from friends are never charged.')", [ws]);
  await q('insert into invites (email, note) values ($1, $2)', [owner.email, 'test owner']);

  // someone else's workspace, with its own Smith
  const otherWs = (await one('insert into workspaces (name, owner_id) values ($1, $2) returning id', ['Other villas', stranger.id])).id;
  await q("insert into members (workspace_id, email, role, user_id) values ($1,$2,'owner',$3)", [otherWs, stranger.email, stranger.id]);
  const otherHouse = (await one("insert into houses (workspace_id, name, short_name, accent) values ($1,'Villa Luna','Luna','#555555') returning id", [otherWs])).id;
  const otherStay = (await one("insert into bookings (workspace_id, house_id, status, guest_name, arrival, departure, rent_cents) values ($1,$2,'confirmed','Peter Smith','2027-06-01','2027-06-08',500000) returning id", [otherWs, otherHouse])).id;

  return { ws, owner, manager, viewer, stranger, villa, agency, stay, expense, contact, job, otherWs, otherHouse, otherStay };
}

// What the 2026 season must add up to (all villas, 2026-01-01 to 2026-12-31), worked out by hand:
//   income stays arriving in 2026: Weber 8,000 · García 9,500 · Lambert 16,000 · Garden rental 500        = 34,000.00
//   commission: Weber 15% 1,200 · Lambert 15% 2,400                                                       =  3,600.00
//   extras: Lambert boat day charged 900, cost 650
//   expenses: the fifteen rows above                                                                      =  4,723.05
//   net = 34,000 - 3,600 + 900 - 650 - 4,723.05                                                           = 25,926.95
//   received in 2026: Müller 3,000 · Weber 6,000 · García 9,500 · Lambert 16,000 · Garden 500             = 35,000.00
//   owed (confirmed stays of any year, what should still reach the owner: rent - commission + extras - received;
//   James, 5 December 2026): Smith A 9,000 · Müller 7,000 · Ricci 12,000 - 1,440 = 10,560 · Weber 8,000 - 1,200 - 6,000 = 800
//                         · Lambert 16,000 - 2,400 + 900 - 16,000 is below zero: 0                         = 27,360.00
export const SEASON_2026 = { booked_cents: 3400000, commission_cents: 360000, extras_price_cents: 90000, extras_cost_cents: 65000, expenses_cents: 472305, net_cents: 2592695, received_cents: 3500000, owed_cents: 2736000, stays: 4 };
