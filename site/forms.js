// Booking form, expense form, detail sheets, clash resolution, settings.
import { html } from './h.js?vprzkm1zjq';
import { DefaultTasksSettings } from './ops.js?vprzkm1zjq';
import { useState, useEffect } from 'preact/hooks';
import { CATS, cat, fmt, parseMoney, applyBps, addDays, diff, fmtDay, fmtFull, fmtEs, tint, guestColor, ACCENTS, today, stayMoney, dayOf, moneyFigures } from './lib.js?vprzkm1zjq';
import { Sheet, Chips, Field, Confirm, DateField, fitText } from './ui.js?vprzkm1zjq';
import { t, getLang, setLang } from './i18n.js?vprzkm1zjq';
import { ContactsSettings, NotesSettings, UsageSettings } from './settings2.js?vprzkm1zjq';
import { AdminPage } from './admin.js?vprzkm1zjq';
function plainErr(e) { const m = String(e && e.message || e); if (/this villa (is closed|has a history|still has stays to come)/i.test(m)) return db.plainError(e); if (/bookings_check|departure/i.test(m)) return t('The last night must come after the first night.'); if (/row-level security|permission/i.test(m)) return t('You can look but not change things here — ask the owner for edit rights.'); return m; }
import { applyTheme } from './theme.js?vprzkm1zjq';
import * as db from './db.js?vprzkm1zjq';
import { DepositSection } from './deposit-ui.js?vprzkm1zjq';
import { depositsOn } from './deposits.js?vprzkm1zjq';
// "Mark received": one write, shared with the chat's Confirm (site/assistant/payments.js)
import { markLineReceived, lineOffer } from './assistant/payments.js';
// a payment line read as the sums read it: the stay's sheet opens with a line whose amount or day cannot be read
import { lineOf } from './assistant/totals.js';
import { cleanName, typedName } from './assistant/owner.js';
// (4/24) a total corrected by hand empties the base and IVA read with the old one: one rule with the chat and the Worker
import { ivaCleared, clearedWhat } from './assistant/invoices.js';
import { runningVersion } from './update.js?vprzkm1zjq';
import { shrinkImage } from './ai.js?vprzkm1zjq';
import { isClosed, openVillas, closingOn, pickable, staysAhead, becomesAhead, noHistory } from './villas.js?vprzkm1zjq';

const catOptions = Object.keys(CATS).map(k => ({ value: k, label: CATS[k].l }));

// The stays that hold nights of [arrival, departure) in one villa. Money received that belongs to no stay (source
// "income") is on no calendar and takes nobody's nights: it is never one of them.
export function clashesFor(bookings, houseId, arrival, departure, ignoreId) {
  return bookings.filter(b => b.id !== ignoreId && !b.deleted_at && b.source !== 'income' && b.house_id === houseId && ['option', 'confirmed', 'in_stay'].includes(b.status) && arrival < b.departure && b.arrival < departure);
}

// What a money box of the stay form holds, in cents: 0 when it is empty, null when what is in it cannot be read (or is a
// minus amount). "Cannot be read" used to count as 0, so a rent typed "10.000,-" was saved as 0 euros.
const boxCents = s => { if (!String(s === null || s === undefined ? '' : s).trim()) return 0; const c = parseMoney(s); return c === null || c < 0 ? null : c; };
// The percent box, in hundredths of a percent: "15" 1500 · "12,5 %" 1250 · empty 0 · anything else, or over 100: null.
// Read by the same function as the percent of an agency in Settings (pctToBps, further down).
const boxBps = s => { const n = pctToBps(s === null || s === undefined ? '' : s); return n === undefined ? null : n || 0; };

