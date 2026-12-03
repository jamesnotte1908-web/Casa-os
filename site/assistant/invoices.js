// Casa OS — is this invoice already filed? One source: the assistant's core (the Worker) asks it before a card is shown,
// and Confirm (site/chat.js) asks it again before anything is written (inv4, review of 3 December 2026: the same Endesa
// invoice photographed twice was filed twice, "PI26E-0412987" not matching "PI26E0412987").
// An expense here: { vendor, invoice, cents, date, house } (cents: the total in integer cents; date: YYYY-MM-DD; house: the
// villa's id, or null when not known).

// an invoice number with case, spaces, dashes, dots and slashes folded away: "PI26E-0412987" = "pi26e 0412987"
export const invoiceKey = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
// a payee's words without accents, punctuation and company forms ("Endesa Energía XXI, S.L.U." -> "endesa energia xxi")
const FORMS = new Set(['sl', 'slu', 'sa', 'sau', 'scp', 'cb', 'sll', 'ltd', 'limited', 'sarl', 'sas', 'gmbh', 'bv', 'srl', 'spa', 'inc', 'llc', 'co']);
const vendorWords = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\b([a-z])\.(?=[a-z]\.)/g, '$1').replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(w => w && !FORMS.has(w));
// the same payee: the words of the shorter name begin the longer one, whole words ("Endesa" = "Endesa Energía XXI";
// "Bar Costa" is not "Bar Sa Punta", "Ferretería Can Pep" is not "Ferretería Ses Figueretes")
const sameVendor = (a, b) => {
  const x = vendorWords(a), y = vendorWords(b); if (!x.length || !y.length) return false;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.every((w, i) => w === l[i]);
};
const sameFigures = (a, b) => a.cents != null && a.cents === b.cents && !!a.date && a.date === b.date;

// Is b the invoice a, already in the records? 'same': surely (no card, Confirm refuses); 'maybe': perhaps, so he is asked
// (in the chat, and once at Confirm when nobody asked); null: another invoice.
// - both carry an invoice number: the folded numbers are equal, and the payee and total agree, or the total and date
//   ('same'); the same payee with another total ('maybe': a misread figure, or a supplier that numbers again each year);
// - one has none (opts.figures, for a document only): the same payee, the same total and the same date is only 'maybe'
//   (two bottles of butane bought the same day are two tickets), and never in two different villas. Two equal monthly bills
//   of one supplier are on different dates: never the same.
// A false 'same' refuses a real invoice (check of the photo fixes, 3 December 2026: a second ticket for another villa was
// told "already recorded"), so 'same' asks for the number and two figures that agree.
export function invoiceMatch(a, b, opts) {
  if (!a || !b) return null;
  const ka = invoiceKey(a.invoice), kb = invoiceKey(b.invoice);
  if (ka && kb) {
    if (ka !== kb) return null;
    if (sameFigures(a, b) || (sameVendor(a.vendor, b.vendor) && a.cents != null && a.cents === b.cents)) return 'same';
    return sameVendor(a.vendor, b.vendor) ? 'maybe' : null;
  }
  if (!(opts && opts.figures) || (a.house && b.house && a.house !== b.house)) return null;
  return sameVendor(a.vendor, b.vendor) && sameFigures(a, b) ? 'maybe' : null;
}
export const sameInvoice = (a, b, opts) => invoiceMatch(a, b, opts) === 'same';
// the expense of the list that is this invoice, with sure: true ('same') or false ('maybe'); a sure one first; or null
export function findInvoice(list, x, opts) {
  let maybe = null;
  for (const e of list || []) { const m = invoiceMatch(e, x, opts); if (m === 'same') return Object.assign({}, e, { sure: true }); if (m && !maybe) maybe = Object.assign({}, e, { sure: false }); }
  return maybe;
}
