// A small Supabase stand-in for tests: the REAL Postgres (with row-level security) behind the three HTTP
// routes the Worker and the new chat screen use. Calls run exactly the way PostgREST runs them:
// one transaction per request, `set local role`, and the caller's JWT claims in request.jwt.claims.
//
//   const stack = await startStack({ name: 'sql', sql: MIGRATIONS });
//   const owner = await stack.createUser({ email: 'owner@test', name: 'Olive Owner' });
//   const totals = await stack.rpc(owner.token, 'get_totals', { p_workspace: ws, p_from: '2026-01-01', p_to: '2026-12-31' });
//
// Routes:  POST /rest/v1/rpc/<function>   named arguments as JSON, like supabase.rpc()
//          GET  /auth/v1/user             the user behind a bearer token
//          POST|GET /storage/v1/object/<bucket>/<path>   upload and download, checked against storage.objects policies
// Anything else answers 501 with a clear message, so a missing piece can never pass silently.
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, dropDatabase, adminPool, apiPool, databaseName } from './pg.mjs';
import { sign, verify } from './jwt.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sqlFile = f => ({ file: path.join(ROOT, f) });
// the local database: the LIVE layout as observed on 29 November 2026 (sql/schema-observed.sql; a test compares it
// with what live returned), then every migration in order
// A Supabase project gives a new table either to everyone (the old default: what live still had on 30 November 2026,
// and what tests/stack/supabase-shim.sql sets up) or to nobody (the default since 30 October 2026, changelog 45329).
// The migrations must come out the same under both. Tests run under the stricter one unless CASA_DEFAULTS=live is set;
// tests/live-defaults.test.mjs runs the database tests a second time with it.
export const DEFAULTS = process.env.CASA_DEFAULTS === 'live' ? 'live' : 'strict';
export const BASELINE = ['sql/schema-observed.sql'].concat(DEFAULTS === 'strict' ? ['tests/stack/supabase-defaults-2026-10-30.sql'] : []).map(sqlFile);
export const MIGRATION_FILES = ['005_members_guard', '007_security_deposit', '008_house_closed', '010_helpers', '020_status', '030_contacts', '040_totals', '050_assistant_tables', '051_assistant_read', '052_assistant_write', '060_access', '061_admin'];
export const migrations = (upTo) => MIGRATION_FILES.filter(f => !upTo || f <= upTo).map(f => sqlFile('sql/migrations/' + f + '.sql'));

class HttpError extends Error { constructor(status, body) { super(body.message || String(status)); this.status = status; this.body = body; } }

