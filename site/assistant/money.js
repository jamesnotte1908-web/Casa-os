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
  const re = /(\d{1,3}(?:[   ]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d+)*)\s*(k\b|thousand\b|grand\b|mil\b|mille\b|millions?\b|mill[oó]n\b|millones\b|mio\b)?/gi;
  let m;
  while ((m = re.exec(s))) {
    const tok = m[1].replace(/[   ]/g, '');
    const base = parseMoney(tok);
    if (base === null) continue;
    out.add(base);
    if (m[2] && /^mi(ll[io]|o)/i.test(m[2]) && !/^(mil|mille)$/i.test(m[2])) { if (base * 1000000 <= 99999999999) out.add(base * 1000000); }   // "1.4 million" -> 1,400,000.00
    else if (m[2]) { const k = parseMoney(tok + 'k'); if (k !== null) out.add(k); }
  }
  for (const euros of wordAmounts(s)) if (euros <= 9999999) out.add(euros * 100);   // "three hundred and twenty" -> {32000}
  return out;
}

// ---- amounts written in words ----
// "three hundred and twenty euros", "dos mil quinientos", "quatre-vingt-quinze": whole euros, English, Spanish, French.
// Voice arrives with figures (the transcription is told so), but a typed or pasted message may spell an amount out, and
// the check "was this amount really said by the owner?" must then find it. Deliberately strict: "two fifty" is not 250.
const W_SMALL = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  un: 1, uno: 1, una: 1, une: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veintiuno: 21, veintiun: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
  deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16 };
const W_TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
  vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, septante: 70, huitante: 80, octante: 80, nonante: 90 };
const W_HUNDREDS = { cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600,
  setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900 };
const W_HUNDRED = new Set(['hundred', 'cent', 'cents']), W_THOUSAND = new Set(['thousand', 'mil', 'mille', 'grand']), W_JOIN = new Set(['and', 'y', 'et']);
const W_ALONE = new Set(['one', 'un', 'une', 'uno', 'una', 'once']);   // on their own these are "a", "one of them", "once": not an amount
const isNumberWord = w => W_SMALL[w] !== undefined || W_TENS[w] !== undefined || W_HUNDREDS[w] !== undefined || W_HUNDRED.has(w) || W_THOUSAND.has(w);
// Every whole number of euros spelled out in the text, as integers.
export function wordAmounts(text) {
  const toks = String(text === null || text === undefined ? '' : text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const out = [];
  let total = 0, hundreds = 0, sub = 0, kind = null, thousandDone = false, words = [];   // kind of the part under 100: unit | teen | tens | full
  const flush = () => { const v = total + hundreds + sub; if (v > 0 && !(words.length === 1 && W_ALONE.has(words[0]))) out.push(v); total = 0; hundreds = 0; sub = 0; kind = null; thousandDone = false; words = []; };
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i], next = toks[i + 1];
    const take = () => { words.push(w); };
    if (W_JOIN.has(w)) { if (!(words.length && next && isNumberWord(next))) flush(); continue; }
    if (w === 'a' && next && (W_HUNDRED.has(next) || (W_THOUSAND.has(next) && next !== 'grand')) && !words.length) { sub = 1; kind = 'unit'; words.push(w); continue; }
    if (W_SMALL[w] !== undefined) {
      const v = W_SMALL[w];
      if (kind === 'tens' && v < 10) { sub += v; kind = 'full'; take(); }
      else if (kind === 'tens' && (sub === 60 || sub === 80) && v >= 10 && v < 20) { sub += v; kind = v === 10 ? 'teen' : 'full'; take(); }   // soixante-dix, quatre-vingt-quinze
      else if (kind === 'teen' && sub % 20 === 10 && v >= 7 && v <= 9 && words[words.length - 1] === 'dix') { sub += v; kind = 'full'; take(); }   // dix-sept, soixante-dix-huit
      else { if (kind !== null) flush(); sub = v; kind = v < 10 ? 'unit' : v < 20 ? 'teen' : 'full'; take(); }
    } else if (W_TENS[w] !== undefined) {
      if ((w === 'vingt' || w === 'vingts') && kind === 'unit' && sub === 4) { sub = 80; kind = 'tens'; take(); }           // quatre-vingt
      else { if (kind !== null) flush(); sub = W_TENS[w]; kind = 'tens'; take(); }
    } else if (W_HUNDRED.has(w)) {
      if (hundreds || !(kind === null || kind === 'unit')) flush();
      hundreds = (kind === 'unit' ? sub : 1) * 100; sub = 0; kind = null; take();
    } else if (W_HUNDREDS[w] !== undefined) {
      if (hundreds || kind !== null) flush();
      hundreds = W_HUNDREDS[w]; take();
    } else if (W_THOUSAND.has(w)) {
      if (thousandDone) flush();
      if (!words.length && (w === 'grand' || /^\d/.test(toks[i - 1] || ''))) continue;                                             // "2 mil" is read with its figure, not as a thousand of its own                                                                           // "a grand piano" is not money; "two grand" is
      total += ((hundreds + sub) || 1) * 1000; hundreds = 0; sub = 0; kind = null; thousandDone = true; take();
    } else flush();
  }
  flush();
  return out;
}

export const applyBps = (cents, bps) => Math.round((cents * bps) / 10000);
