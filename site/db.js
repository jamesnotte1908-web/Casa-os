// Supabase: auth, data, realtime, storage. Everything the app persists goes through here.
import { createClient } from '@supabase/supabase-js';
import { uid, fmtDay } from './lib.js?v9ydwmzzgi';
import { t } from './i18n.js?v9ydwmzzgi';
import { cleanName } from './assistant/owner.js';

const cfg = window.CASA_CONFIG || {};
export const sb = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

export const configured = () => cfg.SUPABASE_URL && !/YOUR-PROJECT/.test(cfg.SUPABASE_URL) && cfg.SUPABASE_ANON_KEY && !/YOUR-ANON|PASTE-YOUR/.test(cfg.SUPABASE_ANON_KEY);

// Google is asked to show its account list every time (James, 13 December 2026: two Google accounts, one per set of
// villas; after Sign out, Google signed him straight back into the last account without asking).
export async function signInWithGoogle() {
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + window.location.pathname, queryParams: { prompt: 'select_account' } } });
  if (error) throw error;
}
// Sign out always signs this phone out. With no connection Supabase cannot tell the server and then keeps the session
// (even with scope 'local'), so after Reload he was still in. The login stored on the phone is removed here instead.
// The loading screen's names and villa photos (site/app.js, Splash): forgotten at sign-out, so the next account to sign in
// on this phone never sees them. "casa.splash" alone is the one value kept for every account before 14 December 2026.
export const SPLASH = 'casa.splash.';
export function forgetSplash() {
  try {   // the keys first, then the removals: the order of the keys may change as they go (Safari)
    const keys = []; for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    keys.filter(k => k === 'casa.splash' || (k && k.startsWith(SPLASH))).forEach(k => localStorage.removeItem(k));
  } catch (e) { /* storage blocked: nothing kept there */ }
}
export async function signOut() {
  forgetSplash();
  let error = null;
  try { ({ error } = await sb.auth.signOut()); } catch (e) { error = e; }
  if (!error) return;
  try { const k = sb.auth.storageKey; localStorage.removeItem(k); localStorage.removeItem(k + '-code-verifier'); localStorage.removeItem(k + '-user'); } catch (e) { /* storage blocked: nothing kept there either */ }
}
// The name he typed for himself, kept with his login (site/assistant/owner.js). Answers the updated login.
export async function setMyName(name) {
  const display_name = cleanName(name);
  if (!display_name) throw new Error(t('Type your name first.'));
  const { data, error } = await sb.auth.updateUser({ data: { display_name } });
  if (error) throw error;
  return data && data.user;
}
// The login as Supabase has it now, not the copy this phone kept at sign-in (up to an hour old): a name typed since on
// another phone or in another browser shows here first. A refresh, not getUser: it also keeps the new copy on the phone,
// which Supabase hands back each time the app comes back on screen (with the old copy the app asked again, offline).
export async function freshUser() { const { data, error } = await sb.auth.refreshSession(); if (error) throw error; return data && data.user; }
export async function token() { const { data } = await sb.auth.getSession(); return data.session ? data.session.access_token : null; }

// The one place a database error becomes words a person can act on. (ops.js called this before it existed,
// so every failed save in Operations threw "db.plainError is not a function" instead of showing a message.)
export function plainError(e) {
  const m = String(e && e.message || e);
  // Migration 008 (a villa is closed instead of deleted): the database refuses in English; he reads it in his language.
  // Closing a villa that still has stays to come: their names stay, their days are written as the app writes days.
  const ahead = /this villa still has stays to come: (.*?)\. Cancel them or move them to another villa first/i.exec(m);
  if (ahead) {
    const list = [...ahead[1].matchAll(/(.+?) \((\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})\)(?:, |$)/g)].map(x => (x[1] === 'a stay' ? t('a stay') : x[1]) + ' (' + fmtDay(x[2]) + ' – ' + fmtDay(x[3]) + ')').join(', ');
    return t('This villa still has stays to come:') + ' ' + (list || ahead[1]) + '. ' + t('Cancel them or move them to another villa first.');
  }
  if (/this villa is closed, so it takes no stay to come/i.test(m)) return t('This villa is closed, so it takes no stay to come. Reopen it in Settings, Villas, to book it again.');
  if (/this villa is closed/i.test(m)) return t('This villa is closed. Reopen it in Settings, Villas, to book it again.');
  if (/this villa has a history/i.test(m)) return t('This villa has a history, so it is closed instead of deleted: its past stays in your totals.');
  if (/bookings_check|departure/i.test(m)) return t('The last night must come after the first night.');
  if (/row-level security|permission/i.test(m)) return t('You can look but not change things here — ask the owner for edit rights.');
  if (/Cannot coerce the result|PGRST116/i.test(m)) return t('That could not be saved: the record was not found. Close the app, open it again and try once more.');
  if (/duplicate key|unique/i.test(m)) return t('That one is already in — see the existing record.');
  if (/network|fetch/i.test(m)) return t('No connection. Your words are kept — try again in a moment.');
  return m;
}