// ---------- booking form ----------
export function BookingForm({ S, initial, onClose, onSaved, toast }) {
  const b = initial && initial.id ? S.bookings.find(x => x.id === initial.id) : null;
  const [v, setV] = useState(() => b ? {
    id: b.id, house_id: b.house_id, guest_name: b.guest_name, guest_count: b.guest_count ? String(b.guest_count) : '', friend: !!b.friend,
    agency_id: b.agency_id || '', status: b.status, arrival: b.arrival, departure: b.departure,
    rent: b.rent_cents ? String(b.rent_cents / 100) : '', commission: b.commission_bps ? String(b.commission_bps / 100) : '', deposit: b.deposit_cents ? String(b.deposit_cents / 100) : '',
    notes: b.notes || '', check_in_time: b.check_in_time || '15:00', check_out_time: b.check_out_time || '11:00', source_channel: b.source_channel || 'direct', extras: (b.extras || []).map(x => ({ id: x.id, label: x.label, cost: x.cost ? String(x.cost / 100) : '', price: x.price ? String(x.price / 100) : '' })),
    allowOverlap: !!(initial && initial.allowOverlap), cancelIds: (initial && initial.cancelIds) || []
  } : {
    id: null, house_id: (initial && initial.house_id && !isClosed(S.houses.find(h => h.id === initial.house_id)) ? initial.house_id : '') || (S.activeHouse !== 'all' ? S.activeHouse : openVillas(S.houses).length === 1 ? openVillas(S.houses)[0].id : ''), guest_name: (initial && initial.guest_name) || '', guest_count: (initial && initial.guest_count) || '', friend: !!(initial && initial.friend),
    agency_id: (initial && initial.agency_id) || '', status: (initial && initial.status) || 'option', arrival: (initial && initial.arrival) || today(), departure: (initial && initial.departure) || addDays((initial && initial.arrival) || today(), 7),
    rent: (initial && initial.rent) || '', commission: (initial && initial.commission) || '', deposit: (initial && initial.deposit) || '', notes: (initial && initial.notes) || '', check_in_time: '15:00', check_out_time: '11:00', source_channel: (initial && initial.source_channel) || 'direct', extras: [],
    allowOverlap: !!(initial && initial.allowOverlap), cancelIds: (initial && initial.cancelIds) || []
  });
  const [clash, setClash] = useState(null);
  // "Put both in" or "Cancel that guest", answered on the calendar before this form opened, holds for THAT villa and THOSE
  // nights only. Another villa or other nights chosen here are checked again on Save, and nobody is cancelled for them.
  const [answered] = useState(() => initial && initial.allowOverlap ? [v.house_id, v.arrival, v.departure].join('|') : null);
  // A save takes a moment on a phone. A second tap in that moment used to save the stay twice (the check for taken nights
  // cannot see a stay that is not back yet). `lock` holds from the first tap on; `saving` is what the button shows.
  const [saving, setSaving] = useState(false);
  const [lock] = useState({ on: false });
  const set = (k, val) => setV(x => Object.assign({}, x, { [k]: val }));
  // Money received that belongs to no stay (the old chat filed it as a booking, source "income"). It is not a stay.
  const money = !!b && b.source === 'income';
  const rent = boxCents(v.rent) || 0;
  const bps = boxBps(v.commission) || 0;
  // The first box that holds something that cannot be read (by its label). Nothing is saved while there is one: the form says which.
  const oddMoney = v.friend ? null : boxCents(v.rent) === null ? 'Rent for the stay' : boxBps(v.commission) === null ? 'Commission %' : boxCents(v.deposit) === null ? 'Security deposit' : null;
  const unread = oddMoney || (v.extras.some(x => boxCents(x.price) === null) ? 'You charge' : v.extras.some(x => boxCents(x.cost) === null) ? 'It costs you' : null);
  const howTo = box => t(box === 'Commission %' ? 'The percentage must be a number from 0 to 100, like 15 or 12,5' : 'Type it like 10000 or 10.000,50');
  // A date box that holds something that cannot be read ("5 jan", "31/02"). It used to go back to the date it held
  // without a word, and the stay was saved on that old date. Now what he typed stays, the form says which box, and
  // nothing is saved until it is a date.
  const [oddDate, setOddDate] = useState({});
  const oddDay = oddDate.arrival ? 'First night' : oddDate.departure ? 'Leaves' : null;
  const dateBox = k => html`<${DateField} value=${v[k]} past=${money} after=${!money && k === 'departure' ? v.arrival : null} near=${!money && k === 'arrival' && v.id ? v.arrival : null} onChange=${x => { set(k, x); setOddDate(o => Object.assign({}, o, { [k]: false })); }} onBad=${() => setOddDate(o => Object.assign({}, o, { [k]: true }))} />`;
  // The commission of a stay is the amount in its record: every total in the app uses that. It is rent x percent when the
  // app made it, but not always (an import, an amount agreed with the agency). While the rent, the percent and the agency
  // are as they were, the recorded amount is shown and kept; Save with nothing changed used to work it out anew without a word.
  const kept = b && !b.friend && !v.friend && rent === (b.rent_cents || 0) && bps === (b.commission_bps || 0) && v.agency_id === (b.agency_id || '') ? (b.commission_cents || 0) : null;
  const commission = kept !== null ? kept : applyBps(rent, bps);
  const nights = v.arrival && v.departure && v.arrival < v.departure ? diff(v.arrival, v.departure) : 0;
  const extrasPrice = v.extras.reduce((n, x) => n + (parseMoney(x.price) || 0), 0);
  const extrasMargin = v.extras.reduce((n, x) => n + (parseMoney(x.price) || 0) - (parseMoney(x.cost) || 0), 0);
  // The percent follows the agency: its usual one goes in when the box is empty or still holds the usual percent of the
  // agency chosen before (the app put that there; it used to stay, so the stay was saved for the new agency at the old
  // agency's percent). A percent he typed himself is left alone.
  const pickAgency = id => {
    const a = S.agencies.find(x => x.id === id), was = S.agencies.find(x => x.id === v.agency_id);
    const own = v.commission && !(was && was.commission_bps && was.commission_bps === bps);
    set('agency_id', id);
    if (!id) set('commission', ''); else if (!own) set('commission', a && a.commission_bps ? String(a.commission_bps / 100) : '');
  };

  // ids: the stays he has just said to cancel in the sheet below. They are handed over here, not read back from the form,
  // which has not taken them in yet at this moment (they used to be lost that way, and nobody was cancelled).
  async function save(allow, ids) {
    if (lock.on) return;
    if (!v.house_id) { toast(t('Pick a villa')); return; }
    // a closed villa takes no new stay, and no stay is moved into it (an old stay there can still be changed)
    const villa = S.houses.find(h => h.id === v.house_id);
    if (isClosed(villa) && (!b || b.house_id !== v.house_id)) { toast(villa.name + ' ' + t('is closed. Reopen it in Settings, Villas, to book it again.')); return; }
    // nor does it get a stay to come through an old stay there: a cancelled one set back, its dates moved on (the guard of 008)
    if (isClosed(villa) && becomesAhead(b, Object.assign({}, b, { status: v.status, arrival: v.arrival, departure: v.departure }), today())) { toast(villa.name + ' ' + t('is closed, so it takes no stay to come. Reopen it in Settings, Villas, to book it again.')); return; }
    if (oddDay) { toast(t(oddDay) + ': ' + t('I could not read that date.')); return; }
    if (!v.arrival || !v.departure || v.arrival >= v.departure) { toast(t('The last night must come after the first')); return; }
    if (unread) { toast(t(unread) + ': ' + (unread === 'Commission %' ? howTo(unread) : t('I could not read that amount.'))); return; }
    const still = answered !== null && answered === [v.house_id, v.arrival, v.departure].join('|');
    // Money without a stay takes nobody's nights, so it is not checked against the guest who was in the villa that day.
    if (!allow && !money && !(v.allowOverlap && still)) {
      const cl = clashesFor(S.bookings, v.house_id, v.arrival, v.departure, v.id);
      if (cl.length) { setClash(cl); return; }
    }
    const row = {
      workspace_id: S.ws.id, house_id: v.house_id, guest_name: v.guest_name || 'No name yet', guest_count: v.guest_count ? Number(v.guest_count) : null,
      friend: v.friend, agency_id: v.friend ? null : (v.agency_id || null), status: v.status, arrival: v.arrival, departure: v.departure, check_in_time: v.check_in_time || '15:00', check_out_time: v.check_out_time || '11:00', source_channel: v.source_channel || 'direct',
      rent_cents: v.friend ? 0 : rent, commission_bps: v.friend ? null : (bps || null), commission_cents: v.friend ? 0 : commission,
      deposit_cents: parseMoney(v.deposit) || 0, notes: v.notes || null,
      extras: v.extras.map(x => ({ id: x.id, label: x.label || 'Extra', cost: parseMoney(x.cost) || 0, price: parseMoney(x.price) || 0 }))
    };
    // Its one payment line IS the money received: when the amount or the day is corrected the line follows, or Accounts
    // would show the new amount as income and the old one as received. A line that was not the whole amount, or not of
    // that day, is left alone.
    if (money && (b.payments || []).length === 1) {
      const p = b.payments[0], q = Object.assign({}, p);
      if (p.amount === b.rent_cents) q.amount = row.rent_cents;
      if (p.received === b.arrival) q.received = row.arrival;
      if (p.due === b.arrival) q.due = row.arrival;
      if (q.amount !== p.amount || q.received !== p.received || q.due !== p.due) row.payments = [q];
    }
    lock.on = true; setSaving(true);
    let cancelling = false;
    try {
      let saved;
      // Where a stay came from is said once, when the form creates it. Written on every save it turned money without a stay
      // (source "income") into a stay on the calendar.
      if (v.id) saved = await db.update('bookings', v.id, row);
      // From here on this form is about the stay it has just added: if cancelling the other guest fails below and he
      // taps Save again, that stay is changed, not added a second time.
      else { saved = await db.insert('bookings', Object.assign({ created_by: S.user.id, source: 'manual' }, row)); set('id', saved.id); }
      cancelling = true;
      for (const id of ids || (still ? v.cancelIds : [])) await db.update('bookings', id, { status: 'cancelled' });
      cancelling = false;
      toast(v.id ? 'Booking updated' : 'Booking added');
      onSaved && onSaved(saved);
      onClose();
    } catch (e) { toast(cancelling ? t('The stay is saved, but the other one could not be cancelled. Tap Save again.') : plainErr(e)); lock.on = false; setSaving(false); }
  }

  if (clash) return html`<${ClashSheet} S=${S} clashes=${clash} arrival=${v.arrival} departure=${v.departure}
    onAlongside=${() => { setClash(null); save(true); }}
    onReplace=${() => { const ids = clash.map(c => c.id); setClash(null); save(true, ids); }}
    onBack=${() => setClash(null)} />`;

  return html`<${Sheet} title=${v.id ? 'Edit this booking' : 'New booking'} onClose=${onClose}>
    <div class="form">
      <${Field} label="Villa"><${Chips} options=${pickable(S.houses, b && b.house_id).map(h => ({ value: h.id, label: h.short_name }))} value=${v.house_id} onChange=${x => set('house_id', x)} /><//>
      <div class="pair">
        <${Field} label="First night">${dateBox('arrival')}<//>
        <${Field} label="Leaves">${dateBox('departure')}<//>
      </div>
      ${oddDay ? html`<p class="warn" style="margin:-8px 0 0;">${t(oddDay)}: ${t('Type it like this:')} ${today().split('-').reverse().join('/')}</p>`
        : html`<p class="muted" style="margin:-8px 0 0;">${nights ? nights + ' nights · ' + fmtDay(v.arrival) + ' to ' + fmtDay(v.departure) : 'Pick the first and last night'}</p>`}
      <div class="pair">
        <${Field} label=${t('Check-in time')}><input class="input" type="time" value=${v.check_in_time} onInput=${e => set('check_in_time', e.target.value)} /><//>
        <${Field} label=${t('Check-out time')}><input class="input" type="time" value=${v.check_out_time} onInput=${e => set('check_out_time', e.target.value)} /><//>
      </div>
      <${Field} label=${t('Booking source')}><select class="input" value=${v.source_channel} onChange=${e => set('source_channel', e.target.value)}>${[['direct', 'Direct'], ['airbnb', 'Airbnb'], ['booking_com', 'Booking.com'], ['agency', 'Agency'], ['referral', 'Referral'], ['returning', 'Returning guest'], ['other', 'Other']].map(([val, l]) => html`<option value=${val}>${t(l)}</option>`)}</select><//>
      <${Field} label="Who is staying" hint=${v.friend ? 'Blocks the dates and stays out of your income. No rent, no commission.' : 'Counted as income, and the agency commission comes off it.'}>
        <${Chips} options=${[{ value: false, label: 'Paying guest' }, { value: true, label: 'Friend or family' }]} value=${v.friend} onChange=${x => { set('friend', x); if (x) { set('rent', ''); set('commission', ''); set('agency_id', ''); } }} />
      <//>
      <${Field} label="Name"><input class="input" value=${v.guest_name} onInput=${e => set('guest_name', e.target.value)} placeholder="Name on the contract" /><//>
      ${!v.friend && html`
        <div class="pair">
          <${Field} label="Rent for the stay"><input class="input" inputmode="decimal" value=${v.rent} onInput=${e => set('rent', e.target.value)} placeholder="100000" /><//>
          <${Field} label="Guests"><input class="input" inputmode="numeric" value=${v.guest_count} onInput=${e => set('guest_count', e.target.value)} placeholder="8" /><//>
        </div>
        <${Field} label="Agency">
          <select class="input" value=${v.agency_id} onChange=${e => pickAgency(e.target.value)}>
            <option value="">Direct booking, no agency</option>
            ${S.agencies.map(a => html`<option value=${a.id}>${a.name}${a.commission_bps ? ' — usually ' + a.commission_bps / 100 + '%' : ''}</option>`)}
          </select>
        <//>
        <div class="pair">
          <${Field} label="Commission %"><input class="input" inputmode="decimal" value=${v.commission} onInput=${e => set('commission', e.target.value)} placeholder="15" /><//>
          <${Field} label=${t('Security deposit')}><input class="input" inputmode="decimal" value=${v.deposit} onInput=${e => set('deposit', e.target.value)} placeholder="5000" /><//>
        </div>
        ${oddMoney ? html`<p class="warn" style="margin:-8px 0 0;">${t(oddMoney)}: ${howTo(oddMoney)}</p>`
          : html`<p class="muted" style="margin:-8px 0 0;">${rent ? 'Commission ' + fmt(commission) + (kept !== null && kept !== applyBps(rent, bps) ? ' (' + t('as recorded') + ')' : '') + ' · you keep ' + fmt(rent - commission) : 'No rent set yet'}</p>`}
      `}
      ${v.friend && html`<${Field} label="Guests"><input class="input" inputmode="numeric" value=${v.guest_count} onInput=${e => set('guest_count', e.target.value)} placeholder="4" /><//>`}
      <${Field} label="Where it stands"><${Chips} options=${[['enquiry', 'Enquiry'], ['option', 'Option'], ['confirmed', 'Confirmed'], ['in_stay', 'In stay'], ['completed', 'Finished']].map(([value, label]) => ({ value, label }))} value=${v.status} onChange=${x => set('status', x)} /><//>
      <${Field} label="Extras and services">
        <div class="form" style="gap:10px;">
          ${v.extras.map((x, i) => {
            const c = boxCents(x.cost) || 0, p = boxCents(x.price) || 0, odd = boxCents(x.price) === null ? 'You charge' : boxCents(x.cost) === null ? 'It costs you' : null;
            const upd = (k, val) => set('extras', v.extras.map((y, j) => j === i ? Object.assign({}, y, { [k]: val }) : y));
            return html`<div key=${x.id} class="card" style="padding:12px;">
              <input class="input" value=${x.label} onInput=${e => upd('label', e.target.value)} placeholder="Chef, three dinners" />
              <div class="pair" style="margin-top:8px;">
                <${Field} label="You charge"><input class="input" inputmode="decimal" value=${x.price} onInput=${e => upd('price', e.target.value)} placeholder="1400" /><//>
                <${Field} label="It costs you"><input class="input" inputmode="decimal" value=${x.cost} onInput=${e => upd('cost', e.target.value)} placeholder="950" /><//>
              </div>
              ${odd ? html`<p class="warn" style="margin:9px 0 0;">${t(odd)}: ${howTo(odd)}</p>` : html`<p class="muted" style="margin:9px 0 0;">${p || c ? 'You charge ' + fmt(p) + ', it costs you ' + fmt(c) + ' — margin ' + fmt(p - c) : 'What you charge, and what it costs you'}</p>`}
              <button class="small" style="margin-top:8px;color:#8A3A3A;border-color:#E3C3C3;" onClick=${() => set('extras', v.extras.filter((y, j) => j !== i))}>Remove this extra</button>
            </div>`;
          })}
          ${v.extras.length ? html`<p style="margin:0;font-size:15px;font-weight:700;">${fmt(extrasPrice)} charged on top of the rent · margin ${fmt(extrasMargin)}</p>` : null}
          <button class="btn soft" style="border-style:dashed;" onClick=${() => set('extras', v.extras.concat([{ id: crypto.randomUUID(), label: '', cost: '', price: '' }]))}>Add chef, boat, transfers…</button>
        </div>
      <//>
      <${Field} label="Guest notes"><textarea class="input" value=${v.notes} onInput=${e => set('notes', e.target.value)} placeholder="Allergies, children, arrival flight"></textarea><//>
      <button class="btn primary" disabled=${saving} onClick=${() => save(false)}>${saving ? t('Saving…') : 'Save booking'}</button>
    </div>
  <//>`;
}

