// A scripted stand-in for the Claude API, for deterministic tests of the Worker's loop and guards.
// It answers POST /v1/messages with whatever the test's handler returns, records every request, and refuses what
// claude-sonnet-5-5 refuses (temperature, forced tool choice, a thinking field it does not take, prefill),
// so a request shape that the real model would reject fails here too.
import http from 'node:http';

let seq = 0;
export const text = (t, usage) => msg([{ type: 'text', text: t }], 'end_turn', usage);
export const use = (name, input) => ({ type: 'tool_use', id: 'toolu_' + (++seq), name, input });
export const calls = (list, said, usage) => msg((said ? [{ type: 'text', text: said }] : []).concat(list), 'tool_use', usage);
export const thinking = () => ({ type: 'thinking', thinking: '', signature: 'sig-' + (++seq) });
export function msg(content, stop, usage) {
  return { id: 'msg_' + (++seq), type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content, stop_reason: stop || 'end_turn', stop_sequence: null,
    usage: Object.assign({ input_tokens: 900, output_tokens: 60, cache_creation_input_tokens: 0, cache_read_input_tokens: 6000 }, usage || {}) };
}

export async function startFakeAnthropic(handler) {
  const requests = [];
  const state = { handler: handler || (() => text('ok')) };
  const server = http.createServer((req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', async () => {
      const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'request-id': 'req_test' }); res.end(JSON.stringify(body)); };
      const bad = message => send(400, { type: 'error', error: { type: 'invalid_request_error', message } });
      if (req.method !== 'POST' || !req.url.startsWith('/v1/messages')) return send(404, { type: 'error', error: { type: 'not_found_error', message: 'not found' } });
      let body; try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return bad('invalid JSON'); }
      requests.push({ url: req.url, headers: req.headers, body });
      // what claude-sonnet-5-5 rejects
      for (const k of ['temperature', 'top_p', 'top_k']) if (body[k] !== undefined) return bad(k + ' is not supported for this model.');
      if (body.tool_choice && ['any', 'tool'].includes(body.tool_choice.type)) return bad('tool_choice: type "tool" and "any" are not supported for this model.');
      if (body.thinking && !['adaptive', 'between_tools'].includes(body.thinking.type)) return bad('thinking.type is not supported for this model.');
      if (!Array.isArray(body.messages) || !body.messages.length) return bad('messages: at least one message is required');
      if (body.messages[0].role !== 'user') return bad('messages: first message must use the "user" role');
      if (body.messages[body.messages.length - 1].role === 'assistant') return bad('This model does not support assistant message prefill.');
      for (const t of body.tools || []) if (t.strict && (t.input_schema.additionalProperties !== false)) return bad('tools: strict tools need additionalProperties: false');
      // The first live call (14 December 2026) was refused with exactly this for our 10 strict tools, so the new assistant
      // answered nothing. Casa OS sends none (site/assistant/registry.js); a strict tool coming back fails every chat test.
      if ((body.tools || []).some(t => t.strict)) return bad('The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools.');
      // a test can make the reading schema refused the same way (state.refuseFormat), to check the photo reader's fallback
      if (state.refuseFormat && body.output_config && body.output_config.format) return bad('The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools.');
      // tool_result blocks must answer the tool_use blocks of the message before, all in one user message
      for (let i = 1; i < body.messages.length; i++) {
        const prev = body.messages[i - 1], cur = body.messages[i];
        const uses = prev.role === 'assistant' && Array.isArray(prev.content) ? prev.content.filter(b => b.type === 'tool_use').map(b => b.id) : [];
        if (uses.length) { const got = cur.role === 'user' && Array.isArray(cur.content) ? cur.content.filter(b => b.type === 'tool_result').map(b => b.tool_use_id) : []; if (uses.some(id => !got.includes(id))) return bad('messages.' + i + ': tool_use ids were found without tool_result blocks immediately after'); }
      }
      try {
        const out = await state.handler(body, requests.length, req);
        if (out && out.__status) return send(out.__status, out.body);
        send(200, out);
      } catch (e) { send(500, { type: 'error', error: { type: 'api_error', message: String(e && e.stack || e) } }); }
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: 'http://127.0.0.1:' + server.address().port, requests, set: h => { state.handler = h; requests.length = 0; }, refuseFormat: on => { state.refuseFormat = !!on; }, close: () => new Promise(r => server.close(r)) };
}

// helpers for scripted models: read the tool results the Worker sent back in the last message
export const lastResults = body => { const m = body.messages[body.messages.length - 1]; return Array.isArray(m.content) ? m.content.filter(b => b.type === 'tool_result') : []; };
export const lastUserText = body => { for (let i = body.messages.length - 1; i >= 0; i--) { const m = body.messages[i]; if (m.role !== 'user') continue; if (typeof m.content === 'string') return m.content; const t = m.content.filter(b => b.type === 'text').map(b => b.text).join('\n'); if (t) return t; } return ''; };
// every "id <uuid>" in a tool result, in order
export const idsIn = textOrBlock => { const t = typeof textOrBlock === 'string' ? textOrBlock : (typeof textOrBlock.content === 'string' ? textOrBlock.content : JSON.stringify(textOrBlock.content)); return [...t.matchAll(/\bid ([0-9a-f]{8}-[0-9a-f-]{27}|[A-Za-z0-9_-]{2,40})\b/g)].map(m => m[1]); };
