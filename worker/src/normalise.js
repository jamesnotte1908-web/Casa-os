// Casa OS Worker (legacy /ai/intake): tidy what the model returned before the core looks at it.
// Pure functions, no network, so the tests can import them.
import { parseMoney } from '../../site/assistant-core.js';

// amounts in euros
export const MONEY_FIELDS = ['rent', 'deposit', 'amount', 'net', 'vat', 'price', 'cost', 'extra_cost', 'extra_price'];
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
export function normalise(p) {
  p = p && typeof p === 'object' ? p : {};
  p.kind = typeof p.kind === 'string' ? p.kind : 'unclear';
  p.reply = typeof p.reply === 'string' ? p.reply : '';
  p.summary = typeof p.summary === 'string' ? p.summary : p.reply;
  p.done = p.done === true || p.done === 'true';
  p.confidence = typeof p.confidence === 'number' ? p.confidence : parseFloat(p.confidence) || 0.5;
  p.fields = p.fields && typeof p.fields === 'object' ? p.fields : {};
  for (const k of Object.keys(p.fields)) { const v = p.fields[k]; if (v === '' || v === 'null' || v === 'YYYY-MM-DD' || v === 'HH:MM' || (typeof v === 'string' && /^(number|one of|cash\||enquiry\||yes\||this_month\|)/.test(v))) p.fields[k] = null; }
  // Fix 20: amounts go through the ONE money parser ("350.50" is 350.50, "1.234,56" is 1234.56). The old line stripped every dot.
  for (const k of MONEY_FIELDS) if (typeof p.fields[k] === 'string') p.fields[k] = parseMoney(p.fields[k]);
  for (const k of NUMBER_FIELDS) if (typeof p.fields[k] === 'string') { const n = Number(p.fields[k].replace('%', '').replace(',', '.').trim()); p.fields[k] = Number.isFinite(n) ? n : null; }
  if (typeof p.fields.friend === 'string') p.fields.friend = p.fields.friend === 'true';
  for (const k of ['time', 'start_time', 'end_time', 'check_in_time', 'check_out_time']) if (typeof p.fields[k] === 'string') { const m = p.fields[k].match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?/i); if (m) { let h = Number(m[1]); if (m[3] && /pm/i.test(m[3]) && h < 12) h += 12; if (m[3] && /am/i.test(m[3]) && h === 12) h = 0; p.fields[k] = String(h).padStart(2, '0') + ':' + (m[2] || '00'); } }
  if (!p.question || typeof p.question !== 'object' || !p.question.text) p.question = null;
  else p.question = { text: String(p.question.text), field: String(p.question.field || ''), options: Array.isArray(p.question.options) ? p.question.options.slice(0, 3).map(String) : [] };
  p.field_sources = Array.isArray(p.field_sources) ? p.field_sources.filter(x => x && x.field && x.source) : [];
  p.unresolved = Array.isArray(p.unresolved) ? p.unresolved.map(String) : [];
  return p;
}
