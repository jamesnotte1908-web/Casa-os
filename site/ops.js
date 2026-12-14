// Operations Center: who's arriving/leaving, check-in/out prep, services, events, requests, turnover.
import { html } from './h.js?vows9zqwl0';
import { useState, useEffect } from 'preact/hooks';
import { fmt, parseMoney, addDays, diff, fmtDay, fmtFull, tint, guestColor, today, INCOME_STATUS, stayMoney } from './lib.js?vows9zqwl0';
import { shrinkImage } from './ai.js?vows9zqwl0';
import { Sheet, Chips, Field, Confirm, closeOnOutside } from './ui.js?vows9zqwl0';
// the ONE test for "those nights are taken" and its question (forms.js uses this file too; each only calls the other from inside a function, so the order of loading does not matter)
import { clashesFor, ClashSheet } from './forms.js?vows9zqwl0';
import { t } from './i18n.js?vows9zqwl0';
import * as db from './db.js?vows9zqwl0';
import { DepositSection } from './deposit-ui.js?vows9zqwl0';
import { depositsOn } from './deposits.js?vows9zqwl0';
import { stayStage, stagePatch, SETTABLE_STAGES } from './assistant/stage.js';
// a payment line read as the sums read it: the sheet opens with a line whose amount or day cannot be read
import { lineOf } from './assistant/totals.js';
import { lineOffer } from './assistant/payments.js';
import { applyBps } from './assistant/money.js';
import { openVillas, isClosed, becomesAhead } from './villas.js?vows9zqwl0';
const plainErr = e => db.plainError(e);
const coreResolve = (phrase, type, ctx) => { const q = String(phrase || '').toLowerCase().trim(); const list = ctx.guests || []; const exact = list.filter(g => g.label.toLowerCase() === q); if (exact.length === 1) return { id: exact[0].id, candidates: exact }; const hits = list.filter(g => g.aliases.some(a => a.length >= 3 && (q.includes(a) || a.includes(q)))); return hits.length === 1 ? { id: hits[0].id, candidates: hits } : { id: null, candidates: hits }; };

const OPS_STATUS = [['inquiry', 'Enquiry'], ['tentative', 'Option'], ['confirmed', 'Confirmed'], ['deposit_paid', 'Deposit paid'], ['preparing', 'Preparing'], ['checked_in', 'Checked in'], ['checked_out', 'Checked out'], ['completed', 'Finished'], ['cancelled', 'Cancelled']];
const SOURCES = [['direct', 'Direct'], ['airbnb', 'Airbnb'], ['booking_com', 'Booking.com'], ['agency', 'Agency'], ['referral', 'Referral'], ['returning', 'Returning guest'], ['other', 'Other']];
const PREF_KEYS = [['allergy', 'Allergy'], ['diet', 'Food / diet'], ['children', 'Children / babies'], ['mobility', 'Mobility'], ['bedroom', 'Preferred bedroom'], ['drinks', 'Drinks'], ['temperature', 'Temperature'], ['privacy', 'Privacy'], ['birthday', 'Birthday'], ['anniversary', 'Anniversary'], ['vip', 'VIP'], ['other', 'Other']];
export const opsLabel = s => (OPS_STATUS.find(x => x[0] === s) || ['', s || '—'])[1];
export const sourceLabel = s => (SOURCES.find(x => x[0] === s) || ['', s || 'Direct'])[1];
const live = l => (l || []).filter(x => !x.deleted_at);
const H = (S, id) => S.houses.find(h => h.id === id) || {};
const tm = s => (s || '').slice(0, 5);

// ONE way to find the guest behind a booking: guest_id first, then the resolver over guest names (never surname-only guesses)
export function guestFor(S, booking) {
  if (!booking) return null;
  if (booking.guest_id) { const g = (S.guests || []).find(x => x.id === booking.guest_id); if (g) return g; }
  const ctx = { guests: (S.guests || []).map(g => ({ id: g.id, label: g.name, aliases: [g.name.toLowerCase()].concat(g.name.toLowerCase().split(/\s+/)) })) };
  const r = coreResolve(booking.guest_name || '', 'guest', ctx);
  return r.id ? (S.guests || []).find(x => x.id === r.id) : null;
}
// derive an operational status when none was set explicitly
// One status (Phase 2): once migration 020 has run, a booking carries checked_in_at and checked_out_at, and its label
// is DERIVED from the stored facts in one place (assistant/stage.js; the database's casa_stay_stage gives the same
// answer). Before the migration the row has no such column and the old rules below still apply.
export const oneStatus = b => !!b && Object.prototype.hasOwnProperty.call(b, 'checked_in_at');
export function opsStatusOf(b, T) {
  if (oneStatus(b)) return stayStage(b, T);
  // The label "cancelled" on a stay that is not cancelled is left over from the time this screen wrote the label only:
  // the stay is still on the calendar and in the income. Show what it really is, so that it can be cancelled properly.
  if (b.ops_status && !(b.ops_status === 'cancelled' && b.status !== 'cancelled')) return b.ops_status;
  if (b.status === 'cancelled') return 'cancelled';
  if (b.status === 'completed' || b.departure <= T) return b.departure <= T ? 'checked_out' : 'completed';
  if (b.status === 'in_stay' || (b.arrival <= T && b.departure > T)) return 'checked_in';
  if (b.status === 'enquiry') return 'inquiry';
  if (b.status === 'option') return 'tentative';
  const paid = (b.payments || []).some(p => p.received);
  if (diff(T, b.arrival) <= 2) return 'preparing';
  return paid ? 'deposit_paid' : 'confirmed';
}
// hours between previous checkout and this check-in at the same villa
export function turnoverFor(S, b) {
  const prev = live(S.bookings).filter(x => x.house_id === b.house_id && x.id !== b.id && x.status !== 'cancelled' && x.source !== 'income' && x.departure <= b.arrival).sort((a, c) => a.departure < c.departure ? 1 : -1)[0];
  if (!prev || prev.departure !== b.arrival) return prev ? { prev, hours: null, days: diff(prev.departure, b.arrival) } : null;
  const [oh, om] = tm(prev.check_out_time || '11:00').split(':').map(Number); const [ih, im] = tm(b.check_in_time || '15:00').split(':').map(Number);
  return { prev, hours: Math.round(((ih * 60 + im) - (oh * 60 + om)) / 6) / 10, days: 0 };
}
// copy the villa's default tasks onto a stay once
export async function ensureStayTasks(S, booking) {
  if (!booking || !booking.id) return;
  const have = (S.stay_tasks || []).some(x => x.booking_id === booking.id);
  if (have) return;
  // From migration 052 on, the database makes the copy, once, under a lock on the stay. What this screen holds can be
  // a moment behind (a stay made by a card arrives before its tasks do), and copying from that put the list in twice.
  if ((S.schema || 0) >= 52) {
    if (!(S.house_default_tasks || []).some(d => d.house_id === booking.house_id)) return;
    try { const ids = await db.rpc('casa_ensure_stay_tasks', { p_booking: booking.id }); if (Array.isArray(ids) && ids.length) db.requestReload(); } catch (e) { console.warn('stay tasks', e); }
    return;
  }
  const defaults = (S.house_default_tasks || []).filter(d => d.house_id === booking.house_id).sort((a, b) => a.sort_order - b.sort_order);
  if (!defaults.length) return;
  const rows = defaults.map(d => ({ workspace_id: S.ws.id, booking_id: booking.id, phase: d.phase, title: d.title, sort_order: d.sort_order }));
  try { await db.insertMany('stay_tasks', rows); } catch (e) { console.warn('stay tasks', e); }
}
export function stayBundle(S, b) {
  const tasks = (S.stay_tasks || []).filter(x => x.booking_id === b.id).sort((a, c) => a.sort_order - c.sort_order);
  return {
    tasks, checkin: tasks.filter(x => x.phase === 'checkin'), checkout: tasks.filter(x => x.phase === 'checkout'),
    services: (S.guest_services || []).filter(x => x.booking_id === b.id && x.status !== 'cancelled'),
    events: (S.stay_events || []).filter(x => x.booking_id === b.id && x.status !== 'cancelled'),
    requests: (S.guest_requests || []).filter(x => x.booking_id === b.id),
    guest: guestFor(S, b)
  };
}
const pct = (done, total) => total ? Math.round(done / total * 100) : 0;
const StatusPill = ({ s }) => html`<span style=${'display:inline-block;white-space:nowrap;font-size:12px;font-weight:800;padding:3px 8px;border-radius:6px;background:' + ({ checked_in: '#DCEBDD', preparing: '#FBF4E7', deposit_paid: '#E6EEF3', confirmed: '#E6EEF3', cancelled: '#F2EEE7', checked_out: '#ECE7DE', completed: '#ECE7DE' }[s] || '#F2EEE7') + ';color:' + ({ checked_in: '#2E4F3E', preparing: '#7A5C1E', cancelled: '#8A3A3A' }[s] || '#3A342D')}>${t(opsLabel(s))}</span>`;
const Check = ({ st, onTap }) => html`<button class="tick" aria-label="Task status" onClick=${onTap} style=${'width:26px;height:26px;flex-shrink:0;border-radius:8px;border:1.5px solid ' + (st === 'completed' ? '#4E6E5D' : st === 'problem' ? '#A05A5A' : st === 'in_progress' ? '#7A5C1E' : '#C9C0B2') + ';background:' + (st === 'completed' ? '#4E6E5D' : st === 'problem' ? '#A05A5A' : st === 'in_progress' ? '#FBF4E7' : '#FFFDF9') + ';color:#FBF8F2;font-size:14px;padding:0;'}>${st === 'completed' ? '✓' : st === 'problem' ? '!' : st === 'in_progress' ? '…' : ''}</button>`;