// ---- workspace ----
export async function myWorkspaces(user) {
  // claim invites that match my email
  await sb.from('members').update({ user_id: user.id }).is('user_id', null).ilike('email', user.email);
  let { data, error } = await sb.from('members').select('workspace_id, role, workspaces(id, name, owner_id)').or('user_id.eq.' + user.id + ',email.ilike.' + user.email);
  if (error && (error.code === '401' || /jwt|expired|401|unauthor/i.test(error.message || ''))) {
    // stale token: refresh once and retry, otherwise sign out cleanly
    const { data: rs } = await sb.auth.refreshSession();
    if (!rs || !rs.session) { await sb.auth.signOut(); const e = new Error('SIGNED_OUT'); e.code = 'SIGNED_OUT'; throw e; }
    ({ data, error } = await sb.from('members').select('workspace_id, role, workspaces(id, name, owner_id)').or('user_id.eq.' + user.id + ',email.ilike.' + user.email));
  }
  if (error) throw error;
  return (data || []).filter(m => m.workspaces).map(m => ({ id: m.workspaces.id, name: m.workspaces.name, role: m.role, owner_id: m.workspaces.owner_id }));
}
export async function createWorkspace(user, name, houses, invites) {
  const { data: ws, error } = await sb.from('workspaces').insert({ name, owner_id: user.id }).select().single();
  if (error) throw error;
  const { error: e2 } = await sb.from('members').insert({ workspace_id: ws.id, email: user.email.toLowerCase(), role: 'owner', user_id: user.id });
  if (e2) throw e2;
  const hs = houses.map((h, i) => ({ workspace_id: ws.id, name: h.name, short_name: (h.short_name || '').trim() || h.name.trim(), description: h.description || null, accent: h.accent, sort_order: i }));
  const { data: created, error: e3 } = await sb.from('houses').insert(hs).select();
  if (e3) throw e3;
  for (let i = 0; i < houses.length; i++) {
    if (houses[i].file) {
      const path = await uploadFile(ws.id, 'houses', houses[i].file);
      await sb.from('houses').update({ photo_path: path }).eq('id', created[i].id);
    }
  }
  const inv = invites.filter(x => x.email && x.email.toLowerCase() !== user.email.toLowerCase()).map(x => ({ workspace_id: ws.id, email: x.email.toLowerCase().trim(), role: x.role || 'manager' }));
  if (inv.length) { const { error: e4 } = await sb.from('members').insert(inv); if (e4) throw e4; }
  return ws;
}

