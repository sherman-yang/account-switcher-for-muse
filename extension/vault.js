// Encrypts everything that the extension saves in chrome.storage.local, with
// AES-256-GCM. The key is made on this computer and can't be exported by code.
// It lives in the extension's IndexedDB, because chrome.storage can't hold a key.

const LOST_KEY =
  'The saved accounts can’t be decrypted, because their key is missing or damaged. Nothing was changed. ' +
  'To start over, remove this extension and add it again.';

export class VaultError extends Error {}

const settled = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

// Where the browser keeps the key.
function browserKeys() {
  const withStore = async (mode, use) => {
    const opening = indexedDB.open('vault', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('keys');
    const db = await settled(opening);
    try {
      const transaction = db.transaction('keys', mode, { durability: 'strict' });
      const done = new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
      });
      const [result] = await Promise.all([settled(use(transaction.objectStore('keys'))), done]);
      return result;
    } finally {
      db.close();
    }
  };
  return {
    read: () => withStore('readonly', (store) => store.get('main')),
    // Never replaces a key: what it has encrypted would be lost.
    add: (key) => withStore('readwrite', (store) => store.add(key, 'main')),
  };
}

const encode = (text) => new TextEncoder().encode(text);

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

const fromBase64 = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

const isSealed = (value) => value?.sealed === 1;

// `area` is chrome.storage.local.
export function createVault(area, keys = browserKeys()) {
  let cached = null;

  async function existingKey() {
    cached ??= (await keys.read()) ?? null;
    if (!cached) throw new VaultError(LOST_KEY);
    return cached;
  }

  // Makes the key on first use, but never when there is data of a missing key.
  async function keyForSealing() {
    cached ??= (await keys.read()) ?? null;
    if (!cached && !Object.values(await area.get(null)).some(isSealed)) {
      await keys.add(
        await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
      );
    }
    return existingKey();
  }

  // The name is authenticated too, so a value can't pass for another one.
  async function seal(name, value) {
    const key = await keyForSealing();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const algorithm = { name: 'AES-GCM', iv, additionalData: encode(name) };
    const data = await crypto.subtle.encrypt(algorithm, key, encode(JSON.stringify(value)));
    return { sealed: 1, iv: toBase64(iv), data: toBase64(data) };
  }

  async function open(name, { iv, data }) {
    const key = await existingKey();
    try {
      const algorithm = { name: 'AES-GCM', iv: fromBase64(iv), additionalData: encode(name) };
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(algorithm, key, fromBase64(data))));
    } catch {
      throw new VaultError(LOST_KEY);
    }
  }

  const mapValues = async (object, change) =>
    Object.fromEntries(
      await Promise.all(Object.entries(object).map(async ([name, value]) => [name, await change(name, value)])),
    );

  return {
    async get(defaults) {
      return mapValues(await area.get(defaults), (name, value) => (isSealed(value) ? open(name, value) : value));
    },

    async set(changes) {
      await keyForSealing();
      await area.set(await mapValues(changes, seal));
    },

    // Encrypts what a version without encryption has saved. Each value is
    // decrypted and compared before it replaces the plain one.
    async sealAll() {
      const plain = Object.fromEntries(Object.entries(await area.get(null)).filter(([, value]) => !isSealed(value)));
      if (Object.keys(plain).length === 0) return;
      await keyForSealing();
      const sealed = await mapValues(plain, seal);
      for (const [name, value] of Object.entries(plain)) {
        if (JSON.stringify(await open(name, sealed[name])) !== JSON.stringify(value)) throw new VaultError(LOST_KEY);
      }
      await area.set(sealed);
    },
  };
}
