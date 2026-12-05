// Casa OS: the lines of money on a stay (bookings.payments: [{ id, label, amount, due, received, method }], amount in
// integer cents, dates YYYY-MM-DD). ONE source for the stay sheet (site/forms.js), the chat's Confirm (site/chat.js) and
// the old assistant's core (site/assistant-core.js). Pure functions, no network.
import { fold, payerRelation } from './names.js';
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const dayNo = iso => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000);
// "Other" and "Payment" say nothing about which line it is
const labelOf = l => { const s = String(l == null ? '' : l).trim().toLowerCase(); return s === 'other' || s === 'payment' ? '' : s; };

// Money already received on this stay: the same amount, received within `days` days of that date (a second photo of the
// same transfer). The line, or null.
export function sameReceived(payments, cents, on, days) {
  const d = days == null ? 3 : days;
  if (!Number.isInteger(cents) || cents <= 0 || !isDay(on)) return null;
  return (payments || []).find(p => p && isDay(p.received) && p.amount === cents && Math.abs(dayNo(p.received) - dayNo(on)) <= d) || null;
}

// A second photo of money already on the stay, or another payment of the same amount (round 4 of the photo fixes, 3
// December 2026)? Husband and wife each send 25,000 the same morning; a statement lists both. The same amount within
// `days` days (3) of a line received on the stay is:
//   'same'   the same payer and the same reference: most likely the same transfer, but a guest whose bank caps one
//            transfer at 25,000 sends two alike the same day, so it is asked too, never refused (check of round 4);
//   'likely' the same payer (or one part of the other's name, or the same name as another bank spells it), or the same
//            reference: asked;
//   'maybe'  the payer of one of them is not known: shown on the card, and asked once at Confirm;
// and no twin only when the payers are clearly two people ("SMITH MARY" is not "SMITH JOHN") AND the references differ.
// Another spelling of one payer ("MUELLER HANS PETER", "Hans-Peter Müller") is never two people (names.js wordsFit), and
// a reference the bank prefixed ("TRANSF SEPA VILLA BLAU ANZAHLUNG", "Villa Blau Anzahlung") is the same reference. A
// line written from the same document (`doc`, the photo's message) is never a twin: two lines of one statement are two
// payments. Lines carry the payer, reference and doc they were written with (bookings.payments, optional keys); older
// lines have none, so their payer is not known. Returns { line, verdict, sameDay } (the strongest, then the nearest), or
// null.
const refKey = s => fold(s).replace(/ /g, '');
export const refRelation = (a, b) => {
  const x = refKey(a), y = refKey(b); if (x.length < 3 || y.length < 3) return null;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return x === y || (s.length >= 8 && l.includes(s)) ? 'same' : 'other';
};
const RANK = { same: 3, likely: 2, maybe: 1 };
export function paymentTwin(payments, o) {
  o = o || {}; const d = o.days == null ? 3 : o.days;
  if (!Number.isInteger(o.cents) || o.cents <= 0 || !isDay(o.on)) return null;
  let best = null;
  for (const p of payments || []) {
    if (!p || !isDay(p.received) || p.amount !== o.cents) continue;
    const gap = Math.abs(dayNo(p.received) - dayNo(o.on)); if (gap > d) continue;
    if (o.doc && p.doc && String(p.doc) === String(o.doc)) continue;
    const pr = payerRelation(p.payer, o.payer), rr = refRelation(p.reference, o.reference);
    const verdict = pr === 'same' && rr === 'same' ? 'same' : pr === 'same' || pr === 'part' || rr === 'same' ? 'likely' : pr === 'other' ? null : 'maybe';
    if (!verdict) continue;
    if (!best || RANK[verdict] > RANK[best.verdict] || (RANK[verdict] === RANK[best.verdict] && gap < best.gap)) best = { line: p, verdict, sameDay: gap === 0, gap };
  }
  if (!best) return null;
  delete best.gap; return best;
}
// The same record read off two photos of one page (the first was blurry, so he photographed it again while it was still
// being asked: check of round 4, 3 December 2026, where WEBER KLAUS's 45,000 was asked and written twice): the same kind,
// amount and day, the same payer, payee or guest as printed (another spelling counts), and nothing printed that differs
// (a reference, an invoice number). Strict on purpose: it only keeps a record of a page photographed again from being
// asked a second time. a, b: { kind, fields } (amounts in euros, as on a card).
const sameEuros = (x, y) => typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Math.round(x * 100) === Math.round(y * 100);
const samePerson = (x, y) => { const r = payerRelation(x, y); return r === 'same' || r === 'part' || (!fold(x) && !fold(y)); };
export function sameRecordAgain(a, b) {
  if (!a || !b || !a.kind || a.kind !== b.kind) return false;
  const fa = a.fields || {}, fb = b.fields || {};
  if (a.kind === 'record_payment' || a.kind === 'security_deposit') return sameEuros(fa.amount, fb.amount) && isDay(fa.date) && fa.date === fb.date && samePerson(fa.guest_name, fb.guest_name) && refRelation(fa.reference, fb.reference) !== 'other' && (fa.deposit_step || '') === (fb.deposit_step || '');
  if (a.kind === 'create_expense') {
    if (!sameEuros(fa.amount, fb.amount) || !isDay(fa.date) || fa.date !== fb.date) return false;
    if (refKey(fa.invoice_number) && refKey(fb.invoice_number)) return refKey(fa.invoice_number) === refKey(fb.invoice_number);
    return !!fold(fa.vendor) && fold(fa.vendor) === fold(fb.vendor);
  }
  if (a.kind === 'create_booking') return isDay(fa.arrival) && fa.arrival === fb.arrival && fa.departure === fb.departure && !!fold(fa.guest_name) && samePerson(fa.guest_name, fb.guest_name);
  return false;
}
// The same line of money read off two photos of one page, read alike (round 9b of the ask-first rule: a statement
// photographed twice wrote 185,000 for a page of 125,000): sameRecordAgain, with the name and the reference printed exactly
// alike. Two documents of one transfer (a guest's confirmation, the bank's statement) spell them differently: they are
// asked once at Confirm (paymentTwin), never refused. a, b: { kind, fields }.
export function samePageLine(a, b) {
  if (!sameRecordAgain(a, b) || (a.kind !== 'record_payment' && a.kind !== 'security_deposit')) return false;
  const fa = a.fields || {}, fb = b.fields || {};
  return fold(fa.guest_name) === fold(fb.guest_name) && refKey(fa.reference) === refKey(fb.reference);
}
// Is `line` (on the photo `doc`) a line of a page already photographed, whose same line was saved from the earlier photo?
// shown: [{ msgId, doc, kind, fields }] (every record shown off a photo); saved(msgId): written. The page is known to be the
// same only when every line of money of this photo (two at least) is read alike on the earlier one. A reference printed
// alike is not on its own proof that it is the same page: a guest's two transfers of 30,000 on one day carry the same
// reference, and the second, photographed apart, was refused for good (check of round 9b, December 2026); one transfer
// photographed twice is asked "Is this that payment, or another one?" instead (paymentTwin), and his answer "Another
// payment" (fields.another_ok) is never refused here. Lines alike on one page are two payments (a bank caps one transfer
// at 25,000): only as many are refused as the earlier photo saved (`done`: this photo's lines saved or refused already).
// The earlier record, or null. read(doc), when given: every line of money that photo read the first time (shown, asked or
// still to come): two photos of two lines or more read alike line for line (all of the shorter one on the longer one)
// are one page too, also when the earlier photo's other lines never became cards (they were let go as also on the newer
// photo while its first line was asked).
// Round 9d: what it returns is asked, never refused for good (site/chat.js confirmCardOnce: "Is this the same page as the
// earlier photo, or other transfers?"). Two screenshots of genuine transfers printed alike, sent before any Confirm, read
// exactly as one page photographed twice, and the second screenshot's lines were lost (check of round 9c, December 2026).
export function savedFromEarlierPhoto(shown, line, doc, saved, done, read) {
  if (!line || !doc || (line.kind !== 'record_payment' && line.kind !== 'security_deposit') || (line.fields || {}).another_ok) return null;
  const money = r => r && (r.kind === 'record_payment' || r.kind === 'security_deposit');
  const mine = (shown || []).filter(r => money(r) && r.doc === doc && r.msgId !== line.msgId);
  const alikeHere = mine.filter(r => samePageLine(r, line) && (saved(r.msgId) || (done && done(r.msgId)))).length;
  const docs = [...new Set((shown || []).filter(r => money(r) && r.doc && r.doc !== doc && saved(r.msgId) && samePageLine(r, line)).map(r => r.doc))];
  const reading = x => { const r = typeof read === 'function' ? read(x) : null; return Array.isArray(r) ? r.filter(money) : []; };
  // all of the shorter reading on the longer one, line for line (each line of the longer one used once)
  const readAlike = (a, b) => { if (a.length < 2 || b.length < 2) return false; const [s1, l1] = a.length <= b.length ? [a, b] : [b, a]; const used = new Set(); return s1.every(x => { const k = l1.findIndex((y, i) => !used.has(i) && samePageLine(x, y)); if (k < 0) return false; used.add(k); return true; }); };
  for (const d of docs) {
    const there = (shown || []).filter(r => money(r) && r.doc === d), alike = there.filter(r => saved(r.msgId) && samePageLine(r, line));
    const whole = (mine.length >= 1 && there.length >= 2 && mine.concat([line]).every(m => there.some(r => samePageLine(r, m)))) || readAlike(reading(doc), reading(d));
    if (whole && alike.length > alikeHere) return alike[0];
  }
  return null;
}
// The keys a line of money received keeps of where it came from, as short text (the payer and reference printed, the
// photo's message): what paymentTwin compares. Empty keys are left out.
export function lineSource(src) {
  const out = {}; src = src || {};
  for (const k of ['payer', 'reference', 'doc']) { const v = src[k]; if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, k === 'doc' ? 64 : 120); }
  return out;
}

