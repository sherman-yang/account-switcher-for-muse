// Logic and failure cases against an in-memory Chrome. Run: node --test tests/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSwitcher, MUSE_EXTENSION_ID } from '../extension/switcher.js';

// Encryption has its own tests in vault.test.mjs. Here the saved data stays readable.
const plainVault = (chrome) => ({ ...chrome.storage.local, sealAll: async () => {} });

const cookie = (name, value, extra = {}) => ({
  name,
  value,
  domain: 'muse.ai',
  hostOnly: true,
  path: '/',
  secure: true,
  httpOnly: true,
  sameSite: 'lax',
  session: false,
  expirationDate: Date.now() / 1000 + 86400,
  ...extra,
});

const login = (user) => [
  cookie('hatch_sess', `session-${user}`),
  cookie('prefs', `prefs-${user}`, { domain: '.muse.ai', hostOnly: false }),
];

function fakeChrome({ cookies = [], muse = { enabled: true, mayDisable: true } } = {}) {
  const chrome = {
    jar: structuredClone(cookies),
    store: { consent: 1 },
    museLog: [],
    reloads: 0,
    badge: '',
    tabList: [],
    failSet: () => false,
    failEnable: false,
    failDisable: false,
  };
  const same = (a, name, url) => a.name === name && new URL(url).hostname === a.domain.replace(/^\./, '');
  chrome.cookies = {
    getAll: async () => structuredClone(chrome.jar),
    remove: async ({ name, url }) => {
      chrome.jar = chrome.jar.filter((item) => !same(item, name, url));
    },
    set: async (details) => {
      if (chrome.failSet(details)) return null;
      const { url, ...rest } = details;
      const domain = details.domain ?? new URL(url).hostname;
      chrome.jar = chrome.jar.filter((item) => !same(item, details.name, url));
      chrome.jar.push({ ...rest, domain, hostOnly: !details.domain, session: !details.expirationDate });
      return rest;
    },
  };
  chrome.storage = {
    local: {
      get: async (defaults) => structuredClone({ ...defaults, ...chrome.store }),
      set: async (changes) => void Object.assign(chrome.store, structuredClone(changes)),
    },
  };
  chrome.management = {
    get: async (id) => {
      assert.equal(id, MUSE_EXTENSION_ID);
      if (!muse) throw new Error('not installed');
      return { ...muse };
    },
    setEnabled: async (id, enabled) => {
      if (enabled ? chrome.failEnable : chrome.failDisable) throw new Error('refused');
      muse.enabled = enabled;
      chrome.museLog.push(enabled);
    },
  };
  chrome.tabs = {
    query: async () => chrome.tabList,
    reload: async () => void (chrome.reloads += 1),
    update: async () => {},
    create: async () => {},
    discard: async (id) => ({ id }),
  };
  chrome.scripting = { executeScript: async () => [{ result: undefined }] };
  chrome.action = {
    setBadgeText: async ({ text }) => void (chrome.badge = text),
    setBadgeBackgroundColor: async () => {},
  };
  return chrome;
}

// The website: names the account of the session in the jar, `session-A2` being A.
const website = (chrome) => async () => {
  const user = /^session-([A-Z])/.exec(valueOf(chrome, 'hatch_sess') ?? '')?.[1];
  const data = user && !chrome.offline && !chrome.ended?.includes(valueOf(chrome, 'hatch_sess')) ? `{\\"viewerId\\":\\"${user.charCodeAt(0)}\\"}` : '';
  return { ok: !chrome.offline, text: async () => `<html>${data}` };
};

const valueOf = (chrome, name) => chrome.jar.find((item) => item.name === name)?.value;
const idOf = (chrome, name) => chrome.store.accounts.find((account) => account.name === name).id;

// Two saved accounts, signed in to B.
async function twoAccounts(options) {
  const chrome = fakeChrome({ cookies: login('A'), ...options });
  const switcher = createSwitcher(chrome, { vault: plainVault(chrome), settleMs: 0, signOutMs: 0, fetchPage: website(chrome) });
  assert.equal((await switcher.handle({ type: 'save', name: 'A' })).ok, true);
  assert.equal((await switcher.handle({ type: 'addAnother' })).ok, true);
  assert.deepEqual(chrome.jar, []);
  chrome.jar = login('B');
  assert.equal((await switcher.handle({ type: 'save', name: 'B' })).ok, true);
  chrome.museLog.length = 0;
  return { chrome, switcher };
}

