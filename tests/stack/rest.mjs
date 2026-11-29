// tests/stack/rest.mjs
//
// The part of the gateway that stands in for PostgREST (the service behind Supabase's /rest/v1).
// It turns one HTTP request into one SQL statement, shaped like the statement PostgREST 13 would
// send, so that row-level security, RETURNING rules, type coercion and JSON formatting behave as
// they do in production. Sources that were followed: PostgREST v13 ApiRequest/QueryParams.hs
// (the URL grammar), Plan.hs (how a request is resolved against the schema), QueryBuilder.hs and
// SqlFragment.hs (the SQL), Response.hs (status codes and headers) and Error.hs (error bodies).
//
// Two rules hold for every generated statement:
//   * every value from the request (filter values, limits, the JSON body) is a bound parameter;
//   * every identifier (table, column, function, argument, constraint) is taken from the schema
//     cache after looking the requested name up there. Request text never becomes SQL text.
//
// Anything PostgREST supports that this file does not is answered with HTTP 400, code PGRST127
// and the message "tests/stack gateway does not support ...", so a gap can never pass silently.

const q = (name) => '"' + String(name).replace(/"/g, '""') + '"';

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------
export class ApiError extends Error {
  constructor(status, body, headers = {}) {
    super(body && body.message ? body.message : `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.headers = headers;
  }
}

/** A PostgREST error body. Key order is the one PostgREST emits. */
export const pgrst = (status, code, message, details = null, hint = null, headers = {}) =>
  new ApiError(status, { code, details, hint, message }, headers);

export const unsupported = (what) =>
  pgrst(400, 'PGRST127', `tests/stack gateway does not support ${what}`,
    'The local test gateway implements a subset of PostgREST. PostgREST itself may accept this request.',
    'Add the feature to tests/stack/rest.mjs or change the request.');

const undefinedColumn = (qualifier, column) =>
  // what Postgres answers when PostgREST sends an unknown column (PostgREST does not check reads)
  pgrst(400, '42703', `column ${qualifier}.${column} does not exist`);

/**
 * Map a PostgreSQL error to PostgREST's HTTP response (Error.hs, pgErrorStatus).
 * `authenticated` is false for the anon role: a privilege error is then 401 instead of 403.
 */
export function pgErrorToApiError(error, authenticated) {
  const code = String(error.code || '');
  const message = error.message || '';
  const body = { code, details: error.detail ?? null, hint: error.hint ?? null, message };
  const headers = {};
  let status;
  if (!code) {
    // not a server error report (connection lost, protocol error)
    return pgrst(503, 'PGRST001', 'Database client error. Retrying the connection.', message);
  }
  if (code === 'PGRST') {
    // RAISE SQLSTATE 'PGRST' USING message = '{"code":..,"message":..}', detail = '{"status":..,"headers":{..}}'
    try {
      const msg = JSON.parse(message);
      const det = JSON.parse(error.detail);
      if (typeof msg.code !== 'string' || typeof msg.message !== 'string' || typeof det.status !== 'number' || typeof det.headers !== 'object') throw new Error('shape');
      return new ApiError(det.status, { code: msg.code, details: msg.details ?? null, hint: msg.hint ?? null, message: msg.message }, det.headers);
    } catch {
      return pgrst(500, 'PGRST121', 'Could not parse JSON in the "RAISE SQLSTATE \'PGRST\'" error',
        error.detail ? 'Invalid JSON value for MESSAGE or DETAIL' : 'DETAIL is missing in the RAISE statement',
        "MESSAGE must be a JSON object with obligatory keys: 'code', 'message' and optional keys: 'details', 'hint'.");
    }
  }
  const two = code.slice(0, 2);
  if (two === '08') status = 503;
  else if (two === '09') status = 500;
  else if (two === '0L' || two === '0P') status = 403;
  else if (code === '23503' || code === '23505') status = 409;
  else if (code === '25006') status = 405;
  else if (code === '21000') status = message.endsWith('requires a WHERE clause') ? 400 : 500;
  else if (code === '22023') status = message.startsWith('role') && message.endsWith('does not exist') ? 401 : 400;
  else if (two === '25') status = 500;
  else if (two === '28') status = 403;
  else if (two === '2D' || two === '38' || two === '39' || two === '3B' || two === '40') status = 500;
  else if (code === '53400') status = 500;
  else if (two === '53') status = 503;
  else if (two === '54' || two === '55') status = 500;
  else if (code === '57P01') status = 503;
  else if (two === '57' || two === '58' || two === 'F0' || two === 'HV') status = 500;
  else if (code === 'P0001') status = 400; // RAISE EXCEPTION without an explicit SQLSTATE
  else if (two === 'P0') status = 500;
  else if (two === 'XX') status = 500;
  else if (code === '42883') status = message.startsWith('function xmlagg(') ? 406 : 404;
  else if (code === '42P01') status = 404;
  else if (code === '42P17') status = 500;
  else if (code === '42501') status = authenticated ? 403 : 401;
  else if (two === 'PT') status = /^\d{3}$/.test(code.slice(2)) ? Number(code.slice(2)) : 500; // RAISE SQLSTATE 'PT402'
  else status = 400; // everything else, including custom SQLSTATEs and check violations (23514)
  if (status === 401) headers['WWW-Authenticate'] = 'Bearer';
  return new ApiError(status, body, headers);
}

// ---------------------------------------------------------------------------------------------
// URL grammar (QueryParams.hs)
// ---------------------------------------------------------------------------------------------
class ParseFail extends Error {
  constructor(column, expected) {
    super(expected);
    this.column = column;
    this.expected = expected;
  }
}

class Scanner {
  constructor(text) { this.s = text; this.i = 0; }
  get eof() { return this.i >= this.s.length; }
  peek(n = 0) { return this.s[this.i + n]; }
  startsWith(str) { return this.s.startsWith(str, this.i); }
  eat(str) { if (this.startsWith(str)) { this.i += str.length; return true; } return false; }
  ws() { while (this.peek() === ' ' || this.peek() === '\t') this.i++; }
  fail(expected) { throw new ParseFail(this.i + 1, expected); }
}

/** Run a parser and turn its failure into PostgREST's PGRST100 body. */
function parsing(what, text, fn) {
  try {
    return fn(new Scanner(text));
  } catch (e) {
    if (!(e instanceof ParseFail)) throw e;
    const at = e.column > text.length ? 'unexpected end of input' : `unexpected ${JSON.stringify(text[e.column - 1])}`;
    throw pgrst(400, 'PGRST100', `"failed to parse ${what} (${text})" (line 1, column ${e.column})`, `${at} expecting ${e.expected}`);
  }
}

// "quoted value": backslash escapes the next character
function pQuoted(sc) {
  if (sc.peek() !== '"') sc.fail('"\\""');
  let i = sc.i + 1;
  let out = '';
  for (;;) {
    const c = sc.s[i];
    if (c === undefined) { sc.i = i; sc.fail('"\\""'); }
    if (c === '\\') { if (sc.s[i + 1] === undefined) { sc.i = i + 1; sc.fail('any character'); } out += sc.s[i + 1]; i += 2; continue; }
    if (c === '"') { sc.i = i + 1; return out; }
    out += c;
    i++;
  }
}

// pIdentifier: letters, digits, "_", " " and "$", surrounding blanks stripped
function pIdentifier(sc, expected = 'letter, digit, "_", " " or "$"') {
  const m = /^[\p{L}\p{N}_ $]+/u.exec(sc.s.slice(sc.i));
  if (!m) sc.fail(expected);
  sc.i += m[0].length;
  return m[0].trim();
}

// pFieldName: a quoted value, or identifiers joined by single dashes (a dash that starts "->" ends the name)
function pFieldName(sc) {
  if (sc.peek() === '"') return pQuoted(sc);
  const parts = [pIdentifier(sc, 'field name (* or [a..z0..9_$])')];
  while (sc.peek() === '-' && sc.peek(1) !== '>') {
    sc.i++;
    parts.push(pIdentifier(sc));
  }
  return parts.join('-');
}

// pJsonPath: (-> | ->>) followed by an array index or a key, repeated
function pJsonPath(sc) {
  const path = [];
  for (;;) {
    let arrow;
    if (sc.eat('->>')) arrow = '->>';
    else if (sc.eat('->')) arrow = '->';
    else break;
    const idx = /^-?[0-9]+(?=->|::|\.|,|$)/.exec(sc.s.slice(sc.i));
    if (idx) {
      sc.i += idx[0].length;
      path.push({ arrow, idx: idx[0] });
      continue;
    }
    if (sc.peek() === '"') { path.push({ arrow, key: pQuoted(sc) }); continue; }
    const parts = [];
    for (;;) {
      const m = /^[^(\-:.,>)]+/.exec(sc.s.slice(sc.i));
      if (!m) sc.fail('any non reserved character different from: .,>()');
      sc.i += m[0].length;
      parts.push(m[0].trim());
      if (sc.peek() === '-' && sc.peek(1) !== '>') { sc.i++; continue; }
      break;
    }
    path.push({ arrow, key: parts.join('-') });
  }
  return path;
}

// pField: field name plus optional JSON path, surrounded by optional blanks
function pField(sc) {
  sc.ws();
  const name = pFieldName(sc);
  const jsonPath = pJsonPath(sc);
  sc.ws();
  return { name, jsonPath };
}

/**
 * select=...  ->  [{ kind: 'field', name, jsonPath, alias } | { kind: 'relation', name, alias, hint, children }]
 */
function pSelectForest(sc, nested) {
  const items = [];
  sc.ws();
  if (sc.eof || (nested && sc.peek() === ')')) return items;
  for (;;) {
    items.push(pSelectItem(sc));
    sc.ws();
    if (!sc.eat(',')) break;
  }
  return items;
}

function pSelectItem(sc) {
  sc.ws();
  const atEnd = () => { const save = sc.i; sc.ws(); const end = sc.eof || sc.peek() === ')' || sc.peek() === ','; sc.i = save; return end; };
  if (sc.startsWith('...')) throw unsupported('spread embeds (select=...relation(...))');
  if (sc.peek() === '*') {
    sc.i++;
    if (!atEnd()) sc.fail('"," or end of input');
    sc.ws();
    return { kind: 'field', name: '*', jsonPath: [], alias: null };
  }
  // optional alias:  alias:field  (but "::" is a cast, not an alias separator)
  let alias = null;
  const save = sc.i;
  try {
    const name = pFieldName(sc);
    if (sc.peek() === ':' && sc.peek(1) !== ':') { sc.i++; alias = name; } else sc.i = save;
  } catch (e) {
    if (!(e instanceof ParseFail)) throw e;
    sc.i = save;
  }
  if (sc.startsWith('count()')) throw unsupported('aggregate functions in select (count())');
  const name = pFieldName(sc);
  if (sc.peek() === '!' || sc.peek() === '(') {
    let hint = null;
    for (let n = 0; n < 2 && sc.peek() === '!'; n++) {
      sc.i++;
      if (sc.eat('inner')) throw unsupported('inner-join embeds (relation!inner(...))');
      if (sc.eat('left')) continue; // the default join
      hint = pFieldName(sc);
    }
    if (!sc.eat('(')) sc.fail('"("');
    const children = pSelectForest(sc, true);
    if (!sc.eat(')')) sc.fail('")"');
    sc.ws();
    return { kind: 'relation', name, alias, hint, children };
  }
  const jsonPath = pJsonPath(sc);
  if (sc.startsWith('::')) throw unsupported('casts in select (column::type)');
  if (/^\.(sum|avg|count|max|min)\(\)/.test(sc.s.slice(sc.i))) throw unsupported('aggregate functions in select (column.sum() and friends)');
  if (!atEnd()) sc.fail('letter, digit, "-", "->>", "->", "::", ".", ")", "," or end of input');
  sc.ws();
  return { kind: 'field', name, jsonPath, alias };
}

const SIMPLE_OPERATORS = { neq: '<>', cs: '@>', cd: '<@', ov: '&&', sl: '<<', sr: '>>', nxr: '&<', nxl: '&>', adj: '-|-' };
const QUANT_OPERATORS = { eq: '=', gte: '>=', gt: '>', lte: '<=', lt: '<', like: 'like', ilike: 'ilike', match: '~', imatch: '~*' };
const IS_VALUES = { null: 'NULL', not_null: 'NOT NULL', true: 'TRUE', false: 'FALSE', unknown: 'UNKNOWN' };

// A value inside and=(...) / or=(...): quoted, a {pg,array}, or everything up to the next "," or ")"
function pLogicSingleVal(sc) {
  if (sc.peek() === '"') {
    const save = sc.i;
    try {
      const v = pQuoted(sc);
      if (sc.eof || sc.peek() === ',' || sc.peek() === ')') return v;
    } catch (e) {
      if (!(e instanceof ParseFail)) throw e;
    }
    sc.i = save;
  }
  const array = /^\{[^{}]*\}/.exec(sc.s.slice(sc.i));
  if (array) { sc.i += array[0].length; return array[0]; }
  const m = /^[^,)]*/.exec(sc.s.slice(sc.i));
  sc.i += m[0].length;
  return m[0];
}

// A top-level filter value is simply the rest of the parameter
function pSingleVal(sc) {
  const v = sc.s.slice(sc.i);
  sc.i = sc.s.length;
  return v;
}

// in.(a,b,"c,d")
function pListVal(sc) {
  sc.ws();
  if (!sc.eat('(')) sc.fail('"("');
  sc.ws();
  const values = [];
  for (;;) {
    let value;
    if (sc.peek() === '"') {
      const save = sc.i;
      try {
        value = pQuoted(sc);
        if (!(sc.eof || sc.peek() === ',' || sc.peek() === ')')) { sc.i = save; value = undefined; }
      } catch (e) {
        if (!(e instanceof ParseFail)) throw e;
        sc.i = save;
      }
    }
    if (value === undefined) {
      const m = /^[^,)]*/.exec(sc.s.slice(sc.i));
      sc.i += m[0].length;
      value = m[0];
    }
    values.push(value);
    if (!sc.eat(',')) break;
  }
  sc.ws();
  if (!sc.eat(')')) sc.fail('"," or ")"');
  sc.ws();
  return values;
}

/**
 * [not.]operator.value  ->  { not, kind, ... }
 * kinds: 'op' (binary operator, optional any/all quantifier), 'in', 'is', 'isdistinct'
 */
function pOpExpr(sc, pValue) {
  let negated = false;
  if (sc.startsWith('not.')) { sc.i += 4; negated = true; }
  const m = /^[a-z]+/.exec(sc.s.slice(sc.i));
  const name = m ? m[0] : '';
  const after = sc.s[sc.i + name.length];
  const expected = '"not" or operator (eq, gt, ...)';
  if (name === 'in' && after === '.') { sc.i += 3; return { not: negated, kind: 'in', values: pListVal(sc) }; }
  if (name === 'is' && after === '.') {
    sc.i += 3;
    const word = /^[A-Za-z_]+/.exec(sc.s.slice(sc.i));
    const key = word ? word[0].toLowerCase() : '';
    if (!Object.hasOwn(IS_VALUES, key)) sc.fail('isVal: (null, not_null, true, false, unknown)');
    sc.i += word[0].length;
    return { not: negated, kind: 'is', value: IS_VALUES[key] };
  }
  if (name === 'isdistinct' && after === '.') { sc.i += 11; return { not: negated, kind: 'isdistinct', value: pValue(sc) }; }
  if (['fts', 'plfts', 'phfts', 'wfts'].includes(name) && (after === '.' || after === '(')) {
    throw unsupported(`the full-text search filter operator "${name}"`);
  }
  if (Object.hasOwn(SIMPLE_OPERATORS, name)) {
    if (after !== '.') { sc.i += name.length; sc.fail('delimiter (.)'); }
    sc.i += name.length + 1;
    return { not: negated, kind: 'op', sql: SIMPLE_OPERATORS[name], name, quant: null, value: pValue(sc) };
  }
  if (Object.hasOwn(QUANT_OPERATORS, name)) {
    sc.i += name.length;
    let quant = null;
    if (sc.eat('(any)')) quant = 'ANY';
    else if (sc.eat('(all)')) quant = 'ALL';
    if (!sc.eat('.')) sc.fail('delimiter (.)');
    return { not: negated, kind: 'op', sql: QUANT_OPERATORS[name], name, quant, value: pValue(sc) };
  }
  if (name && (after === '.' || after === '(')) {
    // a well-formed operator PostgREST does not have either: PostgREST answers PGRST100
    sc.fail(expected);
  }
  sc.fail(expected);
  return null;
}

/**
 * and(...) / or(...) trees:  { kind: 'expr', not, op: 'AND'|'OR', children } | { kind: 'filter', field, opExpr }
 */
function pLogicTree(sc) {
  const save = sc.i;
  try {
    const field = pField(sc);
    if (!sc.eat('.')) sc.fail('delimiter (.)');
    const opExpr = pOpExpr(sc, pLogicSingleVal);
    return { kind: 'filter', field, opExpr };
  } catch (e) {
    if (!(e instanceof ParseFail)) throw e;
    sc.i = save;
  }
  let negated = false;
  if (sc.startsWith('not.')) { sc.i += 4; negated = true; }
  let op;
  if (sc.eat('and')) op = 'AND';
  else if (sc.eat('or')) op = 'OR';
  else sc.fail('logic operator (and, or)');
  sc.ws();
  if (!sc.eat('(')) sc.fail('"("');
  sc.ws();
  const children = [];
  for (;;) {
    children.push(pLogicTree(sc));
    sc.ws();
    if (!sc.eat(',')) break;
    sc.ws();
  }
  if (!sc.eat(')')) sc.fail('"," or ")"');
  sc.ws();
  return { kind: 'expr', not: negated, op, children };
}

// order=a.desc.nullslast,b
function pOrder(sc) {
  const terms = [];
  for (;;) {
    sc.ws();
    const save = sc.i;
    const name = pFieldName(sc);
    if (sc.peek() === '(') throw unsupported('ordering by a column of an embedded resource (order=relation(column))');
    sc.i = save;
    const field = pField(sc);
    let direction = null;
    let nulls = null;
    if (sc.eat('.asc')) direction = 'ASC';
    else if (sc.eat('.desc')) direction = 'DESC';
    if (sc.eat('.nullsfirst')) nulls = 'NULLS FIRST';
    else if (sc.eat('.nullslast')) nulls = 'NULLS LAST';
    sc.ws();
    if (!(sc.eof || sc.peek() === ',')) sc.fail('"," or end of input');
    terms.push({ field, direction, nulls, name });
    if (!sc.eat(',')) break;
  }
  return terms;
}

// columns="a","b"   and   on_conflict=a,b
function pColumns(sc) {
  const names = [];
  for (;;) {
    sc.ws();
    names.push(pFieldName(sc));
    sc.ws();
    if (!sc.eat(',')) break;
  }
  return names;
}

const lastWord = (key) => key.slice(key.lastIndexOf('.') + 1);

/** Sort the raw query parameters into PostgREST's categories. */
function parseQuery(searchParams) {
  const all = [...searchParams.entries()];
  const first = (name) => { const hit = all.find(([k]) => k === name); return hit ? hit[1] : undefined; };
  const out = { select: first('select'), columns: first('columns'), onConflict: first('on_conflict'), order: null, limit: null, offset: null, logic: [], filters: [] };
  for (const [key, value] of all) {
    if (key === 'select' || key === 'columns' || key === 'on_conflict') continue;
    const word = lastWord(key);
    if (word === 'order' || word === 'limit' || word === 'offset') {
      if (key !== word) throw unsupported(`"${key}": order/limit/offset on an embedded resource`);
      if (out[word] === null) out[word] = value;
    } else if (word === 'and' || word === 'or') {
      const path = key.split('.');
      const rest = path.slice(0, -1).filter((p) => p !== 'not');
      if (rest.length) throw unsupported(`"${key}": and/or filters on an embedded resource`);
      out.logic.push({ key, op: (path.includes('not') ? 'not.' : '') + word, value });
    } else {
      out.filters.push({ key, value });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Statement building
// ---------------------------------------------------------------------------------------------
/** Collects bound parameters. Everything is sent as text of unknown type, as PostgREST does. */
class Params {
  constructor() { this.values = []; }
  add(value) { this.values.push(value); return '$' + this.values.length; }
}

// '{"a","b"}' array literal for = ANY(...); the element type is inferred from the column
const pgArrayLiteral = (values) =>
  '{' + values.map((v) => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',') + '}';

function resolveColumn(node, name) {
  const column = node.columns ? node.columns.get(name) : undefined;
  if (!column) {
    if (!node.columns) throw unsupported(`filters, ordering or column selection on the result of ${node.label} (its columns are not known to the gateway)`);
    throw undefinedColumn(node.qiName, name);
  }
  return column;
}

// pgFmtField: "t"."col", plus ->'key'->>'key' steps; non-JSON columns go through to_jsonb()
function fmtField(node, field, params) {
  const column = resolveColumn(node, field.name);
  const base = `${node.qi}.${q(column.name)}`;
  if (!field.jsonPath.length) return base;
  const path = field.jsonPath.map((step) => step.arrow + (step.idx !== undefined ? `${params.add(step.idx)}::int` : params.add(step.key))).join('');
  return (column.isJson ? base : `to_jsonb(${base})`) + path;
}

// pgFmtFilter
function fmtFilter(node, filter, params) {
  const { opExpr } = filter;
  const lhs = (opExpr.not ? 'NOT ' : '') + fmtField(node, filter.field, params);
  switch (opExpr.kind) {
    case 'is':
      return `${lhs} IS ${opExpr.value}`; // one of five keywords, never request text
    case 'isdistinct':
      return `${lhs} IS DISTINCT FROM ${params.add(opExpr.value)}`;
    case 'in':
      return opExpr.values.length === 1 && opExpr.values[0] === ''
        ? `${lhs} = ANY('{}')`
        : `${lhs} = ANY (${params.add(pgArrayLiteral(opExpr.values))})`;
    case 'op': {
      // like / ilike use "*" as the wildcard so the pattern survives URL encoding
      const value = opExpr.name === 'like' || opExpr.name === 'ilike' ? opExpr.value.replaceAll('*', '%') : opExpr.value;
      const rhs = params.add(value);
      return `${lhs} ${opExpr.sql} ${opExpr.quant ? `${opExpr.quant}(${rhs})` : rhs}`;
    }
    default:
      throw new Error(`unknown filter kind ${opExpr.kind}`);
  }
}

// pgFmtLogicTree
function fmtLogicTree(node, tree, params) {
  if (tree.kind === 'filter') return fmtFilter(node, tree, params);
  return `${tree.not ? 'NOT' : ''} (${tree.children.map((child) => fmtLogicTree(node, child, params)).join(tree.op === 'AND' ? ' AND ' : ' OR ')})`;
}

/**
 * Find the relationship for origin?select=target!hint(...), with PostgREST's rules (Plan.hs
 * findRel): the target can be the related table, a foreign-key constraint or a single FK column;
 * a hint can be a constraint, an FK column, the referenced column or a junction table.
 */
function findRelationship(cache, origin, target, hint) {
  const single = (rel) => (rel.columns.length === 1 ? rel.columns[0] : [null, null]);
  const candidates = (cache.relationships.get(origin) || []).filter((rel) => {
    const [col, fcol] = single(rel);
    const direct = rel.cardinality !== 'M2M';
    if (rel.isSelf) {
      if (hint === null) return (target === rel.foreignTable && rel.cardinality === 'O2M') || (direct && target === col && rel.cardinality === 'M2O');
      return target === rel.foreignTable && rel.cardinality === 'O2M' && hint === fcol;
    }
    if (hint === null) return target === rel.foreignTable || (direct && (target === rel.constraint || target === col));
    return target === rel.foreignTable && (
      (direct && (hint === rel.constraint || hint === col || hint === fcol)) ||
      (rel.cardinality === 'M2M' && hint === rel.junction.table));
  });
  if (candidates.length === 1) return candidates[0];
  if (candidates.length === 0) {
    const views = [origin, target].filter((name) => cache.tables.get(name)?.isView);
    if (views.length) throw unsupported(`embedding through the view "${views[0]}" (relationships are resolved for tables only)`);
    throw pgrst(400, 'PGRST200', `Could not find a relationship between '${origin}' and '${target}' in the schema cache`,
      `Searched for a foreign key relationship between '${origin}' and '${target}'${hint ? `' using the hint '${hint}` : ''}' in the schema '${cache.schema}', but no matches were found.`);
  }
  const cardinalityName = { M2O: 'many-to-one', O2M: 'one-to-many', O2O: 'one-to-one', M2M: 'many-to-many' };
  const cols = (list) => `(${list.join(', ')})`;
  throw pgrst(300, 'PGRST201', `Could not embed because more than one relationship was found for '${origin}' and '${target}'`,
    candidates.map((rel) => ({
      cardinality: cardinalityName[rel.cardinality],
      embedding: `${rel.table} with ${rel.foreignTable}`,
      relationship: rel.cardinality === 'M2M'
        ? `${rel.junction.table} using ${rel.junction.constraint1}${cols(rel.junction.sourceColumns.map((c) => c[1]))} and ${rel.junction.constraint2}${cols(rel.junction.targetColumns.map((c) => c[1]))}`
        : `${rel.constraint} using ${rel.table}${cols(rel.columns.map((c) => c[0]))} and ${rel.foreignTable}${cols(rel.columns.map((c) => c[1]))}`,
    })),
    `Try changing '${target}' to one of the following: ${candidates.map((rel) => `'${rel.foreignTable}!${rel.cardinality === 'M2M' ? rel.junction.table : rel.constraint}'`).join(', ')}. Find the desired relationship in the 'details' key.`);
}

/**
 * Build the read plan for one resource: which columns to return, which resources to embed.
 * `root` describes where rows come from:
 *   { table, from, alias }   table: schema-cache table (or a stand-in with name/columns for RPC results)
 */
function planRead(cache, root, selectItems, maxRows) {
  const build = (items, node, depth) => {
    node.select = [];
    node.embeds = [];
    node.where = [];
    node.order = [];
    node.range = null;
    node.maxRows = maxRows;
    for (const item of items) {
      if (item.kind === 'field') {
        node.select.push(item);
        continue;
      }
      if (!node.relatable) throw unsupported(`embedding "${item.name}" into the result of ${node.label}`);
      const rel = findRelationship(cache, node.tableName, item.name, item.hint);
      const target = cache.tables.get(rel.foreignTable);
      const selName = item.alias ?? item.name;
      const child = {
        tableName: target.name,
        columns: target.columns,
        relatable: true,
        label: `"${target.name}"`,
        from: target.sql,
        joinConds: [],
      };
      if (rel.cardinality === 'M2M') {
        // FROM target, junction WHERE target.col = junction.col AND parent.col = junction.col (no alias, as in PostgREST)
        const junction = cache.tables.get(rel.junction.table);
        child.alias = null;
        child.qi = target.sql;
        child.qiName = target.name;
        child.from = `${target.sql}, ${junction.sql}`;
        for (const [col, jcol] of rel.junction.targetColumns) child.joinConds.push(`${target.sql}.${q(col)} = ${junction.sql}.${q(jcol)}`);
        for (const [col, jcol] of rel.junction.sourceColumns) child.joinConds.push(`${node.qi}.${q(col)} = ${junction.sql}.${q(jcol)}`);
      } else {
        child.alias = `${target.name}_${depth + 1}`;
        child.qi = q(child.alias);
        child.qiName = child.alias;
        for (const [col, fcol] of rel.columns) child.joinConds.push(`${child.qi}.${q(fcol)} = ${node.qi}.${q(col)}`);
      }
      build(item.children, child, depth + 1);
      node.embeds.push({
        selName,
        aggAlias: `${node.tableName}_${selName}_${depth + 1}`,
        toOne: rel.cardinality === 'M2O' || rel.cardinality === 'O2O',
        node: child,
        rel,
      });
    }
    const names = node.embeds.map((e) => e.aggAlias);
    if (new Set(names).size !== names.length) throw unsupported('embedding the same relationship twice under the same name (give one of them an alias)');
    return node;
  };
  return build(selectItems, { ...root }, 0);
}

// readPlanToQuery
function readQuery(node, params) {
  const selects = [];
  const items = node.select.length === 0 && node.embeds.length === 0 ? [{ kind: 'field', name: '*', jsonPath: [], alias: null }] : node.select;
  for (const item of items) {
    if (item.name === '*' && !item.jsonPath.length) {
      selects.push(`${node.qi}.*`);
      continue;
    }
    // a JSON path gets the name of its last key unless an alias is given (Plan.hs addAliases)
    let alias = item.alias;
    if (alias === null && item.jsonPath.length) {
      const last = item.jsonPath[item.jsonPath.length - 1];
      alias = last.key !== undefined ? last.key : ([...item.jsonPath].reverse().find((s) => s.key !== undefined)?.key ?? item.name);
    }
    selects.push(fmtField(node, item, params) + (alias !== null ? ` AS ${q(alias)}` : ''));
  }
  const joins = [];
  for (const embed of node.embeds) {
    const agg = q(embed.aggAlias);
    const sub = readQuery(embed.node, params);
    if (embed.toOne) {
      selects.push(`row_to_json(${agg}.*)::jsonb AS ${q(embed.selName)}`);
      joins.push(` LEFT JOIN LATERAL ( ${sub} ) AS ${agg} ON TRUE`);
    } else {
      selects.push(`COALESCE( ${agg}.${agg}, '[]') AS ${q(embed.selName)}`);
      joins.push(` LEFT JOIN LATERAL ( SELECT json_agg(${agg})::jsonb AS ${agg} FROM (${sub} ) AS ${agg} ) AS ${agg} ON TRUE`);
    }
  }
  const where = [...node.where, ...(node.joinConds || [])];
  // db-max-rows caps every level of a read; an explicit limit can only lower it
  let range = node.range;
  if (node.maxRows != null && !(range && range.limit === 0)) {
    range = { offset: range ? range.offset : 0, limit: range && range.limit !== null ? Math.min(range.limit, node.maxRows) : node.maxRows };
  }
  return `SELECT ${selects.join(', ')} FROM ${node.from}${node.alias ? ` AS ${q(node.alias)}` : ''}` +
    joins.join('') +
    (where.length ? ` WHERE ${where.join(' AND ')}` : '') +
    (node.order.length ? ` ORDER BY ${node.order.join(', ')}` : '') +
    (range ? ` LIMIT ${range.limit === null ? 'ALL' : params.add(String(range.limit))} OFFSET ${params.add(String(range.offset))}` : '');
}

/** Columns the mutation must return so the read part can work (Plan.hs inferColsEmbedNeeds). */
function returningColumns(node, table) {
  const names = new Set();
  for (const item of node.select) {
    if (item.name === '*') return ['*'];
    names.add(resolveColumn(node, item.name).name);
  }
  if (node.select.length === 0 && node.embeds.length === 0) return ['*'];
  for (const embed of node.embeds) {
    const cols = embed.rel.cardinality === 'M2M' ? embed.rel.junction.sourceColumns : embed.rel.columns;
    for (const [col] of cols) names.add(col);
  }
  for (const col of table.pk) names.add(col);
  return [...names];
}

// ---------------------------------------------------------------------------------------------
// Request level
// ---------------------------------------------------------------------------------------------
function parsePrefer(header) {
  const prefs = String(header || '').split(',').map((p) => p.trim()).filter(Boolean);
  const pick = (prefix, allowed) => {
    const hit = prefs.find((p) => p.startsWith(prefix) && allowed.includes(p.slice(prefix.length)));
    return hit ? hit.slice(prefix.length) : null;
  };
  const out = {
    return: pick('return=', ['representation', 'minimal', 'headers-only']),
    count: pick('count=', ['exact', 'planned', 'estimated']),
    resolution: pick('resolution=', ['merge-duplicates', 'ignore-duplicates']),
    missing: pick('missing=', ['default', 'null']),
    handling: pick('handling=', ['strict', 'lenient']),
  };
  if (out.return === 'headers-only') throw unsupported('Prefer: return=headers-only');
  if (out.count && out.count !== 'exact') throw unsupported(`Prefer: count=${out.count} (only count=exact)`);
  if (out.missing === 'default') throw unsupported('Prefer: missing=default');
  if (out.handling === 'strict') throw unsupported('Prefer: handling=strict');
  if (prefs.some((p) => p.startsWith('max-affected='))) throw unsupported('Prefer: max-affected');
  if (prefs.some((p) => p.startsWith('timezone='))) throw unsupported('Prefer: timezone');
  // tx=rollback / tx=commit are ignored, as on Supabase (db-tx-end does not allow the override)
  return out;
}

/** 'array' | 'object' from the Accept header (first media type the gateway knows wins). */
function negotiate(acceptHeader) {
  const types = String(acceptHeader || '*/*').split(',').map((t) => t.trim()).filter(Boolean);
  for (const type of types) {
    const [name, ...args] = type.split(';').map((p) => p.trim().toLowerCase());
    if (name === 'application/vnd.pgrst.object+json') {
      if (args.some((a) => a.startsWith('nulls='))) throw unsupported('Accept: application/vnd.pgrst.object+json;nulls=stripped');
      return 'object';
    }
    if (name === 'application/json' || name === '*/*' || name === 'application/*') return 'array';
    if (name === 'text/csv' || name === 'application/geo+json' || name.startsWith('application/vnd.pgrst.plan') || name === 'application/vnd.pgrst.array+json' || name === 'application/octet-stream' || name === 'text/plain' || name === 'text/xml') {
      throw unsupported(`the response media type "${name}" (only JSON)`);
    }
  }
  throw pgrst(406, 'PGRST107', `None of these media types are available: ${types.join(', ')}`);
}

const contentRange = (lower, upper, total) =>
  `${total !== 0 && lower <= upper ? `${lower}-${upper}` : '*'}/${total === null ? '*' : total}`;

const jsonHeaders = (mode) => ({
  'Content-Type': mode === 'object' ? 'application/vnd.pgrst.object+json; charset=utf-8' : 'application/json; charset=utf-8',
});

const singularityError = (count) =>
  pgrst(406, 'PGRST116', 'Cannot coerce the result to a single JSON object', `The result contains ${count} rows`);

const bodySql = (mode) => (mode === 'object' ? "coalesce(json_agg(_postgrest_t)->0, 'null')::text" : "coalesce(json_agg(_postgrest_t), '[]')::text");

function parseRange(query, headers, method) {
  // limit / offset parameters and, for GET, the Range header (RangeQuery.hs, ApiRequest.hs getRanges)
  const int = (text) => (/^-?[0-9]+$/.test(String(text)) ? Number(text) : null);
  let limit = query.limit !== null ? int(query.limit) : null;
  let offset = query.offset !== null ? int(query.offset) ?? 0 : 0;
  if (limit !== null && limit < 0) throw pgrst(416, 'PGRST103', 'Requested range not satisfiable', 'Limit should be greater than or equal to zero.');
  if (offset < 0) offset = 0;
  const header = method === 'GET' ? /^([0-9]+)-([0-9]*)$/.exec(String(headers.range || '').trim()) : null;
  if (header && limit !== 0) {
    const lower = Number(header[1]);
    const upper = header[2] === '' ? null : Number(header[2]);
    if (upper !== null && lower > upper) throw pgrst(416, 'PGRST103', 'Requested range not satisfiable', 'The lower boundary must be lower than or equal to the upper boundary in the Range header.');
    // intersect the header range with the limit/offset range
    const queryUpper = limit === null ? null : offset + limit - 1;
    const newLower = Math.max(lower, offset);
    const uppers = [upper, queryUpper].filter((u) => u !== null);
    const newUpper = uppers.length ? Math.min(...uppers) : null;
    offset = newLower;
    limit = newUpper === null ? null : Math.max(0, newUpper - newLower + 1);
  }
  return limit === null && offset === 0 ? null : { limit, offset };
}

function applyRootFilters(node, query, params, { filters = true } = {}) {
  if (filters) {
    for (const { key, value } of query.filters) {
      const field = parsing('tree path', key, (sc) => {
        const names = [pFieldName(sc)];
        while (sc.eat('.')) names.push(pFieldName(sc));
        if (names.length > 1) throw unsupported(`"${key}": filters on an embedded resource`);
        return { name: names[0], jsonPath: pJsonPath(sc) };
      });
      const opExpr = parsing('filter', value, (sc) => pOpExpr(sc, pSingleVal));
      node.where.push(fmtFilter(node, { field, opExpr }, params));
    }
  }
  // and=/or= trees. PostgREST adds them to the read part of every request, mutations included.
  for (const { op, value } of query.logic) {
    // "or=(a,b)" is parsed as "or(a,b)", "not.and=(a,b)" as "not.and(a,b)"
    const tree = parsing('logic tree', op + value, pLogicTree);
    node.where.push(fmtLogicTree(node, tree, params));
  }
}

function applyOrder(node, query, params) {
  if (query.order === null) return;
  for (const term of parsing('order', query.order, pOrder)) {
    node.order.push([fmtField(node, term.field, params), term.direction, term.nulls].filter(Boolean).join(' '));
  }
}

const parseSelect = (query) => parsing('select parameter', query.select ?? '*', (sc) => {
  const forest = pSelectForest(sc, false);
  if (!sc.eof) sc.fail('"," or end of input');
  return forest;
});

function tableRoot(table) {
  return { tableName: table.name, columns: table.columns, relatable: true, label: `"${table.name}"`, from: table.sql, alias: null, qi: table.sql, qiName: table.name };
}

// After a mutation or a function call rows are read from the CTE: FROM "pgrst_source" AS "<name>"
function sourceRoot(name, columns, relatable, label) {
  return { tableName: name, columns, relatable, label, from: q('pgrst_source'), alias: name, qi: q(name), qiName: name };
}

function findTable(cache, name) {
  const table = cache.tables.get(name);
  if (!table) {
    throw pgrst(404, 'PGRST205', `Could not find the table '${cache.schema}.${name}' in the schema cache`);
  }
  return table;
}

/** Request body of POST / PATCH -> { raw, isObject, keys } following ApiRequest.hs getPayload. */
function readPayload(req, query, cache, table) {
  const contentType = String(req.headers['content-type'] || 'application/json').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    if (contentType === 'text/csv' || contentType === 'application/x-www-form-urlencoded') throw unsupported(`request bodies of type ${contentType}`);
    throw pgrst(400, 'PGRST102', `Content-Type not acceptable: ${contentType}`);
  }
  const raw = req.body.toString('utf8');
  const isObject = raw.trimStart().startsWith('{');
  let keys;
  if (query.columns !== undefined) {
    // ?columns= names the keys to read; the body itself is only validated by Postgres
    keys = [...new Set(parsing('columns parameter', query.columns, pColumns))];
  } else {
    let json;
    try { json = JSON.parse(raw); } catch { throw pgrst(400, 'PGRST102', 'Empty or invalid json'); }
    if (Array.isArray(json)) {
      if (json.length === 0) return { raw: '[]', isObject: false, keys: [], empty: true };
      const isPlain = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
      if (!isPlain(json[0])) throw pgrst(400, 'PGRST102', 'All object keys must match');
      keys = Object.keys(json[0]);
      const canonical = [...keys].sort().join('\u0000');
      if (!json.every((o) => isPlain(o) && Object.keys(o).sort().join('\u0000') === canonical)) {
        throw pgrst(400, 'PGRST102', 'All object keys must match');
      }
    } else if (json !== null && typeof json === 'object') {
      keys = Object.keys(json);
    } else {
      return { raw: '[]', isObject: false, keys: [], empty: true }; // a bare scalar is treated as an empty array
    }
  }
  const columns = keys.map((key) => {
    const column = table.columns.get(key);
    if (!column) throw pgrst(400, 'PGRST204', `Could not find the '${key}' column of '${table.name}' in the schema cache`);
    return column;
  });
  return { raw, isObject, keys, columns };
}

// fromJsonBodyF: rows of typed columns read out of the JSON body
function fromJsonBody(payload, bodyParam, { limitOne = false } = {}) {
  const head = `FROM (SELECT ${bodyParam}::json AS json_data) pgrst_payload, LATERAL (SELECT `;
  if (!payload.columns.length) {
    return `${head} FROM ${payload.isObject ? '(values(1)) _ ' : 'json_array_elements(pgrst_payload.json_data) _ '}) pgrst_body `;
  }
  const names = payload.columns.map((c) => q(c.name)).join(', ');
  const typed = payload.columns.map((c) => `${q(c.name)} ${c.type}`).join(', '); // c.type comes from the catalog
  return `${head}${names} FROM ${payload.isObject ? 'json_to_record' : 'json_to_recordset'}(pgrst_payload.json_data) AS _(${typed}) ${limitOne ? 'LIMIT 1' : ''}) pgrst_body `;
}

const preferenceApplied = (parts) => {
  const list = parts.filter(Boolean);
  return list.length ? { 'Preference-Applied': list.join(', ') } : {};
};

/**
 * Plan one /rest/v1 request.
 *
 *   req:   { method, resource: 'table' | 'rpc', name, searchParams, headers (lower-cased), body (Buffer) }
 *   cache: schema cache snapshot
 *   opts:  { maxRows }
 *
 * Returns { sql, values, readOnly, respond(row) } where respond() turns the single result row
 * ({ total_result_set, page_total, body, response_inserted }) into { status, headers, body } or
 * throws ApiError. An ApiError from respond() means the transaction must be rolled back.
 */
export function planRequest(req, cache, { maxRows = 1000 } = {}) {
  const profile = req.headers[['GET', 'HEAD'].includes(req.method) ? 'accept-profile' : 'content-profile'];
  if (profile && profile !== cache.schema) {
    throw pgrst(406, 'PGRST106', `Invalid schema: ${profile}`, null, `Only the following schemas are exposed: ${cache.schema}`);
  }
  const query = parseQuery(req.searchParams);
  const prefer = parsePrefer(req.headers.prefer);
  if (req.resource === 'rpc') return planCall(req, cache, query, prefer, maxRows);

  const table = findTable(cache, req.name);
  switch (req.method) {
    case 'GET':
    case 'HEAD':
      return planGet(req, cache, table, query, prefer, maxRows);
    case 'POST':
      return planInsert(req, cache, table, query, prefer);
    case 'PATCH':
      return planUpdate(req, cache, table, query, prefer);
    case 'DELETE':
      return planDelete(req, cache, table, query, prefer);
    case 'PUT':
      throw unsupported('PUT (single-row upsert); use POST with Prefer: resolution=merge-duplicates');
    default:
      throw pgrst(405, 'PGRST117', `Unsupported HTTP method: ${req.method}`);
  }
}

// GET /table  (Statements.hs prepareRead, Response.hs WrappedReadPlan)
function planGet(req, cache, table, query, prefer, maxRows) {
  const mode = negotiate(req.headers.accept);
  const head = req.method === 'HEAD';
  const params = new Params();
  const node = planRead(cache, tableRoot(table), parseSelect(query), maxRows);
  applyRootFilters(node, query, params);
  applyOrder(node, query, params);
  node.range = parseRange(query, req.headers, req.method);
  const select = readQuery(node, params);
  const counting = prefer.count === 'exact';
  const countCte = counting ? `, pgrst_source_count AS (SELECT 1 FROM ${node.from}${node.where.length ? ` WHERE ${node.where.join(' AND ')}` : ''})` : '';
  const sql =
    `WITH pgrst_source AS ( ${select} ) ${countCte} ` +
    `SELECT ${counting ? '(SELECT pg_catalog.count(*) FROM pgrst_source_count)' : 'null::bigint'} AS total_result_set, ` +
    `pg_catalog.count(_postgrest_t) AS page_total, ${head ? "''::text" : bodySql(mode)} AS body ` +
    'FROM ( SELECT * FROM pgrst_source ) _postgrest_t';
  const offset = node.range ? node.range.offset : 0;
  return {
    sql,
    values: params.values,
    readOnly: true,
    respond(row) {
      const pageTotal = Number(row.page_total);
      const total = row.total_result_set === null ? null : Number(row.total_result_set);
      if (mode === 'object' && pageTotal !== 1) throw singularityError(pageTotal);
      const upper = offset + pageTotal - 1;
      const headers = {
        'Content-Range': contentRange(offset, upper, total),
        'Content-Location': `/${table.name}${req.search || ''}`,
        ...jsonHeaders(mode),
        ...preferenceApplied([counting && 'count=exact']),
      };
      let status = 200;
      if (total !== null) {
        if (offset > total) {
          throw new ApiError(416, { code: 'PGRST103', details: `An offset of ${offset} was requested, but there are only ${total} rows.`, hint: null, message: 'Requested range not satisfiable' }, { 'Content-Range': headers['Content-Range'] });
        }
        if (1 + upper - offset < total) status = 206;
      }
      return { status, headers, body: head ? '' : row.body };
    },
  };
}

// The SELECT that reads the rows a mutation returned (or nothing, for return=minimal)
function mutationRead(req, cache, table, query, prefer, params) {
  // The Accept header counts even when no body is returned: with the single-object media type
  // PostgREST rejects (and rolls back) a mutation that did not touch exactly one row.
  const mode = negotiate(req.headers.accept);
  if (prefer.return !== 'representation') {
    // "RETURNING 1" names no column, so Postgres does not apply SELECT policies to the new rows
    return { mode, full: false, select: 'SELECT * FROM pgrst_source', returning: 'RETURNING 1' };
  }
  const node = planRead(cache, sourceRoot(table.name, table.columns, true, `"${table.name}"`), parseSelect(query), null);
  applyRootFilters(node, query, params, { filters: false }); // root filters belong to the mutation itself
  applyOrder(node, query, params);
  const cols = returningColumns(node, table);
  const returning = 'RETURNING ' + cols.map((c) => (c === '*' ? `${table.sql}.*` : `${table.sql}.${q(c)}`)).join(', ');
  return { mode, full: true, returning, select: readQuery(node, params) };
}

function mutationWhere(table, query, params) {
  const node = { ...tableRoot(table), where: [] };
  applyRootFilters(node, query, params);
  return node.where;
}

const mutationStatement = (mutate, read, inserted = "''") =>
  `WITH pgrst_source AS (${mutate}) ` +
  `SELECT '' AS total_result_set, pg_catalog.count(_postgrest_t) AS page_total, ${read.full ? bodySql(read.mode) : "''::text"} AS body, ${inserted} AS response_inserted ` +
  `FROM (${read.select}) _postgrest_t`;

// POST /table  (QueryBuilder.hs mutatePlanToQuery Insert, Response.hs MutationCreate)
function planInsert(req, cache, table, query, prefer) {
  const payload = readPayload(req, query, cache, table);
  const params = new Params();
  const bodyParam = params.add(payload.raw);
  if (payload.empty) payload.columns = [];
  const read = mutationRead(req, cache, table, query, prefer, params);

  // ON CONFLICT target: ?on_conflict=a,b or the primary key; without either it is a plain insert
  let conflictColumns = [];
  if (prefer.resolution) {
    const names = query.onConflict !== undefined ? parsing('on_conflict parameter', query.onConflict, pColumns) : table.pk;
    conflictColumns = names.map((name) => {
      const column = table.columns.get(name);
      if (!column) throw undefinedColumn(table.name, name);
      return column.name;
    });
  }
  const merge = prefer.resolution === 'merge-duplicates';
  // PostgREST counts real inserts in a transaction-local setting, to answer 200 instead of 201
  // when an upsert only updated rows.
  const inserted = (add) =>
    `set_config('pgrst.inserted', (coalesce(nullif(current_setting('pgrst.inserted', true), '')::int, 0) ${add ? '+' : '-'} 1)::text, true) <> '${add ? '0' : '-1'}'`;
  const cols = payload.columns.map((c) => q(c.name));
  let mutate = `INSERT INTO ${table.sql}${cols.length ? `(${cols.join(', ')}) ` : ' '}` +
    `SELECT ${cols.map((c) => `pgrst_body.${c}`).join(', ')} ` +
    fromJsonBody(payload, bodyParam) +
    (merge ? `WHERE ${inserted(true)}` : '');
  if (conflictColumns.length) {
    mutate += ` ON CONFLICT(${conflictColumns.map(q).join(', ')}) ` + (
      !merge || !cols.length
        ? 'DO NOTHING'
        : `DO UPDATE SET ${cols.map((c) => `${c} = EXCLUDED.${c}`).join(', ')} WHERE ${inserted(false)}`);
  }
  mutate += ` ${read.returning}`;
  const sql = mutationStatement(mutate, read, merge ? "nullif(current_setting('pgrst.inserted', true),'')::int" : "''");
  return {
    sql,
    values: params.values,
    readOnly: false,
    respond(row) {
      const pageTotal = Number(row.page_total);
      if (read.mode === 'object' && pageTotal !== 1) throw singularityError(pageTotal);
      const headers = {
        'Content-Range': contentRange(1, 0, prefer.count === 'exact' ? pageTotal : null),
        ...preferenceApplied([conflictColumns.length && prefer.resolution && `resolution=${prefer.resolution}`, prefer.return && `return=${prefer.return}`, prefer.count && 'count=exact']),
      };
      const insertedRows = row.response_inserted === '' || row.response_inserted === null || row.response_inserted === undefined ? null : Number(row.response_inserted);
      // 201 Created, except for a merge upsert that inserted nothing new (it only updated): 200
      const status = merge && (insertedRows === null || insertedRows <= 0) ? 200 : 201;
      if (!read.full) return { status, headers, body: '' };
      return { status, headers: { ...headers, ...jsonHeaders(read.mode) }, body: row.body };
    },
  };
}

// Supabase loads pg-safeupdate for API sessions: UPDATE or DELETE without a WHERE clause fails.
const requireWhere = (verb, where) => {
  if (!where.length) throw pgrst(400, '21000', `${verb} requires a WHERE clause`);
};

// PATCH /table  (mutatePlanToQuery Update, Response.hs MutationUpdate)
function planUpdate(req, cache, table, query, prefer) {
  const payload = readPayload(req, query, cache, table);
  if (!payload.isObject) throw unsupported('PATCH with a JSON array body (send one object)');
  const params = new Params();
  const bodyParam = params.add(payload.raw);
  const where = mutationWhere(table, query, params);
  const read = mutationRead(req, cache, table, query, prefer, params);
  let mutate;
  if (!payload.columns.length) {
    // an empty object changes nothing: PostgREST selects zero rows instead of running an UPDATE
    mutate = `SELECT ${read.full ? `${table.sql}.*` : 'NULL'} FROM ${table.sql} WHERE false`;
  } else {
    requireWhere('UPDATE', where);
    mutate = `UPDATE ${table.sql} SET ${payload.columns.map((c) => `${q(c.name)} = pgrst_body.${q(c.name)}`).join(', ')} ` +
      fromJsonBody(payload, bodyParam) +
      ` WHERE ${where.join(' AND ')} ${read.returning}`;
  }
  return {
    sql: mutationStatement(mutate, read),
    values: params.values,
    readOnly: false,
    respond(row) {
      const pageTotal = Number(row.page_total);
      if (read.mode === 'object' && pageTotal !== 1) throw singularityError(pageTotal);
      const headers = {
        'Content-Range': contentRange(0, pageTotal - 1, prefer.count === 'exact' ? pageTotal : null),
        ...preferenceApplied([prefer.return && `return=${prefer.return}`, prefer.count && 'count=exact']),
      };
      if (!read.full) return { status: 204, headers, body: '' };
      return { status: 200, headers: { ...headers, ...jsonHeaders(read.mode) }, body: row.body };
    },
  };
}

// DELETE /table  (mutatePlanToQuery Delete, Response.hs MutationDelete)
function planDelete(req, cache, table, query, prefer) {
  const params = new Params();
  const where = mutationWhere(table, query, params);
  requireWhere('DELETE', where);
  const read = mutationRead(req, cache, table, query, prefer, params);
  const mutate = `DELETE FROM ${table.sql}  WHERE ${where.join(' AND ')} ${read.returning}`;
  return {
    sql: mutationStatement(mutate, read),
    values: params.values,
    readOnly: false,
    respond(row) {
      const pageTotal = Number(row.page_total);
      if (read.mode === 'object' && pageTotal !== 1) throw singularityError(pageTotal);
      const headers = {
        'Content-Range': contentRange(1, 0, prefer.count === 'exact' ? pageTotal : null),
        ...preferenceApplied([prefer.return && `return=${prefer.return}`, prefer.count && 'count=exact']),
      };
      if (!read.full) return { status: 204, headers, body: '' };
      return { status: 200, headers: { ...headers, ...jsonHeaders(read.mode) }, body: row.body };
    },
  };
}

/** Pick the overload whose arguments match the given keys (Plan.hs findProc). */
function findFunction(cache, name, keys) {
  const overloads = cache.functions.get(name) || [];
  const given = new Set(keys);
  const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
  const named = [];
  const fallback = [];
  for (const fn of overloads) {
    const required = new Set(fn.args.filter((a) => a.required).map((a) => a.name));
    const optional = new Set(fn.args.filter((a) => !a.required).map((a) => a.name));
    let matches;
    if (fn.args.length === 0) matches = given.size === 0;
    else if (optional.size === 0) matches = sameSet(given, required);
    else if (required.size === 0) matches = [...given].every((k) => optional.has(k));
    else matches = sameSet(new Set([...given].filter((k) => !optional.has(k))), required);
    if (matches) named.push(fn);
    else if (fn.args.length === 1 && fn.args[0].name === '' && ['json', 'jsonb'].includes(fn.args[0].type)) fallback.push(fn);
  }
  const ambiguous = (list) => pgrst(300, 'PGRST203',
    `Could not choose the best candidate function between: ${list.map((fn) => `${cache.schema}.${fn.name}(${fn.args.map((a) => `${a.name} => ${a.type}`).join(', ')})`).join(', ')}`,
    null, 'Try renaming the parameters or the function itself in the database so function overloading can be resolved');
  if (named.length === 1) return { fn: named[0], wholeBody: false };
  if (named.length > 1) throw ambiguous(named);
  if (fallback.length === 1) return { fn: fallback[0], wholeBody: true };
  if (fallback.length > 1) throw ambiguous(fallback);
  const func = `${cache.schema}.${name}`;
  const list = [...given].join(', ');
  throw pgrst(404, 'PGRST202',
    `Could not find the function ${func}${given.size ? `(${list})` : ' without parameters'} in the schema cache`,
    `Searched for the function ${func}${given.size ? ` with parameter${given.size > 1 ? 's' : ''} ${list}` : ' without parameters'} or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.`,
    overloads.length ? `Perhaps you meant to call the function ${func}(${overloads[0].args.map((a) => a.name).sort().join(', ')})` : null);
}

// POST /rpc/fn  (QueryBuilder.hs callPlanToQuery, Statements.hs prepareCall, Response.hs DbCallResult)
function planCall(req, cache, query, prefer, maxRows) {
  if (req.method === 'GET' || req.method === 'HEAD') throw unsupported(`${req.method} on /rpc (call functions with POST)`);
  if (req.method !== 'POST') throw pgrst(405, 'PGRST101', `Cannot use the ${req.method} method on RPC`);
  const contentType = String(req.headers['content-type'] || 'application/json').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw unsupported(`calling a function with a ${contentType} body (only application/json)`);
  if (query.columns !== undefined) throw unsupported('the columns parameter on /rpc');
  const raw = req.body.length ? req.body.toString('utf8') : '{}';
  let json;
  try { json = JSON.parse(raw); } catch { throw pgrst(400, 'PGRST102', 'Empty or invalid json'); }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) throw unsupported('an /rpc body that is not a JSON object of named arguments');

  const { fn, wholeBody } = findFunction(cache, req.name, Object.keys(json));
  const mode = negotiate(req.headers.accept);
  const params = new Params();
  const scalar = !fn.returnsComposite;
  let from;
  const call = (args) => (scalar ? `(SELECT ${fn.sql}(${args}) pgrst_scalar) pgrst_call` : `${fn.sql}(${args}) pgrst_call`);
  if (wholeBody) {
    from = `FROM ${call(`${params.add(raw)}::${fn.args[0].type}`)}`; // the type is json or jsonb, from the catalog
  } else if (fn.args.length === 0) {
    from = `FROM ${call('')}`;
  } else {
    // Only the arguments present in the body are passed; the others keep their defaults.
    const used = fn.args.filter((a) => Object.hasOwn(json, a.name));
    const payload = { isObject: true, columns: used.map((a) => ({ name: a.name, type: a.type })) };
    from = fromJsonBody(payload, params.add(raw), { limitOne: true }) + ', LATERAL ' +
      call(used.map((a) => `${a.variadic ? 'VARIADIC ' : ''}${q(a.name)} := pgrst_body.${q(a.name)}`).join(', '));
  }
  const callQuery = `SELECT ${scalar ? 'pgrst_call.pgrst_scalar' : 'pgrst_call.*'} ${from}`;

  // The rows are then read from the CTE like a table: select=, filters, order and limit apply.
  const resultTable = fn.returnsTable ? cache.tables.get(fn.returnsTable) : null;
  const label = `function "${fn.name}"`;
  let root;
  if (resultTable) root = sourceRoot(resultTable.name, resultTable.columns, true, label);
  else if (scalar) root = sourceRoot(fn.name, new Map([['pgrst_scalar', { name: 'pgrst_scalar', type: 'unknown', isJson: false }]]), false, label);
  else root = sourceRoot(fn.name, fn.outColumns.length ? new Map(fn.outColumns.map((name) => [name, { name, type: 'unknown', isJson: false }])) : null, false, label);
  const node = planRead(cache, root, parseSelect(query), fn.returnsVoid ? null : maxRows);
  if (scalar && (query.filters.length || query.logic.length || query.order !== null || !(node.select.length === 1 && node.select[0].name === '*'))) {
    throw unsupported(`select, filters or order on ${label}, which returns a scalar`);
  }
  applyRootFilters(node, query, params);
  applyOrder(node, query, params);
  node.range = parseRange(query, req.headers, req.method);
  const select = readQuery(node, params);
  const counting = prefer.count === 'exact';
  const single = !fn.returnsSet;

  let body;
  if (mode === 'object') body = scalar ? "coalesce(json_agg(_postgrest_t.pgrst_scalar)->0, 'null')" : "coalesce(json_agg(_postgrest_t)->0, 'null')";
  else if (single && !scalar) body = "coalesce(json_agg(_postgrest_t)->0, 'null')";
  else if (single && scalar) body = "coalesce(json_agg(_postgrest_t.pgrst_scalar)->0, 'null')";
  else if (scalar) body = "coalesce(json_agg(_postgrest_t.pgrst_scalar), '[]')";
  else body = "coalesce(json_agg(_postgrest_t), '[]')";

  const sql =
    `WITH pgrst_source AS (${callQuery}) ` +
    (counting ? `, pgrst_source_count AS (SELECT 1 FROM ${node.from} AS ${q(node.alias)}${node.where.length ? ` WHERE ${node.where.join(' AND ')}` : ''}) ` : '') +
    `SELECT ${counting ? '(SELECT pg_catalog.count(*) FROM pgrst_source_count)' : 'null::bigint'} AS total_result_set, ` +
    `${single ? '1' : 'pg_catalog.count(_postgrest_t)'} AS page_total, ${body}::text AS body ` +
    `FROM (${select}) _postgrest_t`;
  const offset = node.range ? node.range.offset : 0;
  return {
    sql,
    values: params.values,
    readOnly: fn.volatility !== 'v', // stable and immutable functions run in a read-only transaction
    respond(row) {
      // A function that returns no row at all (possible for SETOF) yields no aggregate row either.
      const pageTotal = row ? Number(row.page_total) : 0;
      const total = !row || row.total_result_set === null ? null : Number(row.total_result_set);
      if (mode === 'object' && pageTotal !== 1) throw singularityError(pageTotal);
      const upper = offset + pageTotal - 1;
      const headers = { 'Content-Range': contentRange(offset, upper, total), ...preferenceApplied([counting && 'count=exact']) };
      if (fn.returnsVoid) return { status: 204, headers, body: '' };
      let status = 200;
      if (total !== null) {
        if (offset > total) throw new ApiError(416, { code: 'PGRST103', details: `An offset of ${offset} was requested, but there are only ${total} rows.`, hint: null, message: 'Requested range not satisfiable' });
        if (1 + upper - offset < total) status = 206;
      }
      return { status, headers: { ...headers, ...jsonHeaders(mode) }, body: row ? row.body : (single ? 'null' : '[]') };
    },
  };
}
