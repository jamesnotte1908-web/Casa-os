// Casa OS: what a stay has left to pay, and the stays behind "Still owed", worked out from the records on this device.
// The SAME rules as the database (sql/migrations/040_totals.sql: casa_stay_money and get_owed), so a figure does not change
// on the day that migration runs (James, 5 December 2026, fault 31). ONE source for Accounts, the stay sheets, what the
// old assistant is told (site/lib.js moneySummary) and the old assistant's core (site/assistant-core.js). Pure functions.
//
//   owed     for a stay that counts as income (confirmed, in stay or finished; not friends), whatever its dates: what
//            should still REACH THE OWNER, rent - the agency's commission (commission_cents as recorded) + what guests
//            are charged for extras - money received, never below zero. Only these add up to "Still owed". An agency or
//            a platform collects the guest's money and pays him the rent less its commission, so the commission it keeps
//            is owed by nobody (James, 5 December 2026: "how pros would do it"). A direct stay has no commission: rent +
//            extras - received, as before.
//   balance  the same sum for ONE stay, also when it is still an option or an enquiry (0 for a cancelled or a friends
//            stay). It is what that stay has left to bring him; it is never part of a total.
// A security deposit is not a payment line: it is in none of these.
export const INCOME_STATUS = ['confirmed', 'in_stay', 'completed'];

// a line's amount as the database reads it (casa_cents): a whole number of cents, anything unreadable is 0
const readCents = v => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return Number.isFinite(n) ? Math.round(n) : null; };
const cents = v => { const c = readCents(v); return c === null ? 0 : c; };
// a line counts as received when it carries a real day (casa_date): "not-a-date" is not received
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v.slice(0, 10) + 'T00:00:00Z'));
const listOf = v => (Array.isArray(v) ? v : []).filter(x => x && typeof x === 'object');

// One payment line as the sums below read it, for a screen to show. amount: whole cents, or null when no number can be
// read (it then counts as 0); received, due: the day (YYYY-MM-DD) or null (a line counts as received only with a real
// day). odd: something is written on the line that cannot be read (an amount that is no number, a day that is no day):
// the screen says "check this line" instead of "€NaN" or "due no date", and the stay's sheet opens (James, 5 December).
export function lineOf(p) {
  const x = p && typeof p === 'object' ? p : {};
  const written = v => v !== null && v !== undefined && v !== '' && v !== false;
  const amount = readCents(x.amount), day = v => (isDay(v) ? v.slice(0, 10) : null);
  return { amount, received: day(x.received), due: day(x.due),
    odd: (written(x.amount) && amount === null) || (written(x.received) && !isDay(x.received)) || (written(x.due) && !isDay(x.due)) };
}

// What the guest is charged on top of the rent, and what it costs the owner: the extras written on the stay and the
// services added to it that are not cancelled (the database's v_extras).
export function stayExtras(b, services) {
  const sv = (services || []).filter(x => x && x.booking_id === b.id && x.status !== 'cancelled');
  return {
    price: listOf(b.extras).reduce((n, x) => n + cents(x.price), 0) + sv.reduce((n, x) => n + cents(x.price_cents), 0),
    cost: listOf(b.extras).reduce((n, x) => n + cents(x.cost), 0) + sv.reduce((n, x) => n + cents(x.cost_cents), 0)
  };
}

// One stay's money, in cents. extrasPrice: given when the extras are already added up (the old assistant receives the
// stays that way); otherwise they are worked out from the stay and the services.
export function stayMoney(b, services, extrasPrice) {
  const ex = Number.isFinite(extrasPrice) ? { price: extrasPrice, cost: 0 } : stayExtras(b, services);
  const lines = listOf(b.payments);
  const received = lines.filter(p => isDay(p.received)).reduce((n, p) => n + cents(p.amount), 0);
  const unpaid = lines.filter(p => !isDay(p.received)).reduce((n, p) => n + cents(p.amount), 0);
  const rent = cents(b.rent_cents), commission = cents(b.commission_cents);
  const left = Math.max(rent - commission + ex.price - received, 0);
  return { rent, commission, extrasPrice: ex.price, extrasCost: ex.cost, received, unpaid,
    owed: INCOME_STATUS.includes(b.status) && !b.friend ? left : 0,
    balance: b.status !== 'cancelled' && !b.friend ? left : 0 };
}

// The figures of Today, Calendar and Accounts for a period (from, to: YYYY-MM-DD) and a villa (null: every villa), in
// cents: get_totals().
//   revenue  "Income booked": the rent of the stays that count as income and arrive in the period. Money received that
//            belongs to no stay (bookings.source 'income', filed by the chat as a finished one-night entry) is in it, as
//            in the database; money received on an option is not (fault 29, 30).
//   comm     their commission;  exp  expenses dated in the period (a villa's figure leaves shared expenses out)
//   received "Money received": payment lines received in the period, on any stay that is not cancelled (an option too)
//   net      revenue - comm - exp. (The database also adds the extras; see the header of 040_totals.sql, point 1.)
export function moneyFigures(bookings, expenses, from, to, houseId) {
  const inR = d => typeof d === 'string' && d.slice(0, 10) >= from && d.slice(0, 10) <= to;
  const liveB = (bookings || []).filter(b => b && !b.deleted_at && (!houseId || b.house_id === houseId)), liveE = (expenses || []).filter(e => e && !e.deleted_at);
  const bk = liveB.filter(b => INCOME_STATUS.includes(b.status) && !b.friend && inR(b.arrival));
  const revenue = bk.reduce((n, b) => n + cents(b.rent_cents), 0), comm = bk.reduce((n, b) => n + cents(b.commission_cents), 0);
  const exp = liveE.filter(e => inR(e.date) && (!houseId || e.house_id === houseId)).reduce((n, e) => n + cents(e.gross_cents), 0);
  const received = liveB.filter(b => b.status !== 'cancelled').reduce((n, b) => n + listOf(b.payments).filter(p => isDay(p.received) && inR(p.received)).reduce((m, p) => m + cents(p.amount), 0), 0);
  return { revenue, comm, exp, received, net: revenue - comm - exp };
}

// The stays behind "Still owed" (houseId null: every villa), biggest first, each with its payment lines not yet
// received (due date first, lines without one last): get_owed(). total is their sum.
export function owedStays(bookings, services, houseId) {
  const due = p => (isDay(p.due) ? p.due.slice(0, 10) : null);
  const stays = (bookings || []).filter(b => b && !b.deleted_at && (!houseId || b.house_id === houseId))
    .map(b => ({ b, m: stayMoney(b, services) })).filter(x => x.m.owed > 0)
    .map(({ b, m }) => ({ booking: b, owed: m.owed, rent: m.rent, commission: m.commission, extras: m.extrasPrice, received: m.received,
      lines: listOf(b.payments).map((p, i) => ({ p, i })).filter(x => !isDay(x.p.received))
        .sort((x, y) => { const a = due(x.p), c = due(y.p); return a === c ? x.i - y.i : a === null ? 1 : c === null ? -1 : a < c ? -1 : 1; }).map(x => x.p) }))
    .sort((x, y) => y.owed - x.owed || (x.booking.arrival < y.booking.arrival ? -1 : x.booking.arrival > y.booking.arrival ? 1 : 0));
  return { total: stays.reduce((n, s) => n + s.owed, 0), stays };
}
