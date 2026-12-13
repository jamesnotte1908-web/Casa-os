// Casa OS — how a stored card is shown. Pure functions, no DOM: the chat screen, the tests and any later screen
// read a card the same way. A card is a row of assistant_proposals: { tool, action, status, summary, card: { title,
// confirm, subject, rows: [{ key, label, type, old, new }] }, warnings, result }.
// Values in rows are the validated ones the database will write: integer cents, ISO dates, basis points.

const WORDS = {
  en: { yes: 'Yes', no: 'No', none: 'Not set', saved: 'Saved', dismissed: 'Dismissed. Nothing was saved.', undone: 'Undone. It is no longer in the records.', expired: 'Not saved: this changed since the card was made. Ask again.', failed: 'Could not be saved.', sent: 'Opened for you to send.', made: 'The file is made.' },
  es: { yes: 'Sí', no: 'No', none: 'Sin indicar', saved: 'Guardado', dismissed: 'Descartado. No se guardó nada.', undone: 'Deshecho. Ya no está en los registros.', expired: 'No guardado: esto cambió después de crear la tarjeta. Pídelo de nuevo.', failed: 'No se pudo guardar.', sent: 'Abierto para que lo envíes.', made: 'El archivo está hecho.' },
  fr: { yes: 'Oui', no: 'Non', none: 'Non renseigné', saved: 'Enregistré', dismissed: 'Écarté. Rien n’a été enregistré.', undone: 'Annulé. Ce n’est plus dans les registres.', expired: 'Non enregistré : cela a changé depuis la carte. Redemandez.', failed: 'Enregistrement impossible.', sent: 'Ouvert pour que vous l’envoyiez.', made: 'Le fichier est prêt.' }
};
const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
};
const DAYS = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  es: ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'],
  fr: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
};
const L = lang => (WORDS[lang] ? lang : 'en');
export const word = (lang, key) => WORDS[L(lang)][key] || WORDS.en[key] || key;

// 123456 -> "€1.234,56" (the way the rest of the app writes money; whole euros lose the ",00")
export function showMoney(cents) {
  if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) return '';
  const n = Math.round(Number(cents)); const a = Math.abs(n);
  let s = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (a % 100) s += ',' + String(a % 100).padStart(2, '0');
  return (n < 0 ? '−' : '') + '€' + s;
}
// "2027-06-12" -> "Saturday 12 June 2027": the weekday and the YEAR are always written out, so a wrong year is seen
export function showDate(iso, lang) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); if (!m) return String(iso || '');
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))); const l = L(lang);
  return DAYS[l][d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[l][d.getUTCMonth()] + ' ' + m[1];
}
const pretty = s => { const t = String(s).replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };

export function showValue(type, value, lang) {
  if (value === null || value === undefined || value === '') return '';
  switch (type) {
    case 'money': return showMoney(value);
    case 'date': return showDate(value, lang);
    case 'percent': return String(Number(value) / 100).replace('.', ',') + '%';
    case 'bool': return word(lang, value === true || value === 'true' ? 'yes' : 'no');
    case 'enum': return pretty(value);
    case 'time': return String(value).slice(0, 5);
    default: return String(value);
  }
}

// One row of a card as text: { key, label, value, was }.
//   new record      value = the new value, was = null
//   changed field   value = the new value, was = the old one (drawn struck through)
//   removed         value = '' and was = what goes away
export function showRow(row, lang) {
  const now = showValue(row.type, row.new, lang), old = showValue(row.type, row.old, lang);
  const changed = row.old !== null && row.old !== undefined && row.old !== '';
  return { key: row.key, label: row.label, type: row.type, value: now || (changed ? '' : word(lang, 'none')), was: changed ? old : null, removed: changed && !now };
}

// What the app says under a card once it has been decided. Only here does the word "Saved" exist.
export function outcomeText(p, lang) {
  if (p.status === 'applied') return p.tool === 'propose_message' ? word(lang, 'sent') : p.tool === 'make_export' ? word(lang, 'made') : word(lang, 'saved');
  if (p.status === 'dismissed' || p.status === 'undone' || p.status === 'expired' || p.status === 'failed') return word(lang, p.status);
  return '';
}
// Which buttons a card offers.
export function cardActions(p, canWrite) {
  if (!canWrite) return [];
  if (p.status === 'pending') return ['confirm', 'dismiss'];
  if (p.status === 'applied' && p.result && p.result.table) return ['undo'];
  return [];
}

// The apps an email he confirmed can open in, with the draft filled in; he presses send himself. James, 13 December 2026:
// the Gmail website asked him to sign in again; on his phone he uses the Gmail or the Outlook app. "Mail app" is the
// phone's own choice of mail app (mailto:), the Gmail and Outlook apps have their own links, the website stays last.
export function mailLinks(payload) {
  const p = payload || {}; const to = String(p.to || ''), subject = String(p.subject || ''), body = String(p.body || '');
  const q = pairs => pairs.map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  return [
    // several addresses stay several: each is encoded, the comma between them is not (RFC 6068)
    { id: 'mail', label: 'Mail app', url: 'mailto:' + to.split(/[,;]/).map(a => a.trim()).filter(Boolean).map(a => encodeURIComponent(a).replace(/%40/g, '@')).join(',') + '?' + q([['subject', subject], ['body', body]]) },
    { id: 'gmail', label: 'Gmail app', url: 'googlegmail://co?' + q([['to', to], ['subject', subject], ['body', body]]) },
    { id: 'outlook', label: 'Outlook app', url: 'ms-outlook://compose?' + q([['to', to], ['subject', subject], ['body', body]]) },
    { id: 'web', label: 'Gmail website', url: 'https://mail.google.com/mail/?view=cm&fs=1&' + q([['to', to], ['su', subject], ['body', body]]) }
  ];
}

// The link the app opens for a confirmed message card. The owner presses send himself.
export function messageLink(payload) {
  const p = payload || {}; const body = String(p.body || '');
  if (p.channel === 'whatsapp') return 'https://wa.me/' + String(p.to || '').replace(/[^\d]/g, '') + '?text=' + encodeURIComponent(body);
  // owners sign in with Google, so email opens as a Gmail draft (the same link the forms use)
  return 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(String(p.to || '')) + '&su=' + encodeURIComponent(String(p.subject || '')) + '&body=' + encodeURIComponent(body);
}
