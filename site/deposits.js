// Security deposits: what a stay says about the money held against damage, and what the owner is holding in all.
// Plain functions, no screen: the screens and the tests use the same ones.
// The fields come with migration 007 (sql/migrations/007_security_deposit.sql). A security deposit is never rent:
// nothing here feeds "Income booked", "Money received" or "Still owed".

// Does the database have the fields? (The site shows the deposit tools only then.)
export const depositsOn = bookings => (bookings || []).some(b => b && 'deposit_received_on' in b);

// One stay. state: none (no deposit agreed) · due (agreed, not arrived) · held · returned (all of it went back) ·
// kept_part (some went back, some was kept) · kept_all.
export function depositOf(b) {
  const agreed = (b && b.deposit_cents) || 0;
  const arrived = !!(b && b.deposit_received_on);
  const got = arrived ? (b.deposit_received_cents === null || b.deposit_received_cents === undefined ? agreed : b.deposit_received_cents) : 0;
  const settled = !!(b && b.deposit_returned_on);
  const back = settled ? (b.deposit_returned_cents || 0) : 0, kept = settled ? (b.deposit_kept_cents || 0) : 0;
  const state = !agreed && !arrived ? 'none' : !arrived ? 'due' : !settled ? 'held' : kept <= 0 ? 'returned' : back > 0 ? 'kept_part' : 'kept_all';
  return { agreed, got, back, kept, holding: arrived && !settled ? got : 0, state,
    receivedOn: arrived ? b.deposit_received_on : null, settledOn: settled ? b.deposit_returned_on : null, method: (b && b.deposit_method) || null, note: (b && b.deposit_kept_note) || null };
}

// The patch for "the deposit arrived". cents empty = the amount agreed.
export function depositReceived(b, { on, cents, method }) {
  const amount = cents === null || cents === undefined ? (b.deposit_cents || 0) : cents;
  if (!on) return { error: 'The day it arrived is missing.' };
  if (!(amount > 0)) return { error: 'The amount is missing.' };
  const patch = { deposit_received_on: on, deposit_received_cents: amount, deposit_method: method || null };
  if (!(b.deposit_cents > 0)) patch.deposit_cents = amount;        // none was agreed on the stay: what arrived is the deposit
  return { patch };
}
// The patch for "it is settled": kept is what stays with the owner, the rest goes back.
export function depositSettled(b, { on, keptCents, note }) {
  const d = depositOf(b); const kept = keptCents || 0;
  if (d.state !== 'held') return { error: 'There is no deposit being held for this stay.' };
  if (!on) return { error: 'The day it was given back is missing.' };
  if (kept < 0 || kept > d.got) return { error: 'You cannot keep more than the deposit that arrived.' };
  if (kept > 0 && !String(note || '').trim()) return { error: 'Say in a few words why something was kept.' };
  return { patch: { deposit_returned_on: on, deposit_returned_cents: d.got - kept, deposit_kept_cents: kept, deposit_kept_note: kept > 0 ? String(note).trim() : null } };
}
// Taking a step back, for a slip of the thumb.
export const depositNotSettled = () => ({ deposit_returned_on: null, deposit_returned_cents: null, deposit_kept_cents: 0, deposit_kept_note: null });
export const depositNotReceived = () => Object.assign(depositNotSettled(), { deposit_received_on: null, deposit_received_cents: null, deposit_method: null });

// All stays. today: YYYY-MM-DD. soonDays: how far ahead an arrival counts as "soon".
//   held:   deposits the owner is holding now (with total)
//   toCome: stays arriving within soonDays (or already there) whose agreed deposit has not arrived
//   toGive: guests who have left and whose deposit is still being held
//   kept(from, to): what was kept in a period
export function depositsSummary(bookings, today, soonDays) {
  const live = (bookings || []).filter(b => b && !b.deleted_at && b.status !== 'cancelled' && b.source !== 'income');
  const rows = live.map(b => ({ b, d: depositOf(b) }));
  const plus = n => { const t = new Date(today + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const soon = plus(soonDays === undefined ? 30 : soonDays);
  const held = rows.filter(x => x.d.state === 'held');
  const toCome = rows.filter(x => x.d.state === 'due' && x.b.arrival <= soon && x.b.departure >= today).sort((a, c) => a.b.arrival < c.b.arrival ? -1 : 1);
  const toGive = held.filter(x => x.b.departure < today).sort((a, c) => a.b.departure < c.b.departure ? -1 : 1);
  return { held, heldCents: held.reduce((n, x) => n + x.d.holding, 0), toCome, toComeCents: toCome.reduce((n, x) => n + x.d.agreed, 0), toGive,
    kept: (from, to) => rows.filter(x => x.d.kept > 0 && x.d.settledOn >= from && x.d.settledOn <= to).reduce((n, x) => n + x.d.kept, 0) };
}
