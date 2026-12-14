window.addEventListener('error', e => { if (/import|module|export|does not provide/i.test(String(e.message))) { const r = document.getElementById('root'); if (r) r.innerHTML = '<div class="auth"><div class="box"><div class="brand" style="font-size:26px">A file failed to load</div><p class="muted" id="casa-import-error">' + String(e.message).replace(/</g, '&lt;') + '</p><p class="muted">Re-upload the whole site folder and hard-refresh.</p></div></div>'; } });
// Casa OS — app shell: sign-in, first-run setup, workspace data, realtime, tabs.
import { html, render } from './h.js?v9ydwmzzgi';
import { useState, useEffect, useMemo } from 'preact/hooks';
import { fmtFull, today, ACCENTS } from './lib.js?v9ydwmzzgi';
import * as db from './db.js?v9ydwmzzgi';
import { workerConfigured, shrinkForUpload } from './ai.js?v9ydwmzzgi';
import { useToast, Chips, Field, Guard } from './ui.js?v9ydwmzzgi';
import { Today, Calendar, Todo, Accounts } from './screens.js?v9ydwmzzgi';
import { Operations, StayOps, ensureStayTasks } from './ops.js?v9ydwmzzgi';
import { runningVersion, checkForUpdate, fetchIndex } from './update.js?v9ydwmzzgi';
import { Chat } from './chat.js?v9ydwmzzgi';
import { Chat2 } from './chat2.js?v9ydwmzzgi';
import { BookingForm, ExpenseForm, BookingDetail, ExpenseDetail, ClashSheet, Settings } from './forms.js?v9ydwmzzgi';
import { t, getLang, startAutoTranslate } from './i18n.js?v9ydwmzzgi';
import './theme.js?v9ydwmzzgi';
import { openVillas } from './villas.js?v9ydwmzzgi';
import { cleanName, typedName, googleFirstName } from './assistant/owner.js';

const TABS = () => [['today', t('Today')], ['ops', t('Operations')], ['chat', t('Chat')], ['calendar', t('Calendar')], ['tasks', t('To do')], ['money', t('Accounts')]];

