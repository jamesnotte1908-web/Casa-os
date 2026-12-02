// Shared pieces of the tests/fix-booking-*.test.mjs files: the faults two testers found in the stay form, the
// "Those dates are taken" sheet and the stay sheet (1 December 2026). Not a test itself (npm test runs *.test.mjs).
// Each of those files boots the real site once (tests/helpers/app.mjs) and taps through it as the owner would.
import { WS, HOUSE, sleep } from './helpers/app.mjs';

export const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const plus = (n, from) => { const d = new Date((from || T) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// the first day of next month: stays put there are all in one month of the calendar and all still to come
export const NEXT = (() => { const [y, m] = T.split('-').map(Number); return (m === 12 ? y + 1 : y) + '-' + String(m === 12 ? 1 : m + 1).padStart(2, '0') + '-01'; })();
export const day = n => plus(n - 1, NEXT);                                   // the n-th of next month
export const typed = iso => iso.slice(8) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);   // as the owner types a date

export const HOUSE2 = '00000000-0000-4000-8000-0000000000c2';
export const HOUSES = [
  { id: HOUSE, workspace_id: WS, name: 'Villa Uno de Prueba', short_name: 'Uno', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null },
  { id: HOUSE2, workspace_id: WS, name: 'Casa Dos Inventada', short_name: 'Dos', accent: '#6F7A48', sort_order: 1, notes: null, photo_path: null }
];
export const stay = (id, guest, arrival, departure, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, guest_count: 6, status: 'confirmed', friend: false, agency_id: null, arrival, departure,
  rent_cents: 800000, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], notes: null, deleted_at: null, source: 'manual', source_channel: 'direct', check_in_time: '15:00', check_out_time: '11:00' }, more || {});

// what an owner does in a sheet, on the app booted by bootApp
export function hands(app) {
  const sheet = () => app.$$('.scrim .sheet').pop();
  const title = () => { const s = sheet(); return s ? s.querySelector('.sheet-head h2').textContent.trim() : null; };
  const sheetText = () => { const s = sheet(); return s ? s.textContent.replace(/\s+/g, ' ') : ''; };
  // the box under a label, in the sheet on top
  const field = label => { const f = [...sheet().querySelectorAll('.field')].filter(x => { const l = x.querySelector('.label'); return l && l.textContent.trim() === label; }).pop(); return f ? f.querySelector('input, select, textarea') : null; };
  const type = async (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); await sleep(20); };
  // a date box takes what was typed when the owner leaves it
  const typeDate = async (label, value) => { await type(field(label), value); field(label).dispatchEvent(new app.win.Event('blur')); await sleep(30); };
  const choose = async (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('change', { bubbles: true })); await sleep(30); };
  const button = (re, scope) => [...(scope || sheet() || app.doc).querySelectorAll('button')].find(b => re.test((b.textContent || '').trim()));
  const tap = async (re, scope) => { const b = await app.until(() => button(re, scope), 'the button ' + re); app.click(b); await sleep(30); return b; };
  const chip = async label => { app.click([...sheet().querySelectorAll('.chip')].find(c => c.textContent.trim() === label)); await sleep(30); };
  const toast = () => (app.$('.toast') || { textContent: '' }).textContent;
  const closed = () => app.until(() => !app.$('.scrim'), 'the sheet to close');
  const nav = async name => { app.click(app.byText('.nav button', new RegExp('^' + name + '$'))); await sleep(60); };
  const writes = () => app.log.writes.filter(w => w.table === 'bookings');
  return { sheet, title, sheetText, field, type, typeDate, choose, button, tap, chip, toast, closed, nav, writes };
}
