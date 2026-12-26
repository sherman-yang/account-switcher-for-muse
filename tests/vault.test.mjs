// Encryption of the saved data, with real keys. Run: node --test tests/vault.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSwitcher } from '../extension/switcher.js';
import { createVault, VaultError } from '../extension/vault.js';

const ACCOUNTS = [{ id: '1', name: 'Näme ✓', cookies: [{ name: 'hatch_sess', value: 'secret-token' }], pageStorage: { draft: 'x'.repeat(100_000) } }];

function fakeArea(store = {}) {
  return {
    store,
    get: async (defaults) => structuredClone({ ...defaults, ...store }),
    set: async (changes) => void Object.assign(store, structuredClone(changes)),
  };
}

function fakeKeys() {
  const keys = { key: undefined, added: 0 };
  keys.read = async () => keys.key;
  keys.add = async (key) => {
    assert.equal(keys.key, undefined, 'a key must never be replaced');
    keys.key = key;
    keys.added += 1;
  };
  return keys;
}

test('saves nothing in plain text and reads it back', async () => {
  const area = fakeArea();
  const keys = fakeKeys();
  const vault = createVault(area, keys);
  await vault.set({ accounts: ACCOUNTS, activeId: '1', pending: null });
  assert.doesNotMatch(JSON.stringify(area.store), /secret-token|hatch_sess|Näme|draft/);
  assert.deepEqual(await vault.get({ accounts: [], activeId: null, pending: 'x', other: 7 }), {
    accounts: ACCOUNTS, activeId: '1', pending: null, other: 7,
  });
  // A new worker, for example after a restart, uses the same key.
  assert.deepEqual((await createVault(area, keys).get({ accounts: [] })).accounts, ACCOUNTS);
  assert.equal(keys.added, 1);
});

test('uses AES-256-GCM with a key that code cannot export, and a new nonce each time', async () => {
  const area = fakeArea();
  const keys = fakeKeys();
  const vault = createVault(area, keys);
  await vault.set({ activeId: '1' });
  const first = area.store.activeId;
  await vault.set({ activeId: '1' });
  assert.notEqual(area.store.activeId.iv, first.iv);
  assert.notEqual(area.store.activeId.data, first.data);
  assert.deepEqual([keys.key.algorithm.name, keys.key.algorithm.length, keys.key.extractable], ['AES-GCM', 256, false]);
  await assert.rejects(crypto.subtle.exportKey('raw', keys.key));
});

test('encrypts what an older version saved, once', async () => {
  const area = fakeArea({ accounts: ACCOUNTS, activeId: '1', lastError: null });
  const vault = createVault(area, fakeKeys());
  assert.deepEqual((await vault.get({ accounts: [] })).accounts, ACCOUNTS);
  await vault.sealAll();
  assert.doesNotMatch(JSON.stringify(area.store), /secret-token/);
  assert.deepEqual(await vault.get({}), { accounts: ACCOUNTS, activeId: '1', lastError: null });
  const sealed = structuredClone(area.store);
  await vault.sealAll();
  assert.deepEqual(area.store, sealed);
});

test('keeps the plain data when it cannot be encrypted', async () => {
  const area = fakeArea({ accounts: ACCOUNTS });
  const keys = { read: async () => undefined, add: async () => { throw new Error('disk full'); } };
  await assert.rejects(createVault(area, keys).sealAll(), /disk full/);
  assert.deepEqual(area.store, { accounts: ACCOUNTS });
});

test('without the key it changes nothing and makes no new key', async () => {
  const area = fakeArea();
  await createVault(area, fakeKeys()).set({ accounts: ACCOUNTS });
  const saved = structuredClone(area.store);
  const keys = fakeKeys();
  const vault = createVault(area, keys);
  await assert.rejects(vault.get({ accounts: [] }), VaultError);
  await assert.rejects(vault.set({ accounts: [] }), VaultError);
  await vault.sealAll();
  assert.deepEqual(area.store, saved);
  assert.equal(keys.added, 0);
});

test('rejects changed data and data moved to another name', async () => {
  const area = fakeArea();
  const vault = createVault(area, fakeKeys());
  await vault.set({ accounts: ACCOUNTS, activeId: '1' });
  area.store.pending = area.store.activeId;
  await assert.rejects(vault.get({ pending: null }), VaultError);
  delete area.store.pending;
  const { data } = area.store.accounts;
  area.store.accounts.data = (data[0] === 'A' ? 'B' : 'A') + data.slice(1);
  await assert.rejects(vault.get({ accounts: [] }), VaultError);
});

test('the popup is told when the key is missing', async () => {
  const area = fakeArea();
  await createVault(area, fakeKeys()).set({ accounts: ACCOUNTS });
  const saved = structuredClone(area.store);
  let badge = '';
  const api = { action: { setBadgeText: async ({ text }) => void (badge = text), setBadgeBackgroundColor: async () => {} } };
  const log = console.error;
  console.error = () => {};
  try {
    const switcher = createSwitcher(api, { vault: createVault(area, fakeKeys()) });
    await switcher.recover();
    for (const type of ['state', 'switch', 'addAnother']) {
      const reply = await switcher.handle({ type, id: '1' });
      assert.equal(reply.ok, false);
      assert.match(reply.error, /^The saved accounts can’t be decrypted.*Nothing was changed/);
    }
  } finally {
    console.error = log;
  }
  assert.equal(badge, '!');
  assert.deepEqual(area.store, saved);
});
