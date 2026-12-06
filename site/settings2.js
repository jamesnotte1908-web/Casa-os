// Casa OS — Settings for what the new assistant knows and costs: Contacts, Notes and standing rules, Assistant usage.
// These are the same tables the assistant reads (contacts, notes) and the usage log the Worker writes (ai_usage),
// so what the owner sees here is exactly what the assistant works with. Shown once the migrations have run.
import { html } from './h.js?vtqwz8vl2j';
import { useState, useEffect } from 'preact/hooks';
import { Sheet, Chips, Field } from './ui.js?vtqwz8vl2j';
import * as db from './db.js?vtqwz8vl2j';
import { t } from './i18n.js?vtqwz8vl2j';
import { openVillas } from './villas.js?vtqwz8vl2j';

const KINDS = [['staff', 'Staff'], ['vendor', 'Supplier'], ['guest', 'Guest'], ['owner', 'Owner'], ['other', 'Other']];
const kindLabel = k => k === 'agency' ? 'Agency' : (KINDS.find(x => x[0] === k) || ['', 'Other'])[1];

function useRows(table, wsId, order) {
  const [rows, setRows] = useState(null); const [err, setErr] = useState(null);
  const load = () => db.list(table, wsId, order).then(r => { setRows(r); setErr(null); }).catch(e => setErr(db.plainError(e)));
  useEffect(() => { load(); }, [table, wsId]);
  return [rows, err, load];
}

export function ContactsSettings({ S, toast }) {
  const [rows, err, load] = useRows('contacts', S.ws.id, 'name');
  const [edit, setEdit] = useState(null); // a contact row, or {} for a new one
  return html`<section class="card"><h3 class="eyebrow">${t('Contacts')}</h3>
    <p class="muted" style="margin:0 0 10px;">${t('The people and companies the assistant can find, message and give jobs to. You can also just tell it in the chat.')}</p>
    ${err && html`<p class="bad" style="margin:0 0 8px;">${err}</p>`}
    ${rows === null && !err ? html`<p class="muted" style="margin:0;">…</p>` : null}
    ${rows && !rows.length ? html`<p class="muted" style="margin:0;">${t('Nobody yet.')}</p>` : null}
    ${(rows || []).map(c => html`<div class="row" key=${c.id}><div class="grow"><div class="t">${c.name}</div>
      <div class="m">${t(kindLabel(c.kind))}${c.role ? ' · ' + c.role : ''}</div>
      <div class="m" style="color:#6E665C;">${[c.phone, c.email].filter(Boolean).join(' · ') || t('No phone or email yet')}</div></div>
      ${S.canWrite && html`<button class="small" onClick=${() => setEdit(c)}>${t('Edit')}</button>`}</div>`)}
    ${S.canWrite && html`<button class="btn soft" style="margin-top:12px;width:100%;" onClick=${() => setEdit({})}>${t('Add a contact')}</button>`}
    ${edit && html`<${ContactForm} S=${S} contact=${edit} toast=${toast} onClose=${changed => { setEdit(null); if (changed) load(); }} />`}
  </section>`;
}