test('switches the login and restarts Muse', async () => {
  const { chrome, switcher } = await twoAccounts();
  assert.deepEqual(await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') }), { ok: true });
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-A');
  assert.equal(valueOf(chrome, 'prefs'), 'prefs-A');
  assert.deepEqual(chrome.museLog, [false, true]);
  assert.equal(chrome.store.pending, null);
});

test('refuses to replace a login that is not saved', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.jar = login('C');
  const saved = structuredClone(chrome.store.accounts);
  const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.equal(result.ok, false);
  assert.match(result.error, /isn’t saved yet/);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-C');
  assert.deepEqual(chrome.store.accounts, saved);
  assert.deepEqual(chrome.museLog, []);
  assert.equal(chrome.badge, '!');
});

test('refuses an expired saved login without touching the current one', async () => {
  const { chrome, switcher } = await twoAccounts();
  const target = chrome.store.accounts.find((account) => account.name === 'A');
  for (const item of target.cookies) item.expirationDate = 1;
  const result = await switcher.handle({ type: 'switch', id: target.id });
  assert.match(result.error, /has expired/);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B');
  assert.deepEqual(chrome.museLog, []);
});

test('puts the old account back when a cookie cannot be restored', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.failSet = ({ value }) => value === 'prefs-A';
  const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.match(result.error, /Couldn’t switch. Your previous account was restored/);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B');
  assert.equal(valueOf(chrome, 'prefs'), 'prefs-B');
  assert.equal(chrome.store.activeId, idOf(chrome, 'B'));
  assert.deepEqual(chrome.museLog, [false, true]);
  assert.equal(chrome.store.pending, null);
});

test('says so when the old account cannot be put back either', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.failSet = () => true;
  const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.match(result.error, /couldn’t be restored either/);
  assert.equal(chrome.store.activeId, null);
  assert.deepEqual(chrome.museLog, [false, true]);
  assert.equal(chrome.store.accounts.length, 2);
});

test('changes nothing when Muse cannot be turned off', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.failDisable = true;
  const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.match(result.error, /previous account was restored/);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B');
});

test('reports when Muse does not come back on', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.failEnable = true;
  const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.match(result.error, /Turn it on in/);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-A');
  assert.equal(chrome.store.activeId, idOf(chrome, 'A'));
});

for (const [label, muse] of [
  ['turned off by the user', { enabled: false, mayDisable: true }],
  ['not installed', null],
]) {
  test(`still switches the website when Muse is ${label}`, async () => {
    const { chrome, switcher } = await twoAccounts({ muse });
    assert.equal((await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') })).ok, true);
    assert.equal(valueOf(chrome, 'hatch_sess'), 'session-A');
    assert.deepEqual(chrome.museLog, []);
  });
}

test('does nothing when policy locks Muse', async () => {
  const muse = { enabled: true, mayDisable: true };
  const { chrome, switcher } = await twoAccounts({ muse });
  muse.mayDisable = false;
  const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.match(result.error, /administrator/);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B');
});

test('undoes a switch that was cut off half way', async () => {
  const { chrome } = await twoAccounts();
  chrome.store.pending = { before: login('B'), restartMuse: true, done: false };
  chrome.jar = [];
  await createSwitcher(chrome, { vault: plainVault(chrome), settleMs: 0, signOutMs: 0, fetchPage: website(chrome) }).recover();
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B');
  assert.deepEqual(chrome.museLog, [true]);
  assert.equal(chrome.store.pending, null);
  assert.match(chrome.store.lastError, /was interrupted/);
});

test('follows a renewed login of the same account', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.jar.find((item) => item.name === 'hatch_sess').value = 'session-B2';
  const changed = cookie('hatch_sess', 'session-B2');
  await switcher.onCookieChanged({ cookie: changed, removed: true, cause: 'overwrite' });
  await switcher.onCookieChanged({ cookie: changed, removed: false, cause: 'explicit' });
  assert.equal((await switcher.handle({ type: 'state' })).activeId, idOf(chrome, 'B'));
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'B') });
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B2');
});

test('a login deleted and set again in one response is a renewal', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.jar.find((item) => item.name === 'hatch_sess').value = 'session-B2';
  await Promise.all([
    switcher.onCookieChanged({ cookie: cookie('hatch_sess', 'session-B'), removed: true, cause: 'expired_overwrite' }),
    switcher.onCookieChanged({ cookie: cookie('hatch_sess', 'session-B2'), removed: false, cause: 'explicit' }),
  ]);
  assert.equal((await switcher.handle({ type: 'state' })).activeId, idOf(chrome, 'B'));
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'B') });
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B2');
});

