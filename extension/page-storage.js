// Reads and writes the page data of muse.ai. Used by the worker for tabs, and by the
// hidden page (offscreen.html) for its own muse.ai frame.

// Runs inside a muse.ai page. Returns its localStorage.
function readPageStorage(origin, keepPrefix) {
  if (location.origin !== origin) return null;
  const entries = {};
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(keepPrefix)) entries[key] = localStorage.getItem(key);
  }
  return entries;
}

// Runs inside a muse.ai page. Returns whether the page now holds exactly `entries`.
function writePageStorage(origin, keepPrefix, entries, deadline) {
  // A page that was busy for too long must not do this later, when nobody waits for it.
  if (location.origin !== origin || Date.now() > deadline) return false;
  const clear = (storage) => {
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(keepPrefix)) storage.removeItem(key);
    }
  };
  clear(localStorage);
  clear(sessionStorage);
  try {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  } catch {
    clear(localStorage); // full: rather nothing than a part
    return false;
  }
  return true;
}

globalThis.pageStorage = { readPageStorage, writePageStorage };

// In the frame of the hidden page: does what the worker asks for.
if (globalThis.location?.ancestorOrigins?.[0] === `chrome-extension://${globalThis.chrome?.runtime?.id}`) {
  const port = chrome.runtime.connect({ name: 'page-storage' });
  port.onMessage.addListener(({ run, args }) => port.postMessage({ result: globalThis.pageStorage[run](...args) }));
}
