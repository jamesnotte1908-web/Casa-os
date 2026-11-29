// Fixes 6, 8 and 9 in the chat screen, plus the contact card that also said "Saved" and wrote nothing.
// Driven through the real site in a DOM (tests/helpers/app.mjs).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, card, HOUSE, WS, sleep } from './helpers/app.mjs';
import { site } from './helpers/site.mjs';

let next = null;
const app = await bootApp({ intake: body => next(body), slowUpload: 250,
  tables: { guests: [{ id: 'g1', workspace_id: WS, name: 'Familie Müller', email: null, phone: null, vip: false, preferences: [] }],
            tasks: [{ id: 't1', workspace_id: WS, house_id: HOUSE, title: 'Check gas', status: 'open', due: null, assignee: 'Antonio' }] } });
after(() => app.close());
const confirmCard = async (re, label) => { const c = await app.until(() => app.cards().find(x => re.test(x.textContent)), 'card ' + re); app.click(app.cardButton(c, label)); };
const toastText = () => (app.$('.toast') || {}).textContent || '';

test('fix 6: an invoice photo is linked to its expense, even when Confirm is tapped before the upload has finished', async () => {
  next = body => { assert.ok(body.image && body.image.data, 'the photo was sent to the Worker'); return card('create_expense', { amount: 350.5, vendor: 'Endesa', category: 'electricity', method: 'direct_debit', house_id: HOUSE, date: '2026-11-20', invoice_number: 'F-2026-1120' }, 'Endesa 350,50'); };
  const file = new app.win.File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], 'endesa.pdf', { type: 'application/pdf' });
  await app.attach(file);
  await confirmCard(/Endesa/, /Confirm expense/);
  await app.until(() => app.db.expenses.length === 1, 'the expense to be saved');
  const e = app.db.expenses[0];
  assert.equal(e.gross_cents, 35050);
  assert.ok(e.receipt_path, 'the expense carries the path of its receipt');
  assert.match(e.receipt_path, new RegExp('^' + WS + '/receipts/.+\\.pdf$'));
  assert.ok(app.log.storage.some(k => k.endsWith(e.receipt_path)), 'and that file was really uploaded');
  assert.equal(e.source, 'photo');
});

test('an expense typed in chat has no receipt and says so', async () => {
  next = () => card('create_expense', { amount: 120, vendor: 'Pedro', category: 'garden', method: 'cash', house_id: HOUSE }, 'Pedro 120');
  await app.send('paid Pedro 120 cash for the garden');
  await confirmCard(/Pedro/, /Confirm expense/);
  await app.until(() => app.db.expenses.length === 2, 'the second expense');
  assert.equal(app.db.expenses[1].receipt_path, null);
  assert.equal(app.db.expenses[1].source, 'chat');
});

test('fix 8: "job not found" shows its message instead of a code error', async () => {
  next = () => card('complete_task', { task_id: 'no-such-job' }, 'Gas check done');
  await app.send('the gas check is done');
  await confirmCard(/Gas check done/, /^Confirm$/);
  await app.until(() => /could not match that to an open job/i.test(toastText()), 'the "not found" message');
  assert.doesNotMatch(app.text(), /is not a function/);
  assert.equal(app.log.errors.filter(e => /not a function/.test(e)).length, 0);
  // and a job that does exist is completed
  next = () => card('complete_task', { task_id: 't1' }, 'Check gas: done');
  await app.send('Antonio checked the gas');
  await confirmCard(/Check gas: done/, /^Confirm$/);
  await app.until(() => app.db.tasks[0].status === 'done', 'the job to be marked done');
});

test('fix 9: a note is really saved (it used to say Saved and write nothing)', async () => {
  next = () => card('add_note', { note: 'Gate code is 4321', house_id: HOUSE }, 'Note: gate code');
  await app.send('note for Can Blau: the gate code is 4321');
  await confirmCard(/gate code/i, /Keep the note/);
  await app.until(() => /4321/.test(app.db.houses[0].notes || ''), 'the note in the villa notes');
  // a note for all villas is kept too
  next = () => card('add_note', { note: 'The accountant wants invoices by the 5th', house_id: null }, 'Note: accountant');
  await app.send('note: the accountant wants invoices by the 5th');
  await confirmCard(/accountant/i, /Keep the note/);
  await app.until(() => app.db.facts.some(f => /accountant wants invoices/.test(f.label)), 'the note in facts');
});

test('a contact card is really saved on the guest', async () => {
  next = () => card('remember_contact', { people_name: 'Familie Müller', guest_id: 'g1', phone: '+34600111222', email: null }, 'Familie Müller: +34600111222');
  await app.send('the Müllers number is +34 600 111 222');
  await confirmCard(/600111222/, /Save contact/);
  await app.until(() => app.db.guests[0].phone === '+34600111222', 'the phone number on the guest');
});

test('a card of a kind the screen cannot save never claims to be saved', async () => {
  next = () => card('some_future_kind', { x: 1 }, 'Something new');
  await app.send('do the new thing');
  const before = app.log.writes.length;
  await confirmCard(/Something new/, /Confirm/);
  await app.until(() => /cannot save this kind of card/i.test(toastText()), 'the refusal');
  await sleep(100);
  assert.equal(app.log.writes.filter(w => w.table !== 'messages').length, app.log.writes.slice(0, before).filter(w => w.table !== 'messages').length, 'nothing was written');
  assert.ok(app.cards().some(c => /Something new/.test(c.textContent)), 'the card is still a card, not a "Saved" chip');
});

test('every record kind the Worker can send has a way to be saved', async () => {
  const core = await site('assistant-core.js');
  const src = (await import('node:fs')).readFileSync(new URL('../site/chat.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('async function confirmCardOnce'), src.indexOf('async function learnFrom'));
  for (const kind of core.RECORD_KINDS) assert.ok(body.includes("'" + kind + "'"), 'confirmCard has no branch for ' + kind);
});
