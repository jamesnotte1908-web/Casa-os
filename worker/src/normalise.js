// Casa OS Worker (legacy /ai/intake): tidy what the model returned before the core looks at it.
// Pure functions, no network, so the tests can import them.
import { parseMoney, parseDate } from '../../site/assistant-core.js';
import { isDate, madridToday } from '../../site/assistant/dates.js';

// amounts in euros. 'kept' (of a security deposit) too: sent as the text "2,000" it reached the card as text, the card
// showed nothing and Confirm wrote nothing kept; "2.000" became 2 euros (review, 3 December 2026).
export const MONEY_FIELDS = ['rent', 'deposit', 'amount', 'kept', 'net', 'vat', 'price', 'cost', 'extra_cost', 'extra_price'];
// plain numbers that are not money
export const NUMBER_FIELDS = ['commission_pct', 'vat_pct', 'guest_count', 'nights'];

export function stripFences(t) { return String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim(); }
export function parseLoose(text) {
  const s = stripFences(text);
  try { return JSON.parse(s); } catch (e) {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {} }
  let fixed = s.slice(a >= 0 ? a : 0).replace(/,\s*$/, '');
  const opens = (fixed.match(/[{[]/g) || []).length, closes = (fixed.match(/[}\]]/g) || []).length;
  if (opens > closes) {
    const stack = []; let inStr = false, esc = false;
    for (const ch of fixed) { if (esc) { esc = false; continue; } if (ch === '\\') { esc = true; continue; } if (ch === '"') { inStr = !inStr; continue; } if (inStr) continue; if (ch === '{' || ch === '[') stack.push(ch); else if (ch === '}' || ch === ']') stack.pop(); }
    if (inStr) fixed += '"';
    while (stack.length) fixed += stack.pop() === '{' ? '}' : ']';
    try { return JSON.parse(fixed); } catch (e) {}
  }
  return null;
}

// Dates the model copies from a document as printed ("03/12/2026", "28.11.2026", "Friday 27/11/2026", "2026-12-3",
// "2026-12-03T00:00:00Z") are read here, day first, the European way, with the same parseDate as his typed answers.
// A date that is no day ("12/25/2026", "3l/11/2026", "31/06/2027") is never kept as text: it is nulled and listed in
// __unreadable, and the core asks for it (review, 3 December 2026: "03/12/2026" reached the card and the database as text).
export const DATE_FIELDS = { arrival: 'future', departure: 'future', due: 'future', date: 'near' };
const WEEKDAYS_RE = /\b(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day)?\b\.?|\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b/gi;
const NO_DATE_RE = /^(?:no date|none|n\/?a|unknown|not stated|sans date|aucune|sin fecha|ninguna|-+)$/i;
// -> 'YYYY-MM-DD', null (nothing given), or undefined (given, but no day)
export function tidyDate(v, today, mode) {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') return undefined;
  let s = v.trim(); if (!s || NO_DATE_RE.test(s)) return null;
  const ymd = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/) || s.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (ymd) { const d = ymd[1] + '-' + ymd[2].padStart(2, '0') + '-' + ymd[3].padStart(2, '0'); return isDate(d) ? d : undefined; }
  if (/\d/.test(s)) s = s.replace(WEEKDAYS_RE, ' ').replace(/^[\s,.-]+|[\s,.]+$/g, '').replace(/\s+/g, ' ');
  const mf = s.match(/^([A-Za-zÀ-ÿ]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);   // "December 3, 2026"
  if (mf) s = mf[2] + ' ' + mf[1] + ' ' + mf[3];
  return parseDate(s, today, mode) || undefined;
}
const TIME_FIELDS = ['time', 'start_time', 'end_time', 'check_in_time', 'check_out_time'];
const isPlaceholder = v => v === '' || v === 'null' || v === 'YYYY-MM-DD' || v === 'HH:MM' || (typeof v === 'string' && /^(number|one of|cash\||enquiry\||yes\||this_month\|)/.test(v));
// One record's fields, tidied in place. The main record and every extra record go through this same function.
// Returns the date fields that could not be read.
export function tidyFields(f, today) {
  const unreadable = [];
  for (const k of Object.keys(f)) if (isPlaceholder(f[k])) f[k] = null;
  // Fix 20: amounts go through the ONE money parser ("350.50" is 350.50, "1.234,56" is 1234.56). The old line stripped every dot.
  for (const k of MONEY_FIELDS) if (typeof f[k] === 'string') f[k] = parseMoney(f[k]);
  for (const k of NUMBER_FIELDS) if (typeof f[k] === 'string') { const n = Number(f[k].replace('%', '').replace(',', '.').trim()); f[k] = Number.isFinite(n) ? n : null; }
  if (typeof f.friend === 'string') f.friend = f.friend === 'true';
  for (const k of TIME_FIELDS) if (typeof f[k] === 'string') { const m = f[k].match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?/i); if (m) { let h = Number(m[1]); if (m[3] && /pm/i.test(m[3]) && h < 12) h += 12; if (m[3] && /am/i.test(m[3]) && h === 12) h = 0; f[k] = String(h).padStart(2, '0') + ':' + (m[2] || '00'); } }
  for (const k of Object.keys(DATE_FIELDS)) if (k in f) { const d = tidyDate(f[k], today, DATE_FIELDS[k]); if (d === undefined) unreadable.push({ field: k, value: String(f[k]).slice(0, 60) }); f[k] = d === undefined ? null : d; }
  return unreadable;
}
// opts.today: the Worker's "today" (Europe/Madrid); without it, today in Madrid
export function normalise(p, opts) {
  p = p && typeof p === 'object' ? p : {};
  const today = (opts && opts.today) || madridToday();
  p.kind = typeof p.kind === 'string' ? p.kind : 'unclear';
  p.reply = typeof p.reply === 'string' ? p.reply : '';
  p.summary = typeof p.summary === 'string' ? p.summary : p.reply;
  p.done = p.done === true || p.done === 'true';
  p.confidence = typeof p.confidence === 'number' ? p.confidence : parseFloat(p.confidence) || 0.5;
  p.fields = p.fields && typeof p.fields === 'object' ? p.fields : {};
  const bad = tidyFields(p.fields, today); if (bad.length) p.__unreadable = bad;
  // The other records read from the same message or document get the same tidying. Only the main record was tidied: an
  // extra payment kept "28/11/2026" and an extra expense "21%" (review, 3 December 2026).
  if (Array.isArray(p.extra_proposals)) for (const x of p.extra_proposals) if (x && x.fields && typeof x.fields === 'object') { const b2 = tidyFields(x.fields, today); if (b2.length) x.__unreadable = b2; }
  if (!p.question || typeof p.question !== 'object' || !p.question.text) p.question = null;
  else p.question = { text: String(p.question.text), field: String(p.question.field || ''), options: Array.isArray(p.question.options) ? p.question.options.slice(0, 3).map(String) : [] };
  p.field_sources = Array.isArray(p.field_sources) ? p.field_sources.filter(x => x && x.field && x.source) : [];
  p.unresolved = Array.isArray(p.unresolved) ? p.unresolved.map(String) : [];
  return p;
}
