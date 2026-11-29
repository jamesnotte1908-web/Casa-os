// Minimal browser stand-ins so the site's modules can be imported and rendered in Node.
// Usage: import { site, renderText } from './helpers/site.mjs'; const { Accounts } = await site('screens.js');
import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SITE = path.join(ROOT, 'site');
// the version stamp the site's own imports use; importing with the same stamp gives the same module instances
export const STAMP = (readFileSync(path.join(SITE, 'index.html'), 'utf8').match(/app\.js\?(v[a-z0-9]+)/) || [])[1] || '';

const store = new Map();
globalThis.localStorage = globalThis.localStorage || {
  getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: k => { store.delete(k); }, clear: () => store.clear(),
  key: i => [...store.keys()][i], get length() { return store.size; }
};
const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, appendChild() {}, remove() {}, click() {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} });
if (!globalThis.document) globalThis.document = Object.assign(el(), { documentElement: el(), body: el(), head: el(), createElement: el, getElementById: () => null });
if (!globalThis.window) globalThis.window = globalThis;
if (!globalThis.matchMedia) globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
if (!globalThis.CASA_CONFIG) globalThis.CASA_CONFIG = { SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'test-key', WORKER_URL: 'https://example.invalid' };

// import a site module the way the site itself does (same ?v stamp); files in site/assistant/ carry no stamp
export function site(file) {
  const stamped = STAMP && !file.startsWith('assistant/') ? '?' + STAMP : '';
  return import(pathToFileURL(path.join(SITE, file)).href + stamped);
}
export const read = file => readFileSync(path.join(ROOT, file), 'utf8');

// render a component to plain text (tags stripped, whitespace collapsed)
export async function renderText(component, props) {
  const { default: renderToString } = await import('preact-render-to-string');
  const { html } = await site('h.js');
  const out = renderToString(html`<${component} ...${props} />`);
  return out.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
