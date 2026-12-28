// Logic and failure cases against an in-memory Chrome. Run: node --test tests/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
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
    store: { consent: 2 },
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
  // The hidden page: its frame reaches the page data that the tabs share.
  chrome.runtime = { id: 'self' };
  chrome.hidden = [];
  chrome.offscreen = {
    createDocument: async ({ url }) => {
      chrome.hidden.push(url);
      chrome.connect?.({ name: 'hidden-page', sender: { id: 'self', origin: 'https://muse.ai' } });
    },
    closeDocument: async () => void chrome.hidden.push('close'),
  };
  chrome.windows = { update: async (id) => void (chrome.focused = id) };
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
async function twoAccounts({ pageTimeoutMs = 20, ...options } = {}) {
  const chrome = fakeChrome({ cookies: login('A'), ...options });
  const switcher = createSwitcher(chrome, { vault: plainVault(chrome), settleMs: 0, signOutMs: 0, pageTimeoutMs, fetchPage: website(chrome) });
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
  assert.deepEqual(await switcher.handle({ type: 'state' }), { ok: true, needsConsent: true, isUpdate: false, lastError: null });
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

// ---- page data, with an open muse.ai page that really runs the injected code ----

function fakeStorage(quota = Infinity) {
  const size = (entries) => entries.reduce((sum, [key, value]) => sum + key.length + value.length, 0);
  const hidden = (value) => ({ value });
  return Object.defineProperties({}, {
    getItem: hidden(function (key) { return this[key] ?? null; }),
    removeItem: hidden(function (key) { delete this[key]; }),
    setItem: hidden(function (key, value) {
      if (size(Object.entries({ ...this, [key]: value })) > quota) throw new Error('QuotaExceededError');
      this[key] = value;
    }),
  });
}

function openPage(chrome, quota) {
  const page = { id: 1, url: 'https://muse.ai/', active: true, storage: fakeStorage(quota), delays: {}, before: () => {} };
  chrome.tabList = [page];
  chrome.scripting.executeScript = async ({ func, args }) => {
    page.before(func.name);
    const delay = page.delays[func.name];
    delete page.delays[func.name];
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const world = vm.createContext({
      args,
      location: new URL(page.url),
      localStorage: page.storage,
      sessionStorage: fakeStorage(),
      document: { scripts: [] },
      window: { stop() {} },
    });
    return [{ result: structuredClone(vm.runInContext(`(${func})(...args)`, world)) }];
  };
  page.fill = (entries) => {
    for (const key of Object.keys(page.storage)) delete page.storage[key];
    Object.assign(page.storage, entries);
  };
  return page;
}

const accountOf = (chrome, name) => chrome.store.accounts.find((account) => account.name === name);
const sessionIn = (cookies) => cookies.find((item) => item.name === 'hatch_sess')?.value;

// Signed in to B, whose page is open. A has page data of its own.
async function twoPages({ quota, ...options } = {}) {
  const { chrome, switcher } = await twoAccounts(options);
  const page = openPage(chrome, quota);
  accountOf(chrome, 'A').pageStorage = { draft: 'A-draft' };
  Object.assign(chrome.store, { pageStorageOwner: idOf(chrome, 'B'), pageStorageDue: false });
  page.fill({ draft: 'B-draft', __ext_1: 'SessionShift' });
  const event = (removed) =>
    switcher.onCookieChanged({ cookie: cookie('hatch_sess', ''), removed, cause: removed ? 'expired_overwrite' : 'explicit' });
  const signOut = async () => {
    chrome.jar = [];
    await event(true);
  };
  // The website loads its page again after a sign-in.
  const signIn = async (cookies) => {
    chrome.jar = cookies;
    const before = { ...page.storage };
    await event(false);
    assert.deepEqual({ ...page.storage }, before, 'the page is not disturbed during the sign-in');
    await switcher.onPageLoaded(page);
  };
  return { chrome, switcher, page, signOut, signIn };
}

test('page data follows a sign-in to a saved account on the website', async () => {
  const { chrome, switcher, page, signOut, signIn } = await twoPages();
  await signOut();
  assert.equal(page.storage.draft, 'B-draft', 'a sign-out alone leaves the page as it is');
  const { reloads } = chrome;
  await signIn(login('A2'));
  assert.deepEqual({ ...page.storage }, { draft: 'A-draft', __ext_1: 'SessionShift' });
  assert.deepEqual(accountOf(chrome, 'B').pageStorage, { draft: 'B-draft' });
  assert.equal(chrome.reloads, reloads + 1, 'the page shows the new data');
  assert.equal((await switcher.handle({ type: 'switch', id: idOf(chrome, 'B') })).ok, true);
  assert.equal(page.storage.draft, 'B-draft');
  assert.deepEqual(accountOf(chrome, 'A').pageStorage, { draft: 'A-draft' });
});

test('the same account signing in again keeps its page as it is', async () => {
  const { chrome, page, signOut, signIn } = await twoPages();
  const { reloads } = chrome;
  await signOut();
  await signIn(login('B2'));
  assert.equal(page.storage.draft, 'B-draft');
  assert.equal(chrome.reloads, reloads);
});

test('page data follows a sign-in to a saved account after “Add another account”', async () => {
  const { chrome, switcher, page, signIn } = await twoPages();
  await switcher.handle({ type: 'addAnother' });
  assert.equal(page.storage.draft, undefined);
  await signIn(login('A2'));
  assert.equal(page.storage.draft, 'A-draft');
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'B') });
  assert.deepEqual(accountOf(chrome, 'A').pageStorage, { draft: 'A-draft' });
  assert.equal(page.storage.draft, 'B-draft');
});