function ContactForm({ S, contact, onClose, toast }) {
  const isNew = !contact.id; const isAgency = contact.kind === 'agency';
  const [v, setV] = useState({ name: contact.name || '', kind: contact.kind || 'staff', role: contact.role || '', phone: contact.phone || '', email: contact.email || '', notes: contact.notes || '' });
  const [busy, setBusy] = useState(false);
  const set = (k, x) => setV(o => Object.assign({}, o, { [k]: x }));
  const clean = x => { const s = String(x || '').trim(); return s === '' ? null : s; };
  async function save() {
    if (!v.name.trim()) { toast(t('A contact needs a name.')); return; }
    if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) { toast(t('That email address does not look right.')); return; }
    setBusy(true);
    const row = { role: clean(v.role), phone: clean(v.phone), email: clean(v.email), notes: clean(v.notes) };
    if (!isAgency) { row.name = v.name.trim(); row.kind = v.kind; } // an agency's name and commission are edited under Agencies
    try {
      if (isNew) await db.insert('contacts', Object.assign({ workspace_id: S.ws.id }, row));
      else await db.update('contacts', contact.id, Object.assign({ updated_at: new Date().toISOString() }, row));
      toast(t('Saved')); onClose(true);
    } catch (e) { toast(db.plainError(e)); setBusy(false); }
  }
  async function remove() {
    setBusy(true);
    try { await db.softDelete('contacts', contact.id); toast(t('Removed')); onClose(true); } catch (e) { toast(db.plainError(e)); setBusy(false); }
  }
  return html`<${Sheet} title=${isNew ? t('Add a contact') : contact.name} onClose=${() => onClose(false)}>
    <div class="form" style="gap:12px;">
      ${isAgency ? html`<p class="muted" style="margin:0;">${t('An agency. Its name and commission are changed under Agencies.')}</p>` : html`
        <${Field} label=${t('Name')}><input class="input" value=${v.name} onInput=${e => set('name', e.target.value)} placeholder="Bob" /><//>
        <${Field} label=${t('Who is it')}><${Chips} options=${KINDS.map(([value, label]) => ({ value, label: t(label) }))} value=${v.kind} onChange=${k => set('kind', k)} /><//>`}
      <${Field} label=${t('What they do')}><input class="input" value=${v.role} onInput=${e => set('role', e.target.value)} placeholder=${t('gardener, cleaner, plumber')} /><//>
      <${Field} label=${t('Phone / WhatsApp')}><input class="input" type="tel" value=${v.phone} onInput=${e => set('phone', e.target.value)} placeholder="+34 600 000 000" /><//>
      <${Field} label=${t('Email')}><input class="input" type="email" value=${v.email} onInput=${e => set('email', e.target.value)} placeholder="name@example.com" /><//>
      <${Field} label=${t('Notes')}><input class="input" value=${v.notes} onInput=${e => set('notes', e.target.value)} /><//>
      <button class="btn primary" disabled=${busy} onClick=${save}>${t('Save')}</button>
      ${!isNew && !isAgency ? html`<button class="btn soft" style="color:#8A3A3A;" disabled=${busy} onClick=${remove}>${t('Remove this contact')}</button>` : null}
    </div>
  <//>`;
}

export function NotesSettings({ S, toast }) {
  const [rows, err, load] = useRows('notes', S.ws.id, 'created_at');
  const [v, setV] = useState({ body: '', kind: 'rule', house_id: '' });
  const [busy, setBusy] = useState(false);
  const villa = id => { const h = S.houses.find(x => x.id === id); return h ? h.name : t('All villas'); };
  async function add() {
    if (!v.body.trim()) return;
    setBusy(true);
    try { await db.insert('notes', { workspace_id: S.ws.id, house_id: v.house_id || null, kind: v.kind, body: v.body.trim(), created_by: S.user.id }); setV({ body: '', kind: v.kind, house_id: v.house_id }); toast(t('Saved')); load(); }
    catch (e) { toast(db.plainError(e)); }
    setBusy(false);
  }
  const remove = async n => { try { await db.softDelete('notes', n.id); toast(t('Removed')); load(); } catch (e) { toast(db.plainError(e)); } };
  const list = kind => (rows || []).filter(n => n.kind === kind);
  const part = (title, hint, kind) => html`<h3 class="eyebrow" style="margin-top:${kind === 'rule' ? 0 : 18}px;">${title}</h3><p class="muted" style="margin:0 0 8px;">${hint}</p>
    ${rows && !list(kind).length ? html`<p class="muted" style="margin:0;">${t('None yet.')}</p>` : null}
    ${list(kind).map(n => html`<div class="row" key=${n.id}><div class="grow"><div class="t" style="font-weight:600;white-space:pre-wrap;">${n.body}</div><div class="m">${villa(n.house_id)}</div></div>${S.canWrite && html`<button class="link" onClick=${() => remove(n)}>${t('Remove')}</button>`}</div>`)}`;
  return html`<section class="card">
    ${err && html`<p class="bad" style="margin:0 0 8px;">${err}</p>`}
    ${part(t('Standing rules'), t('What the assistant always follows, in every chat. Only what you confirmed is here.'), 'rule')}
    ${part(t('Notes'), t('Things worth knowing about a villa. The assistant can look these up.'), 'note')}
    ${S.canWrite && html`<div class="form" style="gap:8px;margin-top:16px;">
      <textarea class="input" rows="2" value=${v.body} onInput=${e => setV(Object.assign({}, v, { body: e.target.value }))} placeholder=${t('Cleaning invoices always go to Villa Sol')}></textarea>
      <${Chips} options=${[{ value: 'rule', label: t('Standing rule') }, { value: 'note', label: t('Note') }]} value=${v.kind} onChange=${k => setV(Object.assign({}, v, { kind: k }))} />
      <select class="input" aria-label="Villa" value=${v.house_id} onChange=${e => setV(Object.assign({}, v, { house_id: e.target.value }))}><option value="">${t('All villas')}</option>${openVillas(S.houses).map(h => html`<option value=${h.id}>${h.name}</option>`)}</select>
      <button class="btn" disabled=${busy || !v.body.trim()} onClick=${add}>${t('Add')}</button>
    </div>`}
  </section>`;
}

