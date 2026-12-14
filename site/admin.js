// Casa OS — the Admin page (migration 061). Settings shows it only to people on app_admins, and the database refuses
// everyone else whatever this file does: admin_overview and every admin_* function check casa_is_admin() first.
// What it shows: what the assistant cost this month and last month, every account with its spend, monthly limit and
// failed messages, and the invited addresses. What it may change: invitations (add, remove, workspaces allowed) and an
// account's monthly limit. It never opens anyone's records.
// In English only: James is the one admin (13 December 2026).
import { html } from './h.js?vows9zqwl0';
import { useState, useEffect, useRef } from 'preact/hooks';
import { fmtDay, dayOf, parseMoney } from './lib.js?vows9zqwl0';
import { Sheet, Confirm, Field } from './ui.js?vows9zqwl0';
import * as db from './db.js?vows9zqwl0';

// Spend is kept in millionths of a dollar (ai_usage.cost_microusd); limits in US cents. Spend is rounded UP to the cent,
// as Settings, Assistant usage and the limit itself count it, so "$20.00 of $20.00" means the limit is reached.
export const usd = micro => '$' + (Math.ceil(Number(micro || 0) / 10000) / 100).toFixed(2);
export const usdCents = c => '$' + (Number(c || 0) / 100).toFixed(2);
const KIND = { chat: 'Chat', photo: 'Photos of documents', summary: 'Chat summaries', transcribe: 'Voice (Google)', legacy: 'Old assistant' };
const plural = (n, one, many) => n + ' ' + (Number(n) === 1 ? one : many);
const day = ts => ts ? fmtDay(dayOf(ts)) : null;
// The places that know what is left on each account. Neither lets an app read the balance.
export const BILLING = [['Claude credit left (Anthropic)', 'https://console.anthropic.com/settings/billing'], ['Voice spend (Google AI Studio)', 'https://aistudio.google.com/usage']];

export function adminError(e) {
  const m = String(e && e.message || e);
  if (/Only an admin of Casa OS/i.test(m)) return 'Only an admin of Casa OS can see this page.';
  if (/invites_email_plain/i.test(m)) return 'That does not look like an email address. Type it like name@gmail.com.';
  if (/between 0 and 20|between \$0 and \$1000|no such workspace/i.test(m)) return m;
  return db.plainError(e);
}

