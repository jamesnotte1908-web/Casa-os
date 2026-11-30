// Casa OS: is the page that is running still the newest one?
//
// A site on a phone's home screen keeps its page in memory for days. It then runs yesterday's code, however often the
// site was updated since (James kept seeing a fault that had been fixed the day before). So the app asks, every time it
// comes back to the front, whether a newer version is on the server, and loads it.
//
// The version is the stamp every file of the site carries in its address ("app.js?v<token>", set by tools/stamp.mjs on
// each change to the site). The running page knows its own stamp; the newest one is read from index.html.
export const versionIn = text => (String(text || '').match(/app\.js\?v([a-z0-9]{6,12})(?![a-z0-9])/) || [])[1] || null;
export const versionOfUrl = url => { try { return (new URL(url).search.match(/^\?v([a-z0-9]{6,12})$/) || [])[1] || null; } catch (e) { return null; } };
export const runningVersion = () => versionOfUrl(import.meta.url);

// Reloading is safe when nothing the person is doing would be lost: no words typed anywhere, no form or sheet open,
// nothing being recorded or sent.
export function safeToReload(doc) {
  if (!doc) return false;
  if (doc.querySelector('.scrim, .full, .typing, .recbar')) return false;
  for (const el of doc.querySelectorAll('textarea, input')) {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (['checkbox', 'radio', 'file', 'hidden', 'button', 'submit'].includes(type)) continue;
    if (String(el.value || '').trim()) return false;
  }
  return true;
}

// One check. Returns 'same' (nothing newer, or it could not be told), 'reloaded' (the newer page is being loaded) or
// 'offer' (a newer page exists; the person decides when, with the Update button).
//   mine: the running stamp · fetchHtml: () => text of index.html, never from a cache · doc · reload: () => void
//   auto: reload without asking when that is safe · store: sessionStorage (a page reloads itself once per version at most)
export async function checkForUpdate({ mine, fetchHtml, doc, reload, auto, store }) {
  if (!mine) return 'same';
  let live = null;
  try { live = versionIn(await fetchHtml()); } catch (e) { return 'same'; }
  if (!live || live === mine) return 'same';
  let tried = null; try { tried = store && store.getItem('casa.update.tried'); } catch (e) {}
  if (auto && tried !== live && safeToReload(doc)) {
    try { if (store) store.setItem('casa.update.tried', live); } catch (e) {}
    reload();
    return 'reloaded';
  }
  return 'offer';
}

export const fetchIndex = async () => {
  const r = await fetch(new URL('./index.html?fresh=' + Date.now(), location.href).href, { cache: 'no-store' });
  if (!r.ok) throw new Error('index ' + r.status);
  return r.text();
};