test('never stores another account under the one that signed out', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.jar = [];
  await switcher.onCookieChanged({ cookie: cookie('hatch_sess', ''), removed: true, cause: 'expired_overwrite' });
  chrome.jar = login('C');
  await switcher.onCookieChanged({ cookie: cookie('hatch_sess', 'session-C'), removed: false, cause: 'explicit' });
  const saved = chrome.store.accounts.find((account) => account.name === 'B');
  assert.equal(saved.cookies.find((item) => item.name === 'hatch_sess').value, 'session-B');
  assert.equal(chrome.store.activeId, null);
});

test('asks before replacing a saved account of the same name', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.jar = login('C');
  assert.deepEqual(await switcher.handle({ type: 'save', name: 'A' }), { ok: true, confirmOverwrite: true });
  assert.equal(chrome.store.accounts.length, 2);
  await switcher.handle({ type: 'save', name: 'A', overwrite: true });
  const saved = chrome.store.accounts.find((account) => account.name === 'A');
  assert.equal(saved.cookies.find((item) => item.name === 'hatch_sess').value, 'session-C');
});

test('runs two quick clicks one after the other', async () => {
  const { chrome, switcher } = await twoAccounts();
  await Promise.all([
    switcher.handle({ type: 'switch', id: idOf(chrome, 'A') }),
    switcher.handle({ type: 'switch', id: idOf(chrome, 'B') }),
  ]);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B');
  assert.deepEqual(chrome.museLog, [false, true, false, true]);
});

test('recognizes a saved account by its ID after its login was replaced unnoticed', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.store.activeId = null;
  chrome.jar = login('B2');
  assert.equal((await switcher.handle({ type: 'state' })).activeId, idOf(chrome, 'B'));
  assert.equal((await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') })).ok, true);
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'B') });
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B2');
});

test('learns the ID of accounts that were saved without one', async () => {
  const { chrome, switcher } = await twoAccounts();
  for (const account of chrome.store.accounts) delete account.viewerId;
  await switcher.handle({ type: 'state' });
  assert.equal(chrome.store.accounts.find((account) => account.name === 'B').viewerId, '66');
});

test('never takes a different account for a renewed login', async () => {
  const { chrome, switcher } = await twoAccounts();
  const saved = structuredClone(chrome.store.accounts);
  chrome.jar = login('C');
  await switcher.onCookieChanged({ cookie: cookie('hatch_sess', 'session-C'), removed: false, cause: 'explicit' });
  assert.deepEqual(chrome.store.accounts, saved);
  chrome.offline = true;
  chrome.jar = login('D');
  await switcher.onCookieChanged({ cookie: cookie('hatch_sess', 'session-D'), removed: false, cause: 'explicit' });
  assert.deepEqual(chrome.store.accounts, saved);
  assert.equal((await switcher.handle({ type: 'state' })).activeId, null);
});

test('does not save one account under two names', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.jar = login('B2');
  assert.match((await switcher.handle({ type: 'save', name: 'B again' })).error, /already saved as “B”/);
  assert.equal(chrome.store.accounts.length, 2);
});