export async function loadAll(wsId) {
  const q = (t, order) => Promise.race([sb.from(t).select('*').eq('workspace_id', wsId).order(order || 'created_at', { ascending: true }), new Promise(r => setTimeout(() => r({ data: null, error: { message: t + ' took too long' } }), 12000))]);
  const [houses, agencies, bookings, expenses, tasks, messages, facts, memories, members, ailog, chats, guests, hdt, stt, gsv, sev, grq] = await Promise.all([
    q('houses', 'sort_order'), q('agencies', 'name'), q('bookings', 'arrival'), q('expenses', 'date'), q('tasks'), q('messages'), q('facts'), q('memories', 'updated_at'), q('members'), q('ai_log'), q('chats'),
    q('guests', 'name'), q('house_default_tasks', 'sort_order'), q('stay_tasks', 'sort_order'), q('guest_services'), q('stay_events'), q('guest_requests')
  ]);
  const err = [houses, bookings, expenses, tasks].find(r => r.error);
  if (err) throw err.error;
  const or = (r) => r.error ? [] : (r.data || []);
  // What the database offers. Each migration raises casa_schema_version(); 0 means none has run, and the site then
  // behaves exactly as before. The new assistant shows only where workspace_admin.assistant_v2 is switched on.
  const [ver, admin] = await Promise.all([
    sb.rpc('casa_schema_version').then(r => (r.error ? 0 : Number(r.data) || 0), () => 0),
    sb.from('workspace_admin').select('*').eq('workspace_id', wsId).maybeSingle().then(r => (r.error ? null : r.data), () => null)
  ]);
  return { schema: ver, admin, houses: houses.data, agencies: or(agencies), bookings: bookings.data, expenses: expenses.data, tasks: tasks.data, messages: or(messages), facts: or(facts), memories: or(memories), members: or(members), ailog: or(ailog), chats: or(chats), chatsMissing: !!chats.error, guests: or(guests), house_default_tasks: or(hdt), stay_tasks: or(stt), guest_services: or(gsv), stay_events: or(sev), guest_requests: or(grq), opsMissing: !!stt.error };
}

