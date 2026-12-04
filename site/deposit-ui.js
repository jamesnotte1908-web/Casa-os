// Security deposits on screen: the section of a stay (arrived, given back, kept), the card in Accounts ("what am I
// holding?") and the lines on Today (a deposit that has not arrived, a deposit to give back).
// What a deposit IS and every figure comes from site/deposits.js; nothing is worked out here. The fields come with
// migration 007: until it has run, depositsOn() is false and none of this is shown.
// A security deposit is never rent: it is in no income, received, owed or net figure.
import { html } from './h.js?vi38wixqar';
import { useState, useRef } from 'preact/hooks';
import { fmt, fmtDay, parseMoney, today, diff } from './lib.js?vi38wixqar';
import { Chips, DateField, Field } from './ui.js?vi38wixqar';
import * as db from './db.js?vi38wixqar';
import { t } from './i18n.js?vi38wixqar';
import { depositsOn, depositOf, depositReceived, depositSettled, depositNotSettled, depositNotReceived, depositsSummary, depositMessage } from './deposits.js?vi38wixqar';

const METHODS = [['transfer', 'Transfer'], ['cash', 'Cash'], ['card', 'Card'], ['card_hold', 'Hold on a card']];
const methodName = m => { const x = METHODS.find(y => y[0] === m); return x ? t(x[1]) : ''; };
const days = n => n === 1 ? t('1 day') : t('{n} days').replace('{n}', n);
const Line = ({ k, v, strong, soft }) => html`<div class="kpi" style="padding:6px 0;"><span class="muted" style="min-width:0;">${k}</span><span class="amt" style=${(strong ? 'font-size:19px;font-weight:800;' : '') + (soft ? 'color:#5F5850;' : '')}>${v}</span></div>`;
const TAG = { due: ['#FBF4E7', '#7A5C1E', 'Not received yet'], held: ['#DCEBDD', '#2E4F3E', 'You are holding it'], returned: ['#F2EEE7', '#3A342D', 'Given back'], kept_part: ['#F2EEE7', '#3A342D', 'Given back in part'], kept_all: ['#F2EEE7', '#3A342D', 'Kept'] };

