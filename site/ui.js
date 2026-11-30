// Shared bits: sheets, chips, fields, confirm.
import { html } from './h.js?v917h3z94w';
import { useState, useEffect } from 'preact/hooks';

// A tap beside a sheet closes it, as in any app. One exception: a sheet in which something has been typed or chosen.
// A form half filled in must not vanish by a slip of the thumb; it is closed with its own button.
export const closeOnOutside = onClose => e => {
  if (e.target !== e.currentTarget) return;
  const sheet = e.currentTarget.querySelector('.sheet');
  if (sheet && sheet.dataset && sheet.dataset.typed === '1' && sheet.dataset.instant !== '1') return;
  onClose();
};
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('input', e => { const sheet = e.target && e.target.closest ? e.target.closest('.sheet') : null; if (sheet && sheet.dataset) sheet.dataset.typed = '1'; }, true);
}

// A text box that is as tall as its text, from the moment it is drawn (use as ref and from onInput).
export const fitText = el => { if (el && el.scrollHeight) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } };

// instant: a sheet whose fields save as they change (the stay in Operations). Nothing in it can be lost by closing.
export function Sheet({ title, onClose, children, instant }) {
  return html`<div class="scrim" onClick=${closeOnOutside(onClose)}>
    <div class="sheet" data-instant=${instant ? '1' : null}>
      <div class="sheet-head"><h2>${title}</h2><button class="small" onClick=${onClose}>Close</button></div>
      ${children}
    </div>
  </div>`;
}

export function Chips({ options, value, onChange, scroll }) {
  return html`<div class=${'chips' + (scroll ? ' scroll' : '')}>
    ${options.map(o => html`<button key=${String(o.value)} class=${'chip' + (o.value === value ? ' on' : '')} onClick=${() => onChange(o.value)}>${o.label}</button>`)}
  </div>`;
}

export function Field({ label, children, hint }) {
  return html`<div class="field"><span class="label">${label}</span>${children}${hint ? html`<span class="muted">${hint}</span>` : null}</div>`;
}

export function Confirm({ title, lines, note, confirmLabel, onConfirm, onClose, danger }) {
  return html`<${Sheet} title=${title} onClose=${onClose}>
    ${lines.map(l => html`<p style="margin:0 0 8px;font-size:16px;color:#3A342D;line-height:1.5;">${l}</p>`)}
    ${note ? html`<p class="muted" style="margin:6px 0 16px;">${note}</p>` : null}
    <div class="form" style="gap:8px;">
      <button class=${'btn primary' + (danger ? ' danger fill' : '')} onClick=${onConfirm}>${confirmLabel}</button>
      <button class="btn soft" onClick=${onClose}>Keep it</button>
    </div>
  <//>`;
}

export const KpiRows = ({ rows }) => html`<div style="display:flex;flex-direction:column;gap:10px;">
  ${rows.map(r => html`<div class="kpi"><span class="muted">${r.label}</span><span class=${'big' + (r.soft ? ' soft' : '')} style=${r.style || ''}>${r.value}</span></div>`)}
</div>`;

export function useToast() {
  const [toast, setToast] = useState(null);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t); }, [toast]);
  return [toast, setToast];
}

export const Mic = () => html`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11" rx="3"></rect><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"></path><path d="M12 18v3.2"></path></svg>`;
export const Camera = () => html`<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.8A2.3 2.3 0 0 1 5.8 6.5h1.1a2 2 0 0 0 1.7-1l.5-.8h6l.5.8a2 2 0 0 0 1.7 1h1.1a2.3 2.3 0 0 1 2.3 2.3v8.4a2.3 2.3 0 0 1-2.3 2.3H5.8a2.3 2.3 0 0 1-2.3-2.3z"></path><circle cx="12" cy="13" r="3.3"></circle></svg>`;
export const Arrow = () => html`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V5"></path><path d="M6 11l6-6 6 6"></path></svg>`;

// dd/mm/yyyy text input that stores ISO. Native date pickers show US order on many phones.
export function DateField({ value, onChange, placeholder, style }) {
  const toShow = v => v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.slice(8) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4) : (v || '');
  const [txt, setTxt] = useState(toShow(value));
  useEffect(() => { setTxt(toShow(value)); }, [value]);
  const commit = raw => {
    const m = String(raw).trim().match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?$/);
    if (!m) { if (!raw.trim()) onChange(''); else setTxt(toShow(value)); return; }
    let y = m[3] ? Number(m[3]) : new Date().getFullYear(); if (y < 100) y += 2000;
    const iso = y + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
    if (isNaN(new Date(iso).getTime())) { setTxt(toShow(value)); return; }
    onChange(iso);
  };
  return html`<input class="input" inputmode="numeric" placeholder=${placeholder || 'dd/mm/yyyy'} value=${txt} style=${style || ''} onInput=${e => setTxt(e.target.value)} onBlur=${e => commit(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') e.target.blur(); }} />`;
}

import { Component } from 'preact';
export class Guard extends Component {
  constructor(p) { super(p); this.state = { err: null }; }
  componentDidCatch(err) { console.error('screen error', err); this.setState({ err: String(err && err.message || err) }); }
  render() { return this.state.err ? html`<div class="card" style="margin:16px;"><p style="margin:0 0 8px;font-weight:700;">This screen hit a problem.</p><p class="muted" style="margin:0 0 12px;">${this.state.err}</p><button class="btn" onClick=${() => this.setState({ err: null })}>Try again</button></div>` : this.props.children; }
}