test('a new account never gets the page data of the one before', async () => {
  for (const add of [true, false]) {
    const { chrome, switcher, page, signOut, signIn } = await twoPages();
    await signOut();
    if (add) await switcher.handle({ type: 'addAnother' });
    await signIn(login('C'));
    page.storage.draft ??= 'C-draft';
    assert.equal((await switcher.handle({ type: 'save', name: 'C' })).ok, true);
    assert.equal(page.storage.draft, 'C-draft');
    await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
    assert.deepEqual(accountOf(chrome, 'C').pageStorage, { draft: 'C-draft' });
    assert.deepEqual(accountOf(chrome, 'B').pageStorage, { draft: 'B-draft' });
    assert.equal(page.storage.draft, 'A-draft');
  }
});

test('asks the website only once about a login that it does not know', async () => {
  const chrome = fakeChrome({ cookies: login('A') });
  let asked = 0;
  const answer = website(chrome);
  const switcher = createSwitcher(chrome, {
    vault: plainVault(chrome), settleMs: 0, signOutMs: 0,
    fetchPage: async () => {
      asked += 1;
      return answer();
    },
  });
  for (let i = 0; i < 5; i += 1) await switcher.onCookieChanged({ cookie: login('A')[0], removed: false, cause: 'explicit' });
  assert.equal(asked, 1);
});

test('the page data of a removed account goes to nobody', async () => {
  const { chrome, switcher, page, signOut, signIn } = await twoPages();
  await switcher.handle({ type: 'remove', id: idOf(chrome, 'B') });
  await signOut();
  await signIn(login('C'));
  assert.equal((await switcher.handle({ type: 'save', name: 'C' })).ok, true);
  assert.equal(page.storage.draft, undefined);
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.deepEqual(accountOf(chrome, 'C').pageStorage, {});
  assert.equal(page.storage.draft, 'A-draft');
});

test('an account that is removed and saved again keeps its page data', async () => {
  const { chrome, switcher, page } = await twoPages();
  const { reloads } = chrome;
  await switcher.handle({ type: 'remove', id: idOf(chrome, 'B') });
  assert.deepEqual(await switcher.handle({ type: 'save', name: 'B renamed' }), { ok: true });
  assert.equal(page.storage.draft, 'B-draft');
  assert.equal(chrome.reloads, reloads);
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.deepEqual(accountOf(chrome, 'B renamed').pageStorage, { draft: 'B-draft' });
  assert.equal(chrome.store.removedViewerId, null);
});

