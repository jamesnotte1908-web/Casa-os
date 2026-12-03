// The new chat screen (site/chat2.js), driven in a DOM. The Worker and the database functions are played by the test.
// What must hold on the screen: cards are drawn from stored proposals, Confirm is one database call however often it is
// tapped, "Saved" appears only after the database said so, and the browser itself writes no record.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, HOUSE, WS, USER, sleep } from './helpers/app.mjs';

const HOUSE2 = '00000000-0000-4000-8000-0000000000c2';
const PID = n => '00000000-0000-4000-8000-0000000000d' + n;
const stayCard = (id, over) => Object.assign({ id, workspace_id: WS, chat_id: 'all', tool: 'propose_stay', action: 'update', status: 'pending', target_table: 'bookings', target_id: 'b1', summary: 'Müller now leaves on 20 June',
  patch: { departure: '2027-06-20' }, warnings: [], result: null,
  card: { title: 'Change stay', confirm: 'Confirm change', subject: 'Familie Müller · Can Blau', rows: [{ key: 'departure', label: 'Leaves', type: 'date', old: '2027-06-19', new: '2027-06-20' }, { key: 'rent', label: 'Rent', type: 'money', old: 1000000, new: 1050050 }, { key: 'nights', label: 'Nights', type: 'int', old: 7, new: 8 }] } }, over || {});

let chat = () => ({ reply: 'ok' });
let rpc = {};          // fn -> (args) => result, for the functions a test cares about
const thread = [{ id: 'turn-old', at: '2026-11-28T10:00:00Z', user_id: USER.id, text: 'Paid 120 to the gardener, cash', attachment_path: null, reply: 'Here is the expense card.', question: null, status: 'done', error: null,
  proposals: [{ id: PID(0), tool: 'propose_expense', action: 'create', status: 'applied', summary: 'Gardener, €120 cash', warnings: [], patch: {}, result: { table: 'expenses', id: 'e1', after: { id: 'e1', workspace_id: WS, gross_cents: 12000 } },
    card: { title: 'New expense', confirm: 'Confirm expense', subject: 'Bob · 120.00 EUR', rows: [{ key: 'amount', label: 'Amount', type: 'money', old: null, new: 12000 }, { key: 'method', label: 'Paid by', type: 'enum', old: null, new: 'cash' }] } }] }];

