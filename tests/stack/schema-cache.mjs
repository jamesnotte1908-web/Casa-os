// tests/stack/schema-cache.mjs
//
// What PostgREST calls the schema cache: tables and views of the exposed schema with their
// columns and primary keys, foreign-key relationships, and callable functions. The gateway uses
// it to resolve embedded resources, to type request bodies, to find RPC overloads, and as the
// only source of identifiers that ever reach generated SQL.
//
// The catalog queries are trimmed-down versions of the ones in PostgREST's SchemaCache.hs
// (v13). Only one schema is exposed ("public"), as in a default Supabase project.

const q = (name) => '"' + String(name).replace(/"/g, '""') + '"';

const TABLES_SQL = `
  select
    c.relname as name,
    c.relkind as kind,
    coalesce((
      select array_agg(a.attname order by a.attname)
      from pg_constraint k
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
      where k.conrelid = c.oid and k.contype = 'p' and not a.attisdropped
    ), '{}') as pk,
    coalesce((
      select json_agg(json_build_object(
        'name', a.attname,
        -- the type PostgREST uses to read this column out of a JSON body (its "nominal type")
        'type', format_type(a.atttypid, a.atttypmod),
        'base', (select bt.typname from pg_type t join pg_type bt on bt.oid = coalesce(nullif(t.typbasetype, 0), t.oid) where t.oid = a.atttypid)
      ) order by a.attnum)
      from pg_attribute a
      where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    ), '[]') as columns
  from pg_class c
  where c.relnamespace = $1::regnamespace
    and c.relkind in ('r', 'v', 'm', 'f', 'p')
    and not c.relispartition
  order by c.relname`;

// Foreign keys inside the exposed schema. one_to_one: the referencing columns are themselves a
// primary key or unique constraint, so both directions return a single object.
const RELATIONSHIPS_SQL = `
  with pks_uniques_cols as (
    select conrelid, array_agg(key order by key) as cols
    from pg_constraint, lateral unnest(conkey) as _(key)
    where contype in ('p', 'u') and connamespace <> 'pg_catalog'::regnamespace
    group by oid, conrelid
  )
  select
    tab.relname as "table",
    other.relname as foreign_table,
    traint.conname as "constraint",
    column_info.cols as columns,
    column_info.fcols as foreign_columns,
    (column_info.colnums in (select cols from pks_uniques_cols where conrelid = traint.conrelid)) as one_to_one
  from pg_constraint traint
  join lateral (
    select
      array_agg(cols.attname order by ord) as cols,
      array_agg(refs.attname order by ord) as fcols,
      array_agg(cols.attnum order by cols.attnum) as colnums
    from unnest(traint.conkey, traint.confkey) with ordinality as _(col, ref, ord)
    join pg_attribute cols on cols.attrelid = traint.conrelid and cols.attnum = col
    join pg_attribute refs on refs.attrelid = traint.confrelid and refs.attnum = ref
  ) as column_info on true
  join pg_class tab on tab.oid = traint.conrelid
  join pg_class other on other.oid = traint.confrelid
  where traint.contype = 'f'
    and traint.conparentid = 0
    and tab.relnamespace = $1::regnamespace
    and other.relnamespace = $1::regnamespace
  order by tab.relname, traint.conname`;

// Functions PostgREST would expose: plain functions (no procedures, aggregates, triggers) whose
// arguments are all named, or that take exactly one unnamed json/jsonb/text/bytea/xml argument.
const FUNCTIONS_SQL = `
  with arguments as (
    select
      p.oid,
      json_agg(json_build_object(
        'name', coalesce(a.name, ''),
        'type', a.type::regtype::text,
        'required', a.idx <= (p.pronargs - p.pronargdefaults),
        'variadic', coalesce(a.mode = 'v', false)
      ) order by a.idx) as args,
      case count(*) - count(a.name)
        when 0 then true
        when 1 then (array_agg(a.type))[1] in ('bytea'::regtype, 'json'::regtype, 'jsonb'::regtype, 'text'::regtype, 'xml'::regtype)
        else false
      end as callable
    from pg_proc p,
         unnest(p.proargnames, p.proargtypes, p.proargmodes) with ordinality as a(name, type, mode, idx)
    where a.type is not null -- only input arguments
    group by p.oid
  )
  select
    p.proname as name,
    coalesce(a.args, '[]'::json) as args,
    p.proretset as returns_set,
    (t.typtype = 'c' or coalesce(p.proargmodes::text[] && '{t,b,o}', false)) as returns_composite,
    p.prorettype = 'void'::regtype as returns_void,
    -- the table behind the return type, when it is a table or view of the exposed schema
    (select c.relname from pg_class c where c.oid = t.typrelid and c.relnamespace = $1::regnamespace and c.relkind <> 'c') as returns_table,
    -- column names of a composite result: OUT / INOUT / TABLE arguments when the function declares
    -- them, otherwise the attributes of the returned row type
    coalesce(
      (select json_agg(o.name order by o.idx)
         from unnest(p.proargnames, p.proargmodes) with ordinality as o(name, mode, idx)
        where o.mode in ('o', 'b', 't')),
      (select json_agg(att.attname order by att.attnum)
         from pg_attribute att
        where att.attrelid = t.typrelid and t.typrelid <> 0 and att.attnum > 0 and not att.attisdropped),
      '[]'::json) as out_columns,
    p.provolatile as volatility,
    pg_get_function_identity_arguments(p.oid) as signature
  from pg_proc p
  left join arguments a on a.oid = p.oid
  join pg_type t on t.oid = p.prorettype
  where p.pronamespace = $1::regnamespace
    and p.prokind = 'f'
    and p.prorettype <> 'trigger'::regtype
    and p.prorettype <> 'event_trigger'::regtype
    and coalesce(a.callable, true)
  order by p.proname, p.oid`;

/**
 * Read the catalog with a privileged pool and return an immutable snapshot:
 *
 *   { version, schema,
 *     tables: Map(name -> { name, sql, isView, pk: [..], columns: Map(name -> { name, type, isJson }) }),
 *     relationships: Map(origin -> [{ table, foreignTable, cardinality, constraint, columns: [[col, fcol]], junction? }]),
 *     functions: Map(name -> [{ name, sql, args, returnsSet, returnsComposite, returnsVoid, returnsTable, outColumns, volatility, signature }]) }
 */
export async function loadSchemaCache(adminPool, { schema = 'public' } = {}) {
  const client = await adminPool.connect();
  let version;
  let tableRows;
  let relRows;
  let fnRows;
  try {
    // One snapshot for all four queries, so the pieces always describe the same schema.
    await client.query('begin isolation level repeatable read read only');
    ({ rows: [{ version }] } = await client.query('select _stack.schema_version()::text as version'));
    ({ rows: tableRows } = await client.query(TABLES_SQL, [schema]));
    ({ rows: relRows } = await client.query(RELATIONSHIPS_SQL, [schema]));
    ({ rows: fnRows } = await client.query(FUNCTIONS_SQL, [schema]));
    await client.query('commit');
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  } finally {
    client.release();
  }

  const tables = new Map();
  for (const row of tableRows) {
    const columns = new Map();
    for (const col of row.columns) {
      columns.set(col.name, { name: col.name, type: col.type, isJson: col.base === 'json' || col.base === 'jsonb' });
    }
    tables.set(row.name, {
      name: row.name,
      sql: `${q(schema)}.${q(row.name)}`,
      isView: row.kind === 'v' || row.kind === 'm',
      pk: row.pk,
      columns,
    });
  }

  // Direct relationships in both directions, as PostgREST's addInverseRels does.
  const relationships = new Map();
  const add = (rel) => {
    if (!relationships.has(rel.table)) relationships.set(rel.table, []);
    relationships.get(rel.table).push(rel);
  };
  const m2o = [];
  for (const row of relRows) {
    const columns = row.columns.map((col, i) => [col, row.foreign_columns[i]]);
    const swapped = columns.map(([a, b]) => [b, a]);
    const isSelf = row.table === row.foreign_table;
    const base = { table: row.table, foreignTable: row.foreign_table, constraint: row.constraint, columns, isSelf };
    if (row.one_to_one) {
      add({ ...base, cardinality: 'O2O' });
      add({ ...base, table: row.foreign_table, foreignTable: row.table, columns: swapped, cardinality: 'O2O' });
    } else {
      add({ ...base, cardinality: 'M2O' });
      add({ ...base, table: row.foreign_table, foreignTable: row.table, columns: swapped, cardinality: 'O2M' });
      m2o.push(base);
    }
  }
  // Many-to-many: a junction table with foreign keys to two tables whose FK columns are all part
  // of its primary key (PostgREST's addM2MRels).
  for (const one of m2o) {
    for (const two of m2o) {
      if (one.table !== two.table || one.constraint === two.constraint) continue;
      const junctionTable = tables.get(one.table);
      const fkCols = [...one.columns.map((c) => c[0]), ...two.columns.map((c) => c[0])];
      if (!junctionTable || !fkCols.every((c) => junctionTable.pk.includes(c))) continue;
      add({
        table: one.foreignTable,
        foreignTable: two.foreignTable,
        isSelf: one.foreignTable === two.foreignTable,
        cardinality: 'M2M',
        constraint: null,
        columns: [],
        junction: {
          table: one.table,
          constraint1: one.constraint,
          constraint2: two.constraint,
          sourceColumns: one.columns.map(([jcol, col]) => [col, jcol]), // [origin column, junction column]
          targetColumns: two.columns.map(([jcol, col]) => [col, jcol]), // [target column, junction column]
        },
      });
    }
  }

  const functions = new Map();
  for (const row of fnRows) {
    if (!functions.has(row.name)) functions.set(row.name, []);
    functions.get(row.name).push({
      name: row.name,
      sql: `${q(schema)}.${q(row.name)}`,
      args: row.args,
      returnsSet: row.returns_set,
      returnsComposite: row.returns_composite,
      returnsVoid: row.returns_void,
      returnsTable: row.returns_table,
      outColumns: row.out_columns,
      volatility: row.volatility, // 'v' volatile, 's' stable, 'i' immutable
      signature: row.signature,
    });
  }

  return Object.freeze({ version, schema, tables, relationships, functions });
}
