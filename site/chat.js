// Chat: the AI intake. Text, voice, photo → Worker → proposal → Confirm / Change / Discard → saved with Undo.
import { html } from './h.js?vykok25o4g';
import { useState, useEffect, useRef } from 'preact/hooks';
import { CATS, cat, fmt, parseMoney, applyBps, addDays, diff, fmtDay, fmtFull, dayOf, csvForExpenses, download, today, moneySummary, stayMoney } from './lib.js?vykok25o4g';
import { Chips, Mic, Camera, Arrow, DateField, closeOnOutside, CopyChat, MailSheet, CopySheet, copyMessage, holdToSelect, keepAtEnd } from './ui.js?vykok25o4g';
import { clashesFor, ClashSheet } from './forms.js?vykok25o4g';
import * as db from './db.js?vykok25o4g';
import * as ai from './ai.js?vykok25o4g';
import { ensureStayTasks, savePreference, saveContact, stayBundle, turnoverFor, opsStatusOf, opsLabel, sourceLabel } from './ops.js?vykok25o4g';
import { t, getLang, LANG_NAME, VOICE_LOCALE } from './i18n.js?vykok25o4g';
import { depositsOn, depositOf, depositReceived, depositSplit, depositGivenBack, depositMessage, DEPOSIT_METHODS } from './deposits.js?vykok25o4g';
import { isClosed, openVillas, becomesAhead } from './villas.js?vykok25o4g';
// the lines of money on a stay: one source with the stay sheet and the assistant's core
import { paymentTwin, lineSource, openLineFor, markLineReceived, sameRecordAgain, savedFromEarlierPhoto } from './assistant/payments.js';
// is this invoice already filed: one source with the assistant's core (inv4)
import { findInvoice, ivaCleared, clearedWhat, totalByHand, figuresOf, heldOf } from './assistant/invoices.js';

function plainErr(e) { const m = String(e && e.message || e); if (/this villa (is closed|has a history|still has stays to come)/i.test(m)) return db.plainError(e); if (/bookings_check|departure/i.test(m)) return t('The last night must come after the first night.'); if (/Cannot coerce the result|PGRST116/i.test(m)) return t('That could not be saved: the record was not found. Close the app, open it again and try once more.'); if (/row-level security|permission/i.test(m)) return t('You can look but not change things here — ask the owner for edit rights.'); if (/duplicate key|unique/i.test(m)) return t('That one is already in — see the existing record.'); if (/network|fetch/i.test(m)) return t('No connection. Your words are kept — try again in a moment.'); return m; }
const MAX_Q = 6;
const fmtClock = s => String(Math.floor(s / 60)).padStart(1, '0') + ':' + String(s % 60).padStart(2, '0');

// a stay as the Worker reads it: its rent, commission, what the guests are charged for extras (the extras written on it and
// its services not cancelled) and lines of money in euros (the Worker turns them back into cents). The extras are part of
// what the stay still owes (migration 040's rule, James 5 December 2026).
const moneyOf = (b, services) => ({ rent: (b.rent_cents || 0) / 100, commission: (b.commission_cents || 0) / 100, extras: stayMoney(b, services).extrasPrice / 100, payments: (b.payments || []).map(p => Object.assign({ id: p.id, label: p.label, amount: (p.amount || 0) / 100, received: p.received || null, due: p.due || null }, lineSource(p))) });
function context(S) {
  const yearAgo = addDays(today(), -365);
  return {
    today: today(),
    language: LANG_NAME[getLang()] || 'English',
    activeHouse: S.activeHouse === 'all' ? null : S.activeHouse,
    // every villa, so old stays keep their villa; a closed one (migration 008) is marked, and the assistant offers it for nothing new
    houses: S.houses.map(h => Object.assign({ id: h.id, name: h.name, short: h.short_name }, isClosed(h) ? { closed: true } : {})),
    agencies: S.agencies.map(a => ({ name: a.name, commission_pct: a.commission_bps ? a.commission_bps / 100 : null })),
    vendors: [...new Set(S.expenses.map(e => e.vendor).filter(Boolean))].slice(-40),
    tasks: S.tasks.filter(t => t.status === 'open' && !t.deleted_at).slice(-40).map(t => ({ id: t.id, title: t.title, house: (S.houses.find(h => h.id === t.house_id) || {}).short_name, due: t.due, who: t.assignee })),
    stays: S.bookings.filter(b => !b.deleted_at && b.status !== 'cancelled' && b.departure >= today()).slice(0, 20).map(b => ({ guest: b.guest_name, house: (S.houses.find(h => h.id === b.house_id) || {}).short_name, arrival: b.arrival, departure: b.departure, friend: !!b.friend, status: b.status })),
    facts: S.facts.filter(f => f.active && !(f.value && f.value.people_name)).map(f => f.label),
    people: S.facts.filter(f => f.active && f.value && f.value.people_name).map(f => ({ name: f.value.people_name, is: f.value.people_role })),
    deposits_on: depositsOn(S.bookings),
    // the stays to come, and any stay still holding a security deposit (one that left, or was cancelled): it can be given
    // back. Each with its status: the Worker took every stay sent as confirmed.
    bookings: S.bookings.filter(b => !b.deleted_at && b.source !== 'income' && ((b.status !== 'cancelled' && b.departure >= today()) || depositOf(b).state === 'held')).map(b => ({ id: b.id, status: b.status || 'confirmed', ...('deposit_received_on' in b ? { deposit_cents: b.deposit_cents || 0, deposit_received_on: b.deposit_received_on || null, deposit_received_cents: b.deposit_received_cents == null ? null : b.deposit_received_cents, deposit_returned_on: b.deposit_returned_on || null } : {}), guest: b.guest_name, house: (S.houses.find(h => h.id === b.house_id) || {}).short_name, villa: (S.houses.find(h => h.id === b.house_id) || {}).short_name, arrival: b.arrival, departure: b.departure, check_in: b.check_in_time || '15:00', check_out: b.check_out_time || '11:00', friend: b.friend, ops_status: opsStatusOf(b, today()), source: b.source_channel || 'direct', ...moneyOf(b, S.guest_services) })),
    // the stays that left in the last year (not cancelled; the most recent first, at most 80), short, with their money:
    // money received may be for one of them (an agency pays out after check-out). Only a payment card may use them.
    left_stays: S.bookings.filter(b => !b.deleted_at && b.source !== 'income' && b.status !== 'cancelled' && b.departure < today() && b.departure >= yearAgo).sort((a, b) => a.departure < b.departure ? 1 : a.departure > b.departure ? -1 : 0).slice(0, 80).map(b => ({ id: b.id, status: b.status || 'completed', guest: b.guest_name, house: (S.houses.find(h => h.id === b.house_id) || {}).short_name, arrival: b.arrival, departure: b.departure, friend: !!b.friend, source: b.source_channel || 'direct', ...moneyOf(b, S.guest_services) })),
    // every stay in the records, past ones included (not cancelled; the latest arrival first, at most 500), short: a booking
    // read off a document is compared with them, so one already in the records is not filed again (boo2)
    all_stays: S.bookings.filter(b => !b.deleted_at && b.source !== 'income' && b.status !== 'cancelled').sort((a, b) => a.arrival < b.arrival ? 1 : a.arrival > b.arrival ? -1 : 0).slice(0, 500).map(b => ({ id: b.id, guest: b.guest_name, house: (S.houses.find(h => h.id === b.house_id) || {}).short_name, arrival: b.arrival, departure: b.departure, status: b.status })),
    guests: (S.guests || []).map(g => ({ name: g.name, vip: g.vip, preferences: (g.preferences || []).map(p => p.key + ': ' + p.value) })),
    ops: S.bookings.filter(b => !b.deleted_at && b.source !== 'income' && b.status !== 'cancelled' && b.departure >= today()).slice(0, 12).map(b => { const bd = stayBundle(S, b); const tv = turnoverFor(S, b); return { booking_id: b.id, guest: b.guest_name, checkin_pending: bd.checkin.filter(x => x.status !== 'completed').map(x => x.title), checkout_pending: bd.checkout.filter(x => x.status !== 'completed').map(x => x.title), problems: bd.tasks.filter(x => x.status === 'problem').map(x => x.title), services: bd.services.map(s => ({ id: s.id, name: s.name, date: s.date, time: s.time, status: s.status })), events: bd.events.map(e => ({ id: e.id, name: e.name, date: e.date, time: e.start_time })), open_requests: bd.requests.filter(r => r.status !== 'completed').map(r => ({ id: r.id, text: r.text, status: r.status })), turnover_hours: tv && tv.hours !== null ? tv.hours : null }; }),
    // the expenses of the last 120 days with their invoice numbers: an invoice photographed twice is found (inv4)
    expenses: S.expenses.filter(e => !e.deleted_at && (e.date || '') >= addDays(today(), -120)).sort((a, b) => (a.date || '') < (b.date || '') ? 1 : (a.date || '') > (b.date || '') ? -1 : 0).slice(0, 150).map(e => ({ id: e.id, vendor: e.vendor, amount: e.gross_cents / 100, date: e.date, invoice: e.invoice_number || null, house: (S.houses.find(h => h.id === e.house_id) || {}).short_name || null })),
    // with one villa chosen on screen, "still owed" answers for that villa, as Accounts does
    money_summary: moneySummary(S.bookings, S.expenses, S.houses, today(), S.guest_services, S.activeHouse === 'all' ? null : S.activeHouse)
  };
}

// "8", "8 am", "08:00", "17h30" -> "08:00" / "17:30"; anything else -> null
export function clockTime(v) {
  const m = String(v === null || v === undefined ? '' : v).trim().toLowerCase().match(/^(\d{1,2})(?:[:.h](\d{2}))?(?::\d{2})?\s*(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]); const min = Number(m[2] || 0);
  if (m[3] === 'pm' && h < 12) h += 12; if (m[3] === 'am' && h === 12) h = 0;
  return h > 23 || min > 59 ? null : String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}