function App() {
  const [user, setUser] = useState(undefined);
  const [spaces, setSpaces] = useState(null);
  const [ws, setWs] = useState(null);
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [access, setAccess] = useState(undefined); // invite-only (migration 060): undefined = not asked yet, null = the database has no such check
  const [toast, setToast] = useToast();

  useEffect(() => {
    if (!db.configured()) { setErr('config'); setUser(null); return; }
    db.sessionWithTimeout(8000).then(({ data }) => setUser(data.session ? data.session.user : null));
    const { data: sub } = db.sb.auth.onAuthStateChange((_e, s) => setUser(s ? s.user : null));
    return () => sub.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (user === null) db.forgetSplash();   // signed out: whoever signs in next gets no other account's name or photo
    if (!user) { setSpaces(null); setWs(null); setData(null); return; }
    db.myWorkspaces(user).then(list => { setSpaces(list); const saved = localStorage.getItem('casa.ws'); setWs(list.find(w => w.id === saved) || list[0] || null); }).catch(e => { if (e && e.code === 'SIGNED_OUT') { setUser(null); return; } setErr(e.message || 'Could not load your workspace'); setSpaces(null); }); // spaces stays null: "Could not load", never the setup screens
  }, [user && user.id]);
  // Signed in but in no workspace: ask the database whether this address was invited before offering to set one up.
  useEffect(() => {
    if (!user || spaces === null || spaces.length) { setAccess(undefined); return; }
    let alive = true;
    db.rpc('casa_my_access').then(a => { if (alive) setAccess(a && typeof a.invited === 'boolean' ? a : null); }).catch(() => { if (alive) setAccess(null); });
    return () => { alive = false; };
  }, [user && user.id, spaces && spaces.length]);
  useEffect(() => {
    if (!ws) return;
    localStorage.setItem('casa.ws', ws.id); splashKeep('last', ws.id);
    let alive = true;
    setErr(null);
    db.loadAll(ws.id).then(d => {
      if (!alive) return; setData(d);
      // what the loading screen shows next time this workspace opens: its own name and villa photo, under its own key;
      // a photo link that answers after he left this workspace or signed out writes nothing (review of 14 December)
      const h = d.houses[0], name = d.houses.length === 1 ? h.name : ws.name, keep = url => splashKeep(ws.id, JSON.stringify({ name, url }));
      if (h && h.photo_path) db.signedUrl(h.photo_path, 7 * 86400).then(url => { if (alive) keep(url); }, () => { if (alive) keep(null); }); else keep(null);
    }).catch(e => setErr(e.message));
    const apply = (table, payload) => setData(d => { if (!d) return d; const key = table === 'ai_log' ? 'ailog' : table; if (!d[key]) { return Object.assign({}, d, { [key]: db.applyChange([], payload) }); } return Object.assign({}, d, { [key]: db.applyChange(d[key], payload) }); });
    const offLocal = db.onLocalWrite(apply);
    // a confirmed or undone card wrote rows in the database: load them again, quietly
    let reloading = null;
    const offReload = db.onReload(() => { clearTimeout(reloading); reloading = setTimeout(() => db.loadAll(ws.id).then(d => { if (alive) setData(d); }).catch(() => {}), 150); });
    let offRt = () => {};
    db.subscribe(ws.id, apply).then(off => { offRt = off; }).catch(() => {});
    return () => { alive = false; clearTimeout(reloading); offLocal(); offReload(); offRt(); };
  }, [ws && ws.id]);

  if (err === 'config') return html`<div class="auth"><div class="box"><div class="brand">Casa OS</div><p class="muted">config.js still has the placeholder values. Open <b>config.js</b>, paste your Supabase URL, anon key and Worker URL, save, and redeploy.</p></div></div>`;
  if (user === undefined) return html`<${Splash} id=${splashGet('last')} />`;
  if (!user) return html`<${SignIn} />`;
  if (spaces === null && err) return html`<div class="auth"><div class="box"><div class="brand" style="font-size:28px;">Could not load</div><p class="muted" style="margin:0;">${err}</p><button class="btn" onClick=${() => location.reload()}>Try again</button><button class="btn soft" onClick=${async () => { await db.signOut(); location.reload(); }}>Sign out</button></div></div>`;
  if (spaces === null) return html`<${Splash} id=${splashGet('last')} />`;
  if (!ws && access === undefined) return html`<${Splash} />`;
  if (!ws && access && access.invited === false) return html`<${NotInvited} user=${user} />`;
  if (!typedName(user)) return html`<${YourName} guess=${googleFirstName(user)} onDone=${u => { if (u) setUser(u); }} />`;
  if (!ws) return html`<${Onboarding} user=${user} onDone=${w => { const full = Object.assign({ role: 'owner' }, w); setSpaces([full]); setWs(full); }} />`;
  if (!data) return err ? html`<div class="auth"><div class="box"><div class="brand" style="font-size:28px;">Could not load</div><p class="muted" style="margin:0;">${err}</p><button class="btn" onClick=${() => location.reload()}>Try again</button><button class="btn soft" onClick=${async () => { await db.signOut(); location.reload(); }}>Sign out</button></div></div>` : html`<${Splash} id=${ws.id} />`;
  return html`<${Shell} user=${user} ws=${ws} spaces=${spaces} data=${data} toast=${setToast} setWs=${w => { setData(null); setWs(w); }} />${toast && html`<div class="toast">${toast}</div>`}`;
}