test('works without the Muse extension', async () => {
  const { chrome, switcher } = await twoAccounts({ muse: null });
  assert.equal((await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') })).ok, true);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-A');
  assert.equal((await switcher.handle({ type: 'state' })).muse, 'missing');
  assert.deepEqual(chrome.museLog, []);
});

test('learns the account ID during the switch itself', async () => {
  const { chrome, switcher } = await twoAccounts();
  for (const account of chrome.store.accounts) delete account.viewerId;
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.equal(chrome.store.accounts.find((account) => account.name === 'A').viewerId, '65');
  assert.equal(chrome.store.expected, null);
});

test('links the next login to an account whose saved login had ended', async () => {
  const { chrome, switcher } = await twoAccounts();
  for (const account of chrome.store.accounts) delete account.viewerId;
  chrome.ended = ['session-A'];
  assert.equal((await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') })).ended, true);
  chrome.jar = [];
  await switcher.onCookieChanged({ cookie: cookie('hatch_sess', ''), removed: true, cause: 'explicit' });
  chrome.jar = login('A2');
  await switcher.onCookieChanged({ cookie: cookie('hatch_sess', 'session-A2'), removed: false, cause: 'explicit' });
  assert.equal(chrome.store.activeId, idOf(chrome, 'A'));
  assert.equal((await switcher.handle({ type: 'switch', id: idOf(chrome, 'B') })).ok, true);
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-A2');
});

test('does not link a login after a switch that could not reach the website', async () => {
  const { chrome, switcher } = await twoAccounts();
  for (const account of chrome.store.accounts) delete account.viewerId;
  chrome.offline = true;
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.equal(chrome.store.expected, null);
});

test('does not link a login that comes long after the switch', async () => {
  const { chrome, switcher } = await twoAccounts();
  for (const account of chrome.store.accounts) delete account.viewerId;
  chrome.ended = ['session-A'];
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  chrome.store.expected.until = Date.now() - 1;
  chrome.jar = [];
  await switcher.onCookieChanged({ cookie: cookie('hatch_sess', ''), removed: true, cause: 'explicit' });
  const saved = structuredClone(chrome.store.accounts);
  chrome.jar = login('C');
  await switcher.onCookieChanged({ cookie: cookie('hatch_sess', 'session-C'), removed: false, cause: 'explicit' });
  assert.equal((await switcher.handle({ type: 'state' })).activeId, null);
  assert.deepEqual(chrome.store.accounts, saved);
});

test('keeps the saved login when the new one cannot be confirmed', async () => {
  const { chrome, switcher } = await twoAccounts();
  for (const account of chrome.store.accounts) delete account.viewerId;
  const saved = structuredClone(chrome.store.accounts);
  chrome.offline = true;
  chrome.jar = login('C');
  await switcher.onCookieChanged({ cookie: cookie('hatch_sess', 'session-C'), removed: false, cause: 'explicit' });
  assert.deepEqual(chrome.store.accounts, saved);
  assert.equal(chrome.store.activeId, null);
});

test('recognizes the account again once the website can be reached', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.offline = true;
  chrome.jar = login('B2');
  await switcher.onCookieChanged({ cookie: cookie('hatch_sess', 'session-B2'), removed: false, cause: 'explicit' });
  assert.equal((await switcher.handle({ type: 'state' })).activeId, null);
  chrome.offline = false;
  assert.equal((await switcher.handle({ type: 'state' })).activeId, idOf(chrome, 'B'));
});

test('reads and saves nothing before the user has agreed', async () => {
  const chrome = fakeChrome({ cookies: login('A') });
  chrome.store = {};
  let reads = 0;
  const { getAll } = chrome.cookies;
  chrome.cookies.getAll = (details) => ((reads += 1), getAll(details));
  chrome.tabs.query = async () => assert.fail('no tab may be touched');
  const fetchPage = async () => assert.fail('no page may be requested');
  const switcher = createSwitcher(chrome, { vault: plainVault(chrome), settleMs: 0, signOutMs: 0, fetchPage });
  await switcher.recover();
  assert.deepEqual(await switcher.handle({ type: 'state' }), { ok: true, needsConsent: true, lastError: null });
  await switcher.onCookieChanged({ cookie: chrome.jar[0], removed: false, cause: 'explicit' });
  await switcher.onPageLoaded({ id: 1, url: 'https://muse.ai/' });
  assert.deepEqual(chrome.store, {});
  for (const message of [{ type: 'save', name: 'A' }, { type: 'switch', id: '1' }, { type: 'addAnother' }, { type: 'remove', id: '1' }]) {
    const reply = await switcher.handle(message);
    assert.equal(reply.ok, false);
    assert.match(reply.error, /agree to the notice first/);
  }
  assert.equal(chrome.store.accounts, undefined);
  assert.equal(reads, 0);
});

test('works after the user has agreed, and asks only once', async () => {
  const chrome = fakeChrome({ cookies: login('A') });
  chrome.store = {};
  const switcher = createSwitcher(chrome, { vault: plainVault(chrome), settleMs: 0, signOutMs: 0, fetchPage: website(chrome) });
  assert.deepEqual(await switcher.handle({ type: 'agree' }), { ok: true });
  assert.equal((await switcher.handle({ type: 'state' })).needsConsent, undefined);
  assert.equal((await switcher.handle({ type: 'save', name: 'A' })).ok, true);
  const later = createSwitcher(chrome, { vault: plainVault(chrome), settleMs: 0, signOutMs: 0, fetchPage: website(chrome) });
  assert.equal((await later.handle({ type: 'state' })).accounts.length, 1);
});

test('keeps every account when the order changes', async () => {
  const { chrome, switcher } = await twoAccounts();
  const names = () => chrome.store.accounts.map((account) => account.name).join();
  const [a, b] = [idOf(chrome, 'A'), idOf(chrome, 'B')];
  assert.deepEqual(await switcher.handle({ type: 'reorder', ids: [b, a] }), { ok: true });
  assert.equal(names(), 'B,A');
  await switcher.handle({ type: 'reorder', ids: ['unknown', a] });
  assert.equal(names(), 'A,B');
  assert.equal(chrome.store.activeId, b);
});