test('a new account gets no page data that could not be put away', async () => {
  const { chrome, switcher, page } = await twoPages();
  const { executeScript } = chrome.scripting;
  chrome.scripting.executeScript = async (details) => {
    if (details.func.name === 'writePageStorage') throw new Error('refused');
    return executeScript(details);
  };
  await switcher.handle({ type: 'addAnother' });
  chrome.scripting.executeScript = executeScript;
  chrome.jar = login('C');
  assert.deepEqual(await switcher.handle({ type: 'save', name: 'C' }), { ok: true });
  assert.equal(page.storage.draft, undefined);
  assert.deepEqual(accountOf(chrome, 'B').pageStorage, { draft: 'B-draft' });
});

test('asks again at the next page load when the website did not answer', async () => {
  const { chrome, switcher, page, signOut, signIn } = await twoPages();
  await signOut();
  chrome.offline = true;
  await signIn(login('A2'));
  assert.equal(page.storage.draft, 'B-draft');
  chrome.offline = false;
  await switcher.onPageLoaded(page);
  assert.equal(page.storage.draft, 'A-draft');
  assert.deepEqual(accountOf(chrome, 'B').pageStorage, { draft: 'B-draft' });
});

test('a slow page neither loses nor mixes up page data', async () => {
  for (const slow of ['readPageStorage', 'writePageStorage']) {
    const { chrome, switcher, page } = await twoPages();
    page.delays[slow] = 2300;
    assert.equal((await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') })).ok, true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await switcher.onPageLoaded(page);
    assert.equal(page.storage.draft, 'A-draft', slow);
    assert.deepEqual(accountOf(chrome, 'B').pageStorage, { draft: 'B-draft' }, slow);
    await switcher.handle({ type: 'switch', id: idOf(chrome, 'B') });
    assert.equal(page.storage.draft, 'B-draft', slow);
    assert.deepEqual(accountOf(chrome, 'A').pageStorage, { draft: 'A-draft' }, slow);
  }
});

test('full page storage loses no page data', async () => {
  const { chrome, switcher, page } = await twoPages({ quota: 40 });
  const large = { x: 'a'.repeat(15), y: 'a'.repeat(15) };
  accountOf(chrome, 'A').pageStorage = large;
  assert.equal((await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') })).ok, true);
  assert.deepEqual({ ...page.storage }, { __ext_1: 'SessionShift' });
  assert.deepEqual(accountOf(chrome, 'B').pageStorage, { draft: 'B-draft' });
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'B') });
  assert.equal(page.storage.draft, 'B-draft');
  assert.deepEqual(accountOf(chrome, 'A').pageStorage, large);
});

// ---- logins that change at a bad moment ----

test('a late answer for the old account does not end up under the new one', async () => {
  for (const times of [1, 9]) {
    const { chrome } = await twoAccounts();
    const answer = website(chrome);
    let late = 0;
    const switcher = createSwitcher(chrome, {
      vault: plainVault(chrome), settleMs: 0, signOutMs: 0,
      fetchPage: async () => {
        if (late < times) {
          late += 1;
          chrome.jar = login('B2');
        }
        return answer();
      },
    });
    const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
    assert.equal(sessionIn(accountOf(chrome, 'A').cookies), 'session-A');
    assert.equal(sessionIn(accountOf(chrome, 'B').cookies), 'session-B2', 'the newest login of B is kept');
    assert.equal(result.ok, times === 1);
    assert.equal(valueOf(chrome, 'hatch_sess'), times === 1 ? 'session-A' : 'session-B2');
    assert.deepEqual(chrome.museLog.slice(-1), [true]);
    assert.equal(chrome.store.pending, null);
  }
});

test('says so when a saved login turns out to be of another account', async () => {
  const { chrome, switcher } = await twoAccounts();
  accountOf(chrome, 'A').cookies = login('C');
  const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.match(result.error, /belongs to another account.*previous account was restored/);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B');
  assert.deepEqual(chrome.museLog, [false, true]);
});

test('two names for one account can both be switched to', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.store.accounts.push({ id: 'twin', name: 'B too', viewerId: null, cookies: login('B9'), pageStorage: {} });
  assert.equal((await switcher.handle({ type: 'switch', id: 'twin' })).ok, true);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B9');
});

