// Casa OS — is this invoice already filed? One source: the assistant's core (the Worker) asks it before a card is shown,
// and Confirm (site/chat.js) asks it again before anything is written (inv4, review of 3 December 2026: the same Endesa
// invoice photographed twice was filed twice, "PI26E-0412987" not matching "PI26E0412987").
// An expense here: { vendor, invoice, cents, date, house } (cents: the total in integer cents; date: YYYY-MM-DD; house: the
// villa's id, or null when not known).
// (4/24) the one parse function for money (integer cents)
import { parseMoney } from './money.js';

// an invoice number with case, spaces, dashes, dots and slashes folded away: "PI26E-0412987" = "pi26e 0412987"
export const invoiceKey = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
// a payee's words without accents, punctuation and company forms ("Endesa Energía XXI, S.L.U." -> "endesa energia xxi")
const FORMS = new Set(['sl', 'slu', 'sa', 'sau', 'scp', 'cb', 'sll', 'ltd', 'limited', 'sarl', 'sas', 'gmbh', 'bv', 'srl', 'spa', 'inc', 'llc', 'co']);
const vendorWords = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\b([a-z])\.(?=[a-z]\.)/g, '$1').replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(w => w && !FORMS.has(w));
// the same payee: the words of the shorter name begin the longer one, whole words ("Endesa" = "Endesa Energía XXI";
// "Bar Costa" is not "Bar Sa Punta", "Ferretería Can Pep" is not "Ferretería Ses Figueretes")
const sameVendor = (a, b) => {
  const x = vendorWords(a), y = vendorWords(b); if (!x.length || !y.length) return false;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.every((w, i) => w === l[i]);
};
const sameFigures = (a, b) => a.cents != null && a.cents === b.cents && !!a.date && a.date === b.date;

// Is b the invoice a, already in the records? 'same': surely (no card, Confirm refuses); 'maybe': perhaps, so he is asked
// (in the chat, and once at Confirm when nobody asked); null: another invoice.
// - both carry an invoice number: the folded numbers are equal, and the payee and total agree, or the total and date
//   ('same'); the same payee with another total ('maybe': a misread figure, or a supplier that numbers again each year);
// - one has none (opts.figures, for a document only): the same payee, the same total and the same date is only 'maybe'
//   (two bottles of butane bought the same day are two tickets), and never in two different villas. Two equal monthly bills
//   of one supplier are on different dates: never the same.
// A false 'same' refuses a real invoice (check of the photo fixes, 3 December 2026: a second ticket for another villa was
// told "already recorded"), so 'same' asks for the number and two figures that agree.
export function invoiceMatch(a, b, opts) {
  if (!a || !b) return null;
  const ka = invoiceKey(a.invoice), kb = invoiceKey(b.invoice);
  if (ka && kb) {
    if (ka !== kb) return null;
    if (sameFigures(a, b) || (sameVendor(a.vendor, b.vendor) && a.cents != null && a.cents === b.cents)) return 'same';
    return sameVendor(a.vendor, b.vendor) ? 'maybe' : null;
  }
  if (!(opts && opts.figures) || (a.house && b.house && a.house !== b.house)) return null;
  return sameVendor(a.vendor, b.vendor) && sameFigures(a, b) ? 'maybe' : null;
}
export const sameInvoice = (a, b, opts) => invoiceMatch(a, b, opts) === 'same';
// the expense of the list that is this invoice, with sure: true ('same') or false ('maybe'); a sure one first; or null
export function findInvoice(list, x, opts) {
  let maybe = null;
  for (const e of list || []) { const m = invoiceMatch(e, x, opts); if (m === 'same') return Object.assign({}, e, { sure: true }); if (m && !maybe) maybe = Object.assign({}, e, { sure: false }); }
  return maybe;
}