export async function startStack({ name, sql } = {}) {
  const dbName = (name || 'stack') + '_' + process.pid;
  await createDatabase(dbName, { sql: sql || BASELINE.concat(migrations()) });
  const admin = await adminPool(dbName);
  // live has one storage bucket, "files"; the baseline describes tables and rules, the bucket is made here
  await admin.query("insert into storage.buckets (id, name) values ('files', 'files') on conflict do nothing").catch(() => {});
  const api = await apiPool(dbName);
  const secret = crypto.randomBytes(32).toString('hex');
  const anonKey = 'sb_publishable_test_' + crypto.randomBytes(6).toString('hex');
  const files = new Map(); // "<bucket>/<path>" -> { bytes, type }
  const requests = [];

  const claimsOf = token => { try { return verify(token, secret); } catch (e) { return null; } };
  const mintToken = (claims, o) => sign(Object.assign({ aud: 'authenticated', role: 'authenticated' }, claims), secret, { expiresIn: (o && o.expiresIn) || 3600 });

  // run fn(client) as the caller: one transaction, the caller's role and claims, rolled back on error
  async function asCaller(claims, fn) {
    const role = claims && claims.role === 'authenticated' ? 'authenticated' : 'anon';
    const client = await api.connect();
    try {
      await client.query('begin');
      await client.query('set local role ' + role);
      await client.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.jwt.claim.role', $3, true)", [JSON.stringify(claims || { role: 'anon' }), (claims && claims.sub) || '', role]);
      const out = await fn(client);
      await client.query('commit');
      return out;
    } catch (e) { await client.query('rollback').catch(() => {}); throw e; } finally { client.release(); }
  }

  // function name -> [{ name, type }] for argument conversion (json arguments are sent as JSON text)
  let fnCache = null;
  async function fnArgs(fn) {
    if (!fnCache) {
      const r = await admin.query(`select p.proname, coalesce(p.proargnames, '{}') as names, coalesce((select array_agg(format_type(t, null) order by ord) from unnest(p.proargtypes) with ordinality x(t, ord)), '{}') as types
                                   from pg_proc p where p.pronamespace = 'public'::regnamespace`);
      fnCache = new Map();
      for (const row of r.rows) { const list = fnCache.get(row.proname) || []; list.push(row.names.slice(0, row.types.length).map((n, i) => ({ name: n, type: row.types[i] }))); fnCache.set(row.proname, list); }
    }
    return fnCache.get(fn) || null;
  }
  async function callRpc(claims, fn, args) {
    if (!/^[a-z_][a-z0-9_]*$/.test(fn)) throw new HttpError(404, { code: 'PGRST202', message: 'Could not find the function public.' + fn + ' in the schema cache' });
    const overloads = await fnArgs(fn);
    const keys = Object.keys(args || {});
    const sig = overloads && overloads.find(o => keys.every(k => o.some(a => a.name === k)));
    if (!sig) throw new HttpError(404, { code: 'PGRST202', message: 'Could not find the function public.' + fn + '(' + keys.join(', ') + ') in the schema cache', details: null, hint: null });
    const params = keys.map(k => { const t = sig.find(a => a.name === k).type; const v = args[k]; return v !== null && v !== undefined && /^jsonb?$/.test(t) ? JSON.stringify(v) : v; });
    const text = 'select public.' + fn + '(' + keys.map((k, i) => '"' + k + '" := $' + (i + 1) + '::' + sig.find(a => a.name === k).type).join(', ') + ') as r';
    try {
      return await asCaller(claims, async c => (await c.query(text, params)).rows[0].r);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      const status = e.code === '42501' ? (claims && claims.sub ? 403 : 401) : /^(23505|23503)$/.test(e.code || '') ? 409 : e.code === '42883' ? 404 : 400;
      throw new HttpError(status, { code: e.code || 'XX000', message: e.message, details: e.detail || null, hint: e.hint || null });
    }
  }

  const readBody = req => new Promise((resolve, reject) => { const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); const origin = req.headers.origin;
    const cors = { 'Access-Control-Allow-Origin': origin || '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, prefer, x-client-info, accept-profile, content-profile, x-upsert, range', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS', Vary: 'Origin' };
    const send = (status, body, headers) => { requests.push({ method: req.method, path: url.pathname, status }); res.writeHead(status, Object.assign({ 'Content-Type': 'application/json' }, cors, headers || {})); res.end(body === undefined ? '' : Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    try {
      if (req.method === 'OPTIONS') return send(204);
      const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const claims = bearer && bearer !== anonKey ? claimsOf(bearer) : null;
      if (bearer && bearer !== anonKey && !claims) return send(401, { code: 'PGRST301', message: 'JWT invalid or expired' });
      if (url.pathname === '/auth/v1/user' && req.method === 'GET') {
        if (!claims) return send(401, { message: 'invalid JWT' });
        const u = (await admin.query('select id, email, raw_user_meta_data from auth.users where id = $1', [claims.sub])).rows[0];
        return u ? send(200, { id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', user_metadata: u.raw_user_meta_data || {} }) : send(401, { message: 'user not found' });
      }
      const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([^/]+)$/);
      if (rpc && req.method === 'POST') {
        const raw = await readBody(req); const out = await callRpc(claims, rpc[1], raw.length ? JSON.parse(raw.toString('utf8')) : {});
        return out === null || out === undefined ? send(204) : send(200, out);
      }
      const obj = url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/);
      if (obj) {
        const bucket = obj[1], name = decodeURIComponent(obj[2]), key = bucket + '/' + name;
        if (!claims) return send(400, { statusCode: '401', error: 'Unauthorized', message: 'no token' });
        if (req.method === 'POST') {
          const bytes = await readBody(req);
          try { await asCaller(claims, c => c.query('insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)', [bucket, name, claims.sub])); }
          catch (e) { return send(400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }); }
          files.set(key, { bytes, type: req.headers['content-type'] || 'application/octet-stream' });
          return send(200, { Key: key });
        }
        if (req.method === 'GET') {
          const seen = await asCaller(claims, async c => (await c.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, name])).rowCount);
          const f = files.get(key);
          if (!seen || !f) return send(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
          return send(200, f.bytes, { 'Content-Type': f.type, 'Content-Length': String(f.bytes.length) });
        }
      }
      return send(501, { code: 'TEST501', message: 'tests/stack/mini.mjs does not serve ' + req.method + ' ' + url.pathname });
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, e.body);
      return send(500, { code: 'XX000', message: String(e && e.message || e) });
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port;

  return {
    url, anonKey, admin, requests, files, database: databaseName(dbName), mintToken,
    async createUser({ email, name }) {
      const r = await admin.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [email, JSON.stringify({ full_name: name || email })]);
      const id = r.rows[0].id;
      return { id, email, name: name || email, token: mintToken({ sub: id, email }) };
    },
    // call a function as a user, without HTTP. Throws an Error with .code, .hint, .status on failure.
    async rpc(token, fn, args) {
      try { return await callRpc(token ? claimsOf(token) : null, fn, args || {}); }
      catch (e) { if (e instanceof HttpError) { const err = new Error(e.body.message); Object.assign(err, e.body, { status: e.status }); throw err; } throw e; }
    },
    // run SQL as a signed-in user, under row-level security: what a form does through the table API
    async sqlAs(token, text, params) { return asCaller(token ? claimsOf(token) : null, c => c.query(text, params || [])); },
    // put a file in storage as a user (the same row-level security check as a real upload)
    async putFile(token, bucket, name, bytes, type) {
      const claims = claimsOf(token);
      await asCaller(claims, c => c.query('insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)', [bucket, name, claims.sub]));
      files.set(bucket + '/' + name, { bytes: Buffer.from(bytes), type: type || 'application/octet-stream' });
    },
    sql: (text, params) => admin.query(text, params),
    async close() {
      await new Promise(r => server.close(r));
      await api.end().catch(() => {}); await admin.end().catch(() => {});
      await dropDatabase(dbName).catch(() => {});
    }
  };
}
