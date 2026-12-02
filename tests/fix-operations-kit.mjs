// Shared pieces of the tests/fix-operations-*.test.mjs files: the faults two testers found in Operations and in the
// sheet of a stay there (1 December 2026). Not a test itself (npm test runs *.test.mjs).
// Each of those files boots the real site once (tests/helpers/app.mjs) and taps through it as the owner would.
// The app is booted WITHOUT database functions, so it is at schema 0, as the owner's database is today.
import { WS, HOUSE, sleep } from './helpers/app.mjs';

export const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const HOUSE2 = '00000000-0000-4000-8000-0000000000c2';
export const HOUSES = [
  { id: HOUSE, workspace_id: WS, name: 'Villa Uno de Prueba', short_name: 'Uno', accent: '#2F5D74', sort_order: 0, notes: null, photo_path: null },
  { id: HOUSE2, workspace_id: WS, name: 'Casa Dos Inventada', short_name: 'Dos', accent: '#6F7A48', sort_order: 1, notes: null, photo_path: null }
];
// a stay as the owner's database holds it today: no checked_in_at column, an ops_status column beside status
export const stay = (id, guest, a, d, rent, more) => Object.assign({ id, workspace_id: WS, house_id: HOUSE, guest_name: guest, guest_count: 6, status: 'confirmed', friend: false, agency_id: null, arrival: plus(a), departure: plus(d),
  rent_cents: rent, commission_bps: null, commission_cents: 0, deposit_cents: 0, payments: [], extras: [], notes: null, deleted_at: null, source: 'manual', source_channel: 'direct', check_in_time: '15:00', check_out_time: '11:00', ops_status: null, guest_id: null }, more || {});

// what an owner does in Operations, on the app booted by bootApp({ tab: 'ops', ... })
export function hands(app) {
  const sheets = () => app.$$('.scrim .sheet');
  const sheet = () => sheets().pop();                                  // the sheet on top
  const staySheet = () => sheets()[0];                                 // the sheet of the stay itself
  const title = () => { const s = sheet(); return s ? s.querySelector('.sheet-head h2').textContent.trim() : null; };
  const sheetText = () => { const s = sheet(); return s ? s.textContent.replace(/\s+/g, ' ') : ''; };
  const button = (re, scope) => [...(scope || sheet() || app.doc).querySelectorAll('button')].find(b => re.test((b.textContent || '').trim()));
  const tap = async (re, scope) => { const b = await app.until(() => button(re, scope), 'the button ' + re); app.click(b); await sleep(40); return b; };
  const range = async label => { app.click(await app.until(() => app.byText('.main .chip', new RegExp('^' + label + '$')), 'the button ' + label)); await sleep(40); };
  const card = guest => app.$$('.ops-grid > section').find(s => (s.textContent || '').includes(guest));
  const openStay = async guest => { await range('Everything ahead'); const c = await app.until(() => card(guest), guest + ' in Operations'); app.click(button(/^Open stay$/, c)); await app.until(() => title() === guest, 'the sheet of ' + guest); await sleep(40); };
  const close = async () => { while (sheet()) { app.click(button(/^Close$/, sheet().querySelector('.sheet-head'))); await sleep(40); } };
  // the box under a label, in the sheet on top
  const field = label => { const f = [...sheet().querySelectorAll('.field')].filter(x => { const l = x.querySelector('.label'); return l && l.textContent.trim() === label; }).pop(); return f ? f.querySelector('input, select, textarea') : null; };
  const type = async (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); await sleep(30); };
  // a date picker or a list: the choice is made, then the box reports it
  const choose = async (el, value) => { el.value = value; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); el.dispatchEvent(new app.win.Event('change', { bubbles: true })); await sleep(60); };
  const chip = async label => { app.click([...sheet().querySelectorAll('.chip')].find(c => c.textContent.trim() === label)); await sleep(40); };
  const toast = () => (app.$('.toast') || { textContent: '' }).textContent;
  // the Money card of the stay sheet and its payment lines, as text
  const moneyCard = () => [...staySheet().querySelectorAll('section.card')].find(s => /^Money/.test(s.querySelector('h3').textContent.trim()));
  const payRows = () => [...moneyCard().querySelectorAll('.row')];
  const writes = () => app.log.writes.filter(w => w.table === 'bookings');
  return { sheets, sheet, staySheet, title, sheetText, button, tap, range, card, openStay, close, field, type, choose, chip, toast, moneyCard, payRows, writes };
}
