// Casa OS — voice for the chat box. Tap to speak, tap to stop. The words land in the text box first, so the owner
// reads them before anything is sent. The phone's own speech recognition is used where it exists; otherwise the
// recording goes to the Worker (/ai/transcribe).
import { useState, useEffect, useRef } from 'preact/hooks';
import * as ai from './ai.js?vgq5mwi14m';
import { t, getLang, LANG_NAME, VOICE_LOCALE } from './i18n.js?vgq5mwi14m';

export const fmtClock = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

export function useVoice({ busy, setBusy, input, setInput, toast, wsId }) {
  const [rec, setRec] = useState(null); // null, or { native: true|false }
  const [recSec, setRecSec] = useState(0);
  const speech = useRef(null), speechText = useRef(''), want = useRef(false), recorder = useRef(null);
  useEffect(() => { if (!rec) { setRecSec(0); return; } const started = Date.now(); const i = setInterval(() => setRecSec(Math.floor((Date.now() - started) / 1000)), 500); return () => clearInterval(i); }, [!!rec]);
  useEffect(() => () => { want.current = false; try { speech.current && speech.current.abort(); } catch (e) {} try { recorder.current && recorder.current.cancel(); } catch (e) {} }, []);
  const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  const blocked = () => toast(t('Microphone is blocked. Allow it for this site in your browser settings.'));

  function startNative() {
    const sr = new SR(); sr.lang = VOICE_LOCALE[getLang()] || navigator.language || 'en-GB'; sr.interimResults = true; sr.continuous = true; sr.maxAlternatives = 1;
    sr.onresult = ev => { if (!want.current) return; let interim = ''; for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) speechText.current += r[0].transcript + ' '; else interim += r[0].transcript; } setInput((speechText.current + interim).trim()); };
    sr.onerror = ev => { if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') { blocked(); want.current = false; setRec(null); } };
    sr.onend = () => { if (want.current) { try { sr.start(); return; } catch (e) { setTimeout(() => { if (want.current) startNative(); }, 150); return; } } setRec(null); speech.current = null; };
    sr.start(); speech.current = sr;
  }
  async function micStop() {
    if (speech.current) { want.current = false; try { speech.current.stop(); } catch (e) {} setRec(null); return; }
    const r = recorder.current; recorder.current = null; setRec(null);
    if (!r) return;
    const out = await r.stop();
    if (!out || out.ms < 500) return;
    setBusy(true);
    try { const res = await ai.transcribe(out.mime, await ai.blobToBase64(out.blob), LANG_NAME[getLang()], wsId); setInput(((speechText.current || '') + (res.text || '')).trim()); if (!res.text) toast(t('I did not catch that. Try again a little closer to the phone.')); }
    catch (e) { toast(e.message || 'Voice did not work. Type it instead.'); }
    finally { setBusy(false); }
  }
  async function micTap() {
    if (rec) { await micStop(); return; }
    if (busy) return;
    speechText.current = input ? input.trim() + ' ' : '';
    if (SR) { try { want.current = true; startNative(); setRec({ native: true }); return; } catch (e) { want.current = false; } }
    try { const r = new ai.Recorder(); await r.start(); recorder.current = r; setRec({ native: false }); } catch (e) { blocked(); }
  }
  function micCancel() { want.current = false; if (speech.current) { try { speech.current.abort(); } catch (e) {} speech.current = null; } if (recorder.current) { recorder.current.cancel(); recorder.current = null; } speechText.current = ''; setInput(''); setRec(null); }
  return { rec, recSec, micTap, micStop, micCancel };
}
