// Casa OS — the new chat screen (the assistant behind /ai/chat).
// What this file may do: send the owner's words, draw what comes back, and call three database functions when he taps
// a button: apply_proposal (Confirm), undo_proposal (Undo), dismiss_proposal (Dismiss).
// What it may not do: write a record. Nothing here inserts or updates a booking, an expense or anything else, and the
// word "Saved" is only ever shown after the database has answered that the write succeeded.
// One chat per villa plus "All villas": the chat follows the villa buttons in the header.
import { html } from './h.js?vo2tfdxumx';
import { useState, useEffect, useRef } from 'preact/hooks';
import { fmtFull, dayOf, addDays, today, csvForExpenses, download, uid } from './lib.js?vo2tfdxumx';
import { Mic, Camera, Arrow, closeOnOutside, CopyChat, MailSheet, CopySheet, copyMessage, holdToSelect, keepAtEnd } from './ui.js?vo2tfdxumx';
import * as db from './db.js?vo2tfdxumx';
import * as ai from './ai.js?vo2tfdxumx';
import { t, getLang } from './i18n.js?vo2tfdxumx';
import { useVoice, fmtClock } from './voice.js?vo2tfdxumx';
import { openVillas } from './villas.js?vo2tfdxumx';
import { showRow, outcomeText, cardActions, messageLink } from './assistant/cards.js';

const MAX_PDF = 8 * 1024 * 1024;
const DONE = { confirm: 'applied', undo: 'undone', dismiss: 'dismissed' };
const FN = { confirm: 'apply_proposal', undo: 'undo_proposal', dismiss: 'dismiss_proposal' };

