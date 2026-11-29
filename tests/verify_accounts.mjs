// Renders the app's own Accounts screen with one made-up booking and prints the summary rows.
// Usage: node verify_net.mjs /path/to/site-folder
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const site = path.resolve(process.argv[2]);
const u = f => pathToFileURL(path.join(site, f)).href;

// minimal browser stand-ins so the modules can load
const store = new Map();
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} });
globalThis.document = Object.assign(el(), { documentElement: el(), body: el(), head: el(), createElement: el, getElementById: () => null });
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
globalThis.CASA_CONFIG = { SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'test-key', WORKER_URL: 'https://example.invalid' };

const { default: renderToString } = await import('preact-render-to-string');
const { html } = await import(u('h.js') + '?vmud6uo9u');
const lib = await import(u('lib.js') + '?vmud6uo9u');
const { Accounts } = await import(u('screens.js'));

const T = lib.today(); const m = T.slice(0, 7);
const S = {
  activeHouse: 'all', canWrite: false,
  houses: [{ id: 'h1', name: 'Can Blau', short_name: 'Blau', accent: '#2F5D74' }],
  agencies: [{ id: 'a1', name: 'White Angel', commission_bps: 1500 }],
  bookings: [{
    id: 'b1', house_id: 'h1', guest_name: 'Familia Ricci', status: 'confirmed', friend: false, agency_id: 'a1',
    arrival: m + '-10', departure: m + '-17', rent_cents: 1000000, commission_bps: 1500, commission_cents: 150000,
    payments: [
      { id: 'p1', label: 'Deposit', amount: 300000, received: m + '-01' },
      { id: 'p2', label: 'Balance', amount: 700000, received: m + '-08' },
    ],
  }],
  expenses: [{ id: 'e1', house_id: 'h1', category: 'pool', vendor: 'Antonio', description: 'Pool', gross_cents: 50000, date: m + '-05' }],
};
const out = renderToString(html`<${Accounts} S=${S} open=${() => {}} toast=${() => {}} />`);
const text = out.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const i = text.indexOf('Income booked');
console.log('Made-up month: one €10,000 stay, 15% commission, €10,000 received in two payments, €500 expense.');
console.log('True result: 10,000 - 1,500 - 500 = €8,000');
console.log('Accounts screen shows: ' + text.slice(i, i + 150));
process.exit(0); // the database client keeps timers alive, so end the run here
