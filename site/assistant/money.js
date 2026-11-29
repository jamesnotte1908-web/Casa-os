// Casa OS: the ONE place where money text becomes integer cents.
// Used by the forms (through lib.js), the Worker and the tests. No imports, no DOM, no network.
// Money is integer cents everywhere. Nothing here uses floating point for the cents themselves.

// digits + optional fraction (as strings) -> integer cents, rounding half up on the third decimal
function toCents(intPart, fracPart) {
  const frac = (fracPart || '').padEnd(3, '0');
  let cents = Number(intPart || '0') * 100 + Number(frac.slice(0, 2));
  if (Number(frac[2]) >= 5) cents += 1;
  return Number.isSafeInteger(cents) ? cents : null;
}

// Anything a person types or an invoice shows -> integer cents, or null when it is not an amount.
// "350.50" 35050 · "350,50" 35050 · "1.234,56" 123456 · "1,234.56" 123456 · "6.500" 650000 · "8,000" 800000
// "8k" 800000 · "12,5k" 1250000 · "€ 2 000" 200000 · 350.5 (number) 35050
export function parseMoney(input) {
  if (input === null || input === undefined || input === '') return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    const neg = input < 0; const [i, f] = Math.abs(input).toFixed(3).split('.');
    const c = toCents(i, f); return c === null ? null : (neg ? -c : c);
  }
  let s = String(input).trim().toLowerCase().replace(/[€$£\s  ']/g, '').replace(/eur(?:os?)?|euros?/g, '');
  let neg = false;
  if (/^[-−]/.test(s)) { neg = true; s = s.slice(1); }
  let thousand = false;
  if (/k$/.test(s)) { thousand = true; s = s.slice(0, -1); }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
  let intPart, fracPart = '';
  if (dots && commas) {
    // the separator that comes last is the decimal one; the other groups thousands
    const dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    const grp = dec === ',' ? '.' : ',';
    if ((dec === ',' ? commas : dots) !== 1) return null;
    const [a, b] = s.split(dec);
    intPart = a.split(grp).join(''); fracPart = b;
  } else if (dots || commas) {
    const sep = dots ? '.' : ',';
    const parts = s.split(sep);
    // "1.234" "1,234,567": groups of three after a 1-3 digit head are thousands; one other separator is a decimal point
    if (parts.length >= 2 && /^\d{1,3}$/.test(parts[0]) && parts.slice(1).every(p => /^\d{3}$/.test(p)) && !thousand) { intPart = parts.join(''); }
    else if (parts.length === 2) { intPart = parts[0]; fracPart = parts[1]; }
    else return null;
  } else intPart = s;
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracPart) || (intPart === '' && fracPart === '')) return null;
  let cents;
  if (thousand) {
    // "12,5k": shift the decimal point three places
    const f = fracPart.padEnd(3, '0');
    cents = toCents((intPart || '0') + f.slice(0, 3), f.slice(3));
  } else cents = toCents(intPart, fracPart);
  if (cents === null) return null;
  return neg ? -cents : cents;
}

// The strict format the assistant's tools use for money values: a plain decimal with a dot, at most two decimals.
// "1500.50" -> 150050 · "1500" -> 150000 · anything else -> null (the Worker then tells the model the format).
export function parseToolMoney(value) {
  const s = String(value === null || value === undefined ? '' : value).trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [i, f] = s.split('.');
  return toCents(i, f || '');
}

// Cents -> the unambiguous text used inside tool results and prompts: "1500.50 EUR".
export function toolMoney(cents) {
  if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) return 'not set';
  const n = Math.round(Number(cents)); const a = Math.abs(n);
  return (n < 0 ? '-' : '') + Math.floor(a / 100) + '.' + String(a % 100).padStart(2, '0') + ' EUR';
}

// Every amount (in cents) that a piece of free text could reasonably mean. Used by the Worker to check that an
// amount in a proposal or a reply was really said by the owner or returned by the database, never invented.
// "paid 2,000 by transfer" -> {200000} · "6.500 euros" -> {650000} · "350.50" -> {35050} · "8k" -> {800000}
// "2 mil" / "2 thousand" / "2 mille" -> {200000, 200}
export function moneyCandidates(text) {
  const out = new Set();
  const s = String(text === null || text === undefined ? '' : text);
  // a number is either space-grouped thousands ("1 234,56") or digits with dots and commas between digits ("6.500", "1,234.56")
  const re = /(\d{1,3}(?:[   ]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d+)*)\s*(k\b|thousand\b|grand\b|mil\b|mille\b)?/gi;
  let m;
  while ((m = re.exec(s))) {
    const tok = m[1].replace(/[   ]/g, '');
    const base = parseMoney(tok);
    if (base === null) continue;
    out.add(base);
    if (m[2]) { const k = parseMoney(tok + 'k'); if (k !== null) out.add(k); }
  }
  return out;
}

export const applyBps = (cents, bps) => Math.round((cents * bps) / 10000);