export function Chat2({ S, open, toast }) {
  const threadRef = useRef(null);
  const [mailDraft, setMailDraft] = useState(null);
  // Holding a message down: Copy or Cancel. No Delete here: the turns are the record of what the assistant was told and
  // proposed (Report and the cards read them).
  const [selMsg, setSelMsg] = useState(null); const pressT = useRef(null); const [copyShown, setCopyShown] = useState(null);
  useEffect(() => keepAtEnd(document.querySelector('.main')), []);
  const chatId = S.activeHouse === 'all' ? 'all' : S.activeHouse;
  const chatRef = useRef(chatId); chatRef.current = chatId;
  const villa = S.houses.find(h => h.id === chatId) || null;
  const lang = getLang();
  const [turns, setTurns] = useState(null);      // null while loading
  const [loadErr, setLoadErr] = useState(null);
  const [more, setMore] = useState(false);       // older turns exist
  const [sending, setSending] = useState(null);  // the message on its way: { id, text, attachment_path, local, failed }
  const [early, setEarlyState] = useState([]);   // cards of the message on its way: shown the moment the Worker has stored them
  const earlyRef = useRef([]);
  // what he decided on a card (Saved, Undone, Dismissed), kept across a switch of villa: the switch clears the early cards,
  // and a card he had confirmed came back as waiting, with Confirm, when the answer arrived (review, 2 December 2026)
  const decidedRef = useRef(new Map());
  const setEarly = fn => { earlyRef.current = typeof fn === 'function' ? fn(earlyRef.current) : fn; if (alive.current) setEarlyState(earlyRef.current); };
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [input, setInput] = useState('');
  const [acting, setActing] = useState({});      // proposal id -> 'confirm' | 'undo' | 'dismiss' while the database works
  const [wrong, setWrong] = useState(null);      // { turn, proposal, note } while a report is being written
  const inflight = useRef(new Set());            // a second tap on the same card does nothing
  const taRef = useRef(null), fileRef = useRef(null), alive = useRef(true);
  const voice = useVoice({ busy, setBusy, input, setInput, toast, wsId: S.ws.id });
  useEffect(() => () => { alive.current = false; }, []);

  // ---- the thread of this chat, from the database ----
  useEffect(() => {
    let on = true; setTurns(null); setLoadErr(null); setSending(null); setWrong(null); setEarly([]);
    db.rpc('assistant_thread', { p_workspace: S.ws.id, p_chat: chatId, p_limit: 40 })
      .then(rows => { if (!on) return; const list = Array.isArray(rows) ? rows : []; setTurns(list); setMore(list.length >= 40); })
      .catch(e => { if (on) setLoadErr(db.plainError(e)); });
    return () => { on = false; };
  }, [S.ws.id, chatId]);
  async function loadOlder() {
    if (!turns || !turns.length) return;
    try { const rows = await db.rpc('assistant_thread', { p_workspace: S.ws.id, p_chat: chatId, p_limit: 40, p_before: turns[0].at }); const m = document.querySelector('.main'); keepPlace.current = m ? m.scrollHeight - m.scrollTop : null; setTurns(ts => (rows || []).concat(ts || [])); setMore((rows || []).length >= 40); }
    catch (e) { toast(db.plainError(e)); }
  }
  const toBottom = smooth => requestAnimationFrame(() => { const m = document.querySelector('.main'); if (m) m.scrollTo({ top: m.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); });
  // "Earlier messages" puts older turns in front: the view stays on what he was reading (it used to jump to the newest message)
  const keepPlace = useRef(null);
  useEffect(() => {
    if (keepPlace.current !== null) { const d = keepPlace.current; keepPlace.current = null; const m = document.querySelector('.main'); if (m) m.scrollTop = m.scrollHeight - d; requestAnimationFrame(() => { const m2 = document.querySelector('.main'); if (m2) m2.scrollTop = m2.scrollHeight - d; }); return; }
    toBottom(false);
  }, [turns && turns.length, !!sending, busy, early.length]);   // early.length: a card that arrives while the assistant is still working is followed too
  // the message box grows with its text, up to five lines (the old chat did; this one showed one line of a long message)
  useEffect(() => { const b = taRef.current; if (!b) return; b.style.height = '46px'; const h = b.value ? Math.min(132, Math.max(46, b.scrollHeight)) : 46; b.style.height = h + 'px'; b.style.overflowY = h >= 132 ? 'auto' : 'hidden'; }, [input]);

  // ---- sending ----
  async function run(msg) {
    // Retry of the same message keeps the cards already shown (one may already be saved, with its Undo); a new message starts clean
    const forChat = chatId;
    // a message that broke half way, followed by a new one instead of Retry or "Change it": its cards stay, a saved one with
    // its Undo (they vanished with the new message)
    if (sending && sending.failed && sending.id !== msg.id) keepShown(sending);
    setSending(Object.assign({}, msg, { failed: null })); setBusy(true); setStatus(''); if (!(sending && sending.id === msg.id)) setEarly([]);
    try {
      const r = await ai.chat({ workspaceId: S.ws.id, chatId, text: msg.text, lang, clientTurnId: msg.id, attachmentPath: msg.attachment_path || undefined }, line => { if (alive.current) setStatus(line); },
        card => setEarly(list => list.some(p => p.id === card.id) ? list : list.concat([card])));
      if (!alive.current) return;
      // He switched to another villa's chat while the assistant worked: the turn is in the database and shows when he goes back.
      // It used to be put into the chat on screen, with its card and Confirm.
      if (forChat !== chatRef.current) return;
      // A card the owner already confirmed or put aside while the assistant was still writing keeps that outcome.
      const decided = new Map([...decidedRef.current].concat(earlyRef.current.filter(p => p.status !== 'pending').map(p => [p.id, p])));
      const cards = (r.proposals || []).map(p => { const d = decided.get(p.id); return d ? Object.assign({}, p, { status: d.status }, d.result !== undefined ? { result: d.result } : {}) : p; });
      earlyRef.current.forEach(p => { if (!cards.some(c => c.id === p.id)) cards.push(p); }); // never drop a card that was shown
      setTurns(ts => (ts || []).filter(x => x.id !== r.turnId).concat([{ id: r.turnId || msg.id, at: msg.at, user_id: S.user.id, text: msg.text, attachment_path: msg.attachment_path || null, local: msg.local || null, reply: r.reply || '', question: r.question || null, status: 'done', proposals: cards, duplicate: r.duplicate || null, limit: r.limit || null }]));
      setSending(null); setEarly([]);
    } catch (e) {
      // The words stay on screen with a Retry button. Retry sends the same request id, so it can never run twice.
      if (alive.current && forChat === chatRef.current) setSending(Object.assign({}, msg, { failed: e.message || 'Something went wrong. Your words are kept; try again.', gone: e.status === 409 && e.code === 'switched_off' }));
    } finally { if (alive.current) { setBusy(false); setStatus(''); } }
  }
  // cards shown while a message failed half way stay on screen with their buttons (they used to vanish, also a saved one)
  function keepShown(msg) {
    const shown = earlyRef.current.slice(); if (!shown.length) return;
    setTurns(ts => (ts || []).concat([{ id: 'kept-' + msg.id, at: msg.at, user_id: S.user.id, text: msg.text, attachment_path: msg.attachment_path || null, local: msg.local || null, reply: '', question: null, status: 'error', proposals: shown }]));
    setEarly([]);
  }
  function send(textOverride, attach) {
    const text = String(textOverride !== undefined ? textOverride : input).trim();
    if (busy || (!text && !attach)) return;
    if (textOverride === undefined || attach) setInput('');
    run({ id: uid(), at: new Date().toISOString(), text, attachment_path: attach ? attach.path : null, local: attach ? attach.local : null });
  }
  async function photo(file) {
    if (!file || busy) return;
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    let blob;
    try {
      if (isPdf) { if (file.size > MAX_PDF) throw new Error(t('That PDF is over 8 MB. Photograph the first page instead.')); blob = file; }
      else blob = (await ai.shrinkImage(file, 1600)).blob;
    } catch (e) { toast(e.message || t('Could not read that file')); return; }
    setBusy(true); setStatus(t('Storing the photo…'));
    let path;
    try { path = await db.uploadFile(S.ws.id, 'receipts', blob, isPdf ? 'pdf' : 'jpg'); }
    catch (e) { setBusy(false); setStatus(''); toast(t('The photo could not be stored. Nothing was sent.') + ' ' + db.plainError(e)); return; }
    setBusy(false);
    send(input, { path, local: isPdf ? null : URL.createObjectURL(blob) });
  }

  // ---- a card's buttons: each one is a database function, and each card answers one tap at a time ----
  const patchProposal = (id, patch) => {
    if (patch.status && patch.status !== 'pending') decidedRef.current.set(id, { status: patch.status, result: patch.result });
    setTurns(ts => (ts || []).map(turn => turn.proposals.some(p => p.id === id) ? Object.assign({}, turn, { proposals: turn.proposals.map(p => p.id === id ? Object.assign({}, p, patch) : p) }) : turn));
    if (earlyRef.current.some(p => p.id === id)) setEarly(list => list.map(p => p.id === id ? Object.assign({}, p, patch) : p));
  };
  async function act(p, what) {
    if (inflight.current.has(p.id)) return;
    inflight.current.add(p.id); setActing(a => Object.assign({}, a, { [p.id]: what }));
    // A message card opens WhatsApp in the same tap (a phone blocks a window opened later), or the choice of mail app,
    // whose buttons are real links tapped by him (the Gmail website asked him to sign in: 13 December 2026). Nothing is written.
    if (what === 'confirm' && p.tool === 'propose_message') { if ((p.patch || {}).channel === 'whatsapp') window.open(messageLink(p.patch), '_blank', 'noopener'); else setMailDraft(p.patch || {}); }
    try {
      const r = await db.rpc(FN[what], { p_id: p.id });
      if (r && r.ok) {
        patchProposal(p.id, { status: DONE[what], result: what === 'confirm' ? r.result : p.result });
        if (what === 'confirm' && p.tool === 'make_export') makeExport(r.result && r.result.payload);
        if (what === 'confirm') db.showResult(r.result); else if (what === 'undo') db.requestReload();
      } else {
        if (r && r.status && r.status !== p.status) patchProposal(p.id, { status: r.status });
        toast((r && r.message) || t('That did not work. Nothing was changed.'));
      }
    } catch (e) { toast(db.plainError(e)); }
    finally { inflight.current.delete(p.id); if (alive.current) setActing(a => { const n = Object.assign({}, a); delete n[p.id]; return n; }); }
  }
  function makeExport(payload) {
    if (!payload) return;
    const csv = csvForExpenses(S.expenses, S.houses, payload.house_id || 'all', { from: payload.from, to: payload.to, label: payload.label || (payload.from + ' to ' + payload.to) }, today());
    download('casa-os-expenses-' + payload.from + '-to-' + payload.to + '.csv', csv.text);
    toast(csv.count + ' ' + t('rows in the file'));
  }
  async function report() {
    const w = wrong; setWrong(null);
    try { await db.rpc('assistant_report', { p: { workspace_id: S.ws.id, turn_id: w.turn, proposal_id: w.proposal || null, note: (w.note || '').trim() } }); toast(t('Thank you. Reported, with the messages.')); }
    catch (e) { toast(db.plainError(e)); }
  }

  // ---- drawing ----
  const T = today(); let lastDay = null;
  const all = turns || [];
  const last = all[all.length - 1];
  const waiting = all.reduce((n, turn) => n + turn.proposals.filter(p => p.status === 'pending').length, 0);
  const examples = [
    (lang === 'es' ? 'Los Johnson reservan ' : lang === 'fr' ? 'Les Johnson réservent ' : 'The Johnsons booked ') + (villa ? villa.name : (openVillas(S.houses)[0] ? openVillas(S.houses)[0].name : 'the villa')) + (lang === 'es' ? ' del 12 al 19 de junio por 8.000 euros' : lang === 'fr' ? ' du 12 au 19 juin pour 8 000 euros' : ' from 12 to 19 June for 8,000 euros'),
    lang === 'es' ? 'He pagado 120 al jardinero en efectivo' : lang === 'fr' ? 'J’ai payé 120 au jardinier en espèces' : 'I paid the gardener 120 in cash',
    lang === 'es' ? '¿Qué queda por cobrar?' : lang === 'fr' ? 'Qu’est-ce qui reste à encaisser ?' : 'What is still owed?'
  ];
  const day = at => { const d = dayOf(at); if (d === lastDay) return null; lastDay = d; return html`<div class="daymark"><span>${d === T ? t('Today') : d === addDays(T, -1) ? t('Yesterday') : fmtFull(d)}</span></div>`; };
  const held = id => selMsg === id ? html`<div class="msgactions"><button class="small" onClick=${e => { copyMessage(e.currentTarget.closest('.msg'), toast, setCopyShown); setSelMsg(null); }}>${t('Copy')}</button><button class="small" onClick=${() => setSelMsg(null)}>${t('Cancel')}</button></div>` : null;
  const hold = id => holdToSelect(pressT, () => setSelMsg(id));
  const own = (turn, still) => html`<div class=${'msg user' + (!still && selMsg === 'u' + turn.id ? ' sel' : '')} ...${still ? {} : hold('u' + turn.id)}>${still ? null : held('u' + turn.id)}${turn.attachment_path || turn.local ? html`<${Photo} path=${turn.attachment_path} local=${turn.local} />` : null}${turn.text ? html`<div class="bubble">${turn.text}</div>` : null}</div>`;

  return html`
    ${waiting > 0 && !busy && html`<div class="strip amber">${waiting === 1 ? t('One card is waiting for you. Nothing is saved until you confirm it.') : waiting + ' ' + t('cards are waiting for you. Nothing is saved until you confirm them.')}</div>`}
    ${loadErr && html`<div class="strip amber">${t('The conversation could not be loaded.')} ${loadErr}</div>`}
    ${turns && !all.length && !sending && html`<div class="starter">
      <p class="muted" style="margin:26px 0 12px;text-align:center;font-size:16px;">${villa ? villa.name + ' · ' : ''}${t('Say what happened, or photograph an invoice, a booking or a payment. For example:')}</p>
      ${examples.map(x => html`<button key=${x} class="example" onClick=${() => { setInput(x); setTimeout(() => taRef.current && taRef.current.focus(), 30); }}>${x}</button>`)}
    </div>`}
    ${mailDraft && html`<${MailSheet} draft=${mailDraft} onClose=${() => setMailDraft(null)} />`}
    ${copyShown !== null && html`<${CopySheet} title=${t('Copy')} text=${copyShown} onClose=${() => setCopyShown(null)} />`}
    <div class="thread" ref=${threadRef}>
      ${more && html`<button class="small" style="align-self:center;margin-top:10px;" onClick=${loadOlder}>${t('Earlier messages')}</button>`}
      ${all.map(turn => html`<div key=${turn.id}>
        ${day(turn.at)}
        ${own(turn)}
        <div class=${'msg app' + (selMsg === 'a' + turn.id ? ' sel' : '')} ...${hold('a' + turn.id)}>
          ${held('a' + turn.id)}
          ${turn.status === 'error' ? html`<div class="bubble err">${t('This one was not answered. Say it again.')}</div>` : null}
          ${turn.reply && !(turn.question && turn.reply === turn.question.text) ? html`<div class="bubble">${turn.reply}</div>` : null}
          ${turn.duplicate && (turn.duplicate.table === 'expenses' || turn.duplicate.table === 'bookings') ? html`<button class="small" onClick=${() => open({ kind: turn.duplicate.table === 'bookings' ? 'booking' : 'expense', id: turn.duplicate.id })}>${t('Open the one you have')}</button>` : null}
          ${turn.question ? html`<div class="bubble">${turn.question.text}</div>${turn === last && !busy && !sending ? html`<div class="chips">${(turn.question.options || []).map(o => html`<button key=${o} class="chip" style="border:1.5px solid #1C1A17;" onClick=${() => send(o)}>${o}</button>`)}</div>` : null}` : null}
          ${turn.proposals.map(p => html`<${Card} key=${p.id} p=${p} lang=${lang} doing=${acting[p.id]} canWrite=${S.canWrite} onAct=${what => act(p, what)} onOpen=${open} onWrong=${() => setWrong({ turn: turn.id, proposal: p.id, note: '' })} />`)}
          ${turn.status === 'done' && !turn.proposals.length && turn.reply ? html`<button class="link wrong" onClick=${() => setWrong({ turn: turn.id, proposal: null, note: '' })}>${t('This was wrong')}</button>` : null}
        </div>
      </div>`)}
      ${sending && html`<div>${day(sending.at)}${own(sending, true)}
        ${early.length ? html`<div class="msg app">${early.map(p => html`<${Card} key=${p.id} p=${p} lang=${lang} doing=${acting[p.id]} canWrite=${S.canWrite} onAct=${what => act(p, what)} onOpen=${open} onWrong=${null} />`)}</div>` : null}
        ${sending.failed ? html`<div class="msg app"><div class="bubble err">${sending.failed}</div>${sending.gone ? null : html`<div style="display:flex;gap:8px;"><button class="small" onClick=${() => run(sending)}>${t('Retry')}</button><button class="small" onClick=${() => { setInput(sending.text); keepShown(sending); setSending(null); }}>${t('Change it')}</button></div>`}</div>` : null}
      </div>`}
      ${busy && html`<div class="working"><div class="typing"><span></span><span></span><span></span></div>${status ? html`<span class="statusline">${status}</span>` : null}</div>`}
    </div>
    ${all.length ? html`<${CopyChat} threadRef=${threadRef} toast=${toast} title=${() => 'Casa OS chat · ' + (villa ? villa.name : t('All villas'))} />` : null}
    ${wrong && html`<div class="scrim" onClick=${closeOnOutside(() => setWrong(null))}><div class="sheet">
      <div class="sheet-head"><h2>${t('This was wrong')}</h2><button class="small" onClick=${() => setWrong(null)}>${t('Close')}</button></div>
      <p class="muted" style="margin:0 0 10px;">${t('Tell us in a few words what should have happened. The messages are sent along so it can be fixed.')}</p>
      <textarea class="input" rows="3" value=${wrong.note} onInput=${e => setWrong(Object.assign({}, wrong, { note: e.target.value }))} placeholder=${t('It picked the wrong booking')}></textarea>
      <button class="btn primary" style="margin-top:12px;" onClick=${report}>${t('Send the report')}</button>
    </div></div>`}
    <div style="height:8px;"></div>
    <div class="composer">
      ${voice.rec && html`<div class="recbar"><span class="recdot"></span><span class="rectime">${fmtClock(voice.recSec)}</span><span class="wave">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => html`<i key=${i} style=${'animation-delay:' + (i * 0.07) + 's;animation-duration:' + (0.7 + (i % 4) * 0.15) + 's;'}></i>`)}</span><button class="link" style="color:#8A8177;" onClick=${voice.micCancel}>${t('Cancel')}</button><button class="btn" style="min-height:40px;padding:0 14px;border-radius:999px;font-size:15px;" onClick=${voice.micStop}>${t('Stop')}</button></div>`}
      <div class="bar">
        <button class=${'iconbtn' + (voice.rec ? ' rec' : '')} aria-label=${voice.rec ? 'Stop listening' : 'Tap to speak'} onClick=${voice.micTap} disabled=${busy && !voice.rec}><${Mic} /></button>
        ${S.canWrite && html`<button class="iconbtn" aria-label=${t('Photograph a document')} onClick=${() => fileRef.current && fileRef.current.click()} disabled=${busy}><${Camera} /></button>
        <input ref=${fileRef} type="file" accept="image/*,.heic,.heif,application/pdf,.pdf" style="display:none;" onChange=${e => { photo(e.target.files[0]); e.target.value = ''; }} />`}
        <textarea ref=${taRef} rows="1" value=${input} placeholder=${last && last.question && !sending ? t('Type your answer') : t('What happened?')} aria-label="What happened" onInput=${e => setInput(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}></textarea>
        <button class=${'iconbtn send' + (input.trim() && !busy ? ' ready' : '')} aria-label="Send" onClick=${() => send()} disabled=${busy}><${Arrow} /></button>
      </div>
    </div>`;
}

