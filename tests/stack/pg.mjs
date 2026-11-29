// tests/stack/pg.mjs
//
// Cluster and database management for the local test stack. Everything runs on the PostgreSQL
// server that is already installed on this machine; nothing is downloaded.
//
//   bootstrap()                 one-time setup of the casa_admin and authenticator login roles
//   createDatabase(name, opts)  drop + create a test database, apply the Supabase shim, then SQL
//   dropDatabase(name)          drop it again
//   runSql(target, sources)     run SQL files or strings with readable error positions
//
// Test databases are always named casa_test_<name>, so these functions can never drop anything
// else. One database per test file lets `node --test` run the files in parallel.
//
// Connection settings: 127.0.0.1:5432 by default, CASA_PG_HOST / CASA_PG_PORT override them.
// Generated passwords and the JWT signing secret live in tests/stack/.state/ (gitignored).

import pg from 'pg';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, openSync, closeSync, unlinkSync, statSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');

export const STATE_DIR = path.join(HERE, '.state');
const STATE_FILE = path.join(STATE_DIR, 'stack.json');
const LOCK_FILE = path.join(STATE_DIR, 'bootstrap.lock');
const SHIM_FILE = path.join(HERE, 'supabase-shim.sql');

export const PG_HOST = process.env.CASA_PG_HOST || '127.0.0.1';
export const PG_PORT = Number(process.env.CASA_PG_PORT || process.env.PGPORT || 5432);
export const ADMIN_ROLE = 'casa_admin';
export const API_LOGIN_ROLE = 'authenticator';
export const DB_PREFIX = 'casa_test_';

// Any 64-bit constant works; every process must use the same one. Advisory locks are scoped to a
// database, so the lock is always taken in the shared maintenance database "postgres".
const SHIM_LOCK_KEY = 4_815_162_342;

// ---------------------------------------------------------------------------------------------
// Result types for the admin pool
// ---------------------------------------------------------------------------------------------
// node-postgres returns bigint as a string and date as a JS Date at local midnight. Tests compare
// rows with what the API returns (JSON numbers, 'YYYY-MM-DD'), so the admin pool follows that:
// bigint becomes a number when it is a safe integer, date stays the text Postgres sent.
const INT8_OID = 20;
const DATE_OID = 1082;
const adminTypes = {
  getTypeParser(oid, format) {
    if (format !== 'binary') {
      if (oid === INT8_OID) return (v) => (v === null ? null : Number.isSafeInteger(Number(v)) ? Number(v) : v);
      if (oid === DATE_OID) return (v) => v;
    }
    return pg.types.getTypeParser(oid, format);
  },
};

// ---------------------------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------------------------
function portAnswers(timeoutMs = 1500) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: PG_HOST, port: PG_PORT });
    const done = (ok) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

const isRoot = () => typeof process.getuid === 'function' && process.getuid() === 0;