const app = await bootApp({
  tables: { houses: [{ id: HOUSE, workspace_id: WS, name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74', sort_order: 0 }, { id: HOUSE2, workspace_id: WS, name: 'Villa Sol', short_name: 'Sol', accent: '#6F7A48', sort_order: 1 }],
    workspace_admin: [{ workspace_id: WS, assistant_v2: true, ai_monthly_cap_usd_cents: 2000 }],
    expenses: [{ id: 'e1', workspace_id: WS, house_id: HOUSE, category: 'garden', vendor: 'Bob', description: 'Garden', gross_cents: 12000, method: 'cash', date: '2026-11-28', deleted_at: null }] },
  chat: (body, n) => chat(body, n),
  rpc: (fn, args) => { if (fn === 'casa_schema_version') return 52; if (fn === 'assistant_thread') return args.p_chat === 'all' ? thread : []; return rpc[fn] ? rpc[fn](args) : undefined; }
});
after(() => app.close());
const cardFor = re => app.until(() => app.cards().find(c => re.test(c.textContent)), 'the card ' + re);
const toast = () => (app.$('.toast') || {}).textContent || '';
const calls = fn => app.log.rpc.filter(c => c.fn === fn);

test('the thread comes from the database: an earlier confirmed card shows Saved and can be undone', async () => {
  const c = await cardFor(/Gardener, €120 cash/);
  assert.match(c.textContent, /New expense/); assert.match(c.textContent, /Amount€120/); assert.match(c.textContent, /Paid byCash/);
  assert.match(c.querySelector('.outcome').textContent, /^Saved$/);
  assert.ok(app.cardButton(c, /Undo this/)); assert.ok(app.cardButton(c, /Open it/));
  assert.equal(app.cardButton(c, /Confirm/), undefined, 'a decided card has no Confirm button');
  assert.deepEqual(calls('assistant_thread')[0].args, { p_workspace: WS, p_chat: 'all', p_limit: 40 });
  assert.doesNotMatch(app.text(), /Nothing filed yet/, 'this is the new screen, not the old one');
});

test('a message goes to the Worker with the chat, the language and a request id; the card shows old and new values', async () => {
  chat = () => ({ __statusLines: ['Thinking…', 'Looking up stays…', 'Preparing a card…'], turnId: 'turn-1', reply: 'Here is the change to the Müller stay. Check it and confirm.', proposals: [stayCard(PID(1))] });
  await app.send('Make the Müller booking leave on the 20th, rent is 10,500.50');
  const body = app.log.chat[0];
  assert.deepEqual([body.workspaceId, body.chatId, body.text, body.lang, body.attachmentPath], [WS, 'all', 'Make the Müller booking leave on the 20th, rent is 10,500.50', 'en', undefined]);
  assert.match(body.clientTurnId, /^[0-9a-f-]{36}$/);
  assert.equal(body.today, undefined, 'the browser does not tell the Worker what day it is');
  const c = await cardFor(/Müller now leaves on 20 June/);
  assert.match(c.textContent, /Change stay/);
  assert.match(c.textContent, /LeavesSaturday 19 June 2027\s*Sunday 20 June 2027/, 'a date is written with its weekday and its year, old then new');
  assert.match(c.textContent, /Rent€10\.000\s*€10\.500,50/);
  assert.equal(c.querySelectorAll('s.was').length, 3);
  assert.ok(app.cardButton(c, /^Confirm change$/)); assert.ok(app.cardButton(c, /^Dismiss$/));
  assert.match(app.bubbles().join('|'), /Here is the change to the Müller stay/);
  assert.match(app.text(), /One card is waiting for you\. Nothing is saved until you confirm it\./);
  assert.doesNotMatch(c.textContent, /Saved/);
});

test('Confirm is one database call however fast it is tapped, and "Saved" appears only after the database answered', async () => {
  let release; const gate = new Promise(r => { release = r; });
  rpc.apply_proposal = async () => { await gate; return { ok: true, status: 'applied', result: { table: 'bookings', id: 'b1', after: { id: 'b1', workspace_id: WS, departure: '2027-06-20' }, changed: ['departure'] } }; };
  const c = await cardFor(/Müller now leaves on 20 June/);
  const btn = app.cardButton(c, /^Confirm change$/);
  app.click(btn); app.click(btn); app.click(btn);
  await sleep(120);
  assert.equal(calls('apply_proposal').length, 1, 'three taps, one call');
  assert.deepEqual(calls('apply_proposal')[0].args, { p_id: PID(1) });
  assert.doesNotMatch((await cardFor(/Müller now leaves/)).textContent, /Saved(?!…)/, 'not "Saved" while the database is still working');
  assert.match((await cardFor(/Müller now leaves/)).textContent, /Saving…/);
  release();
  await app.until(() => /Saved/.test((app.cards().find(x => /Müller now leaves/.test(x.textContent)).querySelector('.outcome') || {}).textContent || ''), 'Saved on the card');
  const done = await cardFor(/Müller now leaves/);
  assert.equal(app.cardButton(done, /^Confirm change$/), undefined);
  assert.ok(app.cardButton(done, /Undo this/));
  assert.deepEqual(app.log.writes, [], 'the browser wrote no record itself: the database function did');
  assert.doesNotMatch(app.text(), /card is waiting for you/);
});

test('Undo and Dismiss are database functions too; a card that went stale says so and is not saved', async () => {
  rpc.undo_proposal = () => ({ ok: true, status: 'undone' });
  app.click(app.cardButton(await cardFor(/Müller now leaves/), /Undo this/));
  await app.until(() => /Undone\. It is no longer in the records\./.test(app.text()), 'the undone line');
  assert.deepEqual(calls('undo_proposal').map(c => c.args), [{ p_id: PID(1) }]);

  chat = () => ({ turnId: 'turn-2', reply: 'Two cards.', proposals: [stayCard(PID(2), { summary: 'Card to dismiss' }), stayCard(PID(3), { summary: 'Card that went stale' })] });
  await app.send('two more changes');
  rpc.dismiss_proposal = () => ({ ok: true, status: 'dismissed' });
  app.click(app.cardButton(await cardFor(/Card to dismiss/), /^Dismiss$/));
  await app.until(() => /Dismissed\. Nothing was saved\./.test(app.text()), 'the dismissed line');
  rpc.apply_proposal = () => ({ ok: false, code: 'stale', status: 'expired', message: 'This changed since the card was made. Ask again.' });
  app.click(app.cardButton(await cardFor(/Card that went stale/), /^Confirm change$/));
  await app.until(() => /Not saved: this changed since the card was made\. Ask again\./.test(app.text()), 'the stale line');
  const stale = await cardFor(/Card that went stale/);
  assert.equal(stale.querySelector('.outcome').className, 'outcome expired');
  assert.equal(app.cardButton(stale, /Confirm|Undo/), undefined);
  assert.match(toast(), /This changed since the card was made/);
  assert.deepEqual(app.log.writes, []);
});

test('a question shows its options as buttons; a tap sends that option as the next message', async () => {
  chat = () => ({ turnId: 'turn-3', reply: '', question: { text: 'Which Smith booking do you mean?', options: ['James Smith · Can Blau · 8 to 15 May', 'Anna Smith · Villa Sol · 3 to 10 July'] } });
  await app.send('Move the Smith booking to leave on the 20th');
  const chip = await app.until(() => app.byText('.chip', /^Anna Smith/), 'the option button');
  assert.match(app.bubbles().join('|'), /Which Smith booking do you mean\?/);
  assert.equal(app.textarea().placeholder, 'Type your answer');
  chat = body => ({ turnId: 'turn-4', reply: 'Here is the card for Anna Smith.' });
  const before = app.log.chat.length;
  app.click(chip);
  await app.until(() => app.log.chat.length === before + 1, 'the answer to be sent');
  assert.equal(app.log.chat[before].text, 'Anna Smith · Villa Sol · 3 to 10 July');
  await app.until(() => /Here is the card for Anna Smith/.test(app.text()));
  assert.equal(app.byText('.chip', /^Anna Smith/), undefined, 'an answered question no longer offers its buttons');
});

test('when the assistant cannot be reached the words stay, and Retry sends the same request id', async () => {
  chat = () => ({ __status: 503, body: { error: 'The assistant is busy right now. Try again in a minute. Your words are kept.' } });
  const before = app.log.chat.length;
  await app.send('Got 500 from the Parkers');
  const retry = await app.until(() => app.byText('button', /^Retry$/), 'the Retry button');
  assert.match(app.text(), /The assistant is busy right now/);
  assert.match(app.bubbles().join('|'), /Got 500 from the Parkers/, 'his words are still on the screen');
  chat = () => ({ turnId: 'turn-5', reply: 'Whose stay is the 500 for?' });
  app.click(retry);
  await app.until(() => /Whose stay is the 500 for\?/.test(app.text()));
  assert.equal(app.log.chat.length, before + 2);
  assert.equal(app.log.chat[before + 1].clientTurnId, app.log.chat[before].clientTurnId, 'the same id, so the Worker can never run it twice');
  assert.equal(app.byText('button', /^Retry$/), undefined);
});

test('an invoice is stored first, then sent as a path; the browser sends no image and writes no expense', async () => {
  chat = body => ({ turnId: 'turn-6', reply: 'Here is the expense from the invoice.', proposals: [{ id: PID(4), tool: 'propose_expense', action: 'create', status: 'pending', summary: 'Endesa, €350,50', warnings: ['An expense of the same amount to Endesa on 2026-11-20 already exists. Check this is not the same one.'], patch: {}, result: null,
    card: { title: 'New expense', confirm: 'Confirm expense', subject: 'Endesa', rows: [{ key: 'amount', label: 'Amount', type: 'money', old: null, new: 35050 }, { key: 'iva_pct', label: 'IVA rate', type: 'percent', old: null, new: 2100 }, { key: 'receipt', label: 'Receipt', type: 'text', old: null, new: 'The photo is attached' }] } }] });
  const before = app.log.chat.length;
  await app.attach(new app.win.File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52])], 'endesa.pdf', { type: 'application/pdf' }));
  await app.until(() => app.log.chat.length === before + 1, 'the photo turn');
  const body = app.log.chat[before];
  assert.match(body.attachmentPath, new RegExp('^' + WS + '/receipts/.+\\.pdf$'));
  assert.ok(app.log.storage.some(k => k.endsWith(body.attachmentPath)), 'the file was stored before the Worker was called');
  assert.equal(body.image, undefined); assert.equal(body.text, '');
  const c = await cardFor(/Endesa, €350,50/);
  assert.match(c.textContent, /Amount€350,50/); assert.match(c.textContent, /IVA rate21%/);
  assert.match(c.querySelector('.unres').textContent, /already exists/);
  assert.deepEqual(app.log.writes, []);
});

