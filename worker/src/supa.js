// Casa OS Worker: talking to Supabase with the CALLER's token, so row-level security decides what he can see or do.
// The Worker holds no service key. It trusts nothing from the browser except this token and the text.

export class SupaError extends Error {
  constructor(status, body) { super((body && body.message) || ('Supabase returned ' + status)); this.status = status; this.code = body && body.code; this.hint = body && body.hint; }
}

const headers = (env, token, more) => Object.assign({ apikey: env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, more || {});

// Who is this token? Asked of the Auth server (one request). Null when the token is missing, expired or forged.
export async function verifyToken(env, token) {
  if (!token) return null;
  const r = await fetch(env.SUPABASE_URL + '/auth/v1/user', { headers: headers(env, token) });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  return u && u.id ? u : null;
}

// Call a database function as the caller. Returns its JSON result (null for void).
export async function rpc(env, token, fn, args) {
  const r = await fetch(env.SUPABASE_URL + '/rest/v1/rpc/' + fn, { method: 'POST', headers: headers(env, token), body: JSON.stringify(args || {}) });
  if (r.status === 204) return null;
  const text = await r.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch (e) { body = { message: text.slice(0, 300) }; }
  if (!r.ok) throw new SupaError(r.status, body);
  return body;
}

// Download a stored file as the caller (storage policies apply). Returns { bytes: Uint8Array, type }.
export async function downloadFile(env, token, bucket, path, maxBytes) {
  const r = await fetch(env.SUPABASE_URL + '/storage/v1/object/authenticated/' + bucket + '/' + path.split('/').map(encodeURIComponent).join('/'), { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new SupaError(r.status, { message: 'The file could not be read from storage.' });
  const declared = Number(r.headers.get('Content-Length') || 0);
  if (maxBytes && declared > maxBytes) throw new SupaError(413, { message: 'That file is too large.' });
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (maxBytes && bytes.length > maxBytes) throw new SupaError(413, { message: 'That file is too large.' });
  return { bytes, type: (r.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase() };
}

export function toBase64(bytes) {
  let s = ''; const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) s += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  return btoa(s);
}
