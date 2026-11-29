// Casa OS assistant: date helpers on plain YYYY-MM-DD strings. No imports, no DOM, no network.
// "Today" is always the day in Europe/Madrid, decided by code and never by the model.

export function madridToday(now) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now || new Date());
  const g = t => p.find(x => x.type === t).value;
  return g('year') + '-' + g('month') + '-' + g('day');
}

const toDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const toIso = d => d.toISOString().slice(0, 10);

// a real calendar day in the one format the tools use
export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = toDate(s);
  return !Number.isNaN(d.getTime()) && toIso(d) === s;
}
// "HH:MM", 24 hour
export const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export function addDays(iso, n) { const d = toDate(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); }
export const diffDays = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
export const weekday = iso => toDate(iso).getUTCDay(); // 0 Sunday .. 6 Saturday
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = n => String(n).padStart(2, '0');
export const monthEnd = (y, m) => toIso(new Date(Date.UTC(y, m, 0)));

// The next date with this day and month that is today or later.
// nextOccurrence(6, 12, '2026-11-29') -> '2027-06-12' · nextOccurrence(12, 24, '2026-11-29') -> '2026-12-24'
export function nextOccurrence(month, day, today) {
  const y = Number(today.slice(0, 4));
  for (const yy of [y, y + 1, y + 2, y + 3, y + 4]) {
    const iso = yy + '-' + pad(month) + '-' + pad(day);
    if (isDate(iso) && iso >= today) return iso;
  }
  return null;
}

// A named period -> { from, to, label }. Custom periods need both dates.
export function resolvePeriod(period, today, from, to) {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  switch (String(period || '').toLowerCase()) {
    case 'this_month': return { from: today.slice(0, 7) + '-01', to: monthEnd(y, m), label: today.slice(0, 7) };
    case 'last_month': { const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y; return { from: py + '-' + pad(pm) + '-01', to: monthEnd(py, pm), label: py + '-' + pad(pm) }; }
    case 'this_year': case 'year': return { from: y + '-01-01', to: y + '-12-31', label: String(y) };
    case 'last_year': return { from: (y - 1) + '-01-01', to: (y - 1) + '-12-31', label: String(y - 1) };
    case 'all_time': case 'all': return { from: '2000-01-01', to: '2099-12-31', label: 'all time' };
    case 'custom':
      if (!isDate(from) || !isDate(to)) return { error: 'A custom period needs "from" and "to" as YYYY-MM-DD.' };
      if (to < from) return { error: '"to" must not be before "from".' };
      return { from, to, label: from + ' to ' + to };
    default: return { error: 'Unknown period. Use one of: this_month, last_month, this_year, last_year, all_time, custom.' };
  }
}
