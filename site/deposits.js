// Security deposits: what a stay says about the money held against damage, and what the owner is holding in all.
// Plain functions, no screen: the screens and the tests use the same ones.
// The fields come with migration 007 (sql/migrations/007_security_deposit.sql). A security deposit is never rent:
// nothing here feeds "Income booked", "Money received" or "Still owed".
import { fmt, fmtDay } from './lib.js?vbzp75xsp3';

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

// The ways a deposit can arrive: the only ones the database accepts (migration 007, bookings_deposit_method).
export const DEPOSIT_METHODS = ['transfer', 'cash', 'card', 'card_hold'];
const given = x => x !== null && x !== undefined;

// A refusal says what is recorded: { error, vars } -> one sentence, translated by tr (the screens pass t).
export const depositMessage = (r, tr) => { const s = (tr || (x => x))(r.error); return Object.keys(r.vars || {}).reduce((out, k) => out.split('{' + k + '}').join(String(r.vars[k])), s); };

// The patch for "the deposit arrived". cents empty = the amount agreed.
// A deposit already recorded is never replaced: 25,000 held became 5,000 when a second "arrived" came in by chat, and a
// settled deposit was rewritten (review, 2 December 2026). The stay sheet only offers "It has arrived" when none is
// recorded; the chat goes through here as well.
// A figure that is not a plain number of cents ("2,000" as text, NaN) is refused, never written as 0 or as 2 euros; a
// minus amount too: the card showed "Arrived -25.000" and +25,000 was written (review, 3 December 2026).
const badCents = x => given(x) && !(typeof x === 'number' && Number.isFinite(x) && x >= 0);
const PLAIN = { error: 'Type the amount as a plain number, like 25000' };
// Money is recorded once it has moved: a deposit given back "on Monday" was written today and "You are holding" dropped
// at once (review, 3 December 2026). today: YYYY-MM-DD; the screens pass it (the stay sheet's date box also stops it).
const future = (on, today) => !!(on && today && on > today);
export function depositReceived(b, { on, cents, method, today }) {
  const d = depositOf(b);
  if (d.receivedOn && d.settledOn) return { error: 'The security deposit of this stay was already settled: {n} received on {d}, settled on {s}. Nothing was changed.', vars: { n: fmt(d.got), d: fmtDay(d.receivedOn), s: fmtDay(d.settledOn) } };
  if (d.receivedOn) return { error: 'This stay already holds a security deposit of {n}, received on {d}. Nothing was changed.', vars: { n: fmt(d.got), d: fmtDay(d.receivedOn) } };
  if (b.status === 'cancelled') return { error: 'This stay is cancelled: no security deposit can arrive for it.' };
  if (badCents(cents)) return PLAIN;
  const amount = cents === null || cents === undefined ? (b.deposit_cents || 0) : cents;
  if (!on) return { error: 'The day it arrived is missing.' };
  if (future(on, today)) return { error: '{d} is still to come: a security deposit is recorded once it has arrived. On which day did it arrive?', vars: { d: fmtDay(on) } };
  if (!(amount > 0)) return { error: 'The amount is missing.' };
  const patch = { deposit_received_on: on, deposit_received_cents: amount, deposit_method: DEPOSIT_METHODS.includes(method) ? method : null };
  if (!(b.deposit_cents > 0)) patch.deposit_cents = amount;        // none was agreed on the stay: what arrived is the deposit
  return { patch };
}
// A "given back" card names what went back, or what was kept, or both. ONE rule for the card and the write: given back
// = what he said went back, else what arrived less what was kept; kept = what he said was kept, else what arrived less
// what went back. Neither said: neither is known (it is never taken as all given back).
export function depositSplit(got, backCents, keptCents) {
  return { back: given(backCents) ? backCents : given(keptCents) ? got - keptCents : null, kept: given(keptCents) ? keptCents : given(backCents) ? got - backCents : null };
}
// The patch for a "given back" card. Refused when its figures cannot be what happened.
export function depositGivenBack(b, { on, backCents, keptCents, note, today }) {
  const d = depositOf(b);
  if (d.state !== 'held') return depositSettled(b, { on, keptCents: 0, note, today });                // its own refusal
  if (badCents(backCents) || badCents(keptCents)) return PLAIN;
  const s = depositSplit(d.got, backCents, keptCents);
  if (s.back === null) return { error: 'How much was kept? Tap Kept on the card.' };
  if (s.back > d.got) return { error: 'That is more than the deposit that arrived.' };
  if (given(backCents) && given(keptCents) && s.back + s.kept !== d.got) return { error: 'Given back and kept do not add up to the {n} that arrived. Tap one of them to correct it.', vars: { n: fmt(d.got) } };
  return depositSettled(b, { on, keptCents: s.kept, note, today });
}
// The patch for "it is settled": kept is what stays with the owner, the rest goes back.
export function depositSettled(b, { on, keptCents, note, today }) {
  const d = depositOf(b); const kept = keptCents || 0;
  if (d.state !== 'held') return { error: 'There is no deposit being held for this stay.' };
  if (!on) return { error: 'The day it was given back is missing.' };
  if (future(on, today)) return { error: '{d} is still to come: a security deposit is recorded as given back once it has been given back. On which day was it given back?', vars: { d: fmtDay(on) } };
  if (d.receivedOn && on < d.receivedOn) return { error: 'It cannot have been given back on {s}, before it arrived on {d}. On which day was it given back?', vars: { s: fmtDay(on), d: fmtDay(d.receivedOn) } };
  if (badCents(keptCents)) return PLAIN;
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
//   A deposit held is counted whatever the stay's status: a stay cancelled after its deposit arrived still holds the
//   guests' money (the chat offers to give it back), and it was missing from "You are holding" and from "Give back"
//   (review, 3 December 2026). Such a stay is to give back at once: its guests are not coming. What was kept from it is
//   counted in "Kept" too: 3,000 kept for a window broken before the cancellation was missing from "Kept for damage this
//   year" once that stay could be settled from "Give back" (review of the correction, 3 December 2026).
export function depositsSummary(bookings, today, soonDays) {
  const all = (bookings || []).filter(b => b && !b.deleted_at && b.source !== 'income').map(b => ({ b, d: depositOf(b) }));
  const rows = all.filter(x => x.b.status !== 'cancelled');
  const plus = n => { const t = new Date(today + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const soon = plus(soonDays === undefined ? 30 : soonDays);
  const held = all.filter(x => x.d.state === 'held');
  const toCome = rows.filter(x => x.d.state === 'due' && x.b.arrival <= soon && x.b.departure >= today).sort((a, c) => a.b.arrival < c.b.arrival ? -1 : 1);
  const toGive = held.filter(x => x.b.departure < today || x.b.status === 'cancelled').sort((a, c) => a.b.departure < c.b.departure ? -1 : 1);
  return { held, heldCents: held.reduce((n, x) => n + x.d.holding, 0), toCome, toComeCents: toCome.reduce((n, x) => n + x.d.agreed, 0), toGive,
    kept: (from, to) => all.filter(x => x.d.kept > 0 && x.d.settledOn >= from && x.d.settledOn <= to).reduce((n, x) => n + x.d.kept, 0) };
}