test('a message card opens WhatsApp in the same tap; an export card makes the file from the records', async () => {
  chat = () => ({ turnId: 'turn-7', reply: 'The message is ready.', proposals: [{ id: PID(5), tool: 'propose_message', action: 'send', status: 'pending', summary: 'To-do list to Bob', warnings: [], result: null, patch: { to: '+34 611 222 333', channel: 'whatsapp', subject: '', body: 'Hi Bob\n• Trim the hedges' },
    card: { title: 'Message to send', confirm: 'Open and send', subject: 'Bob', rows: [{ key: 'to', label: 'To', type: 'text', old: null, new: 'Bob · +34 611 222 333' }, { key: 'body', label: 'Message', type: 'longtext', old: null, new: 'Hi Bob\n• Trim the hedges' }] } }] });
  await app.send('Send Bob his list');
  rpc.apply_proposal = () => ({ ok: true, status: 'applied', result: { table: null, id: null, after: null, payload: { to: '+34 611 222 333', channel: 'whatsapp', body: 'Hi Bob\n• Trim the hedges' } } });
  const opened = app.log.opened.length;
  app.click(app.cardButton(await cardFor(/To-do list to Bob/), /^Open and send$/));
  assert.equal(app.log.opened.length, opened + 1, 'opened in the tap itself, before the database answered');
  assert.equal(app.log.opened[opened], 'https://wa.me/34611222333?text=' + encodeURIComponent('Hi Bob\n• Trim the hedges'));
  await app.until(() => /Opened for you to send\./.test(app.text()));
  assert.equal(app.cardButton(await cardFor(/To-do list to Bob/), /Undo/), undefined, 'nothing was written, so there is nothing to undo');

  chat = () => ({ turnId: 'turn-8', reply: 'The export is ready to make.', proposals: [{ id: PID(6), tool: 'make_export', action: 'make', status: 'pending', summary: 'Expenses 2026', warnings: [], result: null, patch: { from: '2026-01-01', to: '2026-12-31', house_id: null },
    card: { title: 'For your accountant', confirm: 'Make the file', subject: '2026', rows: [{ key: 'period', label: 'Dates', type: 'text', old: null, new: '2026-01-01 to 2026-12-31' }] } }] });
  await app.send('Make the file for my accountant for 2026');
  rpc.apply_proposal = () => ({ ok: true, status: 'applied', result: { table: null, id: null, after: null, payload: { from: '2026-01-01', to: '2026-12-31', house_id: null, label: '2026' } } });
  app.click(app.cardButton(await cardFor(/Expenses 2026/), /^Make the file$/));
  await app.until(() => /1 rows in the file/.test(toast()), 'the file to be made from the one expense in 2026');
  await app.until(() => /The file is made\./.test(app.text()));
});