// The section on a stay's sheet.
export function DepositSection({ S, b, toast }) {
  const T = today();
  const [mode, setMode] = useState(null);                       // null · 'in' (it arrived) · 'out' (give it back) · 'undo'
  const [v, setV] = useState({});
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);                                   // two taps in the same instant: the state above is not set yet for the second
  if (!depositsOn(S.bookings)) return null;
  const d = depositOf(b);
  if (d.state === 'none' && (b.friend || !S.canWrite)) return null;   // friends and family: only when there is one
  const set = (k, x) => setV(o => Object.assign({}, o, { [k]: x }));
  const start = m => { setMode(m); setV(m === 'in' ? { on: T, amount: d.agreed ? String(d.agreed / 100) : '', method: 'transfer' } : { on: T, kept: '', note: '' }); };
  // One write at a time; the app says it is saved only after the database took it.
  async function write(res, said) {
    if (lock.current) return;
    if (res.error) { toast(depositMessage(res, t)); return; }   // the same refusals as the chat, with what is recorded
    lock.current = true; setBusy(true);
    try { await db.update('bookings', b.id, res.patch); toast(said); setMode(null); } catch (e) { toast(db.plainError(e)); }
    lock.current = false; setBusy(false);
  }
  const amountIn = v.amount && String(v.amount).trim() ? parseMoney(v.amount) : null;
  const keptIn = v.kept && String(v.kept).trim() ? parseMoney(v.kept) : 0;
  const saveIn = () => { if (v.amount && String(v.amount).trim() && !(amountIn > 0)) { toast(t('Type the amount as a plain number, like 25000')); return; } write(depositReceived(b, { on: v.on, cents: amountIn, method: v.method, today: T }), t('Security deposit marked as received')); };
  const saveOut = () => { if (v.kept && String(v.kept).trim() && (keptIn === null || keptIn < 0)) { toast(t('Type the amount as a plain number, like 25000')); return; } write(depositSettled(b, { on: v.on, keptCents: keptIn || 0, note: v.note, today: T }), keptIn > 0 ? t('Security deposit settled') : t('Security deposit given back')); };
  const tag = TAG[d.state];
  return html`<section class="card deposit" style="padding:14px 16px;">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;"><h3 class="eyebrow" style="margin:0;">${t('Security deposit')}</h3>${tag ? html`<span class="deptag" style=${'white-space:nowrap;font-size:12px;font-weight:800;padding:3px 8px;border-radius:6px;background:' + tag[0] + ';color:' + tag[1]}>${t(tag[2])}</span>` : null}</div>
    ${d.state === 'none' ? html`<p class="muted" style="margin:0 0 4px;">${t('None agreed for this stay.')}</p>` : null}
    ${d.agreed ? html`<${Line} k=${t('Agreed')} v=${fmt(d.agreed)} soft=${d.state !== 'due'} />` : null}
    ${d.receivedOn ? html`<${Line} k=${t('Received') + ' ' + fmtDay(d.receivedOn) + (d.method ? ' · ' + methodName(d.method) : '')} v=${fmt(d.got)} strong=${d.state === 'held'} />` : null}
    ${d.settledOn ? html`<${Line} k=${t('Given back') + ' ' + fmtDay(d.settledOn)} v=${fmt(d.back)} />` : null}
    ${d.kept > 0 ? html`<${Line} k=${t('Kept') + (d.note ? ': ' + d.note : '')} v=${fmt(d.kept)} strong />` : null}
    ${d.state === 'held' && b.departure < T ? html`<p class="warn" style="margin:8px 0 0;font-size:14px;">${t('The guests left {n} ago. Give it back, or say what you keep.').replace('{n}', days(diff(b.departure, T)))}</p>` : null}
    ${d.state === 'due' && b.arrival <= T && b.departure >= T ? html`<p class="warn" style="margin:8px 0 0;font-size:14px;">${t('The guests are in the villa and the deposit has not arrived.')}</p>` : null}
    ${S.canWrite && !mode ? html`<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
      ${d.state === 'none' || d.state === 'due' ? html`<button class="small" onClick=${() => start('in')}>${d.state === 'none' ? t('A deposit arrived') : t('It has arrived')}</button>` : null}
      ${d.state === 'held' ? html`<button class="small" onClick=${() => start('out')}>${t('Give it back')}</button><button class="link" style="font-size:14px;" onClick=${() => setMode('undo')}>${t('It did not arrive after all')}</button>` : null}
      ${d.settledOn ? html`<button class="link" style="font-size:14px;" onClick=${() => setMode('undo')}>${t('This is not right, change it')}</button>` : null}
    </div>` : null}
    ${mode === 'in' ? html`<div class="form" style="gap:10px;margin-top:10px;border-top:1px solid #F0EBE2;padding-top:10px;">
      <div class="pair">
        <${Field} label=${t('Day it arrived')}><${DateField} past value=${v.on} onChange=${x => set('on', x)} /><//>
        <${Field} label=${t('Amount')}><input class="input" inputmode="decimal" value=${v.amount} onInput=${e => set('amount', e.target.value)} placeholder=${d.agreed ? String(d.agreed / 100) : '25000'} /><//>
      </div>
      <${Field} label=${t('How')}><${Chips} options=${METHODS.map(([value, label]) => ({ value, label: t(label) }))} value=${v.method} onChange=${x => set('method', x)} /><//>
      ${v.method === 'card_hold' ? html`<p class="muted" style="margin:-4px 0 0;">${t('A hold blocks the amount on the guest\'s card. No money has moved.')}</p>` : null}
      <div style="display:flex;gap:8px;"><button class="btn soft" style="flex:0 0 auto;" onClick=${() => setMode(null)}>${t('Cancel')}</button><button class="btn primary" style="flex:1;" disabled=${busy} onClick=${saveIn}>${busy ? t('Saving…') : t('Save: it has arrived')}</button></div>
    </div>` : null}
    ${mode === 'out' ? html`<div class="form" style="gap:10px;margin-top:10px;border-top:1px solid #F0EBE2;padding-top:10px;">
      <div class="pair">
        <${Field} label=${t('Day you gave it back')}><${DateField} past value=${v.on} onChange=${x => set('on', x)} /><//>
        <${Field} label=${t('You keep')}><input class="input" inputmode="decimal" value=${v.kept} onInput=${e => set('kept', e.target.value)} placeholder="0" /><//>
      </div>
      ${keptIn > 0 ? html`<${Field} label=${t('Why you keep it')}><input class="input" value=${v.note} onInput=${e => set('note', e.target.value)} placeholder=${t('Broken glass table')} /><//>` : null}
      <p class="muted" style="margin:-4px 0 0;">${keptIn > d.got ? t('You cannot keep more than the deposit that arrived.') : fmt(d.got - (keptIn || 0)) + ' ' + t('goes back to the guest') + (keptIn > 0 ? ' · ' + t('you keep') + ' ' + fmt(keptIn) : '')}</p>
      <div style="display:flex;gap:8px;"><button class="btn soft" style="flex:0 0 auto;" onClick=${() => setMode(null)}>${t('Cancel')}</button><button class="btn primary" style="flex:1;" disabled=${busy} onClick=${saveOut}>${busy ? t('Saving…') : t('Save: it is settled')}</button></div>
    </div>` : null}
    ${mode === 'undo' ? html`<div style="margin-top:10px;border-top:1px solid #F0EBE2;padding-top:10px;">
      <p style="margin:0 0 10px;font-size:15px;">${d.settledOn ? t('Take back "given back"? The deposit will show as held again.') : t('Take back "received"? The deposit will show as not received.')}</p>
      <div style="display:flex;gap:8px;"><button class="btn soft" style="flex:1;" onClick=${() => setMode(null)}>${t('No, leave it')}</button><button class="btn soft" style="flex:1;color:#8A3A3A;border-color:#E3C3C3;" disabled=${busy} onClick=${() => write({ patch: d.settledOn ? depositNotSettled() : depositNotReceived() }, t('Changed back'))}>${t('Yes, take it back')}</button></div>
    </div>` : null}
  </section>`;
}