/** Make sure the PostgreSQL server accepts connections; start the cluster when we are root. */
export async function ensureServer() {
  if (await portAnswers()) return;
  const [version, cluster] = (process.env.CASA_PG_CLUSTER || '16 main').split(/\s+/);
  if (!isRoot()) {
    throw new Error(
      `tests/stack: PostgreSQL does not answer on ${PG_HOST}:${PG_PORT} and this process is not root, ` +
      `so it cannot start it. Start it first: pg_ctlcluster ${version} ${cluster} start`,
    );
  }
  try {
    execFileSync('pg_ctlcluster', [version, cluster, 'start'], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    // exit status 2 means "already running"; anything else is reported below if the port stays shut
    if (e.status !== 2 && e.code === 'ENOENT') {
      throw new Error('tests/stack: PostgreSQL is down and pg_ctlcluster is not installed; start the server by hand.');
    }
  }
  for (let i = 0; i < 100; i++) {
    if (await portAnswers(500)) return;
    await sleep(150);
  }
  throw new Error(`tests/stack: started cluster ${version}/${cluster} but ${PG_HOST}:${PG_PORT} still does not answer.`);
}

// ---------------------------------------------------------------------------------------------
// State file and one-time bootstrap
// ---------------------------------------------------------------------------------------------
function readState() {
  try {
    const state = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    return state && state.adminPassword && state.authenticatorPassword && state.jwtSecret ? state : null;
  } catch {
    return null;
  }
}

function writeState(state) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  const tmp = `${STATE_FILE}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, STATE_FILE); // atomic: readers see the old file or the new one, never half of it
}

async function canLogin(user, password) {
  const client = new pg.Client({ host: PG_HOST, port: PG_PORT, user, password, database: 'postgres', connectionTimeoutMillis: 5000 });
  client.on('error', () => {});
  try {
    await client.connect();
    await client.query('select 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

const stateWorks = async (state) =>
  Boolean(state) && (await canLogin(ADMIN_ROLE, state.adminPassword)) && (await canLogin(API_LOGIN_ROLE, state.authenticatorPassword));

/** Cross-process lock, so parallel test files do not bootstrap at the same time. */
async function withBootstrapLock(fn) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      closeSync(openSync(LOCK_FILE, 'wx'));
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        if (Date.now() - statSync(LOCK_FILE).mtimeMs > 30_000) unlinkSync(LOCK_FILE); // left by a crashed run
      } catch { /* the holder just released it */ }
      if (Date.now() > deadline) throw new Error(`tests/stack: timed out waiting for ${LOCK_FILE}`);
      await sleep(50);
    }
  }
  try {
    return await fn();
  } finally {
    try { unlinkSync(LOCK_FILE); } catch { /* already gone */ }
  }
}

/** Run a psql script as the postgres superuser over the unix socket (peer authentication). */
function psqlAsPostgres(script) {
  const psqlArgs = ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-p', String(PG_PORT), '-d', 'postgres', '-f', '-'];
  let command;
  let args;
  if (isRoot()) {
    command = 'runuser';
    args = ['-u', 'postgres', '--', 'psql', ...psqlArgs];
  } else if (os.userInfo().username === 'postgres') {
    command = 'psql';
    args = psqlArgs;
  } else {
    throw new Error(
      'tests/stack: the one-time database bootstrap needs root (or the postgres OS user) to create the ' +
      `${ADMIN_ROLE} role. Run once as root: node tests/stack/pg.mjs bootstrap`,
    );
  }
  try {
    execFileSync(command, args, { input: script, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (e) {
    const stderr = e.stderr ? e.stderr.toString().trim() : e.message;
    throw new Error(`tests/stack: bootstrap through "${command} ... psql" failed: ${stderr}`);
  }
}

let bootstrapPromise = null;

/**
 * Make sure the two login roles exist and their passwords match the state file.
 * Returns { host, port, adminUser, adminPassword, authenticatorPassword, jwtSecret }.
 * The slow path (psql as postgres) runs only on first use, or when the state file was deleted.
 */
export function bootstrap() {
  bootstrapPromise ??= doBootstrap().catch((e) => { bootstrapPromise = null; throw e; });
  return bootstrapPromise;
}

async function doBootstrap() {
  await ensureServer();
  let state = readState();
  if (!(await stateWorks(state))) {
    state = await withBootstrapLock(async () => {
      let current = readState();
      if (await stateWorks(current)) return current; // another process finished while we waited
      // Random local secrets. The JWT secret survives a re-bootstrap, the passwords are re-set.
      current = {
        version: 1,
        note: 'Generated by tests/stack/pg.mjs for the local test database only. Not a real secret. Safe to delete.',
        adminPassword: randomBytes(24).toString('hex'),
        authenticatorPassword: randomBytes(24).toString('hex'),
        jwtSecret: (current && current.jwtSecret) || randomBytes(48).toString('hex'),
      };
      writeState(current);
      // Passwords are hex, so they are safe inside psql's quoted variables.
      psqlAsPostgres([
        `\\set admin_pw '${current.adminPassword}'`,
        `\\set api_pw '${current.authenticatorPassword}'`,
        `select 'create role ${ADMIN_ROLE} login superuser' where not exists (select 1 from pg_roles where rolname = '${ADMIN_ROLE}') \\gexec`,
        `alter role ${ADMIN_ROLE} with login superuser password :'admin_pw';`,
        `alter role ${ADMIN_ROLE} set search_path = "$user", public, extensions;`,
        `select 'create role ${API_LOGIN_ROLE} login noinherit' where not exists (select 1 from pg_roles where rolname = '${API_LOGIN_ROLE}') \\gexec`,
        `alter role ${API_LOGIN_ROLE} with login noinherit password :'api_pw';`,
        '',
      ].join('\n'));
      if (!(await stateWorks(current))) {
        throw new Error(
          `tests/stack: bootstrap ran, but ${ADMIN_ROLE} still cannot log in on ${PG_HOST}:${PG_PORT} with a password. ` +
          'Check pg_hba.conf: host connections from 127.0.0.1 must use scram-sha-256 or md5.',
        );
      }
      return current;
    });
  }
  return {
    host: PG_HOST,
    port: PG_PORT,
    adminUser: ADMIN_ROLE,
    adminPassword: state.adminPassword,
    authenticatorPassword: state.authenticatorPassword,
    jwtSecret: state.jwtSecret,
  };
}

// ---------------------------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------------------------
/** Full database name for a short test name ("ops" -> "casa_test_ops"). */
export function databaseName(name) {
  const short = String(name || '').startsWith(DB_PREFIX) ? String(name).slice(DB_PREFIX.length) : String(name || '');
  if (!/^[a-z0-9][a-z0-9_]{0,40}$/.test(short)) {
    throw new Error(`tests/stack: invalid database name "${name}". Use lower-case letters, digits and "_" (max 41 characters).`);
  }
  return DB_PREFIX + short;
}

const quoteIdent = (name) => '"' + String(name).replace(/"/g, '""') + '"';

function adminConfig(state, database) {
  return { host: state.host, port: state.port, user: ADMIN_ROLE, password: state.adminPassword, database, types: adminTypes };
}

async function adminClient(database) {
  const client = new pg.Client(adminConfig(await bootstrap(), database));
  client.on('error', () => {}); // e.g. the database is dropped under an idle connection
  await client.connect();
  return client;
}

/** A pool logged in as casa_admin (superuser: bypasses row-level security). */
export async function adminPool(database, { max = 4 } = {}) {
  const pool = new pg.Pool({ ...adminConfig(await bootstrap(), databaseName(database)), max, idleTimeoutMillis: 5000, allowExitOnIdle: true });
  pool.on('error', () => {});
  return pool;
}

/** A pool logged in as authenticator, the role the gateway uses for every API request. */
export async function apiPool(database, { max = 6 } = {}) {
  const state = await bootstrap();
  const pool = new pg.Pool({
    host: state.host, port: state.port, user: API_LOGIN_ROLE, password: state.authenticatorPassword,
    database: databaseName(database), max, idleTimeoutMillis: 5000, allowExitOnIdle: true,
  });
  pool.on('error', () => {});
  return pool;
}

// ---------------------------------------------------------------------------------------------
// Running SQL with readable errors
// ---------------------------------------------------------------------------------------------
/**
 * Turn one entry of a `sql: [...]` list into { name, text }.
 * Accepted: a URL or path of a .sql file, { file }, { sql, name }, or a string of SQL.
 * A string counts as a file path when it ends in ".sql" and has no newline and no semicolon.
 */
export function resolveSqlSource(source, index = 0) {
  const fromFile = (file) => {
    const asPath = file instanceof URL ? fileURLToPath(file) : String(file);
    const candidates = path.isAbsolute(asPath) ? [asPath] : [path.resolve(process.cwd(), asPath), path.resolve(REPO_ROOT, asPath)];
    const found = candidates.find((p) => existsSync(p));
    if (!found) throw new Error(`tests/stack: SQL file not found: ${asPath} (looked in ${candidates.join(', ')})`);
    return { name: path.relative(REPO_ROOT, found) || found, text: readFileSync(found, 'utf8') };
  };
  if (source instanceof URL) return fromFile(source);
  if (source && typeof source === 'object') {
    if (typeof source.text === 'string' && source.name) return source; // already resolved
    if (source.file) return fromFile(source.file);
    if (typeof source.sql === 'string') return { name: source.name || `sql[${index}]`, text: source.sql };
  }
  if (typeof source === 'string') {
    if (/\.sql$/i.test(source.trim()) && !/[\n;]/.test(source)) return fromFile(source.trim());
    return { name: `sql[${index}]`, text: source };
  }
  throw new Error(`tests/stack: sql[${index}] must be a file path, a URL, { file }, { sql, name } or a string of SQL.`);
}

/** Line and column (both 1-based) of a 1-based character position, as Postgres reports it. */
function lineAndColumn(text, position) {
  // Postgres counts characters (code points), JavaScript strings count UTF-16 units.
  const before = Array.from(text).slice(0, Math.max(0, position - 1)).join('');
  const lines = before.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

export class SqlError extends Error {
  constructor(message, fields) {
    super(message);
    this.name = 'SqlError';
    Object.assign(this, fields);
  }
}

/**
 * Split a script into statements at top-level semicolons. Understands quoted strings, quoted
 * identifiers, dollar-quoted bodies and comments. Used only to find out WHICH statement failed
 * when Postgres reports no position; scripts are always executed whole.
 * Returns [{ text, offset }] where offset is the UTF-16 index of the statement in the script.
 */
export function splitStatements(script) {
  const statements = [];
  let start = 0;
  let i = 0;
  const n = script.length;
  const push = (end) => {
    const raw = script.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    if (raw.trim()) statements.push({ text: raw.trim(), offset: start + lead });
    start = end + 1;
  };
  while (i < n) {
    const c = script[i];
    const next = script[i + 1];
    if (c === '-' && next === '-') {
      const eol = script.indexOf('\n', i);
      i = eol === -1 ? n : eol + 1;
    } else if (c === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (script[i] === '/' && script[i + 1] === '*') { depth++; i += 2; }
        else if (script[i] === '*' && script[i + 1] === '/') { depth--; i += 2; }
        else i++;
      }
    } else if (c === "'") {
      // E'...' strings use backslash escapes; plain strings only double the quote
      const escapes = /[eE]/.test(script[i - 1] || '') && !/[A-Za-z0-9_$]/.test(script[i - 2] || '');
      i++;
      while (i < n) {
        if (escapes && script[i] === '\\') i += 2;
        else if (script[i] === "'" && script[i + 1] === "'") i += 2;
        else if (script[i] === "'") { i++; break; }
        else i++;
      }
    } else if (c === '"') {
      i++;
      while (i < n) {
        if (script[i] === '"' && script[i + 1] === '"') i += 2;
        else if (script[i] === '"') { i++; break; }
        else i++;
      }
    } else if (c === '$' && !/[A-Za-z0-9_$]/.test(script[i - 1] || '')) {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(script.slice(i, i + 70));
      if (tag) {
        const close = script.indexOf(tag[0], i + tag[0].length);
        i = close === -1 ? n : close + tag[0].length;
      } else i++;
    } else if (c === ';') {
      push(i);
      i++;
    } else i++;
  }
  push(n);
  return statements;
}

/**
 * Postgres gives no character position for many errors (a missing table in ALTER TABLE, a failed
 * constraint, RAISE in a DO block). The failed script was rolled back as a whole, so it can be
 * replayed one statement at a time inside a transaction to learn which statement fails. The
 * replay is always rolled back, and is trusted only when it reproduces the very same error.
 */
async function locateFailingStatement(runner, source, original) {
  // A pool hands out a different session per query; the replay needs one session for its transaction.
  const client = runner instanceof pg.Pool ? await runner.connect() : runner;
  try {
    await client.query('begin');
    for (const statement of splitStatements(source.text)) {
      try {
        await client.query(statement.text);
      } catch (error) {
        if (error.code !== original.code || error.message !== original.message) return null;
        return { statement };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    await client.query('rollback').catch(() => {});
    if (client !== runner) client.release();
  }
}

function describeSqlError(error, source, located) {
  const fields = {
    file: source.name,
    code: error.code,
    detail: error.detail,
    hint: error.hint,
    where: error.where,
    position: error.position ? Number(error.position) : undefined,
    pgMessage: error.message,
    cause: error,
  };
  const out = [];
  let location = source.name;
  const lines = source.text.split('\n');
  const gutter = (line) => String(line).padStart(5) + ' | ';
  if (fields.position) {
    const { line, column } = lineAndColumn(source.text, fields.position);
    fields.line = line;
    fields.column = column;
    location = `${source.name}:${line}:${column}`;
    out.push(gutter(line) + (lines[line - 1] ?? ''), ' '.repeat(gutter(line).length + column - 1) + '^');
  } else if (located) {
    // No position from Postgres: point at the statement that failed.
    const { line } = lineAndColumn(source.text, Array.from(source.text.slice(0, located.statement.offset)).length + 1);
    fields.line = line;
    fields.statement = located.statement.text;
    location = `${source.name}:${line}`;
    const shown = located.statement.text.split('\n');
    shown.slice(0, 6).forEach((text, k) => out.push(gutter(line + k) + text));
    if (shown.length > 6) out.push(' '.repeat(5) + ' | ... (statement continues)');
  }
  if (error.detail) out.push(`detail: ${error.detail}`);
  if (error.hint) out.push(`hint: ${error.hint}`);
  if (error.internalQuery) {
    out.push(`in statement: ${error.internalQuery}` + (error.internalPosition ? ` (at character ${error.internalPosition})` : ''));
  }
  if (error.where) out.push(`context: ${error.where}`);
  const head = `SQL error in ${location}: ${error.message}` + (error.code ? ` (SQLSTATE ${error.code})` : '');
  return new SqlError([head, ...out.map((l) => '  ' + l)].join('\n'), fields);
}

/**
 * Run SQL sources in order on `target` (a pg.Client, a pg.Pool, or a database name).
 * Each source is sent as one multi-statement query, so it runs the way the Supabase SQL editor
 * runs a pasted script: in one implicit transaction that is rolled back entirely on error.
 * Throws SqlError carrying file, line, column, code (SQLSTATE), detail and hint.
 */
export async function runSql(target, sources) {
  const list = (Array.isArray(sources) ? sources : [sources]).map(resolveSqlSource);
  const ownClient = typeof target === 'string' ? await adminClient(databaseName(target)) : null;
  const runner = ownClient || target;
  try {
    for (const source of list) {
      if (!source.text.trim()) continue;
      try {
        await runner.query(source.text); // no parameters: simple protocol, many statements allowed
      } catch (error) {
        const located = error.position ? null : await locateFailingStatement(runner, source, error);
        throw describeSqlError(error, source, located);
      }
    }
  } finally {
    if (ownClient) await ownClient.end().catch(() => {});
  }
}

// ---------------------------------------------------------------------------------------------
// Databases
// ---------------------------------------------------------------------------------------------
/**
 * Drop and recreate casa_test_<name>, apply supabase-shim.sql, then every entry of `sql` in order.
 * Returns the full database name.
 */
export async function createDatabase(name, { sql = [] } = {}) {
  const database = databaseName(name);
  const sources = sql.map(resolveSqlSource); // fail on a missing file before touching the server
  const shim = resolveSqlSource({ file: SHIM_FILE });

  const maintenance = await adminClient('postgres');
  try {
    await maintenance.query(`drop database if exists ${quoteIdent(database)} with (force)`);
    // template0 is never connected to, so parallel creates cannot fail on "source database is being accessed"
    await maintenance.query(`create database ${quoteIdent(database)} template template0 encoding 'UTF8'`);

    // The shim creates cluster-wide roles; serialize it across all processes using this cluster.
    await maintenance.query('select pg_advisory_lock($1)', [SHIM_LOCK_KEY]);
    try {
      const client = await adminClient(database);
      try {
        await runSql(client, [shim]);
      } finally {
        await client.end().catch(() => {});
      }
    } finally {
      await maintenance.query('select pg_advisory_unlock($1)', [SHIM_LOCK_KEY]).catch(() => {});
    }
  } finally {
    await maintenance.end().catch(() => {});
  }

  if (sources.length) {
    // A fresh session, so the project SQL starts with the database's search_path and no leftovers.
    const client = await adminClient(database);
    try {
      await runSql(client, sources);
    } finally {
      await client.end().catch(() => {});
    }
  }
  return database;
}

/** Drop casa_test_<name>, closing any connection still open on it. */
export async function dropDatabase(name) {
  const database = databaseName(name);
  const maintenance = await adminClient('postgres');
  try {
    await maintenance.query(`drop database if exists ${quoteIdent(database)} with (force)`);
  } finally {
    await maintenance.end().catch(() => {});
  }
}

/** Names of all test databases that exist right now (left-overs of crashed runs included). */
export async function listDatabases() {
  const maintenance = await adminClient('postgres');
  try {
    const { rows } = await maintenance.query('select datname from pg_database where datname like $1 order by 1', [DB_PREFIX.replace(/_/g, '\\_') + '%']);
    return rows.map((r) => r.datname);
  } finally {
    await maintenance.end().catch(() => {});
  }
}

// ---------------------------------------------------------------------------------------------
// Tiny CLI: node tests/stack/pg.mjs bootstrap | list | clean
// ---------------------------------------------------------------------------------------------
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = process.argv[2];
  if (command === 'bootstrap') {
    const state = await bootstrap();
    console.log(`ok: ${ADMIN_ROLE} and ${API_LOGIN_ROLE} can log in on ${state.host}:${state.port}; state in ${STATE_DIR}`);
  } else if (command === 'list') {
    console.log((await listDatabases()).join('\n') || '(no test databases)');
  } else if (command === 'clean') {
    for (const db of await listDatabases()) { await dropDatabase(db); console.log(`dropped ${db}`); }
  } else {
    console.log('usage: node tests/stack/pg.mjs bootstrap | list | clean');
    process.exitCode = 1;
  }
}