export function ClashSheet({ S, clashes, arrival, departure, onAlongside, onReplace, onBack }) {
  const [confirming, setConfirming] = useState(false);
  const one = clashes.length === 1 ? clashes[0] : null;
  const villa = (S.houses.find(x => x.id === clashes[0].house_id) || {}).name;   // with "All villas" chosen he cannot know which villa is meant
  return html`<${Sheet} title="Those dates are taken" onClose=${onBack}>
    <p style="margin:0 0 14px;font-size:16px;color:#3A342D;line-height:1.5;">${villa ? html`<b>${villa}:</b> ` : null}${fmtFull(arrival)} to ${fmtFull(departure)} is not free.</p>
    <div class="card" style="margin-bottom:16px;display:flex;flex-direction:column;gap:10px;">
      ${clashes.map(b => html`<div style="display:flex;align-items:center;gap:9px;"><span class="sq" style=${'margin:0;width:12px;height:12px;background:' + guestColor(b, false)}></span><div><div style="font-size:16px;font-weight:700;">${b.guest_name}</div><div class="muted">${fmtDay(b.arrival)} to ${fmtDay(b.departure)} · ${b.status === 'in_stay' ? 'in stay' : b.status}${b.friend ? ' · friend' : ''}</div></div></div>`)}
    </div>
    ${confirming && html`<div style="background:#FBF1F1;border:1px solid #E3C3C3;border-radius:16px;padding:14px 16px;margin-bottom:14px;">
      <h3 style="margin:0 0 10px;font-size:18px;font-weight:800;color:#6B2E2E;">${one ? 'Cancel ' + one.guest_name + '?' : 'Cancel ' + clashes.length + ' stays?'}</h3>
      ${clashes.map(b => { const paid = (b.payments || []).filter(p => p.received); const paidC = paid.reduce((n, p) => n + (p.amount || 0), 0);
        return html`<div style="margin-bottom:10px;"><div style="font-size:16px;font-weight:700;color:#3A342D;">${b.guest_name} · ${b.friend ? 'friend, no rent' : fmt(b.rent_cents)} · ${fmtDay(b.arrival)} to ${fmtDay(b.departure)}${b.status === 'in_stay' ? ' · they are in the villa right now' : ''}</div><div style="font-size:15px;font-weight:700;color:#8A3A3A;margin-top:3px;">${paid.length ? fmt(paidC) + ' already received — you would owe that back' : b.friend ? 'Nothing to refund' : 'No payments received yet'}</div></div>`; })}
      <p class="muted" style="margin:12px 0 0;">${t('It goes to cancelled, not deleted. You can put it back from Settings.')}</p>
      <div class="form" style="gap:8px;margin-top:14px;">
        <button class="btn primary danger fill" onClick=${onReplace}>Yes, cancel it and take the dates</button>
        <button class="btn soft" onClick=${() => setConfirming(false)}>Leave it as it is</button>
      </div>
    </div>`}
    <div class="form" style="gap:8px;">
      <button class="btn primary" onClick=${onAlongside}>${one && one.friend ? 'Put them in alongside ' + one.guest_name.split(' ')[0] : 'Put both in at the same time'}</button>
      <button class="btn danger" onClick=${() => setConfirming(true)}>${one ? 'Cancel ' + one.guest_name + ' and take these dates' : 'Cancel those stays and take these dates'}</button>
      <button class="btn soft" onClick=${onBack}>Pick different dates</button>
    </div>
    <p class="muted" style="margin:14px 0 0;">${t('Two stays at once is fine for friends or a split party — both show on the calendar in their own colour. Nothing is cancelled until you choose.')}</p>
  <//>`;
}

// ---------- expense form ----------
export function ExpenseForm({ S, initial, onClose, toast }) {
  const e0 = initial && initial.id ? S.expenses.find(x => x.id === initial.id) : null;
  const [v, setV] = useState(() => e0 ? {
    id: e0.id, house_id: e0.house_id || '', category: e0.category, vendor: e0.vendor || '', description: e0.description || '',
    amount: String(e0.gross_cents / 100), date: e0.date, method: e0.method || '', invoice_number: e0.invoice_number || ''
  } : {
    id: null, house_id: S.activeHouse === 'all' || isClosed(S.houses.find(h => h.id === S.activeHouse)) ? '' : S.activeHouse, category: 'maintenance_repairs', vendor: '', description: '',
    amount: '', date: today(), method: 'transfer', invoice_number: ''
  });
  const set = (k, val) => setV(x => Object.assign({}, x, { [k]: val }));
  // A second tap on Save while the first save is on its way used to save the expense twice. The box stops a tap that
  // lands before the screen has redrawn; "saving" greys the button and says what is going on.
  const [saving, setSaving] = useState(false);
  const [lock] = useState({ on: false });
  // one test for the line under the box and for Save (the line said "Saving −€50", and Save then refused it)
  const gross = parseMoney(v.amount); const ok = gross > 0;
  // (4/24, James, 5 December 2026) the base and IVA of an invoice belong to the total they were read with: a total
  // corrected here empties them (and the rate), unless they make the new total. They were kept as read, and the
  // accountant's file showed a base and an IVA that did not add up to the total. The line under the box says so first.
  // (a row with a rate alone is told its rate goes, not "the base and IVA")
  const cleared = e0 && ok ? ivaCleared(e0, gross) : {}; const clears = clearedWhat(cleared);
  const LEFT = { base_iva: 'The base and IVA read for {x} will be left empty.', base: 'The base read for {x} will be left empty.', iva: 'The IVA read for {x} will be left empty.', rate: 'The IVA rate read for {x} will be left empty.' };
  async function save() {
    if (lock.on) return;
    const villa = S.houses.find(h => h.id === v.house_id);   // a closed villa takes no new expense (an old one keeps it)
    if (isClosed(villa) && (!e0 || e0.house_id !== v.house_id)) { toast(villa.name + ' ' + t('is closed. Reopen it in Settings, Villas, to add something to it.')); return; }
    if (!ok) { toast(t('Put in an amount first')); return; }
    const row = Object.assign({ workspace_id: S.ws.id, house_id: v.house_id || null, category: v.category, vendor: v.vendor || null, description: v.description || cat(v.category).l, gross_cents: gross, method: v.method || null, date: v.date, invoice_number: v.invoice_number || null }, v.id ? cleared : {});
    lock.on = true; setSaving(true);
    try {
      // where an expense came from is written once, when it is made: a photographed invoice that is corrected is still that invoice
      if (v.id) await db.update('expenses', v.id, row); else await db.insert('expenses', Object.assign({ created_by: S.user.id, source: 'manual' }, row));
      toast(v.id ? 'Expense updated' : 'Expense added'); onClose();
    } catch (e) { lock.on = false; setSaving(false); toast(plainErr(e)); }
  }
  return html`<${Sheet} title=${v.id ? 'Edit this expense' : 'New expense'} onClose=${onClose}>
    <div class="form">
      <${Field} label="Total on the invoice" hint=${ok ? 'Saving ' + fmt(gross) + (clears ? '. ' + t(LEFT[clears]).replace('{x}', fmt(e0.gross_cents)) : '') : v.amount.trim() ? t('Type the total as an amount above zero, like 1.234,56') : 'Put the total in, exactly as the invoice shows it'}><input class="input" inputmode="decimal" value=${v.amount} onInput=${e => set('amount', e.target.value)} placeholder="1.234,56" /><//>
      <${Field} label="Villa"><${Chips} options=${[{ value: '', label: 'Shared' }].concat(pickable(S.houses, e0 && e0.house_id).map(h => ({ value: h.id, label: h.short_name })))} value=${v.house_id} onChange=${x => set('house_id', x)} /><//>
      <${Field} label="Paid to"><input class="input" value=${v.vendor} onInput=${e => set('vendor', e.target.value)} placeholder="Antonio Torres" /><//>
      <${Field} label="What it was for"><input class="input" value=${v.description} onInput=${e => set('description', e.target.value)} placeholder="Hedge trimming" /><//>
      <${Field} label="Category"><${Chips} options=${catOptions} value=${v.category} onChange=${x => set('category', x)} /><//>
      <div class="pair">
        <${Field} label="Date on the invoice"><${DateField} past value=${v.date} onChange=${x => set('date', x)} /><//>
        <${Field} label="Invoice number"><input class="input" value=${v.invoice_number} onInput=${e => set('invoice_number', e.target.value)} placeholder="F-2026/0518" /><//>
      </div>
      <${Field} label="Paid by"><${Chips} options=${[['cash', 'Cash'], ['transfer', 'Transfer'], ['card', 'Card'], ['direct_debit', 'Direct debit']].map(([value, label]) => ({ value, label }))} value=${v.method} onChange=${x => set('method', x)} /><//>
      <p class="muted" style="margin:0;">IVA is left alone unless the invoice shows it. Your accountant sets the rate.</p>
      <button class="btn primary" disabled=${saving} onClick=${save}>${saving ? t('Saving…') : 'Save expense'}</button>
    </div>
  <//>`;
}