// The loading screen shows the name and villa photo of the workspace being opened, as at its last load (James, 14 December
// 2026: after changing account or workspace it showed the other one's name and photo until the next open; one value was
// kept for every account and never forgotten). Each workspace has its own entry; "last" names the workspace this phone
// opened last, for the moments before the login is known. Sign-out forgets them all (db.forgetSplash).
const splashGet = k => { try { return localStorage.getItem(db.SPLASH + k); } catch (e) { return null; } };
const splashKeep = (k, v) => { try { localStorage.setItem(db.SPLASH + k, v); } catch (e) { /* storage full or blocked: the plain screen shows */ } };
// Asked once after sign-in, while the app has no name for him: the one he types is what the app and the assistant call
// him (James, 14 December 2026: the first word of his Google name or email showed "Ibiza"). The box starts with the first
// name on his Google account; asked once, and Settings changes it later.
function YourName({ guess, onDone }) {
  // the box starts with the Google first name, for him to keep or change
  const [name, setName] = useState(guess || ''); const [busy, setBusy] = useState(false); const [error, setError] = useState(null);
  // Before asking, the app asks Supabase for the login as it is now: this phone's copy can be an hour old, and a name
  // typed since in another browser would otherwise be asked again and the Google guess saved over it at one tap.
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    let on = true;
    db.freshUser().then(u => { if (!on) return; if (u && typedName(u)) onDone(u); else setChecked(true); }, () => { if (on) setChecked(true); });
    return () => { on = false; };
  }, []);
  const ok = !!cleanName(name) && !busy;
  async function save() {
    if (!ok) return; setBusy(true); setError(null);
    // the server's own words are in English ("Load failed" in Safari offline): the person is told in his language
    try { onDone(await db.setMyName(name)); } catch (e) { setError(t('Could not save. Try again.')); setBusy(false); }
  }
  if (!checked) return html`<${Splash} id=${splashGet('last')} />`;
  return html`<div class="auth"><div class="box">
    <div class="brand" style="font-size:30px;">${t('Your name')}</div>
    <p class="muted" style="margin:0;">${t('What should Casa OS call you? You can change it later in Settings.')}</p>
    <input class="input" value=${name} maxlength="40" autocomplete="given-name" aria-label=${t('Your name')} placeholder=${t('First name')} onInput=${e => setName(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') save(); }} />
    ${error && html`<p class="bad" style="margin:0;font-weight:700;">${error}</p>`}
    <button class="btn primary" disabled=${!ok} onClick=${save}>${t('Continue')}</button>
    <button class="btn soft" onClick=${async () => { try { await db.signOut(); } catch (e) { /* signed out locally all the same */ } location.reload(); }}>${t('Sign out')}</button>
  </div></div>`;
}

function Splash({ id }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 15000); return () => clearTimeout(t); }, []);
  if (slow) return html`<div class="auth"><div class="box"><div class="brand" style="font-size:28px;">Taking too long</div><p class="muted" style="margin:0;">Usually a slow connection or a paused Supabase project (free projects pause after a week — open supabase.com and press Restore).</p><button class="btn" onClick=${() => location.reload()}>Try again</button><button class="btn soft" onClick=${async () => { try { await db.signOut(); } catch (e) {} localStorage.removeItem('casa.ws'); location.reload(); }}>Sign out and retry</button></div></div>`;
  const cached = (() => { try { const c = id ? JSON.parse(splashGet(id) || 'null') : null; return c && typeof c.name === 'string' ? c : null; } catch (e) { return null; } })();
  return html`<div class="splash">
    ${cached && cached.url ? html`<img src=${cached.url} alt="" onError=${e => { e.target.style.display = 'none'; }} />` : html`<div class="mark">C</div>`}
    <div class="name">${cached && cached.name ? cached.name : 'Casa OS'}</div>
    <div class="bar"><i></i></div>
  </div>`;
}

function SignIn() {
  const [busy, setBusy] = useState(false);
  return html`<div class="auth"><div class="box">
    <div class="brand">Casa OS</div>
    <p class="muted" style="margin:0;">Your villas, your bookings, your accounts. Sign in with the Google account you were invited with.</p>
    <button class="gbtn" disabled=${busy} onClick=${async () => { setBusy(true); try { await db.signInWithGoogle(); } catch (e) { setBusy(false); alert(e.message); } }}>
      <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.8 6C12.4 13.3 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.6A14.6 14.6 0 0 1 9.5 24c0-1.6.3-3.1.8-4.6l-7.8-6A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.2 0 11.6-2 15.4-5.6l-7.5-5.8c-2.1 1.4-4.8 2.3-7.9 2.3-6.3 0-11.6-3.8-13.5-9.1l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>
      ${busy ? 'Opening Google…' : 'Continue with Google'}
    </button>
    <p class="muted" style="margin:0;font-size:14px;">Invite-only. If your address is not on the list you will see an empty setup screen — ask the owner to add you.</p>
  </div></div>`;
}