test('"This was wrong" stores a report with the turn and the card', async () => {
  rpc.assistant_report = () => ({ ok: true, id: 'r1' });
  const c = await cardFor(/To-do list to Bob/);
  app.click(app.cardButton(c, /^This was wrong$/));
  const box = await app.until(() => app.$('.sheet textarea'), 'the report box');
  box.value = 'It listed a job that was already done'; box.dispatchEvent(new app.win.Event('input', { bubbles: true }));
  await sleep(20);
  app.click(app.byText('.sheet button', /^Send the report$/));
  await app.until(() => calls('assistant_report').length === 1, 'the report');
  assert.deepEqual(calls('assistant_report')[0].args, { p: { workspace_id: WS, turn_id: 'turn-7', proposal_id: PID(5), note: 'It listed a job that was already done' } });
});

test('each villa has its own chat; an empty one offers three examples that fill the box and send nothing', async () => {
  app.click(app.byText('.pill', /^Sol$/));
  await app.until(() => app.$$('.example').length === 3, 'three examples');
  assert.deepEqual(calls('assistant_thread').slice(-1)[0].args, { p_workspace: WS, p_chat: HOUSE2, p_limit: 40 });
  assert.equal(app.cards().length, 0, 'the other chat\'s cards are not here');
  assert.match(app.$$('.example')[0].textContent, /^The Johnsons booked Villa Sol from 12 to 19 June for 8,000 euros$/);
  const before = app.log.chat.length;
  app.click(app.$$('.example')[1]);
  await sleep(60);
  assert.equal(app.textarea().value, 'I paid the gardener 120 in cash');
  assert.equal(app.log.chat.length, before, 'an example is not sent until he taps send');
  chat = () => ({ turnId: 'turn-9', reply: 'Here is the card.' });
  app.click(app.$('button[aria-label="Send"]'));
  await app.until(() => app.log.chat.length === before + 1);
  assert.equal(app.log.chat[before].chatId, HOUSE2, 'a message in a villa chat carries that villa');
});