function Photo({ path, local }) {
  const [url, setUrl] = useState(local || null);
  useEffect(() => { if (path && !local) db.signedUrl(path).then(u => u && setUrl(u)); }, [path]);
  if (/\.pdf$/i.test(path || '')) return html`<a class="savedchip" href=${url || '#'} target="_blank" rel="noopener">${t('PDF document — open')}</a>`;
  // one size before and after the picture arrives: a photo that grew when it loaded pushed the newest message under the message bar
  return url ? html`<img src=${url} alt=${t('Document')} style="width:210px;height:280px;object-fit:contain;background:#F2EEE7;border-radius:12px;border:1px solid #E7E1D7;box-shadow:0 6px 18px rgba(28,26,23,0.08);" />` : html`<div class="bubble" style="width:210px;height:280px;background:#F2EEE7;"></div>`;
}

// One card. Its rows are the validated values stored with the proposal; old and new are both shown for a change.
function Card({ p, lang, doing, canWrite, onAct, onOpen, onWrong }) {
  const rows = (p.card && p.card.rows || []).map(r => showRow(r, lang));
  const actions = cardActions(p, canWrite);
  const outcome = outcomeText(p, lang);
  const ref = p.status === 'applied' && p.result && p.result.id && (p.result.table === 'bookings' || p.result.table === 'expenses') && !(p.result.after && p.result.after.deleted_at) ? { kind: p.result.table === 'bookings' ? 'booking' : 'expense', id: p.result.id } : null;
  return html`<div class=${'aicard' + (p.status === 'pending' ? '' : ' decided')} data-status=${p.status}>
    <div style="display:flex;justify-content:space-between;gap:8px;"><span class="eyebrow" style="margin:0;font-size:12px;">${p.card && p.card.title}</span>${p.card && p.card.subject ? html`<span class="muted" style="font-size:12px;text-align:right;">${p.card.subject}</span>` : null}</div>
    <p style="margin:8px 0 12px;font-size:17px;font-weight:700;line-height:1.35;">${p.summary}</p>
    ${rows.map(r => html`<div class="fld" key=${r.key} style="cursor:default;"><span class="k">${r.label}</span><span class=${'v' + (r.type === 'longtext' ? ' long' : '')}>${r.was !== null ? html`<s class="was">${r.was}</s> ` : null}${r.value}</span></div>`)}
    ${(p.warnings || []).length ? html`<div class="unres">${p.warnings.map(w => html`<div key=${w}>${w}</div>`)}</div>` : null}
    ${outcome ? html`<p class=${'outcome ' + p.status}>${outcome}</p>` : null}
    ${actions.includes('confirm') && html`<div class="form" style="gap:8px;margin-top:14px;">
      <button class="btn primary" disabled=${!!doing} onClick=${() => onAct('confirm')}>${doing === 'confirm' ? t('Saving…') : (p.card && p.card.confirm) || t('Confirm')}</button>
      <button class="btn soft" style="min-height:50px;" disabled=${!!doing} onClick=${() => onAct('dismiss')}>${t('Dismiss')}</button>
    </div>`}
    ${(actions.includes('undo') || ref) && html`<div style="display:flex;gap:8px;margin-top:10px;">
      ${actions.includes('undo') ? html`<button class="small" style="color:#8A3A3A;border-color:#E3C3C3;" disabled=${!!doing} onClick=${() => onAct('undo')}>${doing === 'undo' ? t('Undoing…') : t('Undo this')}</button>` : null}
      ${ref ? html`<button class="small" onClick=${() => onOpen(ref)}>${t('Open it')}</button>` : null}
    </div>`}
    ${onWrong ? html`<button class="link wrong" onClick=${onWrong}>${t('This was wrong')}</button>` : null}
  </div>`;
}
