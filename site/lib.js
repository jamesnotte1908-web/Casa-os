// Money, dates, categories, CSV. No network here.
export const CATS = {
  garden: { l: 'Garden', c: '#6F7A48' }, pool: { l: 'Pool', c: '#2F7D8C' }, gas: { l: 'Gas', c: '#A0703A' },
  electricity: { l: 'Electricity', c: '#B8902C' }, water: { l: 'Water', c: '#4E7FA8' }, internet_tv: { l: 'Internet & TV', c: '#6B6BA8' },
  cleaning: { l: 'Cleaning', c: '#8A8F97' }, laundry_linen: { l: 'Laundry & linen', c: '#7E93A8' }, maintenance_repairs: { l: 'Maintenance & repairs', c: '#8C5A3C' },
  appliances: { l: 'Appliances', c: '#6E7A85' }, pest_control: { l: 'Pest control', c: '#7C8A5F' }, security_alarm: { l: 'Security & alarm', c: '#4A5A6B' },
  staff_wages: { l: 'Staff wages', c: '#4E6E5D' }, staff_social_security: { l: 'Social security', c: '#5C6E68' }, chef_catering: { l: 'Chef & catering', c: '#9E4A63' },
  concierge_services: { l: 'Concierge', c: '#8A6BA8' }, transport_fuel: { l: 'Transport & fuel', c: '#5F6B7A' }, supplies_consumables: { l: 'Supplies', c: '#7A736A' },
  furniture_decor: { l: 'Furniture & decor', c: '#8A7B5F' }, insurance: { l: 'Insurance', c: '#5A5A6E' }, property_tax_ibi: { l: 'IBI property tax', c: '#6B5A4A' },
  community_fees: { l: 'Community fees', c: '#77706A' }, licences_permits: { l: 'Licences & permits', c: '#5F7A72' }, professional_fees: { l: 'Professional fees', c: '#55607A' },
  agency_commission: { l: 'Agency commission', c: '#3A5A75' }, bank_fees: { l: 'Bank fees', c: '#6E6660' }, marketing_photography: { l: 'Marketing & photos', c: '#9A6A8A' },
  guest_refund: { l: 'Guest refund', c: '#A05A5A' }, other: { l: 'Other', c: '#6E6660' }
};
export const cat = k => CATS[k] || CATS.other;
export const ACCENTS = ['#2F5D74', '#6F7A48', '#9E4A63', '#A0703A', '#4A5A6B', '#7C8A5F'];

export function fmt(c, dec) {
  if (c === null || c === undefined || Number.isNaN(c)) return '—';
  const neg = c < 0; const a = Math.abs(Math.round(c));
  const eu = Math.floor(a / 100); const ct = a % 100;
  let s = String(eu).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (ct || dec) s += ',' + String(ct).padStart(2, '0');
  // Fix 22: records are in euros and are shown in euros. The old switch only swapped the symbol, with no conversion.
  return (neg ? '−' : '') + '€' + s;
}
// Money text becomes integer cents in ONE place: assistant/money.js. Forms, the Worker and the tests all use it.
export { parseMoney, applyBps } from './assistant/money.js';