// ---------- detail sheets ----------
// the word for where a stay stands, as the booking form and the Calendar's key say it
export const statusWord = s => t({ enquiry: 'Enquiry', option: 'Option', confirmed: 'Confirmed', in_stay: 'In stay', completed: 'Finished', cancelled: 'Cancelled' }[s] || String(s || ''));
export function BookingDetail({ S, id, onClose, onEdit, onOps, toast }) {
  const b = S.bookings.find(x => x.id === id);
  const [confirm, setConfirm] = useState(false);
  // A payment line being put in or changed: { id (null: a new line), amount (as typed), due }. Nothing is written until
  // he saves it. `drop` is the line he asked to remove, while the question is open.
  const [pay, setPay] = useState(null);
  const [drop, setDrop] = useState(null);
  // "Mark as received" asks for the day the money came in, as the tick in Operations does; it used to write today's date
  const [got, setGot] = useState(null);
  if (!b) return null;
  const h = S.houses.find(x => x.id === b.house_id) || {};
  const ag = S.agencies.find(x => x.id === b.agency_id);
  // money received: the lines with a real day, as every sum counts them (lib.js stayMoney); a line whose amount or day
  // cannot be read showed "€NaN" here, and its day stopped the sheet opening
  const received = stayMoney(b, S.guest_services).received;
  // What the guest is charged on top of the rent, and what that costs the owner: the extras written on the stay AND the
  // services added to it in Operations that are not cancelled. The same sum as the stay's sheet in Operations (ops.js,
  // StaySheet) and as the database's totals (sql/migrations/040_totals.sql). This sheet used to leave the services out,
  // so one stay showed two different "Net to you".
  const services = (S.guest_services || []).filter(x => x.booking_id === b.id && x.status !== 'cancelled');
  const exCost = (b.extras || []).reduce((n, x) => n + (x.cost || 0), 0) + services.reduce((n, x) => n + (x.cost_cents || 0), 0), exPrice = (b.extras || []).reduce((n, x) => n + (x.price || 0), 0) + services.reduce((n, x) => n + (x.price_cents || 0), 0);
  // the same lines and words as the sheet in Operations; a line of nothing ("Agency commission −€0") is left out
  const money = [[t('Rent'), fmt(b.rent_cents)], b.commission_cents ? [t('Agency commission') + (b.commission_bps && applyBps(b.rent_cents, b.commission_bps) === b.commission_cents ? ' (' + b.commission_bps / 100 + '%)' : ''), '−' + fmt(b.commission_cents)] : null, exPrice ? [t('Extras & services charged'), fmt(exPrice)] : null, exCost ? [t('Extras & services cost'), '−' + fmt(exCost)] : null, [t('Net to you'), fmt(b.rent_cents - b.commission_cents + exPrice - exCost)]].filter(Boolean);
  // what this stay has left to bring him: rent - the agency's commission + extras charged - received, never below zero,
  // nothing for a cancelled or a friends stay (lib.js stayMoney: the same figure as Accounts > Still owed and the database,
  // James 5 December 2026). An agency collects the guest's money and pays him the rent less its commission, so on an
  // agency stay what is left is money still to come to him, not a debt of the guest: the sheet says so.
  const sm = stayMoney(b, S.guest_services), owed = sm.balance, owedWords = b.agency_id || sm.commission ? t('still to come') : t('still owed');
  const markReceived = async () => { if (!got || !got.on) { toast(t('Put in the day the money came in')); return; } const r = markLineReceived(b.payments, got.id, got.on, { today: today() }); if (r.error) { toast(t(r.error)); return; } try { await db.update('bookings', b.id, { payments: r.payments }); setGot(null); toast(t('Payment updated')); } catch (e) { toast(plainErr(e)); } };
  const togglePay = async (p) => { if (!p.received) { setGot({ id: p.id, on: today() }); return; } const payments = b.payments.map(x => x.id === p.id ? Object.assign({}, x, { received: null }) : x); await db.update('bookings', b.id, { payments }); toast(t('Payment updated')); };
  // "Add a payment line" used to write a line at once: the whole rent, due today, and it could be neither changed nor taken
  // off, so a deposit and a balance with their dates could not be recorded. The line is now shown first, to set its amount
  // and its date. The amount offered is what no line covers yet; no due date is made up (a line "due today" was overdue
  // the next day).
  const addPayment = () => { const left = lineOffer(b); setPay({ id: null, amount: left > 0 ? String(left / 100) : '', due: '' }); };   // of the rent, less an agency's commission (nobody owes it), less the lines: assistant/payments.js lineOffer
  const savePay = async () => {
    const c = boxCents(pay.amount);
    if (!c) { toast(c === null ? t('Amount') + ': ' + t('I could not read that amount.') : t('Put in an amount first')); return; }
    if (pay.oddDue) { toast(t('Due') + ': ' + t('I could not read that date.')); return; }
    const payments = pay.id ? (b.payments || []).map(x => x.id === pay.id ? Object.assign({}, x, { amount: c, due: pay.due || null }) : x)
      : (b.payments || []).concat([{ id: crypto.randomUUID(), label: (b.payments || []).length ? 'Balance' : 'Deposit', due: pay.due || null, amount: c, received: null }]);
    try { await db.update('bookings', b.id, { payments }); setPay(null); toast(t('Payment updated')); } catch (e) { toast(plainErr(e)); }
  };
  const removePay = async p => { try { await db.update('bookings', b.id, { payments: (b.payments || []).filter(x => x.id !== p.id) }); setDrop(null); setPay(null); toast(t('Payment line removed')); } catch (e) { toast(plainErr(e)); } };
  const payBox = () => html`<div class="card" style="padding:12px;margin-top:10px;">
    <div class="pair">
      <${Field} label=${t('Amount')}><input class="input" inputmode="decimal" value=${pay.amount} onInput=${e => setPay(x => Object.assign({}, x, { amount: e.target.value }))} placeholder="2400" /><//>
      <${Field} label=${t('Due')}><${DateField} value=${pay.due} onChange=${x => setPay(y => Object.assign({}, y, { due: x, oddDue: false }))} onBad=${() => setPay(y => Object.assign({}, y, { oddDue: true }))} /><//>
    </div>
    ${boxCents(pay.amount) === null ? html`<p class="warn" style="margin:9px 0 0;">${t('Amount')}: ${t('Type it like 10000 or 10.000,50')}</p>`
      : pay.oddDue ? html`<p class="warn" style="margin:9px 0 0;">${t('Due')}: ${t('Type it like this:')} ${today().split('-').reverse().join('/')}</p>`
      : html`<p class="muted" style="margin:9px 0 0;">${t('Leave the date empty if none is agreed.')}</p>`}
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
      <button class="btn primary" style="flex:1;min-height:46px;" onClick=${savePay}>${t('Save')}</button>
      <button class="btn soft" style="min-height:46px;" onClick=${() => setPay(null)}>${t('Cancel')}</button>
    </div>
    ${pay.id && html`<button class="small" style="margin-top:10px;color:#8A3A3A;border-color:#E3C3C3;" onClick=${() => setDrop((b.payments || []).find(x => x.id === pay.id))}>${t('Remove this line')}</button>`}
  </div>`;
  return html`<${Sheet} title=${b.guest_name} onClose=${onClose}>
    <div style=${'margin:-6px 0 14px;padding:0 0 14px 14px;border-left:4px solid ' + (h.accent || '#2F5D74') + ';border-bottom:1px solid #E7E1D7;'}>
      <span style=${'font-size:12px;font-weight:800;padding:4px 9px;border-radius:6px;background:' + (h.accent || '#2F5D74') + ';color:#FBF8F2;'}>${statusWord(b.status)}</span>
      <p style="margin:8px 0 0;font-size:16px;font-weight:600;">${h.name}${b.friend ? ' · friend or family' : ''}</p>
      <p class="muted" style="margin:4px 0 0;">${fmtFull(b.arrival)} to ${fmtFull(b.departure)} · ${diff(b.arrival, b.departure)} nights · ${b.guest_count || '?'} guests</p>
      <p class="muted" style="margin:2px 0 0;">${ag ? ag.name : 'Direct booking'}</p>
      ${S.canWrite && html`<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;">
        <button class="btn" style="flex:1;min-height:48px;white-space:nowrap;" onClick=${() => onEdit(b.id)}>Edit this booking</button>
        <button class="btn ghost" style="min-height:48px;" onClick=${() => onOps && onOps(b.id)}>${t('Operations')}</button>
        <button class="btn danger" style="min-height:48px;" onClick=${() => setConfirm(true)}>Remove</button>
      </div>`}
    </div>
    <div class="form" style="gap:14px;">
      <section class="card"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;"><h3 class="eyebrow" style="margin:0;">${t('Money')}</h3>${b.friend ? html`<span style="font-size:13px;font-weight:800;color:#2E4F3E;">${t('Friends — no rent')}</span>` : owed > 0 ? html`<span class="warn" style="font-size:13px;">${fmt(owed)} ${owedWords}</span>` : b.rent_cents > 0 && b.status !== 'cancelled' ? html`<span style="font-size:13px;font-weight:800;color:#2E4F3E;">${t('Paid in full')}</span>` : null}</div>
        ${money.map(([k, val], i) => html`<div class="kpi" style="padding:7px 0;"><span class="muted">${k}</span><span class="amt" style=${i === money.length - 1 ? 'font-size:19px;font-weight:800;' : ''}>${val}</span></div>`)}
        <p class="muted" style="margin:10px 0 0;font-size:14px;">IVA is not set here — your accountant decides the rate.</p>
      </section>
      <section class="card"><h3 class="eyebrow" style="margin-bottom:4px;">${t('Payments')}</h3>
        <p class="muted" style="margin:0 0 8px;">${fmt(received)} / ${fmt(b.rent_cents)} ${t('received')}</p>
        ${(b.payments || []).map(p => { const L = lineOf(p), late = !p.received && L.due && L.due < today(); return html`<div key=${p.id}><div class="row"><div class="grow"><div class="t">${p.label}</div><div class=${'m' + (late ? ' bad' : '')} style=${late ? 'font-weight:700;' : ''}>${p.received ? t('Received') + ' ' + (L.received ? fmtDay(L.received) : '—') : t('Due') + ' ' + (L.due ? fmtDay(L.due) : '—') + (late ? ' · ' + t('overdue') : '')}${L.odd ? html` · <span class="warn" style="font-size:inherit;">${t('check this line')}</span>` : null}</div>${S.canWrite && html`<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;"><button class="small" onClick=${() => togglePay(p)}>${p.received ? 'Mark as not received' : 'Mark as received'}</button><button class="small" onClick=${() => setPay(pay && pay.id === p.id ? null : { id: p.id, amount: String((L.amount || 0) / 100), due: L.due || '' })}>${t('Edit')}</button></div>`}</div><span class="amt">${fmt(L.amount)}</span></div>${pay && pay.id === p.id ? payBox() : null}${got && got.id === p.id ? html`<div class="card" style="padding:12px;margin-top:10px;"><${Field} label=${t('Received on')}><${DateField} past value=${got.on} onChange=${x => setGot(y => Object.assign({}, y, { on: x }))} /><//><div style="display:flex;gap:8px;margin-top:10px;"><button class="btn primary" style="flex:1;min-height:46px;" onClick=${markReceived}>${t('Save')}</button><button class="btn soft" style="min-height:46px;" onClick=${() => setGot(null)}>${t('Cancel')}</button></div></div>` : null}</div>`; })}
        ${pay && !pay.id ? payBox() : null}
        ${S.canWrite && !b.friend && !(pay && !pay.id) && html`<button class="small" style="margin-top:10px;" onClick=${addPayment}>Add a payment line</button>`}
        ${depositsOn(S.bookings) ? null : html`<p class="muted" style="margin:10px 0 0;">Security deposit: ${b.deposit_cents ? fmt(b.deposit_cents) : 'none'}</p>`}
      </section>
      <${DepositSection} S=${S} b=${b} toast=${toast} />
      ${(b.extras || []).length || services.length ? html`<section class="card"><h3 class="eyebrow" style="margin-bottom:4px;">${t('Guest services and extras')}</h3>
        ${(b.extras || []).map(x => ({ label: x.label, price: x.price || 0, cost: x.cost || 0 })).concat(services.map(x => ({ label: x.name, price: x.price_cents || 0, cost: x.cost_cents || 0 }))).map(x => html`<div class="row"><div class="grow"><div class="t">${x.label}</div><div class="m">charged ${fmt(x.price)} · cost ${fmt(x.cost)}</div></div><span style="font-size:14px;font-weight:700;color:#2E4F3E;">Margin ${fmt(x.price - x.cost)}</span></div>`)}
      </section>` : null}
      <section class="card"><h3 class="eyebrow" style="margin-bottom:6px;">${t('Booking notes')}</h3><p style="margin:0;font-size:15px;line-height:1.5;color:#3A342D;">${b.notes || t('No notes yet')}</p></section>
    </div>
    ${confirm && html`<${Confirm} title=${'Remove ' + b.guest_name + '?'} danger confirmLabel="Yes, remove it" onClose=${() => setConfirm(false)}
      lines=${[b.friend ? 'A friend stay — nothing to refund.' : fmt(b.rent_cents) + ' of rent comes off the calendar and your income.' + (received ? ' ' + fmt(received) + ' has already been received.' : '')]}
      note=${t('Nothing is wiped. You can put it back from Settings.')}
      onConfirm=${async () => { await db.softDelete('bookings', b.id); toast(t('Removed. You can put it back from Settings.')); onClose(); }} />`}
    ${drop && html`<${Confirm} title=${t('Remove this payment line?')} danger confirmLabel="Yes, remove it" onClose=${() => setDrop(null)}
      lines=${[drop.label + ' · ' + fmt(lineOf(drop).amount)]}
      note=${lineOf(drop).received ? t('It is marked as received. Removing it takes that amount off the money received.') : null}
      onConfirm=${() => removePay(drop)} />`}
  <//>`;
}

