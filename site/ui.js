// Shared bits: sheets, chips, fields, confirm.
import { html } from './h.js?vtgy9hyuqf';
import { useState, useEffect } from 'preact/hooks';
import { today } from './lib.js?vtgy9hyuqf';
import { t, getLang } from './i18n.js?vtgy9hyuqf';
import { mailLinks } from './assistant/cards.js';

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

export function Confirm({ title, lines, note, confirmLabel, cancelLabel, onConfirm, onClose, danger }) {
  return html`<${Sheet} title=${title} onClose=${onClose}>
    ${lines.map(l => html`<p class="confirmline" style="margin:0 0 8px;font-size:16px;line-height:1.5;">${l}</p>`)}
    ${note ? html`<p class="muted" style="margin:6px 0 16px;">${note}</p>` : null}
    <div class="form" style="gap:8px;">
      <button class=${'btn primary' + (danger ? ' danger fill' : '')} onClick=${onConfirm}>${confirmLabel}</button>
      <button class="btn soft" onClick=${onClose}>${cancelLabel || 'Keep it'}</button>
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
// A day and month typed without a year ("5/1") mean the NEXT such date, today or later: a stay or a job lies ahead. It used
// to be this year whatever the day, so on 30 November a stay for 5 January was saved in the January that was long over.
// `past` is for a date that lies behind, like the date on an invoice: the most recent such date, today or earlier.
// A year he types is kept as typed. A day that does not exist (31/02) and a text that is no date are not taken.
// `after` is for the day a stay ends: the first such date after the day it starts ("28/12 to 3/1" ends in the next year;
// a stay that is already over and is corrected stays in its own year). `near` is for a date that is being corrected:
// the such date closest to the one given (a stay in July of the year after next stays there).
// A form that passes `onBad` is then told: it says so and does not save, and what he typed stays in the box for him to
// correct. Without `onBad` the box goes back to the date it held, as it always did.
export function DateField({ value, onChange, placeholder, style, past, after, near, onBad }) {
  const toShow = v => v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.slice(8) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4) : (v || '');
  const [txt, setTxt] = useState(toShow(value));
  useEffect(() => { setTxt(toShow(value)); }, [value]);
  const bad = raw => { if (onBad) onBad(raw); else setTxt(toShow(value)); };
  const commit = raw => {
    const s = String(raw).trim();
    // with / . or - between the figures, or the figures alone as a phone's number keys give them: 0501, 050127, 05012027
    const m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2}|\d{4}))?$/) || s.match(/^(\d{2})(\d{2})(\d{2}|\d{4})?$/);
    if (!m) { if (!s) onChange(''); else bad(raw); return; }
    const d = Number(m[1]), mo = Number(m[2]);
    // a day that exists, in this century (a year like 0207 or 2207 is a slip of the thumb, not a date)
    const real = y => { const x = new Date(Date.UTC(y, mo - 1, d)); return y >= 2000 && y <= 2099 && x.getUTCFullYear() === y && x.getUTCMonth() === mo - 1 && x.getUTCDate() === d ? y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0') : null; };
    let iso = null;
    if (m[3]) iso = real(Number(m[3]) < 100 ? Number(m[3]) + 2000 : Number(m[3]));
    else {
      const T = today(), isDate = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
      if (past) { const y0 = Number(T.slice(0, 4)); for (let i = 0; i <= 8 && !iso; i++) { const c = real(y0 - i); if (c && c <= T) iso = c; } }   // 8 years: 29/02 always finds its year
      else if (isDate(after)) { const y0 = Number(after.slice(0, 4)); for (let i = 0; i <= 8 && !iso; i++) { const c = real(y0 + i); if (c && c > after) iso = c; } }
      else if (isDate(near)) { const y0 = Number(near.slice(0, 4)), days = x => Math.abs(Date.parse(x) - Date.parse(near)); for (let i = -8; i <= 8; i++) { const c = real(y0 + i); if (c && (!iso || days(c) < days(iso))) iso = c; } }
      else { const y0 = Number(T.slice(0, 4)); for (let i = 0; i <= 8 && !iso; i++) { const c = real(y0 + i); if (c && c >= T) iso = c; } }
    }
    if (!iso) { bad(raw); return; }
    setTxt(toShow(iso));   // he sees the year that was taken, also when the date itself did not change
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

// "Copy chat" (James, 13 December 2026: to paste a whole test conversation into a report). The thread as plain text,
// as it is on screen: who said it, what the cards say (an old value as "(was ...)"), the buttons offered as [label].
// Messages hidden on screen are left out. Read from what is drawn, so the old and the new chat give the same kind of text.
const BLOCK = /^(DIV|P|LI|UL|OL|TR|TABLE|SECTION|ARTICLE|HEADER|FOOTER|H[1-6])$/;
//   o.buttons false: buttons are left out (one message copied by holding it: its words, not its buttons)
//   o.skip: class names left out
export function shownText(node, o) {
  const opt = o || {};
  let s = '';
  const space = () => { if (s && !/\s$/.test(s)) s += ' '; };
  const walk = n => {
    if (n.nodeType === 3) { s += n.nodeValue.replace(/[^\S\n]+/g, ' '); return; }        // a line break he or the reply wrote stays
    if (n.nodeType !== 1) return;
    if (n.style && n.style.display === 'none') return;
    if (n.classList && (n.classList.contains('msgactions') || n.classList.contains('wrong'))) return;   // Delete/Cancel, "This was wrong"
    if (n.classList && opt.skip && opt.skip.some(c => n.classList.contains(c))) return;
    if (n.classList && n.classList.contains('quote')) { const q = (n.textContent || '').replace(/\s+/g, ' ').trim(); if (q) s += '\n(answering: ' + q + ')\n'; return; }
    const tag = String(n.tagName).toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'SVG') return;
    if (tag === 'BR') { s += '\n'; return; }
    if (tag === 'IMG') { space(); s += '(photo) '; return; }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (tag === 'BUTTON' && opt.keep && n.classList && opt.keep.some(c => n.classList.contains(c))) { const v = (n.textContent || '').replace(/\s+/g, ' ').trim(); if (v) { space(); s += v + ' '; } return; }   // words on a button that are the record ("Bob · €120")
    if (tag === 'BUTTON' && opt.buttons === false) return;
    if (tag === 'BUTTON' || tag === 'A') {
      const label = (n.textContent || '').replace(/\s+/g, ' ').trim() || (n.getAttribute && n.getAttribute('aria-label')) || '';
      if (label) { space(); s += tag === 'BUTTON' ? '[' + label + '] ' : label + ' '; }
      return;
    }
    if (tag === 'S' || tag === 'DEL') { const was = (n.textContent || '').replace(/\s+/g, ' ').trim(); if (was) { space(); s += '(was ' + was + ') '; } return; }
    const block = BLOCK.test(tag);
    if (block) s += '\n'; else space();
    for (const c of Array.from(n.childNodes)) walk(c);
    if (n.classList && n.classList.contains('k') && !/:\s*$/.test(s)) s += ':';      // a card line: "Paid by: Cash"
    if (block) s += '\n'; else space();
  };
  walk(node);
  return s.split('\n').map(l => l.replace(/[ \t ]+/g, ' ').trim()).filter(Boolean).join('\n');
}

const OWN = { en: { me: 'Me', copied: 'copied', older: 'Older messages are not in this copy: tap "Earlier messages" first to include them.' },
  fr: { me: 'Moi', copied: 'copiée le', older: 'Les messages plus anciens ne sont pas dans cette copie : touchez « Messages précédents » d’abord.' },
  es: { me: 'Yo', copied: 'copiado el', older: 'Los mensajes anteriores no están en esta copia: toca «Mensajes anteriores» primero.' } };
export function threadText(el, title) {
  const words = OWN[getLang()] || OWN.en;
  const out = [title];
  if (!el) return out.join('\n');
  // 4. a copy that looks whole but is not: older turns not loaded yet are said to be missing
  if (Array.from(el.children).some(c => c.tagName === 'BUTTON')) out.push(words.older);
  const hidden = n => { for (let x = n; x && x !== el; x = x.parentElement) if (x.style && x.style.display === 'none') return true; return false; };
  for (const n of Array.from(el.querySelectorAll('.daymark, .msg'))) {
    if (hidden(n)) continue;
    const text = shownText(n) || (n.classList.contains('user') ? '(photo)' : '');   // a photo still loading has no text yet
    if (!text) continue;
    if (n.classList.contains('daymark')) { out.push('', '--- ' + text + ' ---'); continue; }
    const who = n.classList.contains('user') ? (OWN[getLang()] || OWN.en).me : 'Casa';
    out.push(who + ': ' + text.split('\n').join('\n    '));
  }
  return out.join('\n');
}

// The tap itself must reach the clipboard (iOS allows it only inside the tap): no await before writeText.
export function copyText(text) {
  const viaArea = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); if (ta.setSelectionRange) ta.setSelectionRange(0, text.length);
      const ok = document.execCommand && document.execCommand('copy'); ta.remove(); return !!ok;
    } catch (e) { return false; }
  };
  // When writeText is refused, the sheet is shown at once: a late execCommand on iOS can report a copy that did not happen.
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(() => true, () => false);
  } catch (e) { return Promise.resolve(false); }
  return Promise.resolve(viaArea());
}

// When this phone refuses to copy, the text is shown in a sheet to select by hand.
export const CopySheet = ({ title, text, onClose, tall }) => html`<${Sheet} title=${title} onClose=${onClose} instant=${true}>
  <p class="muted" style="margin:0 0 10px;">${t('This phone did not allow copying. Select the text below and copy it.')}</p>
  <textarea class="input copytext" readonly value=${text} style=${'width:100%;font-size:14px;user-select:text;-webkit-user-select:text;min-height:' + (tall || text.length > 400 ? 300 : 140) + 'px;'}></textarea>
<//>`;

// The button under a thread.
export function CopyChat({ threadRef, title, toast }) {
  const [shown, setShown] = useState(null);
  const go = () => {
    const text = threadText(threadRef.current, title() + ' · ' + (OWN[getLang()] || OWN.en).copied + ' ' + new Date().toLocaleString());
    copyText(text).then(ok => { if (ok) toast(t('Chat copied. Paste it anywhere.')); else setShown(text); });
  };
  return html`<div class="copybar"><button class="small" onClick=${go}>${t('Copy chat')}</button></div>
    ${shown !== null && html`<${CopySheet} title=${t('Copy chat')} text=${shown} tall=${true} onClose=${() => setShown(null)} />`}`;
}

// Holding one message down (James, 13 December 2026): Copy, Delete (where the chat allows it), Cancel.
// The words of that message as on screen, without its buttons, the villa tag or the line it answered.
export const messageText = el => el ? shownText(el, { buttons: false, keep: ['savedchip'], skip: ['housetag', 'quote', 'cardhint'] }) : '';
// Copy inside the tap (iOS); refused: onRefused(text) shows the sheet.
export function copyMessage(el, toast, onRefused) {
  const text = messageText(el);
  return copyText(text).then(ok => { if (ok) toast(t('Message copied')); else onRefused(text); });
}
// A hold is half a second without the finger moving: a finger that moves is a scroll, and the phone may cancel the touch
// for it. A right click (a computer) opens the same menu at once.
// A press on a control (Confirm, Dismiss, an answer chip, Undo, a field) is never a hold: a slow press on Confirm stays a
// Confirm. And the click that ends a hold is swallowed wherever it lands: the menu appears and moves the message down,
// so that click would otherwise press whatever is now under the finger (check A, 13 December 2026: a held Dismiss
// pressed Confirm and wrote the record; a held bubble pressed Delete).
const CONTROL = 'button, a, input, textarea, select, label, [role="button"], .chip, .fld';
const onControl = e => !!(e.target && e.target.closest && e.target.closest(CONTROL));
// down: the finger is still on the glass. No clock runs then: however long the hold, the click that ends it is swallowed
// (check A, round 2: after a 16 second hold the old 15 second clock had run out and the release pressed Dismiss).
// Only a click from a finger or a mouse is swallowed (detail 1 or more): a click made by the app itself (a file download)
// or by a key (Enter, Space) has detail 0 and always goes through.
function swallowNextClick(down) {
  let tm = null;
  const done = () => { document.removeEventListener('click', kill, true); document.removeEventListener('pointerdown', done, true); document.removeEventListener('pointerup', soon, true); document.removeEventListener('pointercancel', soon, true); clearTimeout(tm); };
  const kill = e => { if (!e.detail) return; e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); done(); };
  const soon = () => { clearTimeout(tm); tm = setTimeout(done, 700); };   // the click comes right after the finger lifts, or not at all
  document.addEventListener('click', kill, true);
  document.addEventListener('pointerdown', done, true);                  // a new touch is a new tap: it must work
  document.addEventListener('pointerup', soon, true);
  document.addEventListener('pointercancel', soon, true);
  if (!down) soon();                                                      // a menu opened after the button was let go (a right click)
}
export const holdToSelect = (ref, onHold) => {
  const stop = () => { if (ref.current && ref.current.t) clearTimeout(ref.current.t); ref.current = null; };
  const fire = down => { ref.current = { fired: true }; swallowNextClick(down); onHold(); try { if (navigator.vibrate) navigator.vibrate(10); } catch (er) { /* no vibration */ } };
  return {
    onPointerDown: e => { stop(); if ((e.button || 0) > 0 || onControl(e)) return; const x = e.clientX, y = e.clientY; ref.current = { x, y, t: setTimeout(() => fire(true), 500) }; },
    onPointerMove: e => { const r = ref.current; if (r && r.t && (Math.abs(e.clientX - r.x) > 10 || Math.abs(e.clientY - r.y) > 10)) stop(); },
    onPointerUp: () => { if (ref.current && ref.current.t) stop(); },
    onPointerCancel: () => { if (ref.current && ref.current.t) stop(); },
    onPointerLeave: () => { if (ref.current && ref.current.t) stop(); },
    // Android opens a hold with contextmenu as well: one menu, one swallowed click
    onContextMenu: e => { if (onControl(e)) return; e.preventDefault(); if (ref.current && ref.current.fired) return; const down = !!(ref.current && ref.current.t); stop(); fire(down); }
  };
};