// dates: plain YYYY-MM-DD strings, Europe/Madrid "today"
export function today() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const g = t => p.find(x => x.type === t).value;
  return g('year') + '-' + g('month') + '-' + g('day');
}
export const D = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const iso = d => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const diff = (a, b) => Math.round((D(b) - D(a)) / 86400000);
export const pad = n => String(n).padStart(2, '0');
// How wide a bar is, in percent of its track: never under `min` (so a small amount is still visible), never over 100.
export const barPct = (value, max, min) => Math.min(100, Math.max(min || 0, max > 0 ? (value / max) * 100 : 0));
const MONTHS_ALL = {
  en: ['January','February','March','April','May','June','July','August','September','October','November','December'],
  fr: ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'],
  es: ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'] };
const DOWS_ALL = { en: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], fr: ['dim','lun','mar','mer','jeu','ven','sam'], es: ['dom','lun','mar','mié','jue','vie','sáb'] };
const L = () => localStorage.getItem('casa.lang') || 'en';
const MONTHS = MONTHS_ALL.en; // English fallback; localised formatters use MONTHS_ALL[L()] directly
export const monName = m => { const n = MONTHS_ALL[L()][m - 1]; return L() === 'en' ? n : n.charAt(0).toUpperCase() + n.slice(1); };
export const monthEnd = (y, m) => iso(new Date(Date.UTC(y, m, 0)));
export const fmtDay = s => { if (!s) return '—'; const d = D(s); return d.getUTCDate() + ' ' + MONTHS_ALL[L()][d.getUTCMonth()].slice(0, 3); };
export const fmtFull = s => { if (!s) return '—'; const d = D(s); return DOWS_ALL[L()][d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS_ALL[L()][d.getUTCMonth()]; };
export const fmtEs = s => { if (!s) return ''; const [y, m, d] = s.split('-'); return d + '/' + m + '/' + y; };
export const dayOf = ts => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts)).replace(/\//g, '-');

export function tint(hex, a) { const n = parseInt(hex.slice(1), 16); return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
export function guestColor(b, dark) {
  const key = String((b && (b.guest_name || b.id)) || '');
  let h = 0; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 360;
  return 'oklch(' + (dark ? '0.44' : '0.62') + ' 0.09 ' + h + ')';
}
export function shortName(full) {
  let n = String(full || '').trim().replace(/^(?:enquiry|option)\s*[—–-]\s*/i, '').replace(/^(?:mr|mrs|ms|mme|monsieur|madame|dr)\.?\s+/i, '')
    .replace(/^(?:familia|family|the)\s+/i, '').replace(/\s+(?:family|familia|party|group|and\s+family)$/i, '').trim();
  const parts = n.split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  if (parts.length > 1 && /^(?:and|&|\+)$/i.test(parts[1])) return parts[0];
  return parts[parts.length - 1];
}
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(36).slice(2));

// ---- money figures, one place ----
// A stay counts as income booked once it is confirmed, in stay or completed. Friends never count. The figures of Today,
// Calendar and Accounts, and what a stay has left to pay, follow the database's rules (migration 040): assistant/totals.js.
import { INCOME_STATUS, moneyFigures, stayMoney, owedStays, lineOf } from './assistant/totals.js';
export { INCOME_STATUS, moneyFigures, stayMoney, owedStays, lineOf };
// What the old assistant is told about money, in euros: the same figures as Accounts, for this month, this year and
// all time, and per villa. It used to be told only the rent of confirmed stays, and even that was lost on the way, so
// "what did I make this year" was answered with "no recorded revenue" while Accounts showed money received.
// still_owed is the card "Still owed" on Accounts, worked out the same way (services: the stays' services, whose price is
// charged to the guest). It used to be the payment lines not yet ticked, so a confirmed stay with no lines owed nothing.
// houseId: the villa chosen on screen (null: all villas). still_owed then answers for that villa, as the card does, and
// all_villas says every villa together. by_villa: each villa's own (owedStays of that villa), so "what does Sa Punta
// still owe?" has its answer worked out by code (James, 5 December 2026).
export function moneySummary(bookings, expenses, houses, T, services, houseId) {
  const eur = c => Math.round(c) / 100;
  const of = (period, houseId) => { const r = periodRange(period, T); const f = moneyFigures(bookings, expenses, r.from, r.to, houseId); return { period: r.label, income_booked: eur(f.revenue), money_received: eur(f.received), commission: eur(f.comm), expenses: eur(f.exp), net: eur(f.net) }; };
  const y = periodRange('year', T);
  const liveB = (bookings || []).filter(b => !b.deleted_at && b.status !== 'cancelled'), liveE = (expenses || []).filter(e => !e.deleted_at);
  const byVilla = {}; (houses || []).forEach(h => { const f = of('year', h.id); byVilla[h.short_name || h.name] = { income_booked: f.income_booked, money_received: f.money_received, expenses: f.expenses }; });
  const notConfirmed = liveB.filter(b => !INCOME_STATUS.includes(b.status) || b.friend).map(b => ({ guest: b.guest_name, status: b.friend ? 'friends' : b.status, received: eur((b.payments || []).filter(p => p.received && p.received >= y.from && p.received <= y.to).reduce((n, p) => n + (p.amount || 0), 0)) })).filter(x => x.received > 0);
  const byCat = {}; liveE.filter(e => e.date >= y.from && e.date <= y.to).forEach(e => { byCat[e.category] = eur(((byCat[e.category] || 0) * 100) + (e.gross_cents || 0)); });
  const villa = id => { const h = (houses || []).find(x => x.id === id); return h ? h.short_name || h.name : null; };
  const chosen = houseId && villa(houseId) ? houseId : null;
  const owed = owedStays(bookings, services, chosen), all = chosen ? owedStays(bookings, services, null) : owed;
  // (short: the Worker keeps its prompt within a budget, and a long list here pushed stays out of it)
  const still_owed = { how_to_read: (chosen ? 'As Accounts > Still owed for ' + villa(chosen) + ', the villa open on screen: ' : 'As Accounts > Still owed: ') + 'what should reach him from confirmed or finished stays, any dates: rent - agency commission + extras - received, never below 0. Not in: options, cancelled, friends, security deposits. total is all of them: say total, never add up.' + (chosen ? ' all_villas: every villa together.' : '') + ' by_villa: each villa on its own.',
    ...(chosen ? { villa: villa(chosen) } : {}), total: eur(owed.total), stays_owing: owed.stays.length,
    biggest: owed.stays.slice(0, 5).map(s => ({ guest: s.booking.guest_name, ...(chosen ? {} : { villa: villa(s.booking.house_id) }), arrival: s.booking.arrival, owed: eur(s.owed) })),
    ...(chosen ? { all_villas: { total: eur(all.total), stays_owing: all.stays.length } } : {}),
    by_villa: (houses || []).map(h => { const o = owedStays(bookings, services, h.id); return { villa: villa(h.id), total: eur(o.total), stays_owing: o.stays.length }; }) };
  return { how_to_read: 'Worked out by the app from the records. income_booked is the rent of CONFIRMED stays by arrival date; a tentative stay (option) is not in it. Money received that belongs to no stay counts in income_booked on the day it came in. money_received is what was actually paid in the period, also on stays that are still tentative. net is income_booked minus commission minus expenses.',
    this_month: of('this_month', null), this_year: of('year', null), all_time: of('all', null), by_villa_this_year: byVilla, received_this_year_on_stays_not_confirmed: notConfirmed,
    expenses_by_category_this_year: byCat, still_owed };
}

export function periodRange(period, T) {
  if (period && typeof period === 'object') return { from: period.from, to: period.to, label: period.label || (period.from + ' to ' + period.to) }; // exact dates (the assistant's export card)
  const y = Number(T.slice(0, 4)), m = Number(T.slice(5, 7));
  if (period === 'year') return { from: y + '-01-01', to: y + '-12-31', label: String(y) };
  if (period === 'all') return { from: '2000-01-01', to: '2099-12-31', label: 'All time' };
  return { from: T.slice(0, 7) + '-01', to: monthEnd(y, m), label: monName(m) + ' ' + y };
}

export function csvForExpenses(expenses, houses, houseId, period, T) {
  const r = periodRange(period, T);
  const rows = expenses.filter(e => e.date >= r.from && e.date <= r.to && (houseId === 'all' || e.house_id === houseId));
  const head = ['app_id', 'Fecha', 'Villa', 'Proveedor', 'Categoria', 'Concepto', 'Base', 'IVA', 'Total', 'Pago', 'Factura', 'Estado'];
  const cell = v => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
  const money = c => c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ',');
  const hn = id => { const h = houses.find(x => x.id === id); return h ? h.name : 'Compartido'; };
  const body = rows.map(e => [e.id, fmtEs(e.date), hn(e.house_id), e.vendor || '', cat(e.category).l, e.description, money(e.net_cents), money(e.vat_cents), money(e.gross_cents), e.method || '', e.invoice_number || '', e.deleted_at ? 'VOID' : 'OK'].map(cell).join(';'));
  // count: every line in the file. removed: how many of them are removed expenses (Estado VOID), so a screen can say both.
  return { text: [head.map(cell).join(';')].concat(body).join('\r\n'), count: rows.length, removed: rows.filter(e => e.deleted_at).length, label: r.label };
}
export function download(name, text, type) {
  const blob = new Blob(['\ufeff' + text], { type: type || 'text/csv;charset=utf-8;' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// local quick-add parsing for the To do tab — never through the AI
// The date is read from a day word anywhere in the line. The word is taken out of the job's name only where it stands
// by itself at the end or at the start ("gas check friday", "tomorrow: call the plumber"). Inside the name it is part
// of the name: "Order the Sunday papers" used to lose its Sunday, and "today's guests" became "'s guests".
export function quickParse(text, T) {
  let t = text.trim(); let due = null, priority = 'normal';
  if (/!!/.test(t)) { priority = 'high'; t = t.replace(/!!/g, '').trim(); }
  const lower = t.toLowerCase();
  const dows = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  if (/\btoday\b/.test(lower)) due = T; else if (/\btomorrow\b/.test(lower)) due = addDays(T, 1);
  else for (let i = 0; i < 7; i++) if (new RegExp('\\b' + dows[i] + '\\b').test(lower)) { const cur = D(T).getUTCDay(); let fwd = (i - cur + 7) % 7; if (!fwd) fwd = 7; due = addDays(T, fwd); }
  const DAY = '(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)';
  // with two day words in the line nothing is cut: that would leave half a sentence ("Check the pool monday and")
  if (due && (lower.match(new RegExp('\\b' + DAY + '\\b', 'g')) || []).length === 1) {
    // at the end ("gas check friday", "call the plumber tomorrow!") the day word is the date. At the start it is only cut
    // when a colon or a comma sets it apart ("Tomorrow: call the plumber"): "Sunday papers for the guests" keeps its name.
    const cut = t.replace(new RegExp('(?:\\s+(?:on|by|for))?\\s+' + DAY + '([.!?]*)$', 'i'), '$1').replace(new RegExp('^' + DAY + '[,:]\\s*', 'i'), '').trim();
    if (cut && !/^(on|by|for)$/i.test(cut)) t = cut;            // a line that is only a day keeps it: a job needs a name
  }
  return { title: t.charAt(0).toUpperCase() + t.slice(1), due, priority };
}