test('a card shows while the assistant is still writing; a Confirm tapped then is kept when the answer arrives', async () => {
  let open; const gate = new Promise(r => { open = r; });
  const card = stayCard(PID(8), { chat_id: HOUSE2, action: 'create', target_id: null, summary: 'Parker, 1 to 8 August', patch: { guest_name: 'Parker' },
    card: { title: 'Booking', confirm: 'Confirm booking', subject: 'Parker · Villa Sol', rows: [{ key: 'arrival', label: 'Arrives', type: 'date', old: null, new: '2027-08-01' }, { key: 'departure', label: 'Leaves', type: 'date', old: null, new: '2027-08-08' }] } });
  // the Worker sends the card the moment it is stored; its last line (the closing words) comes only when the gate opens
  chat = () => ({ __early: [card], __gate: gate, turnId: 'turn-10', reply: 'Here is the booking for the Parkers. Check it and confirm.', proposals: [card] });
  rpc.apply_proposal = () => ({ ok: true, status: 'applied', result: { table: 'bookings', id: 'b9', after: { id: 'b9', workspace_id: WS, house_id: HOUSE2, guest_name: 'Parker', arrival: '2027-08-01', departure: '2027-08-08', status: 'option', payments: [], extras: [] } } });
  const before = calls('apply_proposal').length;
  await app.send('The Parkers booked 1 to 8 August');
  const c = await cardFor(/Parker, 1 to 8 August/);
  assert.ok(app.$('.typing'), 'the assistant is still working');
  assert.doesNotMatch(app.text(), /Here is the booking for the Parkers/, 'its closing words are not there yet');
  assert.match(c.textContent, /Arrives/); assert.ok(app.cardButton(c, /^Confirm booking$/), 'and the card can already be confirmed');
  app.click(app.cardButton(c, /^Confirm booking$/));
  await app.until(() => /^Saved$/.test(((app.cards().find(x => /Parker, 1 to 8 August/.test(x.textContent)) || { querySelector: () => null }).querySelector('.outcome') || {}).textContent || ''), 'Saved on the early card');
  open();
  await app.idle();
  await app.until(() => app.bubbles().includes('Here is the booking for the Parkers. Check it and confirm.'), 'the closing words');
  const mine = app.cards().filter(x => /Parker, 1 to 8 August/.test(x.textContent));
  assert.equal(mine.length, 1, 'one card, not one early and one final');
  assert.match(mine[0].querySelector('.outcome').textContent, /^Saved$/, 'the answer that arrived later did not turn it back into a waiting card');
  assert.equal(app.cardButton(mine[0], /^Confirm booking$/), undefined);
  assert.equal(calls('apply_proposal').length, before + 1, 'saved once');
  assert.deepEqual(app.log.writes, [], 'and still only through the database function');
});

