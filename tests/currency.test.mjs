// Fix 22: the currency switch only swapped the symbol (no conversion), so a €1,000 booking read as "$1,000".
// It is hidden until the currency decision is settled, and every amount shows euros whatever was chosen before.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { site, renderText } from './helpers/site.mjs';

const lib = await site('lib.js');
const { Settings } = await site('forms.js');
after(() => setTimeout(() => process.exit(process.exitCode || 0), 50).unref());

test('amounts are always shown in euros, even if another currency was picked earlier', () => {
  for (const c of ['USD', 'GBP', 'CHF', 'EUR']) {
    localStorage.setItem('casa.currency', c);
    assert.equal(lib.fmt(123456), '€1.234,56', c);
    assert.equal(lib.fmt(800000), '€8.000', c);
  }
  localStorage.removeItem('casa.currency');
});

test('Settings no longer offers a currency switch', async () => {
  const S = { role: 'owner', canWrite: true, ws: { id: 'w1', owner_id: 'u1' }, user: { id: 'u1', email: 'o@example.com' },
    houses: [], bookings: [], expenses: [], tasks: [], members: [], agencies: [], facts: [], memories: [], ailog: [], house_default_tasks: [] };
  const text = await renderText(Settings, { S, onClose: () => {}, toast: () => {} });
  assert.match(text, /Language/);
  assert.doesNotMatch(text, /Currency|Pound|Dollar|CHF/);
});
