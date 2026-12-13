// Since 30 October 2026 Supabase gives a NEW table in "public" to nobody (changelog 45329). The test database behaves
// the same (tests/stack/supabase-defaults-2026-10-30.sql), so a migration that forgets its grants fails here instead of
// on live with "permission denied for table contacts" in the middle of saving an agency.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startStack, BASELINE } from './stack/mini.mjs';
import { seed } from './fixtures.mjs';

let stack, f;
before(async () => { stack = await startStack({ name: 'grants' }); f = await seed(stack); });
after(async () => { await stack.close(); });
const priv = async (role, table) => (await stack.sql("select string_agg(p, ',' order by p) as p from unnest(array['delete','insert','select','update']) p where has_table_privilege($1, 'public.' || $2, p)", [role, table])).rows[0].p || '';

test('every table a migration creates brings its own grants: what the app needs, nothing for a visitor without a login', async () => {
  const want = { contacts: 'delete,insert,select,update', notes: 'delete,insert,select,update', assistant_chats: 'delete,insert,select,update', assistant_proposals: 'delete,insert,select,update',
    // ai_usage: read, and insert on named columns only (never the date). invites: nothing at all; the app asks casa_my_access().
    assistant_turns: 'insert,select,update', ai_usage: 'select', assistant_reports: 'insert,select', workspace_admin: 'select', invites: '',
    // app_admins: nothing at all; the app asks casa_is_admin() (061)
    app_admins: '' };
  // the tables that exist now but not in the live layout: exactly the ones the migrations made
  const live = await startStack({ name: 'grantslive', sql: BASELINE });
  const before = new Set((await live.sql("select tablename from pg_tables where schemaname = 'public'")).rows.map(r => r.tablename));
  await live.close();
  const made = (await stack.sql("select tablename from pg_tables where schemaname = 'public' order by 1")).rows.map(r => r.tablename).filter(t => !before.has(t));
  assert.deepEqual(made, Object.keys(want).sort(), 'a migration made a table this test does not know: decide its grants and add it here');
  for (const t of made) {
    assert.equal(await priv('authenticated', t), want[t], t + ' for a signed-in person');
    assert.equal(await priv('anon', t), '', t + ' for a visitor without a login');
  }
  const cols = (await stack.sql("select string_agg(a.attname, ',' order by a.attname) as c from pg_attribute a where a.attrelid = 'public.ai_usage'::regclass and a.attnum > 0 and not a.attisdropped and has_column_privilege('authenticated', 'public.ai_usage', a.attname, 'insert')")).rows[0].c;
  assert.equal(cols, 'cache_read_tokens,cache_write_tokens,cost_microusd,input_tokens,kind,model,output_tokens,turn_id,user_id,workspace_id', 'a usage row can be filed with its cost, never with a date or an id of its own');
});

test('the forms keep working after the migrations: adding an agency or a guest also writes its contact', async () => {
  // exactly what failed in the review: the contact-sync trigger runs with the caller's rights
  const a = await stack.sqlAs(f.owner.token, "insert into agencies (workspace_id, name, commission_bps) values ($1, 'After the grants', 1000) returning id", [f.ws]);
  assert.equal(a.rowCount, 1);
  assert.equal((await stack.sqlAs(f.owner.token, "select kind from contacts where name = 'After the grants'")).rows[0].kind, 'agency');
  assert.equal((await stack.sqlAs(f.owner.token, "insert into guests (workspace_id, name, preferences) values ($1, 'Guest after the grants', '[]') returning id", [f.ws])).rowCount, 1);
  assert.equal((await stack.sqlAs(f.owner.token, 'delete from agencies where id = $1', [a.rows[0].id])).rowCount, 1);
  // and the new assistant's own tables, as the app reaches them
  assert.ok((await stack.rpc(f.owner.token, 'assistant_preflight', { p_workspace: f.ws, p_chat: 'all' })).member);
  assert.equal((await stack.sqlAs(f.viewer.token, 'select count(*)::int n from notes')).rows[0].n >= 1, true, 'a member who may only look can read');
});