// The one planned line this money is: not received yet, the same amount, and the same label when one is given. null when
// no line fits, or more than one does (then nothing is marked: a line is added, as before).
export function openLineFor(payments, cents, label) {
  if (!Number.isInteger(cents) || cents <= 0) return null;
  const l = labelOf(label);
  const fit = (payments || []).filter(p => p && !p.received && p.amount === cents && (!l || labelOf(p.label) === l));
  return fit.length === 1 ? fit[0] : null;
}

// A planned line marked received on a day: the write the stay sheet makes ("Mark received"), with how it was paid when
// that is known. { payments } or { error } (the error is a sentence for t()).
export function markLineReceived(payments, lineId, on, opts) {
  opts = opts || {};
  if (!isDay(on)) return { error: 'Put in the day the money came in' };
  if (opts.today && on > opts.today) return { error: 'The day the money came in cannot be in the future.' };
  const line = (payments || []).find(x => x && x.id === lineId);
  if (!line) return { error: 'That payment line is no longer on the stay.' };
  if (line.received) return { error: 'That payment line is already marked received.' };
  return { payments: payments.map(x => x.id === lineId ? Object.assign({}, x, { received: on }, opts.method ? { method: opts.method } : {}) : x) };
}

// The amount a new payment line is offered ("+ Payment" in Operations, "Add a payment line" on the sheet opened from the
// Calendar): what no line on the stay covers yet of what its rent brings the owner, rent - the agency's commission
// (commission_cents as recorded) - every line already on the stay, received or not; never below 0 (the sheet then offers
// nothing). An agency or a platform collects the guest's money and pays him the rent less its commission (James, 5
// December 2026), so the commission is owed by nobody and is never offered: on the Hendersons' 200,000 at 20% the first
// line offered 200,000, and after the 160,000 payout the agency's 40,000. A direct stay has no commission: rent - lines,
// as before. Extras are not offered; a line for them is typed. Cents in, cents out.
export function lineOffer(b) {
  const n = v => { const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return Number.isFinite(x) ? Math.round(x) : 0; };
  if (!b || typeof b !== 'object') return 0;
  const planned = (Array.isArray(b.payments) ? b.payments : []).filter(p => p && typeof p === 'object').reduce((s, p) => s + n(p.amount), 0);
  return Math.max(n(b.rent_cents) - n(b.commission_cents) - planned, 0);
}