// Invite-only: an address nobody invited gets no workspace and no assistant. (The database refuses it too; this screen
// only says so in plain words.)
function NotInvited({ user }) {
  return html`<div class="auth"><div class="box">
    <div class="brand" style="font-size:28px;">${t('Not invited yet')}</div>
    <p class="muted" style="margin:0;">${t('Casa OS is invite-only, and this Google account is not on the list:')}</p>
    <p style="margin:0;font-weight:800;word-break:break-all;">${user.email}</p>
    <p class="muted" style="margin:0;">${t('Ask the person who invited you to add exactly this address, or sign in with the address they used.')}</p>
    <button class="btn" onClick=${() => location.reload()}>${t('Try again')}</button>
    <button class="btn soft" onClick=${async () => { await db.signOut(); location.reload(); }}>${t('Sign out')}</button>
  </div></div>`;
}

// ---------- first run ----------
function Onboarding({ user, onDone }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [houses, setHouses] = useState([{ name: '', short_name: '', description: '', accent: ACCENTS[0], file: null, preview: null }]);
  const [listed, setListed] = useState([]);
  const [inv, setInv] = useState({ email: '', role: 'manager' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const setH = (i, k, v) => setHouses(hs => hs.map((h, j) => j === i ? Object.assign({}, h, { [k]: v }) : h));
  const validHouses = houses.filter(h => h.name.trim());
  // Each address is on the list once, as it will be stored. The database refuses a second line for the same address,
  // and by then the workspace and the villas are already made: the setup stopped halfway with an error.
  const typed = inv.email.trim().toLowerCase();
  const addTo = list => list.filter(x => x.email !== typed).concat([{ email: typed, role: inv.role }]);
  // Who is let in: the list, and an address still in the box. That one used to be dropped without a word when the owner
  // went straight to "Open Casa OS", and the person he thought he had let in could not get in.
  const invites = /@/.test(typed) ? addTo(listed) : listed;
  async function finish() {
    // half an address is not thrown away either: the owner finishes it or clears the box
    if (typed && !/@/.test(typed)) { setError(t('This is not a complete address:') + ' ' + inv.email.trim() + '. ' + t('Finish it, or clear the box.')); return; }
    setBusy(true); setError(null);
    try {
      // Fix 27: villa photos are shrunk before they are stored. They used to be uploaded as taken (often 5 to 12 MB),
      // which is what left a grey box on the Today screen of a phone.
      const withPhotos = await Promise.all(validHouses.map(async h => h.file ? Object.assign({}, h, { file: await shrinkForUpload(h.file, 1400) }) : h));
      const w = await db.createWorkspace(user, name.trim() || 'My villas', withPhotos, invites); onDone(w);
    }
    catch (e) { setError(e.message); setBusy(false); }
  }
  return html`<div class="auth"><div class="box" style="max-width:520px;">
    <div class="steps">${[0, 1, 2].map(i => html`<span class=${i <= step ? 'on' : ''}></span>`)}</div>
    ${step === 0 && html`<div class="brand" style="font-size:30px;">Welcome, ${typedName(user)}</div>
      <p class="muted" style="margin:0;">Nobody has invited this Google account yet, so let us set up a fresh workspace. Takes two minutes.</p>
      <${Field} label="What shall we call it?"><input class="input" value=${name} onInput=${e => setName(e.target.value)} placeholder="Ibiza villas" /><//>
      <button class="btn primary" onClick=${() => setStep(1)}>Next — the villas</button>`}
    ${step === 1 && html`<div class="brand" style="font-size:30px;">The villas</div>
      <p class="muted" style="margin:0;">Name, a line of description, a photo if you have one. You can change everything later in Settings.</p>
      ${houses.map((h, i) => html`<div key=${i} class="card" style="display:flex;flex-direction:column;gap:10px;">
        <label class="photo" style="aspect-ratio:3/1;">${h.preview ? html`<img src=${h.preview} alt="" />` : 'Tap to add a photo (optional)'}<input type="file" accept="image/*" style="display:none;" onChange=${e => { const f = e.target.files[0]; if (f) { setH(i, 'file', f); setH(i, 'preview', URL.createObjectURL(f)); } }} /></label>
        <div class="pair" style="flex-wrap:wrap;"><input class="input" style="flex:2 1 180px;" value=${h.name} onInput=${e => setH(i, 'name', e.target.value)} placeholder="Can Blau" /><input class="input" style="flex:1 1 110px;" value=${h.short_name} onInput=${e => setH(i, 'short_name', e.target.value)} placeholder="Short: Blau" /></div>
        <input class="input" value=${h.description} onInput=${e => setH(i, 'description', e.target.value)} placeholder="6 bedrooms, Sant Josep, sleeps 12" />
        <div class="chips">${ACCENTS.map(a => html`<button key=${a} class="chip" style=${'width:40px;height:40px;padding:0;border-radius:50%;background:' + a + ';border:3px solid ' + (h.accent === a ? '#1C1A17' : '#FFFDF9')} aria-label="Colour" onClick=${() => setH(i, 'accent', a)}></button>`)}${houses.length > 1 ? html`<button class="link" style="margin-left:auto;" onClick=${() => setHouses(hs => hs.filter((_, j) => j !== i))}>Remove</button>` : null}</div>
      </div>`)}
      <button class="btn soft" onClick=${() => setHouses(hs => hs.concat([{ name: '', short_name: '', description: '', accent: ACCENTS[hs.length % ACCENTS.length], file: null, preview: null }]))}>Add another villa</button>
      <div style="display:flex;gap:8px;"><button class="btn soft" onClick=${() => setStep(0)}>Back</button><button class="btn primary" style="flex:1;" disabled=${!validHouses.length} onClick=${() => setStep(2)}>Next — who can get in</button></div>`}
    ${step === 2 && html`<div class="brand" style="font-size:30px;">Who can get in</div>
      <p class="muted" style="margin:0;">Add Gmail addresses. They sign in with Google and see this workspace straight away. Skip it and it is just you.</p>
      ${listed.map((x, i) => html`<div class="member" key=${x.email}><span class="e">${x.email}</span><span class="tag">${x.role === 'manager' ? 'Can edit' : 'Can only look'}</span><button class="link" onClick=${() => setListed(v => v.filter((_, j) => j !== i))}>Remove</button></div>`)}
      <input class="input" type="email" value=${inv.email} onInput=${e => setInv(Object.assign({}, inv, { email: e.target.value }))} placeholder="name@gmail.com" />
      <${Chips} options=${[{ value: 'manager', label: 'Can edit' }, { value: 'viewer', label: 'Can only look' }]} value=${inv.role} onChange=${r => setInv(Object.assign({}, inv, { role: r }))} />
      <button class="btn soft" disabled=${!/@/.test(inv.email)} onClick=${() => { setListed(addTo); setInv({ email: '', role: 'manager' }); }}>Add this person</button>
      ${error && html`<p class="bad" style="margin:0;font-weight:700;">${error}</p>`}
      <div style="display:flex;gap:8px;"><button class="btn soft" onClick=${() => setStep(1)}>Back</button><button class="btn primary" style="flex:1;" disabled=${busy} onClick=${finish}>${busy ? 'Setting up…' : 'Open Casa OS'}</button></div>`}
  </div></div>`;
}

// ---------- shell ----------
function Shell({ user, ws, spaces, data, toast, setWs }) {
  const [tab, setTab] = useState(localStorage.getItem('casa.tab') || 'today');
  const [activeHouse, setActiveHouse] = useState(localStorage.getItem('casa.house.' + ws.id) || 'all');
  const [sheet, setSheet] = useState(null);
  const [settings, setSettings] = useState(false);
  const [, bump] = useState(0);
  useEffect(() => { const h = () => bump(n => n + 1); window.addEventListener('casa:lang', h); return () => window.removeEventListener('casa:lang', h); }, []);
  const [langKey, setLangKey] = useState(getLang());
  useEffect(() => { const h = () => setLangKey(getLang()); window.addEventListener('casa:lang', h); return () => window.removeEventListener('casa:lang', h); }, []);
  useEffect(() => { localStorage.setItem('casa.tab', tab); if (tab !== 'chat') requestAnimationFrame(() => { const m = document.querySelector('.main'); if (m) m.scrollTop = 0; }); }, [tab]);
  useEffect(() => { localStorage.setItem('casa.house.' + ws.id, activeHouse); }, [activeHouse]);
  // A newer version of the site: loaded by itself when the app comes back to the front and nothing would be lost,
  // offered with a button otherwise (site/update.js).
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    let stop = false;
    const check = async auto => {
      const r = await checkForUpdate({ mine: runningVersion(), fetchHtml: fetchIndex, doc: document, reload: () => location.reload(), auto, store: window.sessionStorage }).catch(() => 'same');
      if (!stop && r === 'offer') setNewer(true);
    };
    const front = () => { if (document.visibilityState === 'visible') check(true); };
    document.addEventListener('visibilitychange', front); window.addEventListener('pageshow', front);
    const first = setTimeout(() => check(false), 5000), every = setInterval(() => check(false), 15 * 60 * 1000);
    return () => { stop = true; document.removeEventListener('visibilitychange', front); window.removeEventListener('pageshow', front); clearTimeout(first); clearInterval(every); };
  }, []);
  // A closed villa has no button at top (migration 008): its past shows under All villas, which stays as long as there
  // is more than one villa, closed ones included, so its income is never out of sight.
  const openVs = openVillas(data.houses);
  const choosable = id => id === 'all' ? data.houses.length > 1 : data.houses.length === 1 ? id === data.houses[0].id : openVs.some(h => h.id === id);
  useEffect(() => {
    if (data.houses.length === 1) { if (activeHouse !== data.houses[0].id) setActiveHouse(data.houses[0].id); return; }
    if (!choosable(activeHouse)) setActiveHouse('all');
  }, [data.houses.length, openVs.map(h => h.id).join()]);
  const me = data.members.find(m => m.user_id === user.id || m.email.toLowerCase() === (user.email || '').toLowerCase());
  const role = me ? me.role : (ws.owner_id === user.id ? 'owner' : 'viewer');
  const canWrite = role === 'owner' || role === 'manager';
  const shown = choosable(activeHouse) ? activeHouse : 'all';   // until the effect above has moved it
  const house = data.houses.find(h => h.id === shown);
  const accent = house ? house.accent : '#1C1A17';
  const S = Object.assign({}, data, { ws, user, role, canWrite, activeHouse: shown, accent });
  const T = today();
  const title = TABS().find(t => t[0] === tab)[1];
  const sub = (tab === 'today' ? fmtFull(T) + ' · ' : '') + (house ? house.name : t('All villas'));
  const open = s => setSheet(s);
  const aiMissing = tab === 'chat' && !workerConfigured();
  // The new assistant shows where the database has its tables (migration 052) AND this workspace's row has it on. Since
  // 061 every workspace has its row switched on (James, 13 December 2026: for all accounts, no switch). A missing or
  // unreadable row is the old assistant, exactly as the Worker reads it (assistant_preflight), so the screen never offers
  // a chat the Worker would refuse.
  const newChat = (data.schema || 0) >= 52 && !!(data.admin && data.admin.assistant_v2);

  return html`<div key=${langKey} class="shell" style=${'--acc:' + accent}>
    <header class="header">
      <div class="titlebar"><div><div class="title">${title}</div><div class="sub">${sub}</div></div><button class="small" onClick=${() => setSettings(true)}>${t('Settings')}</button></div>
      <div class="pills">
        ${(data.houses.length > 1 ? [{ id: 'all', label: 'All villas', accent: '#1C1A17' }] : []).concat((data.houses.length === 1 ? data.houses : openVs).map(h => ({ id: h.id, label: h.short_name, accent: h.accent }))).map(p => html`<button key=${p.id} class=${'pill' + (shown === p.id ? ' on' : '')} style=${shown === p.id ? 'background:' + p.accent + ';border-color:' + p.accent : ''} onClick=${() => setActiveHouse(p.id)}>${p.label}</button>`)}
      </div>
      ${spaces.length > 1 && html`<select class="input" style="margin-top:10px;min-height:40px;" value=${ws.id} onChange=${e => setWs(spaces.find(s => s.id === e.target.value))}>${spaces.map(s => html`<option value=${s.id}>${s.name}</option>`)}</select>`}
    </header>
    ${newer && html`<div class="updatebar"><span>${t('A newer version of Casa OS is ready.')}</span><button onClick=${() => location.reload()}>${t('Update')}</button></div>`}
    <div class="body">
      <nav class=${'nav' + (tab === 'chat' ? ' chat' : '')}>${TABS().map(([id, label]) => html`<button key=${id} class=${tab === id ? 'on' : ''} onClick=${() => setTab(id)}><span class="mark"></span><span>${label}</span></button>`)}</nav>
      <main class=${'main' + (tab === 'chat' ? ' chat' : '')}>
        ${aiMissing && html`<div class="strip amber">The assistant is not connected yet — fill in WORKER_URL in config.js. Everything else works.</div>`}
        ${tab === 'today' && html`<${Today} S=${S} open=${open} setTab=${setTab} toast=${toast} />`}
        ${tab === 'chat' && (newChat ? html`<${Guard}><${Chat2} S=${S} open=${open} toast=${toast} /><//>` : html`<${Chat} S=${S} open=${open} toast=${toast} />`)}
        ${tab === 'calendar' && html`<${Calendar} S=${S} open=${open} toast=${toast} />`}
        ${tab === 'tasks' && html`<${Todo} S=${S} toast=${toast} />`}
        ${tab === 'money' && html`<${Accounts} S=${S} open=${open} toast=${toast} />`}
        ${tab === 'ops' && (S.opsMissing ? html`<div class="strip amber">${t('Run ops.sql in Supabase to turn on the Operations Center.')}</div>` : html`<${Guard}><${Operations} S=${S} open=${open} toast=${toast} /><//>`)}
      </main>
    </div>
    ${sheet && sheet.kind === 'booking' && html`<${BookingDetail} S=${S} id=${sheet.id} onClose=${() => setSheet(null)} onEdit=${id => setSheet({ kind: 'booking_form', initial: { id } })} onOps=${id => setSheet({ kind: 'stay_ops', id })} toast=${toast} />`}
    ${sheet && sheet.kind === 'expense' && html`<${ExpenseDetail} S=${S} id=${sheet.id} onClose=${() => setSheet(null)} onEdit=${id => setSheet({ kind: 'expense_form', initial: { id } })} toast=${toast} />`}
    ${sheet && sheet.kind === 'booking_form' && html`<${BookingForm} S=${S} initial=${sheet.initial} onClose=${() => setSheet(null)} toast=${toast} onSaved=${b => ensureStayTasks(S, b)} />`}
    ${sheet && sheet.kind === 'stay_ops' && html`<${Guard}><${StayOps} S=${S} id=${sheet.id} onClose=${() => setSheet(null)} open=${open} toast=${toast} /><//>`}
    ${sheet && sheet.kind === 'expense_form' && html`<${ExpenseForm} S=${S} initial=${sheet.initial} onClose=${() => setSheet(null)} toast=${toast} />`}
    ${sheet && sheet.kind === 'clash' && html`<${ClashSheet} S=${S} clashes=${sheet.clashes} arrival=${sheet.arrival} departure=${sheet.departure}
      onAlongside=${() => setSheet({ kind: 'booking_form', initial: { arrival: sheet.arrival, departure: sheet.departure, house_id: sheet.house_id, allowOverlap: true } })}
      onReplace=${() => setSheet({ kind: 'booking_form', initial: { arrival: sheet.arrival, departure: sheet.departure, house_id: sheet.house_id, allowOverlap: true, cancelIds: sheet.clashes.map(c => c.id) } })}
      onBack=${() => setSheet(null)} />`}
    ${settings && html`<${Guard}><${Settings} S=${S} onClose=${() => setSettings(false)} toast=${toast} /><//>`}
  </div>`;
}

try {
  render(html`<${App} />`, document.getElementById('root'));
  try { startAutoTranslate(document.getElementById('root')); } catch (e) { console.warn('translate off', e); }
} catch (e) {
  document.getElementById('root').innerHTML = '<div class="auth"><div class="box"><div class="brand" style="font-size:28px">Could not start</div><p class="muted">' + String(e && e.message || e) + '</p><button class="btn" onclick="location.reload()">Try again</button></div></div>';
}
window.addEventListener('unhandledrejection', e => { const r = document.getElementById('root'); if (r && r.querySelector('.splash')) { r.innerHTML = '<div class="auth"><div class="box"><div class="brand" style="font-size:28px">Could not load</div><p class="muted">' + String(e.reason && e.reason.message || e.reason) + '</p><button class="btn" onclick="location.reload()">Try again</button></div></div>'; } });
