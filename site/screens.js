// Today, Calendar, To do, Accounts.
import { html } from './h.js?v9ydwmzzgi';
import { useState, useEffect, useRef } from 'preact/hooks';
import { CATS, cat, fmt, addDays, diff, fmtDay, fmtFull, monName, monthEnd, pad, tint, guestColor, shortName, periodRange, csvForExpenses, download, quickParse, today, barPct, INCOME_STATUS, moneyFigures, owedStays } from './lib.js?v9ydwmzzgi';
import { Chips, KpiRows, DateField, fitText } from './ui.js?v9ydwmzzgi';
import { clashesFor, statusWord } from './forms.js?v9ydwmzzgi';
import * as db from './db.js?v9ydwmzzgi';
import { turnoverFor, stayBundle } from './ops.js?v9ydwmzzgi';
import { t, tr } from './i18n.js?v9ydwmzzgi';
import { DepositsCard, DepositAlerts } from './deposit-ui.js?v9ydwmzzgi';
import { isClosed, openVillas, villaOfPeriod } from './villas.js?v9ydwmzzgi';
// a payment line read as the sums read it (Still owed: an amount that is no number, a day that is no day)
import { lineOf } from './assistant/totals.js';
import { typedName } from './assistant/owner.js';
function plainErr(e) { const m = String(e && e.message || e); if (/bookings_check|departure/i.test(m)) return t('The last night must come after the first night.'); if (/row-level security|permission/i.test(m)) return t('You can look but not change things here — ask the owner for edit rights.'); return m; }

const live = list => list.filter(x => !x.deleted_at);
const scopeH = (S, x) => S.activeHouse === 'all' || x.house_id === S.activeHouse;
const houseOf = (S, id) => S.houses.find(h => h.id === id);

// Phase 2: the money figures come from get_totals() in the database, the same function the assistant reads, so the
// screen and the assistant cannot disagree. Until migration 040 has run (schema below 40) the sums made in the browser
// are shown. "local" is { revenue, comm, exp, received } as the browser adds them up (lib.js moneyFigures), by the same
// rules as get_totals(), so these four do not change on the day 040 runs (tests/owed-040.test.mjs). Net does: the
// database adds the extras to it (header of 040_totals.sql, point 1).
const totalsSeen = new Map(); // the last answer per period and villa, so a screen never flashes other numbers while it asks again
function useTotals(S, from, to, house, local) {
  const on = (S.schema || 0) >= 40;
  const key = [S.ws.id, from, to, house || ''].join('|');
  const [got, setGot] = useState({ key, totals: totalsSeen.get(key) || null, failed: false });
  // ask again whenever something that feeds a total changes on this device
  const mark = [key, local.revenue, local.comm, local.exp, local.received,
    S.bookings.reduce((n, b) => n + (b.extras || []).length + (b.payments || []).length + String(b.status || '').length + (b.deleted_at ? 1 : 0), 0),
    (S.guest_services || []).reduce((n, x) => n + (x.price_cents || 0) + (x.cost_cents || 0) + 1, 0)].join('|');
  useEffect(() => {
    if (!on) return;
    let alive = true;
    db.rpc('get_totals', { p_workspace: S.ws.id, p_from: from, p_to: to, p_house: house || null, p_group: 'none' })
      .then(r => { if (!r || !r.totals) throw new Error('no totals'); totalsSeen.set(key, r.totals); if (alive) setGot({ key, totals: r.totals, failed: false }); })
      .catch(() => { if (alive) setGot({ key, totals: null, failed: true }); });
    return () => { alive = false; };
  }, [mark, on]);
  const browser = { revenue: local.revenue, comm: local.comm, exp: local.exp, received: local.received, extrasIn: 0, extrasOut: 0, net: local.revenue - local.comm - local.exp, fromDb: false };
  if (!on) return browser;
  const tt = got.key === key ? got.totals : (totalsSeen.get(key) || null);
  if (tt) return { revenue: tt.booked_cents, comm: tt.commission_cents, exp: tt.expenses_cents, received: tt.received_cents, extrasIn: tt.extras_price_cents || 0, extrasOut: tt.extras_cost_cents || 0, net: tt.net_cents, fromDb: true };
  // the database could not be asked (no connection): the browser's own sums, which leave extras out
  if (got.key === key && got.failed) return browser;
  return { pending: true };
}
const moneyRows = (k, L) => k.pending ? [{ label: L.income, value: '…' }, { label: t('Money received'), value: '…', soft: true }, { label: L.comm, value: '…', soft: true }, { label: L.exp, value: '…', soft: true }, { label: t('Net'), value: '…', style: 'font-size:36px;' }] : [{ label: L.income, value: fmt(k.revenue) }, { label: t('Money received'), value: fmt(k.received), soft: true }, { label: L.comm, value: '−' + fmt(k.comm), soft: true }]
  .concat(k.extrasIn || k.extrasOut ? [{ label: t('Extras charged to guests'), value: fmt(k.extrasIn), soft: true }, { label: t('Extras cost'), value: '−' + fmt(k.extrasOut), soft: true }] : [])
  .concat([{ label: L.exp, value: '−' + fmt(k.exp), soft: true }, { label: t('Net'), value: fmt(k.net), style: 'font-size:36px;' }]);