test('a sign-in that finishes while the pages stop is never saved under the old account', async () => {
  const { chrome, switcher, page } = await twoPages();
  page.before = (name) => {
    if (name === 'stopLoading') chrome.jar = login('C');
  };
  const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.match(result.error, /isn’t saved yet/);
  assert.equal(sessionIn(accountOf(chrome, 'B').cookies), 'session-B');
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-C');
  assert.deepEqual(chrome.museLog, []);
});

test('a switch that cannot be saved is undone and turns Muse back on', async () => {
  const { chrome } = await twoAccounts();
  const vault = plainVault(chrome);
  const switcher = createSwitcher(chrome, {
    vault: {
      ...vault,
      set: async (changes) => {
        if (changes.pending?.done) throw new Error('disk full');
        return vault.set(changes);
      },
    },
    settleMs: 0, signOutMs: 0, fetchPage: website(chrome),
  });
  const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.match(result.error, /Couldn’t switch. Your previous account was restored/);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B');
  assert.deepEqual(chrome.museLog, [false, true]);
  assert.equal(chrome.store.pending, null);
});

test('a login that the side panel renews at the last moment is not lost', async () => {
  const { chrome, switcher } = await twoAccounts();
  const { setEnabled } = chrome.management;
  chrome.management.setEnabled = async (id, on) => {
    if (!on) chrome.jar = login('B2');
    return setEnabled(id, on);
  };
  const result = await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.match(result.error, /just changed. Try again. Your previous account was restored/);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B2');
  assert.deepEqual(chrome.museLog, [false, true]);
  chrome.management.setEnabled = setEnabled;
  assert.deepEqual(await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') }), { ok: true });
  assert.equal(sessionIn(accountOf(chrome, 'B').cookies), 'session-B2');
});

test('another cookie that changes meanwhile does not stop a switch', async () => {
  const { chrome, switcher } = await twoAccounts();
  const { set } = chrome.cookies;
  chrome.cookies.set = (details) => set(details.name === 'prefs' ? { ...details, value: 'newer' } : details);
  assert.deepEqual(await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') }), { ok: true });
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-A');
});

test('turns Muse back on when the page data cannot be swapped', async () => {
  const { chrome, switcher } = await twoAccounts();
  const { query } = chrome.tabs;
  chrome.tabs.query = async () => {
    if (chrome.store.pending?.done) throw new Error('no tabs');
    return query();
  };
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  assert.deepEqual(chrome.museLog, [false, true]);
  assert.equal(chrome.store.pending, null);
  assert.equal(chrome.store.pageStorageDue, true);
});

test('a switch that was cut off at the end is finished on the next start', async () => {
  const { chrome, switcher } = await twoAccounts();
  chrome.store.pending = { restartMuse: true, done: true, leavingId: null };
  await switcher.recover();
  assert.deepEqual(chrome.museLog, [true]);
  assert.equal(chrome.store.pending, null);
  assert.equal(valueOf(chrome, 'hatch_sess'), 'session-B');
});

test('opens the sign-in page in a new tab when the old one was closed', async () => {
  const { chrome, switcher } = await twoPages();
  const created = [];
  chrome.tabs.update = async () => {
    throw new Error('No tab with id: 1.');
  };
  chrome.tabs.create = async ({ url }) => void created.push(url);
  assert.deepEqual(await switcher.handle({ type: 'addAnother' }), { ok: true });
  assert.equal(created.length, 1);
});

test('a login after “Add another account” is not taken for one that a switch waits for', async () => {
  const { chrome, switcher, signOut, signIn } = await twoPages();
  accountOf(chrome, 'A').viewerId = null;
  chrome.ended = ['session-A'];
  assert.equal((await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') })).ended, true);
  await signOut();
  await switcher.handle({ type: 'addAnother' });
  await signIn(login('C'));
  assert.equal(accountOf(chrome, 'A').viewerId, null);
  assert.equal((await switcher.handle({ type: 'state' })).activeId, null);
});

test('the popup does not wait for the cookie events of a switch', async () => {
  const { chrome } = await twoAccounts();
  const switcher = createSwitcher(chrome, { vault: plainVault(chrome), settleMs: 0, signOutMs: 1000, fetchPage: website(chrome) });
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  const started = Date.now();
  await switcher.onCookieChanged({ cookie: login('B')[0], removed: true, cause: 'explicit' });
  await switcher.handle({ type: 'state' });
  assert.ok(Date.now() - started < 500);
});

test('a tab that is only just opening does not get in the way', async () => {
  const { chrome, switcher, page } = await twoPages();
  chrome.tabList = [{ id: 2, url: '', pendingUrl: 'https://muse.ai/', active: true }, page];
  assert.deepEqual(await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') }), { ok: true });
  assert.equal(page.storage.draft, 'A-draft');
  assert.deepEqual(await switcher.handle({ type: 'addAnother' }), { ok: true });
});

// ---- the Muse side panel ----

// The frame of the hidden page shares the page data of the tabs.
function withHiddenPage(chrome, switcher) {
  const run = async (name, args) => (await chrome.scripting.executeScript({ func: globalThis.pageStorage[name], args }))[0].result;
  chrome.connect = (port, onMessage) => {
    let reply;
    port.onMessage = { addListener: (listener) => (reply = listener) };
    port.postMessage = onMessage ?? (async (message) => reply({ result: await run(message.run, message.args) }));
    switcher.onConnect(port);
  };
}

test('only the hidden page of this extension is given page data', async () => {
  for (const sender of [
    { id: 'other', origin: 'https://muse.ai' },
    { id: 'self', origin: 'https://evil.example' },
    { id: 'self', origin: 'https://muse.ai', tab: { id: 1 } },
  ]) {
    const { chrome, switcher, page } = await twoPages({ pageTimeoutMs: 20 });
    chrome.tabList = [];
    withHiddenPage(chrome, switcher);
    const { connect } = chrome;
    let posted = 0;
    chrome.connect = (port) =>
      connect({ ...port, sender, postMessage: () => (posted += 1) }, () => (posted += 1));
    assert.deepEqual(await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') }), { ok: true });
    assert.equal(posted, 0);
    assert.equal(chrome.store.pageStorageDue, true);
    assert.equal(page.storage.draft, 'B-draft');
  }
});

test('a hidden page that hangs or fails does not keep Muse off', async () => {
  for (const createDocument of [() => new Promise(() => {}), async () => {}, () => Promise.reject(new Error('refused'))]) {
    const { chrome, switcher, page } = await twoPages({ pageTimeoutMs: 20 });
    chrome.tabList = [];
    chrome.offscreen.createDocument = createDocument;
    assert.deepEqual(await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') }), { ok: true });
    assert.deepEqual(chrome.museLog, [false, true]);
    assert.equal(chrome.store.pageStorageDue, true);
    assert.equal(chrome.hidden.at(-1), 'close');
    // The next page that loads makes up for it.
    chrome.tabList = [page];
    await switcher.onPageLoaded(page);
    assert.equal(page.storage.draft, 'A-draft');
    assert.deepEqual(accountOf(chrome, 'B').pageStorage, { draft: 'B-draft' });
  }
});

test('a switch that was cut off swaps the page data before Muse is turned on', async () => {
  const { chrome, switcher, page } = await twoPages();
  chrome.tabList = [];
  withHiddenPage(chrome, switcher);
  chrome.jar = login('A');
  Object.assign(chrome.store, {
    activeId: idOf(chrome, 'A'),
    pageStorageDue: true,
    pending: { restartMuse: true, done: true, leavingId: '66' },
  });
  let draft;
  const { setEnabled } = chrome.management;
  chrome.management.setEnabled = async (id, on) => {
    draft = page.storage.draft;
    return setEnabled(id, on);
  };
  await switcher.recover();
  assert.equal(draft, 'A-draft');
  assert.deepEqual(chrome.museLog, [true]);
  assert.deepEqual(accountOf(chrome, 'B').pageStorage, { draft: 'B-draft' });
  assert.equal(chrome.store.pending, null);
});

test('works with only the side panel open, page data included', async () => {
  const { chrome, switcher, page } = await twoPages();
  chrome.tabList = [];
  chrome.tabs.create = async () => assert.fail('no tab may be opened');
  withHiddenPage(chrome, switcher);
  for (const name of ['A', 'B', 'A']) {
    assert.deepEqual(await switcher.handle({ type: 'switch', id: idOf(chrome, name) }), { ok: true });
    assert.equal(valueOf(chrome, 'hatch_sess'), `session-${name}`);
    assert.equal(page.storage.draft, `${name}-draft`);
    assert.deepEqual(chrome.hidden.splice(0), ['close', 'offscreen.html', 'close']);
  }
  assert.deepEqual(chrome.museLog, [false, true, false, true, false, true]);
});

test('without the Muse extension and a page, the page data waits for the next page', async () => {
  const { chrome, switcher, page } = await twoPages();
  chrome.management.get = async () => {
    throw new Error('not installed');
  };
  chrome.tabList = [];
  chrome.tabs.create = async () => assert.fail('no page may be opened');
  for (const name of ['A', 'B', 'A']) {
    assert.deepEqual(await switcher.handle({ type: 'switch', id: idOf(chrome, name) }), { ok: true });
  }
  assert.equal(page.storage.draft, 'B-draft');
  chrome.tabList = [page];
  await switcher.onPageLoaded(page);
  assert.equal(page.storage.draft, 'A-draft');
  assert.deepEqual(accountOf(chrome, 'B').pageStorage, { draft: 'B-draft' });
});

test('an account that signed in inside the side panel can be saved and switched', async () => {
  const { chrome, switcher, page, signOut } = await twoPages();
  chrome.tabList = [];
  withHiddenPage(chrome, switcher);
  await signOut();
  chrome.jar = login('C');
  await switcher.onCookieChanged({ cookie: login('C')[0], removed: false, cause: 'explicit' });
  assert.equal((await switcher.handle({ type: 'state' })).signedIn, true);
  assert.deepEqual(await switcher.handle({ type: 'save', name: 'C' }), { ok: true });
  for (const name of ['A', 'C', 'B']) {
    assert.deepEqual(await switcher.handle({ type: 'switch', id: idOf(chrome, name) }), { ok: true });
    assert.equal(valueOf(chrome, 'hatch_sess'), `session-${name}`);
  }
  assert.equal(page.storage.draft, 'B-draft');
});

test('keeps the choice whether to ask before a task is stopped', async () => {
  const { chrome, switcher } = await twoAccounts();
  assert.equal((await switcher.handle({ type: 'state' })).askFirst, null);
  await switcher.handle({ type: 'askFirst', on: true });
  assert.equal((await switcher.handle({ type: 'state' })).askFirst, true);
  // It must not hide why a switch failed.
  chrome.failSet = ({ value }) => value === 'prefs-A';
  await switcher.handle({ type: 'switch', id: idOf(chrome, 'A') });
  await switcher.handle({ type: 'askFirst', on: false });
  const state = await switcher.handle({ type: 'state' });
  assert.equal(state.askFirst, false);
  assert.match(state.lastError, /Couldn’t switch/);
});

test('does not save that choice before the user has agreed to the notice', async () => {
  const chrome = fakeChrome();
  chrome.store = {};
  const switcher = createSwitcher(chrome, { vault: plainVault(chrome), settleMs: 0, fetchPage: website(chrome) });
  assert.equal((await switcher.handle({ type: 'askFirst', on: true })).ok, false);
  assert.equal(chrome.store.askFirst, undefined);
});
