// Casa OS Worker: the one place that calls Claude for the new assistant. Built for claude-sonnet-5-5:
//   - no temperature, top_p or top_k; no forced tool choice; no prefill; no thinking field (each is a 400 there)
//   - depth is set with output_config.effort
//   - content is read by block type by the caller; thinking blocks are passed back unchanged inside a turn
//   - stop_reason "refusal" and "max_tokens" are reported to the caller before any content is used
// Official SDK, manual loop (the loop lives in chat.js because it stores proposals and can end on a question).
import Anthropic from '@anthropic-ai/sdk';

export const DEFAULT_MODEL = 'claude-sonnet-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

// US dollars per million tokens = millionths of a dollar per token. Checked 29 November 2026; re-check when a model changes.
const PRICES = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.10 },
  'claude-sonnet-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.20 },
  'claude-sonnet-4-6': { input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.30 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 }
};
const priceFor = model => PRICES[model] || PRICES[Object.keys(PRICES).find(k => String(model || '').startsWith(k))] || PRICES[DEFAULT_MODEL];

// One usage record per model call: token counts and what it cost, in millionths of a dollar.
export function usageOf(model, usage) {
  const u = usage || {}; const p = priceFor(model);
  const row = { model, input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0, cache_read_tokens: u.cache_read_input_tokens || 0, cache_write_tokens: u.cache_creation_input_tokens || 0 };
  row.cost_microusd = Math.ceil(row.input_tokens * p.input + row.output_tokens * p.output + row.cache_read_tokens * p.cacheRead + row.cache_write_tokens * p.cacheWrite);
  return row;
}

let fallbacksRefused = false; // once the API refuses the fallback beta, stop sending it for the life of this isolate

export function client(env) {
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 2, timeout: Number(env.ANTHROPIC_TIMEOUT_MS) || 60000 });   // ANTHROPIC_TIMEOUT_MS: set only by evals/standin.mjs, where the answers are slow
}

// params: { model, system, messages, tools?, effort?, max_tokens?, format? }. Returns the API message.
export async function callClaude(env, params) {
  const api = client(env);
  const body = { model: params.model, max_tokens: params.max_tokens || 16000, system: params.system, messages: params.messages };
  const output = {}; if (params.effort) output.effort = params.effort; if (params.format) output.format = params.format;
  if (Object.keys(output).length) body.output_config = output;
  if (params.tools && params.tools.length) { body.tools = params.tools; body.tool_choice = { type: 'auto' }; }
  if (params.cacheTail) body.cache_control = { type: 'ephemeral' }; // the growing end of the conversation, on top of the fixed breakpoint
  // Server-side fallback: if a safety classifier declines a request by mistake, the API retries it on the previous Sonnet
  // inside the same call. On by default; set ANTHROPIC_FALLBACKS=off to send plain requests.
  const wantFallback = (env.ANTHROPIC_FALLBACKS || 'default') !== 'off' && !fallbacksRefused && /^claude-sonnet-5-5/.test(params.model);
  if (wantFallback) {
    try { return await api.beta.messages.create(Object.assign({}, body, { betas: [FALLBACK_BETA], fallbacks: 'default' })); }
    catch (e) {
      if (!(e instanceof Anthropic.BadRequestError) || !/fallback|beta/i.test(e.message || '')) throw e;
      fallbacksRefused = true; // this account or platform does not take the beta: carry on without it
    }
  }
  return api.messages.create(body);
}

// The API refuses a schema it cannot compile into a grammar ("The compiled grammar is too large", 14 December 2026).
// The docs give a second wording for the same limit: "Schema is too complex for compilation".
export const grammarRefused = e => e instanceof Anthropic.BadRequestError && /grammar|too complex for compilation/i.test(String(e.message || ''));

// Errors from the API, turned into something the owner can read. Most specific first.
export function describeApiError(e) {
  if (e instanceof Anthropic.RateLimitError) return { status: 503, busy: true };
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { status: 500, message: 'The assistant is not set up correctly (API key).' };
  if (e instanceof Anthropic.BadRequestError) return { status: 502, message: 'The assistant could not process that request.' };
  if (e instanceof Anthropic.APIConnectionError) return { status: 503, busy: true };
  if (e instanceof Anthropic.APIError) return e.status >= 500 ? { status: 503, busy: true } : { status: 502, message: 'The assistant returned an error.' };
  return null;
}