// The parts of the stay sheet. They are declared here, once: declared inside the sheet they were new components on every
// redraw, so one tick threw away and rebuilt every card and the sheet jumped back up.
const Money = ({ k, v, strong, warn }) => html`<div class="kpi" style="padding:6px 0;"><span class="muted">${k}</span><span class="amt" style=${(strong ? 'font-size:19px;font-weight:800;' : '') + (warn ? 'color:#8A3A3A;' : '')}>${v}</span></div>`;
const Sec = ({ title, count, children, action }) => html`<section class="card" style="padding:14px 16px;"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;"><h3 class="eyebrow" style="margin:0;">${title}${count ? html` <span style="color:#A09789;">· ${count}</span>` : null}</h3>${action || null}</div>${children}</section>`;

// ---------- overview ----------
export function Operations({ S, open, toast }) {
  const T = today();
  const [range, setRange] = useState('week');
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  // 'all': every stay that has not ended yet, however far ahead (James, 1 December 2026: guests two months or a year away)
  const horizon = range === 'today' ? T : range === 'week' ? addDays(T, 7) : range === 'all' ? '9999-12-31' : addDays(T, 30);
  // every stay of the chosen villa that has not ended. The three counters are counted from these: counted from the list
  // below, "In the villas" went from 2 to 1 when a name was typed in the search box.
  const ahead = live(S.bookings).filter(b => b.source !== 'income' && b.status !== 'cancelled' && (S.activeHouse === 'all' || b.house_id === S.activeHouse) && b.departure >= T).sort((a, b) => a.arrival < b.arrival ? -1 : 1);
  const stays = ahead.filter(b => b.arrival <= horizon && (!q || (b.guest_name || '').toLowerCase().includes(q.toLowerCase()) || H(S, b.house_id).name.toLowerCase().includes(q.toLowerCase())));
  // checklists are made for the stays of the next 30 days; one further ahead gets its checklist when it is opened or comes near
  const near = stays.filter(b => b.arrival <= addDays(T, 30));
  useEffect(() => { near.forEach(b => ensureStayTasks(S, b)); }, [near.map(b => b.id).join(','), (S.house_default_tasks || []).length]);
  const arriving = ahead.filter(b => b.arrival === T), leaving = ahead.filter(b => b.departure === T), inHouse = ahead.filter(b => b.arrival < T && b.departure > T);
  const urgent = [];
  stays.forEach(b => {
    const bd = stayBundle(S, b); const tv = turnoverFor(S, b);
    if (tv && tv.hours !== null && tv.hours <= 5 && b.arrival >= T) urgent.push({ b, text: H(S, b.house_id).short_name + ' — ' + tv.hours + 'h ' + t('turnover') + ' · ' + fmtDay(b.arrival) + ' · ' + bd.checkin.filter(x => x.status !== 'completed').length + ' ' + t('prep tasks remaining') });
    bd.tasks.filter(x => x.status === 'problem').forEach(x => urgent.push({ b, text: (b.guest_name) + ': ' + x.title + ' — ' + t('problem') }));
    bd.requests.filter(x => x.status === 'received' && diff(x.requested_at.slice(0, 10), T) >= 1).forEach(x => urgent.push({ b, text: (b.guest_name) + ' ' + t('asked for') + ' “' + x.text + '” — ' + t('not yet handled') }));
    if (bd.guest) bd.guest.preferences.filter(p => p.severity === 'warning' && (b.arrival <= addDays(T, 3))).forEach(p => urgent.push({ b, text: bd.guest.name + ' — ' + p.value }));
  });
  const showKind = k => kind === 'all' || kind === k;
  return html`
    <div class="pair" style="flex-wrap:wrap;gap:8px;">
      <div class="card" style="flex:1;min-width:120px;padding:12px 14px;cursor:pointer;" onClick=${() => setRange('today')}><div class="eyebrow" style="margin-bottom:4px;font-size:12px;">${t('Arriving today')}</div><div style="font-family:'Instrument Serif',serif;font-size:30px;line-height:1;">${arriving.length}</div></div>
      <div class="card" style="flex:1;min-width:120px;padding:12px 14px;cursor:pointer;" onClick=${() => setRange('today')}><div class="eyebrow" style="margin-bottom:4px;font-size:12px;">${t('Leaving today')}</div><div style="font-family:'Instrument Serif',serif;font-size:30px;line-height:1;">${leaving.length}</div></div>
      <div class="card" style="flex:1;min-width:120px;padding:12px 14px;"><div class="eyebrow" style="margin-bottom:4px;font-size:12px;">${t('In the villas')}</div><div style="font-family:'Instrument Serif',serif;font-size:30px;line-height:1;">${inHouse.length}</div></div>
    </div>
    ${urgent.length ? html`<section class="card" style="background:#FBF4E7;border-color:#E8D9B8;"><h2 class="eyebrow" style="color:#8A6A2A;margin-bottom:8px;">${t('Needs attention')}</h2>${urgent.slice(0, 8).map((u, i) => html`<div key=${i} class="row" style="padding:8px 0;cursor:pointer;" onClick=${() => open({ kind: 'stay_ops', id: u.b.id })}><span style="color:#8A6A2A;font-weight:800;">⚠</span><div class="grow" style="font-size:15px;color:#4A3F28;">${u.text}</div></div>`)}</section>` : null}
    <${Chips} scroll options=${[{ value: 'today', label: t('Today') }, { value: 'week', label: t('Next 7 days') }, { value: 'month', label: t('Next 30 days') }, { value: 'all', label: t('Everything ahead') }]} value=${range} onChange=${setRange} />
    <${Chips} scroll options=${[['all', t('Everything')], ['checkin', t('Check-ins')], ['checkout', t('Check-outs')], ['services', t('Services')], ['events', t('Events')], ['requests', t('Requests')]].map(([value, label]) => ({ value, label }))} value=${kind} onChange=${setKind} />
    <input class="input" placeholder=${t('Search guest or villa')} value=${q} onInput=${e => setQ(e.target.value)} />
    ${!stays.length && html`<p class="muted" style="margin:10px 0;">${t('Nothing operational in this period. Bookings appear here as soon as they are on the calendar.')}</p>`}
    <div class="ops-grid" style="display:flex;flex-direction:column;gap:14px;">${stays.map(b => html`<${StayCard} key=${b.id} S=${S} b=${b} T=${T} showKind=${showKind} open=${open} toast=${toast} />`)}</div>`;
}