// answer buttons: each answer once, whatever its capitals ("Direct" and "direct" were shown as two buttons)
const onceEach = options => { const seen = new Set(); return options.filter(o => { const k = String(o && typeof o === 'object' ? (o.label != null ? o.label : o.id) : o).trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };

// a day the card can show: YYYY-MM-DD and a real day. A date copied as printed ("03/12/2026") showed "undefined NaN".
// the sources a booking can come from (the same list as the stay sheet's Booking source)
const SOURCE_CHANNELS = ['direct', 'airbnb', 'booking_com', 'agency', 'referral', 'returning', 'other'];
// Two ways of writing one family ("Garcia family", "the Garcias", "García"): a word of the name in common, once words that
// are no name are taken out (family, Familie, the, los...). Rule C: money for a new booking goes only onto that family's
// new stay.
const NOT_NAME = new Set(['the', 'family', 'familia', 'famille', 'familie', 'fam', 'los', 'las', 'les', 'le', 'la', 'el', 'die', 'de', 'het', 'van', 'von', 'mr', 'mrs', 'ms', 'herr', 'frau', 'meneer', 'mevrouw', 'monsieur', 'madame', 'sr', 'sra', 'and', 'y', 'et', 'und', 'en']);
const nameWords = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 1 && !NOT_NAME.has(w)).map(w => w.replace(/(?:es|s)$/, ''));
const guestFits = (a, b) => { const x = nameWords(a), y = new Set(nameWords(b)); return x.length > 0 && x.some(w => y.has(w)); };
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v;
const dayOr = (v, none) => isDay(v) ? fmtFull(v) : none;
// what the card shows for a proposal
// fromDoc: the card was read off a photographed document (its message carries the photo)
// newStay: money for a new booking whose card is confirmed: the stay that card made (shown only; Confirm decides again)
// newOpts: the new bookings read with this money whose cards still wait (rule C, round 9), offered among its stays;
// picked: the key of the one he picked
// (4/24) the IVA rate he stated with a new total on "Change an expense" (a percent, 0 to 100), or null
const rateWithTotal = f => f.amount != null && f.vat_pct != null && f.vat_pct !== '' && Number.isFinite(Number(f.vat_pct)) && Number(f.vat_pct) >= 0 && Number(f.vat_pct) <= 100 ? Number(f.vat_pct) : null;
function fieldRows(S, p, fromDoc, newStay, newOpts, picked) {
  const f = p.fields || {}; const src = {}; (p.field_sources || []).forEach(x => { src[x.field] = x.source; });
  const H = id => (S.houses.find(h => h.id === id) || {}).name;
  const rows = [];
  const add = (key, label, val, type, choices) => rows.push({ key, label, val, type: type || 'text', choices, source: src[key] });
  const houseChoices = openVillas(S.houses).map(h => ({ value: h.id, label: h.short_name }));
  if (p.kind === 'create_booking') {
    add('house_id', 'Villa', H(f.house_id) || 'Not set', 'choice', houseChoices);
    add('arrival', 'First night', dayOr(f.arrival, 'Not set'), 'date');
    add('departure', 'Leaves', isDay(f.departure) ? fmtFull(f.departure) + (isDay(f.arrival) ? ' · ' + diff(f.arrival, f.departure) + ' nights' : '') : 'Not set', 'date');
    add('guest_name', 'Guest', f.guest_name || 'Not given yet', 'text');
    add('friend', 'Who', f.friend ? 'Friends or family — no rent' : 'Paying guest', 'choice', [{ value: false, label: 'Paying guest' }, { value: true, label: 'Friend or family' }]);
    if (!f.friend) {
      add('rent', 'Rent', f.rent != null ? fmt(Math.round(f.rent * 100)) : 'Not set', 'money');
      add('agency_name', 'Agency', f.agency_name || 'Direct', 'text');
      add('commission_pct', 'Commission', f.commission_pct != null ? f.commission_pct + '%' + (f.rent != null ? ' · ' + fmt(applyBps(Math.round(f.rent * 100), Math.round(f.commission_pct * 100))) : '') : (f.agency_name ? 'Not set' : '—'), 'number');
      // the stay's security deposit (deposit_cents), not the rent's first part: "Deposit" now reads Acompte / Señal
      add('deposit', 'Security deposit', f.deposit != null ? fmt(Math.round(f.deposit * 100)) : 'None', 'money');
    }
    add('guest_count', 'Guests', f.guest_count != null ? String(f.guest_count) : 'Not set', 'number');
    add('status', 'Status', f.status === 'confirmed' ? 'Confirmed' : f.status === 'enquiry' ? 'Enquiry' : 'Option', 'choice', [{ value: 'enquiry', label: 'Enquiry' }, { value: 'option', label: 'Option' }, { value: 'confirmed', label: 'Confirmed' }]);
  } else if (p.kind === 'create_expense') {
    add('amount', 'Total', f.amount != null ? (f.currency && f.currency !== 'EUR' ? f.currency + ' ' + f.amount + ' — not converted' : fmt(Math.round(f.amount * 100), true)) : 'Not set', 'money');
    add('vendor', 'Paid to', f.vendor || 'Not set', 'text');
    add('category', 'Category', cat(f.category).l, 'choice', Object.keys(CATS).map(k => ({ value: k, label: CATS[k].l })));
    add('house_id', 'Villa', H(f.house_id) || 'Not set', 'choice', houseChoices);
    add('date', 'Date', dayOr(f.date, 'Not set'), 'date');
    add('method', 'Paid by', f.method ? f.method.replace('_', ' ') : 'Not set', 'choice', [['cash', 'Cash'], ['transfer', 'Transfer'], ['card', 'Card'], ['direct_debit', 'Direct debit']].map(([value, label]) => ({ value, label })));
    if (f.invoice_number) add('invoice_number', 'Invoice number', f.invoice_number, 'text');
    if (f.net != null) add('net', 'Base imponible', fmt(Math.round(f.net * 100), true), 'readonly');
    if (f.vat != null) add('vat', 'IVA' + (f.vat_pct != null ? ' ' + f.vat_pct + '%' : ''), fmt(Math.round(f.vat * 100), true), 'readonly');
    // (4/24) a rate he stated with a corrected total is written with no IVA beside it: the card shows it before Confirm
    else if (f.vat_pct != null && f.vat_pct !== '' && Number.isFinite(Number(f.vat_pct))) add('vat_pct', 'IVA rate', Number(f.vat_pct) + '%', 'readonly');
    // (4/24, round 7) his base and IVA held that do not fit this total are left empty: the card says so, with what they make
    { const h = f.amount != null && f.net == null && f.vat == null && p.read ? heldOf(p.read) : null;
      if (h && h.net != null && h.vat != null) add('iva_left', 'Base and IVA', t('Left empty: {n} and {v} make {x}').replace('{n}', fmt(Math.round(h.net * 100), true)).replace('{v}', fmt(Math.round(h.vat * 100), true)).replace('{x}', fmt(Math.round(h.net * 100) + Math.round(h.vat * 100), true)), 'readonly');
      else if (h && (h.net != null || h.vat != null)) add('iva_left', 'Base and IVA', t('Left empty: they do not fit this total'), 'readonly'); }
    add('description', 'Description', f.description || 'Not set', 'text');
  } else if (p.kind === 'add_extra') {
    const bk = S.bookings.find(b => b.id === f.booking_id);
    add('extra_label', 'Extra', f.extra_label || 'Not set', 'text');
    add('guest_name', 'For', bk ? bk.guest_name + ' · ' + fmtDay(bk.arrival) + ' to ' + fmtDay(bk.departure) : (f.guest_name || 'Not set'), bk ? 'readonly' : 'text');
    add('extra_cost', 'Costs you', f.extra_cost != null ? fmt(Math.round(f.extra_cost * 100)) : 'Not set', 'money');
    add('extra_price', 'You charge', f.extra_price != null ? fmt(Math.round(f.extra_price * 100)) : 'Not set', 'money');
    add('margin_view', 'Margin', f.extra_cost != null && f.extra_price != null ? fmt(Math.round((f.extra_price - f.extra_cost) * 100)) : '—', 'readonly');
    add('house_id', 'Villa', H(f.house_id) || 'Not set', 'choice', houseChoices);
  } else if (p.kind === 'record_payment') {
    add('amount', 'Received', f.amount != null ? (f.currency && f.currency !== 'EUR' ? f.currency + ' ' + f.amount + ' — not converted' : fmt(Math.round(f.amount * 100), true)) : 'Not set', 'money');
    add('guest_name', 'From', f.guest_name || 'Not set', 'text');
    add('payment_label', 'For', f.payment_label || 'Not set', 'choice', ['Deposit', 'Balance', 'Extra', 'Tip', 'Other'].map(v => ({ value: v, label: v })));
    add('house_id', 'Villa', H(f.house_id) || 'Not set', 'choice', houseChoices);
    add('date', 'Date', dayOr(f.date, 'Not set'), 'date');
    add('method', 'Paid by', f.method ? f.method.replace('_', ' ') : 'Not set', 'choice', [['cash', 'Cash'], ['transfer', 'Transfer'], ['card', 'Card']].map(([value, label]) => ({ value, label })));
    const bk = S.bookings.find(b => b.id === f.booking_id && !b.deleted_at);
    // the planned line this money marks received, while it is still open on the stay
    const line = bk && f.payment_line_id ? (bk.payments || []).find(x => x.id === f.payment_line_id && !x.received) : null;
    if (line) add('marks_view', 'Marks', 'the ' + line.label + ' of ' + fmt(line.amount) + ' as received', 'readonly');
    // the stay is his choice: the stays to come and those that left in the last year, or No stay (money of the villa).
    // A card read off a document never goes to no stay without his word (it was "Recorded as income for the villa").
    const short = b => (S.houses.find(h => h.id === b.house_id) || {}).short_name || '';
    const yearAgo = addDays(today(), -365);
    const stays = S.bookings.filter(b => !b.deleted_at && b.source !== 'income' && b.status !== 'cancelled' && b.departure >= yearAgo).sort((a, b) => a.arrival < b.arrival ? -1 : 1);
    const nw = !bk && !f.no_stay && !newStay && picked ? (newOpts || []).find(o => o.key === picked) : null;
    add('booking_id', 'Goes to', bk ? bk.guest_name + ' · ' + fmtDay(bk.arrival) : f.no_stay ? 'No stay — income for the villa' : newStay ? newStay.guest_name + ' · ' + fmtDay(newStay.arrival) : nw ? nw.label : p.document || fromDoc || p.for_new_stay || p.pick_stay ? 'Not set' : 'Recorded as income for the villa', 'choice', (newOpts || []).concat(stays.map(b => ({ value: b.id, label: b.guest_name + ' · ' + short(b) + ' · ' + fmtDay(b.arrival) }))).concat([{ value: '__no_stay', label: 'No stay' }]));
  } else if (p.kind === 'security_deposit') {
    const bk = S.bookings.find(b => b.id === f.booking_id && !b.deleted_at); const d = bk ? depositOf(bk) : null;
    // The stay is a choice of the stays that fit this step: holding a deposit (given back), or none or one still to come
    // (arrived). A card that came without its stay, or after two stays were named, could never be confirmed.
    const short = b => (S.houses.find(h => h.id === b.house_id) || {}).short_name || '';
    const stayName = b => b.guest_name + ' · ' + short(b) + ' · ' + fmtDay(b.arrival) + ' to ' + fmtDay(b.departure) + (b.status === 'cancelled' ? ' · cancelled' : '');
    const fits = b => !b.deleted_at && b.source !== 'income' && (f.deposit_step === 'returned' ? depositOf(b).state === 'held' : b.status !== 'cancelled' && b.departure >= today() && ['none', 'due'].includes(depositOf(b).state));
    const nw = !bk && !newStay && picked ? (newOpts || []).find(o => o.key === picked) : null;
    add('booking_id', 'Stay', bk ? stayName(bk) : newStay ? stayName(newStay) : nw ? nw.label : 'Not set', 'choice', (newOpts || []).concat(S.bookings.filter(fits).map(b => ({ value: b.id, label: stayName(b) }))));
    if (f.deposit_step === 'returned') {
      // one rule for these rows and for the write (site/deposits.js): given back = what he said went back, else what
      // arrived less what was kept; kept = what he said was kept, else what arrived less what went back
      const c = x => x == null ? null : typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 100) : NaN;
      const s = d && d.receivedOn ? depositSplit(d.got, c(f.amount), c(f.kept)) : { back: c(f.amount), kept: c(f.kept) };
      add('amount', 'Given back', Number.isFinite(s.back) ? fmt(s.back) : 'Not set', 'money');
      add('kept', 'Kept', Number.isFinite(s.kept) ? fmt(s.kept) : 'Not set', 'money');
      if (s.kept > 0) add('kept_note', 'Why kept', f.kept_note || 'Not set', 'text');
      add('date', 'Given back on', fmtFull(f.date || today()), 'date');
    } else {
      add('amount', 'Arrived', f.amount != null ? (Number.isFinite(f.amount) ? fmt(Math.round(f.amount * 100)) : 'Not set') : d && d.agreed ? fmt(d.agreed) : 'Not set', 'money');
      add('date', 'Arrived on', fmtFull(f.date || today()), 'date');
      // only the ways the database accepts (migration 007): "direct debit" from the model is shown as not set
      const how = DEPOSIT_METHODS.includes(f.method) ? f.method : null;
      add('method', 'Paid by', how ? (how === 'card_hold' ? 'Card hold' : how.replace('_', ' ')) : 'Not set', 'choice', [['cash', 'Cash'], ['transfer', 'Transfer'], ['card', 'Card'], ['card_hold', 'Card hold']].map(([value, label]) => ({ value, label })));
      add('counts_view', 'Accounts', 'Not rent: held for the guest, not counted as income', 'readonly');
    }
  } else if (p.kind === 'send_message') {
    add('channel', 'Send by', f.channel === 'whatsapp' ? 'WhatsApp' : f.channel === 'email' ? 'Email' : 'Not set', 'choice', [{ value: 'email', label: 'Email' }, { value: 'whatsapp', label: 'WhatsApp' }]);
    add('to', f.channel === 'whatsapp' ? 'Number' : 'To', f.to || 'Not set', 'text');
    if (f.channel !== 'whatsapp') add('subject', 'Subject', f.subject || 'Not set', 'text');
    add('message', 'Message', f.message || 'Not set', 'text');
  } else if (p.kind === 'add_service' || p.kind === 'add_event' || p.kind === 'add_request' || p.kind === 'set_status' || p.kind === 'set_source' || p.kind === 'remember_preference' || p.kind === 'update_service' || p.kind === 'update_request' || p.kind === 'update_stay_task') {
    const stayChoices = S.bookings.filter(b => !b.deleted_at && b.source !== 'income' && b.status !== 'cancelled' && b.departure >= today()).map(b => ({ value: b.id, label: b.guest_name + ' · ' + (H(b.house_id) || '') }));
    const bk = S.bookings.find(b => b.id === f.booking_id);
    const stayLabel = bk ? bk.guest_name + ' · ' + H(bk.house_id) + ' · ' + fmtDay(bk.arrival) : 'Not set';
    if (p.kind !== 'remember_preference' && p.kind !== 'update_service' && p.kind !== 'update_request' && p.kind !== 'update_stay_task') add('booking_id', 'Stay', stayLabel, 'choice', stayChoices);
    if (p.kind === 'add_service') { add('service_name', 'Service', f.service_name || 'Not set', 'text'); add('date', 'Date', dayOr(f.date, 'Not set'), 'date'); add('time', 'Time', f.time || 'Not set', 'text'); add('provider', 'Provider', f.provider || 'Not set', 'text'); add('price', 'Charged to guest', f.price != null ? fmt(Math.round(f.price * 100)) : 'Not set', 'money'); add('cost', 'Costs you', f.cost != null ? fmt(Math.round(f.cost * 100)) : 'Not set', 'money'); }
    if (p.kind === 'add_event') { add('event_name', 'Event', f.event_name || 'Not set', 'text'); add('date', 'Date', dayOr(f.date, 'Not set'), 'date'); add('start_time', 'Start', f.start_time || 'Not set', 'text'); add('end_time', 'End', f.end_time || 'Not set', 'text'); add('location', 'Where', f.location || 'Not set', 'text'); }
    if (p.kind === 'add_request') { add('request_text', 'Request', f.request_text || 'Not set', 'text'); add('assignee', 'Who handles it', f.assignee || 'Not set', 'text'); }
    if (p.kind === 'set_status') add('ops_status', 'New status', f.ops_status ? opsLabel(f.ops_status) : 'Not set', 'choice', ['inquiry','tentative','confirmed','deposit_paid','preparing','checked_in','checked_out','completed','cancelled'].map(v => ({ value: v, label: opsLabel(v) })));
    if (p.kind === 'set_source') add('source_channel', 'Source', f.source_channel ? sourceLabel(f.source_channel) : 'Not set', 'choice', SOURCE_CHANNELS.map(v => ({ value: v, label: sourceLabel(v) })));
    if (p.kind === 'remember_preference') { add('people_name', 'Guest', f.people_name || 'Not set', 'text'); add('preference_key', 'Type', f.preference_key || 'other', 'choice', ['allergy','diet','children','mobility','bedroom','drinks','temperature','privacy','birthday','anniversary','vip','other'].map(v => ({ value: v, label: v }))); add('preference_value', 'Remember', f.preference_value || 'Not set', 'text'); }
    if (p.kind === 'update_service') { const sv = (S.guest_services || []).find(x => x.id === f.service_id); add('target', 'Service', sv ? sv.name : 'Not found', 'readonly'); add('service_status', 'Status', f.service_status || 'unchanged', 'choice', ['requested','booked','confirmed','delivered','cancelled'].map(v => ({ value: v, label: v }))); if (f.price != null) add('price', 'Charged to guest', fmt(Math.round(f.price * 100)), 'money'); }
    if (p.kind === 'update_request') { const rq = (S.guest_requests || []).find(x => x.id === f.request_id); add('target', 'Request', rq ? rq.text : 'Not found', 'readonly'); add('request_status', 'Status', f.request_status || 'unchanged', 'choice', ['received','assigned','in_progress','completed'].map(v => ({ value: v, label: v.replace('_', ' ') }))); }
    if (p.kind === 'update_stay_task') { const stt = (S.stay_tasks || []).find(x => x.id === f.stay_task_id); add('target', 'Task', stt ? stt.title : 'Not found', 'readonly'); add('stay_task_status', 'Status', f.stay_task_status || 'unchanged', 'choice', ['pending','in_progress','completed','problem'].map(v => ({ value: v, label: v.replace('_', ' ') }))); }
  } else if (p.kind === 'create_task') {
    add('title', 'Job', f.title || 'Not set', 'text');
    add('house_id', 'Villa', H(f.house_id) || 'All villas', 'choice', houseChoices);
    add('task_category', 'Type', f.task_category ? cat(f.task_category).l : 'Not set', 'choice', Object.keys(CATS).slice(0, 16).map(k => ({ value: k, label: CATS[k].l })));
    add('due', 'Due', dayOr(f.due, 'No date'), 'date');
    add('assignee', 'Who', f.assignee || 'Unassigned', 'text');
  } else if (p.kind === 'complete_task') {
    const job = S.tasks.find(x => x.id === f.task_id);
    add('title', 'Job', job ? job.title : (f.title || 'Not matched'), 'readonly');
    add('amount', 'Cost', f.amount != null ? fmt(Math.round(f.amount * 100)) : 'No cost', 'money');
  } else if (p.kind === 'update_booking' || p.kind === 'delete_booking') {
    const b = S.bookings.find(x => x.id === f.booking_id);
    // the year is shown when the stay is not this year's, or the new dates are in another year: a cancellation or a change
    // must name which of a guest's stays it touches (3 to 17 July 2027, not 2028) (boo6, boo10)
    const yr = s => String(s || '').slice(0, 4);
    const showYr = !!b && (yr(b.arrival) !== yr(today()) || (isDay(f.arrival) && yr(f.arrival) !== yr(b.arrival)) || (isDay(f.departure) && yr(f.departure) !== yr(b.departure)));
    const dayYr = (s, other) => fmtDay(s) + (showYr && (other === undefined || yr(s) !== yr(other)) ? ' ' + yr(s) : '');
    const fullYr = s => fmtFull(s) + (b && yr(s) !== yr(b.arrival) ? ' ' + yr(s) : '');
    add('target', 'Booking', b ? b.guest_name + ' · ' + dayYr(b.arrival, b.departure) + ' to ' + dayYr(b.departure) : 'Not found', 'readonly');
    // boo10: a cancellation sets the status only; the money received on the stay stays on it, and the card says so
    if (p.kind === 'update_booking' && f.status === 'cancelled') { const got = b ? (b.payments || []).filter(x => x.received).reduce((n, x) => n + (Number(x.amount) || 0), 0) : 0; add('status', 'New status', 'Cancelled', 'readonly'); add('received', 'Money received', got > 0 ? fmt(got) + ' stays recorded on the stay' : 'None received', 'readonly'); }
    else if (p.kind === 'update_booking') { if (f.arrival) add('arrival', 'New first night', fullYr(f.arrival), 'date'); if (f.departure) add('departure', 'New last day', fullYr(f.departure), 'date'); if (f.rent != null) add('rent', 'New rent', fmt(Math.round(f.rent * 100)), 'money'); if (f.guest_name) add('guest_name', 'New name', f.guest_name, 'text'); if (f.status) add('status', 'New status', f.status, 'text'); if (f.guest_count != null) add('guest_count', 'Guests', String(f.guest_count), 'number'); if (f.house_id) add('house_id', 'Move to', H(f.house_id), 'choice', houseChoices); if (f.check_in_time) add('check_in_time', 'New check-in time', String(f.check_in_time).slice(0, 5), 'text'); if (f.check_out_time) add('check_out_time', 'New check-out time', String(f.check_out_time).slice(0, 5), 'text'); }
  } else if (p.kind === 'update_task' || p.kind === 'delete_task') {
    const job = S.tasks.find(x => x.id === f.task_id);
    add('target', 'Job', job ? job.title : 'Not found', 'readonly');
    if (p.kind === 'update_task') { if (f.title) add('title', 'New title', f.title, 'text'); if (f.due) add('due', 'New date', fmtFull(f.due), 'date'); if (f.assignee) add('assignee', 'Who', f.assignee, 'text'); if (f.task_category) add('task_category', 'Type', cat(f.task_category).l, 'choice', Object.keys(CATS).slice(0, 16).map(k => ({ value: k, label: CATS[k].l }))); }
  } else if (p.kind === 'update_expense' || p.kind === 'delete_expense') {
    const e = S.expenses.find(x => x.id === f.expense_id);
    add('target', 'Expense', e ? (e.vendor || 'Expense') + ' · ' + fmt(e.gross_cents) + ' · ' + fmtDay(e.date) : 'Not found', 'readonly');
    if (p.kind === 'update_expense') { const rate = rateWithTotal(f); if (f.amount != null) add('amount', 'New total', fmt(Math.round(f.amount * 100), true), 'money'); const gone = e && f.amount != null ? clearedWhat(ivaCleared(e, Math.round(f.amount * 100), rate != null)) : null; if (gone) add('iva_cleared', { base_iva: 'Base and IVA', base: 'Base', iva: 'IVA', rate: 'IVA rate' }[gone], t(gone === 'base_iva' ? 'Left empty: they were read for {x}' : 'Left empty: it was read for {x}').replace('{x}', fmt(e.gross_cents, true)), 'readonly'); if (rate != null) add('vat_pct', 'IVA rate', rate + '%', 'readonly'); if (f.vendor) add('vendor', 'Paid to', f.vendor, 'text'); if (f.category) add('category', 'Category', cat(f.category).l, 'choice', Object.keys(CATS).map(k => ({ value: k, label: CATS[k].l }))); if (f.date) add('date', 'Date', fmtFull(f.date), 'date'); if (f.method) add('method', 'Paid by', f.method, 'text'); }
  } else if (p.kind === 'remember_fact') {
    add('fact_label', 'Remember', f.fact_label || p.summary, 'text');
    if (f.people_name) add('people_role', f.people_name + ' is', f.people_role || 'unknown', 'text');
  } else if (p.kind === 'export_csv') {
    add('house_id', 'Villa', f.house_id ? H(f.house_id) : 'All villas', 'choice', houseChoices.concat([{ value: null, label: 'All villas' }]));
    add('period', 'Dates', f.period === 'year' ? 'This year' : f.period === 'all' ? 'All time' : 'This month', 'choice', [{ value: 'this_month', label: 'This month' }, { value: 'year', label: 'This year' }, { value: 'all', label: 'All time' }]);
  } else if (p.kind === 'add_note') {
    add('note', 'Note', f.note || p.summary, 'text');
    add('house_id', 'Villa', H(f.house_id) || 'All villas', 'choice', houseChoices);
  } else if (p.kind === 'remember_contact') {
    add('people_name', 'Who', f.people_name || 'Not set', 'text');
    add('phone', 'Phone', f.phone || 'Not set', 'text');
    add('email', 'Email', f.email || 'Not set', 'text');
  }
  return rows;
}
const TITLES = { remember_contact: 'Contact', add_service: 'Guest service', add_event: 'Event', add_request: 'Guest request', remember_preference: 'Guest preference', set_status: 'Stay status', set_source: 'Booking source', update_service: 'Service update', update_request: 'Request update', update_stay_task: 'Prep task', add_extra: 'Extra for a guest', send_message: 'Message to send', record_payment: 'Money received', security_deposit: 'Security deposit', create_booking: 'Booking', create_expense: 'Expense', create_task: 'Job', complete_task: 'Job done', remember_fact: 'Remember this', export_csv: 'For your accountant', add_note: 'Note', update_booking: 'Change a booking', update_task: 'Change a job', update_expense: 'Change an expense', delete_booking: 'Remove a booking', delete_task: 'Remove a job', delete_expense: 'Remove an expense' };
const SAVE = { remember_contact: 'Save contact', add_service: 'Confirm service', add_event: 'Confirm event', add_request: 'Confirm request', remember_preference: 'Yes, remember it', set_status: 'Confirm status', set_source: 'Confirm source', update_service: 'Confirm', update_request: 'Confirm', update_stay_task: 'Confirm', add_extra: 'Add the extra', send_message: 'Open and send', record_payment: 'Confirm payment received', security_deposit: 'Confirm deposit', create_booking: 'Confirm booking', create_expense: 'Confirm expense', create_task: 'Confirm job', complete_task: 'Confirm', remember_fact: 'Yes, remember it', export_csv: 'Make the file', add_note: 'Keep the note', update_booking: 'Apply the change', update_task: 'Apply the change', update_expense: 'Apply the change', delete_booking: 'Yes, remove it', delete_task: 'Yes, remove it', delete_expense: 'Yes, remove it' };