// Found by a first-time-owner test (2 December 2026): switching villa while the assistant works put that turn and its
// card into the other villa's chat; after a broken answer, Retry and "Change it" took away cards already on screen.
test('switching villa while the assistant works: the turn stays out of the other villa\'s chat', async () => {
  let open; const gate = new Promise(r => { open = r; });
  const card = stayCard(PID(7), { chat_id: 'all', action: 'create', target_id: null, summary: 'Gardener at Can Blau, €120', patch: {}, card: { title: 'Expense', confirm: 'Confirm expense', subject: 'Gardener · Can Blau', rows: [] } });
  chat = () => ({ __gate: gate, turnId: 'turn-20', reply: 'Here is the expense.', proposals: [card] });
  app.click(app.byText('.pills .pill', /^All villas$/)); await sleep(80);
  await app.send('Paid the gardener 120 at Can Blau');
  app.click(app.byText('.pills .pill', /^Sol$/)); await sleep(80);
  open(); await sleep(150);
  assert.ok(!app.cards().some(c => /Gardener at Can Blau/.test(c.textContent)), 'Villa Sol\'s chat does not show the Can Blau turn');
  assert.ok(!/Paid the gardener 120 at Can Blau/.test(app.text()));
  app.click(app.byText('.pills .pill', /^All villas$/)); await sleep(80);
});

test('after a broken answer, Retry and "Change it" keep the cards already on screen', async () => {
  const card = stayCard(PID(6), { chat_id: 'all', action: 'create', target_id: null, summary: 'Pedro garden €120', patch: {}, card: { title: 'Expense', confirm: 'Confirm expense', subject: 'Pedro', rows: [] } });
  let n = 0;
  // the card line arrives, then the stream ends with a failure (as when the Worker stops half way)
  chat = () => (++n <= 2 ? { __early: [card], status: 502, error: 'The assistant stopped before it answered.' } : { reply: 'ok' });
  await app.send('Paid Pedro 120 for the garden');
  await app.until(() => app.byText('button', /^Retry$/), 'Retry');
  await app.until(() => app.cards().some(c => /Pedro garden €120/.test(c.textContent)), 'the card that came before the failure');
  const seen = () => app.cards().some(c => /Pedro garden €120/.test(c.textContent));
  app.click(app.byText('button', /^Retry$/));
  await app.until(() => n >= 2, 'the second try sent'); await sleep(60);
  await app.until(() => app.byText('button', /^Change it$/), 'Retry again');
  assert.ok(seen(), 'the card is still there after Retry');
  app.click(app.byText('button', /^Change it$/)); await sleep(80);
  assert.ok(!app.byText('button', /^Retry$/), 'the failed message is gone from the box');
  assert.ok(seen(), 'a card that was on screen is still there');
  const c = app.cards().find(x => /Pedro garden €120/.test(x.textContent));
  assert.ok(app.cardButton(c, /^Confirm expense$/), 'with its Confirm button');
});