export function ExpenseDetail({ S, id, onClose, onEdit, toast }) {
  const e = S.expenses.find(x => x.id === id);
  const [confirm, setConfirm] = useState(false);
  const [url, setUrl] = useState(null);
  useEffect(() => { if (e && e.receipt_path) db.signedUrl(e.receipt_path).then(setUrl); }, [e && e.receipt_path]);
  if (!e) return null;
  const h = S.houses.find(x => x.id === e.house_id);
  const rows = [['Villa', h ? h.name : 'Shared across all villas'], ['Date on the document', fmtEs(e.date)], ['Invoice number', e.invoice_number || 'None'], ['Base imponible', e.net_cents == null ? 'Not broken out' : fmt(e.net_cents, true)], ['IVA', e.vat_bps ? e.vat_bps / 100 + '% · ' + fmt(e.vat_cents, true) : 'Not stated'], ['Total', fmt(e.gross_cents, true)], ['Paid by', e.method ? e.method.replace('_', ' ') : 'Not stated'], ['Came from', e.source === 'photo' ? 'Photographed invoice' : e.source === 'chat' ? 'What you said' : 'Typed in by hand']];
  return html`<${Sheet} title=${fmt(e.gross_cents)} onClose=${onClose}>
    <span style=${'font-size:12px;font-weight:800;padding:4px 9px;border-radius:6px;background:' + tint(cat(e.category).c, 0.16) + ';color:' + cat(e.category).c}>${cat(e.category).l}</span>
    <p style="margin:10px 0 0;font-size:17px;font-weight:700;">${e.vendor || 'No vendor'}</p>
    <p class="muted" style="margin:4px 0 14px;">${e.description}</p>
    <section class="card">${rows.map(([k, v]) => html`<div class="kpi" style="padding:7px 0;"><span class="muted">${k}</span><span style="font-size:16px;font-weight:600;text-align:right;">${v}</span></div>`)}</section>
    ${url ? html`<img src=${url} alt="Receipt" style="width:100%;border-radius:14px;margin-top:14px;border:1px solid #E7E1D7;" />` : null}
    ${e.needs_review && S.canWrite ? html`<section class="card" style="margin-top:14px;background:#FBF4E7;border-color:#E8D9B8;"><p style="margin:0 0 12px;color:#6B5320;font-size:15px;line-height:1.45;">This one was flagged. Check the amount and the villa, then mark it done.</p><button class="btn block" onClick=${async () => { await db.update('expenses', e.id, { needs_review: false }); toast(t('Marked as checked')); onClose(); }}>It is right — mark as checked</button></section>` : null}
    ${S.canWrite && html`<div style="display:flex;gap:8px;margin-top:14px;">
      <button class="btn" style="flex:1;" onClick=${() => onEdit(e.id)}>Edit this expense</button>
      <button class="btn danger" onClick=${() => setConfirm(true)}>Remove</button>
    </div>`}
    ${confirm && html`<${Confirm} title=${'Remove this expense?'} danger confirmLabel="Yes, remove it" onClose=${() => setConfirm(false)} lines=${[(e.vendor || 'This expense') + ' · ' + fmt(e.gross_cents) + ' comes out of your totals.']} note="The accountant's row shows VOID. Nothing is wiped." onConfirm=${async () => { await db.softDelete('expenses', e.id); toast(t('Removed — the accountant\u2019s row shows VOID')); onClose(); }} />`}
  <//>`;
}

// ---------- settings ----------
// Settings > Removed and cancelled. What was removed is not gone: it is listed here and can be put back.
// (The tab was there from the start and every "remove" message points to it, but it never showed anything.)
// each table by name, so the list of what forms may write (tests/form-writes.test.mjs) sees them
const PUT_BACK = { bookings: id => db.restore('bookings', id), expenses: id => db.restore('expenses', id), tasks: id => db.restore('tasks', id) };
function RemovedSettings({ S, toast }) {
  const [rows, setRows] = useState(null);
  const load = () => Promise.all(['bookings', 'expenses', 'tasks'].map(tb => db.listRemoved(tb, S.ws.id).then(list => list.map(r => ({ tb, r }))).catch(() => [])))
    .then(parts => setRows(parts.flat().sort((a, b) => (String(a.r.deleted_at) < String(b.r.deleted_at) ? 1 : -1))));
  useEffect(() => { load(); }, [S.ws.id]);
  const villa = id => { const h = S.houses.find(x => x.id === id); return h ? h.short_name || h.name : t('All villas'); };
  const cancelled = S.bookings.filter(b => !b.deleted_at && b.status === 'cancelled').map(r => ({ tb: 'bookings', r, cancelled: true }));
  const what = ({ tb, r }) => tb === 'bookings' ? { title: r.guest_name || t('Stay'), meta: villa(r.house_id) + ' · ' + fmtDay(r.arrival) + ' – ' + fmtDay(r.departure) + (r.friend ? '' : ' · ' + fmt(r.rent_cents || 0)) }
    : tb === 'expenses' ? { title: r.vendor || t('Expense'), meta: villa(r.house_id) + ' · ' + fmtDay(r.date) + ' · ' + fmt(r.gross_cents || 0) }
    : { title: r.title || t('Job'), meta: villa(r.house_id) + (r.due ? ' · ' + fmtDay(r.due) : '') };
  const back = async x => {
    if (x.tb === 'bookings') { const taken = clashesFor(S.bookings, x.r.house_id, x.r.arrival, x.r.departure, x.r.id); if (taken.length) return toast(t('Those nights are taken now by') + ' ' + taken[0].guest_name + '. ' + t('Change that stay first.')); }
    // a stay to come of a closed villa stays out: the villa takes no stay to come (the guard of migration 008)
    const shutH = x.tb === 'bookings' ? S.houses.find(h => h.id === x.r.house_id && isClosed(h)) : null;
    if (shutH && becomesAhead(x.r, Object.assign({}, x.r, x.cancelled ? { status: 'option' } : { deleted_at: null }), today())) return toast(shutH.name + ' ' + t('is closed, so it takes no stay to come. Reopen it in Settings, Villas, to book it again.'));
    try { if (x.cancelled) await db.update('bookings', x.r.id, { status: 'option' }); else await PUT_BACK[x.tb](x.r.id); toast(x.cancelled ? t('Put back as an option. Open it to confirm it.') : t('Put back')); db.requestReload(); load(); }
    catch (e) { toast(plainErr(e)); }
  };
  const KIND = { bookings: 'Stay', expenses: 'Expense', tasks: 'Job' };
  const line = (x, tag) => { const w = what(x); return html`<div class="row" key=${x.tb + x.r.id} style="align-items:center;"><div class="grow" style="min-width:0;"><div class="t">${w.title}</div><div class="m">${t(KIND[x.tb])} · ${w.meta}</div><div class="m" style="color:#8A8177;">${tag}</div></div>${S.canWrite ? html`<button class="small" style="flex:0 0 auto;" onClick=${() => back(x)}>${t('Put back')}</button>` : null}</div>`; };
  return html`<section class="card"><h3 class="eyebrow">${t('Removed and cancelled')}</h3><p class="muted" style="margin:0 0 8px;">${t('Nothing here counts in your figures. Put a record back and it counts again.')}</p>
    ${rows === null ? html`<p class="muted" style="margin:0;">${t('Loading…')}</p>` : null}
    ${rows && !rows.length && !cancelled.length ? html`<p class="muted" style="margin:0;">${t('Nothing has been removed or cancelled.')}</p>` : null}
    ${cancelled.map(x => line(x, t('Cancelled')))}
    ${(rows || []).map(x => line(x, t('Removed') + ' ' + fmtDay(String(x.r.deleted_at).slice(0, 10))))}
  </section>`;
}