function StayCard({ S, b, T, showKind, open, toast }) {
  const h = H(S, b.house_id); const bd = stayBundle(S, b); const tv = turnoverFor(S, b); const st = opsStatusOf(b, T);
  const ciDone = bd.checkin.filter(x => x.status === 'completed').length, coDone = bd.checkout.filter(x => x.status === 'completed').length;
  const phase = b.arrival > T ? 'before' : b.departure === T ? 'leaving' : b.arrival === T ? 'arriving' : 'staying';
  const flip = async x => { try { await db.update('stay_tasks', x.id, { status: x.status === 'completed' ? 'pending' : 'completed' }); } catch (e) { toast(plainErr(e)); } };
  const items = [];
  if (showKind('checkin') && (phase === 'before' || phase === 'arriving')) bd.checkin.filter(x => x.status !== 'completed').slice(0, 4).forEach(x => items.push(html`<div key=${x.id} class="row" style="padding:6px 0;"><${Check} st=${x.status} onTap=${() => S.canWrite && flip(x)} /><div class="grow" style="font-size:15px;">${x.title}${x.assignee ? html`<span class="muted"> · ${x.assignee}</span>` : null}</div></div>`));
  if (showKind('checkout') && (phase === 'leaving' || phase === 'staying')) bd.checkout.filter(x => x.status !== 'completed').slice(0, 4).forEach(x => items.push(html`<div key=${x.id} class="row" style="padding:6px 0;"><${Check} st=${x.status} onTap=${() => S.canWrite && flip(x)} /><div class="grow" style="font-size:15px;">${x.title}</div></div>`));
  if (showKind('services')) bd.services.filter(s => !s.date || s.date >= T).sort((a, c) => (a.date || '') + (a.time || '') < (c.date || '') + (c.time || '') ? -1 : 1).slice(0, 4).forEach(s => items.push(html`<div key=${s.id} class="row" style="padding:6px 0;"><span style="width:26px;text-align:center;">◆</span><div class="grow" style="font-size:15px;">${s.name}<span class="muted"> · ${s.date ? fmtDay(s.date) : ''} ${tm(s.time)} ${s.provider ? '· ' + s.provider : ''} · ${t(s.status)}</span></div></div>`));
  if (showKind('events')) bd.events.filter(e => !e.date || e.date >= T).slice(0, 3).forEach(e => items.push(html`<div key=${e.id} class="row" style="padding:6px 0;"><span style="width:26px;text-align:center;">★</span><div class="grow" style="font-size:15px;">${e.name}<span class="muted"> · ${e.date ? fmtDay(e.date) : ''} ${tm(e.start_time)}${e.end_time ? '–' + tm(e.end_time) : ''}</span></div></div>`));
  if (showKind('requests')) bd.requests.filter(r => r.status !== 'completed').slice(0, 3).forEach(r => items.push(html`<div key=${r.id} class="row" style="padding:6px 0;"><span style="width:26px;text-align:center;">✉</span><div class="grow" style="font-size:15px;">${r.text}<span class=${'muted' + (r.status === 'received' ? ' warn' : '')}> · ${t(r.status.replace('_', ' '))}</span></div></div>`));
  const warnPrefs = bd.guest ? bd.guest.preferences.filter(p => p.severity === 'warning') : [];
  return html`<section class="card" style=${'border-left:5px solid ' + (h.accent || '#2F5D74') + ';'}>
    <div style="display:flex;gap:10px;align-items:flex-start;cursor:pointer;" onClick=${() => open({ kind: 'stay_ops', id: b.id })}>
      <div class="grow" style="flex:1;min-width:0;">
        <div style="font-size:13px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:${h.accent || '#5F5850'};">${h.name}</div>
        <div style="font-size:18px;font-weight:800;margin-top:2px;">${b.guest_name}</div>
        <div class="muted" style="margin-top:2px;"><span style="white-space:nowrap;">${fmtDay(b.arrival)} ${tm(b.check_in_time || '15:00')}</span> → <span style="white-space:nowrap;">${fmtDay(b.departure)} ${tm(b.check_out_time || '11:00')}</span>${b.guest_count ? html` · <span style="white-space:nowrap;">${b.guest_count} ${t('guests')}</span>` : null}</div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;"><${StatusPill} s=${st} /><span class="muted" style="font-size:13px;white-space:nowrap;">${t(sourceLabel(b.source_channel))}</span></div>
    </div>
    ${tv && tv.hours !== null ? html`<div class=${'strip ' + (tv.hours <= 5 ? 'amber' : 'sand')} style="margin:10px 0 0;"><span>${tv.hours <= 5 ? '⚠ ' : ''}${tv.hours}h ${t('turnover')} — ${tv.prev.guest_name} ${t('out')} ${tm(tv.prev.check_out_time || '11:00')}, ${t('in')} ${tm(b.check_in_time || '15:00')}</span></div>` : null}
    ${warnPrefs.length ? html`<div class="strip amber" style="margin:10px 0 0;"><span>⚠ ${bd.guest.name}: ${warnPrefs.map(p => p.value).join(' · ')}</span></div>` : null}
    <div style="display:flex;gap:10px;margin:12px 0 4px;">
      <div style="flex:1;"><div style="display:flex;justify-content:space-between;font-size:13px;color:#5F5850;"><span>${t('Check-in prep')}</span><span>${ciDone}/${bd.checkin.length}</span></div><div class="bar" style="margin-top:4px;"><div style=${'height:6px;background:' + (h.accent || '#2F5D74') + ';width:' + pct(ciDone, bd.checkin.length) + '%'}></div></div></div>
      <div style="flex:1;"><div style="display:flex;justify-content:space-between;font-size:13px;color:#5F5850;"><span>${t('Check-out')}</span><span>${coDone}/${bd.checkout.length}</span></div><div class="bar" style="margin-top:4px;"><div style=${'height:6px;background:#8A8177;width:' + pct(coDone, bd.checkout.length) + '%'}></div></div></div>
    </div>
    ${items.length ? html`<div style="margin-top:6px;">${items}</div>` : html`<p class="muted" style="margin:8px 0 0;font-size:14px;">${t('Nothing pending in this view.')}</p>`}
    <button class="small" style="margin-top:10px;" onClick=${() => open({ kind: 'stay_ops', id: b.id })}>${t('Open stay')}</button>
  </section>`;
}

