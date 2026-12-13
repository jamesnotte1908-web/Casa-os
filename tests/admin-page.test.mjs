// The Admin page (James, 13 December 2026: "an admin page where I can add who's allowed onto the app ... a dashboard
// of seeing how much everyone spends"). Settings offers it only when the database says this login is an admin; the
// page reads admin_overview and changes things only through the admin_* functions, each asked of the database.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, sleep } from './helpers/app.mjs';

const WS2 = '00000000-0000-4000-8000-0000000000e2';
let isAdmin = false, failNext = null, slow = 0, failOverview = false;
const overview = () => ({
  month: '2026-12',
  spend: { month_microusd: 16_750_000, last_month_microusd: 7_000_000, calls: 41, by_kind: { chat: 12_000_000, photo: 3_500_000, transcribe: 250_000, legacy: 1_000_000 } },
  accounts: [
    { id: 'ws-big', name: 'Ibiza villas', owner_email: 'owner@casa.test', villas: 3, people: 2, new_assistant: true, cap_cents: 2000, spent_microusd: 19_990_001, messages: 120, failed: 2, last_active: '2026-12-12T10:00:00Z', created_at: '2026-11-01T10:00:00Z' },
    { id: WS2, name: 'A very long workspace name for the layout', owner_email: 'someone.with.a.very.long.address.indeed@example-company.co.uk', villas: 1, people: 1, new_assistant: true, cap_cents: 5000, spent_microusd: 0, messages: 0, failed: 0, last_active: null, created_at: '2026-12-10T10:00:00Z' }],
  invites: [
    { email: 'client@example.com', note: 'met at the fair', created_at: '2026-12-01T10:00:00Z', used_at: '2026-12-02T10:00:00Z', max_workspaces: 2, workspaces: 1 },
    { email: 'later@example.com', note: null, created_at: '2026-12-11T10:00:00Z', used_at: null, max_workspaces: 2, workspaces: 0 }],
  admins: ['boss@casa.test']
});
const app = await bootApp({ tab: 'today', rpc: async (fn, args) => {
  if (fn === 'casa_schema_version') return 61;
  if (fn === 'casa_is_admin') return isAdmin;
  if (fn === 'admin_overview') return isAdmin && !failOverview ? overview() : { __status: isAdmin ? 503 : 403, body: { code: isAdmin ? 'PGRST000' : '42501', message: isAdmin ? 'Load failed' : 'Only an admin of Casa OS can see this.' } };
  if (fn.startsWith('admin_')) {
    if (slow) await sleep(slow);
    if (failNext) { const m = failNext; failNext = null; return { __status: 400, body: { code: '23514', message: m } }; }
    return fn === 'admin_remove_invite' ? true : {};
  }
  return undefined;
} });
after(() => app.close());

const calls = fn => app.log.rpc.filter(c => c.fn === fn);
const toast = () => (app.$('.toast') || {}).textContent || '';
// the screen draws the typed value one frame later; a tap before that would read the old one
const type = async (el, v) => { el.value = v; el.dispatchEvent(new app.win.Event('input', { bubbles: true })); await sleep(30); };
const sheet = () => app.$$('.scrim .sheet').pop();
const inSheet = re => [...(sheet() ? sheet().querySelectorAll('button') : [])].find(b => re.test(b.textContent.trim()));
const openSettings = async () => { app.click(app.byText('button', /^Settings$/)); await app.until(() => app.byText('.full button', /^Sign out$/), 'Settings'); };
const closeSettings = async () => { app.click(app.byText('.full button', /^Done$/)); await app.until(() => !app.$('.full'), 'Settings closed'); };
const page = () => app.$('.full.admin');
const row = (cls, re) => [...page().querySelectorAll('.row.' + cls)].find(r => re.test(r.textContent));

test('Settings offers the Admin page only to an admin', async () => {
  await openSettings();
  await app.until(() => calls('casa_is_admin').length === 1, 'Settings asking the database');
  await sleep(50);
  assert.doesNotMatch(app.text(), /Open the admin page/, 'not an admin: no Admin card');
  await closeSettings();
  isAdmin = true;
  await openSettings();
  await app.until(() => app.byText('.full button', /^Open the admin page$/), 'the Admin card for an admin');
});