// The name the app and the assistant call him (site/assistant/owner.js); asked at first start, changed here
function MyName({ user, toast }) {
  const now = typedName(user);
  const [name, setName] = useState(now); const [busy, setBusy] = useState(false);
  const changed = !!cleanName(name) && cleanName(name) !== now;
  async function save() {
    if (!changed || busy) return; setBusy(true);
    try { await db.setMyName(name); toast(t('Saved')); } catch (e) { toast((e && e.message) || t('Could not save. Try again.')); }
    setBusy(false);
  }
  return html`<${Field} label=${t('Your name')}><div class="pair"><input class="input" style="flex:1 1 auto;min-width:0;" value=${name} maxlength="40" autocomplete="given-name" aria-label=${t('Your name')} placeholder=${t('First name')} onInput=${e => setName(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') save(); }} /><button class="btn" style="flex:0 0 auto;" disabled=${!changed || busy} onClick=${save}>${t('Save')}</button></div><//>`;
}

export function Settings({ S, onClose, toast }) {
  // The chosen appearance is kept here so the button follows the tap at once. It used to be read back from storage on the
  // next redraw, and the only thing that caused a redraw was the "Saved" message appearing or going away seconds later.
  const [theme, setTheme] = useState(localStorage.getItem('casa.theme') || 'light');
  const [tab, setTab] = useState('houses');
  const [inv, setInv] = useState({ email: '', role: 'manager' });
  const [askOut, setAskOut] = useState(false);   // Sign out asks first (James, 13 December 2026: not out at one accidental tap)
  const [dropMember, setDropMember] = useState(null);   // the person "Remove" was tapped for: asked first (it took their access away at one tap)
  const [restoreList, setRestoreList] = useState(false);
  // The Admin page (migration 061): offered only when the database says this login is on app_admins. The database
  // refuses everyone else on its own; this only decides whether the button is shown.
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  useEffect(() => { let on = true; if ((S.schema || 0) >= 61) db.rpc('casa_is_admin').then(v => { if (on) setIsAdmin(v === true); }).catch(() => {}); return () => { on = false; }; }, [S.schema, S.user && S.user.id]);
  if (adminOpen) return html`<${AdminPage} onClose=${() => setAdminOpen(false)} toast=${toast} />`;
  const isOwner = S.role === 'owner' || S.role === 'manager' || (S.ws && S.ws.owner_id === S.user.id);
  const removed = S.bookings.filter(b => b.deleted_at || b.status === 'cancelled').concat(S.expenses.filter(e => e.deleted_at));
  const usage = S.ailog || [];
  const month = today().slice(0, 7);
  const thisMonth = usage.filter(u => (u.created_at || '').slice(0, 7) === month);
  const tokens = thisMonth.reduce((n, u) => n + (u.input_tokens || 0) + (u.output_tokens || 0), 0);
  // The estimate is worked out with the makers' prices, which are in US dollars. It was shown with a euro sign, and the
  // note under it named the Gemini price list also when every call went to Claude.
  const isClaude = u => /claude/i.test(u.model || '');
  const est = thisMonth.reduce((n, u) => { const cl = isClaude(u); return n + (u.input_tokens || 0) * (cl ? 3 : 0.3) / 1e6 + (u.output_tokens || 0) * (cl ? 15 : 2.5) / 1e6; }, 0);
  const anyClaude = thisMonth.some(isClaude), anyGemini = thisMonth.some(u => !isClaude(u)) || !thisMonth.length;
  return html`<div class="full"><div class="inner">
    <div class="titlebar"><h2 class="title">${t('Settings')}</h2><button class="small" style="min-height:44px;padding:10px 16px;" onClick=${onClose}>Done</button></div>
    ${isAdmin && html`<section class="card"><h3 class="eyebrow">Admin</h3><p class="muted" style="margin:0 0 10px;">Who can use Casa OS, what each account spends, monthly limits.</p><button class="btn soft" style="width:100%;" onClick=${() => setAdminOpen(true)}>Open the admin page</button></section>`}
    <section class="card"><h3 class="eyebrow">${t('Preferences')}</h3>
      <div class="form" style="gap:14px;">
        <${MyName} user=${S.user} toast=${toast} />
        <${Field} label=${t('Language')}><${Chips} options=${[{ value: 'en', label: 'English' }, { value: 'fr', label: 'Français' }, { value: 'es', label: 'Español' }]} value=${getLang()} onChange=${l => { setLang(l); toast(t('Saved')); }} /><//>
        <${Field} label=${t('Appearance')}><${Chips} options=${[{ value: 'light', label: t('Light') }, { value: 'dark', label: t('Dark') }, { value: 'auto', label: t('Match phone') }]} value=${theme} onChange=${v => { localStorage.setItem('casa.theme', v); applyTheme(); setTheme(v); }} /><//>
      </div>
    </section>
    <${Chips} scroll options=${[['houses', t('Villas')], ['defaults', t('Check-in / out tasks')], ['people', t('Access')], ['agencies', t('Agencies')]].concat((S.schema || 0) >= 30 ? [['contacts', t('Contacts')], ['notes', t('Notes and rules')]] : []).concat([['facts', t('What it has learned')], ['removed', t('Removed and cancelled')], ['ai', t('Assistant usage')]]).map(([value, label]) => ({ value, label }))} value=${tab} onChange=${setTab} />
    ${tab === 'contacts' && html`<${ContactsSettings} S=${S} toast=${toast} />`}
    ${tab === 'notes' && html`<${NotesSettings} S=${S} toast=${toast} />`}
    ${tab === 'houses' && html`<${HousesSettings} S=${S} toast=${toast} />`}
    ${tab === 'defaults' && html`<${DefaultTasksSettings} S=${S} toast=${toast} />`}
    ${tab === 'people' && html`<section class="card"><h3 class="eyebrow">${t('Access')}</h3><p class="muted" style="margin:0 0 6px;">${t('Who can open this workspace, and what they may change.')}</p>
      ${S.members.map(m => html`<div class="member" key=${m.id}><span class="e">${m.email}</span>
        ${isOwner && m.role !== 'owner' ? html`<select class="input" style="width:auto;min-height:40px;padding-right:34px;" value=${m.role} onChange=${async e => { try { await db.update('members', m.id, { role: e.target.value }); toast(t('Saved')); } catch (err) { toast(plainErr(err)); } }}><option value="manager">Can edit</option><option value="viewer">Can only look</option></select>
          <button class="link" onClick=${() => setDropMember(m)}>Remove</button>` : html`<span class="tag">${m.role === 'owner' ? 'Owner' : m.role === 'manager' ? 'Can edit' : 'Can only look'}</span>`}
      </div>`)}
      ${isOwner && html`<div class="form" style="margin-top:14px;gap:8px;">
        <input class="input" type="email" placeholder="name@gmail.com" value=${inv.email} onInput=${e => setInv(Object.assign({}, inv, { email: e.target.value }))} />
        <${Chips} options=${[{ value: 'manager', label: 'Can edit' }, { value: 'viewer', label: 'Can only look' }]} value=${inv.role} onChange=${r => setInv(Object.assign({}, inv, { role: r }))} />
        <button class="btn" disabled=${!/@/.test(inv.email)} onClick=${async () => { try { await db.insert('members', { workspace_id: S.ws.id, email: inv.email.toLowerCase().trim(), role: inv.role }); setInv({ email: '', role: 'manager' }); toast(t('Invited — they sign in with Google using that address')); } catch (e) { toast(plainErr(e)); } }}>Invite</button>
        <p class="muted" style="margin:0;">They sign in with Google using exactly this Gmail address and see this workspace straight away.</p>
      </div>`}
      ${dropMember && html`<${Confirm} title=${t('Take away their access?')} danger confirmLabel=${t('Yes, take it away')} onClose=${() => setDropMember(null)} lines=${[dropMember.email + ' · ' + (dropMember.role === 'manager' ? t('Can edit') : t('Can only look')), t('They will no longer be able to open this workspace. Nothing they entered is removed.')]} note=${t('You can invite them again at any time.')} onConfirm=${async () => { try { await db.remove('members', dropMember.id); toast(t('Removed')); } catch (e) { toast(plainErr(e)); } setDropMember(null); }} />`}
    </section>`}
    ${tab === 'agencies' && html`<${AgenciesSettings} S=${S} toast=${toast} />`}
    ${tab === 'removed' && html`<${RemovedSettings} S=${S} toast=${toast} />`}
    ${tab === 'facts' && html`<section class="card"><h3 class="eyebrow">${t('Memory')}</h3><p class="muted" style="margin:0 0 10px;">${t('What the assistant remembers about your business, across every chat. Tap to edit, or forget it.')}</p>${(() => { const mems = (S.memories || []).filter(m => m.active); const legacy = S.facts.filter(x => x.active && !mems.some(m => m.text === x.label)); const rows = mems.map(m => ({ id: m.id, tbl: 'memories', text: m.text, meta: (m.kind || 'fact') + (m.times_used ? ' · ' + t('used') + ' ' + m.times_used + '×' : '') + (m.confirmed === false ? ' · ' + t('not confirmed yet') : '') })).concat(legacy.map(x => ({ id: x.id, tbl: 'facts', text: x.label, meta: t('fact') }))); if (!rows.length) return html`<p class="muted" style="margin:0;">${t('Nothing yet. Say “remember …” in Chat, or it will offer to remember things as you go.')}</p>`; const groups = {}; rows.forEach(r => { const k = (mems.find(m => m.id === r.id) || {}).subject || t('General'); (groups[k] = groups[k] || []).push(r); }); return Object.keys(groups).sort().map(g => html`<div key=${g}><div class="eyebrow" style="font-size:12px;margin:12px 0 4px;">${g}</div>${groups[g].map(r => html`<div class="row" key=${r.id}><div class="grow"><textarea rows="1" class="input" ref=${fitText} onInput=${e => fitText(e.target)} style="border:none;background:none;padding:6px 0;min-height:0;font-weight:600;resize:none;overflow:hidden;line-height:1.35;display:block;" value=${r.text} readOnly=${!S.canWrite} onBlur=${async e => { const v = e.target.value.trim(); if (S.canWrite && v && v !== r.text) { try { await db.update(r.tbl, r.id, r.tbl === 'memories' ? { text: v, updated_at: new Date().toISOString() } : { label: v }); toast(t('Saved')); } catch (er) { toast(plainErr(er)); } } }} /><div class="m">${r.meta}</div></div>${S.canWrite && html`<button class="small" style="color:#6B2E2E;" onClick=${async () => { try { await db.update(r.tbl, r.id, { active: false }); toast(t('Forgotten')); } catch (er) { toast(plainErr(er)); } }}>${t('Forget')}</button>`}</div>`)}</div>`); })()}</section>`}
    ${tab === 'ai' && (S.schema || 0) >= 52 && html`<${UsageSettings} S=${S} />`}
    ${tab === 'ai' && (S.schema || 0) < 52 && html`<section class="card"><h3 class="eyebrow">Assistant usage this month</h3>
      ${[['Calls', String(thisMonth.length)], ['Tokens', tokens.toLocaleString('es-ES')], ['Estimated spend', '$' + est.toFixed(2).replace('.', ',')], ['Model', (thisMonth[0] || {}).model || 'Gemini'], ['Pricing basis', [anyClaude ? 'Claude Sonnet: $3 in / $15 out per million tokens' : null, anyGemini ? 'Gemini Flash paid tier' : null].filter(Boolean).join(' · ')]].map(([k, v]) => html`<div class="kpi" style="padding:8px 0;"><span class="muted">${k}</span><span style="font-weight:700;">${v}</span></div>`)}
      <p class="muted" style="margin:10px 0 0;">${anyClaude ? t('An estimate in US dollars, worked out from how much the assistant read and wrote this month.') : 'Estimate uses Gemini Flash paid pricing. On the free tier the cost is zero but the daily cap applies.'}</p>
    </section>`}
    <button class="btn danger" onClick=${() => setAskOut(true)}>${t('Sign out')}</button>
    ${askOut && html`<${Confirm} title=${t('Sign out?')} danger confirmLabel=${t('Yes, sign out')} cancelLabel=${t('Stay signed in')} onClose=${() => setAskOut(false)}
      lines=${[S.user && S.user.email ? S.user.email : null, t('To come back, tap Continue with Google and pick this account.')].filter(Boolean)}
      onConfirm=${async () => { setAskOut(false); try { await db.signOut(); } catch (e) { /* signed out locally all the same */ } location.reload(); }} />`}
    <p class="muted" style="margin:4px 0 0;text-align:center;font-size:12px;">${t('Version')} ${runningVersion() || 'dev'}</p>
  </div></div>`;
}

