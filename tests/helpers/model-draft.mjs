// The chat on live (/ai/intake) shows the model the draft so far in its [STATE] prompt (worker/worker.js) and asks it,
// for an answer or a correction, to return "the complete <kind> with that field filled" or "the complete draft with
// the change". A model that does as it is told repeats the card's total in every later message. Tests of the chat play
// the model both ways (4/24, round 3: round 2 played only the changed fields and missed it):
// 'complete': the [STATE] draft with his change; 'changed': his change alone.
export const MODES = ['complete', 'changed'];
const textsOf = body => (body && body.messages || []).flatMap(m => typeof m.content === 'string' ? [m.content] : (m.content || []).map(p => p && p.text).filter(Boolean));
// the draft the [STATE] prompt shows the model ("Draft so far: {...}. Decide what the last message IS"), or null
export function stateDraft(body) {
  for (const t of textsOf(body)) {
    const at = t.indexOf('Draft so far: '); if (at < 0 || !t.startsWith('[STATE]')) continue;
    const i = at + 'Draft so far: '.length; let depth = 0, str = false;
    for (let j = i; j < t.length; j++) {
      const ch = t[j];
      if (str) { if (ch === '\\') j++; else if (ch === '"') str = false; continue; }
      if (ch === '"') str = true; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) return JSON.parse(t.slice(i, j + 1));
    }
  }
  return null;
}
// the fields the model returns: in 'complete', the [STATE] draft (when there is one) with the change; null stays null
export const played = (mode, body, change) => change == null ? null : mode === 'complete' ? Object.assign({}, stateDraft(body) || {}, change) : change;