// realtime: one channel, one callback per table with the changed row
// local write bus: every write is shown on this device instantly, without waiting for realtime
const listeners = new Set();
export function onLocalWrite(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(table, row, type) { listeners.forEach(fn => { try { fn(table, { eventType: type, new: row, old: row }); } catch (e) {} }); }

export async function subscribe(wsId, onChange) {
  try { const { data } = await sb.auth.getSession(); if (data.session) sb.realtime.setAuth(data.session.access_token); } catch (e) {}
  const ch = sb.channel('ws-' + wsId);
  ['houses', 'bookings', 'expenses', 'tasks', 'messages', 'facts', 'members', 'agencies', 'chats', 'guests', 'house_default_tasks', 'stay_tasks', 'guest_services', 'stay_events', 'guest_requests', 'memories'].forEach(t => {
    ch.on('postgres_changes', { event: '*', schema: 'public', table: t, filter: 'workspace_id=eq.' + wsId }, payload => onChange(t, payload));
  });
  ch.subscribe();
  return () => sb.removeChannel(ch);
}
export function applyChange(list, payload) {
  const row = payload.eventType === 'DELETE' ? payload.old : payload.new;
  if (!row || !row.id) return list;
  if (payload.eventType === 'DELETE') return list.filter(x => x.id !== row.id);
  const i = list.findIndex(x => x.id === row.id);
  if (i < 0) return list.concat([row]);
  const next = list.slice(); next[i] = Object.assign({}, next[i], row); return next;
}

// ---- database functions (the new assistant: cards are confirmed, undone and dismissed in the database) ----
export async function rpc(fn, args) { const { data, error } = await sb.rpc(fn, args || {}); if (error) throw error; return data; }
// After a card is confirmed or undone the database has written rows this device has not seen yet. Show the row it
// returned at once, then ask the shell to load everything again (a confirm can touch several tables).
const reloaders = new Set();
export function onReload(fn) { reloaders.add(fn); return () => reloaders.delete(fn); }
export function requestReload() { reloaders.forEach(fn => { try { fn(); } catch (e) {} }); }
export function showResult(result) {
  if (!result || !result.table) return;
  if (result.after && result.after.id) emit(result.table, result.after, 'UPDATE');
  else if (result.deleted && result.id) emit(result.table, { id: result.id }, 'DELETE');
  requestReload();
}

// rows of one table that are not removed (Settings lists such as contacts and notes)
export async function list(table, wsId, order) { const { data, error } = await sb.from(table).select('*').eq('workspace_id', wsId).is('deleted_at', null).order(order || 'created_at', { ascending: true }); if (error) throw error; return data || []; }

// ---- writes (all return the saved row) ----
async function one(p) { const { data, error } = await p; if (error) throw error; return data; }
export const insert = async (t, row) => { const r = await one(sb.from(t).insert(row).select().single()); emit(t, r, 'INSERT'); return r; };
export const update = async (t, id, patch) => { const r = await one(sb.from(t).update(patch).eq('id', id).select().single()); emit(t, r, 'UPDATE'); return r; };
// The same, for a row that may have been removed elsewhere: returns null instead of failing.
export const updateIfThere = async (t, id, patch) => { const r = await one(sb.from(t).update(patch).eq('id', id).select().maybeSingle()); if (r) emit(t, r, 'UPDATE'); return r; };
// Take a row off this device's lists without touching the database (it is already gone there).
export const forget = (t, id) => emit(t, { id }, 'DELETE');
export const softDelete = (t, id) => update(t, id, { deleted_at: new Date().toISOString() });
export const restore = (t, id) => update(t, id, { deleted_at: null });
// removed rows, newest first, for Settings > Removed and cancelled (the ordinary lists never load them)
export async function listRemoved(table, wsId) { const { data, error } = await sb.from(table).select('*').eq('workspace_id', wsId).not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(50); if (error) throw error; return (data || []).filter(r => r.deleted_at); }
export const remove = async (t, id) => { const r = await one(sb.from(t).delete().eq('id', id).select().maybeSingle()); emit(t, r || { id }, 'DELETE'); return r; };

// The agency of this workspace with exactly this name, whatever the capitals. Compared here, not with a pattern in the
// database: there "_" and "%" in a name stand for any letter, so "Ibiza_Homes" also found "IbizaXHomes" and the wrong
// agency got the new percentage.
async function agencyNamed(wsId, name) {
  const key = String(name || '').trim().toLowerCase();
  const { data } = await sb.from('agencies').select('*').eq('workspace_id', wsId);
  return (data || []).find(a => String(a.name || '').trim().toLowerCase() === key) || null;
}
export async function upsertAgency(wsId, name, bps) {
  const data = await agencyNamed(wsId, name);
  if (data) { if (bps && !data.commission_bps) return update('agencies', data.id, { commission_bps: bps }); return data; }
  return insert('agencies', { workspace_id: wsId, name, commission_bps: bps || null });
}
// Settings > Agencies. There the owner sets an agency's usual percentage himself, so a percentage typed for an agency
// that is already in the list replaces the old one. (upsertAgency above is for a stay saved from the chat: it only fills
// in a percentage that is missing, because one stay at another rate must not change the agency's usual rate.)
// Only the agency is written: stays already in the records keep the percentage and the commission they were saved with.
// Says what happened, so the screen can say it: 'added', 'changed' or 'same'.
export async function setAgency(wsId, name, bps) {
  const data = await agencyNamed(wsId, name);
  if (!data) return { did: 'added', row: await insert('agencies', { workspace_id: wsId, name, commission_bps: bps || null }) };
  if (bps == null || (data.commission_bps || null) === (bps || null)) return { did: 'same', row: data };
  return { did: 'changed', row: await update('agencies', data.id, { commission_bps: bps || null }) };
}

// ---- storage ----
export async function uploadFile(wsId, folder, file, ext) {
  const path = wsId + '/' + folder + '/' + uid() + '.' + (ext || (file.type === 'application/pdf' ? 'pdf' : 'jpg'));
  const { error } = await sb.storage.from('files').upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}
export async function signedUrl(path, seconds) {
  if (!path) return null;
  const { data, error } = await sb.storage.from('files').createSignedUrl(path, seconds || 3600);
  if (error) return null;
  return data.signedUrl;
}

export function sessionWithTimeout(ms) { return Promise.race([sb.auth.getSession(), new Promise(r => setTimeout(() => r({ data: { session: null }, timedOut: true }), ms || 8000))]); }

export async function insertMany(t, rows) { if (!rows.length) return []; const { data, error } = await sb.from(t).insert(rows).select(); if (error) throw error; (data || []).forEach(r => emit(t, r, 'INSERT')); return data; }