function HousesSettings({ S, toast }) {
  const [edit, setEdit] = useState(null);
  const [adding, setAdding] = useState(false);
  // Closed villas (migration 008) are listed apart, with Reopen. Their past is kept and counts as before.
  const shut = S.houses.filter(isClosed);
  const reopen = async h => { try { await db.update('houses', h.id, { closed_at: null }); toast(h.name + ' ' + t('is open again')); } catch (e) { toast(plainErr(e)); } };
  return html`<section class="card"><h3 class="eyebrow">The villas</h3>
    ${openVillas(S.houses).map(h => html`<div class="row" key=${h.id}><span class="dot" style=${'margin-top:6px;background:' + h.accent}></span><div class="grow"><div class="t">${h.name}</div><div class="m">${h.description || 'No description'}</div></div>${S.canWrite && html`<button class="small" onClick=${() => setEdit(h)}>Edit</button>`}</div>`)}
    ${S.canWrite && html`<button class="btn soft" style="margin-top:12px;width:100%;" onClick=${() => setAdding(true)}>Add a villa</button>`}
    ${shut.length ? html`<h3 class="eyebrow" style="margin-top:18px;">${t('Closed villas')}</h3><p class="muted" style="margin:0 0 4px;">${t('Their past stays and money are kept and still count in your totals. Nothing new can be added to them.')}</p>
      ${shut.map(h => html`<div class="row closed-villa" key=${h.id}><span class="dot" style=${'margin-top:6px;background:' + h.accent}></span><div class="grow"><div class="t">${h.name}</div><div class="m">${t('Closed on')} ${fmtDay(dayOf(h.closed_at))}</div></div>${S.canWrite && html`<button class="small" onClick=${() => reopen(h)}>${t('Reopen')}</button>`}</div>`)}` : null}
    ${(edit || adding) && html`<${HouseForm} S=${S} house=${edit} onClose=${() => { setEdit(null); setAdding(false); }} toast=${toast} />`}
  </section>`;
}

export function HouseForm({ S, house, onClose, toast }) {
  const [v, setV] = useState(() => house ? { name: house.name, short_name: house.short_name, description: house.description || '', accent: house.accent, notes: house.notes || '' } : { name: '', short_name: '', description: '', accent: ACCENTS[S.houses.length % ACCENTS.length], notes: '' });
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [del, setDel] = useState(0); // 0 none, 1 first ask, 2 final ask, 3 close (once migration 008 has run)
  const [typed, setTyped] = useState('');
  useEffect(() => { if (house && house.photo_path) db.signedUrl(house.photo_path).then(setPreview); }, [house]);
  const counts = house ? { b: S.bookings.filter(x => x.house_id === house.id && !x.deleted_at).length, e: S.expenses.filter(x => x.house_id === house.id && !x.deleted_at).length, t: S.tasks.filter(x => x.house_id === house.id && !x.deleted_at).length } : null;
  async function destroy() {
    try { await db.remove('houses', house.id); toast(t('Villa deleted')); onClose(); }
    catch (e) { toast(plainErr(e)); }
  }
  // Deleting a villa takes its stays and their income out of every total, past years included (James, 5 December 2026,
  // decision 19). Once the database can close a villa (migration 008), it is closed instead: its past is kept.
  const canClose = closingOn(S.houses);
  const past = house ? moneyFigures(S.bookings, [], '2000-01-01', '2099-12-31', house.id) : null;   // all its income, any year
  const ahead = house ? staysAhead(S.bookings, house.id, today()) : [];
  const lastOpen = !!house && openVillas(S.houses).filter(h => h.id !== house.id).length === 0;
  // A villa with no record at all (added by mistake) can still be deleted after 008; one with a history is only closed.
  // The notes (migration 030) are read here, removed ones too; until they are known, or if they cannot be read, only
  // Close is offered (the database's guard refuses to delete a villa with a history in any case).
  const [notes, setNotes] = useState(undefined);
  useEffect(() => {
    if (!house || !canClose) return;
    if (!(S.schema >= 30)) { setNotes([]); return; }
    Promise.all([db.list('notes', S.ws.id), db.listRemoved('notes', S.ws.id)]).then(([a, b]) => setNotes(a.concat(b)), () => setNotes(null));
  }, [house && house.id, canClose]);
  const empty = !!house && canClose && Array.isArray(notes) && noHistory(S, house.id, notes);
  const STATE = { enquiry: 'Enquiry', option: 'Option', confirmed: 'Confirmed', in_stay: 'In stay', completed: 'Finished' };
  async function close() {
    try { await db.update('houses', house.id, { closed_at: new Date().toISOString() }); toast(house.name + ' ' + t('is closed. Its past stays and money are kept.')); onClose(); }
    catch (e) { toast(plainErr(e)); }
  }
  const set = (k, val) => setV(x => Object.assign({}, x, { [k]: val }));
  // The short name is what the villa button and every list show. One that was never set apart (it is the full name, as
  // the setup leaves it) follows the name as it is typed. It used to keep the old name after the villa was renamed.
  const setName = val => setV(x => Object.assign({}, x, { name: val, short_name: x.short_name.trim() && x.short_name.trim() === x.name.trim() ? val : x.short_name }));
  async function save() {
    if (!v.name.trim()) { toast(t('Give it a name')); return; }
    try {
      const row = { name: v.name.trim(), short_name: (v.short_name.trim() || v.name.trim()), description: v.description || null, accent: v.accent, notes: v.notes || null };
      if (file) { const shr = await shrinkImage(file, 1400); row.photo_path = await db.uploadFile(S.ws.id, 'houses', shr.blob); }
      if (house) await db.update('houses', house.id, row); else await db.insert('houses', Object.assign({ workspace_id: S.ws.id, sort_order: S.houses.length }, row));
      toast(t('Saved')); onClose();
    } catch (e) { toast(plainErr(e)); }
  }
  return html`<${Sheet} title=${house ? 'Edit ' + house.name : 'New villa'} onClose=${onClose}>
    <div class="form">
      <label class="photo">${preview ? html`<img src=${preview} alt="" />` : 'Tap to add a photo'}<input type="file" accept="image/*" style="display:none;" onChange=${e => { const f = e.target.files[0]; if (f) { setFile(f); setPreview(URL.createObjectURL(f)); } }} /></label>
      <${Field} label="Name"><input class="input" value=${v.name} onInput=${e => setName(e.target.value)} placeholder="Can Blau" /><//>
      <${Field} label="Short name for the switcher"><input class="input" value=${v.short_name} onInput=${e => set('short_name', e.target.value)} placeholder="Blau" /><//>
      <${Field} label="Description"><textarea class="input" value=${v.description} onInput=${e => set('description', e.target.value)} placeholder="6 bedrooms, Sant Josep, sleeps 12, ETV/1284"></textarea><//>
      <${Field} label="Colour"><div class="chips">${ACCENTS.map(a => html`<button class="chip" style=${'width:44px;height:44px;padding:0;border-radius:50%;background:' + a + ';border:3px solid ' + (v.accent === a ? '#1C1A17' : '#FFFDF9')} aria-label=${'Colour ' + a} onClick=${() => set('accent', a)}></button>`)}</div><//>
      <${Field} label="Notes for you"><textarea class="input" value=${v.notes} onInput=${e => set('notes', e.target.value)} placeholder="Gate code, plumber's number"></textarea><//>
      <button class="btn primary" onClick=${save}>Save villa</button>
      ${house && S.canWrite && del === 0 && (canClose ? html`<button class="btn danger" onClick=${() => setDel(3)}>${t('Close villa')}</button>${empty ? html`<button class="btn danger delete-empty" onClick=${() => setDel(1)}>${t('Delete this villa')}</button>` : null}` : html`<button class="btn danger" onClick=${() => setDel(1)}>${t('Delete this villa')}</button>`)}
      ${del === 3 && html`<div style="background:#FBF1F1;border:1px solid #E3C3C3;border-radius:16px;padding:14px 16px;">
        <h3 style="margin:0 0 8px;font-size:18px;font-weight:800;color:#6B2E2E;">${t('Close')} ${house.name}?</h3>
        ${ahead.length ? html`<p style="margin:0 0 8px;font-size:15px;line-height:1.5;color:#3A342D;">${t('It still has stays to come. Cancel them or move them to another villa first:')}</p>
          ${ahead.map(b => html`<p class="stay-ahead" key=${b.id} style="margin:0 0 6px;font-size:15px;font-weight:600;color:#3A342D;">${b.guest_name || t('Stay')} · ${fmtDay(b.arrival)} – ${fmtDay(b.departure)} · ${t(STATE[b.status] || b.status)}</p>`)}
          <div class="form" style="gap:8px;margin-top:6px;"><button class="btn soft" onClick=${() => setDel(0)}>${t('Back')}</button></div>`
        : lastOpen ? html`<p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#3A342D;">${t('It is your only open villa. Add the new villa first, then close this one.')}</p><div class="form" style="gap:8px;"><button class="btn soft" onClick=${() => setDel(0)}>${t('Back')}</button></div>`
        : html`<p style="margin:0 0 8px;font-size:15px;line-height:1.5;color:#3A342D;">${t('Its past stays, payments and expenses are kept. They still count in your totals, in Accounts and in the accountant\u2019s file, for the dates they belong to.')}</p>
          <p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#3A342D;">${t('It is no longer offered for new stays, expenses or jobs, nor in the chat. You can reopen it at any time in Settings, Villas.')}</p>
          <div class="form" style="gap:8px;"><button class="btn danger" onClick=${close}>${t('Yes, close it')}</button><button class="btn soft" onClick=${() => setDel(0)}>${t('Keep it open')}</button></div>`}
      </div>`}
      ${del === 1 && html`<div style="background:#FBF1F1;border:1px solid #E3C3C3;border-radius:16px;padding:14px 16px;">
        <h3 style="margin:0 0 8px;font-size:18px;font-weight:800;color:#6B2E2E;">${t('Delete')} ${house.name}?</h3>
        ${empty ? html`<p class="nothing-lost" style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#3A342D;">${t('It has no stays, expenses, jobs or notes, so nothing else goes with it.')}</p>` : html`
        <p style="margin:0 0 8px;font-size:15px;line-height:1.5;color:#3A342D;">${t('Its bookings are deleted for good, with the payments on them.')} <span style="white-space:nowrap;">${t('Bookings:')} ${counts.b}</span></p>
        ${past.revenue || past.received ? html`<p class="income-goes" style="margin:0 0 8px;font-size:15px;line-height:1.5;color:#6B2E2E;font-weight:700;">${t('Their income disappears from your totals, past years too:')} <span style="white-space:nowrap;">${fmt(past.revenue)} ${t('booked')}</span>, <span style="white-space:nowrap;">${fmt(past.received)} ${t('received')}</span>. ${t('Its expenses stay, so the Net of those years goes down.')}</p>` : null}
        <p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#3A342D;">${t('Its expenses and jobs are kept. From then on they are shared across all villas.')} <span style="white-space:nowrap;">${t('Expenses:')} ${counts.e} · ${t('Jobs:')} ${counts.t}</span></p>`}
        <div class="form" style="gap:8px;"><button class="btn danger" onClick=${() => setDel(2)}>${t('Yes, continue')}</button><button class="btn soft" onClick=${() => setDel(0)}>${t('Keep it')}</button></div>
      </div>`}
      ${del === 2 && html`<div style="background:#6B2E2E;color:#FBF8F2;border-radius:16px;padding:14px 16px;">
        <h3 style="margin:0 0 8px;font-size:18px;font-weight:800;">${t('This cannot be undone')}</h3>
        <p style="margin:0 0 12px;font-size:15px;line-height:1.5;">${t('The villa and its bookings are removed permanently — not to the Removed list, gone. Type the villa name to confirm.')}</p>
        <input class="input" style="background:#FFFDF9;color:#1C1A17;margin-bottom:10px;" placeholder=${house.name} value=${typed} onInput=${e => setTyped(e.target.value)} />
        <div class="form" style="gap:8px;"><button class="btn" style="background:#FBF8F2;color:#6B2E2E;" disabled=${typed.trim().toLowerCase() !== house.name.trim().toLowerCase()} onClick=${destroy}>${t('Permanently delete')}</button><button class="btn" style="background:transparent;color:#FBF8F2;border:1px solid rgba(255,255,255,0.4);" onClick=${() => { setDel(0); setTyped(''); }}>${t('Cancel')}</button></div>
      </div>`}
    </div>
  <//>`;
}