// What the assistant has cost, from the log the Worker writes for every model call. Dollars, because that is how it is billed.
const usd = cents => '$' + (Number(cents || 0) / 100).toFixed(2);
export function UsageSettings({ S }) {
  const [u, setU] = useState(null); const [err, setErr] = useState(null);
  useEffect(() => { db.rpc('assistant_usage_summary', { p_workspace: S.ws.id }).then(setU).catch(e => setErr(db.plainError(e))); }, [S.ws.id]);
  if (err) return html`<section class="card"><h3 class="eyebrow">${t('Assistant usage')}</h3><p class="bad" style="margin:0;">${err}</p></section>`;
  if (!u) return html`<section class="card"><h3 class="eyebrow">${t('Assistant usage')}</h3><p class="muted" style="margin:0;">…</p></section>`;
  const now = (u.months || []).find(m => m.month === u.this_month) || { calls: 0, cost_cents: 0 };
  const cap = Number(u.cap_cents || 0); const share = cap ? Math.min(100, Math.round(100 * now.cost_cents / cap)) : 0;
  return html`<section class="card"><h3 class="eyebrow">${t('Assistant usage')}</h3>
    <div class="kpi" style="padding:8px 0;"><span class="muted">${t('This month')}</span><span class="big" style="font-size:28px;">${usd(now.cost_cents)}</span></div>
    <div class="bar" style="background:#ECE7DE;border-radius:6px;overflow:hidden;"><div style=${'height:8px;border-radius:6px;background:' + (share >= 90 ? '#A05A5A' : '#2F6B4A') + ';width:' + share + '%;'}></div></div>
    <p class="muted" style="margin:8px 0 0;">${usd(now.cost_cents)} ${t('of the monthly limit of')} ${usd(cap)} · ${now.calls} ${t('calls to the model')}</p>
    <p class="muted" style="margin:6px 0 0;">${t('At the limit the assistant stops until next month. Forms keep working.')}</p>
    ${(u.months || []).filter(m => m.month !== u.this_month).length ? html`<h3 class="eyebrow" style="margin-top:16px;">${t('Earlier months')}</h3>${u.months.filter(m => m.month !== u.this_month).map(m => html`<div class="kpi" key=${m.month} style="padding:6px 0;"><span class="muted">${m.month}</span><span style="font-weight:700;">${usd(m.cost_cents)} · ${m.calls}</span></div>`)}` : null}
  </section>`;
}
