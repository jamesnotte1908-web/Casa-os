// Casa OS: names printed on documents, against the guests saved on stays. ONE source for both assistants: the new one
// (worker/src/documents.js, propose.js) and the old one's core (site/assistant-core.js: the stay of money received read
// off a photographed document, a payee who is a guest). Pure functions, no network.
// fold: lower case, accents off, anything but letters and digits a space ("MÜLLER" is "muller", "Ibiza Luxury S.L." is
// "ibiza luxury s l").
export const fold = s => String(s === null || s === undefined ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/[^a-z0-9]+/g, ' ').trim();

// Names compared word by word, without titles and family words: "Mr and Mrs J. Henderson and party" is the Henderson family.
const NAME_FILLER = new Set(['the', 'and', 'family', 'familia', 'familie', 'famille', 'famiglia', 'los', 'las', 'les', 'der', 'die', 'von', 'van', 'del', 'mr', 'mrs', 'ms', 'miss', 'mme', 'herr', 'frau', 'senor', 'senora', 'sra', 'don', 'dona', 'monsieur', 'madame', 'party', 'guest', 'guests', 'booking', 'reserva', 'transf', 'transfer', 'transferencia', 'recibida', 'received', 'deposit', 'balance', 'payment', 'pago', 'paiement', 'rent', 'alquiler', 'villa', 'casa', 'can', 'ref', 'concept', 'concepto', 'from', 'sepa', 'ordenante', 'abono', 'ingreso', 'trf', 'recibi', 'recibido', 'recibo']);
export const nameWords = s => fold(s).split(' ').filter(w => w.length >= 3 && !NAME_FILLER.has(w));
// German vowels written out the way banks print them: "MUELLER" is Müller, "SCHROEDER" is Schröder (check of round 4,
// 3 December 2026: the owner's statement line "MUELLER HANS PETER" did not name the Müller family's stay)
const outVowels = w => w.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u');
const hasWord0 = (t, w) => t.includes(' ' + w + ' ') || t.includes(' ' + w + 's ') || (w.length > 4 && w.endsWith('s') && t.includes(' ' + w.slice(0, -1) + ' '));
export const hasWord = (text, w) => { const t = ' ' + fold(text) + ' '; if (hasWord0(t, w)) return true; const t2 = outVowels(t), w2 = outVowels(w); return (t2 !== t || w2 !== w) && hasWord0(t2, w2); };
// a word of one name (three letters or more, not a title) appears as a whole word in the other
export const sameName = (a, b) => !!a && !!b && (nameWords(a).some(w => hasWord(b, w)) || nameWords(b).some(w => hasWord(a, w)));
// every word of the guest's name is in this text: "Mr and Mrs J. Henderson and party" names the Henderson family, but
// "Anna Smith" does not name James Smith, and "Smith" alone names neither
export const namesInFull = (text, guest) => { const w = nameWords(guest); return w.length ? w.every(x => hasWord(text, x)) : (!!fold(guest) && fold(text) === fold(guest)); };
// The other way round: every name word printed is a word of the guest's name, and every initial printed is the first
// letter of another word of it. "Mr Henderson", "J HENDERSON", "HENDERSON J", "JM HENDERSON" and "Mr P. Jones" are part
// of the names James Henderson and Peter Jones; "Anna Smith" is not part of James Smith, "M HENDERSON" and "MA HENDERSON"
// not of James Henderson, a name of initials only names nobody, and neither does the guest's first name alone ("MR
// OLIVER", "JAMES": it needs the surname or its initial, "JAMES H"). An initial is a word of one or two letters, read by
// its first letter ("MA" for María or Mary Anne); titles, particles of a surname, joining words and company forms are not
// ("Mr", "Dr", "DE LA CRUZ", Spanish "y", "SL"). A single "E" or "I" is an initial (Edward, Isabel), never a joining word.
const NOT_INITIAL = new Set(['mr', 'ms', 'dr', 'sr', 'st', 'jr', 'de', 'da', 'di', 'do', 'du', 'la', 'le', 'el', 'lo', 'al', 'of', 'en', 'et', 'zu', 'y', 'sl', 'sa', 'bv', 'ag', 'co', 'nv']);
const initialsOf = s => fold(s).split(' ').filter(w => /^[a-z]{1,2}$/.test(w) && !NOT_INITIAL.has(w)).map(w => w[0]);
export function partOfName(printed, guest) {
  const words = nameWords(printed); if (!words.length || !guest) return false;
  if (!words.every(w => hasWord(guest, w))) return false;
  const all = nameWords(guest), rest = all.filter(g => !words.some(w => hasWord(g, w))), inits = initialsOf(printed);
  if (!inits.every(i => initialsOf(guest).includes(i) || rest.some(g => g[0] === i))) return false;
  return !(all.length >= 2 && words.every(w => hasWord(all[0], w)) && !inits.some(i => rest.some(g => g[0] === i)));
}
// And an initial of the saved guest ("J. Henderson") is the first letter of the first name printed, when one is printed:
// "Mary Henderson", "M Henderson" and "MA HENDERSON" are not J. Henderson; "Mr Henderson", "HENDERSON J" and "James
// Henderson" are.
export function givenFits(printed, guest) {
  const wanted = initialsOf(guest); if (!wanted.length) return true;
  const given = nameWords(printed).filter(w => !hasWord(guest, w)).map(w => w[0]).concat(initialsOf(printed));
  return !given.length || wanted.every(i => given.includes(i));
}
// A printed name and a saved guest are the same person or family when either names the other in full: "Mr Henderson"
// is James Henderson, "Familie Müller" is Müller, but "Anna Smith" is not James Smith, nor "Sarah Jones" Peter Jones. A
// surname alone fits every guest of that surname: where it matters, it must fit exactly one saved stay.
export const namesFit = (printed, guest) => !!printed && !!guest && (namesInFull(printed, guest) || partOfName(printed, guest)) && givenFits(printed, guest);