// "15", "12,5", "20 %" -> 1500, 1250, 2000 (hundredths of a percent). Nothing typed -> null. Anything that is not a
// number from 0 to 100 -> undefined: "abc" used to be saved as no percentage and "150" as 150%, both without a word.
const pctToBps = s => { const x = String(s).replace(/[\s%]/g, '').replace(',', '.'); if (!x) return null; if (!/^\d{1,3}(\.\d{1,2})?$/.test(x)) return undefined; const b = Math.round(Number(x) * 100); return b > 0 && b <= 10000 ? b : undefined; };   // 0 is refused: it used to wipe the agency's usual rate with "Saved"
function AgenciesSettings({ S, toast }) {
  const [v, setV] = useState({ name: '', pct: '' });
  const [ask, setAsk] = useState(null); // the agency "Remove" was tapped for: asked about first, like a stay or an expense
  // An agency that is already in the list gets the percentage typed here (it used to answer "Added" and change nothing).
  async function add() {
    const bps = pctToBps(v.pct);
    if (bps === undefined) { toast(t('The percentage must be a number above 0 and up to 100, like 15 or 12,5. Leave it empty if there is none.')); return; }
    try {
      const r = await db.setAgency(S.ws.id, v.name.trim(), bps);
      if (r.did === 'same') { toast(r.row.name + ' ' + t('is already in the list')); return; }
      setV({ name: '', pct: '' }); toast(r.did === 'changed' ? t('Saved') : t('Added'));
    } catch (e) { toast(plainErr(e)); }
  }
  // stays that count and were booked through the agency: once it is gone they are listed as direct bookings
  const used = ask ? S.bookings.filter(b => b.agency_id === ask.id && !b.deleted_at && b.status !== 'cancelled').length : 0;
  return html`<section class="card"><h3 class="eyebrow">Agencies</h3>
    ${S.agencies.map(a => html`<div class="row" key=${a.id}><div class="grow"><div class="t">${a.name}</div><div class="m">${a.commission_bps ? a.commission_bps / 100 + '% commission' : 'commission not set'}</div></div>${S.canWrite && html`<button class="link" onClick=${() => setAsk(a)}>Remove</button>`}</div>`)}
    ${S.canWrite && html`<div class="pair" style="margin-top:12px;"><input class="input" placeholder="Agency name" value=${v.name} onInput=${e => setV(Object.assign({}, v, { name: e.target.value }))} /><input class="input" style="flex:0 0 84px;" inputmode="decimal" placeholder="15 %" value=${v.pct} onInput=${e => setV(Object.assign({}, v, { pct: e.target.value }))} /><button class="btn" style="flex:0 0 auto;" disabled=${!v.name.trim()} onClick=${add}>Add</button></div>`}
    ${ask && html`<${Confirm} title=${t('Remove this agency?')} danger confirmLabel=${t('Yes, remove it')} onClose=${() => setAsk(null)} lines=${[ask.name + (ask.commission_bps ? ' · ' + ask.commission_bps / 100 + '%' : ''), t('Stays booked through it:') + ' ' + used + '.' + (used ? ' ' + t('They keep their commission, but they will be listed as direct bookings.') : '')]} note=${t('It cannot be put back. You would have to add it again.')} onConfirm=${async () => { try { await db.remove('agencies', ask.id); toast(t('Removed')); } catch (e) { toast(plainErr(e)); } setAsk(null); }} />`}
  </section>`;
}

function MemorySettings({ S, toast }) {
  const [edit, setEdit] = useState(null);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const facts = S.facts.filter(x => x.active);
  const save = async (id) => { const label = draft.trim(); if (!label) return; try { if (id) await db.update('facts', id, { label }); else await db.insert('facts', { workspace_id: S.ws.id, label }); toast(t('Saved')); setEdit(null); setAdding(false); setDraft(''); } catch (e) { toast(plainErr(e)); } };
  return html`<section class="card"><h3 class="eyebrow">Memory</h3>
    <p class="muted" style="margin:0 0 8px;">What the assistant remembers about your business. Tap to edit, or forget it.</p>
    ${facts.length ? facts.map(x => html`<div class="row" key=${x.id}>
      <div class="grow">${edit === x.id ? html`<input class="input" value=${draft} autoFocus onInput=${e => setDraft(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') save(x.id); }} /><div style="display:flex;gap:8px;margin-top:8px;"><button class="btn" style="min-height:42px;" onClick=${() => save(x.id)}>Save</button><button class="small" onClick=${() => setEdit(null)}>Cancel</button></div>` : html`<div style="font-size:16px;font-weight:600;line-height:1.4;cursor:pointer;" onClick=${() => S.canWrite && (setEdit(x.id), setDraft(x.label))}>${x.label}</div>`}</div>
      ${S.canWrite && edit !== x.id ? html`<button class="small" style="color:#6B2E2E;" onClick=${async () => { await db.update('facts', x.id, { active: false }); toast(t('Forgotten')); }}>Forget</button>` : null}
    </div>`) : html`<p class="muted" style="margin:0;">Nothing yet. Tell the assistant things like “White Angel is always 15%” and it will ask before remembering.</p>`}
    ${S.canWrite && (adding ? html`<div style="margin-top:12px;"><input class="input" value=${draft} autoFocus placeholder="James is a friend — never charge him" onInput=${e => setDraft(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') save(null); }} /><div style="display:flex;gap:8px;margin-top:8px;"><button class="btn" style="min-height:42px;" onClick=${() => save(null)}>Save</button><button class="small" onClick=${() => { setAdding(false); setDraft(''); }}>Cancel</button></div></div>` : html`<button class="btn soft" style="margin-top:12px;width:100%;" onClick=${() => { setAdding(true); setDraft(''); }}>Add something to remember</button>`)}
  </section>`;
}
