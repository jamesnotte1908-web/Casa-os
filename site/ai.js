// Talks to the Cloudflare Worker (which talks to Gemini). Also image shrinking and voice recording.
import { token } from './db.js?v917h3z94w';

const cfg = window.CASA_CONFIG || {};
export const workerConfigured = () => cfg.WORKER_URL && !/YOUR-SUBDOMAIN/.test(cfg.WORKER_URL);

async function post(path, body) {
  const safe = JSON.parse(JSON.stringify(body, (k, v) => (v && typeof v === 'object' && (v.nodeType || v.__v)) ? undefined : v)); body = safe;
  const t = await token();
  if (!t) throw new Error('Please sign in again.');
  let r;
  try {
    r = await fetch(cfg.WORKER_URL.replace(/\/$/, '') + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
  } catch (e) {
    throw new Error('Could not reach the assistant (' + (e && e.message ? e.message : 'network') + '). Your words are kept.');
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('The assistant returned ' + r.status));
  return data;
}

// The new assistant. One owner message in, { turnId, reply, question, proposals } out.
// While the Worker works it sends a line per step ("Looking up stays…"); onStatus gets each one.
// An error carries .status and .code so the screen can tell "switched off" from "try again".
// onStatus(text): a progress line. onProposal(card): a card the moment it is stored, before the turn has ended.
export async function chat(body, onStatus, onProposal) {
  const t = await token();
  if (!t) throw new Error('Please sign in again.');
  let r;
  try {
    r = await fetch(cfg.WORKER_URL.replace(/\/$/, '') + '/ai/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
  } catch (e) {
    throw new Error('Could not reach the assistant (' + (e && e.message ? e.message : 'network') + '). Your words are kept.');
  }
  const fail = (data, status) => { const e = new Error((data && data.error) || ('The assistant returned ' + status)); e.status = status; e.code = data && data.code; return e; };
  if (!/application\/x-ndjson/.test(r.headers.get('Content-Type') || '')) { const data = await r.json().catch(() => ({})); if (!r.ok) throw fail(data, r.status); return data; }
  let final = null, buf = '';
  const line = raw => { if (!raw.trim()) return; let o; try { o = JSON.parse(raw); } catch (e) { return; } if (o.type === 'status') { if (onStatus) onStatus(o.text); } else if (o.type === 'proposal') { if (onProposal && o.proposal && o.proposal.id) onProposal(o.proposal); } else if (o.type === 'final') final = o; };
  if (r.body && r.body.getReader) {
    const reader = r.body.getReader(); const dec = new TextDecoder();
    for (;;) { const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); const parts = buf.split('\n'); buf = parts.pop(); parts.forEach(line); }
    line(buf);
  } else (await r.text()).split('\n').forEach(line);
  if (!final) throw new Error('The assistant stopped before it answered. Your words are kept; try again.');
  if (final.status && final.status >= 400) throw fail(final, final.status);
  return final;
}

export function intake(p) {
  return post('/ai/intake', p);
}
// the Worker checks that the caller belongs to this workspace before it spends anything (fix 16)
export function transcribe(mime, base64, language, workspaceId) {
  return post('/ai/transcribe', { mime, data: base64, language, workspaceId });
}

// shrink a photo to max 1600px JPEG, return {mime, data(base64), blob}
export function shrinkImage(file, max) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, (max || 1600) / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(blob => {
        URL.revokeObjectURL(url);
        const fr = new FileReader();
        fr.onload = () => resolve({ mime: 'image/jpeg', data: String(fr.result).split(',')[1], blob });
        fr.onerror = reject;
        fr.readAsDataURL(blob);
      }, 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture I can read. HEIC from an iPhone works if you pick it from Photos.')); };
    img.src = url;
  });
}
// Fix 27: a photo that is going to be stored (a villa photo) is always shrunk first. Returns the small JPEG,
// or null when the file is not a picture the browser can read, so a 12 MB original is never uploaded as it is.
export async function shrinkForUpload(file, max) {
  if (!file) return null;
  try { const s = await shrinkImage(file, max || 1400); return s && s.blob ? s.blob : null; } catch (e) { return null; }
}
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result).split(',')[1]); fr.onerror = reject; fr.readAsDataURL(blob); });
}

// hold-to-talk recorder
export class Recorder {
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
    this.rec = mime ? new MediaRecorder(this.stream, { mimeType: mime }) : new MediaRecorder(this.stream);
    this.chunks = [];
    this.rec.ondataavailable = e => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.rec.start(250);
    this.startedAt = Date.now();
    this.timer = setTimeout(() => this.stop(), 45000);
  }
  stop() {
    return new Promise(resolve => {
      if (!this.rec || this.rec.state === 'inactive') { resolve(null); return; }
      clearTimeout(this.timer);
      this.rec.onstop = () => {
        const type = this.rec.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type });
        this.stream.getTracks().forEach(t => t.stop());
        resolve({ blob, mime: type.split(';')[0], ms: Date.now() - this.startedAt });
      };
      this.rec.stop();
    });
  }
  cancel() { clearTimeout(this.timer); try { this.rec && this.rec.state !== 'inactive' && this.rec.stop(); } catch (e) {} this.stream && this.stream.getTracks().forEach(t => t.stop()); }
}