// A chat that was at its newest message stays there when its window gets shorter: the tab bar coming back after a sheet
// closed (check A, round 2: the last line was left 61 px under the message bar), or the keyboard opening.
export function keepAtEnd(m) {
  if (!m || typeof ResizeObserver === 'undefined') return () => {};
  let atEnd = true, h = m.clientHeight;
  const look = () => { atEnd = m.scrollHeight - m.scrollTop - m.clientHeight <= 4; };
  const ro = new ResizeObserver(() => { const nh = m.clientHeight; if (nh < h && atEnd) m.scrollTop = m.scrollHeight; h = nh; look(); });
  m.addEventListener('scroll', look, { passive: true }); ro.observe(m); look();
  return () => { ro.disconnect(); m.removeEventListener('scroll', look); };
}

// After Confirm on an email card: which app opens the draft. Real links, so the phone hands them to the app; the app
// used last time is first. Nothing is written here: the card itself was already decided by Confirm.
const MAIL_KEY = 'casa.mailapp';
export function MailSheet({ draft, onClose }) {
  let last = null; try { last = localStorage.getItem(MAIL_KEY); } catch (e) { /* private mode */ }
  const links = mailLinks(draft);
  const ordered = links.filter(l => l.id === last).concat(links.filter(l => l.id !== last));
  // The sheet stays until he taps Close: an app that is not on the phone, or "Cancel" on the phone's "Open in Gmail?",
  // must leave the draft here to try another app. A tap beside it does not close it either (the card is already decided).
  const pick = id => { try { localStorage.setItem(MAIL_KEY, id); } catch (e) { /* private mode */ } };
  return html`<div class="scrim"><div class="sheet">
    <div class="sheet-head"><h2>${t('Open the email in')}</h2><button class="small" onClick=${onClose}>${t('Close')}</button></div>
    <p class="muted" style="margin:0 0 12px;">${t('The draft opens ready to send. You press send in the mail app.')}${draft.to ? ' · ' + draft.to : ''}</p>
    <div class="form mailpick" style="gap:8px;">
      ${ordered.map((l, i) => html`<a key=${l.id} class=${'btn block mailapp' + (i === 0 ? ' primary' : ' soft')} data-app=${l.id} href=${l.url} target=${l.id === 'web' ? '_blank' : undefined} rel=${l.id === 'web' ? 'noopener' : undefined} onClick=${() => pick(l.id)}>${t(l.label)}</a>`)}
    </div>
  </div></div>`;
}
