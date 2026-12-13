// How a stored card is shown (site/assistant/cards.js). Pure functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showMoney, showDate, showValue, showRow, outcomeText, cardActions, messageLink, mailLinks } from '../site/assistant/cards.js';

test('money is shown from integer cents, the way the rest of the app writes it', () => {
  assert.equal(showMoney(35050), '€350,50');
  assert.equal(showMoney(900000), '€9.000');
  assert.equal(showMoney(123456789), '€1.234.567,89');
  assert.equal(showMoney(5), '€0,05');
  assert.equal(showMoney(-12000), '−€120');
  assert.equal(showMoney(0), '€0');
  assert.equal(showMoney(null), '');
});

test('a date always carries its weekday and its year, in the owner\'s language', () => {
  assert.equal(showDate('2027-06-12', 'en'), 'Saturday 12 June 2027');
  assert.equal(showDate('2027-06-12', 'es'), 'sábado 12 junio 2027');
  assert.equal(showDate('2027-06-12', 'fr'), 'samedi 12 juin 2027');
  assert.equal(showDate('2026-12-31', 'de'), 'Thursday 31 December 2026', 'an unknown language falls back to English');
  assert.equal(showDate('next week', 'en'), 'next week');
});

test('other values: basis points, yes and no, enums, times', () => {
  assert.equal(showValue('percent', 1500), '15%');
  assert.equal(showValue('percent', 1250), '12,5%');
  assert.equal(showValue('bool', true, 'es'), 'Sí'); assert.equal(showValue('bool', false, 'fr'), 'Non');
  assert.equal(showValue('enum', 'direct_debit'), 'Direct debit');
  assert.equal(showValue('time', '17:00:00'), '17:00');
  assert.equal(showValue('int', 0), '0');
  assert.equal(showValue('text', null), '');
});

test('a row shows the new value, the old one when it changes, and what goes away when it is removed', () => {
  assert.deepEqual(showRow({ key: 'rent', label: 'Rent', type: 'money', old: null, new: 900000 }, 'en'), { key: 'rent', label: 'Rent', type: 'money', value: '€9.000', was: null, removed: false });
  assert.deepEqual(showRow({ key: 'rent', label: 'Rent', type: 'money', old: 900000, new: 950000 }, 'en'), { key: 'rent', label: 'Rent', type: 'money', value: '€9.500', was: '€9.000', removed: false });
  assert.deepEqual(showRow({ key: 'guest', label: 'Guest', type: 'text', old: 'Anna Smith', new: null }, 'en'), { key: 'guest', label: 'Guest', type: 'text', value: '', was: 'Anna Smith', removed: true });
  assert.equal(showRow({ key: 'due', label: 'Due', type: 'date', old: null, new: null }, 'fr').value, 'Non renseigné');
  assert.equal(showRow({ key: 'in', label: 'Checked in', type: 'bool', old: false, new: true }, 'en').was, 'No', 'false is a value, not "nothing"');
});

test('"Saved" exists only for an applied card; a viewer gets no buttons', () => {
  const p = (status, tool, result) => ({ status, tool: tool || 'propose_stay', result: result === undefined ? { table: 'bookings', id: 'b1' } : result });
  assert.equal(outcomeText(p('pending'), 'en'), '');
  assert.equal(outcomeText(p('applied'), 'en'), 'Saved');
  assert.equal(outcomeText(p('applied'), 'es'), 'Guardado');
  assert.equal(outcomeText(p('applied', 'propose_message'), 'en'), 'Opened for you to send.');
  assert.match(outcomeText(p('expired'), 'en'), /^Not saved/);
  assert.match(outcomeText(p('dismissed'), 'en'), /Nothing was saved/);
  assert.deepEqual(cardActions(p('pending'), true), ['confirm', 'dismiss']);
  assert.deepEqual(cardActions(p('applied'), true), ['undo']);
  assert.deepEqual(cardActions(p('applied', 'propose_message', { table: null }), true), [], 'a message wrote nothing, so there is nothing to undo');
  for (const s of ['pending', 'applied', 'dismissed', 'expired', 'undone']) assert.deepEqual(cardActions(p(s), false), [], s);
  for (const s of ['dismissed', 'expired', 'undone', 'failed']) assert.deepEqual(cardActions(p(s), true), [], s);
});

test('a message card opens WhatsApp or a Gmail draft with the text in place', () => {
  assert.equal(messageLink({ channel: 'whatsapp', to: '+34 611 222 333', body: 'Hola & adiós' }), 'https://wa.me/34611222333?text=Hola%20%26%20adi%C3%B3s');
  assert.equal(messageLink({ channel: 'email', to: 'maria@example.com', subject: 'Linen', body: 'Ready\nnow' }), 'https://mail.google.com/mail/?view=cm&fs=1&to=maria%40example.com&su=Linen&body=Ready%0Anow');
});

test('mail links (13 December 2026): the phone\'s mail app, the Gmail app, the Outlook app, the Gmail website, each with the draft', () => {
  const l = mailLinks({ to: 'maria@example.com', subject: 'Linen & towels', body: 'Ready\nnow? 100%' });
  assert.deepEqual(l.map(x => x.id), ['mail', 'gmail', 'outlook', 'web']);
  assert.equal(l[0].url, 'mailto:maria@example.com?subject=Linen%20%26%20towels&body=Ready%0Anow%3F%20100%25');
  assert.equal(l[1].url, 'googlegmail://co?to=maria%40example.com&subject=Linen%20%26%20towels&body=Ready%0Anow%3F%20100%25');
  assert.equal(l[2].url, 'ms-outlook://compose?to=maria%40example.com&subject=Linen%20%26%20towels&body=Ready%0Anow%3F%20100%25');
  assert.equal(l[3].url, 'https://mail.google.com/mail/?view=cm&fs=1&to=maria%40example.com&su=Linen%20%26%20towels&body=Ready%0Anow%3F%20100%25');
  // an address with a + or a space stays one address
  assert.equal(mailLinks({ to: 'a+b@x.es' })[0].url, 'mailto:a%2Bb@x.es?subject=&body=');
  assert.equal(mailLinks({ to: 'a@x.es, b@y.es' })[0].url, 'mailto:a@x.es,b@y.es?subject=&body=', 'two addresses stay two');
});
