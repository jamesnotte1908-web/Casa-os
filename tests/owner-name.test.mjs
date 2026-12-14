// The name the app calls him is the one he types (James, 14 December 2026: the app took the first word of his Google name
// or email and greeted him as "Ibiza"). Asked once after sign-in while there is none; Settings changes it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, USER, sleep } from './helpers/app.mjs';

const app = await bootApp({ tab: 'today', noShell: true, user: Object.assign({}, USER, { email: 'jamesnotteibiza@example.com', user_metadata: { full_name: 'Ibiza James Notte' } }) });
after(() => app.close());
const type = async (input, value) => { input.value = value; input.dispatchEvent(new app.win.Event('input', { bubbles: true })); await sleep(30); };
const hero = () => ((app.$('.hero-title') || {}).textContent || '').trim();

test('no name typed yet: asked once after sign-in with the Google first name filled in; he changes it; the app calls him by it', async () => {
  const input = await app.until(() => app.$('.auth input[aria-label="Your name"]'), 'the name question');
  assert.ok(!app.$('.shell'), 'asked before the app opens');
  assert.equal(input.value, 'Ibiza', 'the first name on his Google account, never the email (James: "auto fills it out")');
  const go = () => app.byText('.auth button', /^Continue$/);
  assert.ok(!go().disabled, 'filled in: Continue takes it as it is');
  await type(input, '');
  assert.ok(go().disabled, 'emptied: Continue does nothing');
  await type(input, '   ');
  assert.ok(go().disabled, 'spaces are no name');
  await type(input, ' James ');
  app.click(go());
  await app.until(() => app.$('.shell'), 'the app');
  assert.deepEqual(app.log.auth.map(b => b.data), [{ display_name: 'James' }], 'kept with his login, trimmed');
  await app.until(() => /, James$/.test(hero()), 'Today greets him: ' + hero());
  assert.doesNotMatch(app.text(), /Ibiza/);
});

test('Settings shows the name and changes it; Today follows', async () => {
  app.click(app.byText('button', /^Settings$/));
  const input = await app.until(() => app.$('.full input[aria-label="Your name"]'), 'the name in Settings');
  assert.equal(input.value, 'James');
  const save = () => [...input.parentElement.querySelectorAll('button')].find(b => /^Save$/.test(b.textContent.trim()));
  assert.ok(save().disabled, 'unchanged: nothing to save');
  await type(input, 'Jaume');
  assert.ok(!save().disabled);
  app.click(save());
  await app.until(() => app.log.auth.length === 2, 'saved');
  assert.deepEqual(app.log.auth[1].data, { display_name: 'Jaume' });
  app.click(app.byText('.full button', /^Done$/));
  await app.until(() => /, Jaume$/.test(hero()), 'Today with the new name: ' + hero());
});
