// Review of 14 December 2026: a failed save showed the server's own words in English ("Load failed" in Safari offline),
// on the name question and in Settings. Both now say it in the person's language.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { bootApp, USER, sleep } from './helpers/app.mjs';

let down = true;
const app = await bootApp({
  tab: 'today', noShell: true, lang: 'fr',
  user: Object.assign({}, USER, { user_metadata: { full_name: 'Ibiza James Notte' } }),
  net: async (url, init) => { if (down && /\/auth\/v1\/user/.test(url) && (init.method || 'GET').toUpperCase() === 'PUT') return new Response(JSON.stringify({ msg: 'Load failed' }), { status: 500, headers: { 'Content-Type': 'application/json' } }); }
});
after(() => app.close());
const type = async (input, value) => { input.value = value; input.dispatchEvent(new app.win.Event('input', { bubbles: true })); await sleep(30); };

test('the name question: a failed save says so in French, and Continue works again', async () => {
  const input = await app.until(() => app.$('.auth input[aria-label="Votre prénom"]'), 'the name question in French');
  await type(input, 'Jaume');
  const go = () => app.byText('.auth button', /^Continuer$/);
  await app.until(() => go() && !go().disabled, 'Continuer ready');
  app.click(go());
  await app.until(() => /Impossible d'enregistrer\. Réessayez\./.test(app.text()), 'the message in French: ' + app.text().slice(0, 300));
  assert.doesNotMatch(app.text(), /Load failed/);
  assert.ok(!go().disabled, 'he can try again');
  down = false;
  app.click(go());
  await app.until(() => app.$('.shell'), 'the app after the second try');
});

test('Settings: a failed save says so in French', async () => {
  down = true;
  app.click(app.byText('button', /^Réglages$/));
  const input = await app.until(() => app.$('.full input[aria-label="Votre prénom"]'), 'the name in Réglages');
  await type(input, 'Jaume B');
  const save = [...input.parentElement.querySelectorAll('button')].find(b => !b.disabled);
  assert.ok(save, 'Save is ready');
  app.click(save);
  await app.until(() => /Impossible d'enregistrer\. Réessayez\./.test(app.text()), 'the message in French');
  assert.doesNotMatch(app.text(), /Load failed/);
});