export function AdminPage({ onClose, toast }) {
  const [o, setO] = useState(null);
  const [err, setErr] = useState(null);
  const [inv, setInv] = useState({ email: '', note: '' });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false), alive = useRef(true);   // a second tap before the screen has redrawn sees busyRef
  const [capFor, setCapFor] = useState(null);         // { id, name, value } while the limit sheet is open
  const [dropInv, setDropInv] = useState(null);       // the invitation "Remove" was tapped for: asked first
  const load = () => db.rpc('admin_overview').then(r => { if (alive.current) { setO(r); setErr(null); } }).catch(e => { if (alive.current) setErr(adminError(e)); });
  useEffect(() => { load(); return () => { alive.current = false; }; }, []);
  // One change at a time. The toast says it worked only after the database answered, and the buttons stay off until the
  // page shows the new figures: a second quick tap on + used to send the same number again from the old screen.
  const act = async (fn, args, done) => {
    if (busyRef.current) { toast('One moment: the last change is still being saved.'); return false; }
    busyRef.current = true; setBusy(true);
    try { await db.rpc(fn, args); }
    catch (e) { busyRef.current = false; if (alive.current) setBusy(false); toast(adminError(e)); return false; }
    toast(done);
    await load();
    busyRef.current = false; if (alive.current) setBusy(false);
    return true;
  };
  const saveCap = async () => {
    const cents = parseMoney(capFor.value);
    if (cents === null || cents < 0 || cents > 100000) { toast('Type a limit between $0 and $1000, for example 20.'); return; }
    if (await act('admin_set_cap', { p_workspace: capFor.id, p_cap_cents: cents }, 'Monthly limit saved: ' + usdCents(cents))) setCapFor(null);
  };
  const invite = async () => {
    const email = inv.email.trim();
    if (!/@/.test(email)) { toast('Type the Google address to invite.'); return; }
    if (await act('admin_set_invite', { p_email: email, p_note: inv.note.trim() || null, p_max: null }, 'Invited: ' + email.toLowerCase().replace(/\s+/g, ''))) setInv({ email: '', note: '' });
  };

  const s = (o && o.spend) || {};
  const kinds = Object.entries(s.by_kind || {}).filter(([, v]) => Number(v) > 0).sort((a, b) => Number(b[1]) - Number(a[1]));
  return html`<div class="full admin" key="admin"><div class="inner">
    <div class="titlebar"><h2 class="title">Admin</h2><button class="small" style="min-height:44px;padding:10px 16px;" onClick=${onClose}>Back</button></div>
    <p class="muted" style="margin:0 0 4px;">Only admins see this page. It shows no one's bookings or expenses.</p>
    ${err && html`<p class="bad" style="margin:0;">${err}</p><button class="btn soft" onClick=${() => { setErr(null); load(); }}>Try again</button>`}
    ${!o && !err && html`<p class="muted" style="margin:0;">…</p>`}
    ${o && html`
    <section class="card"><h3 class="eyebrow">Assistant spend</h3>
      <div class="kpi" style="padding:8px 0;"><span class="muted">This month, all accounts</span><span class="big" style="font-size:28px;">${usd(s.month_microusd)}</span></div>
      <div class="kpi" style="padding:8px 0;"><span class="muted">Last month</span><span style="font-weight:700;">${usd(s.last_month_microusd)}</span></div>
      ${kinds.map(([k, v]) => html`<div class="kpi" key=${k} style="padding:6px 0;"><span class="muted">${KIND[k] || k}</span><span style="font-weight:700;">${usd(v)}</span></div>`)}
      <p class="muted" style="margin:8px 0 0;">${plural(s.calls || 0, 'call', 'calls')} to the models this month. Worked out from what each call read and wrote.</p>
      <p class="muted" style="margin:12px 0 0;">Anthropic and Google do not let an app read the credit you have left. Check it on their sites:</p>
      ${BILLING.map(([label, href]) => html`<a class="ext" key=${href} href=${href} target="_blank" rel="noopener">${label} ↗</a>`)}
    </section>

    <section class="card"><h3 class="eyebrow">Accounts · ${(o.accounts || []).length}</h3>
      <p class="muted" style="margin:0 0 4px;">Biggest spender first. At its monthly limit an account's assistant stops until next month; forms keep working.</p>
      ${(o.accounts || []).map(a => {
        const cap = Number(a.cap_cents || 0), share = cap ? Math.min(100, Math.round(Number(a.spent_microusd || 0) / (cap * 100))) : 100;
        return html`<div class="row acct" key=${a.id}><div class="grow">
          <div class="t">${a.name}</div>
          <div class="m">${a.owner_email || 'no owner'} · ${plural(a.villas || 0, 'villa', 'villas')} · ${plural(a.people || 0, 'person', 'people')}</div>
          <div class="meter"><i class=${share >= 90 ? 'hot' : ''} style=${'width:' + share + '%;'}></i></div>
          <div class="m">${usd(a.spent_microusd)} of ${usdCents(cap)} this month · ${plural(a.messages || 0, 'message', 'messages')}${a.failed ? html` · <span class="bad">${a.failed} failed</span>` : ''}${a.new_assistant === false ? ' · old assistant' : ''}</div>
          <div class="m">${day(a.last_active) ? 'Last used ' + day(a.last_active) : 'Not used yet'}${day(a.created_at) ? ' · since ' + day(a.created_at) : ''}</div>
        </div><button class="small" onClick=${() => setCapFor({ id: a.id, name: a.name, value: String(cap / 100) })}>Limit</button></div>`;
      })}
    </section>

    <section class="card"><h3 class="eyebrow">Who can set up an account</h3>
      <p class="muted" style="margin:0 0 10px;">An invited Google address can set up its own workspace. Someone added to a workspace in Settings, Access needs no invitation.</p>
      <div class="form" style="gap:8px;">
        <input class="input" type="email" autocapitalize="off" autocomplete="off" placeholder="name@gmail.com" value=${inv.email} onInput=${e => setInv(Object.assign({}, inv, { email: e.target.value }))} />
        <input class="input" placeholder="Note for yourself (optional)" value=${inv.note} onInput=${e => setInv(Object.assign({}, inv, { note: e.target.value }))} />
        <button class="btn" disabled=${busy || !/@/.test(inv.email)} onClick=${invite}>Invite</button>
      </div>
      ${!(o.invites || []).length ? html`<p class="muted" style="margin:12px 0 0;">Nobody invited yet.</p>` : null}
      ${(o.invites || []).map(i => html`<div class="row invite" key=${i.email}><div class="grow">
          <div class="t">${i.email}</div>
          ${i.note ? html`<div class="m">${i.note}</div>` : null}
          <div class="m">${Number(i.workspaces) ? i.workspaces + ' of ' + i.max_workspaces + ' workspaces set up' : 'Not set up yet'}${day(i.created_at) ? ' · invited ' + day(i.created_at) : ''}</div>
          <div class="allow"><span class="m">Workspaces allowed</span>
            <button class="small" aria-label="One fewer" disabled=${busy || i.max_workspaces <= 0} onClick=${() => act('admin_set_invite', { p_email: i.email, p_note: null, p_max: i.max_workspaces - 1 }, i.email + ': ' + plural(i.max_workspaces - 1, 'workspace', 'workspaces') + ' allowed')}>−</button>
            <b>${i.max_workspaces}</b>
            <button class="small" aria-label="One more" disabled=${busy || i.max_workspaces >= 20} onClick=${() => act('admin_set_invite', { p_email: i.email, p_note: null, p_max: i.max_workspaces + 1 }, i.email + ': ' + plural(i.max_workspaces + 1, 'workspace', 'workspaces') + ' allowed')}>+</button>
          </div>
        </div><button class="link" onClick=${() => setDropInv(i)}>Remove</button></div>`)}
    </section>

    <section class="card"><h3 class="eyebrow">Admins</h3>
      ${(o.admins || []).map(e => html`<div class="row" key=${e}><div class="grow"><div class="t">${e}</div></div></div>`)}
      <p class="muted" style="margin:8px 0 0;">Admins are added or removed in the Supabase SQL editor only.</p>
    </section>`}

    ${capFor && html`<${Sheet} title=${'Monthly limit · ' + capFor.name} onClose=${() => setCapFor(null)}>
      <div class="form" style="gap:12px;">
        <${Field} label="US dollars a month"><input class="input" inputmode="decimal" value=${capFor.value} onInput=${e => setCapFor(Object.assign({}, capFor, { value: e.target.value }))} /><//>
        <p class="muted" style="margin:0;">At the limit this account's assistant stops until next month. 0 stops it now. Up to $1000.</p>
        <button class="btn primary" disabled=${busy} onClick=${saveCap}>Save limit</button>
      </div>
    <//>`}
    ${dropInv && html`<${Confirm} title="Remove this invitation?" danger confirmLabel="Yes, remove it" cancelLabel="Keep it" onClose=${() => setDropInv(null)}
      lines=${[dropInv.email, 'They can no longer set up a workspace of their own. A workspace they already set up stays theirs, with everything in it.']}
      onConfirm=${async () => { const e = dropInv.email; if (await act('admin_remove_invite', { p_email: e }, 'Invitation removed: ' + e)) setDropInv(null); }} />`}
  </div></div>`;
}