test('the page: spend this month and last month, by kind, every account with its limit, the invitations and the admins', async () => {
  app.click(app.byText('.full button', /^Open the admin page$/));
  await app.until(() => page() && /Assistant spend/.test(page().textContent), 'the Admin page');
  const t = page().textContent.replace(/\s+/g, ' ');
  assert.match(t, /This month, all accounts\$16\.75/); assert.match(t, /Last month\$7\.00/);
  assert.match(t, /Chat\$12\.00/); assert.match(t, /Photos of documents\$3\.50/); assert.match(t, /Voice \(Google\)\$0\.25/); assert.match(t, /Old assistant\$1\.00/);
  assert.match(t, /41 calls to the models this month/);
  const links = [...page().querySelectorAll('a.ext')].map(a => a.getAttribute('href'));
  assert.deepEqual(links, ['https://console.anthropic.com/settings/billing', 'https://aistudio.google.com/usage'], 'where to see the credit left');
  assert.match(t, /Accounts · 2/);
  const big = row('acct', /Ibiza villas/);
  assert.match(big.textContent, /owner@casa\.test · 3 villas · 2 people/);
  // $19.990001 is shown as $20.00, rounded up as the limit counts it (the assistant stops at $20.00), never as $19.99
  assert.match(big.textContent, /\$20\.00 of \$20\.00 this month · 120 messages · 2 failed/);
  assert.match(big.querySelector('.meter i').getAttribute('style'), /width: ?100%/); assert.ok(big.querySelector('.meter i').classList.contains('hot'), 'at the limit: red');
  assert.match(row('acct', /very long workspace/).textContent, /\$0\.00 of \$50\.00 this month · 0 messages/);
  assert.match(row('acct', /very long workspace/).textContent, /Not used yet/);
  assert.match(row('invite', /client@example\.com/).textContent, /met at the fair/);
  assert.match(row('invite', /client@example\.com/).textContent, /1 of 2 workspaces set up/);
  assert.match(row('invite', /later@example\.com/).textContent, /Not set up yet/);
  assert.match(t, /Adminsboss@casa\.test/);
  assert.doesNotMatch(t, /Sign out/, 'the page replaces Settings');
});

test('invite someone: the address goes to the database, the list is read again, the toast comes after the answer', async () => {
  const before = calls('admin_overview').length;
  const [email, note] = page().querySelectorAll('.form input');
  await type(email, '  New.Client@Example.com '); await type(note, ' my neighbour ');
  app.click(app.byText('.full.admin button', /^Invite$/));
  await app.until(() => /Invited: new\.client@example\.com/.test(toast()), 'the toast');
  assert.deepEqual(calls('admin_set_invite').pop().args, { p_email: 'New.Client@Example.com', p_note: 'my neighbour', p_max: null });
  await app.until(() => calls('admin_overview').length === before + 1, 'the page loading again');
  assert.equal(page().querySelectorAll('.form input')[0].value, '', 'the form is empty again');

  failNext = 'new row for relation "invites" violates check constraint "invites_email_plain"';
  await type(page().querySelectorAll('.form input')[0], 'bob@x');
  app.click(app.byText('.full.admin button', /^Invite$/));
  await app.until(() => /does not look like an email address/.test(toast()), 'the refusal in plain words');
  assert.equal(page().querySelectorAll('.form input')[0].value, 'bob@x', 'what he typed stays, to correct it');
});

test('one more or one fewer workspace for an invitation', async () => {
  app.click(row('invite', /later@example\.com/).querySelector('button[aria-label="One more"]'));
  await app.until(() => calls('admin_set_invite').some(c => c.args.p_max === 3), 'the call');
  assert.deepEqual(calls('admin_set_invite').pop().args, { p_email: 'later@example.com', p_note: null, p_max: 3 });
  await app.until(() => /later@example\.com: 3 workspaces allowed/.test(toast()), 'the toast');
  await sleep(30);
  app.click(row('invite', /client@example\.com/).querySelector('button[aria-label="One fewer"]'));
  await app.until(() => calls('admin_set_invite').some(c => c.args.p_max === 1), 'the call');
  assert.deepEqual(calls('admin_set_invite').pop().args, { p_email: 'client@example.com', p_note: null, p_max: 1 });
});