// ---------- stay operational view ----------
export function StayOps({ S, id, onClose, open, toast }) {
  const T = today();
  const b = S.bookings.find(x => x.id === id);
  const [adding, setAdding] = useState(null);
  const [form, setForm] = useState({});
  const [confirmDel, setConfirmDel] = useState(null);
  const [profile, setProfile] = useState(false);
  const [avatar, setAvatar] = useState(null);
  const [showDone, setShowDone] = useState(false);
  // a change that would put this stay on nights that are taken, while its question is open: { patch, arrival, departure, taken }
  const [clash, setClash] = useState(null);
  const [cancelAsk, setCancelAsk] = useState(false);
  useEffect(() => { if (b) ensureStayTasks(S, b); }, [b && b.id, (S.house_default_tasks || []).length]);
  useEffect(() => { const g = b && ((S.guests || []).find(x => x.id === b.guest_id) || (S.guests || []).find(x => x.name.toLowerCase() === (b.guest_name || '').toLowerCase())); if (g && g.photo_path) db.signedUrl(g.photo_path).then(setAvatar); else setAvatar(null); }, [b && b.guest_id, b && b.guest_name, (S.guests || []).length]);
  if (!b) return null;
  const h = H(S, b.house_id); const bd = stayBundle(S, b); const tv = turnoverFor(S, b); const st = opsStatusOf(b, T);
  const ag = (S.agencies || []).find(a => a.id === b.agency_id);
  const set = (k, v) => setForm(x => Object.assign({}, x, { [k]: v }));
  // says whether the write went through, so a box can be put back when it did not
  const upd = async (tbl, rid, patch) => { try { await db.update(tbl, rid, patch); return true; } catch (e) { toast(plainErr(e)); return false; } };
  const bk = patch => upd('bookings', b.id, patch);
  const done = x => upd('stay_tasks', x.id, { status: x.status === 'completed' ? 'pending' : 'completed' });
  const flag = x => upd('stay_tasks', x.id, { status: x.status === 'problem' ? 'pending' : 'problem' });
  const lines = b.payments || [];
  // money received: the lines with a real day, as every sum counts them (lib.js stayMoney), never "€NaN"
  const received = stayMoney(b, S.guest_services).received;
  const exPrice = (b.extras || []).reduce((n, x) => n + (x.price || 0), 0) + bd.services.reduce((n, s) => n + (s.price_cents || 0), 0);
  const exCost = (b.extras || []).reduce((n, x) => n + (x.cost || 0), 0) + bd.services.reduce((n, s) => n + (s.cost_cents || 0), 0);
  // what this stay has left to bring him: rent - the agency's commission + extras charged - received, never below zero,
  // nothing for a cancelled or a friends stay (lib.js stayMoney: the same figure as Accounts > Still owed and the database,
  // James 5 December 2026). An agency collects the guest's money and pays him the rent less its commission, so on an
  // agency stay what is left is money still to come to him, not a debt of the guest: the sheet says so.
  const sm = stayMoney(b, S.guest_services), owed = sm.balance, owedWords = b.agency_id || sm.commission ? t('still to come') : t('still owed');
  // A closed villa takes no stay to come (migration 008): a cancelled stay to come set back to a stay here, or a past
  // stay's last night moved into the days ahead, is refused before anything is written, in his language (the database
  // refuses it too, in English).
  const shutAhead = patch => isClosed(h) && becomesAhead(b, Object.assign({}, b, patch), T);
  const shutSaid = h.name + ' ' + t('is closed, so it takes no stay to come. Reopen it in Settings, Villas, to book it again.');
  // ---- the two date boxes ----
  // A date chosen there was written at once, also onto another guest's nights, and a date the app refused stayed in the
  // box as if it were saved. Nights that are taken now bring up the question of the booking form, and nothing is
  // written before it is answered. A refused date goes back to the saved one, with the reason.
  const moveDate = (k, el) => {
    const val = el.value, a = k === 'arrival' ? val : b.arrival, d = k === 'departure' ? val : b.departure;
    if (val === b[k]) return;
    if (!val) { el.value = b[k]; return toast(t('A stay needs both dates.')); }
    if (a >= d) { el.value = b[k]; return toast(t('The last night must come after the first night.')); }
    if (shutAhead({ [k]: val })) { el.value = b[k]; return toast(shutSaid); }
    const taken = b.status === 'cancelled' ? [] : clashesFor(S.bookings, b.house_id, a, d, b.id);   // a cancelled stay holds no nights: nothing to ask
    if (taken.length) { el.value = b[k]; return setClash({ patch: { [k]: val }, arrival: a, departure: d, taken }); }
    bk({ [k]: val }).then(ok => { if (!ok) el.value = b[k]; });
  };
  // ---- the status picker ----
  // Before the database update 020 a stay has two statuses: its own (status: Calendar, Accounts and Settings read it) and
  // the Operations label (ops_status), which is all this picker wrote. "Cancelled" chosen here therefore cancelled
  // nothing. It now cancels the stay itself, after a question because income goes with it, and a cancelled stay set to
  // something else here is a stay again. The label is cleared on cancelling, so that a stay put back from Settings
  // does not keep saying "Cancelled" here.
  const cancelPatch = x => oneStatus(x) ? { status: 'cancelled' } : { status: 'cancelled', ops_status: null };
  const pickStatus = el => {
    const v = el.value, was = b.status === 'cancelled';
    if (v === 'cancelled' && !was) { el.value = st; return setCancelAsk(true); }
    const patch = oneStatus(b) ? stagePatch(v, new Date().toISOString()) : v === 'cancelled' ? cancelPatch(b) : was ? { ops_status: v, status: v === 'inquiry' ? 'enquiry' : v === 'tentative' ? 'option' : 'confirmed' } : { ops_status: v };
    if (!patch) return;
    if (shutAhead(patch)) { el.value = st; return toast(shutSaid); }
    // a cancelled stay that is a stay again takes its nights back, and so does an enquiry that becomes an option or a
    // confirmed stay: if another guest has them now, ask
    const free = s => s === 'cancelled' || s === 'enquiry';
    const taken = v !== 'cancelled' && (was || (patch.status && free(b.status) && !free(patch.status))) ? clashesFor(S.bookings, b.house_id, b.arrival, b.departure, b.id) : [];
    if (taken.length) { el.value = st; return setClash({ patch, arrival: b.arrival, departure: b.departure, taken }); }
    bk(patch).then(ok => { if (!ok) el.value = st; });
  };
  const cancelStay = async () => { setCancelAsk(false); if (await bk(cancelPatch(b))) toast(t('Cancelled. You can put it back from Settings.')); };
  // the answer to "Those dates are taken": the change first, then the stays he chose to cancel for it
  const answerClash = async cancelThem => { const c = clash; setClash(null); if (!(await bk(c.patch)) || !cancelThem) return; let ok = true; for (const x of c.taken) ok = (await upd('bookings', x.id, cancelPatch(x))) && ok; if (ok) toast(t('Cancelled. You can put it back from Settings.')); };
  // ---- payment lines ----
  // A line is opened before it is written: its amount, its due date, whether the money came in and on which day.
  // "+ Payment" used to write a line at once, for everything not yet RECEIVED and due today: tapped twice it put the
  // rent on the stay twice, and Accounts listed both as still owed. A tick wrote today as the day the money came in,
  // with no way to change it, and money received is counted per month. A new line is now offered what no line covers
  // yet (the rule of the sheet opened from the Calendar), no due date is made up, and nothing is written before Save.
  const uncovered = lineOffer(b);   // of the rent, less an agency's commission (nobody owes it), less the lines: assistant/payments.js lineOffer
  const newPay = () => { setAdding('payment'); setForm({ id: null, label: lines.length ? 'Balance' : 'Deposit', amount: uncovered ? String(uncovered / 100) : '', due: '', got: false, received: T }); };
  // got: what a tap on the tick asks for (the other state than the saved one); without it the line opens as it is saved
  const editPay = (p, got) => { const L = lineOf(p); setAdding('payment'); setForm({ id: p.id, label: p.label, amount: String((L.amount || 0) / 100), due: L.due || '', got: got === undefined ? !!p.received : got, received: L.received || T }); };
  async function save() {
    try {
      if (adding === 'payment') {
        const c = parseMoney(form.amount);
        if (!(c > 0)) return toast(t('Put in an amount first'));
        if (form.got && !(form.received && form.received <= T)) return toast(t('Put in the day the money came in'));
        const line = { amount: c, due: form.due || null, received: form.got ? form.received : null };
        await db.update('bookings', b.id, { payments: form.id ? lines.map(x => x.id === form.id ? Object.assign({}, x, line) : x) : lines.concat([Object.assign({ id: crypto.randomUUID(), label: form.label }, line)]) });
      }
      if (adding === 'service') { if (!form.name) return toast(t('Give the service a name')); await db.insert('guest_services', { workspace_id: S.ws.id, booking_id: b.id, name: form.name, date: form.date || null, time: form.time || null, provider: form.provider || null, price_cents: parseMoney(form.price), cost_cents: parseMoney(form.cost), notes: form.notes || null, status: 'requested' }); }
      if (adding === 'event') { if (!form.name) return toast(t('Give the event a name')); const ev = await db.insert('stay_events', { workspace_id: S.ws.id, booking_id: b.id, name: form.name, date: form.date || null, start_time: form.start || null, end_time: form.end || null, location: form.location || null, notes: form.notes || null }); const lines = String(form.tasks || '').split('\n').map(s => s.trim()).filter(Boolean); if (lines.length) await db.insertMany('stay_tasks', lines.map((title, i) => ({ workspace_id: S.ws.id, booking_id: b.id, event_id: ev.id, phase: 'event', title, sort_order: i }))); }
      if (adding === 'request') { if (!form.text) return toast(t('What did they ask for?')); await db.insert('guest_requests', { workspace_id: S.ws.id, booking_id: b.id, text: form.text, assignee: form.assignee || null }); }
      if (adding === 'task-checkin' || adding === 'task-checkout') { if (!form.title) return toast(t('Give the task a name')); await db.insert('stay_tasks', { workspace_id: S.ws.id, booking_id: b.id, phase: adding.split('-')[1], title: form.title, assignee: form.assignee || null, sort_order: 99 }); }
      setAdding(null); setForm({}); toast(t('Saved'));
    } catch (e) { toast(plainErr(e)); }
  }
  const row = x => html`<div key=${x.id} class="row" style="padding:7px 0;align-items:center;gap:10px;">
    <button class="tick" aria-label="Done" onClick=${() => S.canWrite && done(x)} style=${'width:30px;height:30px;flex-shrink:0;border-radius:9px;border:1.5px solid ' + (x.status === 'completed' ? '#4E6E5D' : x.status === 'problem' ? '#A05A5A' : '#C9C0B2') + ';background:' + (x.status === 'completed' ? '#4E6E5D' : x.status === 'problem' ? '#FBF1F1' : '#FFFDF9') + ';color:' + (x.status === 'problem' ? '#A05A5A' : '#FBF8F2') + ';font-size:16px;font-weight:800;padding:0;'}>${x.status === 'completed' ? '✓' : x.status === 'problem' ? '!' : ''}</button>
    <div class="grow" style="min-width:0;"><div style=${'font-size:16px;' + (x.status === 'completed' ? 'color:#8A8177;text-decoration:line-through;' : '')}>${x.title}</div>${x.assignee || x.status === 'problem' ? html`<div class="muted" style="font-size:13px;">${x.status === 'problem' ? t('Problem') + (x.assignee ? ' · ' : '') : ''}${x.assignee || ''}</div>` : null}</div>
    ${S.canWrite && html`<button class="link" style="font-size:13px;" title=${t('Flag a problem')} onClick=${() => flag(x)}>${x.status === 'problem' ? t('Clear') : '!'}</button><button class="link" style="font-size:13px;" onClick=${() => { const a = prompt(t('Who does this?'), x.assignee || ''); if (a !== null) upd('stay_tasks', x.id, { assignee: a || null }); }}>${x.assignee ? '✎' : t('Who')}</button>`}
  </div>`;
  const taskList = (list, phase) => { const open = list.filter(x => x.status !== 'completed'), closed = list.filter(x => x.status === 'completed'); return html`${open.map(x => row(x))}${closed.length ? html`<button class="link" style="font-size:13px;padding:4px 0;" onClick=${() => setShowDone(!showDone)}>${showDone ? t('Hide') : t('Show')} ${closed.length} ${t('done')}</button>` : null}${showDone ? closed.map(x => row(x)) : null}
    ${S.canWrite && html`<div style="display:flex;gap:6px;margin-top:8px;"><button class="small" onClick=${() => { setAdding('task-' + phase); setForm({}); }}>+ ${t('Add task')}</button>${open.length ? html`<button class="small" onClick=${async () => { for (const x of open) await db.update('stay_tasks', x.id, { status: 'completed' }); }}>${t('All done')}</button>` : null}</div>`}`; };
  const nextStatus = { requested: 'booked', booked: 'confirmed', confirmed: 'delivered', delivered: 'delivered' };
  const nextReq = { received: 'assigned', assigned: 'in_progress', in_progress: 'completed', completed: 'completed' };

  return html`<${Sheet} title=${b.guest_name} onClose=${onClose} instant>
    <div style=${'margin:-6px 0 14px;padding:0 0 14px 14px;border-left:4px solid ' + (h.accent || '#2F5D74') + ';border-bottom:1px solid #E7E1D7;'}>
      <div style="display:flex;gap:12px;align-items:center;cursor:pointer;" onClick=${() => S.canWrite && setProfile(true)}>
        <div class="guest-avatar" style="width:48px;height:48px;border-radius:14px;">${avatar ? html`<img src=${avatar} alt="" style="width:100%;height:100%;object-fit:cover;" />` : (b.guest_name || '?').charAt(0).toUpperCase()}</div>
        <div class="grow" style="flex:1;min-width:0;overflow-wrap:anywhere;"><div style="font-size:16px;font-weight:700;">${h.name} · ${b.guest_count || '?'} ${t('guests')}${bd.guest && bd.guest.vip ? ' · VIP' : ''}</div><div class="muted" style="font-size:14px;">${ag ? ag.name : t(sourceLabel(b.source_channel))}${bd.guest && bd.guest.phone ? ' · ' + bd.guest.phone : ''}${bd.guest && bd.guest.email ? ' · ' + bd.guest.email : ''} · <u>${t('Guest profile')}</u></div></div>
        <${StatusPill} s=${st} />
      </div>
      ${bd.guest && bd.guest.preferences.some(p => p.severity === 'warning') ? html`<div class="strip amber" style="margin:10px 0 0;"><span>⚠ ${bd.guest.preferences.filter(p => p.severity === 'warning').map(p => p.value).join(' · ')}</span></div>` : null}
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
        <div><div class="label" style="font-size:13px;">${t('Check-in')}</div><div style="display:flex;gap:6px;"><input class="input" type="date" style="min-height:42px;min-width:0;flex:1;padding:0 8px;font-size:15px;" value=${b.arrival} disabled=${!S.canWrite} onChange=${e => moveDate('arrival', e.target)} /><input class="input" type="time" style="min-height:42px;min-width:0;max-width:110px;padding:0 8px;font-size:15px;" value=${tm(b.check_in_time || '15:00')} disabled=${!S.canWrite} onChange=${e => bk({ check_in_time: e.target.value })} /></div></div>
        <div><div class="label" style="font-size:13px;">${t('Check-out')}</div><div style="display:flex;gap:6px;"><input class="input" type="date" style="min-height:42px;min-width:0;flex:1;padding:0 8px;font-size:15px;" value=${b.departure} disabled=${!S.canWrite} onChange=${e => moveDate('departure', e.target)} /><input class="input" type="time" style="min-height:42px;min-width:0;max-width:110px;padding:0 8px;font-size:15px;" value=${tm(b.check_out_time || '11:00')} disabled=${!S.canWrite} onChange=${e => bk({ check_out_time: e.target.value })} /></div></div>
      </div>
      <p class="muted" style="margin:6px 0 0;font-size:14px;">${diff(b.arrival, b.departure)} ${t('nights')}${tv && tv.hours !== null ? ' · ' + (tv.hours <= 5 ? '⚠ ' : '') + tv.hours + 'h ' + t('turnover after') + ' ' + tv.prev.guest_name : ''}</p>
      ${S.canWrite && html`<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
        ${oneStatus(b)
          // the picker writes facts (status, checked in, checked out). Labels that follow from dates or payments are shown, not chosen.
          ? html`<select class="input" aria-label="Status" style="flex:1;min-width:176px;min-height:42px;font-size:15px;" value=${st} onChange=${e => pickStatus(e.target)}>${OPS_STATUS.filter(([v]) => SETTABLE_STAGES.includes(v) || v === st).map(([v, l]) => html`<option value=${v} disabled=${!SETTABLE_STAGES.includes(v)}>${t(l)}</option>`)}</select>`
          : html`<select class="input" aria-label="Status" style="flex:1;min-width:176px;min-height:42px;font-size:15px;" value=${st} onChange=${e => pickStatus(e.target)}>${OPS_STATUS.map(([v, l]) => html`<option value=${v}>${t(l)}</option>`)}</select>`}
        <select class="input" style="flex:1;min-width:176px;min-height:42px;font-size:15px;" value=${b.source_channel || 'direct'} onChange=${e => bk({ source_channel: e.target.value })}>${SOURCES.map(([v, l]) => html`<option value=${v}>${t(l)}</option>`)}</select>
        <button class="small" style="min-height:42px;" onClick=${() => open({ kind: 'booking_form', initial: { id: b.id } })}>${t('Edit booking')}</button>
      </div>`}
    </div>
    <div class="form" style="gap:12px;">
      <${Sec} title=${t('Money')} action=${owed > 0 ? html`<span class="warn" style="font-size:13px;">${fmt(owed)} ${owedWords}</span>` : b.status === 'cancelled' ? null : !b.friend && !b.rent_cents ? html`<span class="muted" style="font-size:13px;">${t('No rent set yet')}</span>` : html`<span style="font-size:13px;font-weight:800;color:#2E4F3E;">${b.friend ? t('Friends — no rent') : t('Paid in full')}</span>`}>
        ${b.friend ? null : html`<${Money} k=${t('Rent')} v=${fmt(b.rent_cents)} /><${Money} k=${t('Agency commission') + (b.commission_bps && applyBps(b.rent_cents, b.commission_bps) === b.commission_cents ? ' (' + b.commission_bps / 100 + '%)' : '')} v=${'−' + fmt(b.commission_cents)} />${exPrice ? html`<${Money} k=${t('Extras & services charged')} v=${fmt(exPrice)} />` : null}${exCost ? html`<${Money} k=${t('Extras & services cost')} v=${'−' + fmt(exCost)} />` : null}<${Money} k=${t('Net to you')} v=${fmt(b.rent_cents - b.commission_cents + exPrice - exCost)} strong />${depositsOn(S.bookings) ? null : html`<${Money} k=${t('Security deposit')} v=${b.deposit_cents ? fmt(b.deposit_cents) : t('none')} />`}`}
        ${!b.friend ? html`<div style="margin-top:10px;border-top:1px solid #F0EBE2;padding-top:8px;"><div style="display:flex;justify-content:space-between;align-items:center;"><span class="label">${t('Payments')} · ${fmt(received)} / ${fmt(b.rent_cents)}</span>${S.canWrite && html`<button class="small" style="flex:0 0 auto;white-space:nowrap;" onClick=${newPay}>+ ${t('Payment')}</button>`}</div>
          ${lines.map(p => { const L = lineOf(p); return html`<div key=${p.id} class="row" style="padding:7px 0;align-items:center;"><button class="tick" aria-label="Received" onClick=${() => S.canWrite && editPay(p, !p.received)} style=${'width:30px;height:30px;flex-shrink:0;border-radius:9px;border:1.5px solid ' + (p.received ? '#4E6E5D' : '#C9C0B2') + ';background:' + (p.received ? '#4E6E5D' : '#FFFDF9') + ';color:#FBF8F2;font-size:16px;font-weight:800;padding:0;'}>${p.received ? '✓' : ''}</button><div class="grow" style=${'min-width:0;' + (S.canWrite ? 'cursor:pointer;' : '')} onClick=${() => S.canWrite && editPay(p)}><div style="font-size:16px;">${p.label}</div><div class=${'muted' + (!p.received && L.due && L.due < T ? ' bad' : '')} style="font-size:13px;">${p.received ? t('Received') + ' ' + (L.received ? fmtDay(L.received) : '—') : t('Due') + ' ' + (L.due ? fmtDay(L.due) : '—') + (L.due && L.due < T ? ' · ' + t('overdue') : '')}${L.odd ? html` · <span class="warn" style="font-size:inherit;">${t('check this line')}</span>` : null}${S.canWrite ? html` · <u>${t('Edit')}</u>` : null}</div></div><button class="amt" style="border:none;background:none;padding:0;min-height:36px;" onClick=${() => S.canWrite && editPay(p)}>${fmt(L.amount)}</button></div>`; })}
          ${!lines.length ? html`<p class="muted" style="margin:6px 0 0;font-size:14px;">${t('No payment lines yet. Add a deposit and a balance.')}</p>` : null}</div>` : null}
      <//>
      <${DepositSection} S=${S} b=${b} toast=${toast} />
      <${Sec} title=${t('Check-in preparation')} count=${bd.checkin.filter(x => x.status === 'completed').length + '/' + bd.checkin.length}>${taskList(bd.checkin, 'checkin')}<//>
      <${Sec} title=${t('Check-out')} count=${bd.checkout.filter(x => x.status === 'completed').length + '/' + bd.checkout.length}>${taskList(bd.checkout, 'checkout')}<//>
      <${Sec} title=${t('Guest services and extras')} action=${S.canWrite && html`<button class="small" onClick=${() => { setAdding('service'); setForm({ date: b.arrival }); }}>+ ${t('Add')}</button>`}>
        ${bd.services.length ? bd.services.map(s => html`<div key=${s.id} class="row" style="padding:7px 0;align-items:center;"><span style="width:26px;text-align:center;">◆</span><div class="grow" style="min-width:0;"><div style="font-size:16px;font-weight:700;">${s.name}</div><div class="muted" style="font-size:13px;">${s.date ? fmtDay(s.date) : t('date not set')} ${tm(s.time)}${s.provider ? ' · ' + s.provider : ''}${s.price_cents ? ' · ' + fmt(s.price_cents) : ''}</div></div>${S.canWrite ? html`<button class="small" style="font-size:13px;" onClick=${() => upd('guest_services', s.id, { status: nextStatus[s.status] || 'booked' })}>${t(s.status)} →</button><button class="link" onClick=${() => setConfirmDel({ tbl: 'guest_services', id: s.id, label: s.name })}>×</button>` : html`<span class="tag">${t(s.status)}</span>`}</div>`) : html`<p class="muted" style="margin:0;font-size:14px;">${t('None. A chef, a boat, a transfer — booked for the guest, not an expense.')}</p>`}
      <//>
      <${Sec} title=${t('Events')} action=${S.canWrite && html`<button class="small" onClick=${() => { setAdding('event'); setForm({ date: b.arrival }); }}>+ ${t('Add')}</button>`}>
        ${bd.events.length ? bd.events.map(e => { const et = bd.tasks.filter(x => x.event_id === e.id); return html`<div key=${e.id} style="padding:7px 0;border-top:1px solid #F0EBE2;"><div style="display:flex;align-items:center;gap:8px;"><div class="grow" style="flex:1;min-width:0;"><div style="font-size:16px;font-weight:700;">★ ${e.name}</div><div class="muted" style="font-size:13px;">${e.date ? fmtFull(e.date) : ''} ${tm(e.start_time)}${e.end_time ? '–' + tm(e.end_time) : ''}${e.location ? ' · ' + e.location : ''}</div></div>${S.canWrite && html`<button class="small" style="font-size:13px;flex:0 0 auto;white-space:nowrap;" onClick=${async () => { const title = prompt(t('Task for this event')); if (title) await db.insert('stay_tasks', { workspace_id: S.ws.id, booking_id: b.id, event_id: e.id, phase: 'event', title, sort_order: et.length }); }}>+ ${t('Task')}</button><button class="link" onClick=${() => setConfirmDel({ tbl: 'stay_events', id: e.id, label: e.name })}>×</button>`}</div>${et.map(x => row(x))}</div>`; }) : html`<p class="muted" style="margin:0;font-size:14px;">${t('No events for this stay.')}</p>`}
      <//>
      <${Sec} title=${t('Guest requests')} action=${S.canWrite && html`<button class="small" onClick=${() => { setAdding('request'); setForm({}); }}>+ ${t('Add')}</button>`}>
        ${bd.requests.length ? bd.requests.map(r => html`<div key=${r.id} class="row" style="padding:7px 0;align-items:center;"><button class="tick" aria-label="Done" onClick=${() => S.canWrite && upd('guest_requests', r.id, { status: r.status === 'completed' ? 'received' : 'completed' })} style=${'width:30px;height:30px;flex-shrink:0;border-radius:9px;border:1.5px solid ' + (r.status === 'completed' ? '#4E6E5D' : '#C9C0B2') + ';background:' + (r.status === 'completed' ? '#4E6E5D' : '#FFFDF9') + ';color:#FBF8F2;font-size:16px;font-weight:800;padding:0;'}>${r.status === 'completed' ? '✓' : ''}</button><div class="grow" style="min-width:0;"><div style=${'font-size:16px;' + (r.status === 'completed' ? 'color:#8A8177;text-decoration:line-through;' : '')}>${r.text}</div><div class="muted" style="font-size:13px;">${fmtDay(r.requested_at.slice(0, 10))} · ${t(r.status.replace('_', ' '))}${r.assignee ? ' · ' + r.assignee : ''}</div></div>${S.canWrite && r.status !== 'completed' ? html`<button class="small" style="font-size:13px;" onClick=${() => upd('guest_requests', r.id, { status: nextReq[r.status] })}>→</button>` : null}</div>`) : html`<p class="muted" style="margin:0;font-size:14px;">${t('Nothing asked for yet.')}</p>`}
      <//>
      ${b.notes ? html`<${Sec} title=${t('Booking notes')}><p style="margin:0;font-size:15px;line-height:1.5;color:#3A342D;">${b.notes}</p><//>` : null}
    </div>
    ${adding && html`<div class="scrim" onClick=${closeOnOutside(() => setAdding(null))}><div class="sheet" style="max-height:80vh;">
      <div class="sheet-head"><h2>${t({ service: 'New service', event: 'New event', request: 'New guest request', 'task-checkin': 'Check-in task', 'task-checkout': 'Check-out task', payment: 'Payment' }[adding])}${adding === 'payment' && form.label ? ' · ' + form.label : ''}</h2><button class="small" onClick=${() => setAdding(null)}>${t('Close')}</button></div>
      <div class="form">
        ${adding === 'payment' && html`<${Field} label=${t('Amount')} hint=${String(form.amount || '').trim() && !(parseMoney(form.amount) > 0) ? t('Type the amount plainly, like 1.234,56') : null}><input class="input" inputmode="decimal" autoFocus=${!form.id} value=${form.amount || ''} onInput=${e => set('amount', e.target.value)} placeholder="2400" /><//>
          <${Field} label=${t('Due')} hint=${t('Leave the date empty if none is agreed.')}><input class="input" type="date" value=${form.due || ''} onInput=${e => set('due', e.target.value)} /><//>
          <${Field} label=${t('Has the money come in?')}><${Chips} options=${[{ value: false, label: t('Not yet') }, { value: true, label: t('Received') }]} value=${!!form.got} onChange=${x => set('got', x)} /><//>
          ${form.got ? html`<${Field} label=${t('Received on')}><input class="input" type="date" max=${T} value=${form.received || ''} onInput=${e => set('received', e.target.value)} /><//>` : null}`}
        ${adding === 'service' && html`<${Field} label=${t('Service')}><input class="input" autoFocus value=${form.name || ''} onInput=${e => set('name', e.target.value)} placeholder="Private chef" /><//>
          <div class="pair"><${Field} label=${t('Date')}><input class="input" type="date" value=${form.date || ''} onInput=${e => set('date', e.target.value)} /><//><${Field} label=${t('Time')}><input class="input" type="time" value=${form.time || ''} onInput=${e => set('time', e.target.value)} /><//></div>
          <${Field} label=${t('Provider')}><input class="input" value=${form.provider || ''} onInput=${e => set('provider', e.target.value)} placeholder="Marc Vidal" /><//>
          <div class="pair"><${Field} label=${t('Charged to guest')}><input class="input" inputmode="decimal" value=${form.price || ''} onInput=${e => set('price', e.target.value)} placeholder="600" /><//><${Field} label=${t('Costs you')}><input class="input" inputmode="decimal" value=${form.cost || ''} onInput=${e => set('cost', e.target.value)} placeholder="400" /><//></div>
          <p class="muted" style="margin:0;">${t('This is a service for the guest, not an expense. When you actually pay the provider, record that in Accounts.')}</p>`}
        ${adding === 'event' && html`<${Field} label=${t('Event')}><input class="input" autoFocus value=${form.name || ''} onInput=${e => set('name', e.target.value)} placeholder="Birthday dinner" /><//>
          <${Field} label=${t('Date')}><input class="input" type="date" value=${form.date || ''} onInput=${e => set('date', e.target.value)} /><//>
          <div class="pair"><${Field} label=${t('Start')}><input class="input" type="time" value=${form.start || ''} onInput=${e => set('start', e.target.value)} /><//><${Field} label=${t('End')}><input class="input" type="time" value=${form.end || ''} onInput=${e => set('end', e.target.value)} /><//></div>
          <${Field} label=${t('Location')}><input class="input" value=${form.location || ''} onInput=${e => set('location', e.target.value)} placeholder="Terrace" /><//>
          <${Field} label=${t('Preparation tasks (one per line)')}><textarea class="input" value=${form.tasks || ''} onInput=${e => set('tasks', e.target.value)} placeholder=${'Confirm chef\nConfirm menu\nPrepare table\nOrder flowers'}></textarea><//>`}
        ${adding === 'request' && html`<${Field} label=${t('What did they ask for?')}><input class="input" autoFocus value=${form.text || ''} onInput=${e => set('text', e.target.value)} placeholder="Two extra towels" /><//><${Field} label=${t('Who handles it')}><input class="input" value=${form.assignee || ''} onInput=${e => set('assignee', e.target.value)} placeholder="Marisol" /><//>`}
        ${(adding === 'task-checkin' || adding === 'task-checkout') && html`<${Field} label=${t('Task')}><input class="input" autoFocus value=${form.title || ''} onInput=${e => set('title', e.target.value)} /><//><${Field} label=${t('Who')}><input class="input" value=${form.assignee || ''} onInput=${e => set('assignee', e.target.value)} /><//>`}
        <button class="btn primary" onClick=${save}>${t('Save')}</button>
        ${adding === 'payment' && form.id ? html`<button class="btn danger" onClick=${() => { const p = lines.find(x => x.id === form.id); if (p) { const L = lineOf(p); setConfirmDel({ pay: p.id, label: p.label + ' ' + fmt(L.amount), got: L.received ? L.amount : 0 }); } }}>${t('Remove this line')}</button>` : null}
      </div></div></div>`}
    ${profile && html`<${GuestProfile} S=${S} booking=${b} onClose=${() => setProfile(false)} toast=${toast} />`}
    ${confirmDel && html`<${Confirm} title=${t('Remove') + ' “' + confirmDel.label + '”?'} lines=${confirmDel.pay ? [t('This payment line is taken off the stay.')].concat(confirmDel.got ? [t('It was marked as received. Money received goes down by') + ' ' + fmt(confirmDel.got) + '.'] : []) : [t('It is taken off this stay.')]} confirmLabel=${t('Yes, remove it')} danger onClose=${() => setConfirmDel(null)}
      onConfirm=${async () => { if (confirmDel.pay) { if (await bk({ payments: lines.filter(x => x.id !== confirmDel.pay) })) { setAdding(null); setForm({}); toast(t('Payment line removed')); } } else await db.remove(confirmDel.tbl, confirmDel.id); setConfirmDel(null); }} />`}
    ${cancelAsk && html`<${Confirm} title=${t('Cancel') + ' ' + b.guest_name + '?'} danger confirmLabel=${t('Yes, cancel it')} onClose=${() => setCancelAsk(false)} onConfirm=${cancelStay}
      lines=${[!b.friend && b.rent_cents && INCOME_STATUS.includes(b.status) ? fmt(b.rent_cents) + ' ' + t('of rent comes off the calendar and out of your income.') : t('It comes off the calendar.')].concat(received ? [fmt(received) + ' ' + t('has already been received. You would owe that back.')] : [])}
      note=${t('It is not deleted. You can put it back from Settings.')} />`}
    ${clash && html`<${ClashSheet} S=${S} clashes=${clash.taken} arrival=${clash.arrival} departure=${clash.departure} onAlongside=${() => answerClash(false)} onReplace=${() => answerClash(true)} onBack=${() => setClash(null)} />`}
  <//>`;
}

// ---------- guest profile (the person) ----------
export function GuestProfile({ S, booking, onClose, toast }) {
  const b = booking;
  const g0 = guestFor(S, b);
  const [v, setV] = useState({ name: g0 ? g0.name : (b.guest_name || ''), email: g0 && g0.email || '', phone: g0 && g0.phone || '', vip: !!(g0 && g0.vip), notes: g0 && g0.notes || '' });
  const [file, setFile] = useState(null); const [preview, setPreview] = useState(null);
  const [pref, setPref] = useState({ key: 'diet', value: '', severity: 'info' });
  useEffect(() => { if (g0 && g0.photo_path) db.signedUrl(g0.photo_path).then(setPreview); }, [g0 && g0.photo_path]);
  const set = (k, val) => setV(x => Object.assign({}, x, { [k]: val }));
  async function save() {
    if (!v.name.trim()) return toast(t('Give the guest a name'));
    try {
      const row = { name: v.name.trim(), email: v.email || null, phone: v.phone || null, vip: v.vip, notes: v.notes || null };
      if (file) { try { const shr = await shrinkImage(file, 800); row.photo_path = await db.uploadFile(S.ws.id, 'guests', shr.blob); } catch (e) { toast(t('Photo not saved') + ': ' + e.message); } }
      let g = g0;
      const write = async r => { if (g) await db.update('guests', g.id, r); else g = await db.insert('guests', Object.assign({ workspace_id: S.ws.id, preferences: [] }, r)); };
      try { await write(row); } catch (e) { if (/photo_path/.test(e.message)) { delete row.photo_path; await write(row); toast(t('Saved without the photo — run ops.sql in Supabase once to enable photos')); } else throw e; }
      if (b.guest_id !== g.id || b.guest_name !== v.name.trim()) await db.update('bookings', b.id, { guest_id: g.id, guest_name: v.name.trim() });
      // every other booking under the same name gets linked too, so the assistant sees one person
      for (const ob of S.bookings.filter(x => x.id !== b.id && !x.guest_id && (x.guest_name || '').toLowerCase() === v.name.trim().toLowerCase())) await db.update('bookings', ob.id, { guest_id: g.id }).catch(() => {});
      toast(t('Saved')); onClose();
    } catch (e) { toast(plainErr(e)); }
  }
  const prefs = g0 ? (g0.preferences || []) : [];
  return html`<${Sheet} title=${t('Guest profile')} onClose=${onClose}>
    <div class="form">
      <div style="display:flex;gap:14px;align-items:center;">
        <label class="guest-avatar">${preview ? html`<img src=${preview} alt="" style="width:100%;height:100%;object-fit:cover;" />` : (v.name || '?').charAt(0).toUpperCase()}<input type="file" accept="image/*" style="display:none;" onChange=${e => { const f = e.target.files[0]; if (f) { setFile(f); setPreview(URL.createObjectURL(f)); } }} /></label>
        <div class="grow" style="flex:1;"><input class="input" value=${v.name} onInput=${e => set('name', e.target.value)} placeholder=${t('Guest name')} /><p class="muted" style="margin:6px 0 0;font-size:14px;">${t('Tap the square to add a photo')}</p></div>
      </div>
      <${Field} label=${t('Email')}><input class="input" type="email" value=${v.email} onInput=${e => set('email', e.target.value)} /><//><${Field} label=${t('Phone / WhatsApp')}><input class="input" value=${v.phone} onInput=${e => set('phone', e.target.value)} placeholder="+34 …" /><//>
      <${Field} label=${t('Status')}><${Chips} options=${[{ value: false, label: t('Regular guest') }, { value: true, label: 'VIP' }]} value=${v.vip} onChange=${x => set('vip', x)} /><//>
      <${Field} label=${t('Notes about this person')}><textarea class="input" value=${v.notes} onInput=${e => set('notes', e.target.value)} placeholder=${t('Who they are, how they like things done')}></textarea><//>
      <section class="card"><h3 class="eyebrow" style="margin-bottom:6px;">${t('Preferences and requirements')}</h3>
        ${prefs.length ? prefs.map((p, i) => html`<div key=${i} class="row" style="padding:6px 0;align-items:center;"><span style=${'width:26px;text-align:center;' + (p.severity === 'warning' ? 'color:#8A3A3A;font-weight:800;' : '')}>${p.severity === 'warning' ? '⚠' : '•'}</span><div class="grow" style="font-size:15px;"><b>${t((PREF_KEYS.find(k => k[0] === p.key) || ['', p.key])[1])}:</b> ${p.value}</div>${S.canWrite && html`<button class="link" onClick=${() => removePreference(S, g0, i)}>${t('Remove')}</button>`}</div>`) : html`<p class="muted" style="margin:0 0 8px;">${t('Nothing yet — allergies, diet, children, preferred bedroom, birthdays.')}</p>`}
        <${Chips} options=${PREF_KEYS.map(([value, label]) => ({ value, label: t(label) }))} value=${pref.key} onChange=${k => setPref(x => Object.assign({}, x, { key: k, severity: k === 'allergy' ? 'warning' : x.severity }))} />
        <div class="pair" style="margin-top:8px;"><input class="input" value=${pref.value} onInput=${e => setPref(x => Object.assign({}, x, { value: e.target.value }))} placeholder=${t('e.g. severe nut allergy')} onKeyDown=${async e => { if (e.key === 'Enter' && pref.value.trim()) { await savePreference(S, b, pref); setPref(x => Object.assign({}, x, { value: '' })); } }} /><button class="btn" style="flex:0 0 auto;min-height:48px;" disabled=${!pref.value.trim()} onClick=${async () => { await savePreference(S, b, pref); setPref(x => Object.assign({}, x, { value: '' })); toast(t('Saved')); }}>${t('Add')}</button></div>
        <${Chips} options=${[{ value: 'info', label: t('Good to know') }, { value: 'warning', label: t('Must not miss') }]} value=${pref.severity} onChange=${s => setPref(x => Object.assign({}, x, { severity: s }))} />
      </section>
      <button class="btn primary" onClick=${save}>${t('Save guest')}</button>
    </div>
  <//>`;
}

// ---------- guest preferences (belong to the person) ----------
export async function savePreference(S, bookingOrName, pref) {
  const name = typeof bookingOrName === 'string' ? bookingOrName : (bookingOrName.guest_name || '');
  let g = typeof bookingOrName === 'string' ? (() => { const ctx = { guests: (S.guests || []).map(x => ({ id: x.id, label: x.name, aliases: [x.name.toLowerCase()].concat(x.name.toLowerCase().split(/\s+/)) })) }; const r = coreResolve(name, 'guest', ctx); return r.id ? (S.guests || []).find(x => x.id === r.id) : null; })() : guestFor(S, bookingOrName);
  if (!g) g = await db.insert('guests', { workspace_id: S.ws.id, name, preferences: [] });
  const prefs = (g.preferences || []).filter(p => !(p.key === pref.key && p.value.toLowerCase() === pref.value.toLowerCase()));
  prefs.push({ key: pref.key || 'other', value: pref.value, severity: pref.severity || (pref.key === 'allergy' ? 'warning' : 'info') });
  await db.update('guests', g.id, { preferences: prefs, vip: pref.key === 'vip' ? true : g.vip });
  if (typeof bookingOrName !== 'string' && bookingOrName.guest_id !== g.id) await db.update('bookings', bookingOrName.id, { guest_id: g.id });
  return g;
}
export async function removePreference(S, g, idx) { await db.update('guests', g.id, { preferences: (g.preferences || []).filter((_, i) => i !== idx) }); }

// ---------- Settings → villa default tasks ----------
export function DefaultTasksSettings({ S, toast }) {
  const [houseId, setHouseId] = useState(S.activeHouse !== 'all' ? S.activeHouse : (openVillas(S.houses)[0] || {}).id);   // a closed villa takes no new stay: no checklist to set
  const [draft, setDraft] = useState({ checkin: '', checkout: '' });
  const list = phase => (S.house_default_tasks || []).filter(d => d.house_id === houseId && d.phase === phase).sort((a, b) => a.sort_order - b.sort_order);
  const add = async phase => { const title = draft[phase].trim(); if (!title) return; try { await db.insert('house_default_tasks', { workspace_id: S.ws.id, house_id: houseId, phase, title, sort_order: list(phase).length + 1 }); setDraft(d => Object.assign({}, d, { [phase]: '' })); } catch (e) { toast(plainErr(e)); } };
  const seed = async () => { const ci = ['Clean house', 'Prepare beds', 'Prepare towels', 'Check pool', 'Check AC', 'Check Wi-Fi', 'Prepare welcome amenities', 'Final inspection'], co = ['Guest checked out', 'Villa inspection', 'Damage check', 'Inventory check', 'Collect laundry', 'Cleaning', 'Maintenance check']; try { await db.insertMany('house_default_tasks', ci.map((title, i) => ({ workspace_id: S.ws.id, house_id: houseId, phase: 'checkin', title, sort_order: i + 1 })).concat(co.map((title, i) => ({ workspace_id: S.ws.id, house_id: houseId, phase: 'checkout', title, sort_order: i + 1 })))); toast(t('Standard tasks added')); } catch (e) { toast(plainErr(e)); } };
  const Block = ({ phase, title }) => html`<section class="card"><h3 class="eyebrow" style="margin-bottom:6px;">${title}</h3>
    ${list(phase).map(d => html`<div key=${d.id} class="row" style="padding:8px 0;align-items:center;"><div class="grow" style="font-size:16px;">${d.title}</div>${S.canWrite && html`<button class="link" onClick=${() => db.remove('house_default_tasks', d.id).catch(e => toast(e.message))}>${t('Remove')}</button>`}</div>`)}
    ${!list(phase).length && html`<p class="muted" style="margin:0 0 8px;">${t('None yet.')}</p>`}
    ${S.canWrite && html`<div class="pair" style="margin-top:8px;"><input class="input" placeholder=${t('New task')} value=${draft[phase]} onInput=${e => setDraft(x => Object.assign({}, x, { [phase]: e.target.value }))} onKeyDown=${e => { if (e.key === 'Enter') add(phase); }} /><button class="btn" style="flex:0 0 auto;min-height:48px;" onClick=${() => add(phase)}>${t('Add')}</button></div>`}
  </section>`;
  return html`<section class="card"><h3 class="eyebrow">${t('Default operational tasks')}</h3><p class="muted" style="margin:0 0 10px;">${t('Copied onto every new booking for that villa. Edit the copy on the stay if one booking is different.')}</p>
    <${Chips} scroll options=${openVillas(S.houses).map(h => ({ value: h.id, label: h.short_name }))} value=${houseId} onChange=${setHouseId} />
    ${!list('checkin').length && !list('checkout').length && S.canWrite ? html`<button class="btn soft block" style="margin-top:10px;" onClick=${seed}>${t('Add the standard check-in and check-out tasks')}</button>` : null}
  </section>
  ${Block({ phase: 'checkin', title: t('Check-in tasks') })}
  ${Block({ phase: 'checkout', title: t('Check-out tasks') })}`;
}

// contact details for a guest (from the assistant's remember_contact card or the profile)
export async function saveContact(S, guestId, patch) { const g = (S.guests || []).find(x => x.id === guestId); if (!g) return null; const row = {}; if (patch.email) row.email = patch.email; if (patch.phone) row.phone = patch.phone; return db.update('guests', g.id, row); }
