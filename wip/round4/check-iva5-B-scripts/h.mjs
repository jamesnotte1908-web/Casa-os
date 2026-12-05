// shared harness: the real Worker /ai/intake of <treeRoot> (process.argv[2]), only the model played
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2];
const imp = p => import(pathToFileURL(path.join(root, p)).href);
const { fakeNet, call, intakeBody, toolReply } = await imp('tests/helpers/worker.mjs');
export const stateDraft = body => { for (const m of body.messages || []) for (const p of (typeof m.content === 'string' ? [{ text: m.content }] : m.content || [])) { const t = p && p.text || ''; const at = t.indexOf('Draft so far: '); if (at < 0 || !t.startsWith('[STATE]')) continue; const i = at + 14; let d = 0, s = false; for (let j = i; j < t.length; j++) { const ch = t[j]; if (s) { if (ch === '\\') j++; else if (ch === '"') s = false; continue; } if (ch === '"') s = true; else if (ch === '{') d++; else if (ch === '}' && --d === 0) return JSON.parse(t.slice(i, j + 1)); } } return null; };
const toolName = body => body && body.tools && body.tools[0] && body.tools[0].name;
const IMAGE = { mime: 'image/jpeg', data: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==' };
export const base = { vendor: 'Obras SL', category: 'maintenance_repairs', house_id: 'h1', date: '2026-11-20', method: 'transfer', invoice_number: 'OB-1', description: 'Works' };
async function turn(mode, words, change, extra, more) {
  const net = fakeNet({ model: body => {
    if (toolName(body) !== 'file_record') return toolReply({ candidates: [] });
    const d = stateDraft(body);
    const fields = change == null ? null : typeof change === 'function' ? change(d) : mode === 'complete' ? Object.assign({}, d || {}, change) : change;
    return toolReply(Object.assign({ kind: 'create_expense', revises_draft: true, reply: '', summary: 'Obras', done: true, confidence: 0.95, fields, field_sources: [], unresolved: [] }, more || {}));
  } });
  try { const r = await call('/ai/intake', intakeBody(words, extra || {})); if (r.status !== 200) throw new Error(JSON.stringify(r.json)); return r.json; } finally { net.restore(); }
}
const nul = x => x === undefined ? null : x;
export const split = p => p && p.fields ? [nul(p.fields.amount), nul(p.fields.net), nul(p.fields.vat), nul(p.fields.vat_pct)] : null;
export function chat(mode) {
  let last = null; const thread = [];
  const say = async (words, change, o) => {
    o = o || {}; thread.push({ role: 'user', text: words });
    const extra = Object.assign({ messages: thread.slice() }, last ? { state: o.state || last.state } : {}, o.tap ? { answerField: last.state.field || 'amount', answerValue: o.tap } : {}, o.image ? { image: IMAGE } : {}, o.body || {});
    last = await turn(mode, words, change, extra, o.more);
    thread.push({ role: 'assistant', text: last.proposal.question ? last.proposal.question.text : '(showed a card to confirm: ' + (last.proposal.summary || '') + ')' });
    return last.proposal;
  };
  return { say, state: () => last.state, last: () => last, setState: s => { last = Object.assign({}, last, { state: s }); } };
}
const q = p => p.question ? ' Q:' + p.question.text + ' [' + (p.question.options || []).map(o => o.id).join(',') + ']' : '';
const un = p => (p.unresolved || []).length ? ' UN:' + JSON.stringify(p.unresolved) : '';
export const show = (mode, l, p) => console.log(mode.padEnd(8), l.padEnd(70), JSON.stringify(split(p)) + q(p) + un(p));
export const r121 = Object.assign({ amount: 121, net: 100, vat: 21, vat_pct: 21 }, base);
export const r1210 = Object.assign({ amount: 1210, net: 1000, vat: 210, vat_pct: 21 }, base);