// A payee printed on a receipt that IS this guest: the guest's name, or a part of it ("Müller family", "familia Müller",
// "Mr Müller", "J. Müller"), and no firm. A firm whose name carries the guest's surname adds words of its own ("Jardinería
// García", "Garcia Pool Service") or a company form ("Ribas SL", "Electricité Garcia SARL", "Müller GmbH"): it is a
// supplier, not the guest (check of the photo fixes, 3 December 2026: every plain invoice of such a firm was asked "Did
// you pay the Garcias, or did they pay you?").
const COMPANY_FORMS = new Set(['sl', 'slu', 'sa', 'sau', 'scp', 'cb', 'sll', 'sc', 'ltd', 'limited', 'plc', 'llp', 'sarl', 'sas', 'sasu', 'eurl', 'gmbh', 'ag', 'kg', 'ohg', 'ug', 'bv', 'nv', 'vof', 'srl', 'spa', 'snc', 'inc', 'llc', 'corp', 'co']);
export const isFirm = s => fold(s).replace(/\b([a-z]) (?=[a-z]\b)/g, '$1').split(' ').some(w => COMPANY_FORMS.has(w));   // "S.L.U." -> "s l u" -> "slu"
export const payeeIsGuest = (payee, guest) => !!payee && !!guest && !isFirm(payee) && partOfName(payee, guest) && givenFits(payee, guest);

export const guestOf = stay => stay.guest !== undefined ? stay.guest : stay.guest_name;
// a line of money received names this stay's guest: in full in its payer or its reference, or its payer is part of the
// guest's name as banks shorten it ("J HENDERSON", "HENDERSON J"). A payer that carries the guest's surname is that
// person: its first name or initial must fit a guest saved with an initial ("MARY HENDERSON" is not J. Henderson). A
// payer without it (an agency, a company) says nothing about the guest named in the reference.
export function linePoints(line, stay) {
  const guest = guestOf(stay);
  if (line.payer && nameWords(guest).some(w => hasWord(line.payer, w)) && !givenFits(line.payer, guest)) return false;
  return namesInFull([line.payer, line.reference].filter(Boolean).join(' '), guest) || (!!line.payer && partOfName(line.payer, guest));
}

// Two payers printed on lines of money received (round 4 of the photo fixes, 3 December 2026): 'same' (the same name
// words: "SMITH JOHN" and "John Smith"), 'part' (one is a part of the other: "SMITH" and "SMITH JOHN", "J SMITH" and
// "JOHN SMITH"), 'other' (someone else: "SMITH MARY" and "SMITH JOHN", "M SMITH" and "JOHN SMITH"), or null when one of
// them is not known (blank, or initials only). Husband and wife of one family are two payers.
// A name word as a bank prints it is the same word (check of round 4, 3 December 2026: one transfer photographed from the
// guest's bank and from the owner's statement was filed twice, because "MUELLER HANS PETER" was not "Hans-Peter Müller"):
// German vowels written out (outVowels: "MUELLER" is Müller), a word the bank cut short (three letters or more: "JOH" is Johannes,
// "PHILIP" is Philippe), or one letter apart in a long word ("PHILLIPE", "JONATHON"). Another spelling only makes the
// app less sure; 'other' is kept for two people (John and Mary, Klaus Weber and John Smith).
function oneApart(x, y) {
  if (Math.abs(x.length - y.length) > 1 || x[0] !== y[0]) return false;
  let i = 0; while (i < x.length && i < y.length && x[i] === y[i]) i++;
  if (x.length === y.length) return x.slice(i + 1) === y.slice(i + 1) || (x[i] === y[i + 1] && x[i + 1] === y[i] && x.slice(i + 2) === y.slice(i + 2));
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  return s.slice(i) === l.slice(i + 1);
}
export function wordsFit(x, y) {
  if (x === y) return true;
  const a = outVowels(x), b = outVowels(y); if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return (s.length >= 3 && l.startsWith(s)) || (s.length >= 5 && oneApart(a, b));
}
export function payerRelation(a, b) {
  const A = [...new Set(nameWords(a))], B = [...new Set(nameWords(b))]; if (!A.length || !B.length) return null;
  const ia = [...new Set(initialsOf(a))], ib = [...new Set(initialsOf(b))];
  const inList = (list, w) => list.some(x => wordsFit(x, w));
  const aInB = A.every(w => inList(B, w)), bInA = B.every(w => inList(A, w));
  if (!aInB && !bInA) return 'other';
  if (aInB && bInA) {
    if (ia.length && ib.length) return ia.length === ib.length && ia.every(i => ib.includes(i)) ? 'same' : 'other';
    return ia.length || ib.length ? 'part' : 'same';
  }
  // the shorter name's initials are first letters of the longer name's other words, or its initials ("J SMITH", "JOHN SMITH")
  const [inits, rest, theirs] = aInB ? [ia, B.filter(w => !inList(A, w)), ib] : [ib, A.filter(w => !inList(B, w)), ia];
  return inits.every(i => theirs.includes(i) || rest.some(w => w[0] === i)) ? 'part' : 'other';
}