test('a quick second tap while a change is being saved sends nothing more, and says why', async () => {
  slow = 250;
  const before = calls('admin_set_invite').length;
  const plus = () => row('invite', /later@example\.com/).querySelector('button[aria-label="One more"]');
  app.click(plus()); app.click(plus());
  await app.until(() => /still being saved/.test(toast()), 'the second tap answered');
  await app.until(() => /later@example\.com: 3 workspaces allowed/.test(toast()), 'the first one saved');
  assert.equal(calls('admin_set_invite').length, before + 1, 'one call, not two with the same number');
  slow = 0;
  await sleep(40);
});

test('removing an invitation that the database refuses keeps the question open and says so', async () => {
  app.click([...row('invite', /later@example\.com/).querySelectorAll('button')].find(b => /^Remove$/.test(b.textContent.trim())));
  await app.until(() => sheet() && /Remove this invitation\?/.test(sheet().textContent), 'the question');
  failNext = 'Only an admin of Casa OS can do this.';
  app.click(inSheet(/^Yes, remove it$/));
  await app.until(() => /Only an admin of Casa OS can see this page/.test(toast()), 'the refusal');
  assert.ok(sheet() && /Remove this invitation\?/.test(sheet().textContent), 'the question is still open');
  app.click(inSheet(/^Keep it$/));
  await app.until(() => !sheet(), 'closed');
  await sleep(40);
});

test('removing an invitation asks first; "Keep it" changes nothing', async () => {
  app.click([...row('invite', /later@example\.com/).querySelectorAll('button')].find(b => /^Remove$/.test(b.textContent.trim())));
  await app.until(() => sheet() && /Remove this invitation\?/.test(sheet().textContent), 'the question');
  assert.match(sheet().textContent, /later@example\.com/); assert.match(sheet().textContent, /stays theirs/);
  app.click(inSheet(/^Keep it$/));
  await app.until(() => !sheet(), 'closed'); await sleep(40);
  const removes = calls('admin_remove_invite').length;
  app.click([...row('invite', /later@example\.com/).querySelectorAll('button')].find(b => /^Remove$/.test(b.textContent.trim())));
  await app.until(() => sheet(), 'the question again');
  app.click(inSheet(/^Yes, remove it$/));
  await app.until(() => calls('admin_remove_invite').length === removes + 1, 'the call');
  assert.deepEqual(calls('admin_remove_invite').pop().args, { p_email: 'later@example.com' });
  await app.until(() => !sheet(), 'the question closes once the database said yes');
  await app.until(() => /Invitation removed: later@example\.com/.test(toast()), 'the toast');
});

test('the monthly limit of an account: typed in dollars, sent in cents, and kept between $0 and $1000', async () => {
  app.click(row('acct', /Ibiza villas/).querySelector('button'));
  await app.until(() => sheet() && /Monthly limit · Ibiza villas/.test(sheet().textContent), 'the limit sheet');
  const input = sheet().querySelector('input');
  assert.equal(input.value, '20', 'it starts at the current limit');
  await type(input, '5000');
  app.click(inSheet(/^Save limit$/));
  await app.until(() => /between \$0 and \$1000/.test(toast()), 'refused before any call');
  assert.equal(calls('admin_set_cap').length, 0);
  await type(sheet().querySelector('input'), '35,50');
  app.click(inSheet(/^Save limit$/));
  await app.until(() => calls('admin_set_cap').length === 1, 'the call');
  assert.deepEqual(calls('admin_set_cap')[0].args, { p_workspace: 'ws-big', p_cap_cents: 3550 });
  await app.until(() => !sheet() && /Monthly limit saved: \$35\.50/.test(toast()), 'saved, after the database answered');
});

test('when the page cannot load, it says so and Try again loads it', async () => {
  app.click(app.byText('.full.admin button', /^Back$/));
  await app.until(() => app.byText('.full button', /^Open the admin page$/), 'Settings');
  failOverview = true;
  app.click(app.byText('.full button', /^Open the admin page$/));
  await app.until(() => page() && app.byText('.full.admin button', /^Try again$/), 'the error with Try again');
  failOverview = false;
  app.click(app.byText('.full.admin button', /^Try again$/));
  await app.until(() => /Assistant spend/.test(page().textContent) && !app.byText('.full.admin button', /^Try again$/), 'the page loaded');
});

test('Back returns to Settings', async () => {
  app.click(app.byText('.full.admin button', /^Back$/));
  await app.until(() => app.byText('.full button', /^Sign out$/), 'Settings again');
  assert.ok(!page());
});