// ---------- Today ----------
export function Today({ S, open, setTab, toast }) {
  const T = today();
  const bk = live(S.bookings).filter(b => scopeH(S, b) && b.status !== 'cancelled' && b.source !== 'income');
  const inStay = bk.filter(b => b.arrival <= T && b.departure > T && ['confirmed', 'in_stay'].includes(b.status));
  const next = bk.filter(b => ['option', 'confirmed'].includes(b.status) && b.arrival > T).sort((a, b) => a.arrival < b.arrival ? -1 : 1)[0];
  // A guest who leaves today is still there in the morning. Today used to say "empty today" and "No departures ahead"
  // on the morning of a check-out, and it named an option nobody had confirmed as the next departure.
  const leaving = bk.filter(b => b.departure === T && ['confirmed', 'in_stay'].includes(b.status));
  // nobody in: the departure of the next confirmed stay ("Next arrival 5 Dec · Petrov family" stood beside "Nothing booked")
  const dep = leaving.concat(inStay).sort((a, b) => a.departure < b.departure ? -1 : 1)[0] || bk.filter(b => b.status === 'confirmed' && b.arrival > T).sort((a, b) => a.departure < b.departure ? -1 : 1)[0];
  const r = periodRange('this_month', T);
  const hsT = S.activeHouse === 'all' ? null : S.activeHouse;
  // The same figures as Accounts and the database (lib.js moneyFigures, the rules of migration 040). Today left out the
  // money received that belongs to no stay, which Accounts counts in "Income booked" (fault 30, James 5 December 2026).
  const { revenue, comm, exp, received: receivedT } = moneyFigures(S.bookings, S.expenses, r.from, r.to, hsT);
  const k = useTotals(S, r.from, r.to, hsT, { revenue, comm, exp, received: receivedT });
  const tasks = live(S.tasks).filter(t => scopeH(S, t) && t.status === 'open' && t.due && t.due <= T).sort((a, b) => a.due < b.due ? -1 : 1);
  const review = live(S.expenses).filter(e => scopeH(S, e) && e.needs_review).length;
  const house = houseOf(S, S.activeHouse);
  const name = house ? house.name : 'All villas';
  const hero = house || openVillas(S.houses)[0] || S.houses[0];
  const [heroUrl, setHeroUrl] = useState(null);
  useEffect(() => { if (hero && hero.photo_path) db.signedUrl(hero.photo_path).then(setHeroUrl); else setHeroUrl(null); }, [hero && hero.photo_path]);
  const hour = new Date().getHours();
  const hi = t(hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');
  const first = typedName(S.user);   // the name he typed (site/assistant/owner.js), never a guess
  return html`
    <section class="hero" style=${'background-color:' + ((hero && hero.accent) || '#1C1A17') + ';' + (heroUrl ? 'background-image:url(' + heroUrl + ');' : '')}>
      ${heroUrl ? html`<div class="hero-shade"></div>` : null}
      <div class="hero-body">
        <div class="hero-title">${first ? hi + ', ' + first : hi}</div>
        <div class="hero-sub">${leaving.length || inStay.length ? leaving.map(b => b.guest_name + ' ' + t('leaves') + ' ' + (houseOf(S, b.house_id) || {}).short_name + ' ' + t('today')).concat(inStay.map(b => b.guest_name + ' ' + t('at') + ' ' + (houseOf(S, b.house_id) || {}).short_name)).join('; ') : (S.activeHouse === 'all' ? t('All villas are empty today') : name + ' ' + t('is empty today'))}</div>
      </div>
    </section>
    ${inStay.length ? html`<section class="card"><h2 class="eyebrow">${S.activeHouse === 'all' ? t('In the villas now') : t('In the villa now')}</h2>
      ${inStay.map(b => { const h = houseOf(S, b.house_id) || {}; return html`<div key=${b.id} style="display:flex;gap:12px;align-items:flex-start;cursor:pointer;padding:6px 0;" onClick=${() => open({ kind: 'booking', id: b.id })}>
        <span class="dot" style=${'margin-top:6px;background:' + h.accent}></span>
        <div class="grow" style="flex:1;min-width:0;"><div style="font-size:17px;font-weight:700;">${b.guest_name}${b.friend ? ' · friends' : ''}</div><div class="muted">${h.short_name || h.name} · ${b.guest_count || '?'} guests · <span style="white-space:nowrap;">leaves ${fmtDay(b.departure)}</span></div></div>
        <div style="text-align:right;"><div style="font-family:'Instrument Serif',serif;font-size:21px;">Day ${diff(b.arrival, T) + 1}</div><div style="font-size:12px;color:#8A8177;">of ${diff(b.arrival, b.departure)}</div></div>
      </div>`; })}
    </section>` : null}
    <div class="pair">
      <div class="card" style="padding:14px;"><div class="eyebrow" style="font-size:12px;margin-bottom:6px;">Next arrival</div><div style="font-size:17px;font-weight:700;">${next ? fmtDay(next.arrival) + ' · in ' + diff(T, next.arrival) + ' days' : 'Nothing booked'}</div><div class="muted" style="font-size:14px;">${next ? html`${next.guest_name}${next.status === 'option' ? ' (option)' : ''}<br />${(houseOf(S, next.house_id) || {}).short_name}` : 'No arrivals ahead'}</div></div>
      <div class="card" style="padding:14px;"><div class="eyebrow" style="font-size:12px;margin-bottom:6px;">Next departure</div><div style="font-size:17px;font-weight:700;">${dep ? fmtDay(dep.departure) + ' · ' + (dep.departure === T ? t('today') : 'in ' + diff(T, dep.departure) + ' days') : 'Nothing booked'}</div><div class="muted" style="font-size:14px;">${dep ? html`${dep.guest_name}<br />${(houseOf(S, dep.house_id) || {}).short_name}` : 'No departures ahead'}</div></div>
    </div>
    ${/* Operations for the stays of today and the next two days: below the greeting and the next arrival, not on top */ null}
    ${(() => { const opsB = live(S.bookings).filter(b => scopeH(S, b) && b.status !== 'cancelled' && b.source !== 'income' && b.arrival <= addDays(T, 2) && b.departure >= T).map(b => { const bd = stayBundle(S, b); const tv = turnoverFor(S, b); const cin = b.arrival >= T ? bd.checkin.filter(x => x.status !== 'completed').length : 0, cout = b.departure <= addDays(T, 1) ? bd.checkout.filter(x => x.status !== 'completed').length : 0; return { b, cin, cout, pend: cin + cout, req: bd.requests.filter(r => r.status !== 'completed').length, tv }; }).filter(x => x.pend || x.req || (x.tv && x.tv.hours !== null && x.tv.hours <= 5)); return opsB.length ? html`<section class="card" style="cursor:pointer;" onClick=${() => setTab('ops')}><h2 class="eyebrow">${t('Operations today')}</h2>${opsB.slice(0, 4).map(x => html`<div key=${x.b.id} class="row" style="padding:8px 0;"><span class="dot" style=${'margin-top:6px;background:' + ((houseOf(S, x.b.house_id) || {}).accent || '#2F5D74')}></span><div class="grow"><div style="font-size:16px;font-weight:700;">${x.b.guest_name}</div><div class="muted">${[x.cin ? x.cin + ' ' + t(x.cin === 1 ? 'check-in task open' : 'check-in tasks open') : '', x.cout ? x.cout + ' ' + t(x.cout === 1 ? 'check-out task open' : 'check-out tasks open') : '', x.req ? x.req + ' ' + t(x.req === 1 ? 'request open' : 'requests open') : ''].filter(Boolean).join(' · ')}${x.tv && x.tv.hours !== null && x.tv.hours <= 5 ? ' · ⚠ ' + x.tv.hours + 'h ' + t('turnover') : ''}</div></div></div>`)}<p style="margin:8px 0 0;font-size:14px;font-weight:700;color:#5F5850;">${t('Open Operations')}</p></section>` : null; })()}
    <section class="card"><h2 class="eyebrow" style="margin-bottom:4px;">This month</h2><p class="muted" style="margin:0 0 14px;font-size:13px;">${r.label} · ${name}</p>
      <${KpiRows} rows=${moneyRows(k, { income: 'Income booked', comm: 'Agency commission', exp: 'Expenses' })} />
    </section>
    <section class="card"><h2 class="eyebrow">Due today and overdue</h2>
      ${tasks.length ? tasks.map(t => html`<${TaskRow} key=${t.id} S=${S} t=${t} toast=${toast} compact />`) : html`<p class="muted" style="margin:0;">Nothing due today. Tap To do to add something.</p>`}
    </section>
    <${DepositAlerts} S=${S} open=${open} />
    ${review ? html`<section class="card" style="background:#FBF4E7;border-color:#E8D9B8;cursor:pointer;" onClick=${() => setTab('money')}><h2 class="eyebrow" style="color:#8A6A2A;margin-bottom:6px;">Needs your review</h2><p style="margin:0;font-size:16px;color:#4A3F28;">${review} ${review === 1 ? 'expense needs' : 'expenses need'} checking</p><p style="margin:8px 0 0;font-size:14px;font-weight:700;color:#8A6A2A;">Open in Accounts</p></section>` : null}
    ${S.canWrite && html`<button class="btn primary" onClick=${() => setTab('chat')}>Add something</button><p class="muted" style="margin:-6px 0 0;text-align:center;font-size:13px;">Speak, type, or photograph a document</p>`}`;
}

// ---------- Calendar ----------
// One calendar per villa (James, 1 December 2026). The grid that mixed all villas put up to three guests of three
// villas on one day ("+2"), and a stay tapped in on it went to the first villa without saying so. With "All villas"
// chosen the villas now stand one under the other, each with its own month; a stay tapped in on a villa's grid is a
// stay of that villa.
// The stays and the two figures of one villa in one month. The same rule as before, per villa: nights with a stay that
// is an option or better, and the rent of the stays that count as income and arrive in this month.
function villaMonth(S, houseId, month) {
  const [y, mo] = month.split('-').map(Number);
  const first = month + '-01', after = addDays(monthEnd(y, mo), 1), daysIn = Number(monthEnd(y, mo).slice(8));
  const bk = live(S.bookings).filter(b => b.house_id === houseId && b.status !== 'cancelled' && b.source !== 'income');
  const monthBk = bk.filter(b => b.arrival < after && b.departure > first).sort((a, b) => a.arrival < b.arrival ? -1 : 1);
  let occ = 0;
  for (let i = 0; i < daysIn; i++) { const iso = addDays(first, i); if (monthBk.some(b => ['option', 'confirmed', 'in_stay', 'completed'].includes(b.status) && b.arrival <= iso && b.departure > iso)) occ++; }
  // "Income booked" of this villa for this month, as on Today and Accounts (moneyFigures): money received that belongs to
  // no stay, on its day, is in it (fault 30); it takes no night and is not listed as a stay
  const rev = moneyFigures(S.bookings, [], first, monthEnd(y, mo), houseId).revenue;
  return { y, mo, first, after, daysIn, bk, monthBk, occ, rev };
}
// the look of a stay in its villa's colour: the same shades as its days on the grid
const stayShade = (b, acc, T) => b.status === 'in_stay' || (b.status === 'confirmed' && b.arrival <= T && b.departure > T) ? 'background:' + acc + ';'
  : b.status === 'confirmed' ? 'background:' + tint(acc, 0.24) + ';border:1px solid ' + tint(acc, 0.45) + ';'
  : b.status === 'option' ? 'background:' + tint(acc, 0.08) + ';border:1.5px dashed ' + acc + ';'
  : b.status === 'completed' ? 'background:' + tint(acc, 0.13) + ';' : 'background:#F2EEE7;border:1px dotted #8A8177;';
function VillaMonth({ S, house, month, sel, setSel, open, named, legend }) {
  const T = today();
  const { y, mo, first, after, daysIn, bk, monthBk, occ, rev } = villaMonth(S, house.id, month);
  const gridStart = addDays(first, -((new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7));
  const mine = sel && sel.house === house.id ? sel : null;      // the first night already tapped, if it was tapped in this villa
  function tap(iso, staying, leaving, inM) {
    if (!mine) {
      if (!inM) return;
      // A night somebody sleeps here opens that stay. A free night starts a new one, and so does the day a guest
      // leaves: the next guest usually arrives that same day. (Someone who may only look gets the leaving guest.)
      const hit = staying.length ? staying : (S.canWrite ? [] : leaving);
      if (hit.length) { open({ kind: 'booking', id: hit[0].id }); return; }
      if (S.canWrite && !isClosed(house)) setSel({ house: house.id, start: iso });   // a closed villa takes no new stay
      return;
    }
    if (iso < mine.start) { if (inM) setSel({ house: house.id, start: iso }); return; }
    const arrival = mine.start, departure = addDays(iso, 1); setSel(null);
    const cl = clashesFor(S.bookings, house.id, arrival, departure, null);
    if (cl.length) open({ kind: 'clash', arrival, departure, clashes: cl, house_id: house.id }); else open({ kind: 'booking_form', initial: { arrival, departure, house_id: house.id } });
  }
  const rows = [];
  for (let w = 0; w < 6; w++) {
    const weekStart = addDays(gridStart, w * 7);
    if (weekStart >= after) break;                               // a week with no day of this month is not drawn
    const cells = [];
    for (let i = 0; i < 7; i++) {
      const iso = addDays(weekStart, i); const inM = iso >= first && iso < after;
      const staying = bk.filter(b => b.arrival <= iso && b.departure > iso);
      const leaving = bk.filter(b => b.departure === iso);
      const checkoutOnly = !staying.length && leaving.length > 0;
      const cover = checkoutOnly ? leaving : staying;
      const b0 = cover[0];
      let style = '';
      if (inM && b0) {
        const acc = house.accent || '#2F5D74';
        if (b0.status === 'in_stay' || (b0.status === 'confirmed' && b0.arrival <= T && b0.departure > T)) style = 'background:' + acc + ';border-color:' + acc + ';color:#FBF8F2;';
        else if (b0.status === 'confirmed') style = 'background:' + tint(acc, 0.24) + ';border-color:' + tint(acc, 0.45) + ';';
        else if (b0.status === 'option') style = 'background:' + tint(acc, 0.08) + ';border:1.5px dashed ' + acc + ';';
        else if (b0.status === 'completed') style = 'background:' + tint(acc, 0.13) + ';border-color:' + tint(acc, 0.24) + ';color:#3A342D;';
        else style = 'background:#F2EEE7;border:1px dotted #8A8177;color:#3A342D;';
        if (checkoutOnly) style = 'background:linear-gradient(135deg,' + tint(acc, 0.22) + ' 0 50%,transparent 50%);border-color:' + tint(acc, 0.35) + ';';
      }
      const inSel = mine && iso === mine.start;
      const shared = inM && cover.length > 1;                    // two stays of this villa on one night: a real double booking
      cells.push(html`<button key=${iso} class=${'day' + (inM ? '' : ' out') + (iso === T ? ' today' : '') + (inSel ? ' sel' : '')} style=${style} onClick=${() => tap(iso, staying, leaving, inM)}>
        <span>${Number(iso.slice(8))}</span>
        <span class="g" style=${inM && b0 ? 'color:' + (style.includes('#FBF8F2') || inSel ? '#FBF8F2' : '#3A342D') : ''}>${inM && b0 ? html`<span class="gn">${shortName(b0.guest_name).replace(/[.·]+$/, '')}</span>${shared ? html`<span class="gc">+${cover.length - 1}</span>` : null}` : ''}</span>
        <span class="dots">${(shared ? cover : []).slice(0, 3).map(b => html`<span style=${'background:' + guestColor(b, true)}></span>`)}</span>
      </button>`);
    }
    rows.push(html`<div key=${weekStart} class="wk">${cells}</div>`);
  }
  return html`
    ${named && html`<div class="villa-head"><i class="dot" style=${'background:' + (house.accent || '#2F5D74')}></i><h2>${house.name}${isClosed(house) ? ' · ' + t('closed') : ''}</h2></div>`}
    <p class="muted" style=${'margin:2px 0 14px;' + (named ? '' : 'text-align:center;')}>${occ} of ${daysIn} nights booked<br />${fmt(rev)} ${t('income booked this month')}</p>
    ${mine && html`<div class="strip ink"><span>First night ${fmtDay(mine.start)} — now tap the last night</span><button class="small" style="margin-left:auto;background:none;color:#FBF8F2;border-color:#4A443C;" onClick=${() => setSel(null)}>Cancel</button></div>`}
    <div class="wk">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => html`<span class="dh">${d}</span>`)}</div>
    ${rows}
    ${legend || null}
    ${monthBk.length ? html`<div class="legend stays" style="flex-direction:column;flex-wrap:nowrap;gap:8px;">${monthBk.map(b => html`<span style="cursor:pointer;" onClick=${() => open({ kind: 'booking', id: b.id })}><i class="sq" style=${'margin:0;width:12px;height:12px;flex:none;border-radius:3px;' + stayShade(b, house.accent || '#2F5D74', T)}></i><b style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${b.guest_name}</b>${b.friend ? html`<span style="color:#6E665C;">Friend</span>` : null}<span style="margin-left:auto;color:#5F5850;white-space:nowrap;flex-shrink:0;">${fmtDay(b.arrival)} – ${fmtDay(b.departure)}</span></span>`)}</div>` : null}`;
}
export function Calendar({ S, open, toast }) {
  const T = today();
  const [month, setMonth] = useState(T.slice(0, 7));
  // The first night tapped, and in which villa. It is kept when the month is changed, so that a stay can start in one
  // month and end in the next.
  const [picked, setSel] = useState(null);
  const [y, mo] = month.split('-').map(Number);
  const all = S.activeHouse === 'all';
  // A closed villa (migration 008) is one of the villas of every month that starts on or before the day it was closed:
  // its grid, its nights in "X of Y nights booked" and its income, exactly as before it was closed (decision 19: closing
  // changes no past figure). In a later month it is left out, unless it has a stay or money there.
  const houses = all ? S.houses.filter(h => { if (!isClosed(h)) return true; const f = villaMonth(S, h.id, month); return villaOfPeriod(h, month + '-01', f.monthBk.length || f.rev); }) : S.houses.filter(h => h.id === S.activeHouse);
  const sel = picked && houses.some(h => h.id === picked.house) ? picked : null;
  const figs = houses.map(h => villaMonth(S, h.id, month));
  const monthBk = figs.reduce((list, f) => list.concat(f.monthBk), []).sort((a, b) => a.arrival < b.arrival ? -1 : 1);
  const occ = figs.reduce((n, f) => n + f.occ, 0), cap = figs.reduce((n, f) => n + f.daysIn, 0), rev = figs.reduce((n, f) => n + f.rev, 0);
  const houseFor = all ? null : S.activeHouse;   // All villas: no villa lit in the form (it was the first villa, silently)
  const shift = n => { let m2 = mo + n, y2 = y; if (m2 < 1) { m2 = 12; y2--; } if (m2 > 12) { m2 = 1; y2++; } setMonth(y2 + '-' + pad(m2)); };
  const head = html`<div class="cal-head"><button class="arr" aria-label="Previous month" onClick=${() => shift(-1)}>‹</button><button class="mon" onClick=${() => setMonth(T.slice(0, 7))}>${monName(mo)} ${y}</button><button class="arr" aria-label="Next month" onClick=${() => shift(1)}>›</button></div>`;
  // the key in the colour of the villa on screen (it was always Xumeu's blue); with all villas, in a neutral ink
  const legend = (plain, acc) => { const c = acc || '#5F5850'; return html`<div class="legend" style=${plain ? 'border:none;padding-top:0;margin-top:10px;' : ''}><span><i class="swatch" style=${'background:' + c}></i>${t('In stay')}</span><span><i class="swatch" style=${'background:' + tint(c, 0.24) + ';border:1px solid ' + tint(c, 0.45)}></i>${t('Confirmed')}</span><span><i class="swatch" style=${'border:1.5px dashed ' + c}></i>${t('Option')}</span><span><i class="swatch" style=${'background:' + tint(c, 0.13)}></i>${t('Finished')}</span></div>`; };
  const hint = S.canWrite ? 'Tap the first night, then the last night, to add a stay. Tap a booked day to open it.' : 'Tap a booked day to open it.';
  return html`
    ${all ? html`
      <div class="calbar">${head}</div>
      <section class="card calsum"><p class="muted" style="margin:0;text-align:center;">${t('All villas')} · ${occ} of ${cap} nights booked<br />${fmt(rev)} ${t('income booked this month')}</p>${legend(true)}</section>
      ${houses.map(h => html`<section class="card" key=${h.id}><${VillaMonth} S=${S} house=${h} month=${month} sel=${sel} setSel=${setSel} open=${open} named /></section>`)}
      <p class="muted" style="margin:0;">${hint}</p>`
    : houses.map(h => html`<section class="card" key=${h.id}>${head}<${VillaMonth} S=${S} house=${h} month=${month} sel=${sel} setSel=${setSel} open=${open} legend=${legend(false, h.accent)} />
      <p class="muted" style="margin:12px 0 0;">${hint}</p></section>`)}
    ${S.canWrite && html`<button class="btn primary" onClick=${() => open({ kind: 'booking_form', initial: { house_id: houseFor } })}>Add a booking</button>`}
    <section class="card"><h2 class="eyebrow">Stays this month</h2>
      ${monthBk.length ? monthBk.map(b => { const h = houseOf(S, b.house_id) || {}; return html`<div class="row" key=${b.id}><div class="grow" style="cursor:pointer;" onClick=${() => open({ kind: 'booking', id: b.id })}><div class="t">${b.guest_name}</div><div class="m">${h.short_name} · ${fmtDay(b.arrival)} to ${fmtDay(b.departure)} · ${diff(b.arrival, b.departure)} nights${b.friend ? ' · friend, not a paying guest' : ''}</div><span style=${'display:inline-block;margin-top:5px;font-size:14px;font-weight:800;padding:4px 9px;border-radius:6px;background:' + tint(h.accent || '#2F5D74', 0.16)}>${statusWord(b.status)}</span></div><div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;"><span class="amt">${b.friend ? 'Friends' : fmt(b.rent_cents)}</span>${S.canWrite && html`<button class="small" onClick=${() => open({ kind: 'booking_form', initial: { id: b.id } })}>Edit</button>`}</div></div>`; }) : html`<p class="muted" style="margin:0;">No stays this month. Tap two days on the grid to add one.</p>`}
    </section>`;
}

// ---------- To do ----------
function TaskRow({ S, t, toast, compact }) {
  const T = today();
  const [edit, setEdit] = useState(null);
  const h = houseOf(S, t.house_id);
  const overdue = t.due && t.due < T && t.status === 'open';
  const upd = async patch => { try { await db.update('tasks', t.id, patch); } catch (e) { toast(plainErr(e)); } };
  const toggle = () => upd({ status: t.status === 'done' ? 'open' : 'done', completed_at: t.status === 'done' ? null : new Date().toISOString() });
  return html`<div class="row">
    <button class="tick" aria-label="Mark job done" onClick=${S.canWrite ? toggle : null} style=${'width:28px;height:28px;flex-shrink:0;border-radius:9px;border:1.5px solid ' + (t.status === 'done' ? '#4E6E5D' : '#C9C0B2') + ';background:' + (t.status === 'done' ? '#4E6E5D' : '#FFFDF9') + ';color:#FBF8F2;font-size:15px;padding:0;'}>${t.status === 'done' ? '✓' : ''}</button>
    <div class="grow">
      ${S.canWrite ? html`<textarea rows="1" value=${t.title} aria-label="Job name" ref=${fitText} onInput=${e => fitText(e.target)} onBlur=${e => { if (e.target.value.trim() && e.target.value !== t.title) { upd({ title: e.target.value.trim() }); toast(tr('Saved')); } }} style=${'width:100%;border:none;background:none;font-size:17px;font-weight:600;line-height:1.35;padding:2px 0;resize:none;overflow:hidden;display:block;' + (t.status === 'done' ? 'color:#5F5850;text-decoration:line-through;' : '')}></textarea>` : html`<div style="font-size:17px;font-weight:600;">${t.title}</div>`}
      <div class="chips" style="align-items:center;margin-top:6px;">
        <button class="small" style=${overdue ? 'color:#8A3A3A;border-color:#E3C3C3;background:#FBF1F1;' : ''} onClick=${() => S.canWrite && setEdit(edit === 'due' ? null : 'due')}>${t.status === 'done' ? 'Done' : t.due ? (overdue ? fmtDay(t.due) + ' · overdue' : t.due === T ? 'Today' : fmtDay(t.due)) : 'No date'}</button>
        ${!compact && html`<button class="small" onClick=${() => S.canWrite && setEdit(edit === 'who' ? null : 'who')}>${t.assignee || 'Add who'}</button>
        <button class="small" onClick=${() => S.canWrite && setEdit(edit === 'type' ? null : 'type')}>${t.category ? cat(t.category).l : 'Add type'}</button>`}
        <span style=${'font-size:14px;font-weight:700;color:' + (h ? h.accent : '#5F5850')}>${h ? h.short_name : 'All villas'}</span>
        ${!compact && S.canWrite && html`<button class="link" style="margin-left:auto;" onClick=${async () => { await db.softDelete('tasks', t.id); toast(tr('Deleted — put it back from Settings if needed')); }}>Delete</button>`}
      </div>
      ${edit === 'due' && html`<${DateField} value=${t.due || ''} style="margin-top:8px;" onChange=${x => { upd({ due: x || null }); setEdit(null); toast(tr('Saved')); }} />`}
      ${edit === 'who' && html`<input class="input" value=${t.assignee || ''} placeholder="Antonio" style="margin-top:8px;" onBlur=${e => { upd({ assignee: e.target.value || null }); setEdit(null); toast(tr('Saved')); }} />`}
      ${edit === 'type' && html`<div style="margin-top:8px;"><${Chips} options=${Object.keys(CATS).slice(0, 16).map(k => ({ value: k, label: CATS[k].l }))} value=${t.category} onChange=${k => { upd({ category: k }); setEdit(null); toast(tr('Saved')); }} /></div>`}
    </div>
  </div>`;
}

export function Todo({ S, toast }) {
  const T = today();
  const [draft, setDraft] = useState(null);
  const [draftType, setDraftType] = useState(null);
  const [typeSel, setType] = useState('all');
  const [whoSel, setWho] = useState('all');
  const [print, setPrint] = useState(null);
  const all = live(S.tasks).filter(t => scopeH(S, t));
  const types = [...new Set(all.map(t => t.category).filter(Boolean))], whos = [...new Set(all.map(t => t.assignee).filter(Boolean))];
  // A choice under "Show me" holds only while the villa on screen has such a job. With Gas chosen for one villa, the
  // next villa (no gas job) said "Nothing here" with no button lit, although it had jobs. A choice that is dropped
  // is forgotten, so it does not come back unasked when the first villa is picked again.
  const type = types.includes(typeSel) ? typeSel : 'all', who = whos.includes(whoSel) ? whoSel : 'all';
  useEffect(() => { if (type !== typeSel) setType(type); if (who !== whoSel) setWho(who); }, [type, typeSel, who, whoSel]);
  const scoped = all.filter(t => (type === 'all' || t.category === type) && (who === 'all' || t.assignee === who));
  const open = scoped.filter(t => t.status === 'open'), weekEnd = addDays(T, 7);
  const groups = [['Overdue', open.filter(t => t.due && t.due < T)], ['Today', open.filter(t => t.due === T)], ['This week', open.filter(t => t.due && t.due > T && t.due <= weekEnd)], ['Later', open.filter(t => !t.due || t.due > weekEnd)], ['Done', scoped.filter(t => t.status === 'done')]].filter(g => g[1].length);
  const house = houseOf(S, S.activeHouse);
  const parsed = draft ? quickParse(draft, T) : null;
  // A second tap on Save, or a second return, while the first save is on its way used to save the job twice. The box
  // stops a tap that lands before the screen has redrawn; "saving" greys the button and says what is going on.
  const [saving, setSaving] = useState(false);
  const [lock] = useState({ on: false });
  async function commit() {
    if (lock.on) return;
    const raw = (draft || '').trim(); if (!raw) { setDraft(null); return; }
    const q = quickParse(raw, T);
    lock.on = true; setSaving(true);
    // The type is for this one job. It used to stay chosen, so every job typed after a Gas job was saved as Gas.
    try { await db.insert('tasks', { workspace_id: S.ws.id, house_id: S.activeHouse === 'all' ? null : S.activeHouse, title: q.title, category: draftType, due: q.due, priority: q.priority }); setDraft(''); setDraftType(null); toast(t('Job added')); } catch (e) { toast(plainErr(e)); }
    lock.on = false; setSaving(false);
  }
  return html`
    ${S.canWrite && html`<button class="btn primary" onClick=${() => { setDraft(''); setDraftType(null); }}>Add a job</button>`}
    ${draft !== null && html`<div class="card" style="border:1.5px solid #1C1A17;">
      <input class="input" style="border:none;background:none;padding:0;font-weight:600;font-size:17px;" autoFocus placeholder="gas check friday" value=${draft} onInput=${e => setDraft(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />
      ${parsed && draft.trim() && html`<div class="chips" style="margin-top:6px;">${parsed.due ? html`<span class="chip" style="min-height:32px;padding:5px 11px;">Due ${fmtDay(parsed.due)}</span>` : null}${parsed.priority === 'high' ? html`<span class="chip" style="min-height:32px;padding:5px 11px;">High priority</span>` : null}</div>`}
      <p class="label" style="margin:10px 0 8px;">What kind of job is it?</p>
      <${Chips} options=${Object.keys(CATS).slice(0, 16).map(k => ({ value: k, label: CATS[k].l }))} value=${draftType} onChange=${k => setDraftType(k === draftType ? null : k)} />
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;"><span class="muted">${house ? 'Goes to ' + house.name : 'Goes to the portfolio'} · return saves and starts the next one</span><button class="btn" style="min-height:44px;" disabled=${saving} onClick=${commit}>${saving ? t('Saving…') : 'Save'}</button></div>
    </div>`}
    <section class="card"><h2 class="eyebrow">Show me</h2>
      <${Chips} scroll options=${[{ value: 'all', label: 'All work' }].concat(types.map(k => ({ value: k, label: cat(k).l })))} value=${type} onChange=${setType} />
      <div style="height:6px;"></div>
      <${Chips} scroll options=${[{ value: 'all', label: 'Everyone' }].concat(whos.map(n => ({ value: n, label: n })))} value=${who} onChange=${setWho} />
      ${open.length ? html`<button class="btn ghost block" style="margin-top:12px;" onClick=${() => setPrint(open)}>Make a work list${type !== 'all' ? ' — ' + cat(type).l : ''}${who !== 'all' ? ' for ' + who : ''}</button>` : null}
    </section>
    ${groups.map(([name, rows]) => html`<section class="card" key=${name}><h2 class="eyebrow" style="margin-bottom:6px;">${name}</h2>${rows.map(t => html`<${TaskRow} key=${t.id} S=${S} t=${t} toast=${toast} />`)}</section>`)}
    ${!groups.length && html`<p class="muted" style="margin:0;">${type !== 'all' && who !== 'all' ? t('No job fits both choices above. Tap All work or Everyone to see more.') : 'Nothing here — tap Add a job and type one line.'}</p>`}
    ${house && html`<section class="card"><h2 class="eyebrow" style="margin-bottom:8px;">Notes — ${house.name}</h2>
      <textarea class="input" style="border:none;background:none;padding:0;min-height:96px;" value=${house.notes || ''} aria-label="House notes" readOnly=${!S.canWrite} onBlur=${async e => { if (S.canWrite && e.target.value !== (house.notes || '')) { await db.update('houses', house.id, { notes: e.target.value }); toast(t('Notes saved')); } }}></textarea>
      <p class="muted" style="margin:0;">Gate codes, phone numbers, anything that is not a job.</p></section>`}
    ${print && html`<div class="full printsheet"><div class="inner">
      <h2 class="title" style="font-size:26px;">${type !== 'all' ? cat(type).l + ' work' : 'Work list'}${who !== 'all' ? ' for ' + who : ''}</h2>
      <p class="muted" style="margin:-8px 0 6px;">${house ? house.name : 'All villas'} · ${fmtFull(T)}</p>
      ${print.map(t => html`<div class="row" key=${t.id}><div class="grow"><div class="t">${t.title}</div><div class="m">${[(houseOf(S, t.house_id) || {}).name || 'Portfolio', t.due ? 'by ' + fmtFull(t.due) : 'no date', t.assignee || ''].filter(Boolean).join(' · ')}</div></div><span style="width:22px;height:22px;border:1.5px solid #C9C0B2;border-radius:6px;"></span></div>`)}
      <div class="noprint" style="display:flex;gap:8px;margin-top:20px;"><button class="btn primary" style="flex:1;" onClick=${() => window.print()}>Print or save as PDF</button><button class="btn soft" onClick=${() => setPrint(null)}>Close</button></div>
    </div></div>`}`;
}

// ---------- Accounts ----------
// A closed villa (migration 008) has no button at the top, but its own accounts can still be opened from All villas: its
// Net, its expenses and its file for the accountant, for any period (decision 19). Tapping its line in "Income by villa",
// or its name under "Closed villas", shows this screen for that villa alone. It is only looked at: nothing new is
// offered for it.
export function Accounts(props) {
  const { S } = props;
  const [look, setLook] = useState(null);
  useEffect(() => { setLook(null); }, [S.activeHouse]);
  const closedH = S.activeHouse === 'all' && look ? S.houses.find(h => h.id === look && isClosed(h)) : null;
  return html`<${AccountsOf} ...${props} S=${closedH ? Object.assign({}, S, { activeHouse: closedH.id }) : S} closedH=${closedH} setLook=${setLook} />`;
}
function AccountsOf({ S, open, toast, initialFilter, closedH, setLook }) {
  const T = today();
  const [period, setPeriod] = useState('this_month');
  const [filterSel, setFilter] = useState(initialFilter || 'all');
  const r = periodRange(period, T);
  const inR = d => d >= r.from && d <= r.to;
  const hs = S.activeHouse === 'all' ? null : S.activeHouse;
  const bk = live(S.bookings).filter(b => INCOME_STATUS.includes(b.status) && !b.friend && inR(b.arrival) && (!hs || b.house_id === hs));
  const ex = live(S.expenses).filter(e => inR(e.date) && (!hs || e.house_id === hs));
  // one function works these out, for this screen and for what the assistant is told (lib.js, moneyFigures)
  const { revenue, comm, exp: expT, received } = moneyFigures(S.bookings, S.expenses, r.from, r.to, hs);
  const k = useTotals(S, r.from, r.to, hs, { revenue, comm, exp: expT, received });
  // Money that came in on a stay that is still tentative: it is in "Money received" but not in "Income booked" or "Net".
  // Said here in words, so "Income booked 0, Money received 1.000" does not look like a mistake (James, 1 December 2026).
  const notYet = live(S.bookings).filter(b => b.status !== 'cancelled' && !b.friend && b.source !== 'income' && !INCOME_STATUS.includes(b.status) && (!hs || b.house_id === hs))
    .map(b => ({ b, got: (b.payments || []).filter(p => p.received && p.received >= r.from && p.received <= r.to).reduce((n, p) => n + (p.amount || 0), 0) })).filter(x => x.got > 0);
  const byCat = {}; ex.forEach(e => { byCat[e.category] = (byCat[e.category] || 0) + e.gross_cents; });
  const maxCat = Math.max(1, ...Object.values(byCat));
  // A category picked in the list holds only while this period and villa have such an expense. With Garden picked,
  // a villa with no garden expense said "Nothing here yet" with no button lit, although it had expenses.
  const filter = filterSel === 'review' || Object.keys(byCat).includes(filterSel) ? filterSel : 'all';
  useEffect(() => { if (filter !== filterSel) setFilter(filter); }, [filter, filterSel]);
  const shown = ex.filter(e => filter === 'all' ? true : filter === 'review' ? e.needs_review : e.category === filter).sort((a, b) => a.date < b.date ? 1 : -1);
  // One figure per villa: its "Income booked", so the villas add up to "Income booked" above (fault 29, James 5 December
  // 2026). Money received on an option was added to its villa here and nowhere in "Income booked"; it is in "Money
  // received", and the strip above names it. The longest bar is the largest of THESE figures.
  const incomeOf = h => moneyFigures(S.bookings, [], r.from, r.to, h.id).revenue;
  const maxH = Math.max(1, ...S.houses.map(incomeOf));
  // A closed villa has its line for every period that starts on or before the day it was closed (it was one of the
  // villas then), and in a later period when it has income there (villas.js, villaOfPeriod). Tapping it opens its accounts.
  const byVilla = S.houses.filter(h => villaOfPeriod(h, r.from, incomeOf(h)));
  const shut = S.houses.filter(isClosed);
  // A stay whose agency is no longer in the list counts with the direct bookings, in ONE line. Right after an agency
  // was removed there were two lines called "Direct bookings", until the phone had heard back from the database.
  const agOf = b => S.agencies.some(a => a.id === b.agency_id) ? b.agency_id : null;
  const agIds = [...new Set(bk.map(agOf))];
  // "Still owed": the stays behind it, biggest first, each with its payment lines not yet received (lib.js owedStays: the
  // rule of the database's get_owed, whatever the period chosen). It used to list the unticked payment lines only, so a
  // confirmed stay with no lines and nothing received owed nothing, and an option's unpaid deposit was owed (fault 31).
  const owed = owedStays(S.bookings, S.guest_services, hs);
  const review = live(S.expenses).filter(e => e.needs_review && (!hs || e.house_id === hs));
  return html`
    <${Chips} options=${[{ value: 'this_month', label: 'This month' }, { value: 'year', label: 'This year' }, { value: 'all', label: 'All time' }]} value=${period} onChange=${setPeriod} />
    ${closedH && html`<div class="strip ink closed-view" style="align-items:center;"><span style="flex:1;min-width:0;font-weight:600;">${closedH.name} · ${t('closed')}. ${t('Its accounts, to look at: nothing new can be added to it.')}</span><button class="small" style="background:none;color:#FBF8F2;border-color:#4A443C;flex-shrink:0;" onClick=${() => setLook(null)}>${t('All villas')}</button></div>`}
    <section class="card"><p class="eyebrow">${r.label}${hs ? ' · ' + houseOf(S, hs).name + (closedH ? ' · ' + t('closed') : '') : ' · all villas'}</p>
      <${KpiRows} rows=${moneyRows(k, { income: t('Income booked'), comm: t('Agency commission'), exp: t('Expenses') })} />
      ${notYet.map(x => html`<div key=${x.b.id} class="strip amber notyet" style="margin:12px 0 0;cursor:pointer;align-items:flex-start;" onClick=${() => open({ kind: 'booking', id: x.b.id })}><span style="flex:1;min-width:0;font-weight:600;">${fmt(x.got)} ${t('received from')} ${x.b.guest_name}. ${t('That stay is still tentative, so its rent is not in Income booked or Net yet. Open it and confirm it to count it.')}</span></div>`)}
    </section>
    ${S.canWrite && !closedH && html`<button class="btn primary" onClick=${() => open({ kind: 'expense_form', initial: {} })}>Add an expense</button><p class="muted" style="margin:-8px 0 0;">Income comes from bookings — add or edit a stay on the calendar.</p>`}
    ${!hs && html`<section class="card"><h2 class="eyebrow">Income by villa</h2><div class="form" style="gap:14px;">${byVilla.map(h => { const inc = incomeOf(h), shutH = isClosed(h); return html`<div key=${h.id} class=${shutH ? 'closed-row' : ''} style=${shutH ? 'cursor:pointer;' : ''} onClick=${shutH ? () => setLook(h.id) : null}><div style="display:flex;align-items:center;gap:8px;"><span class="dot" style=${'background:' + h.accent}></span><span style="font-size:16px;font-weight:700;">${h.name}${shutH ? ' · ' + t('closed') : ''}</span><span class="amt" style="margin-left:auto;font-size:17px;">${fmt(inc)}</span></div><div class="bar"><div style=${'background:' + h.accent + ';width:' + barPct(inc, maxH, 3) + '%'}></div></div></div>`; })}</div><p class="muted" style="margin:12px 0 0;font-size:14px;">${t('A stay counts in the month it starts.')}</p>
      ${shut.length ? html`<div class="closed-villas" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px;"><span class="muted" style="font-size:14px;">${t('Closed villas — open the accounts of one:')}</span>${shut.map(h => html`<button key=${h.id} class="small" onClick=${() => setLook(h.id)}>${h.short_name || h.name}</button>`)}</div>` : null}</section>`}
    ${agIds.length ? html`<section class="card"><h2 class="eyebrow">Who brought the business</h2>${agIds.map(id => { const rows = bk.filter(b => agOf(b) === id); const g = rows.reduce((n, b) => n + b.rent_cents, 0), c = rows.reduce((n, b) => n + b.commission_cents, 0); const ag = S.agencies.find(a => a.id === id); return html`<div class="row" key=${id || 'direct'}><div class="grow"><div class="t">${ag ? ag.name : 'Direct bookings'}</div><div class="m">${rows.length} ${rows.length === 1 ? 'stay' : 'stays'} · ${c ? html`commission <span style="white-space:nowrap;">−${fmt(c)}</span>` : t('no commission')} · you keep ${fmt(g - c)}</div></div><span class="amt">${fmt(g)}</span></div>`; })}</section>` : null}
    ${Object.keys(byCat).length ? html`<section class="card"><h2 class="eyebrow">Where it went</h2><div class="form" style="gap:10px;">${Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a]).map(k => html`<div key=${k} style="cursor:pointer;" onClick=${() => setFilter(k)}><div style="display:flex;justify-content:space-between;gap:8px;"><span>${cat(k).l}</span><span class="amt" style="font-size:15px;">${fmt(byCat[k])}</span></div><div class="bar"><div style=${'height:8px;background:' + cat(k).c + ';width:' + barPct(byCat[k], maxCat, 6) + '%'}></div></div></div>`)}</div></section>` : null}
    <section class="card"><h2 class="eyebrow" style="margin-bottom:10px;">Expenses</h2>
      <${Chips} scroll options=${[{ value: 'all', label: 'All expenses' }, { value: 'review', label: 'Needs review' }].concat(Object.keys(byCat).map(k => ({ value: k, label: cat(k).l })))} value=${filter} onChange=${setFilter} />
      ${shown.length ? shown.map(e => { const h = houseOf(S, e.house_id); return html`<div class="row" key=${e.id}><span class="sq" style=${'background:' + cat(e.category).c}></span><div class="grow" style="cursor:pointer;" onClick=${() => open({ kind: 'expense', id: e.id })}><div class="t">${e.vendor || 'No vendor'}</div><div class="m">${e.description}</div><div class="m" style="color:#6E665C;">${(h ? h.short_name : 'Shared') + ' · ' + fmtDay(e.date) + (e.invoice_number ? ' · ' + e.invoice_number : '') + (e.method ? ' · ' + e.method.replace('_', ' ') : '')}</div><div style="display:flex;flex-wrap:wrap;gap:2px 8px;margin-top:4px;"><span class="tag">${cat(e.category).l}</span>${e.receipt_path ? html`<span class="tag" style="color:#5F5850;">Receipt</span>` : null}${e.needs_review ? html`<span class="warn">Check this</span>` : null}</div></div><div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;"><span class="amt">${fmt(e.gross_cents)}</span>${S.canWrite && html`<button class="small" onClick=${() => open({ kind: 'expense_form', initial: { id: e.id } })}>Edit</button>`}</div></div>`; }) : html`<p class="muted" style="margin:10px 0 0;">Nothing here yet — add an expense by hand, or photograph an invoice in Chat.</p>`}
    </section>
    <section class="card"><h2 class="eyebrow">Rental income</h2>
      ${bk.length ? bk.slice().sort((a, b) => a.arrival < b.arrival ? 1 : -1).map(b => { const h = houseOf(S, b.house_id) || {}; const ag = S.agencies.find(a => a.id === b.agency_id); return html`<div class="row" key=${b.id}><div class="grow" style="cursor:pointer;" onClick=${() => open({ kind: 'booking', id: b.id })}><div class="t">${b.guest_name}</div><div class="m">${h.short_name} · ${fmtDay(b.arrival)} · ${ag ? ag.name + (b.commission_bps ? ' ' + b.commission_bps / 100 + '%' : '') : 'Direct'}</div></div><div style="text-align:right;"><div class="amt">${fmt(b.rent_cents)}</div><div class="muted">you keep ${fmt(b.rent_cents - b.commission_cents)}</div></div></div>`; }) : html`<p class="muted" style="margin:0;">No income in this period.</p>`}
    </section>
    <section class="card"><h2 class="eyebrow">${t('Money received')}</h2>
      ${(() => { const rows = []; live(S.bookings).filter(b => b.status !== 'cancelled' && (!hs || b.house_id === hs)).forEach(b => (b.payments || []).forEach(p => { if (p.received && p.received >= r.from && p.received <= r.to) rows.push({ b, p }); })); rows.sort((x, y) => x.p.received < y.p.received ? 1 : -1); return rows.length ? rows.map(({ b, p }) => html`<div class="row" key=${p.id} style="cursor:pointer;" onClick=${() => open({ kind: 'booking', id: b.id })}><div class="grow"><div class="t">${b.guest_name} · ${p.label}</div><div class="m">${(houseOf(S, b.house_id) || {}).short_name} · ${fmtDay(p.received)}${p.method ? ' · ' + p.method : ''}</div></div><span class="amt" style="color:#2E4F3E;">+${fmt(p.amount)}</span></div>`) : html`<p class="muted" style="margin:0;">${t('Nothing received in this period.')}</p>`; })()}
    </section>
    <section class="card owed"><div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;"><h2 class="eyebrow">Still owed</h2>${owed.total ? html`<span class="amt owed-total">${fmt(owed.total)}</span>` : null}</div>
      ${/* a line that cannot be read (an amount that is no number, a day that is no day) shows what can be read and "check
        this line": it counts as the sums count it (lib.js lineOf), never "€NaN" or "due no date" */ null}
      ${owed.stays.length ? owed.stays.map(({ booking: b, owed: left, received: got, lines }) => { const late = lines.some(p => { const d = lineOf(p).due; return d && d < T; }); return html`<div class="row" key=${b.id} style="cursor:pointer;" onClick=${() => open({ kind: 'booking', id: b.id })}><div class="grow"><div class="t">${b.guest_name}</div><div class="m">${(houseOf(S, b.house_id) || {}).short_name} · ${fmtDay(b.arrival)} – ${fmtDay(b.departure)}${got ? ' · ' + fmt(got) + ' ' + t('received') : ''}</div>${lines.map((p, i) => { const L = lineOf(p); return html`<div class="m" key=${p.id || i}>${L.odd ? html`${p.label}${L.amount !== null ? ' ' + fmt(L.amount) : ''}${L.due ? ' · due ' + fmtDay(L.due) : ''} · <span class="warn" style="font-size:inherit;">${t('check this line')}</span>` : html`${p.label} ${fmt(L.amount)} · due ${L.due ? fmtDay(L.due) : 'no date'}${L.due && L.due < T ? ' · overdue' : ''}`}</div>`; })}</div><span class=${'amt' + (late ? ' bad' : '')}>${fmt(left)}</span></div>`; }) : html`<p class="muted" style="margin:0;">Nothing outstanding.</p>`}
    </section>
    <${DepositsCard} S=${S} open=${open} />
    <section class="card"><h2 class="eyebrow">Needs review</h2>
      ${review.length ? review.map(e => html`<div class="row" key=${e.id} style="cursor:pointer;" onClick=${() => open({ kind: 'expense', id: e.id })}><div class="grow"><div class="t">${e.vendor || 'No vendor'} · ${fmt(e.gross_cents)}</div><div class="m">${e.description}</div></div></div>`) : html`<p class="muted" style="margin:0;">Nothing to check. Everything here is ready for your accountant.</p>`}
    </section>
    <section class="card"><h2 class="eyebrow">For your accountant</h2>
      <p class="muted" style="margin:0 0 12px;">A spreadsheet of these expenses, one line each, that opens straight in Excel. You can also just ask in Chat — “export the spreadsheet for ${(openVillas(S.houses)[0] || S.houses[0] || {}).short_name || 'one villa'} this year”.</p>
      ${/* the file is for the accountant: it holds the whole period, whatever is picked in the list above. It used to say only "these expenses" */ null}
      ${filter !== 'all' && html`<p class="muted" style="margin:-4px 0 12px;font-weight:600;">${t('The file holds every expense of this period, not only the ones picked above.')}</p>`}
      <button class="btn block" onClick=${() => { const c = csvForExpenses(live(S.expenses).concat(S.expenses.filter(e => e.deleted_at)), S.houses, hs || 'all', period, T); download('casa-os-' + (hs ? houseOf(S, hs).short_name.toLowerCase() : 'all-villas') + '-' + r.label.toLowerCase().replace(/\s+/g, '-') + '.csv', c.text); toast((c.removed ? t('{n} lines for {period}, and {x} removed (marked VOID) — file ready') : t('{n} lines for {period} — file ready')).replace('{n}', c.count - c.removed).replace('{period}', r.label).replace('{x}', c.removed)); }}>Export for Excel</button>
    </section>`;
}