export function Chat({ S, open, toast }) {
  const threadRef = useRef(null);
  const [mailDraft, setMailDraft] = useState(null);
  const T = today();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setBusy(false); }, []);
  const runSeq = useRef(0), abandoned = useRef(0);
  useEffect(() => { if (!busy) return; const t0 = setTimeout(() => { abandoned.current = runSeq.current; setBusy(false); toast(t('That took too long — say it again')); }, 90000); return () => clearTimeout(t0); }, [busy]); // busy watchdog: the run it gives up on is dropped when it answers late
  useEffect(() => { if (session && session.cardMsgId && S.messages.length && !S.messages.some(m => m.id === session.cardMsgId) && !local.some(m => m.id === session.cardMsgId)) setSession(s => s ? Object.assign({}, s, { cardMsgId: null }) : s); }, [S.messages.length]);
  const [rec, setRec] = useState(null);       // { locked }
  const [transcriptReady, setTranscriptReady] = useState(false);
  const [recSec, setRecSec] = useState(0);
  useEffect(() => { if (!rec) { setRecSec(0); return; } const t0 = Date.now(); const iv = setInterval(() => setRecSec(Math.floor((Date.now() - t0) / 1000)), 250); return () => clearInterval(iv); }, [!!rec]);
  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);
  useEffect(() => { const m = document.querySelector('.main'); if (!m) return; let raf = 0; const h = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; const v = m.scrollHeight - m.scrollTop - m.clientHeight < 200; if (atBottomRef.current !== v) { atBottomRef.current = v; setAtBottom(v); } }); }; m.addEventListener('scroll', h, { passive: true }); return () => { m.removeEventListener('scroll', h); if (raf) cancelAnimationFrame(raf); }; }, []);
  try { localStorage.removeItem('casa.chat.' + S.ws.id); } catch (e) {} // a named chat chosen before 30 November 2026 no longer applies
  // One conversation per villa, and one for All villas: each has its own open question or card. It was one for the whole
  // workspace, so a question asked in Blau's chat took what he typed in Roca's chat as its answer.
  const sessKey = 'casa.session.' + S.ws.id + '.' + (S.activeHouse && S.activeHouse !== 'all' ? S.activeHouse : 'general');
  const sessKeyRef = useRef(sessKey);
  const loadSession = key => { try { const s0 = JSON.parse(localStorage.getItem(key) || 'null'); const s = s0 && s0.proposal && /^(remember_|answer|chat|unclear)/.test(s0.proposal.kind || '') ? null : s0; return s && s.proposal ? Object.assign(s, { image: null, pendingRetry: false }) : null; } catch (e) { return null; } };
  const [session, setSessionRaw] = useState(() => loadSession(sessKey));
  useEffect(() => { if (sessKeyRef.current !== sessKey) { sessKeyRef.current = sessKey; setSessionRaw(loadSession(sessKey)); } }, [sessKey]);
  const retryImage = useRef(null);   // the photo of a run that failed, kept for Retry (it is never put in the phone's storage)
  const plain = (o) => { try { return JSON.parse(JSON.stringify(o, (k, v) => (k === 'image' || k === 'file' || k === 'blob' || (v && typeof v === 'object' && (v.nodeType || v.__v || v.constructor && /^(HTML|Event|Window)/.test(v.constructor.name || '')))) ? undefined : v)); } catch (e) { return null; } };
  const setSession = (v) => { setSessionRaw(prev => { const next0 = typeof v === 'function' ? v(prev) : v; const next = next0 ? (plain(next0) || null) : null; try { if (next && next.proposal) localStorage.setItem(sessKey, JSON.stringify(next)); else localStorage.removeItem(sessKey); } catch (e) {} return next; }); };
  const [clash, setClash] = useState(null);
  const recorder = useRef(null); const pressAt = useRef(0); const fileRef = useRef(null); const taRef = useRef(null); const mainRef = useRef(null);
  const wsId = S.ws.id, houseCtx = S.activeHouse === 'all' ? null : S.activeHouse;
  const houseRef = useRef(houseCtx); houseRef.current = houseCtx;   // the chat open NOW, also for an answer that comes back later

  const [local, setLocal] = useState([]); // messages shown instantly, before Supabase confirms
  // The cards read off a photo in this conversation (kept here at once: the messages on the screen follow a moment later).
  const shownRecs = useRef([]);
  const photoReads = useRef({});
  const merged = S.messages.concat(local.filter(l => !S.messages.some(m => m.id === l.id)));
  const [localChats, setLocalChats] = useState([]);
  const [hiddenChats, setHiddenChats] = useState([]);
  const chats = (S.chats || []).concat(localChats.filter(l => !(S.chats || []).some(x => x.id === l.id))).slice().sort((a, b) => a.created_at < b.created_at ? -1 : 1).filter(x => !hiddenChats.includes(x.id));
  // One conversation per villa and one for All villas (James, 30 November 2026): the extra named chats ("General",
  // "Test", ...) are gone from the screen. Their messages are not deleted; they are just no longer shown.
  const chatId = null, setChatId = () => {};
  const currentChat = chats.find(x => x.id === chatId) || null;
  useEffect(() => { if (chatId) localStorage.setItem('casa.chat.' + S.ws.id, chatId); else localStorage.removeItem('casa.chat.' + S.ws.id); }, [chatId]);
  const [chatMenu, setChatMenu] = useState(false);
  const [memBusy, setMemBusy] = useState(null);   // the remembered note whose Yes or No is on its way
  const [renaming, setRenaming] = useState(null);
  const [newChat, setNewChat] = useState(null);
  const [confirmChat, setConfirmChat] = useState(null);
  async function createChat() { const name = (newChat || '').trim(); if (!name) { setNewChat(null); return; } const id = crypto.randomUUID(); const row = { id, workspace_id: wsId, name, created_by: S.user.id, created_at: new Date().toISOString() }; setLocalChats(l => l.concat([row])); setChatId(id); setNewChat(null); try { await db.insert('chats', row); } catch (e) { setLocalChats(l => l.filter(x => x.id !== id)); setChatId(null); toast(/chats|relation|schema|column/i.test(e.message) ? t('Run fix-3-chats-live.sql in Supabase first') : e.message); } }
  // "Shall I remember ...?" is a message in the conversation, at the place where it came up, with Yes and No under it like
  // any other question. It is not a box of its own: it scrolls away with the conversation and waits there until he
  // answers, if he ever does (James, 1 December 2026).
  const pendingMem = (S.memories || []).filter(mm => mm.active === false && mm.confirmed === false && !mm.superseded_by);
  const memMsgs = pendingMem.map(mm => {
    // its place: right after the message it came from. The Worker stores the note a few seconds after that message.
    const at = String(mm.created_at || '');
    const from = merged.find(x => x.id === mm.source_message_id) || merged.filter(x => x.role === 'user' && String(x.created_at) <= at).sort((a, b) => a.created_at < b.created_at ? 1 : -1)[0] || null;
    return { id: 'memq-' + mm.id, role: 'app', kind: 'memq', body: { mm }, house_id: from ? from.house_id || null : (S.activeHouse === 'all' ? null : S.activeHouse), chat_id: from ? from.chat_id || null : (currentChat ? currentChat.id : null), created_at: at || (from ? from.created_at : new Date(0).toISOString()) };
  });
  const visible = merged.concat(memMsgs).filter(m => (S.activeHouse === 'all' ? (!m.house_id || (m.role === 'app' && merged.some(u => u.role === 'user' && !u.house_id && Math.abs(new Date(u.created_at) - new Date(m.created_at)) < 120000))) : (m.house_id === S.activeHouse || (S.houses.length === 1 && !m.house_id))) && ((m.chat_id || null) === (currentChat ? currentChat.id : null))).sort((a, b) => a.created_at < b.created_at ? -1 : 1);
  const [hidden, setHidden] = useState({});
  const [selMsg, setSelMsg] = useState(null); const pressT = useRef(null); const [copyShown, setCopyShown] = useState(null);
  useEffect(() => keepAtEnd(document.querySelector('.main')), []);
  useEffect(() => { if (local.length && local.some(x => S.messages.some(m => m.id === x.id))) setLocal(l => l.filter(x => !S.messages.some(m => m.id === x.id))); }, [S.messages.length]);
  const lastQ = visible.filter(m => m.kind === 'question').slice(-1)[0];
  const toBottom = (smooth) => { const m = document.querySelector('.main'); if (m) m.scrollTo({ top: m.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); };
  useEffect(() => { let n = 0; let id; const step = () => { toBottom(false); if (++n < 6) id = setTimeout(step, 120); }; id = setTimeout(step, 0); return () => clearTimeout(id); }, []);
  const lastId = visible.length ? visible[visible.length - 1].id : null;
  useEffect(() => { requestAnimationFrame(() => toBottom(true)); }, [lastId, busy]);
  useEffect(() => { const t = taRef.current; if (!t) return; const prev = t.style.height; t.style.height = '46px'; const h = t.value ? Math.min(132, Math.max(46, t.scrollHeight)) : 46; const next = h + 'px'; t.style.height = prev && prev !== '46px' && !t.value ? '46px' : next; t.style.overflowY = h >= 132 ? 'auto' : 'hidden'; }, [input]);

  const push = async (m) => {
    // the message stays in the chat it was said in (a card about Can Roca typed in Blau's chat used to vanish into Roca's)
    const row = Object.assign({ id: crypto.randomUUID(), created_at: new Date().toISOString(), workspace_id: wsId, user_id: S.user.id, kind: 'text', body: {}, chat_id: currentChat ? currentChat.id : null }, m, { house_id: houseRef.current, record_house: m.house_id !== undefined ? m.house_id : houseRef.current });
    if (row.record_house && row.record_house !== row.house_id) row.body = Object.assign({}, row.body || {}, { record_house: row.record_house }); delete row.record_house;
    // a card read off a photo that has the same record as a card of an earlier photo (the page photographed again) says
    // so: he confirms one of them, or both if they are two (round 5)
    if (row.kind === 'card' && row.body && row.body.proposal && row.body.photoMsgId) {
      const rec0 = { kind: row.body.proposal.kind, fields: row.body.proposal.fields || {} };
      if (shownRecords().some(r => r.doc && r.doc !== row.body.photoMsgId && sameRecordAgain(r, rec0))) row.body = Object.assign({}, row.body, { proposal: Object.assign({}, row.body.proposal, { unresolved: (row.body.proposal.unresolved || []).concat([t('A card from an earlier photo has the same amount, day and name. If it is the same one, confirm only one of them.')]) }) });
      shownRecs.current.push({ msgId: row.id, doc: row.body.photoMsgId, kind: rec0.kind, fields: rec0.fields });
    }
    setLocal(l => l.concat([row]));
    db.insert('messages', row).catch(e => { console.warn('message not saved', e); if (!push.warned) { push.warned = true; toast('Working, but the thread is not being saved: ' + (e.message || 'database error')); } });
    return row;
  };
  const patch = (id, changes) => {
    setLocal(l => l.map(x => x.id === id ? Object.assign({}, x, changes, { body: Object.assign({}, x.body, changes.body || {}) }) : x));
    if (S.messages.some(m => m.id === id)) setLocalOverride(id, changes);
    return db.update('messages', id, changes).catch(e => console.warn('message not updated', e));
  };
  const [overrides, setOverrides] = useState({});
  const setLocalOverride = (id, changes) => setOverrides(o => Object.assign({}, o, { [id]: Object.assign({}, o[id] || {}, changes, { body: Object.assign({}, (o[id] || {}).body || {}, changes.body || {}) }) }));
  const logAi = (u) => db.insert('ai_log', { workspace_id: wsId, user_id: S.user.id, model: u.model, input_tokens: u.input, output_tokens: u.output, latency_ms: u.latency_ms }).catch(() => {});

  const threadForSave = () => visible.slice(-12).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.kind === 'card' ? '(showed a card: ' + (m.body.summary || '') + ')' : m.kind === 'saved' ? '(saved: ' + (m.body.chip || '') + ')' : (m.body && m.body.text) || '' })).filter(m => m.text);
  // Round 4 of the photo fixes (3 December 2026). A record of a photographed document still being asked, with the
  // records of the same document still to come (state.pending): confirming or discarding another card never lets it go,
  // and a new photo puts it aside (parked) and asks it again once the new document has nothing open. Before, both
  // dropped it without a word: Brown's 30,000 of a statement, and the Smith and Rossi lines of page 1, were lost.
  const docOpen = s => !!(s && s.proposal && !s.proposal.done && s.state && s.state.mode === 'gathering' && (s.photoMsgId || s.state.doc));
  const parkOf = (s, pending) => {
    const q = s.proposal.question || {}; const shown = lastQ && lastQ.body && lastQ.body.field && lastQ.body.field === q.field ? lastQ.body.text : null;
    const state = Object.assign({}, s.state); delete state.pending; if (pending && pending.length) state.pending = pending;
    return { photoMsgId: s.photoMsgId || null, proposal: s.proposal, state, question: { text: shown || q.text || s.state.lastQuestion || '', options: q.options || [], field: q.field || s.state.field || null }, messages: s.messages || [], asked: s.asked || 0, answered: s.answered || [], skipped: s.skipped || [] };
  };
  // the cards read off a photo in this conversation, not discarded: those of this session, and those already on the screen
  const shownRecords = () => shownRecs.current.concat(merged.map(m => overrides[m.id] ? Object.assign({}, m, overrides[m.id], { body: Object.assign({}, m.body, overrides[m.id].body || {}) }) : m).filter(m => (m.kind === 'card' || m.kind === 'saved') && m.body && m.body.proposal && m.body.photoMsgId && !shownRecs.current.some(r => r.msgId === m.id)).map(m => ({ msgId: m.id, doc: m.body.photoMsgId, kind: m.body.proposal.kind, fields: m.body.proposal.fields || {} })));
  // Records put aside that a newer photo repeats (check of round 4, 3 December 2026): he photographed the same page again
  // while its first line was still asked, and WEBER KLAUS's 45,000 was asked a second time and written twice. A record
  // put aside is let go only when a card of another photo is the same record (payments.js sameRecordAgain: same kind,
  // amount, day and name printed); he is told which. A record still to ask of the earlier document that the newer one
  // does not have comes back as before. Returns what is still put aside.
  async function withoutRepeats(parked) {
    const kept = [], gone = [];
    const shown = shownRecords();
    const again = (it, doc) => shown.some(r => r.doc && r.doc !== doc && sameRecordAgain(r, it));
    const label = it => { const f = it.fields || {}; const c = typeof f.amount === 'number' && Number.isFinite(f.amount) ? Math.round(Math.abs(f.amount) * 100) : null; return [f.guest_name || f.vendor || it.summary || '', c ? fmt(c) : ''].filter(Boolean).join(' '); };
    for (const it of parked || []) {
      const main = { kind: it.proposal.kind, fields: (it.state && it.state.draft) || it.proposal.fields || {}, summary: it.proposal.summary };
      const pend = it.state && Array.isArray(it.state.pending) ? it.state.pending.filter(x => x && x.proposal && x.proposal.kind) : [];
      const pendLeft = pend.filter(x => { const r = { kind: x.proposal.kind, fields: x.proposal.fields || {}, summary: x.proposal.summary }; if (again(r, it.photoMsgId)) { gone.push(label(r)); return false; } return true; });
      if (!again(main, it.photoMsgId)) { const state = Object.assign({}, it.state); delete state.pending; if (pendLeft.length) state.pending = pendLeft; kept.push(Object.assign({}, it, { state })); continue; }
      gone.push(label(main));
      // the record asked is a repeat: the next one of that document still to ask takes its place
      if (pendLeft.length) {
        const nx = pendLeft[0], q = nx.proposal.question || {}, title = String(nx.proposal.summary || '').trim();
        const state = Object.assign({}, nx.state || { mode: 'gathering', kind: nx.proposal.kind, draft: nx.proposal.fields, asked: [q.field], skipped: [], field: q.field, questions: 1, doc: true });
        delete state.pending; if (pendLeft.length > 1) state.pending = pendLeft.slice(1);
        kept.push({ photoMsgId: it.photoMsgId, proposal: nx.proposal, state, question: { text: title ? title + ': ' + (q.text || '') : (q.text || ''), options: q.options || [], field: q.field || null }, messages: it.messages || [], asked: 0, answered: [], skipped: [] });
      }
    }
    if (gone.length) await push({ role: 'app', kind: 'text', body: { text: t('Also on the newer photo, so not asked again: {x}.').replace('{x}', gone.filter(Boolean).join(', ')) } });
    return kept;
  }
  // the first record put aside comes back as the newest message, its buttons live; the session is its own again. None
  // left (each was on the newer photo): `none`.
  async function resumeParked(s, none) {
    const left = await withoutRepeats(s.parked);
    if (!left.length) return none === undefined ? null : none;
    s = Object.assign({}, s, { parked: left });
    const first = s.parked[0], rest = s.parked.slice(1), q = first.question || {};
    await push({ role: 'app', kind: 'question', body: { text: t('Back to the earlier document.') + '\n' + q.text, options: q.options || [], field: q.field } });
    return { messages: first.messages, image: null, asked: first.asked, answered: first.answered, skipped: first.skipped, proposal: first.proposal, state: first.state, photoMsgId: first.photoMsgId, parked: rest.length ? rest : undefined };
  }
  // a card is done with (confirmed or discarded): the conversation is let go only when nothing of it is still open. Only
  // this chat's: a Discard in All villas used to remove every villa's stored conversation, so the Roca chat's open question
  // and its waiting lines were lost without a word (check of round 4, 3 December 2026).
  async function release(msgId) {
    let s = session;
    if (!s) return 'released';
    // the open card shown beside a question is confirmed or discarded: it is no longer there to be corrected
    if (s.openCardId === msgId) { s = Object.assign({}, s, { openCardId: undefined }, s.state && s.state.card ? { state: Object.assign({}, s.state, { card: undefined }) } : {}); setSession(s); }
    if (s.cardMsgId && s.cardMsgId !== msgId) return 'kept';                                   // another card is the open one
    if ((s.sideCards || []).includes(msgId)) return 'kept';                                    // a card shown beside the open question
    const open = (s.proposal && !s.proposal.done) || (s.state && Array.isArray(s.state.pending) && s.state.pending.length > 0);
    if (open) { if (s.cardMsgId === msgId) setSession(Object.assign({}, s, { cardMsgId: null })); return 'kept'; }
    if (s.parked && s.parked.length) { const r = await resumeParked(s); setSession(r); if (r) return 'kept'; }
    setSession(null); return 'released';
  }
  async function run(sess0) {
    let sess = Object.assign({ messages: [], image: null, proposal: null, asked: 0, askedFields: [], answered: [], skipped: [] }, sess0 || {});
    if (!Array.isArray(sess.messages)) sess.messages = [];
    setBusy(true);
    const seq = ++runSeq.current;
    try {
      const thread = visible.slice(-30).filter(m => m.kind !== 'error').map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.kind === 'card' ? '(showed a card to confirm: ' + (m.body.summary || '') + ')' : m.kind === 'saved' ? '(saved: ' + (m.body.chip || '') + ')' : m.kind === 'question' ? (m.body.text || '') : m.kind === 'photo' ? '(sent a photo of an invoice)' : (m.body && m.body.text) || '' })).filter(m => m.text);
      // the new booking cards still open in this chat, by their key: "Which stay?" offers them as buttons (a reply to a
      // security deposit's may name one, "The Hendricks, their new booking"), and the money goes onto the stay that card
      // makes (round 9b)
      const newCards = visible.map(m => overrides[m.id] ? Object.assign({}, m, overrides[m.id], { body: Object.assign({}, m.body, overrides[m.id].body || {}) }) : m)
        .filter(m => m.kind === 'card' && m.body && m.body.proposal && m.body.proposal.kind === 'create_booking' && typeof m.body.newStay === 'string')
        .slice(-6).map(m => { const bf = m.body.proposal.fields || {}; return { key: m.body.newStay, guest_name: bf.guest_name || null, house_id: bf.house_id || null, arrival: isDay(bf.arrival) ? bf.arrival : null }; });
      const res = await ai.intake({ newCards, state: sess.state || null, workspaceId: S.ws.id, chatId: (typeof chatId !== 'undefined' && chatId) || localStorage.getItem('casa.chat.' + S.ws.id) || 'general', justSaved: !!sess.justSaved, messages: (() => { const newest = sess.messages.filter(m => m.role === 'user').slice(-1); const rest = sess.messages.filter(m => !newest.includes(m) && !thread.some(t2 => t2.text === m.text)); const last = thread[thread.length - 1]; const ends = last && newest[0] && last.role === 'user' && last.text === newest[0].text; return thread.concat(rest, ends ? [] : newest).slice(-40); })(), image: sess.image, context: context(S), draft: sess.proposal ? sess.proposal.fields : null, draftKind: sess.proposal ? sess.proposal.kind : null, questionsAsked: sess.asked, answeredFields: sess.answered || [], skipped: sess.skipped || [], answerField: sess.answerField || null, answerValue: sess.answerValue || null, unresolved: sess.proposal ? sess.proposal.unresolved : [], askedFields: visible.filter(m => m.kind === 'question' && m.body && m.body.field).map(m => m.body.field), typedWhileOpen: sess.typedWhileOpen || null, docId: sess.photoMsgId ? String(sess.photoMsgId) : null });
      if (abandoned.current === seq) { logAi(res.usage); return; }     // he was told it took too long and said it again
      sess = Object.assign({}, sess, { answerField: null, answerValue: null });
      logAi(res.usage);
      const extra = Array.isArray(res.proposals) ? res.proposals.slice(1) : [];
      sess.state = res.state || null; if (res.state && res.state.mode === 'idle') { sess.proposal = null; sess.cardMsgId = null; }
      const p = res.proposal; if (!p || !p.kind) { console.error('unreadable answer', res); throw new Error(t('The answer could not be read.')); }
      if (['answer', 'chat', 'unclear'].includes(p.kind) && !(p.reply && p.reply.trim())) p.reply = p.summary || t('Ready when you are — a booking, a payment, a photo of a document or a job.');
      if (!p.field_sources) p.field_sources = []; if (!p.fields) p.fields = {};
      // round 9c: every line of money a photo reads, the first time its reply comes (shown, asked or still to come): two
      // photos of one page are known by their whole reading at Confirm (payments.js savedFromEarlierPhoto), also when the
      // earlier photo's other lines never became cards
      if (sess.photoMsgId && !photoReads.current[sess.photoMsgId]) {
        const money = q => q && (q.kind === 'record_payment' || q.kind === 'security_deposit');
        const pend = res.state && Array.isArray(res.state.pending) ? res.state.pending.map(x => x && x.proposal) : [];
        photoReads.current[sess.photoMsgId] = [p].concat(extra, pend).filter(money).map(q => ({ kind: q.kind, fields: Object.assign({}, q.fields || {}) }));
      }
      // a card read off a document takes its villa from the Worker, which puts the open villa only on a document that prints
      // none: a villa printed that he does not have is asked, and left empty when he skips it (boo5)
      if (p.fields && !p.fields.house_id && houseCtx && !p.document && ['create_booking', 'create_expense', 'create_task'].includes(p.kind)) { p.fields.house_id = houseCtx; (p.field_sources = p.field_sources || []).push({ field: 'house_id', source: 'inferred' }); }
      const hid = p.fields.house_id || houseCtx;
      if (p.from_queue) sess = Object.assign({}, sess, { asked: 0, answered: [], skipped: [] });   // the next record of the same document
      const next = Object.assign({}, sess, { proposal: p, messages: sess.messages.concat([{ role: 'assistant', text: p.reply }]) });
      // Every other record of the reply is shown, whatever the main one is: they used to be shown only beside a card,
      // so when the main record asked a question the others were lost. A record read off the photo keeps the photo
      // (only the first card did); a spoken one never takes it (review, 3 December 2026). Gives the ids of the cards shown.
      const fromPhoto = q => q.document !== false && sess.photoMsgId ? sess.photoMsgId : undefined;
      // Money for a NEW booking in the same reply (the Worker marks it for_new_stay) and that booking's card carry one key,
      // kept on the booking's saved line: Confirm puts the money on the stay that card made (newStayOf). A typed booking's
      // saved line had nothing to find it by, so its 18,000 was written as money of no stay (check of the fix, 3 December
      // 2026). While the booking is still asked about, the key waits in the session for its card; a booking card that
      // replaces the waiting one ("The rent is 65,000, not 60,000") keeps that card's key.
      // Rule C: the key goes only onto money of that booking's guest. Money of another family carried over in the same
      // reply (the Garcias' money that waited while their booking asked "Which villa?") took the Rossis' key, and Confirm
      // wrote it onto the Rossis' new stay (check of round 6, December 2026). A key left in the session by another
      // family's booking is not reused.
      const bookingQ = p.kind === 'create_booking' ? p : (extra.find(q => q && q.kind === 'create_booking') || null);
      const bGuest = bookingQ && bookingQ.fields ? bookingQ.fields.guest_name : null;
      // (rule C, round 8: the Worker gives each new booking of a message its key, and the money for its stay the same key:
      // with two new bookings in one message the second booking's card had no key, and its money no stay)
      const wKey = q => q && typeof q.new_stay_key === 'string' && /^[\w-]{1,64}$/.test(q.new_stay_key) ? q.new_stay_key : null;
      const nsKey = bookingQ ? (wKey(bookingQ) || (sess.newStayKey && (sess.newStayGuest == null || guestFits(sess.newStayGuest, bGuest)) ? sess.newStayKey : null) || (p.kind === 'create_booking' && p.revises_open_card === true && sess.cardNewStay) || crypto.randomUUID()) : null;
      // the key of a record: a booking of this reply carries its own; money for a new booking, the key of the booking of
      // its guest (of this reply, or of an earlier one whose key waits in the session while the money was asked about)
      const keyOf = q => !q ? null : q === bookingQ ? nsKey : wKey(q) && (q.kind === 'create_booking' || q.for_new_stay) ? wKey(q) : !q.for_new_stay ? null : bookingQ ? (guestFits(q.fields && q.fields.guest_name, bGuest) ? nsKey : null) : sess.newStayKey && guestFits(q.fields && q.fields.guest_name, sess.newStayGuest) ? sess.newStayKey : null;
      // The card shown while the next record of the same document is asked about stays the open card (the Worker marks it
      // open_card): a corrected version of it replaces it ("The rent is 65,000, not 60,000" while the Garcias' 25,000 is
      // asked "rent, or the security deposit?"; check of round 6, December 2026).
      let openCardId = null;
      const replaced = q => (sess.openCard && q && q.kind === sess.openCard.kind ? sess.openCard.id : null) || sess.replaceCardId;
      const pushExtras = async () => { const ids = []; for (const q of extra) { if (q.kind === 'answer') { if (q.reply) await push({ role: 'app', kind: 'text', body: { text: q.reply }, house_id: hid }); continue; } q.done = true; q.question = null; const k = keyOf(q); const c = await push({ role: 'app', kind: 'card', body: Object.assign({ proposal: q, summary: q.summary, reply: q.reply || '', photoMsgId: fromPhoto(q) }, k ? { newStay: k } : {}), house_id: q.fields && q.fields.house_id || hid }); if (c) ids.push(c.id); if (c && q.open_card === true) { if (q.revises_open_card === true && replaced(q) && replaced(q) !== c.id) await patch(replaced(q), { kind: 'text', body: { text: t('Replaced by the version below.') } }); openCardId = c.id; } } return ids; };
      // a card of his own shown while a question stays open: confirming it keeps the question open
      const withSide = (s, ids) => ids.length ? Object.assign({}, s, { sideCards: (s.sideCards || []).concat(ids) }) : s;
      if ((p.kind === 'answer' || p.kind === 'unclear' || p.kind === 'chat') && p.question && p.question.field && (p.question.options || []).length && sess.proposal) {
        // a question about the open card asked with its buttons ("Is the 3000 € what was kept, or what was given back?"):
        // its buttons are shown and a reply answers it; the card is not touched until the answer comes back
        const side = await pushExtras();
        await push({ role: 'app', kind: 'question', body: { text: p.reply || p.question.text, options: (p.question.options || []).slice(0, 3), field: p.question.field }, house_id: hid });
        setSession(withSide(Object.assign({}, sess, { pendingRetry: false, proposal: Object.assign({}, sess.proposal, { done: false }) }), side));
      } else if (p.kind === 'answer' || p.kind === 'unclear' || p.kind === 'chat') {
        await push({ role: 'app', kind: 'text', body: { text: p.reply, memories: Array.isArray(p.memories) ? p.memories : undefined }, house_id: hid });
        await pushExtras();
        if (!sess.proposal && sess.parked && sess.parked.length) setSession(await resumeParked(sess));
        else setSession(sess.proposal ? Object.assign({}, sess, { pendingRetry: false }) : null);
      } else if (!p.done && p.question && (sess.asked < MAX_Q || p.question.field === 'money_kind')) {   // (rule A: never dropped)
        // the cards that are ready come first, so the question stays the last message and its answers can be tapped; a
        // record of his own said while a question was open ("Also paid 300 cash for pool chemicals" to "Why was part of
        // it kept?") is its card, then the open question again. Confirming that card keeps the question open.
        const side = await pushExtras();
        // what was said before the question stays above it ("The top of the ticket is torn off." used to be dropped
        // whenever the reply ended with the question)
        const qt = p.question.text, r0 = (p.reply || '').trim(), at = r0.toLowerCase().lastIndexOf(qt.toLowerCase().replace(/\?$/, '')), said = (at >= 0 ? r0.slice(0, at) : r0).trim();
        await push({ role: 'app', kind: 'question', body: { text: said ? said + '\n' + qt : qt, options: (p.question.options || []).slice(0, p.question.field === 'booking_id' ? 4 : 3), field: p.question.field }, house_id: hid });
        setSession(withSide(Object.assign({}, next, nsKey ? { newStayKey: nsKey, newStayGuest: bGuest == null ? undefined : bGuest } : {}, { openCardId: openCardId || undefined }), side));
      } else {
        if (!p.done) p.unresolved = (p.unresolved || []).concat(['Some details are still missing — it will be flagged for review']);
        const pk = keyOf(p);
        const card = await push({ role: 'app', kind: 'card', body: Object.assign({ proposal: p, summary: p.summary, reply: p.reply, photoMsgId: fromPhoto(p) }, pk ? { newStay: pk } : {}), house_id: hid });
        // Fixes 1 and 12: the card that was waiting is replaced ONLY when the Worker says this card is a corrected
        // version of it. An answer, an error, a question or a different record never touches a waiting card.
        if (card && p.revises_open_card === true && replaced(p) && replaced(p) !== card.id) await patch(replaced(p), { kind: 'text', body: { text: t('Replaced by the version below.') } });
        await pushExtras();
        // (a booking card carries its key from here; money of a booking shown earlier keeps the key in the session for the
        // money still asked about after it)
        const keepOpen = next.state && next.state.card && sess.openCardId && !(p.revises_open_card === true && replaced(p) === sess.openCardId) ? sess.openCardId : undefined;
        const cardSess = Object.assign({}, next, { proposal: Object.assign({}, p, { done: true }), cardMsgId: card.id, replaceCardId: null, openCard: undefined, openCardId: keepOpen }, p.kind === 'create_booking' ? { newStayKey: undefined, newStayGuest: undefined, cardNewStay: nsKey || undefined } : nsKey ? { newStayKey: nsKey, newStayGuest: bGuest == null ? undefined : bGuest } : {});
        // a record of an earlier document put aside by this photo: asked again now, below this card
        if (sess.parked && sess.parked.length) setSession(await resumeParked(cardSess, Object.assign({}, cardSess, { parked: undefined }))); else setSession(cardSess);
      }
    } catch (e) {
      console.error('chat run failed', e); try { window.dispatchEvent(new CustomEvent('casa:chat-error', { detail: String(e && e.message || e) })); } catch (_) {}
      await push({ role: 'app', kind: 'error', body: { text: e.message + ' Say it again or tap Retry.', retry: true } });
      retryImage.current = sess.image || null;
      setSession(Object.assign({}, sess, { pendingRetry: true }));
    } finally { setBusy(false); }
    if (typeof window !== 'undefined') window.__casaBusyGuard = Date.now();
  }

  async function send() { try { await sendInner(); } catch (e) { setBusy(false); toast(e.message || 'Something went wrong — try again'); } }
  async function sendInner() {
    if (rec) { wantListening.current = false; if (speech.current) { try { speech.current.abort(); } catch (e) {} speech.current = null; } if (speech.current) { try { speech.current.stop(); } catch (e) {} speech.current = null; } if (recorder.current) { recorder.current.cancel(); recorder.current = null; } setRec(null); }
    const text = (input || '').trim(); if (!text || busy) return;
    speechText.current = ''; setInput(''); setTranscriptReady(false);
    if (taRef.current) { taRef.current.value = ''; taRef.current.style.height = 'auto'; }
    maybeGreet();
    await push({ role: 'user', kind: 'text', body: { text } });
    if (session && (session.changeMode || session.proposal || session.pendingRetry)) {
      const isAnswer = !session.changeMode && session.proposal && !session.proposal.done;
      if (session.proposal && session.proposal.done && !session.changeMode) session.changeMode = true; // the model is told a card is open and decides whether this edits it or is something new
      const q = isAnswer && lastQ ? lastQ.body : null;
      const labelled = q && q.field ? 'Answer to "' + q.text.split('\n').pop() + '" (' + q.field + '): ' + text : text;
      const sess = Object.assign({}, session, { messages: session.messages.concat([{ role: 'user', text: labelled }]), asked: session.asked + (isAnswer ? 1 : 0), changeMode: false, pendingRetry: false, answered: (session.answered || []).concat(q && q.field ? [q.field] : []), answerField: null, answerValue: null, typedWhileOpen: q ? q.field : null });
      // the waiting card stays where it is; run() replaces it only if the reply is a corrected version of that same card
      // (while a record of a document is asked about, the open card is the one shown beside its question)
      // (round 9b: the open card stays open once the record's question is answered and its card waits; a correction
      // replaces the card of its own kind: the booking corrected replaces the booking card, never the money's)
      const oc = session.state && session.state.card && session.openCardId ? { id: session.openCardId, kind: session.state.card.kind } : null;
      run(Object.assign({}, sess, { replaceCardId: (oc && session.state.mode !== 'confirming' ? oc.id : null) || session.cardMsgId || (oc && oc.id) || null, openCard: oc }));
    } else {
      const hist = visible.filter(m => (m.kind === 'text' || m.kind === 'saved') && m.body && (m.body.text || m.body.chip)).slice(-6).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', text: String(m.kind === 'saved' ? '(saved: ' + m.body.chip + ')' : m.body.text).slice(0, 300) }));
      run({ messages: hist.concat([{ role: 'user', text }]), asked: 0, image: null, proposal: null });
    }
  }
  async function answer(field, value, label) {
    if (busy || !session) return;
    if (value && typeof value === 'object') { label = label || value.label; value = value.id != null ? value.id : value.label; }
    value = String(value == null ? '' : value); label = String(label == null ? value : label);
    await push({ role: 'user', kind: 'text', body: { text: label || value, answerTo: (lastQ && lastQ.body.text ? lastQ.body.text.split('\n').pop() : field), tapped: true } });
    run(Object.assign({}, session, { messages: session.messages.concat([{ role: 'user', text: 'Answer to "' + ((lastQ && lastQ.body.text) || field).split('\n').pop() + '" (' + field + '): ' + (label || value) }]), asked: session.asked + 1, pendingRetry: false, answered: (session.answered || []).concat([field]), answerField: field, answerValue: value }));
  }
  async function skip() {
    if (!session) return;
    await push({ role: 'user', kind: 'text', body: { text: 'Skip' } });
    run(Object.assign({}, session, { messages: session.messages.concat([{ role: 'user', text: 'Skip that question (' + (lastQ ? lastQ.body.field : '') + '). Leave it empty, note it in unresolved, and move on.' }]), asked: session.asked + 1, skipped: (session.skipped || []).concat(lastQ ? [lastQ.body.field] : []), answerField: lastQ ? lastQ.body.field : null, answerValue: 'skip' }));
  }

  const receiptUploads = useRef(new Map()); // photo message id -> the upload of that photo (resolves to its storage path, or null)
  async function receiptPathFor(msg) {
    const id = msg && msg.body && msg.body.photoMsgId; if (!id) return null;
    if (receiptUploads.current.has(id)) { const p = await receiptUploads.current.get(id); if (p) return p; }
    const pm = merged.find(x => x.id === id); const o = overrides[id];
    return (o && o.body && o.body.path) || (pm && pm.body && pm.body.path) || null;
  }
  async function photo(file) {
    if (!file || busy) return;
    setBusy(true);
    let img;
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    try {
      if (isPdf) { if (file.size > 8 * 1024 * 1024) throw new Error('That PDF is over 8 MB. Photograph the first page instead.'); img = { mime: 'application/pdf', data: await ai.blobToBase64(file), blob: file }; }
      else img = await ai.shrinkImage(file, 1400);
    }
    catch (e) { toast(e.message || 'Could not read that file'); setBusy(false); return; }
    const upload = db.uploadFile(wsId, 'receipts', img.blob, isPdf ? 'pdf' : 'jpg').catch(e => { console.warn('receipt upload failed', e); toast('Kept the details, but the photo could not be stored: ' + (e.message || 'storage error')); return null; });
    const localUrl = URL.createObjectURL(img.blob);
    try {
      // records of the document before still waiting: the finished ones are shown now, as cards with their own photo; the
      // one being asked, and those still to ask, are kept and asked again after this document. He is told (round 4).
      let parked = session && Array.isArray(session.parked) ? session.parked.slice() : [];
      if (docOpen(session)) {
        const pend = Array.isArray(session.state.pending) ? session.state.pending.filter(it => it && it.proposal && it.proposal.kind) : [];
        const asking = it => !it.proposal.done && it.proposal.question && it.proposal.question.field;
        const ready = pend.filter(it => !asking(it)).map(it => it.proposal);
        for (const q of ready) await push({ role: 'app', kind: 'card', body: { proposal: Object.assign({}, q, { done: true, question: null }), summary: q.summary, reply: '', photoMsgId: q.document !== false && session.photoMsgId ? session.photoMsgId : undefined }, house_id: (q.fields && q.fields.house_id) || houseCtx });
        parked = parked.concat([parkOf(session, pend.filter(asking))]);
        await push({ role: 'app', kind: 'text', body: { text: (ready.length ? t('The finished records of the earlier document are above, to confirm.') + ' ' : '') + t('The open question of the earlier document is kept: it comes back after this one.') } });
      }
      const m = await push({ role: 'user', kind: 'photo', body: { path: null, local: localUrl } });
      // Fix 6: the card remembers WHICH photo it came from, and Confirm waits for that upload. The old code copied the
      // path into the session before the upload had finished, so it was always empty and no expense kept its receipt.
      receiptUploads.current.set(m.id, upload);
      upload.then(p => { if (p) patch(m.id, { body: { path: p } }).catch(() => {}); });
      const sess = { messages: [{ role: 'user', text: 'Here is a photo or PDF of a document. It may be an invoice or receipt, a booking confirmation or contract, proof of a payment I received, or something else. Work out which it is and read every field. Villa, when the document does not name one: ' + (houseCtx ? 'the active one' : 'ask me') + '.' }], image: { mime: img.mime, data: img.data }, asked: 0, proposal: null, photoMsgId: m.id, parked: parked.length ? parked : undefined };
      await run(sess);
    } catch (e) { toast(e.message); setBusy(false); }
  }

  // voice: hold to talk; quick tap locks recording until tapped again
  const speech = useRef(null); const speechText = useRef(''); const wantListening = useRef(false);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function startNative() {
    const sr = new SR(); sr.lang = VOICE_LOCALE[getLang()] || navigator.language || 'en-GB'; sr.interimResults = true; sr.continuous = true; sr.maxAlternatives = 1;
    sr.onresult = ev => { if (!wantListening.current) return; let interim = ''; for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) speechText.current += r[0].transcript + ' '; else interim += r[0].transcript; } setInput((speechText.current + interim).trim()); };
    sr.onerror = ev => { if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') { toast(t('Microphone is blocked. Allow it for this site in your browser settings.')); wantListening.current = false; setRec(null); } };
    sr.onend = () => { if (wantListening.current) { try { sr.start(); return; } catch (e) { setTimeout(() => { if (wantListening.current) startNative(); }, 150); return; } } setRec(null); speech.current = null; if (speechText.current.trim()) setTranscriptReady(true); };
    sr.start(); speech.current = sr;
  }
  async function micTap() {
    if (busy) return;
    if (rec) { await micStop(); return; }
    speechText.current = input ? input.trim() + ' ' : '';
    if (SR) {
      try { wantListening.current = true; startNative(); setRec({ native: true }); return; }
      catch (e) { wantListening.current = false; }
    }
    try { const r = new ai.Recorder(); await r.start(); recorder.current = r; setRec({ native: false }); }
    catch (e) { toast(t('Microphone is blocked. Allow it for this site in your browser settings.')); }
  }
  async function micStop() {
    if (speech.current) { wantListening.current = false; try { speech.current.stop(); } catch (e) {} setRec(null); if ((speechText.current || input).trim()) setTranscriptReady(true); return; }
    const r = recorder.current; recorder.current = null; setRec(null);
    if (!r) return;
    const out = await r.stop();
    if (!out || out.ms < 500) return;
    setBusy(true);
    try { const b64 = await ai.blobToBase64(out.blob); const res = await ai.transcribe(out.mime, b64, LANG_NAME[getLang()], S.ws.id); logAi(res.usage); setInput(res.text || ''); setTranscriptReady(!!res.text); if (!res.text) toast(t('I did not catch that. Try again a little closer to the phone.')); }
    catch (e) { toast(plainErr(e)); } finally { setBusy(false); }
  }
  function micCancel() { wantListening.current = false; if (speech.current) { try { speech.current.abort(); } catch (e) {} speech.current = null; } if (recorder.current) { recorder.current.cancel(); recorder.current = null; } speechText.current = ''; setInput(''); setRec(null); }

  // ---- confirm ----
  // Fix 2: a double tap on Confirm used to save twice. Each card is saved at most once on this device:
  // a tap while a save is running is ignored, and a card whose record was written is never written again.
  const savingCards = useRef(new Set()); const savedCards = useRef(new Map());
  // A card that may be a second photo of money or an invoice already in the records (the same amount on the stay a few days
  // before; an invoice with no number of the same payee, total and date) is asked once, here, when nobody asked in the
  // chat: the first Confirm says what is already there and writes nothing; Confirm again writes it. It was refused for
  // good, so a guest's second transfer of 25,000 was never filed (check of the photo fixes, 3 December 2026).
  const dupAsked = useRef(new Set());
  // cards of a page photographed again whose line was already saved from the earlier photo (round 9b): never written
  const dupSaved = useRef(new Set());
  const [confirming, setConfirming] = useState(null);
  // Money read off the same document as a NEW booking (the Worker marks it for_new_stay; or a booking card of the same
  // photo is in this chat) is for the stay that booking card makes. While that card waits, Confirm refuses; once it is
  // confirmed, the stay it made; discarded, no stay: he picks one on the card. The family's other stay is never taken by
  // its name: the Garcias' new booking was discarded and Confirm wrote its 25,000 security deposit onto their stay at
  // Can Blau of three months before (check of the merged change, 3 December 2026). Returns null when the record is not
  // for a new booking, { wait: true }, or { stay } (null: none).
  function newStayOf(msg, p, f) {
    const sameName = x => !!f.guest_name && String(x || '').trim().toLowerCase() === String(f.guest_name).trim().toLowerCase();
    const now = merged.map(m => overrides[m.id] ? Object.assign({}, m, overrides[m.id], { body: Object.assign({}, m.body, overrides[m.id].body || {}) }) : m);
    const photo = msg.body && msg.body.photoMsgId;
    const isBooking = m => m.id !== msg.id && m.body && m.body.proposal && m.body.proposal.kind === 'create_booking';
    const savedBooking = m => m.kind === 'saved' && m.body.ref && m.body.ref.type === 'booking';
    const stayOf = m => S.bookings.find(b => b.id === m.body.ref.id && !b.deleted_at && b.status !== 'cancelled');
    // the booking card of the same reply (its key): waiting, saved (the stay it made), or discarded / undone (none). While
    // that booking is still being asked about, its card is not shown yet: Confirm waits for it.
    // (rule C: a stay made for another family's booking is never taken: the money of the Garcias went onto the Rossis'
    // new stay through a key or a photo they shared; he picks the stay on the card instead)
    const ours = b => !f.guest_name || p.new_stay_picked === true || guestFits(f.guest_name, b.guest_name);
    const key = msg.body && msg.body.newStay;
    if (key) {
      const mine = now.filter(m => m.id !== msg.id && m.body && m.body.newStay === key && (isBooking(m) || savedBooking(m)));
      if (mine.some(m => m.kind === 'card' && isBooking(m)) || (!mine.length && session && session.newStayKey === key)) return { wait: true };
      const made = mine.filter(savedBooking).map(stayOf).filter(Boolean);
      return { stay: made.length === 1 && ours(made[0]) ? made[0] : null };
    }
    // the booking card of the same photo, in any state (once saved, its line keeps the photo as body.doc)
    const ofDoc = now.filter(m => m.id !== msg.id && m.body && (photo ? (m.body.photoMsgId === photo || m.body.doc === photo) && (isBooking(m) || (m.kind === 'saved' && m.body.ref && m.body.ref.type === 'booking')) : isBooking(m) && sameName((m.body.proposal.fields || {}).guest_name)));
    if (!p.for_new_stay && !ofDoc.length) return null;
    if (now.some(m => isBooking(m) && m.kind === 'card' && ((photo && m.body.photoMsgId === photo) || sameName((m.body.proposal.fields || {}).guest_name)))) return { wait: true };
    const made = ofDoc.filter(m => m.kind === 'saved' && m.body.ref && m.body.ref.type === 'booking').map(m => S.bookings.find(b => b.id === m.body.ref.id && !b.deleted_at && b.status !== 'cancelled')).filter(Boolean);
    return { stay: made.length === 1 && ours(made[0]) ? made[0] : null };
  }
  // (what "Goes to" shows on money for a new booking once that booking's card is confirmed: the stay it made. It said
  // "Not set" until Confirm; display only, Confirm decides again with newStayOf)
  function stayShown(m) {
    const p = m.body && m.body.proposal, f = (p && p.fields) || {};
    if (!p || !['record_payment', 'security_deposit'].includes(p.kind) || f.booking_id || f.no_stay || p.pick_stay || !(m.body.newStay || p.for_new_stay)) return null;
    const r = newStayOf(m, p, f); return r && r.stay ? r.stay : null;
  }
  // Rule C, round 9: the new bookings read with this money (the Worker's new_stays, by key) whose cards still wait, as
  // choices of its stay, marked as the new booking: his pick ties it to that card's key, and Confirm writes it once that
  // card is confirmed (newStayOf). Once confirmed, its stay is among the stays like any other. The new Hendricks stay was
  // missing from the buttons (check of round 8, December 2026).
  function newChoices(m) {
    const p = m.body && m.body.proposal;
    const keys = p && ['record_payment', 'security_deposit'].includes(p.kind) && Array.isArray(p.new_stays) ? p.new_stays.map(n => n && n.key).filter(k => typeof k === 'string') : [];
    if (!keys.length) return [];
    const now = merged.map(x => overrides[x.id] ? Object.assign({}, x, overrides[x.id], { body: Object.assign({}, x.body, overrides[x.id].body || {}) }) : x);
    return keys.map(k => now.find(x => x.id !== m.id && x.kind === 'card' && x.body && x.body.newStay === k && x.body.proposal && x.body.proposal.kind === 'create_booking')).filter(Boolean).map(x => {
      const bf = x.body.proposal.fields || {}, villa = (S.houses.find(h => h.id === bf.house_id) || {}).short_name;
      return { key: x.body.newStay, value: '__new:' + x.body.newStay, house_id: bf.house_id || null, label: [bf.guest_name || t('New guest'), villa, isDay(bf.arrival) ? fmtDay(bf.arrival) : '', t('New booking')].filter(Boolean).join(' · ') };
    });
  }
  async function confirmCard(msg) {
    if (savingCards.current.has(msg.id)) return;
    if (savedCards.current.has(msg.id)) { await patch(msg.id, savedCards.current.get(msg.id)); return; }
    savingCards.current.add(msg.id); setConfirming(msg.id);
    try { return await confirmCardOnce(msg); } finally { savingCards.current.delete(msg.id); setConfirming(c => c === msg.id ? null : c); }
  }
  // the line a card of a photo shares with a line saved from an earlier photo, as he reads it ("KLEIN PETER, €30.000, 3 Dec")
  const twinWords = (f, cents) => { const c0 = cents(f.amount); return [f.guest_name || '', c0 ? fmt(Math.abs(c0)) : '', isDay(f.date) ? fmtDay(f.date) : ''].filter(Boolean).join(', '); };
  // Round 9d: his answer on a card asked "Is this the same page as the earlier photo, or other transfers?" (confirmCardOnce).
  // Same page: nothing is written and the card closes, saying it was not added again. Other transfers: another_ok, and it
  // is written as Confirm writes it (the app says what was saved, once it is).
  async function twinAnswer(msg, which) {
    if (savingCards.current.has(msg.id) || savedCards.current.has(msg.id) || !msg.body || !msg.body.twinAsk) return;
    const p = msg.body.proposal, f = p.fields || {};
    if (which === 'same') {
      dupSaved.current.add(msg.id);
      await patch(msg.id, { kind: 'text', body: { text: t('Already saved from the earlier photo: {x}. It is not added again.').replace('{x}', msg.body.twinAsk.x || ''), twinAsk: null } });
      await release(msg.id);
      return;
    }
    const p2 = Object.assign({}, p, { fields: Object.assign({}, f, { another_ok: true }) }), body = Object.assign({}, msg.body, { proposal: p2, twinAsk: null });
    await patch(msg.id, { body });
    return confirmCard(Object.assign({}, msg, { body }));
  }
  async function confirmCardOnce(msg) {
    const p = msg.body.proposal, f = p.fields || {};
    const flagged = !p.done || (p.confidence != null && p.confidence < 0.75) || (p.unresolved || []).length > 0;
    // Money on a card is read with the one parser (lib.js parseMoney, integer cents): a card saved with the text "12.500"
    // became 12.50 through Math.abs (review, 3 December 2026). A number is euros, as the Worker sends it.
    const cents = v => v == null || v === '' ? null : typeof v === 'number' ? (Number.isFinite(v) ? Math.round(v * 100) : null) : parseMoney(String(v));
    // A date that is not a day is never written, and a record read off a document is never dated today without a word.
    if (['date', 'arrival', 'departure', 'due'].some(k => f[k] != null && f[k] !== '' && !isDay(f[k]))) { toast(t('The date on the card could not be read — tap it on the card to set it')); return; }
    if (msg.body.photoMsgId && (p.kind === 'create_expense' || p.kind === 'record_payment') && !f.date) { toast(t('Add the date first — tap Date on the card')); return; }
    // Round 9b: the same line of a page photographed twice, read alike (payments.js savedFromEarlierPhoto: same kind,
    // amount, day, name and reference printed, and the page known to be the same), already saved from the card of the
    // earlier photo: a duplicate, never written a second time, however often Confirm is tapped (as the same invoice).
    // Tapping Confirm again where the app asked wrote it twice: 185,000 for a statement of 125,000 (check of round 8,
    // December 2026). Two documents of one transfer are still asked once below (paymentTwin), never refused.
    // Round 9c: once he answered "Another payment" (f.another_ok) it is written: two genuine transfers of 30,000 the same
    // day with one printed reference, photographed separately, were refused at every Confirm and the second was lost
    // (check of round 9b, December 2026).
    // Round 9d: never refused for good. Two screenshots of genuine transfers printed alike (four of 30,000 from KLEIN PETER
    // the same day, one reference, two per screenshot) sent before any Confirm read exactly as one page photographed twice:
    // code cannot tell them apart, and the second screenshot's two were refused at every Confirm, 60,000 lost (check of
    // round 9c, December 2026). Now nothing is written and the card asks "Is this the same page as the earlier photo, or
    // other transfers?" (body.twinAsk, twinAnswer below): Same page closes the card, not added again; Other transfers
    // writes it (another_ok). Another card of that photo is asked the same once more only if it too matches a saved line.
    if ((p.kind === 'record_payment' || p.kind === 'security_deposit') && msg.body.photoMsgId && !f.another_ok) {
      const savedNow = id => savedCards.current.has(id) || merged.some(m => m.id === id && m.kind === 'saved');
      const was = savedFromEarlierPhoto(shownRecords(), { msgId: msg.id, kind: p.kind, fields: f }, msg.body.photoMsgId, savedNow, id => dupSaved.current.has(id), doc => photoReads.current[doc] || null);
      if (was) { await patch(msg.id, { body: Object.assign({}, msg.body, { twinAsk: { x: twinWords(f, cents) } }) }); return 'twin'; }   // (the whole body: the database keeps what it is given)
    }
    try {
      let ref = null, chip = '';
      const H = id => S.houses.find(h => h.id === id);
      // a closed villa takes nothing new (migration 008): nothing is written, the villa can be changed on the card
      if (['create_booking', 'create_expense', 'create_task'].includes(p.kind) && f.house_id && isClosed(H(f.house_id))) { toast(H(f.house_id).name + ' ' + t('is closed. Reopen it in Settings, Villas, to add something to it.')); return; }
      if (p.kind === 'create_expense') {
        const gross = cents(f.amount);
        if (!gross || gross <= 0) { toast(t('Add an amount first — tap Total on the card')); return; }
        if (f.currency && String(f.currency).toUpperCase() !== 'EUR') { toast(t('Type the amount in euros first — tap Total on the card')); return; }
        // the same invoice is never filed twice: the number folded ("PI26E-0412987" = "PI26E0412987") with the same payee and
        // total, or the same total and date (inv4). The same number with another total, or for a card read off a document with
        // no number the same payee, total and date, may be another invoice: asked once, unless he said in the chat it is another
        { const fromDoc = !!(p.document || msg.body.photoMsgId); const live = S.expenses.filter(e => !e.deleted_at);
          const hit = findInvoice(live.map(e => ({ vendor: e.vendor, invoice: e.invoice_number, cents: e.gross_cents, date: e.date, house: e.house_id || null, row: e })), { vendor: f.vendor, invoice: f.invoice_number, cents: gross, date: f.date || T, house: f.house_id || null }, { figures: fromDoc });
          const dup = hit && hit.row, what = dup ? [dup.vendor || f.vendor, dup.invoice_number].filter(Boolean).join(' ') + ', ' + fmt(dup.gross_cents) + ', ' + fmtDay(dup.date) : '';
          if (hit && hit.sure) { await push({ role: 'app', kind: 'error', body: { text: 'You already have this invoice — ' + [dup.vendor || f.vendor, dup.invoice_number].filter(Boolean).join(' ') + ', ' + fmt(dup.gross_cents) + ', filed on ' + fmtDay(dup.date) + '.', ref: { type: 'expense', id: dup.id } } }); return; }
          if (hit && !f.another_ok && !dupAsked.current.has(msg.id)) { dupAsked.current.add(msg.id); await push({ role: 'app', kind: 'error', body: { text: t('This looks like an invoice you already have: {x}. If it is another invoice, tap Confirm again. Nothing was written yet.').replace('{x}', what), ref: { type: 'expense', id: dup.id } } }); return; } }
        const receipt = await receiptPathFor(msg);
        const row = await db.insert('expenses', { workspace_id: wsId, house_id: f.house_id || null, category: f.category || 'other', vendor: f.vendor || null, description: f.description || cat(f.category).l, gross_cents: gross, net_cents: cents(f.net), vat_cents: cents(f.vat), vat_bps: f.vat_pct != null ? Math.round(f.vat_pct * 100) : null, method: f.method || null, date: f.date || T, invoice_number: f.invoice_number || null, receipt_path: receipt, source: msg.body.photoMsgId ? 'photo' : 'chat', needs_review: flagged || f.category === 'other', created_by: S.user.id });
        ref = { type: 'expense', id: row.id }; chip = 'Expense ' + fmt(gross) + ' · ' + cat(row.category).l + ' · ' + ((H(row.house_id) || {}).short_name || 'Shared');
      } else if (p.kind === 'create_booking') {
        if (!f.house_id) { toast(t('Pick a villa first — tap Villa on the card')); return; }
        if (!f.arrival || !f.departure) { toast(t('Dates are missing — tap First night on the card')); return; }
        const rent = f.friend ? 0 : (cents(f.rent) || 0);
        const cl = clashesFor(S.bookings, f.house_id, f.arrival, f.departure, null);
        if (cl.length && !msg.body.allowOverlap) { setClash({ msg, clashes: cl }); return; }
        let agencyId = null, bps = f.commission_pct != null ? Math.round(f.commission_pct * 100) : null;
        if (!f.friend && f.agency_name) { const ag = await db.upsertAgency(wsId, f.agency_name, bps); agencyId = ag.id; if (bps == null && ag.commission_bps) bps = ag.commission_bps; }
        const row = await db.insert('bookings', Object.assign({ workspace_id: wsId, house_id: f.house_id, status: f.status === 'confirmed' ? 'confirmed' : f.status === 'enquiry' ? 'enquiry' : 'option', guest_name: f.guest_name || (f.agency_name ? f.agency_name + ' guest' : 'No name yet'), guest_count: f.guest_count || null, friend: !!f.friend, agency_id: agencyId, arrival: f.arrival, departure: f.departure, rent_cents: rent, commission_bps: f.friend ? null : bps, commission_cents: !f.friend && bps ? applyBps(rent, bps) : 0, deposit_cents: cents(f.deposit) || 0, notes: f.note || null, source: 'chat', needs_review: flagged, created_by: S.user.id }, SOURCE_CHANNELS.includes(f.source_channel) ? { source_channel: f.source_channel } : {}, clockTime(f.check_in_time) ? { check_in_time: clockTime(f.check_in_time) } : {}, clockTime(f.check_out_time) ? { check_out_time: clockTime(f.check_out_time) } : {}));
        await ensureStayTasks(S, row);
        const uncancel = (msg.body.cancelIds || []).map(id => { const b = S.bookings.find(x => x.id === id); return { id, status: b ? b.status : 'confirmed' }; });
        for (const id of (msg.body.cancelIds || [])) await db.update('bookings', id, { status: 'cancelled' });
        // the chip says what was saved: confirmed, an enquiry or an option (it always said "Option")
        ref = { type: 'booking', id: row.id, uncancel, nights: { house_id: row.house_id, arrival: row.arrival, departure: row.departure } }; chip = (f.friend ? 'Friends' : (row.status === 'confirmed' ? 'Confirmed ' : row.status === 'enquiry' ? 'Enquiry ' : 'Option ') + fmt(rent)) + ' · ' + (H(row.house_id) || {}).short_name + ' · ' + fmtDay(row.arrival) + ' to ' + fmtDay(row.departure);
      } else if (p.kind === 'add_extra') {
        const bk = S.bookings.find(b => b.id === f.booking_id && !b.deleted_at) || S.bookings.find(b => !b.deleted_at && f.guest_name && String(b.guest_name || '').toLowerCase().includes(String(f.guest_name).toLowerCase().split(' ')[0]) && ['option', 'confirmed', 'in_stay'].includes(b.status));
        if (!bk) { toast(t('I could not find that guest\u2019s stay — add the extra from the booking on the calendar')); return; }
        const extra = { id: crypto.randomUUID(), label: f.extra_label || 'Extra', vendor: f.vendor || '', cost: f.extra_cost != null ? Math.round(f.extra_cost * 100) : 0, price: f.extra_price != null ? Math.round(f.extra_price * 100) : 0, status: 'booked' };
        await db.update('bookings', bk.id, { extras: (bk.extras || []).concat([extra]) });
        // the extra itself is kept with the line, so Put it back can add it again
        ref = { type: 'extra', id: bk.id, xid: extra.id, extra }; chip = extra.label + ' · ' + bk.guest_name + ' · ' + fmt(extra.price) + (extra.cost ? ' (costs ' + fmt(extra.cost) + ')' : '');
      } else if (p.kind === 'security_deposit') {
        let b = S.bookings.find(x => x.id === f.booking_id && !x.deleted_at);
        // rule C: a stay the Worker could not tell (pick_stay) is asked: "Which stay?" with the stays as buttons on the card
        if (!b && p.pick_stay) { toast(t('Which stay is this for? Tap it on the card.')); return 'pick_stay'; }
        // read off the same document as a NEW booking: the stay that booking card made, or none (newStayOf)
        const ns = !b && !f.booking_id ? newStayOf(msg, p, f) : null;
        if (ns && ns.wait) { toast(t('Confirm the booking first, then this security deposit.')); return; }
        if (ns) b = ns.stay;
        // a security deposit read off a booking document is on a card before its stay exists (boo9): the booking card of
        // that guest first; once exactly one stay carries that guest's name, the deposit goes onto that stay
        if (!ns && !b && !f.booking_id && f.guest_name) {
          const sameName = x => String(x || '').trim().toLowerCase() === String(f.guest_name).trim().toLowerCase();
          if (S.messages.concat(local).some(m => m.kind === 'card' && m.id !== msg.id && m.body && m.body.proposal && m.body.proposal.kind === 'create_booking' && sameName((m.body.proposal.fields || {}).guest_name))) { toast(t('Confirm the booking first, then this security deposit.')); return; }
          const stays = S.bookings.filter(x => !x.deleted_at && x.status !== 'cancelled' && x.source !== 'income' && sameName(x.guest_name));
          if (stays.length === 1) b = stays[0];
        }
        if (!b) { toast(t(f.booking_id ? 'I could not find that booking' : 'Pick which stay this is for — tap Stay on the card')); return; }
        if (!depositsOn(S.bookings)) { toast(t('Security deposits can be followed once the database has been updated.')); return; }
        // the same functions as the stay sheet: what the card shows is what is written, or nothing is (site/deposits.js)
        const r = f.deposit_step === 'returned'
          ? depositGivenBack(b, { on: f.date || T, backCents: f.amount != null ? Math.round(f.amount * 100) : null, keptCents: f.kept != null ? Math.round(f.kept * 100) : null, note: f.kept_note, today: T })
          : depositReceived(b, { on: f.date || T, cents: f.amount != null ? Math.round(f.amount * 100) : null, method: f.method || null, today: T });
        if (r.error) { toast(depositMessage(r, t)); return; }
        await db.update('bookings', b.id, r.patch);
        ref = { type: 'booking', id: b.id, undo: Object.fromEntries(Object.keys(r.patch).map(k => [k, k === 'deposit_kept_cents' ? (b[k] || 0) : b[k] === undefined ? null : b[k]])), redo: r.patch };
        chip = (f.deposit_step === 'returned' ? 'Security deposit settled' + (r.patch.deposit_kept_cents ? ', kept ' + fmt(r.patch.deposit_kept_cents) : ', all given back') : 'Security deposit received ' + fmt(r.patch.deposit_received_cents)) + ' · ' + b.guest_name + ' → not income';
      } else if (p.kind === 'record_payment') {
        const c0 = cents(f.amount), amt = c0 == null ? null : Math.abs(c0);
        if (!amt) { toast(t('Add an amount first')); return; }
        if (f.currency && String(f.currency).toUpperCase() !== 'EUR') { toast(t('Type the amount in euros first — tap Total on the card')); return; }
        let bk = S.bookings.find(b => b.id === f.booking_id && !b.deleted_at);
        // A payment read off a booking document is on a card before its stay exists. Without this it was saved as money
        // that belongs to no stay, beside the stay itself: counted twice. So: the booking card of that guest first; and
        // once exactly one stay carries that guest's name, the payment goes onto that stay.
        const sameName = x => !!f.guest_name && String(x || '').trim().toLowerCase() === String(f.guest_name).trim().toLowerCase();
        // rule C: money typed beside new bookings whose stay could not be told (pick_stay): "Which stay?", the stays as
        // buttons on the card (or No stay); never a stay by its name. The Garcias' 18,000 went onto their older stay.
        if (!bk && !f.no_stay && p.pick_stay) { toast(t('Which stay is this for? Tap it on the card.')); return 'pick_stay'; }
        // read off the same document as a NEW booking: the stay that booking card made, or none (newStayOf)
        const ns = !bk && !f.booking_id && !f.no_stay ? newStayOf(msg, p, f) : null;
        if (ns && ns.wait) { toast(t('Confirm the booking first, then this payment.')); return; }
        // (its booking discarded or undone: he picks the stay, or No stay, on the card; never money of no stay unasked)
        if (ns && !ns.stay) { toast(t('Pick the stay first — tap Goes to on the card')); return; }
        if (ns) bk = ns.stay;
        // ("No stay" chosen: money of no stay, as the card shows. A stay whose guest is called like the payer took it: the
        // card said "No stay — income for the villa" and Confirm wrote the money onto the Henderson stay; check of round 8)
        if (!ns && !bk && f.guest_name && !f.no_stay) {
          const waiting = S.messages.concat(local).some(m => m.kind === 'card' && m.id !== msg.id && m.body && m.body.proposal && m.body.proposal.kind === 'create_booking' && sameName((m.body.proposal.fields || {}).guest_name));
          if (waiting) { toast(t('Confirm the booking first, then this payment.')); return; }
          const stays = S.bookings.filter(b => !b.deleted_at && b.status !== 'cancelled' && b.source !== 'income' && sameName(b.guest_name));
          if (stays.length === 1) bk = stays[0];
        }
        // money counts as received once it has arrived (the stay sheet refuses the same)
        if (isDay(f.date) && f.date > T) { toast(t('The day the money came in cannot be in the future.')); return; }
        // read off a document: this card itself, or the photo it came with
        const fromDoc = !!(p.document || msg.body.photoMsgId);
        // the same amount already on the stay within three days from the same payer, the same reference, or a payer not
        // known (assistant/payments.js paymentTwin): asked once, never refused (unless he said in the chat it is another
        // one). Another payer is another payment, and a line of the same document is never a twin: husband and wife each
        // send 25,000 the same morning (round 4, 3 December 2026: Mary's was refused on every tap).
        const twin = bk && fromDoc && !f.another_ok ? paymentTwin(bk.payments, { cents: amt, on: f.date || T, payer: f.guest_name ? String(f.guest_name) : null, reference: f.reference ? String(f.reference) : null, doc: msg.body.photoMsgId || null }) : null;
        const dup = twin && twin.line;
        if (dup && !dupAsked.current.has(msg.id)) { dupAsked.current.add(msg.id); await push({ role: 'app', kind: 'error', body: { text: t('The stay already has {n} received on {d}. If this is another payment, tap Confirm again. Nothing was written yet.').replace('{n}', fmt(dup.amount)).replace('{d}', fmtDay(dup.received)), ref: { type: 'booking', id: bk.id } } }); return; }
        // the planned line it is (the Worker found it; it must still be open and of this amount): marked received, the
        // same write as the stay sheet. A line added beside it left the balance owed after it was paid.
        const line = bk && f.payment_line_id ? (bk.payments || []).find(x => x.id === f.payment_line_id && !x.received && x.amount === amt) : null;
        if (line) {
          const r = markLineReceived(bk.payments, line.id, f.date || T, { method: f.method || null, today: T });
          if (r.error) { toast(t(r.error)); return; }
          await db.update('bookings', bk.id, { payments: r.payments });
          ref = { type: 'payment_mark', id: bk.id, pid: line.id, on: f.date || T, method: f.method || null, prevMethod: line.method || null };
          chip = 'Received ' + fmt(amt) + ' · ' + bk.guest_name + ' · ' + line.label + ' marked received → Accounts, Money received';
        } else if (bk) {
          // read off a document, the line keeps the payer and reference printed and the photo it came with (paymentTwin)
          const src = fromDoc ? lineSource({ payer: f.guest_name ? String(f.guest_name) : '', reference: f.reference ? String(f.reference) : '', doc: msg.body.photoMsgId ? String(msg.body.photoMsgId) : '' }) : {};
          const payments = (bk.payments || []).concat([Object.assign({ id: crypto.randomUUID(), label: f.payment_label || 'Payment', due: f.date || T, amount: amt, received: f.date || T, method: f.method || null }, src)]);
          await db.update('bookings', bk.id, { payments });
          // the payment itself is kept with the line, so Put it back can add it again
          ref = { type: 'payment', id: bk.id, pid: payments[payments.length - 1].id, pay: payments[payments.length - 1] }; chip = 'Received ' + fmt(amt) + ' · ' + bk.guest_name + ' · ' + (f.payment_label || 'Payment') + ' → Accounts, Money received';
        } else {
          // money read off a document is money of no stay only when he said so (No stay)
          if (fromDoc && !f.no_stay) { toast(t('Pick the stay first — tap Goes to on the card')); return; }
          // money of no stay is income of a villa: with no villa known nothing is written and he picks it on the card. The
          // database refuses a row with no villa and showed its raw message ("No stay" tapped on money picked at Confirm in
          // All villas; check of round 9a, December 2026). Once he sets the villa, Confirm writes it on that villa.
          if (!f.house_id || !H(f.house_id)) { toast(t('Pick a villa first — tap Villa on the card')); return; }
          // money of no stay read off a document is checked against the money of no stay already written, as a line on a
          // stay is (paymentTwin): the same amount within three days from the same payer is asked once, never refused
          // (check of round 4, 3 December 2026: WEBER KLAUS's 45,000 of one page photographed twice was written twice)
          const src = fromDoc ? lineSource({ payer: f.guest_name ? String(f.guest_name) : '', reference: f.reference ? String(f.reference) : '', doc: msg.body.photoMsgId ? String(msg.body.photoMsgId) : '' }) : {};
          if (fromDoc && !f.another_ok && !dupAsked.current.has(msg.id)) {
            const loose = S.bookings.filter(b => !b.deleted_at && b.source === 'income').map(b => { const l0 = (b.payments || [])[0] || {}; return Object.assign({ amount: b.rent_cents, received: l0.received || b.arrival, payer: b.guest_name === 'Payment received' ? null : b.guest_name }, l0.reference ? { reference: l0.reference } : {}, l0.doc ? { doc: l0.doc } : {}, { row: b }); });
            const tw = paymentTwin(loose, { cents: amt, on: f.date || T, payer: f.guest_name ? String(f.guest_name) : null, reference: f.reference ? String(f.reference) : null, doc: msg.body.photoMsgId || null });
            if (tw) { dupAsked.current.add(msg.id); await push({ role: 'app', kind: 'error', body: { text: t('Money of no stay is already recorded: {n} from {w}, received on {d}. If this is another payment, tap Confirm again. Nothing was written yet.').replace('{w}', tw.line.row.guest_name || '').replace('{n}', fmt(tw.line.amount)).replace('{d}', fmtDay(tw.line.received)), ref: { type: 'booking', id: tw.line.row.id } } }); return; }
          }
          const row = await db.insert('bookings', { workspace_id: wsId, house_id: f.house_id, status: 'completed', guest_name: f.guest_name || 'Payment received', friend: false, arrival: f.date || T, departure: addDays(f.date || T, 1), rent_cents: amt, commission_cents: 0, deposit_cents: 0, notes: 'Money received: ' + (f.payment_label || 'payment') + (f.description ? ' — ' + f.description : ''), payments: [Object.assign({ id: crypto.randomUUID(), label: f.payment_label || 'Payment', due: f.date || T, amount: amt, received: f.date || T, method: f.method || null }, src)], extras: [], source: 'income', needs_review: false, created_by: S.user.id });
          ref = { type: 'booking', id: row.id }; chip = 'Received ' + fmt(amt) + ' · ' + (f.guest_name || 'guest') + ' · ' + ((H(f.house_id) || {}).short_name || '');
        }
      } else if (p.kind === 'send_message') {
        if (!f.to) { toast(t('Add an address or number first')); return; }
        const body = f.message || '';
        // WhatsApp opens at once; an email offers the mail apps, as real links he taps (James, 13 December 2026: the
        // Gmail website asked him to sign in; on the phone he uses the Gmail or the Outlook app).
        if (f.channel === 'whatsapp') { const num = String(f.to).replace(/[^\d]/g, ''); window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(body), '_blank', 'noopener'); }
        else setMailDraft({ to: f.to, subject: f.subject || '', body });
        const who = S.facts.find(x => x.active && new RegExp(String(f.to).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(x.label));
        if (!who && f.to && /@|\d{6,}/.test(f.to)) await db.insert('facts', { workspace_id: wsId, label: (p.summary.match(/to ([^,.]+)/i) || [null, f.to])[1].trim() + (f.channel === 'whatsapp' ? ' WhatsApp: ' : ' email: ') + f.to, value: { channel: f.channel, to: f.to } }).catch(() => {});
        ref = { type: 'note' }; chip = (f.channel === 'whatsapp' ? 'WhatsApp' : 'Email') + ' · ' + f.to;
      } else if (['add_service', 'add_event', 'add_request', 'set_status', 'set_source', 'remember_preference', 'update_service', 'update_request', 'update_stay_task'].includes(p.kind)) {
        const bk = S.bookings.find(b => b.id === f.booking_id && !b.deleted_at);
        if (['add_service', 'add_event', 'add_request', 'set_status', 'set_source'].includes(p.kind) && !bk) { toast(t('Pick which stay this is for — tap Stay on the card')); return; }
        if (p.kind === 'add_service') { if (!f.service_name) { toast(t('Name the service first')); return; } await ensureStayTasks(S, bk); const row = await db.insert('guest_services', { workspace_id: wsId, booking_id: bk.id, name: f.service_name, date: f.date || null, time: f.time || null, provider: f.provider || null, price_cents: f.price != null ? Math.round(f.price * 100) : null, cost_cents: f.cost != null ? Math.round(f.cost * 100) : null, notes: f.description || f.note || null, status: 'requested' }); ref = { type: 'ops', id: bk.id, tbl: 'guest_services', rid: row.id }; chip = f.service_name + ' · ' + bk.guest_name + (f.date ? ' · ' + fmtDay(f.date) : '') + (f.time ? ' ' + f.time : ''); }
        else if (p.kind === 'add_event') { if (!f.event_name) { toast(t('Name the event first')); return; } const row = await db.insert('stay_events', { workspace_id: wsId, booking_id: bk.id, name: f.event_name, date: f.date || null, start_time: f.start_time || null, end_time: f.end_time || null, location: f.location || null, guest_count: f.guest_count || null, notes: f.description || f.note || null }); ref = { type: 'ops', id: bk.id, tbl: 'stay_events', rid: row.id }; chip = 'Event · ' + f.event_name + ' · ' + bk.guest_name; }
        else if (p.kind === 'add_request') { if (!f.request_text) { toast(t('What did they ask for?')); return; } const row = await db.insert('guest_requests', { workspace_id: wsId, booking_id: bk.id, text: f.request_text, assignee: f.assignee || null }); ref = { type: 'ops', id: bk.id, tbl: 'guest_requests', rid: row.id }; chip = 'Request · ' + f.request_text + ' · ' + bk.guest_name; }
        else if (p.kind === 'set_status') { if (!f.ops_status) { toast(t('Pick a status')); return; } const prev = bk.ops_status;
          // Once migration 020 is in, this label also sets the stay's real status and its check-in facts (a database
          // trigger). Undo has to put those back too, so they are kept with the card. Before 020 the row has no such
          // columns and nothing but the label changes, exactly as before.
          const prevRow = 'checked_in_at' in bk ? { status: bk.status, checked_in_at: bk.checked_in_at || null, checked_out_at: bk.checked_out_at || null } : null;
          await db.update('bookings', bk.id, { ops_status: f.ops_status }); ref = { type: 'ops_field', id: bk.id, field: 'ops_status', prev, prevRow }; chip = bk.guest_name + ' → ' + opsLabel(f.ops_status); }
        else if (p.kind === 'set_source') { if (!f.source_channel) { toast(t('Pick a source')); return; } const prev = bk.source_channel; await db.update('bookings', bk.id, { source_channel: f.source_channel }); ref = { type: 'ops_field', id: bk.id, field: 'source_channel', prev }; chip = bk.guest_name + ' · ' + sourceLabel(f.source_channel); }
        else if (p.kind === 'remember_preference') { if (!f.people_name || !f.preference_value) { toast(t('Who and what — tap the lines on the card')); return; } const target = bk || S.bookings.find(b => !b.deleted_at && (b.guest_name || '').toLowerCase().includes(String(f.people_name).toLowerCase().split(' ').pop())); const g = await savePreference(S, target || f.people_name, { key: f.preference_key || 'other', value: f.preference_value }); ref = { type: 'pref', id: g.id, value: f.preference_value }; chip = f.people_name + ' · ' + f.preference_value; }
        else if (p.kind === 'update_service') { const sv = (S.guest_services || []).find(x => x.id === f.service_id); if (!sv) { toast(t('I could not find that service')); return; } const patch = {}; if (f.service_status) patch.status = f.service_status; if (f.price != null) patch.price_cents = Math.round(f.price * 100); if (f.cost != null) patch.cost_cents = Math.round(f.cost * 100); if (f.date) patch.date = f.date; if (f.time) patch.time = f.time; await db.update('guest_services', sv.id, patch); ref = { type: 'ops_row', tbl: 'guest_services', rid: sv.id, prev: sv }; chip = sv.name + (f.service_status ? ' · ' + f.service_status : ''); }
        else if (p.kind === 'update_request') { const rq = (S.guest_requests || []).find(x => x.id === f.request_id); if (!rq) { toast(t('I could not find that request')); return; } await db.update('guest_requests', rq.id, { status: f.request_status || rq.status, assignee: f.assignee || rq.assignee }); ref = { type: 'ops_row', tbl: 'guest_requests', rid: rq.id, prev: rq }; chip = rq.text + ' · ' + (f.request_status || rq.status).replace('_', ' '); }
        else if (p.kind === 'update_stay_task') { const stt = (S.stay_tasks || []).find(x => x.id === f.stay_task_id); if (!stt) { toast(t('I could not find that task')); return; } await db.update('stay_tasks', stt.id, { status: f.stay_task_status || stt.status, assignee: f.assignee || stt.assignee }); ref = { type: 'ops_row', tbl: 'stay_tasks', rid: stt.id, prev: stt }; chip = stt.title + ' · ' + (f.stay_task_status || stt.status).replace('_', ' '); }
      } else if (p.kind === 'create_task') {
        const row = await db.insert('tasks', { workspace_id: wsId, house_id: f.house_id || null, title: f.title || p.summary, category: f.task_category || null, assignee: f.assignee || null, due: f.due || null });
        ref = { type: 'task', id: row.id }; chip = 'Job · ' + row.title;
      } else if (p.kind === 'complete_task') {
        // Fix 8: this variable was called t and hid the translate function t(), so "job not found" threw a code error
        const task = S.tasks.find(x => x.id === f.task_id);
        if (!task) { toast(t('I could not match that to an open job')); return; }
        await db.update('tasks', task.id, { status: 'done', completed_at: new Date().toISOString() });
        const cost = f.amount ? await db.insert('expenses', { workspace_id: wsId, house_id: task.house_id, category: task.category || 'maintenance_repairs', vendor: task.assignee || null, description: task.title, gross_cents: Math.round(f.amount * 100), method: f.method || 'cash', date: T, source: 'chat', created_by: S.user.id }) : null;
        ref = { type: 'task_done', id: task.id, expense: cost ? cost.id : null }; chip = 'Done · ' + task.title + (f.amount ? ' · ' + fmt(Math.round(f.amount * 100)) : '');
      } else if (p.kind === 'update_booking') {
        const b = S.bookings.find(x => x.id === f.booking_id); if (!b) { toast(t('I could not find that booking')); return; }
        const patchB = {}; ['guest_name', 'arrival', 'departure', 'status', 'house_id', 'guest_count'].forEach(k => { if (f[k] != null) patchB[k] = f[k]; });
        // (33) the commission is worked out again only when the rent changes: a card that repeats the rent as it is keeps
        // an amount agreed with the agency as recorded (it became rent x percent, or 0 with no percent, without a word)
        if (f.rent != null) { patchB.rent_cents = Math.round(f.rent * 100); if (patchB.rent_cents !== (b.rent_cents || 0)) patchB.commission_cents = b.commission_bps ? applyBps(patchB.rent_cents, b.commission_bps) : 0; }
        if (f.friend != null) patchB.friend = f.friend;
        // Times were on the assistant's card but never sent: "Change Alexander's check-in to 8 am" sent an empty change,
        // and the database answered "Cannot coerce the result to a single JSON object" (James, 1 December 2026).
        for (const k of ['check_in_time', 'check_out_time']) { const hm = clockTime(f[k]); if (hm) patchB[k] = hm; }
        if (!Object.keys(patchB).length) { toast(t('There is nothing on this card that I can change. Tell me again what should change.')); return; }
        // a closed villa (migration 008): no stay is moved into it, and none of its stays becomes one to come again
        const into = H(patchB.house_id || b.house_id);
        if (isClosed(into) && (patchB.house_id && patchB.house_id !== b.house_id ? true : becomesAhead(b, Object.assign({}, b, patchB), today()))) { toast(into.name + ' ' + t(patchB.house_id && patchB.house_id !== b.house_id ? 'is closed. Reopen it in Settings, Villas, to book it again.' : 'is closed, so it takes no stay to come. Reopen it in Settings, Villas, to book it again.')); return; }
        if ((patchB.arrival || patchB.departure) && clashesFor(S.bookings, patchB.house_id || b.house_id, patchB.arrival || b.arrival, patchB.departure || b.departure, b.id).length) { toast(t('Those new dates clash with another stay')); return; }
        await db.update('bookings', b.id, patchB);
        ref = { type: 'booking', id: b.id, undo: Object.fromEntries(Object.keys(patchB).map(k => [k, b[k] === undefined ? null : b[k]])), redo: patchB }; chip = 'Changed · ' + b.guest_name;
      } else if (p.kind === 'update_task') {
        const task = S.tasks.find(x => x.id === f.task_id); if (!task) { toast(t('I could not find that job')); return; }
        const patchT = {}; if (f.title) patchT.title = f.title; if (f.due) patchT.due = f.due; if (f.assignee) patchT.assignee = f.assignee; if (f.task_category) patchT.category = f.task_category; if (f.house_id) patchT.house_id = f.house_id;
        await db.update('tasks', task.id, patchT);
        ref = { type: 'task', id: task.id, undo: Object.fromEntries(Object.keys(patchT).map(k => [k, task[k]])), redo: patchT }; chip = 'Changed · ' + (patchT.title || task.title);
      } else if (p.kind === 'update_expense') {
        const e = S.expenses.find(x => x.id === f.expense_id); if (!e) { toast(t('I could not find that expense')); return; }
        const patchE = {}; if (f.amount != null) patchE.gross_cents = Math.round(f.amount * 100); if (f.vendor) patchE.vendor = f.vendor; if (f.category) patchE.category = f.category; if (f.date) patchE.date = f.date; if (f.method) patchE.method = f.method; if (f.house_id) patchE.house_id = f.house_id; if (f.description) patchE.description = f.description;
        // (4/24) a new total empties the base and IVA read with the old one, as the card says (Undo puts them back); a rate
        // he stated with it is written (the Worker keeps only one in his words: assistant-core.js finalize)
        if (patchE.gross_cents != null) { const rate = rateWithTotal(f); Object.assign(patchE, ivaCleared(e, patchE.gross_cents, rate != null)); if (rate != null && Math.round(rate * 100) !== (e.vat_bps == null ? null : Number(e.vat_bps))) patchE.vat_bps = Math.round(rate * 100); }
        await db.update('expenses', e.id, patchE);
        ref = { type: 'expense', id: e.id, undo: Object.fromEntries(Object.keys(patchE).map(k => [k, e[k]])), redo: patchE }; chip = 'Changed · ' + (e.vendor || 'expense') + ' · ' + fmt(patchE.gross_cents || e.gross_cents);
      } else if (p.kind === 'delete_booking' || p.kind === 'delete_task' || p.kind === 'delete_expense') {
        const table = p.kind === 'delete_booking' ? 'bookings' : p.kind === 'delete_task' ? 'tasks' : 'expenses';
        const id = f.booking_id || f.task_id || f.expense_id; const rec = (S[table] || []).find(x => x.id === id); if (!rec) { toast(t('I could not find that one')); return; }
        await db.softDelete(table, id);
        ref = { type: table === 'bookings' ? 'booking' : table === 'tasks' ? 'task' : 'expense', id }; chip = 'Removed · ' + (rec.guest_name || rec.title || rec.vendor || 'record');
      } else if (p.kind === 'remember_fact') {
        if (f.people_name && f.people_role) { const old = S.facts.find(x => x.active && x.value && x.value.people_name && x.value.people_name.toLowerCase() === f.people_name.toLowerCase()); if (old) await db.update('facts', old.id, { active: false }); }
        const row = await db.insert('facts', { workspace_id: wsId, label: f.fact_label || p.summary, value: f });
        ref = { type: 'fact', id: row.id }; chip = 'Remembered · ' + row.label;
      } else if (p.kind === 'export_csv') {
        const c = csvForExpenses(S.expenses, S.houses, f.house_id || 'all', f.period || 'this_month', T);
        download('casa-os-' + (f.house_id ? (H(f.house_id) || {}).short_name.toLowerCase() : 'all-villas') + '-' + c.label.toLowerCase().replace(/\s+/g, '-') + '.csv', c.text);
        ref = { type: 'export' }; chip = 'Spreadsheet · ' + c.count + ' lines · ' + c.label;
      } else if (p.kind === 'add_note') {
        // Fix 9: this used to show "Saved" and write nothing. A note for a villa goes into that villa's notes
        // (To do tab); a note for all villas is kept with what the assistant remembers (Settings).
        const note = String(f.note || p.summary || '').trim();
        if (!note) { toast(t('The note is empty — tap Note on the card')); return; }
        const house = H(f.house_id);
        if (house) { const prev = house.notes || null; await db.update('houses', house.id, { notes: (prev ? prev.replace(/\s+$/, '') + '\n' : '') + note }); ref = { type: 'house_note', id: house.id, prev }; chip = 'Note · ' + house.short_name; }
        else { const row = await db.insert('facts', { workspace_id: wsId, label: note, value: { note: true } }); ref = { type: 'fact', id: row.id }; chip = 'Note kept'; }
      } else if (p.kind === 'remember_contact') {
        // this card also showed "Saved" without writing: the phone number or email now goes on the guest
        if (!f.email && !f.phone) { toast(t('Add a phone number or an email first')); return; }
        const g = (S.guests || []).find(x => x.id === f.guest_id) || (S.guests || []).find(x => f.people_name && String(x.name || '').toLowerCase() === String(f.people_name).toLowerCase());
        if (g) { const prev = { email: g.email || null, phone: g.phone || null }; await saveContact(S, g.id, { email: f.email, phone: f.phone }); ref = { type: 'contact', id: g.id, prev }; }
        else { if (!f.people_name) { toast(t('Whose contact is this? Tap the name on the card')); return; } const row = await db.insert('facts', { workspace_id: wsId, label: f.people_name + (f.phone ? ' phone: ' + f.phone : '') + (f.email ? ' email: ' + f.email : ''), value: { people_name: f.people_name, people_role: 'contact', phone: f.phone || null, email: f.email || null } }); ref = { type: 'fact', id: row.id }; }
        chip = 'Contact · ' + (f.people_name || (g && g.name) || '') + ' · ' + [f.phone, f.email].filter(Boolean).join(' · ');
      } else {
        // a kind this screen does not know how to save must never be reported as saved
        toast(t('I cannot save this kind of card yet. Nothing was changed.')); return;
      }
      const savedAs = { kind: 'saved', body: { chip, ref, text: p.kind === 'send_message' ? (f.channel === 'whatsapp' ? 'WhatsApp opened with the message ready — press send there.' : 'The draft is ready in the mail app you picked — press send there.') : p.kind === 'create_booking' && !f.friend ? (ref && ref.type === 'booking' && (S.bookings.find(b => b.id === ref.id) || {}).status === 'confirmed' || f.status === 'confirmed' ? t('Saved as confirmed.') : f.status === 'enquiry' ? t('Saved as an enquiry.') : 'Saved as an option. Confirm it when the contract is signed.') : p.kind === 'export_csv' ? 'File made — it downloaded to this device.' : 'Saved.' } };
      // a booking read off a photo keeps which photo it came from: the money read off the same photo goes onto its stay
      if (p.kind === 'create_booking' && msg.body.photoMsgId) savedAs.body.doc = msg.body.photoMsgId;
      // ...and the key of the money given with it in the same reply, typed or photographed (newStayOf)
      if (p.kind === 'create_booking' && msg.body.newStay) savedAs.body.newStay = msg.body.newStay;
      savedCards.current.set(msg.id, savedAs); // the record is written: from here on this card can never write again
      await patch(msg.id, savedAs);
      // no "... saved" notice on top of the conversation: the line and the chip above say it (James, 13 December 2026)
      await release(msg.id); // another card, the open question of the next record of the document, or its waiting records may still be open
      learnFrom(p);
    } catch (e) { toast(plainErr(e)); }
  }
  async function learnFrom(p) {
    const f = p.fields || {}; const known = n => S.facts.some(x => x.active && x.value && x.value.people_name && x.value.people_name.toLowerCase() === String(n).toLowerCase());
    try {
      if (p.kind === 'create_booking' && f.guest_name && !known(f.guest_name) && !/guest$|no name/i.test(f.guest_name)) {
        const role = f.friend ? 'friend' : (f.agency_name ? 'guest via ' + f.agency_name : 'guest');
        await db.insert('facts', { workspace_id: wsId, label: f.guest_name + ' — ' + role, value: { people_name: f.guest_name, people_role: role } });
      }
      if (p.kind === 'create_expense' && f.vendor && !known(f.vendor) && !/^the |gardener|cleaner|plumber|electrician|pool/i.test(f.vendor) && f.category && f.vendor.split(' ').length <= 3 && /[A-Z]/.test(f.vendor[0])) {
        await db.insert('facts', { workspace_id: wsId, label: f.vendor + ' — ' + cat(f.category).l.toLowerCase(), value: { people_name: f.vendor, people_role: 'vendor:' + f.category } });
      }
      if (p.kind === 'create_booking' && f.agency_name && !S.agencies.some(a => a.name.toLowerCase() === f.agency_name.toLowerCase())) await db.upsertAgency(wsId, f.agency_name, f.commission_pct != null ? Math.round(f.commission_pct * 100) : null);
    } catch (e) { console.warn('learn', e); }
  }
  async function setField(msg, key, value) {
    const p = JSON.parse(JSON.stringify(msg.body.proposal));
    // rule C, round 9: a new booking read with this money, picked as its stay: tied to that booking card's key
    if (key === 'booking_id' && typeof value === 'string' && /^__new:[\w-]{1,64}$/.test(value) && ['record_payment', 'security_deposit'].includes(p.kind)) {
      const k = value.slice(6), o = newChoices(msg).find(x => x.key === k); if (!o) return;
      p.fields.booking_id = null; delete p.fields.no_stay; delete p.fields.payment_line_id; if (o.house_id) p.fields.house_id = o.house_id;
      delete p.pick_stay; p.for_new_stay = true; p.new_stay_picked = true;
      await patch(msg.id, { body: Object.assign({}, msg.body, { proposal: p, newStay: k }) });
      return;
    }
    // (4/24, James, 5 December 2026) a total he types in the card's Total goes through THE rule (assistant/invoices.js
    // totalByHand) with the figures as read: the Worker gives them (proposal.read, with the totals its "Is the total X?"
    // offered and the figures each was worked out from); a card from before takes its own figures when he first types a
    // total. The same total again changes nothing; a total offered brings back the figures it was worked out from; the
    // total as read, or base + IVA as read, the base, IVA and rate as read (a typo, 1210, and then 121); any other total
    // empties them (Confirm wrote a base and an IVA that did not make the total into the accountant's file); a rate he
    // stated in the chat stays.
    const before = p.kind === 'create_expense' && key === 'amount' ? figuresOf(p.fields) : null;
    if (before && !(p.read && typeof p.read === 'object')) p.read = before;
    p.fields[key] = value; p.field_sources = (p.field_sources || []).filter(x => x.field !== key).concat([{ field: key, source: 'explicit' }]);
    if (before) totalByHand(p.fields, before, p.read, { rate: p.rate_said });
    p.summary_edited = true;                                  // the model's headline would still show the old figure
    if (key === 'amount') delete p.fields.currency;          // a total he types himself is in euros
    // a security deposit given back: the figure he types is the one he means; the other one follows from what arrived
    // (it was kept as it was, so the card showed one pair of figures and wrote another)
    if (p.kind === 'security_deposit' && key === 'amount') delete p.fields.kept;
    if (p.kind === 'security_deposit' && key === 'kept') delete p.fields.amount;
    if (key === 'arrival' && p.fields.departure && p.fields.departure <= value) p.fields.departure = addDays(value, 7);
    if (key === 'friend' && value) { p.fields.rent = 0; p.fields.commission_pct = null; p.fields.agency_name = null; }
    // money received: the stay picked (or No stay) gives the villa, and the planned line of that amount is worked out again
    if (p.kind === 'record_payment' && ['booking_id', 'amount', 'payment_label'].includes(key)) {
      if (key === 'booking_id') { if (value === '__no_stay') { p.fields.booking_id = null; p.fields.no_stay = true; } else { delete p.fields.no_stay; const b0 = S.bookings.find(x => x.id === value); if (b0) p.fields.house_id = b0.house_id; } }
      delete p.fields.payment_line_id;
      const b1 = S.bookings.find(x => x.id === p.fields.booking_id && !x.deleted_at), c1 = typeof p.fields.amount === 'number' && Number.isFinite(p.fields.amount) ? Math.round(Math.abs(p.fields.amount) * 100) : null;
      const ln = b1 && c1 ? openLineFor(b1.payments, c1, p.fields.payment_label) : null; if (ln) p.fields.payment_line_id = ln.id;
    }
    // (4/24) the conversation's draft of this card follows its figures: the next message under the card starts from the
    // total he typed here (the model is shown that draft and returns it with his change; his 130 came back as the 121
    // read, with its base and IVA)
    // (a card of the Worker before carries no figures as read: the card's, taken when he first typed a total, go with it)
    const st = before && session && session.state;
    if (st) {
      const figs = { amount: p.fields.amount, net: p.fields.net == null ? null : p.fields.net, vat: p.fields.vat == null ? null : p.fields.vat, vat_pct: p.fields.vat_pct == null ? null : p.fields.vat_pct };
      const mine = session.cardMsgId === msg.id && st.mode === 'confirming' && st.kind === 'create_expense' && !!st.draft;
      const card = !mine && session.openCardId === msg.id && st.card && st.card.kind === 'create_expense' && st.card.draft ? Object.assign({}, st.card, { draft: Object.assign({}, st.card.draft, figs), read: p.read }) : null;
      if (mine || card) setSession(Object.assign({}, session, { state: Object.assign({}, st, mine ? { draft: Object.assign({}, st.draft, figs), read: p.read } : { card }) }));
    }
    await patch(msg.id, { body: Object.assign({}, msg.body, { proposal: p }) });
  }
  async function undo(msg) { try { await undoInner(msg); } catch (e) { toast(plainErr(e)); } }
  async function putBack(msg) { try { await putBackInner(msg); } catch (e) { toast(plainErr(e)); } }
  // A stay put on nights again (Undo of a change, Put it back) is a new write to the calendar: the nights must still be
  // free. The same words as Put back on the Removed screen (site/forms.js). skip: stays this step cancels again.
  const nightsTaken = (b, v, skip) => { const taken = clashesFor(S.bookings, v.house_id || b.house_id, v.arrival || b.arrival, v.departure || b.departure, b.id).filter(x => !(skip || []).includes(x.id)); return taken.length ? t('Those nights are taken now by') + ' ' + taken[0].guest_name + '. ' + t('Change that stay first.') : null; };
  // Does this step make a stay live on its nights: new nights or another villa, or a status that brings it back from
  // cancelled? A stay cancelled by chat came back as confirmed over the family booked on its nights since, because only
  // dates and villa were checked (review, 3 December 2026).
  const LIVE = ['option', 'confirmed', 'in_stay'];
  const goesLive = (b, v) => LIVE.includes(v.status !== undefined ? v.status : b.status) && (!LIVE.includes(b.status) || ['arrival', 'departure', 'house_id'].some(k => v[k] && v[k] !== b[k]));
  const CANNOT_PUT_BACK = 'This cannot be put back. Tell me again and confirm the new card.';
  // Undo and Put it back change a record only while it still holds what the line left there (the database gives a time
  // back as 08:00:00 for 08:00). Otherwise they say what is recorded now and change nothing: Undo of an older chat line
  // erased a newer settlement made on the stay sheet, and a newer arrival (review, 3 December 2026).
  const empty = x => x === null || x === undefined || x === '';
  const same = (a, b) => empty(a) ? empty(b) : !empty(b) && (String(a) === String(b) || (/^\d\d:\d\d/.test(String(a)) && String(a).slice(0, 5) === String(b).slice(0, 5)));
  const tableOf = ref => ref.type === 'booking' ? 'bookings' : ref.type === 'task' ? 'tasks' : 'expenses';
  const FIELD_NAME = { arrival: 'First night', departure: 'Last day', status: 'Status', house_id: 'Villa', guest_name: 'Name', guest_count: 'Guests', rent_cents: 'Rent', commission_cents: 'Commission', check_in_time: 'Check-in time', check_out_time: 'Check-out time', title: 'Job', due: 'Due', assignee: 'Who', category: 'Type', gross_cents: 'Total', net_cents: 'Base', vat_cents: 'IVA', vat_bps: 'IVA rate', vendor: 'Paid to', date: 'Date', method: 'Paid by', description: 'Description', friend: 'Friends or family' };
  const recordNow = (ref, cur, expected) => {
    if (!cur) return t('That record is no longer there. Nothing was changed.');
    if (ref.type === 'booking' && Object.keys(expected).some(k => /^deposit_/.test(k))) {
      const d = depositOf(cur);
      const what = d.settledOn && d.receivedOn ? depositMessage({ error: 'Its security deposit is settled: {n} received on {d}, {b} given back on {s}, {k} kept.', vars: { n: fmt(d.got), d: fmtDay(d.receivedOn), b: fmt(d.back), s: fmtDay(d.settledOn), k: fmt(d.kept) } }, t)
        : d.receivedOn ? depositMessage({ error: 'It holds a security deposit of {n}, received on {d}.', vars: { n: fmt(d.got), d: fmtDay(d.receivedOn) } }, t)
        : t('No security deposit is recorded as arrived for it.');
      return t('This stay was changed after this line.') + ' ' + what + ' ' + t('Nothing was changed.');
    }
    const show = (k, v) => empty(v) ? t('not set') : /_cents$/.test(k) ? fmt(v) : k === 'vat_bps' ? Number(v) / 100 + '%' : k === 'house_id' ? ((S.houses.find(h => h.id === v) || {}).short_name || String(v)) : /^(arrival|departure|due|date)$/.test(k) ? fmtDay(v) : String(v);
    const now = Object.keys(expected).filter(k => !same(expected[k], cur[k])).map(k => t(FIELD_NAME[k] || k.replace(/_/g, ' ')) + ': ' + show(k, cur[k]));
    return (now.length ? t('This was changed after this line. Now') + ' ' + now.join(', ') + '.' : t('This was changed after this line.')) + ' ' + t('Nothing was changed.');
  };
  async function undoInner(msg) {
    const ref = msg.body.ref; if (!ref) return;
    if (ref.undo) {
      const cur = (S[tableOf(ref)] || []).find(x => x.id === ref.id && !x.deleted_at);
      if (!ref.redo) {
        // A line saved before 2 December 2026, 20:01 kept no copy of what it wrote, so it cannot be compared with the
        // record. Its Undo stays as it was (refusing it removed a feature without asking James), except over a newer chat
        // change of the same fields, which it would erase; a change made since on the record's own screen cannot be seen.
        const later = (S.messages || []).concat(local || []).find(m => m.id !== msg.id && m.kind === 'saved' && m.body && !m.body.voided && m.body.ref && m.body.ref.id === ref.id && tableOf(m.body.ref) === tableOf(ref) && Object.keys(m.body.ref.undo || m.body.ref.redo || {}).some(k => k in ref.undo) && String(m.created_at || '') > String(msg.created_at || ''));
        if (!cur || later) { toast(recordNow(ref, cur, ref.undo)); return; }
      } else if (!cur || Object.keys(ref.redo).some(k => !same(ref.redo[k], cur[k]))) { toast(recordNow(ref, cur, ref.redo)); return; }
      if (ref.type === 'booking') {
        // "arrived" taken back while the deposit is settled would leave a deposit given back that never arrived
        if ('deposit_received_on' in ref.undo && !ref.undo.deposit_received_on && depositOf(cur).settledOn) { toast(t('Undo the deposit given back first.')); return; }
        const taken = goesLive(cur, ref.undo) ? nightsTaken(cur, ref.undo) : null;
        if (taken) { toast(taken); return; }
      }
      await db.update(tableOf(ref), ref.id, ref.undo); await patch(msg.id, { body: Object.assign({}, msg.body, { voided: true }) }); toast(t('Change reversed')); return;
    }
    // the stays a booking replaced come back on their nights only while those are free
    if (ref.type === 'booking') for (const u of ref.uncancel || []) { const ub = S.bookings.find(x => x.id === u.id && !x.deleted_at); const taken = ub && goesLive(ub, { status: u.status }) ? nightsTaken(ub, { status: u.status }, [ref.id]) : null; if (taken) { toast(taken); return; } }
    if (ref.type === 'expense') await db.softDelete('expenses', ref.id);
    if (ref.type === 'booking') { await db.softDelete('bookings', ref.id); for (const u of ref.uncancel || []) await db.update('bookings', u.id, { status: u.status }); }
    if (ref.type === 'ops') await db.remove(ref.tbl, ref.rid);
    if (ref.type === 'ops_field') await db.update('bookings', ref.id, Object.assign({ [ref.field]: ref.prev || null }, ref.field === 'ops_status' && ref.prevRow ? ref.prevRow : {}));
    if (ref.type === 'ops_row' && ref.prev) await db.update(ref.tbl, ref.rid, { status: ref.prev.status, assignee: ref.prev.assignee || null });
    if (ref.type === 'pref') { const g = (S.guests || []).find(x => x.id === ref.id); if (g) await db.update('guests', g.id, { preferences: (g.preferences || []).filter(p => p.value !== ref.value) }); }
    if (ref.type === 'extra') { const bk = S.bookings.find(b => b.id === ref.id); if (bk) await db.update('bookings', bk.id, { extras: (bk.extras || []).filter(x => x.id !== ref.xid) }); }
    if (ref.type === 'payment') { const bk = S.bookings.find(b => b.id === ref.id); if (bk) await db.update('bookings', bk.id, { payments: (bk.payments || []).filter(p => p.id !== ref.pid) }); }
    if (ref.type === 'payment_mark') { const bk = S.bookings.find(b => b.id === ref.id && !b.deleted_at); const ln = bk && (bk.payments || []).find(x => x.id === ref.pid); if (!ln || ln.received !== ref.on) { toast(t('This payment line was changed after this line. Nothing was changed.')); return; } await db.update('bookings', bk.id, { payments: bk.payments.map(x => x.id === ref.pid ? Object.assign({}, x, { received: null, method: ref.prevMethod || null }) : x) }); }
    if (ref.type === 'task') await db.softDelete('tasks', ref.id);
    if (ref.type === 'task_done') { await db.update('tasks', ref.id, { status: 'open', completed_at: null }); if (ref.expense) await db.softDelete('expenses', ref.expense); }
    if (ref.type === 'fact') await db.update('facts', ref.id, { active: false });
    if (ref.type === 'house_note') await db.update('houses', ref.id, { notes: ref.prev || null });
    if (ref.type === 'contact') await db.update('guests', ref.id, ref.prev || {});
    await patch(msg.id, { body: Object.assign({}, msg.body, { voided: true }) });
    toast(t('Taken back — the accountant\u2019s row shows VOID'));
  }
  async function putBackInner(msg) {
    const ref = msg.body.ref; if (!ref) return;
    // a change that was taken back: put the change on again. (It said "Put back" and changed nothing: the stay, job or
    // expense kept its old values.) A change saved before this carries no copy of itself and cannot be put back.
    if (ref.undo) {
      if (!ref.redo) { toast(t('This change cannot be put back. Tell me again what should change.')); return; }
      const cur = (S[tableOf(ref)] || []).find(x => x.id === ref.id && !x.deleted_at);
      if (!cur) { toast(recordNow(ref, cur, ref.undo)); return; }
      // Put it back is a new write: the same checks as Confirm (two families were put on the same nights, a deposit step
      // went on again over what was recorded since). What is written is what the check just worked out on the stay as it
      // is now: the stored copy put back a deposit of 25,000 as agreed over the 30,000 agreed since (review, 3 December 2026).
      let write = ref.redo;
      if (ref.type === 'booking' && 'deposit_returned_on' in ref.redo) { const r = depositGivenBack(cur, { on: ref.redo.deposit_returned_on, backCents: ref.redo.deposit_returned_cents, keptCents: ref.redo.deposit_kept_cents, note: ref.redo.deposit_kept_note, today: T }); if (r.error) { toast(depositMessage(r, t)); return; } write = r.patch; }
      else if (ref.type === 'booking' && 'deposit_received_on' in ref.redo) { const r = depositReceived(cur, { on: ref.redo.deposit_received_on, cents: ref.redo.deposit_received_cents, method: ref.redo.deposit_method, today: T }); if (r.error) { toast(depositMessage(r, t)); return; } write = r.patch; }
      else if (Object.keys(ref.undo).some(k => !same(ref.undo[k], cur[k]))) { toast(recordNow(ref, cur, ref.undo)); return; }
      const taken = ref.type === 'booking' && goesLive(cur, write) ? nightsTaken(cur, write) : null;
      if (taken) { toast(taken); return; }
      await db.update(tableOf(ref), ref.id, write);
      // the line now holds what was written and what was there before, so a later Undo puts back exactly that
      const undo = Object.fromEntries(Object.keys(write).map(k => [k, k === 'deposit_kept_cents' ? (cur[k] || 0) : cur[k] === undefined ? null : cur[k]]));
      await patch(msg.id, { body: Object.assign({}, msg.body, { voided: false, ref: Object.assign({}, ref, { undo, redo: write }) }) }); toast(t('Put back')); return;
    }
    // only what can really go on again: a payment or an extra kept its own copy at Confirm (one saved before that has
    // none). A guest service, a status, a preference, a contact or a villa note cannot: it says so and stays withdrawn.
    // It used to say "Put back", show the line as saved again, and change nothing.
    if (ref.type === 'payment_mark') {
      const bk = S.bookings.find(x => x.id === ref.id && !x.deleted_at); if (!bk) { toast(t('I could not find that booking')); return; }
      const r = markLineReceived(bk.payments, ref.pid, ref.on, { method: ref.method, today: T }); if (r.error) { toast(t(r.error)); return; }
      await db.update('bookings', bk.id, { payments: r.payments }); await patch(msg.id, { body: Object.assign({}, msg.body, { voided: false }) }); toast(t('Put back')); return;
    }
    if (!['expense', 'booking', 'task', 'task_done', 'fact', 'payment', 'extra'].includes(ref.type) || (ref.type === 'payment' && !ref.pay) || (ref.type === 'extra' && !ref.extra)) { toast(t(CANNOT_PUT_BACK)); return; }
    if (ref.type === 'payment' || ref.type === 'extra') {
      const bk = S.bookings.find(x => x.id === ref.id && !x.deleted_at); if (!bk) { toast(t('I could not find that booking')); return; }
      const key = ref.type === 'payment' ? 'payments' : 'extras', item = ref.type === 'payment' ? ref.pay : ref.extra;
      if (!(bk[key] || []).some(x => x.id === item.id)) await db.update('bookings', bk.id, { [key]: (bk[key] || []).concat([item]) });
    }
    if (ref.type === 'expense') await db.restore('expenses', ref.id);
    if (ref.type === 'booking') {
      // a stay the chat made goes back on its nights only while they are free (the stays it replaced are cancelled again)
      const row = S.bookings.find(x => x.id === ref.id) || (ref.nights ? Object.assign({ id: ref.id }, ref.nights) : null);
      const taken = row && row.source !== 'income' ? nightsTaken(row, {}, (ref.uncancel || []).map(u => u.id)) : null;
      if (taken) { toast(taken); return; }
      await db.restore('bookings', ref.id); for (const u of ref.uncancel || []) await db.update('bookings', u.id, { status: 'cancelled' });
    }
    if (ref.type === 'task') await db.restore('tasks', ref.id);
    if (ref.type === 'task_done') { await db.update('tasks', ref.id, { status: 'done', completed_at: new Date().toISOString() }); if (ref.expense) await db.restore('expenses', ref.expense); }
    if (ref.type === 'fact') await db.update('facts', ref.id, { active: true });
    await patch(msg.id, { body: Object.assign({}, msg.body, { voided: false }) });
    toast(t('Put back'));
  }

  // the open question keeps its answer buttons when a "Shall I remember" line comes after it (that line is not a message of the exchange)
  const realMsgs = visible.filter(m => m.kind !== 'memq');
  // nor when a card above it is confirmed, or Confirm says something (round 4): only his own words, another question or
  // card, or a failed run take them away
  const afterQ = lastQ ? realMsgs.slice(realMsgs.findIndex(m => m.id === lastQ.id) + 1) : [];
  const liveQ = session && session.proposal && !session.proposal.done && lastQ && afterQ.every(m => m.kind === 'saved' || (m.kind === 'error' && !(m.body && m.body.retry))) ? lastQ.id : null;
  const firstName = ((S.user.user_metadata && S.user.user_metadata.full_name) || S.user.email || '').split(/[\s@]/)[0];
  const greetKey = 'casa.greet.' + S.user.id;
  function maybeGreet() {
    if (localStorage.getItem(greetKey) === T) return;
    const hour = new Date().getHours();
    const hi = hour < 12 ? t('Good morning') : hour < 18 ? t('Good afternoon') : t('Good evening');
    const open = S.tasks.filter(x => x.status === 'open' && !x.deleted_at && x.due && x.due <= T).length;
    const arriving = S.bookings.filter(b => !b.deleted_at && b.arrival === T && b.status !== 'cancelled');
    const bits = [];
    if (arriving.length) bits.push(arriving.map(b => b.guest_name).join(', ') + ' ' + t(arriving.length > 1 ? 'arrive today' : 'arrives today'));
    if (open) bits.push(open + ' ' + t(open === 1 ? 'job due' : 'jobs due'));
    const text = hi + ', ' + firstName + '. ' + (bits.length ? bits.join(' · ') + '.' : t('Nothing due today.')) + ' ' + t('What happened?');
    localStorage.setItem(greetKey, T);
    push({ role: 'app', kind: 'text', body: { text }, house_id: null, created_at: new Date(Date.now() - 1000).toISOString() });
  }
  const houseName = S.activeHouse === 'all' ? 'Everything, all villas' : (S.houses.find(h => h.id === S.activeHouse) || {}).name;
  let lastDay = null;

  // Yes: this memory becomes active, and an older active one about the same thing steps aside (fix 19: nothing is active before this tap)
  const memGone = mm => db.forget('memories', mm.id);          // not in the database any more: take it off this screen too
  const memYes = async (mm) => { if (memBusy) return; setMemBusy(mm.id); try { const now = new Date().toISOString(); const saved = await db.updateIfThere('memories', mm.id, { active: true, confirmed: true, updated_at: now }); if (!saved) { memGone(mm); return; } for (const old of (S.memories || []).filter(x => x.id !== mm.id && x.active && x.predicate === mm.predicate && String(x.subject || '').toLowerCase() === String(mm.subject || '').toLowerCase())) await db.update('memories', old.id, { active: false, superseded_by: mm.id, updated_at: now }); toast(t('Remembered')); } catch (e) { toast(plainErr(e)); } finally { setMemBusy(null); } };
  const memNo = async (mm) => { if (memBusy) return; setMemBusy(mm.id); try { const s = JSON.stringify(mm.value == null ? null : mm.value); let h = 0; for (let k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) | 0;
    // "do not offer this again" may already be on file from an earlier tap: that is fine, the note is removed all the same
    try { await db.insert('memory_suppressions', { workspace_id: S.ws.id, subject: mm.subject, predicate: mm.predicate, value_hash: (h >>> 0).toString(16) }); } catch (e) { if (!/duplicate key|unique|23505|409/i.test(String(e && (e.code || '')) + ' ' + String(e && e.message || e))) throw e; }
    await db.remove('memories', mm.id); toast(t('Forgotten')); } catch (e) { toast(plainErr(e)); } finally { setMemBusy(null); } };
    return html`
    
    ${chatMenu && html`<div class="scrim" onClick=${closeOnOutside(() => setChatMenu(false))}><div class="sheet">
      <div class="sheet-head"><h2>${t('Chats')}</h2><button class="small" onClick=${() => setChatMenu(false)}>${t('Close')}</button></div>
      <p class="muted" style="margin:0 0 12px;">${t('Separate conversations for separate things — invoices, bookings, jobs. Each one keeps its own history.')}</p>
      <div class="row" style="align-items:center;"><button class="grow" style=${'text-align:left;border:none;background:none;font-size:17px;font-weight:' + (!chatId || chatId === 'general' ? 800 : 600) + ';padding:6px 0;'} onClick=${() => { setChatId(null); setChatMenu(false); }}>${t('General')}${!chatId || chatId === 'general' ? ' ✓' : ''}</button></div>
      ${chats.map(ch => html`<div class="row" key=${ch.id} style="align-items:center;">
        <button class="grow" style="text-align:left;border:none;background:none;font-size:17px;font-weight:${ch.id === chatId ? 800 : 600};padding:6px 0;" onClick=${() => { setChatId(ch.id); setChatMenu(false); }}>${ch.name}${ch.id === chatId ? ' ✓' : ''}</button>
        ${ch.id && html`<button class="small" onClick=${() => { setRenaming({ id: ch.id, name: ch.name }); setChatMenu(false); }}>${t('Rename')}</button>
        <button class="small" style="color:#8A3A3A;border-color:#E3C3C3;" onClick=${() => { setChatMenu(false); setConfirmChat({ id: ch.id, name: ch.name }); }}>${t('Delete')}</button>`}
      </div>`)}
      <button class="btn block" style="margin-top:14px;" onClick=${() => { setChatMenu(false); if (S.chatsMissing) { toast(t('Run ALL-IN-ONE.sql in Supabase first')); return; } setNewChat(''); }}>+ ${t('New chat')}</button>
    </div></div>`}
    ${confirmChat && html`<div class="scrim" onClick=${closeOnOutside(() => setConfirmChat(null))}><div class="sheet"><div class="sheet-head"><h2>${t('Delete')} “${confirmChat.name}”?</h2></div><p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:#3A342D;">${t('Its messages go with it. Anything you already confirmed — bookings, expenses, jobs — stays in the books.')}</p><div class="form" style="gap:8px;"><button class="btn primary danger fill" onClick=${async () => { setHiddenChats(h => h.concat([confirmChat.id])); setLocalChats(l => l.filter(x => x.id !== confirmChat.id)); if (chatId === confirmChat.id) setChatId(null); setConfirmChat(null); try { await db.remove('chats', confirmChat.id); } catch (e) { toast(plainErr(e)); } }}>${t('Yes, delete it')}</button><button class="btn soft" onClick=${() => setConfirmChat(null)}>${t('Keep it')}</button></div></div></div>`}
    ${newChat !== null && html`<div class="card" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;"><input class="input" autoFocus placeholder=${t('Bookings')} value=${newChat} onInput=${e => setNewChat(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') createChat(); }} /><button class="btn" style="min-height:44px;" onClick=${createChat}>${t('Create')}</button><button class="small" onClick=${() => setNewChat(null)}>${t('Cancel')}</button></div>`}
    ${renaming && html`<div class="card" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;"><input class="input" autoFocus value=${renaming.name} onInput=${e => setRenaming(Object.assign({}, renaming, { name: e.target.value }))} onKeyDown=${async e => { if (e.key === 'Enter') { setLocalChats(l => l.some(x => x.id === renaming.id) ? l.map(x => x.id === renaming.id ? Object.assign({}, x, { name: renaming.name.trim() || 'Chat' }) : x) : l.concat([Object.assign({}, chats.find(x => x.id === renaming.id) || {}, { name: renaming.name.trim() || 'Chat' })])); await db.update('chats', renaming.id, { name: renaming.name.trim() || 'Chat' }); setRenaming(null); } }} /><button class="btn" style="min-height:44px;" onClick=${async () => { await db.update('chats', renaming.id, { name: renaming.name.trim() || 'Chat' }); setRenaming(null); }}>${t('Save')}</button><button class="small" onClick=${() => setRenaming(null)}>${t('Cancel')}</button></div>`}
    ${session && session.proposal && !session.proposal.done && !busy && html`<div class="strip amber">Waiting on you — one question open</div>`}
    ${!visible.length && html`<p class="muted" style="margin:30px 0;text-align:center;font-size:16px;">Nothing filed yet. Say what happened, or photograph an invoice, a booking or a payment.</p>`}
    ${mailDraft && html`<${MailSheet} draft=${mailDraft} onClose=${() => setMailDraft(null)} />`}
    ${copyShown !== null && html`<${CopySheet} title=${t('Copy')} text=${copyShown} onClose=${() => setCopyShown(null)} />`}
    <div class="thread" ref=${threadRef}>
      ${visible.map(m0 => {
        const m = overrides[m0.id] ? Object.assign({}, m0, overrides[m0.id], { body: Object.assign({}, m0.body, overrides[m0.id].body || {}) }) : m0;
        const d = dayOf(m.created_at); const showDay = d !== lastDay; lastDay = d;
        const isUser = m.role === 'user'; const h = S.houses.find(x => x.id === m.house_id);
        return html`<div key=${m.id}>
          ${showDay && html`<div class="daymark"><span>${d === T ? 'Today' : d === addDays(T, -1) ? 'Yesterday' : fmtFull(d)}</span></div>`}
          <div class=${'msg ' + (isUser ? 'user' : 'app') + (selMsg === m.id ? ' sel' : '')} style=${hidden[m.id] ? 'display:none;' : ''} ...${holdToSelect(pressT, () => setSelMsg(m.id))}>
            ${selMsg === m.id && html`<div class="msgactions"><button class="small" onClick=${e => { copyMessage(e.currentTarget.closest('.msg'), toast, setCopyShown); setSelMsg(null); }}>${t('Copy')}</button>${S.canWrite && m.kind !== 'memq' ? html`<button class="small" style="color:#8A3A3A;border-color:#E3C3C3;" onClick=${async () => { setHidden(h => Object.assign({}, h, { [m.id]: true })); setSelMsg(null); await db.remove('messages', m.id).catch(() => {}); }}>${t('Delete')}</button>` : null}<button class="small" onClick=${() => setSelMsg(null)}>${t('Cancel')}</button></div>`}
            ${h && S.activeHouse === 'all' && html`<span class="housetag" style=${'color:' + h.accent}>${h.short_name}</span>`}
            ${m.kind === 'text' && html`${m.body.answerTo ? html`<div class="quote">${m.body.answerTo}</div>` : null}<div class="bubble">${m.body.text}</div>`}
            ${m.kind === 'memq' && html`<div class="bubble">${t('Shall I remember:')} “${m.body.mm.text}”?</div>
              ${S.canWrite ? html`<div class="chips"><button class="chip" style="border:1.5px solid #1C1A17;" disabled=${memBusy === m.body.mm.id} onClick=${() => memYes(m.body.mm)}>${t('Yes')}</button><button class="chip" style="border:1.5px solid #1C1A17;" disabled=${memBusy === m.body.mm.id} onClick=${() => memNo(m.body.mm)}>${t('No')}</button></div>` : null}`}
            ${m.kind === 'photo' && html`<${Photo} path=${m.body.path} local=${m.body.local} />`}
            ${m.kind === 'error' && html`<div class="bubble err">${m.body.text}</div>${m.body.ref ? html`<button class="small" onClick=${() => open({ kind: m.body.ref.type, id: m.body.ref.id })}>Open the one you have</button>` : null}${m.body.retry && session && session.pendingRetry && !busy ? html`<button class="small" onClick=${() => run(Object.assign({}, session, { pendingRetry: false, image: retryImage.current }))}>Retry</button>` : null}`}
            ${m.kind === 'question' && html`<div class="bubble">${m.body.text}</div>
              ${liveQ === m.id && S.canWrite && html`<div class="chips">${onceEach(m.body.options || []).map(o => { const val = String(o && typeof o === 'object' ? (o.id != null ? o.id : o.label) : o); const lab = String(o && typeof o === 'object' ? (o.label != null ? o.label : o.id) : o); return html`<button key=${String(val)} class="chip" style="border:1.5px solid #1C1A17;" onClick=${() => answer(m.body.field, val, lab)}>${lab}</button>`; })}${/date|due|arrival|departure|when/i.test(m.body.field || '') ? html`<${DateField} past=${/(^|_)date$|received|paid/i.test(m.body.field || '') && !/due|arrival|departure/i.test(m.body.field || '')} placeholder="dd/mm/yyyy" style="width:150px;min-height:40px;border-radius:999px;" value="" onChange=${x => x && answer(m.body.field, x)} />` : null}<button class="chip" style="border-style:dashed;color:#5F5850;" onClick=${() => taRef.current && taRef.current.focus()}>${t('Type it')}</button>${m.body.field === 'money_kind' ? null : html`<button class="link" onClick=${skip}>${t('Skip')}</button>`}</div>`}`}
            ${m.kind === 'card' && m.body.reply && String(m.body.reply).trim() ? html`<div class="bubble">${String(m.body.reply).trim()}</div>` : null}
            ${m.kind === 'card' && html`<${Card} S=${S} m=${m} newStay=${stayShown(m)} newOpts=${newChoices(m)} busy=${busy || confirming === m.id} canAct=${S.canWrite} onConfirm=${() => confirmCard(m)} onTwin=${w => twinAnswer(m, w)} onChange=${() => { setSession(Object.assign({}, session || { messages: [{ role: 'user', text: m.body.summary }], asked: MAX_Q, image: null }, { proposal: m.body.proposal, cardMsgId: m.id, changeMode: true })); setTimeout(() => taRef.current && taRef.current.focus(), 50); }} onDiscard=${async () => { shownRecs.current = shownRecs.current.filter(r => r.msgId !== m.id); await patch(m.id, { kind: 'text', body: { text: t('Discarded. Your words are still above if you want to try again.') } }); await release(m.id); }} onField=${(k, v) => setField(m, k, v)} />`}
            ${m.kind === 'saved' && html`<div class="bubble">${m.body.text}</div>
              <button class=${'savedchip' + (m.body.voided ? ' void' : '')} onClick=${() => m.body.ref && ((m.body.ref.type === 'booking' || m.body.ref.type === 'expense') ? open({ kind: m.body.ref.type, id: m.body.ref.id }) : (m.body.ref.type === 'ops' || m.body.ref.type === 'ops_field') ? open({ kind: 'stay_ops', id: m.body.ref.id }) : null)}>${m.body.chip}</button>
              ${m.body.voided ? html`<p class="muted" style="margin:0;font-size:13px;">Withdrawn. The accountant\u2019s sheet shows this row as VOID.</p>` : null}
              ${S.canWrite && m.body.ref && m.body.ref.type !== 'export' && m.body.ref.type !== 'note' && html`<div style="display:flex;gap:8px;"><button class="small" style="color:#8A3A3A;border-color:#E3C3C3;" onClick=${() => m.body.voided ? putBack(m) : undo(m)}>${m.body.voided ? 'Put it back' : 'Undo this'}</button>${(m.body.ref.type === 'booking' || m.body.ref.type === 'expense') && !m.body.voided ? html`<button class="small" onClick=${() => open({ kind: m.body.ref.type + '_form', initial: { id: m.body.ref.id } })}>Correct it</button>` : null}</div>`}`}
          </div>
        </div>`;
      })}
      ${busy && html`<div class="typing"><span></span><span></span><span></span></div>`}
    </div>
    ${visible.length ? html`<${CopyChat} threadRef=${threadRef} toast=${toast} title=${() => 'Casa OS chat · ' + (S.activeHouse === 'all' ? t('All villas') : (houseName || ''))} />` : null}
    <div style="height:8px;"></div>
    ${S.canWrite && html`<div class="composer">
      ${!atBottom && html`<button class="tobottom" aria-label="Newest messages" onClick=${() => { const m = document.querySelector('.main'); if (m) m.scrollTo({ top: m.scrollHeight, behavior: 'smooth' }); }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v15"></path><path d="M6 13l6 6 6-6"></path></svg></button>`}
      ${session && session.changeMode && !busy && html`<div class="strip sand"><span style="font-weight:600;">Type what to change — “make it the 10th to the 17th”, “it was cash”</span><button class="small" style="margin-left:auto;background:none;color:#FBF8F2;border-color:#4A443C;" onClick=${() => setSession(Object.assign({}, session, { changeMode: false }))}>Done</button></div>`}
      
      ${rec && html`<div class="recbar"><span class="recdot"></span><span class="rectime">${fmtClock(recSec)}</span><span class="wave">${[0,1,2,3,4,5,6,7,8,9,10,11].map(i => html`<i key=${i} style=${'animation-delay:' + (i * 0.07) + 's;animation-duration:' + (0.7 + (i % 4) * 0.15) + 's;'}></i>`)}</span><button class="link" style="color:#8A8177;" onClick=${micCancel}>${t('Cancel')}</button><button class="btn" style="min-height:40px;padding:0 14px;border-radius:999px;font-size:15px;" onClick=${micStop}>${t('Stop')}</button></div>`}
      <div class="bar">
        <button class=${'iconbtn' + (rec ? ' rec' : '')} aria-label=${rec ? 'Stop listening' : 'Tap to speak'} onClick=${micTap} disabled=${busy && !rec}><${Mic} /></button>
        <button class="iconbtn" aria-label="Photograph a document" onClick=${() => fileRef.current && fileRef.current.click()} disabled=${busy}><${Camera} /></button>
        <input ref=${fileRef} type="file" accept="image/*,.heic,.heif,application/pdf,.pdf" style="display:none;" onChange=${e => { photo(e.target.files[0]); e.target.value = ''; }} />
        <textarea ref=${taRef} rows="1" value=${input} placeholder=${session && session.proposal && session.proposal.done ? t('Type a change') : session && session.proposal && !session.proposal.done ? t('Type your answer') : t('What happened?')} aria-label="What happened" onInput=${e => setInput(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}></textarea>
        <button class=${'iconbtn send' + (input.trim() && !busy ? ' ready' : '')} aria-label="Send" onClick=${send} disabled=${busy}><${Arrow} /></button>
      </div>
    </div>`}
    ${clash && html`<${ClashSheet} S=${S} clashes=${clash.clashes} arrival=${clash.msg.body.proposal.fields.arrival} departure=${clash.msg.body.proposal.fields.departure}
      onAlongside=${async () => { const m = Object.assign({}, clash.msg, { body: Object.assign({}, clash.msg.body, { allowOverlap: true }) }); setClash(null); confirmCard(m); }}
      onReplace=${async () => { const m = Object.assign({}, clash.msg, { body: Object.assign({}, clash.msg.body, { allowOverlap: true, cancelIds: clash.clashes.map(c => c.id) }) }); setClash(null); confirmCard(m); }}
      onBack=${() => setClash(null)} />`}`;
}

function Photo({ path, local }) {
  const [url, setUrl] = useState(local || null);
  useEffect(() => { if (path) db.signedUrl(path).then(u => u && setUrl(u)); }, [path]);
  if (/\.pdf$/i.test(path || '') || (local && !path && /pdf/i.test(local.type || ''))) return html`<a class="savedchip" href=${url || '#'} target="_blank" rel="noopener">PDF — open</a>`;
  // one size before and after the picture arrives: a photo that grew when it loaded pushed the newest message under the message bar
  return url ? html`<img src=${url} alt="Document" style="width:210px;height:280px;object-fit:contain;background:#F2EEE7;border-radius:12px;border:1px solid #E7E1D7;box-shadow:0 6px 18px rgba(28,26,23,0.08);" />` : html`<div class="bubble" style="width:210px;height:280px;background:#F2EEE7;"></div>`;
}

function Card({ S, m, busy, canAct, onConfirm, onChange, onDiscard, onField, newStay, newOpts, onTwin }) {
  const p = m.body.proposal; const rows = fieldRows(S, p, !!m.body.photoMsgId, newStay, newOpts, m.body.newStay);
  const [editing, setEditing] = useState(null);
  const flagged = !p.done || (p.unresolved || []).length > 0 || (p.confidence != null && p.confidence < 0.75);
  const cancelling = p.kind === 'update_booking' && (p.fields || {}).status === 'cancelled';
  return html`<div class="aicard">
    <div style="display:flex;justify-content:space-between;gap:8px;"><span class="eyebrow" style="margin:0;font-size:12px;">${t(cancelling ? 'Cancel a booking' : TITLES[p.kind] || 'Record')}</span>${flagged ? html`<span class="warn" style="font-size:12px;">Will be flagged for review</span>` : null}</div>
    ${p.summary_edited ? null : html`<p style="margin:8px 0 12px;font-size:17px;font-weight:700;line-height:1.35;">${p.summary}</p>`}
    ${rows.map(r => html`<div key=${r.key}>
      <div class="fld" onClick=${() => canAct && r.type !== 'readonly' && setEditing(editing === r.key ? null : r.key)}><span class="k">${r.label}</span><span class=${'v' + (r.source === 'inferred' || r.source === 'remembered' ? ' inf' : '') + (/^Not set$/.test(r.val) ? ' miss' : '')}>${r.val}</span></div>
      ${r.source === 'inferred' || r.source === 'remembered' ? html`<div class="src">${r.source === 'remembered' ? 'remembered' : 'worked out'}</div>` : null}
      ${editing === r.key && r.type === 'choice' && html`<div class="chips" style="margin:6px 0 8px;">${r.choices.map(c => html`<button key=${String(c.value)} class="chip" style="min-height:38px;" onClick=${() => { onField(r.key, c.value); setEditing(null); }}>${c.label}</button>`)}</div>`}
      ${editing === r.key && r.type !== 'choice' && html`<input class="input" style="margin:6px 0 8px;border-color:#1C1A17;" type=${r.type === 'date' ? 'date' : 'text'} inputmode=${r.type === 'money' || r.type === 'number' ? 'decimal' : 'text'} autoFocus value=${r.type === 'date' ? (p.fields[r.key] || '') : ''} placeholder=${r.type === 'money' ? '1.234,56' : ''} onKeyDown=${e => { if (e.key === 'Enter') e.target.blur(); }} onBlur=${e => { const raw = e.target.value.trim(); if (raw === '') { setEditing(null); return; } let val = raw; if (r.type === 'money') { const c = parseMoney(raw); val = c == null ? null : c / 100; } if (r.type === 'number') val = parseFloat(raw.replace(',', '.')); onField(r.key, val); setEditing(null); }} />`}
    </div>`)}
    ${(p.unresolved || []).length ? html`<div class="unres">${p.unresolved.map(u => html`<div>${u}</div>`)}</div>` : null}
    ${canAct && m.body.twinAsk ? html`<p style="margin:12px 0 0;font-size:15px;font-weight:700;color:#3A342D;">${t('An earlier photo has the same line, already saved: {x}. Nothing was written yet.').replace('{x}', m.body.twinAsk.x || '')} ${t('Is this the same page as the earlier photo, or other transfers?')}</p>
    <div class="form" style="gap:8px;margin-top:14px;">
      <button class="btn soft" style="min-height:50px;" disabled=${busy} onClick=${() => onTwin && onTwin('same')}>${t('Same page')}</button>
      <button class="btn soft" style="min-height:50px;" disabled=${busy} onClick=${() => onTwin && onTwin('other')}>${t('Other transfers')}</button>
      <button class="link" disabled=${busy} onClick=${onDiscard}>${t('Discard')}</button>
    </div>` : canAct && html`<p class="cardhint" style="margin:12px 0 0;font-size:15px;font-weight:700;color:#3A342D;">${t('Read it over. Tap a line to change it, or just type what to change below.')}</p>
    <div class="form" style="gap:8px;margin-top:14px;">
      <button class="btn primary" disabled=${busy} onClick=${async () => { const r = await onConfirm(); if (r === 'pick_stay') setEditing('booking_id'); }}>${t(cancelling ? 'Cancel the booking' : SAVE[p.kind] || 'Confirm')}</button>
      <button class="btn soft" style="min-height:50px;" disabled=${busy} onClick=${onDiscard}>${t('Discard')}</button>
    </div>`}
  </div>`;
}