const inScope = (S, b) => S.activeHouse === 'all' || b.house_id === S.activeHouse;
const villa = (S, b) => { const h = S.houses.find(x => x.id === b.house_id); return h ? h.short_name || h.name : ''; };
const Row = ({ S, x, open, note, amount, warn }) => html`<div class="row deprow" style="padding:9px 0;cursor:pointer;" onClick=${() => open({ kind: 'booking', id: x.b.id })}>
  <div class="grow"><div class="t" style="font-size:16px;">${x.b.guest_name}</div><div class=${'m' + (warn ? ' warn' : '')} style="font-size:14px;">${villa(S, x.b)} · ${note}</div></div><span class="amt">${fmt(amount)}</span></div>`;

// Accounts: what he is holding, what is still to come, what was kept this year.
export function DepositsCard({ S, open }) {
  const T = today();
  if (!depositsOn(S.bookings)) return null;
  const sum = depositsSummary(S.bookings.filter(b => inScope(S, b)), T, 30);
  const kept = sum.kept(T.slice(0, 4) + '-01-01', T.slice(0, 4) + '-12-31');
  if (!sum.held.length && !sum.toCome.length && !kept) return null;
  return html`<section class="card deposits"><h2 class="eyebrow">${t('Security deposits')}</h2>
    <div class="kpi"><span>${t('You are holding')}</span><span class="big">${fmt(sum.heldCents)}</span></div>
    ${sum.held.map(x => { const off = x.b.status === 'cancelled', left = off || x.b.departure < T; return html`<${Row} key=${x.b.id} S=${S} x=${x} open=${open} amount=${x.d.holding} warn=${left} note=${off ? t('cancelled') + ' · ' + t('to give back') : left ? t('left on') + ' ' + fmtDay(x.b.departure) + ' · ' + t('to give back') : t('held since') + ' ' + fmtDay(x.d.receivedOn)} />`; })}
    ${sum.toCome.length ? html`<div class="kpi" style="margin-top:12px;"><span>${t('Not received yet')}</span><span class="big soft">${fmt(sum.toComeCents)}</span></div>
      ${sum.toCome.map(x => html`<${Row} key=${x.b.id} S=${S} x=${x} open=${open} amount=${x.d.agreed} warn=${x.b.arrival <= T} note=${x.b.arrival <= T ? t('in the villa now') : t('arrives on') + ' ' + fmtDay(x.b.arrival)} />`)}` : null}
    ${kept ? html`<div class="kpi" style="margin-top:12px;border-bottom:none;padding-bottom:0;"><span>${t('Kept for damage this year')}</span><span class="amt">${fmt(kept)}</span></div>` : null}
    <p class="muted" style="margin:12px 0 0;">${t('This money belongs to your guests. It is not in your income or your net.')}</p>
  </section>`;
}

// Today: only what needs doing. A deposit to give back, and a deposit that has not arrived for a stay that starts
// within two weeks (or has started).
export function DepositAlerts({ S, open }) {
  const T = today();
  if (!depositsOn(S.bookings)) return null;
  const sum = depositsSummary(S.bookings.filter(b => inScope(S, b)), T, 14);
  if (!sum.toGive.length && !sum.toCome.length) return null;
  return html`<section class="card depalert" style="background:#FBF4E7;border-color:#E8D9B8;"><h2 class="eyebrow" style="color:#8A6A2A;margin-bottom:6px;">${t('Security deposits')}</h2>
    ${sum.toGive.map(x => html`<p key=${'g' + x.b.id} style="margin:0 0 8px;font-size:16px;color:#4A3F28;cursor:pointer;" onClick=${() => open({ kind: 'booking', id: x.b.id })}><b>${t('Give back')} ${fmt(x.d.holding)}</b> · ${x.b.guest_name}, ${villa(S, x.b)} · ${x.b.status === 'cancelled' ? t('the stay was cancelled') : t('they left {n} ago').replace('{n}', days(diff(x.b.departure, T)))}</p>`)}
    ${sum.toCome.map(x => html`<p key=${'c' + x.b.id} style="margin:0 0 8px;font-size:16px;color:#4A3F28;cursor:pointer;" onClick=${() => open({ kind: 'booking', id: x.b.id })}><b>${fmt(x.d.agreed)} ${t('not received')}</b> · ${x.b.guest_name}, ${villa(S, x.b)} · ${x.b.arrival <= T ? t('in the villa now') : t('they arrive in {n}').replace('{n}', days(diff(T, x.b.arrival)))}</p>`)}
  </section>`;
}