// Found by the review of 2 December 2026 (evals/results/deposit-chat-review-2026-12-02.json, findings E1 and E2).
const PIDE = n => '00000000-0000-4000-8000-0000000000e' + n;
const expenseCard = (id, summary) => stayCard(id, { chat_id: 'all', tool: 'propose_expense', action: 'create', target_table: 'expenses', target_id: null, summary, patch: {}, card: { title: 'Expense', confirm: 'Confirm expense', subject: summary, rows: [] } });
const outcomeOf = re => { const c = app.cards().find(x => re.test(x.textContent)); return c ? ((c.querySelector('.outcome') || {}).textContent || '(waiting)') : '(not on screen)'; };

test('E1: a card confirmed after a broken answer stays when he sends a new message instead of Retry or "Change it"', async () => {
  app.click(app.byText('.pills .pill', /^All villas$/)); await sleep(80);
  rpc.apply_proposal = a => ({ ok: true, status: 'applied', result: { table: 'expenses', id: 'e-' + a.p_id.slice(-2), after: { id: 'e-' + a.p_id.slice(-2), workspace_id: WS, gross_cents: 12000 } } });
  chat = () => ({ __early: [expenseCard(PIDE(1), 'Rafa garden €130')], status: 502, error: 'The assistant stopped before it answered.' });
  await app.send('Paid Rafa 130 for the garden');
  await app.until(() => app.byText('button', /^Retry$/) && app.cards().some(c => /Rafa garden €130/.test(c.textContent)), 'Retry and the card');
  app.click(app.cardButton(app.cards().find(c => /Rafa garden €130/.test(c.textContent)), /^Confirm expense$/));
  await app.until(() => /^Saved$/.test(outcomeOf(/Rafa garden €130/)), 'Saved');
  chat = () => ({ turnId: 'turn-e1', reply: 'Here is the pool card.', proposals: [expenseCard(PIDE(2), 'Pool man €80')] });
  await app.send('And the pool man 80');
  await app.until(() => app.cards().some(c => /Pool man €80/.test(c.textContent)), 'the second card'); await sleep(60);
  assert.equal(outcomeOf(/Rafa garden €130/), 'Saved', 'the saved card and its Undo are still on screen');
  assert.ok(app.cardButton(app.cards().find(c => /Rafa garden €130/.test(c.textContent)), /Undo/));
});

test('E2: a card confirmed while the answer was still coming keeps Saved across a switch of villa and back', async () => {
  let open; const gate = new Promise(r => { open = r; });
  chat = () => ({ __early: [expenseCard(PIDE(3), 'Chef Toni €400')], __gate: gate, turnId: 'turn-e2', reply: 'Here is the chef.', proposals: [expenseCard(PIDE(3), 'Chef Toni €400')] });
  await app.send('The chef Toni cost 400');
  await app.until(() => app.cards().some(c => /Chef Toni €400/.test(c.textContent)), 'the early card');
  app.click(app.cardButton(app.cards().find(c => /Chef Toni €400/.test(c.textContent)), /^Confirm expense$/));
  await app.until(() => /^Saved$/.test(outcomeOf(/Chef Toni €400/)), 'Saved on the early card');
  app.click(app.byText('.pills .pill', /^Sol$/)); await sleep(80);
  app.click(app.byText('.pills .pill', /^All villas$/)); await sleep(80);
  open(); await app.idle(); await sleep(100);
  const mine = app.cards().filter(c => /Chef Toni €400/.test(c.textContent));
  assert.equal(mine.length, 1);
  assert.equal(outcomeOf(/Chef Toni €400/), 'Saved', 'not a waiting card again');
  assert.equal(app.cardButton(mine[0], /^Confirm expense$/), undefined);
});