// (4/24, James, 5 December 2026) The base and the IVA of an expense belong to the total they make. THE rule for an
// expense in the chat (a typed correction or answer, the answer to "How much was it?" or to the app's "Is the total
// X?", a chat card's Total), so the accountant's file never shows a base and an IVA that do not make the total. Round 7
// (checks of rounds 2 to 6 kept finding message sequences where a remembered figure came back wrong): one held set of
// figures and one test, nothing remembered per total.
// HELD: his base, IVA and rate as they stand: as read, then each one he gives (his words carry it), each one the model
//     changes on a message where the total stays among those the card SHOWS (the model works out 110 + 11 at 10 % from
//     "the IVA was 10%, not 21%"; "the IVA is as printed" gives the IVA as read: round 8), a rate he states (a
//     percentage in his words: round 8), a rate the model gives that goes with the base and IVA held (IVA = base x
//     rate, to the cent) or, at the total that stays, with an IVA or a base alone. Rounds 9-10 (checks of rounds 8-9): a
//     base and an IVA as read the model gives back in place of his are never taken unasked, whatever his words: the
//     chat asks "Which base and IVA: ... as you said, or ... as on the invoice?" (assistant-core.js figuresAsk) and
//     takes the one he taps; after that question his figures stand, unless his words point back again (backSaid:
//     "everything as printed", "forget what I said"), when it asks once more. No word list tells "forget all that,
//     everything as printed" from "forget my last message, it's 121" (the typo total) or "the date is the one on the
//     invoice", so such words only ever lead to the question (round 9 took them as a pick: checks of round 9). The same
//     holds for the rate (round 17, checks of round 16): the invoice's rate the model gives in place of his on such
//     words is never his unasked; the chat asks "Which IVA rate: 10 % as you said, or 21 % as on the invoice?", or
//     "Which base and IVA?" where his base and IVA differ (assistant-core.js finalize, backAsk). A base
//     and an IVA the model fills in where the card shows none are not his (they are its arithmetic, or the invoice),
//     except, where none is held, those that make the total that stays at the rate he states in that message (checked
//     here). A new total never empties them: a typo and the right total again finds them as he left them, and a
//     figure he took back is replaced, so it never comes back.
// BESIDE A TOTAL: the held base, IVA and rate when they fit it (base + IVA = total to the cent; an IVA alone with its
//     rate: the rate of total - IVA; a base alone with its rate: base + base x rate); beside the total as read, the
//     figures as read while he has not changed them (a cent of rounding on the document is no reason to drop them);
//     otherwise none (null, never 0), the card saying why, with a rate he stated himself. Nothing is guessed: when a
//     message where the total stays leaves held figures that do not make it and the app has not asked yet, it asks "Is
//     the total X?" (assistant-core.js ivaAsk).
// (d) a rate in his own words counts as his in any message of a typed expense (the first one too), never one read off
//     a document (assistant-core.js finalize). The records (the expense form, the change cards) follow ivaCleared below.
const money = x => typeof x === 'string' ? parseMoney(x.trim()) : parseMoney(x);   // integer cents, or null
const sum = (a, b) => { const x = money(a), y = money(b); return x === null || y === null ? null : x + y; };
const euros = x => { const c = money(x); return c === null ? null : c / 100; };
const pctOf = x => x === null || x === undefined || x === '' || typeof x === 'boolean' || !Number.isFinite(Number(x)) ? null : Number(x);
// the figures of a draft, in euros (null when not known): { amount, net, vat, vat_pct }
export const figuresOf = f => ({ amount: euros(f && f.amount), net: euros(f && f.net), vat: euros(f && f.vat), vat_pct: pctOf(f && f.vat_pct) });
// does this rate go with this base and IVA: IVA = base x rate, give or take what a supplier's rounding makes (round 12,
// check A of round 11: "base 10.00 and IVA 2.12, at 21%", "1105.50 and 232.15 at 21%" are 21 %): up to 5 cents, or a
// ten-thousandth of the base on a large one (round 13: a thousandth let a split 40 € off pass on 60,500); on a base over
// 10 € rates a point apart never both fit. strict: to the cent, for a base and an IVA the model works out itself from a
// total and a rate (a correct split is never more than a cent off). A base or an IVA not known: no.
export function rateFits(net, vat, pct, strict) {
  const n = money(net), v = money(vat), p = pctOf(pct);
  return n !== null && v !== null && p !== null && Math.abs(Math.round(n * p / 100) - v) <= (strict ? 1 : Math.max(5, Math.floor(Math.abs(n) / 10000)));
}
// the rule for the records (ivaKept): total: the new total; before: the total before it (undefined for the records);
// read: the figures as read ({ amount, net, vat, vat_pct }); offered: the totals that keep them. 'same': nothing is
// decided (no total, or the same); the figures that go with this total; null: base, IVA and rate go.
const offerOf = (x, r) => x && typeof x === 'object' ? Object.assign(figuresOf(x), { offered: true }) : Object.assign(figuresOf(r), { amount: euros(x), offered: true });
export function ivaFor(total, before, read, offered) {
  const t = money(total);
  if (t === null || t === money(before)) return 'same';
  const open = money(before) === null;
  const r = read || {}, offers = open ? (offered || r.offered || []).map(x => offerOf(x, r)) : [];
  for (let i = offers.length - 1; i >= 0; i--) if (money(offers[i].amount) === t) return offers[i];
  if (t === money(r.amount) || sum(r.net, r.vat) === t) return figuresOf(r);
  return null;
}
// do a base, an IVA and a rate fit this total? Base + IVA = total to the cent; an IVA alone with its rate: the IVA is
// the rate of (total - IVA); a base alone with its rate: base + base x rate = total. Anything else: no.
export function figuresFit(total, net, vat, pct) {
  const t = money(total), n = money(net), v = money(vat), p = pctOf(pct);
  if (t === null) return false;
  if (n !== null && v !== null) return n + v === t;
  if (v !== null && p !== null) return Math.round((t - v) * p / 100) === v;
  if (n !== null && p !== null) return n + Math.round(n * p / 100) === t;
  return false;
}
// his figures held ({ net, vat, vat_pct } in euros): read.held, else the figures as read, else the figures before
export function heldOf(read, before) {
  const r = read && typeof read === 'object' && !Array.isArray(read) ? read : null;
  const h = r && r.held && typeof r.held === 'object' && !Array.isArray(r.held) ? r.held : r || before || {};
  return { net: euros(h.net), vat: euros(h.vat), vat_pct: pctOf(h.vat_pct) };
}
// the base, IVA and rate beside a total ({ net, vat, vat_pct }): held, the figures as read (read) and a rate he stated
// (rate; null: none). No total yet ("Is the total X?" is open): the held figures as they stand.
export function figuresFor(total, held, read, rate) {
  const h = held || {}, r = read || {};
  const keep = { net: euros(h.net), vat: euros(h.vat), vat_pct: pctOf(h.vat_pct) };
  if (money(total) === null || figuresFit(total, h.net, h.vat, h.vat_pct)) return keep;
  if (money(total) === money(r.amount) && money(h.net) === money(r.net) && money(h.vat) === money(r.vat)) return keep;
  return { net: null, vat: null, vat_pct: pctOf(rate) };
}
// a total set by hand on a card or a draft in euros (amount, net, vat, vat_pct), its amount being the total now:
// changed in place. before: the figures before this change; read: the figures as read with read.held (null: not known,
// and the figures before count as held: the card's own base and IVA); opts.rate: a rate he stated, now or before (a
// percent; null: none); opts.rateNow: one he states with this total. The same total again changes nothing. True when a
// base, an IVA or a rate changed.
export function totalByHand(f, before, read, opts) {
  if (!f) return false;
  const o = opts || {}, b = before || {}, nul = x => x === undefined ? null : x;
  if (money(f.amount) === null || money(f.amount) === money(b.amount)) return false;
  const was = [f.net, f.vat, f.vat_pct].map(nul), h = heldOf(read, b), now = pctOf(o.rateNow);
  if (now !== null) h.vat_pct = now;
  Object.assign(f, figuresFor(f.amount, h, read || figuresOf(b), now !== null ? now : o.rate));
  return [f.net, f.vat, f.vat_pct].some((x, i) => nul(x) !== was[i]);
}
// one message of his in the chat about the expense a draft holds. merged: the draft with the model's fields of this
// message (its base, IVA and rate set here, in place); before: the draft before it; fresh: the model's fields; read:
// the figures as read with read.held; opts.said(cents): his words carry this figure; opts.rate: a rate he stated, now
// or before; opts.rateNow: one he states in this message. Returns his figures held after this message.
export function figuresTurn(merged, before, fresh, read, opts) {
  const o = opts || {}, b = before || {}, fr = fresh || {}, said = typeof o.said === 'function' ? o.said : () => false;
  const labelled = typeof o.labelled === 'function' ? (k, c) => !!o.labelled(k, c) : () => false;
  const given = k => !(fr[k] === null || fr[k] === undefined || fr[k] === '');
  const h0 = heldOf(read, b);
  const differs = k => given(k) && (k === 'vat_pct' ? pctOf(fr[k]) !== pctOf(h0[k]) : money(fr[k]) !== money(h0[k]));
  const moved = given('amount') && money(fr.amount) !== money(b.amount);
  // a base and an IVA (rounds 9-10, checks of rounds 8-9): each one his words carry (opts.said: an amount in his words,
  // never a percentage or a day: "21%", "the 21st"); at a total that stays, the model's change of one the draft SHOWS
  // (110 + 11 worked out from "the IVA was 10%", as on live). A figure as read (the document's, or his first message's)
  // the model gives instead of his, his words not carrying it: never taken unasked; the app asks which (opts.onPick,
  // assistant-core.js figuresAsk: "Which base and IVA: base 110 € and IVA 11 € as you said, or base 100 € and IVA 21 €
  // as on the invoice?"). After that question (opts.asked) his figures stand, unless his words point back to the
  // figures as read again (opts.back, backSaid), when it asks once more. Anything else the model gives, a base or an IVA
  // it works out for a total he sets or fills in where the draft shows none, is not his (4/24).
  const r = read || {}, back = !!o.back, asked = !!o.asked;
  const shown = k => money(b[k]) !== null, asRead = k => money(r[k]) !== null && money(fr[k]) === money(r[k]);
  // (where none is held, a base and an IVA the model works out from the rate he states in this message and the total
  // that stays are taken when the code finds that they make it at that rate: "Pool SL 242", "it has IVA at 21% in it")
  const now = pctOf(o.rateNow), worked = now !== null && figuresFit(merged.amount, fr.net, fr.vat) && rateFits(fr.net, fr.vat, now, true);
  const take = [], pick = [];
  for (const k of ['net', 'vat']) {
    if (!differs(k)) continue;
    // (round 11) a figure as read goes to the question even when a number in his words equals it, unless his words put
    // it right beside a word for that figure ("IVA 21 is right", "the base was 100": opts.labelled); such a number need
    // not be that figure ("it was paid 21 days late", "el IVA era al 21", "room 21": checks of round 10)
    if (asRead(k)) { if (labelled(k, money(fr[k]))) take.push(k); else if (!asked || back || said(money(fr[k]))) pick.push(k); }
    else if (said(money(fr[k]))) take.push(k);
    else if (!moved && (shown(k) || (h0[k] === null && worked))) take.push(k);
  }
  // the rate: one he states; else the model's when it goes with the base and IVA held, or, on a message where the total
  // stays, with an IVA alone or a base alone and that total (IVA 11 at 10 % of 110 makes 121: check B of round 7, Z4b);
  // beside a new base or IVA that it does not go with, the rate the draft showed stays on a message where the total
  // stays (as on live), else none
  const was = pctOf(o.rate);
  const settle = keys => {
    const h = Object.assign({}, h0); let figs = false;
    for (const k of keys) { h[k] = euros(fr[k]); figs = true; }
    const one = (h.net === null) !== (h.vat === null);
    if (now !== null) h.vat_pct = now;
    else if (differs('vat_pct') && (rateFits(h.net, h.vat, fr.vat_pct) || (!moved && one && figuresFit(merged.amount, h.net, h.vat, fr.vat_pct)))) h.vat_pct = pctOf(fr.vat_pct);
    // his base and IVA back to those as read ("everything as printed"): the rate as read comes back with them
    else if (figs && money(h.net) === money(r.net) && money(h.vat) === money(r.vat) && rateFits(h.net, h.vat, r.vat_pct)) h.vat_pct = pctOf(r.vat_pct);
    else if (figs && !rateFits(h.net, h.vat, h.vat_pct)) h.vat_pct = moved ? null : pctOf(b.vat_pct);
    // a rate he stated before gives way to the one his figures took in this message (assistant-core.js finalize keeps it)
    // (round 18) only to a rate his own base or IVA of this message took (figs), never one the model only adds to the
    // figures held (the invoice's, read without a rate: "paid by card" with 21 filled in replaced his 10 %)
    const rate = now !== null ? now : was !== null && figs && h.vat_pct !== null && h.vat_pct !== h0.vat_pct ? h.vat_pct : was;
    return { h, out: figuresFor(merged.amount, h, read || figuresOf(b), rate), rate };
  };
  const mine = settle(take);
  // (round 11) a rate he states in this message that his base and IVA do not go with and the figures as read do ("no,
  // the IVA was 21% after all" after his 110 + 11 at 10 %, the invoice 100 + 21): the same question, never his figures
  // kept beside a rate they contradict (check A of round 10); his choice keeps the rate that goes with them
  // (round 12) not with a new total that neither choice makes ("no, it was 242 with IVA at 21%": checks of round 11):
  // both are left empty there, and the rate he gives with it stands
  // (round 13, checks of round 12) nor at a total that stays that neither choice makes ("no, it was 242", then "the IVA
  // is at 21%"): asked only where a choice makes the total of this message, never where both cards stay empty. A rate he
  // stated before (o.rate) that the base and IVA on the card do not go with (left empty, or his held 110 + 11 shown while
  // "Is the total 121?" was open) asks it when his message moves the total to one a choice makes ("sorry, it was 121
  // after all", "no, 121": his 110 + 11 at 10 %, or the invoice's 100 + 21 at 21 %), never his figures written beside a
  // rate they contradict, nor his rate dropped without a word
  let alt = null;
  const makes = h => figuresFit(merged.amount, h.net, h.vat, h.vat_pct);
  const either = h => makes(h) || makes(mine.h);
  const rs = now !== null ? now : was !== null && moved && !rateFits(b.net, b.vat, was) ? was : null;
  if (!pick.length && rs !== null && money(r.net) !== null && money(r.vat) !== null && rateFits(r.net, r.vat, rs) && !rateFits(mine.h.net, mine.h.vat, rs) && (money(mine.h.net) !== money(r.net) || money(mine.h.vat) !== money(r.vat)) && either({ net: euros(r.net), vat: euros(r.vat), vat_pct: rs })) {
    const h = Object.assign({}, mine.h, { net: euros(r.net), vat: euros(r.vat), vat_pct: rs });
    alt = { h, out: figuresFor(merged.amount, h, read || figuresOf(b), rs) };
    const fit = rateFits(mine.h.net, mine.h.vat, h0.vat_pct) ? h0.vat_pct : null;
    mine.h.vat_pct = fit; mine.out = figuresFor(merged.amount, mine.h, read || figuresOf(b), fit);
  }
  // the question, only when the answer changes what the card shows (a base and IVA as read that do not fit the total
  // either way are no question): { mine, read } his figures held either way, shown: the figures each button names (round
  // 10: the held ones, so "the IVA is as printed" asks "IVA 11 € as you said, or IVA 21 € as on the invoice?", never
  // "none"; the card then shows them beside the total, or asks "Is the total X?" when they do not make it)
  if (pick.length) alt = settle(take.concat(pick));
  // A rate he states that only the other choice goes with is asked whatever the total: at a total neither makes ("Is
  // the total X?" open on a typo, ivaStood; "IVA del 21" at 131) both cards are empty, and his rate would be lost, or
  // kept beside figures it contradicts; his own figures then carry only a rate they go with
  const rateAlt = !!alt && rs !== null && rateFits(alt.h.net, alt.h.vat, rs) && !rateFits(mine.h.net, mine.h.vat, rs) && either(alt.h);
  if (rateAlt && pick.length && !rateFits(mine.h.net, mine.h.vat, mine.h.vat_pct)) {
    const fit = rateFits(mine.h.net, mine.h.vat, h0.vat_pct) ? h0.vat_pct : null;
    mine.h.vat_pct = fit; mine.out = figuresFor(merged.amount, mine.h, read || figuresOf(b), fit);
  }
  const asks = !!alt && ['net', 'vat'].some(k => rateAlt ? money(alt.h[k]) !== money(mine.h[k]) : money(alt.out[k]) !== money(mine.out[k]));
  if (asks && typeof o.onPick === 'function') o.onPick({ mine: mine.h, read: alt.h, shown: { mine: mine.h, read: alt.h } });
  // (round 13) a rate he states that his base and IVA do not go with, at a total neither choice makes and nothing asked:
  // shown beside the empty base and IVA (the card) and kept as his (rate_said), never held beside his figures; they keep
  // the rate that goes with them, for the question when a total they make comes back
  if (!asks && now !== null && money(mine.h.net) !== null && money(mine.h.vat) !== null && !rateFits(mine.h.net, mine.h.vat, now) && !makes(mine.h)) mine.h.vat_pct = rateFits(mine.h.net, mine.h.vat, h0.vat_pct) ? h0.vat_pct : null;
  // (round 14) ...and when a total they make comes back with no question (no choice goes with his rate), his rate is on
  // the card beside them, as on live: never the rate they carry put in its place without a word
  if (!asks && now === null) rateKept(mine.out, mine.rate, r, mine.h);
  Object.assign(merged, mine.out);
  return mine.h;
}
// (round 14, check A of round 13) a rate he stated before (rate, a percent) beside a base and an IVA it does not go
// with, at a total they make and nothing asked: his rate on the card (out, changed in place), never dropped or replaced
// by the rate the figures carry without a word ("the total was 110, IVA at 10%", then "no, 121 after all": the invoice's
// 100 + 21 with his 10 %, as on live). Never where a choice goes with his rate (read: the figures as read, other than
// those held, held): that is the question's ("Which base and IVA?", figuresTurn, rateBack), and while it is open or
// after he answers it, the figures held keep the rate that goes with them, never his rate beside figures it contradicts.
export function rateKept(out, rate, read, held) {
  const p = pctOf(rate), r = read || {}, h = held || {};
  if (!out || p === null || money(out.net) === null || money(out.vat) === null || rateFits(out.net, out.vat, p)) return out;
  if (money(r.net) !== null && money(r.vat) !== null && rateFits(r.net, r.vat, p) && (money(r.net) !== money(h.net) || money(r.vat) !== money(h.vat))) return out;
  out.vat_pct = p;
  return out;
}
// (round 14, check B of round 13) a total he gives by tapping it or typing it alone ("Is the total 121?": 121), with a
// rate he stated before (rate) that the base and IVA on the card (before) do not go with: the same question as when he
// says it in a sentence ("no, 121": figuresTurn), "Which base and IVA?", where the figures as read go with his rate and
// his held ones do not, and either makes the new total. { mine, read } (his figures held either way, each with the rate
// that goes with them), or null.
export function rateBack(total, before, read, rate) {
  const b = before || {}, r = read || {}, p = pctOf(rate), h = heldOf(read, b);
  if (p === null || money(total) === null || money(total) === money(b.amount) || rateFits(b.net, b.vat, p)) return null;
  if (money(r.net) === null || money(r.vat) === null || !rateFits(r.net, r.vat, p) || rateFits(h.net, h.vat, p)) return null;
  if (money(h.net) === money(r.net) && money(h.vat) === money(r.vat)) return null;
  const mine = Object.assign({}, h, { vat_pct: rateFits(h.net, h.vat, h.vat_pct) ? h.vat_pct : null }), alt = { net: euros(r.net), vat: euros(r.vat), vat_pct: p };
  return figuresFit(total, alt.net, alt.vat) || figuresFit(total, mine.net, mine.vat, mine.vat_pct) ? { mine, read: alt } : null;
}
// the same rule for the records, in integer cents (true: base and IVA stay). read: the total as read (null: none), or
// a list of totals that keep them; base, iva: the base and IVA as read. No total (a typo): nothing is decided.
export function ivaKept(read, total, base, iva) {
  const e = x => typeof x === 'number' && Number.isFinite(x) ? x / 100 : null;
  return ivaFor(e(total), undefined, { amount: null, net: e(base), vat: e(iva) }, (Array.isArray(read) ? read : [read]).map(e)) !== null;
}
// a row of expenses (gross_cents, net_cents, vat_cents, vat_bps) whose total becomes newGross: the records keep no other
// figures as read than the row's own. The columns to write beside it, each null ({} when nothing goes; only the
// columns that hold something). keepRate: a rate he gives with the new total stays.
export function ivaCleared(row, newGross, keepRate) {
  const r = row || {}, num = x => x === null || x === undefined || x === '' ? null : Number(x);
  if (ivaKept(num(r.gross_cents), num(newGross), num(r.net_cents), num(r.vat_cents))) return {};
  const out = {}; for (const k of keepRate ? ['net_cents', 'vat_cents'] : ['net_cents', 'vat_cents', 'vat_bps']) if (r[k] !== null && r[k] !== undefined) out[k] = null;
  return out;
}
// what ivaCleared empties, named for the screen: 'base_iva', 'base', 'iva', 'rate' (a row with a rate alone), or null
export function clearedWhat(cleared) {
  const c = cleared || {}, n = 'net_cents' in c, v = 'vat_cents' in c;
  return n && v ? 'base_iva' : n ? 'base' : v ? 'iva' : 'vat_bps' in c ? 'rate' : null;
}
// Does his message state this IVA rate ("IVA at 10%", "21 % IVA", "IVA al 10 por ciento", "TVA à 20 %")? A percentage
// is a rate only beside a word for the tax (IVA, VAT, TVA, MwSt, BTW, IGIC, impuesto...): "a 10% discount" is not one.
// Each word for the tax takes the percentage nearest to it, three words away at most. "100%" is 100. A figure after
// "IVA" alone may be the IVA in euros: not a rate ("IVA at 10", "IVA al 10", "IVA del 10", "TVA à 10" are one; "IVA de
// 21" may be euros). A rate the model copied from the card is not his.
const TAX = /^(iva|vat|tva|btw|mwst|igic|ust|impuestos?|mehrwertsteuer|umsatzsteuer)$/;
export function rateSaid(text, pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return false;
  const toks = String(text == null ? '' : text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/\d+(?:[.,]\d+)?|%|€|[a-z]+/g) || [];
  const pcts = [];
  toks.forEach((w, i) => {
    if (!/^\d/.test(w)) return;
    const v = Number(w.replace(',', '.')), n1 = toks[i + 1] || '', n2 = toks[i + 2] || '';
    const end = n1 === '%' || /^(percent|prozent|procent|porciento|pourcent)$/.test(n1) ? i + 1 : /^(per|por|pour)$/.test(n1) && /^(cent|ciento)$/.test(n2) ? i + 2 : null;
    if (end !== null) pcts.push({ at: i, end, v });
    else if (TAX.test(toks[i - 2] || '') && /^(at|al|del|a|au|zu)$/.test(toks[i - 1] || '') && !/^(€|eur|euros?)$/.test(n1)) pcts.push({ at: i, end: i, v });
  });
  const rates = [];
  toks.forEach((w, i) => {
    if (!TAX.test(w)) return;
    let best = null, gap = 4;
    for (const p of pcts) { const d = p.at > i ? p.at - i - 1 : i - p.end - 1; if (d >= 0 && (d < gap || (d === gap && p.at > i))) { gap = d; best = p; } }
    if (best && best.v <= 100) rates.push(best.v);
  });
  return rates.some(v => Math.abs(v - pct) < 0.001);
}
// Does his message give this percentage ("21%", "21 percent", "21 por ciento", "21 pour cent") other than as a discount,
// a tip, a commission, a deposit, a surcharge or interest? In a later message about an expense's figures the model reads
// it as the rate ("sorry, the rate is 21% after all", "no, 21%": check B of round 7, Z1 Z7 Z10): his, like a figure his
// words carry. Not for a first message or a document (rateSaid, with a word for the tax, is).
const NOT_TAX = /^(discount|descuento|dto|remise|rabais|rabatt|korting|off|tip|propina|pourboire|trinkgeld|fooi|commission|comision|commissie|provision|provisie|agency|agencies|agencia|agencias|agence|agences|agentur|makler|makelaar|broker|deposit|deposito|fianza|anticipo|acompte|senal|surcharge|recargo|interest|interes|interet|zinsen|rente|irpf|retention|retencion|retenue|einbehalt|inhouding|upfront|advance|adelantado|avance|vorkasse|voorschot|fee|fees|honorarios|frais|gebuhr|service|servicio|charge|cargo|extra|more|less|mas|menos|plus|moins|mehr|weniger|meer|minder|expensive|cheaper|caro|barato|paid|pagado|pague|pagamos|paye|bezahlt|betaald|urgency|urgencia|urgence)$/;
export function pctSaid(text, pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return false;
  const toks = String(text == null ? '' : text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/\d+(?:[.,]\d+)?|%|€|[a-z]+/g) || [];
  return toks.some((w, i) => {
    if (!/^\d/.test(w) || Math.abs(Number(w.replace(',', '.')) - pct) >= 0.001) return false;
    const n1 = toks[i + 1] || '', n2 = toks[i + 2] || '';
    const end = n1 === '%' || /^(percent|prozent|procent|porciento|pourcent)$/.test(n1) ? i + 1 : /^(per|por|pour)$/.test(n1) && /^(cent|ciento)$/.test(n2) ? i + 2 : null;
    if (end === null) return false;
    for (let j = Math.max(0, i - 3); j <= Math.min(toks.length - 1, end + 3); j++) if (NOT_TAX.test(toks[j])) return false;
    return true;
  });
}
// Might his words point back to the figures as first read ("as printed", "forget what I said", "el IVA es el de la
// factura", "the original figures", "as on the invoice")? Round 10: this only ever leads to the question "Which base
// and IVA?" (figuresTurn opts.back: asked again after he answered it), never to taking the figures as read, so it is
// broad on purpose: "forget my last message, it's 121" (the typo total) and "the date is the one on the invoice" cannot
// be told from "everything as printed" by words (checks of round 9), and an extra question is never a wrong figure.
// the words that point to the document, and those that drop what he said
const BACK_POINT = ['printed', 'print', 'imprim\\w*', 'impres[oa]s?', 'gedruckt\\w*', 'gedrukt\\w*', 'as read', 'original\\w*', 'origine', 'ursprunglich\\w*', 'oorspronkelijk\\w*',
  '(?:as|like) (?:it is |it was |written |shown |stated )?on the (?:invoice|receipt|bill|ticket|paper)', '(?:invoice|receipt|bill|ticket) (?:said|says|shows|showed)', '(?:on|in) the (?:invoice|receipt|bill|ticket)',
  '(?:according to|as per|per) the (?:invoice|receipt|bill|ticket)', '(?:de|en|segun) la factura', '(?:pone|dice) (?:la|el) (?:factura|ticket|recibo)',
  '(?:de|sur|selon) la facture', 'd apres la facture', '(?:auf|laut) (?:der )?rechnung', '(?:op|volgens) de (?:factuur|bon)'];
const BACK_DROP = ['forget', 'forgot', 'ignore', 'disregard', 'scratch that', 'scrap that', 'scrap it', 'strike that', 'cancel that', 'cancel what i said', 'cancel what i wrote', 'never mind', 'olvid\\w*', 'ignora\\w*', 'oubli\\w*', 'ignorez', 'laisse tomber', 'vergiss\\w*', 'vergessen', 'ignorier\\w*', 'vergeet', 'negeer\\w*', 'laat maar'];
const BACK = new RegExp('\\b(?:' + BACK_POINT.concat(BACK_DROP).join('|') + ')\\b');
const backText = text => String(text == null ? '' : text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9%]+/g, ' ');
export const backSaid = text => BACK.test(backText(text));
