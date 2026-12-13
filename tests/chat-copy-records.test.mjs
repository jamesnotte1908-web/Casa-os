// Holding a message and tapping Copy (old chat): the words that are the record come along, the app's own hints do not.
// Check B, 13 December 2026: a "Saved" line copied only "Saved." (the record "Bob · €120" sits on a button), and a card
// copied its hint "Read it over. Tap a line to change it..." with the record.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, WS, USER, HOUSE, answer, sleep } from './helpers/app.mjs';

const msg = (id, role, kind, body) => ({ id, workspace_id: WS, house_id: HOUSE, record_house: null, user_id: USER.id, role, kind, body, chat_id: null, created_at: '2026-12-13T10:0' + id.slice(-1) + ':00Z' });
const proposal = { kind: 'create_expense', summary: 'Endesa 1.210,00', reply: '', done: true, confidence: 0.9, question: null, field_sources: [], unresolved: [],
  fields: { vendor: 'Endesa', amount: '1.210,00', category: 'electricity', house_id: HOUSE, date: '2026-12-12', method: 'direct_debit' } };
const app = await bootApp({ intake: () => answer('Noted.'),
  tables: { messages: [
    msg('m1', 'app', 'saved', { text: 'Saved.', chip: 'Gardener · €120 · Santa Gertrudis', ref: { type: 'expense', id: 'e1' } }),
    msg('m2', 'app', 'card', { proposal, summary: proposal.summary, reply: '' })
  ] } });
after(() => app.close());

let copied = [];
app.win.navigator.clipboard.writeText = async text => { copied.push(text); };
const press = (el, type) => el.dispatchEvent(new app.win.PointerEvent(type, { bubbles: true, cancelable: true, clientX: 100, clientY: 200, pointerType: 'touch' }));
const finger = el => el.dispatchEvent(new app.win.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
async function holdAndCopy(row) {
  press(row, 'pointerdown'); await sleep(620); press(row, 'pointerup'); await sleep(10); finger(row); await sleep(20);
  const copy = await app.until(() => app.byText('.msgactions button', /^Copy$/), 'the Copy button');
  press(copy, 'pointerdown'); press(copy, 'pointerup'); finger(copy);
  await app.until(() => copied.length === 1, 'the copy');
  return copied.pop();
}

test('a saved line copies the record that was saved, not only "Saved."', async () => {
  const row = (await app.until(() => app.byText('.bubble', /^Saved\.$/), 'the saved line')).closest('.msg');
  const text = await holdAndCopy(row);
  assert.match(text, /Saved\./);
  assert.match(text, /Gardener · €120 · Santa Gertrudis/, 'the record words on the chip come along: ' + JSON.stringify(text));
  assert.doesNotMatch(text, /\[|Undo|Withdraw/i, 'no action buttons');
});

test('a card copies its lines, without the "Read it over" hint', async () => {
  const card = await app.until(() => app.cards().find(c => /Endesa/.test(c.textContent)), 'the card');
  assert.ok(card, 'the card is shown');
  assert.ok(/Read it over/.test(card.textContent), 'the hint is on the screen');
  const text = await holdAndCopy(card.closest('.msg'));
  assert.match(text, /Endesa/);
  assert.match(text, /1\.210|1,210/, 'the amount: ' + JSON.stringify(text));
  assert.doesNotMatch(text, /Read it over|Tap a line/, 'the hint is not copied: ' + JSON.stringify(text));
});
