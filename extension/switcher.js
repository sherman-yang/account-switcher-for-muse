// Switches the muse.ai login of Chrome's shared cookie store and restarts the
// Muse extension, which signs in with that login and then caches it.
//
// Every operation runs through one queue, so a cookie event or a second click
// can never interleave with a switch.

import { META_ACCESS, META_HOST } from './meta-login.js';
import { createVault, VaultError } from './vault.js';
import './page-storage.js';
import './usage.js';

const { readPageStorage, writePageStorage } = globalThis.pageStorage;
const { requestUsage } = globalThis.museUsage;

export const MUSE_EXTENSION_ID = 'jnakhhjmpmoohbjgfccbccfoifnmbdjd';

const HOST = 'muse.ai';
const ORIGIN = `https://${HOST}`;
const TAB_PATTERN = `*://*.${HOST}/*`;
const SESSION_COOKIE = 'hatch_sess';
// SessionShift keeps its per-profile page data in muse.ai's own localStorage
// under this prefix. Those entries are not ours to touch.
const SESSIONSHIFT_PREFIX = '__ext_';
const SCRIPT_TIMEOUT_MS = 2000;
const PAGE_TIMEOUT_MS = 5000;
const EXPECT_LOGIN_MS = 2 * 60 * 1000;
const USAGE_TIMEOUT_MS = 3000;
const USAGE_FRESH_MS = 60 * 1000;
const USAGE_RETRY_MS = 60 * 60 * 1000;
// With this marker the sign-in page shows its form at once. Without it, the page
// first asks Facebook, Instagram and Meta which accounts to suggest.
const SIGN_IN_URL = `${ORIGIN}/?aymh_complete=1`;
const SUGGESTIONS_KEY = 'hatch_aymh_cards';
// A page of the website without any code of its own.
const PLAIN_URL = `${ORIGIN}/robots.txt`;
// The signed-in page names its account in embedded data: \"viewerId\":\"123\"
const VIEWER_ID = /viewerId\\*"\s*:\s*\\*"(\d+)/g;
// The website's code gives each function that a page can call an ID. It changes with
// new versions of the website: createServerReference)("40c9…",…,"fetchSubscriptionAction")
const SCRIPT_PATH = /\/_next\/static\/[\w/.~-]+?\.js/g;
const USAGE_ACTION = /createServerReference\)?\(\s*"([0-9a-f]{20,})"[^)]*?"fetchSubscriptionAction"/;

// The version of the notice in the popup that the user has agreed to. Raise it when
// the extension starts to handle other data, so that the popup asks again.
const CONSENT = 2;
// The first version of the notice that covers saving the logins.
const CONSENT_LOGINS = 1;

const EMPTY_STATE = {
  consent: null,
  accounts: [], // [{ id, name, viewerId, cookies, pageStorage, savedAt, usage }]
  sortByReset: true, // whether the popup sorts by the reset, instead of the order of `accounts`
  askFirst: null, // whether to warn before a switch stops a task of Muse, or null if not chosen yet
  activeId: null, // the saved account that Chrome is signed in to, if known
  expected: null, // { id, until }: the account just switched to, if its saved login had ended
  metaAsked: false, // whether the user was asked for access to meta.com, see meta-login.js
  signInDue: 0, // until when the sign-in page opens once Chrome has allowed that access
  pageStorageOwner: null, // the account that muse.ai's localStorage belongs to
  removedViewerId: null, // the viewerId of that account, if it was removed from the list
  pageStorageDue: false, // localStorage still has to be swapped to activeId
  pending: null, // journal of a running switch, see swapLogin
  usageAction: null, // { id, at }: the function that tells the usage, or null as ID if it wasn't found
  lastError: null,
};

class SwitchError extends Error {}

const isMuseHost = (domain) => {
  const host = domain.replace(/^\./, '');
  return host === HOST || host.endsWith(`.${HOST}`);
};

const cookieKey = (cookie) =>
  JSON.stringify([
    cookie.name,
    cookie.domain,
    cookie.path,
    cookie.partitionKey?.topLevelSite ?? null,
    cookie.partitionKey?.hasCrossSiteAncestor ?? null,
  ]);

const cookieUrl = (cookie) =>
  `${cookie.secure ? 'https' : 'http'}://${cookie.domain.replace(/^\./, '')}${cookie.path}`;

// False for a tab that has only just been opened: it has no address yet.
const isMainPage = ({ url }) => Boolean(url?.startsWith(`${ORIGIN}/`));

const unexpired = (cookies) =>
  cookies.filter((cookie) => !cookie.expirationDate || cookie.expirationDate * 1000 > Date.now());

const sessionOf = (cookies) =>
  cookies
    .filter((cookie) => cookie.name === SESSION_COOKIE && cookie.value)
    .map((cookie) => `${cookieKey(cookie)}=${cookie.value}`)
    .sort()
    .join('\n');

const isSignedIn = (cookies) => sessionOf(cookies) !== '';
const sameSession = (a, b) => sessionOf(a) === sessionOf(b);

// Runs inside a muse.ai page.
function stopLoading() {
  window.stop();
}

// Runs inside a muse.ai page. Returns the ID of the account that it was loaded for.
function pageAccount(pattern) {
  for (const { textContent } of document.scripts) {
    const match = new RegExp(pattern).exec(textContent);
    if (match) return match[1];
  }
  return null;
}

// Runs inside a muse.ai page. Clears what belongs to this tab alone.
function forgetTabData(keepPrefix) {
  for (const key of Object.keys(sessionStorage)) {
    if (!key.startsWith(keepPrefix)) sessionStorage.removeItem(key);
  }
}

// Runs inside a muse.ai page.
function forgetSuggestions(key) {
  sessionStorage.removeItem(key);
  localStorage.removeItem(key);
}

export function createSwitcher(
  api,
  {
    museId = MUSE_EXTENSION_ID,
    vault = createVault(api.storage.local),
    settleMs = 250,
    signOutMs = 1000,
    pageTimeoutMs = PAGE_TIMEOUT_MS,
    fetchPage = (url, options) => fetch(url, options),
    onStep = () => {}, // told how far a switch has come: 'swapping' or 'showing'
  } = {},
) {
  let queue = Promise.resolve();
  const exclusive = (task) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };

  const settle = () => new Promise((resolve) => setTimeout(resolve, settleMs));
  const load = () => vault.get(EMPTY_STATE);
  const patch = (changes) => vault.set(changes);
  let lookedUp = null; // the login that the website was last asked about
  let unanswered = false; // whether it could not tell whose login that is
  let unnamed = false; // whether it gave no account ID, also when it did answer
  const agreed = (state) => state.consent === CONSENT;
  const agreedToLogins = (state) => state.consent >= CONSENT_LOGINS;
  const activeOf = (state) => state.accounts.find((account) => account.id === state.activeId);
  const expectedOf = ({ accounts, expected }) =>
    expected && Date.now() < expected.until
      ? accounts.find((account) => account.id === expected.id && !account.viewerId)
      : undefined;

  // ---- cookies -------------------------------------------------------------

  // An empty partitionKey returns partitioned and unpartitioned cookies.
  const readCookies = () => api.cookies.getAll({ domain: HOST, partitionKey: {} });

  async function removeCookie(cookie) {
    const details = { url: cookieUrl(cookie), name: cookie.name };
    if (cookie.partitionKey) details.partitionKey = cookie.partitionKey;
    await api.cookies.remove(details);
  }

  async function setCookie(cookie) {
    const details = {
      url: cookieUrl(cookie),
      name: cookie.name,
      value: cookie.value,
      path: cookie.path,
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
      sameSite: cookie.sameSite,
    };
    if (!cookie.hostOnly) details.domain = cookie.domain;
    if (cookie.expirationDate) details.expirationDate = cookie.expirationDate;
    if (cookie.partitionKey) details.partitionKey = cookie.partitionKey;
    await api.cookies.set(details);
  }

  // Throws unless Chrome ends up holding exactly this login. The website may already
  // have given its other cookies a new value.
  async function replaceCookies(wanted) {
    for (const cookie of await readCookies()) await removeCookie(cookie);
    for (const cookie of wanted) await setCookie(cookie);
    // A response that was already on its way could still overwrite the login.
    await settle();
    const stored = await readCookies();
    const present = new Set(stored.map(cookieKey));
    const missing = wanted.filter((cookie) => !present.has(cookieKey(cookie)));
    if (missing.length > 0) {
      throw new Error(`cookies not restored: ${missing.map((cookie) => cookie.name).join(', ')}`);
    }
    if (!sameSession(stored, wanted)) throw new Error('unexpected login cookie');
  }

  // ---- accounts ------------------------------------------------------------

  // The website's own ID of the signed-in account, or null when it can't be told.
  // `ended` means that the website answered and does not accept the login.
  async function whoIsSignedIn() {
    try {
      const response = await fetchPage(`${ORIGIN}/`, {
        credentials: 'include',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(pageTimeoutMs),
      });
      if (!response.ok) return { viewerId: null, ended: false };
      const ids = new Set([...(await response.text()).matchAll(VIEWER_ID)].map((match) => match[1]));
      return { viewerId: ids.size === 1 ? [...ids][0] : null, ended: ids.size === 0 };
    } catch {
      return { viewerId: null, ended: false };
    }
  }

  // Reads the login and its account ID, both of the same session.
  async function readLogin() {
    let cookies = await readCookies();
    for (let attempt = 0; attempt < 3 && isSignedIn(cookies); attempt += 1) {
      const { viewerId, ended } = await whoIsSignedIn();
      const after = await readCookies();
      lookedUp = sessionOf(after);
      unanswered = !viewerId && !ended;
      unnamed = !viewerId;
      if (sameSession(cookies, after)) return { cookies: after, viewerId, ended };
      cookies = after;
    }
    return { cookies, viewerId: null, ended: !isSignedIn(cookies) };
  }

  // Decides whose page data the pages hold now that `account` is signed in. When it
  // is another account's, or nobody's while this one has its own, a swap is due.
  function claimPageStorage(state, account) {
    const isNobodys = !state.pageStorageOwner && !state.pageStorageDue;
    const wasRemoved = state.removedViewerId !== null && state.removedViewerId === account.viewerId;
    if (wasRemoved || (isNobodys && Object.keys(account.pageStorage ?? {}).length === 0)) {
      state.pageStorageOwner = account.id;
      state.removedViewerId = null;
    }
    state.pageStorageDue = state.pageStorageOwner !== account.id;
  }

  // Finds the saved account that Chrome is signed in to and makes it the active
  // one. The website replaces its login cookie at any time, so when the cookie is
  // not known, the account ID decides and the saved login is brought up to date.
  async function recognize(state) {
    const activate = async (account) => {
      if (state.activeId !== account.id) {
        state.activeId = account.id;
        claimPageStorage(state, account);
      }
      if (account.viewerId) state.expected = null;
      const { accounts, activeId, expected, pageStorageOwner, pageStorageDue, removedViewerId } = state;
      await patch({ accounts, activeId, expected, pageStorageOwner, pageStorageDue, removedViewerId });
      return account;
    };
    const active = activeOf(state);
    const current = await readCookies();
    if (!isSignedIn(current)) return null;
    const holds = (cookies) => (account) => sameSession(account.cookies, cookies);
    const known = active && holds(current)(active) ? active : state.accounts.find(holds(current));
    if (known?.viewerId) return known === active ? known : activate(known);

    const { cookies, viewerId } = await readLogin();
    if (known && holds(cookies)(known)) {
      if (viewerId) known.viewerId = viewerId;
      return activate(known);
    }
    if (!viewerId) return null;
    const matches = state.accounts.filter((account) => account.viewerId === viewerId);
    if (matches.length === 0) {
      // Not a known ID. After a switch to an account whose saved login had ended,
      // the website soon signs in again. That login is taken for this account's.
      const expected = expectedOf(state);
      if (!expected) {
        // Someone new. The page data of the account before is put away.
        const owner = state.accounts.find((account) => account.id === state.pageStorageOwner);
        if (owner?.viewerId) {
          Object.assign(state, { activeId: null, pageStorageDue: true });
          await patch({ activeId: null, pageStorageDue: true });
        }
        return null;
      }
      expected.viewerId = viewerId;
      matches.push(expected);
    }
    for (const account of matches) account.cookies = cookies;
    return activate(matches.includes(active) ? active : matches.at(-1));
  }

  // ---- Muse extension ------------------------------------------------------

  const getMuse = () => api.management.get(museId).catch(() => null);

  // ---- muse.ai tabs --------------------------------------------------------

  // Tabs that Chrome has unloaded are left alone: they load fresh when opened.
  // The tab in front comes first.
  const liveTabs = async () =>
    (await api.tabs.query({ url: TAB_PATTERN }))
      .filter((tab) => !tab.discarded)
      .sort((a, b) => Number(b.active) - Number(a.active));

  // Takes the port of the muse.ai frame in the hidden page while one is awaited.
  let onFrame = null;
  const closeHiddenPage = () => api.offscreen.closeDocument().catch(() => {});
  function runInFrame(port, func, args, timeoutMs = SCRIPT_TIMEOUT_MS) {
    return new Promise((resolve) => {
      setTimeout(resolve, timeoutMs);
      port.onMessage.addListener(({ result }) => resolve(result));
      port.postMessage({ run: func.name, args });
    });
  }
  const runIn = (page, func, args) =>
    page.port ? runInFrame(page.port, func, args) : runInTab(page.id, func, args);

  // Returns undefined when the page cannot run it. A frozen tab never answers.
  async function runInTab(tabId, func, args = [], allFrames = false) {
    const timeout = new Promise((resolve) => setTimeout(resolve, SCRIPT_TIMEOUT_MS));
    const run = api.scripting
      .executeScript({ target: { tabId, allFrames }, injectImmediately: true, func, args })
      .then((results) => results?.[0]?.result)
      .catch(() => undefined);
    return Promise.race([run, timeout]);
  }

  async function stopPages() {
    const tabs = await liveTabs();
    await Promise.all(tabs.map((tab) => runInTab(tab.id, stopLoading, [], true)));
    await settle();
  }

  async function reloadPages() {
    for (const tab of await liveTabs()) await api.tabs.reload(tab.id).catch(() => {});
  }

  // Whether a tab shows the account before. It doesn't when its page belongs to the
  // new account, or to the SessionShift login of another one.
  async function showsOldAccount(tab, leavingId, currentId) {
    if (!isMainPage(tab)) return false;
    if (!leavingId && !currentId) return true;
    const shown = await runInTab(tab.id, pageAccount, [VIEWER_ID.source]);
    return !shown || (leavingId ? shown === leavingId : shown !== currentId);
  }

  // Each tab has data of its own, besides the page data that all of them share.
  const forgetTab = (tab) => runInTab(tab.id, forgetTabData, [SESSIONSHIFT_PREFIX]);

  async function forgetTabs(leavingId) {
    await Promise.all(
      (await liveTabs()).map(async (tab) => {
        if (await showsOldAccount(tab, leavingId)) await forgetTab(tab);
      }),
    );
  }

  // Shows the new account in every tab. Spaces and chats belong to one account, so
  // a tab that shows one of the account before goes to the home page.
  async function showNewAccount(leavingId, currentId) {
    await Promise.all(
      (await liveTabs()).map(async (tab) => {
        const isOld = await showsOldAccount(tab, leavingId, currentId);
        if (isOld) await forgetTab(tab);
        const home = isOld && tab.url !== `${ORIGIN}/`;
        const show = home ? api.tabs.update(tab.id, { url: `${ORIGIN}/` }) : api.tabs.reload(tab.id);
        await show.catch(() => {});
      }),
    );
  }

  // Opens the sign-in page in one tab only. Every sign-in page that loads takes
  // over the sign-in cookies, and the ones before it report an expired session.
  // Bringing the tab to the front can close the popup.
  async function openSignIn(inFront) {
    const tabs = await liveTabs();
    const main = tabs.find(isMainPage);
    const create = () => api.tabs.create({ url: SIGN_IN_URL, active: inFront });
    if (!main) {
      await create();
      return;
    }
    await runInTab(main.id, forgetSuggestions, [SUGGESTIONS_KEY]);
    if (inFront) {
      await api.tabs.update(main.id, { active: true }).catch(() => {});
      await api.windows.update(main.windowId, { focused: true }).catch(() => {});
    }
    for (const tab of tabs) {
      if (tab.id === main.id) continue;
      const unloaded = await api.tabs.discard(tab.id).catch(() => undefined);
      // Chrome never unloads the tab in front of another window.
      if (!unloaded) await api.tabs.reload(tab.id).catch(() => {});
    }
    // The tab may have been closed in the meantime.
    await api.tabs.update(main.id, { url: SIGN_IN_URL }).catch(create);
  }

  // Opens the sign-in page after the Meta login in Chrome was deleted, see meta-login.js.
  // With no account saved yet, there is no login that could end.
  async function openCleanSignIn(inFront = true) {
    try {
      if ((await load()).accounts.length > 0 && (await api.permissions.contains(META_ACCESS))) {
        for (const cookie of await api.cookies.getAll({ domain: META_HOST, partitionKey: {} })) await removeCookie(cookie);
      }
    } catch (error) {
      console.error('[account-switcher] could not delete the cookies of meta.com', error);
      await reloadPages();
      throw new SwitchError('The cookies of meta.com couldn’t be deleted, so the sign-in page wasn’t opened. Try again.');
    }
    await openSignIn(inFront);
  }

  // Gives each account its own muse.ai page data. Needs an open muse.ai page,
  // so when there is none it stays due until the next one loads. The old data is
  // saved before the page is changed, so a page that fails half way loses nothing.
  async function syncPageStorage(tabs) {
    const state = await load();
    if (!state.pageStorageDue) return false;
    if (state.activeId && state.pageStorageOwner === state.activeId) {
      await patch({ pageStorageDue: false });
      return false;
    }
    for (const tab of tabs) {
      if (!isMainPage(tab)) continue;
      const owner = state.accounts.find((account) => account.id === state.pageStorageOwner);
      if (owner) {
        const saved = await runIn(tab, readPageStorage, [ORIGIN, SESSIONSHIFT_PREFIX]);
        if (!saved) continue;
        owner.pageStorage = saved;
        state.pageStorageOwner = null;
        await patch({ accounts: state.accounts, pageStorageOwner: null });
      }
      const entries = activeOf(state)?.pageStorage ?? {};
      const deadline = Date.now() + SCRIPT_TIMEOUT_MS;
      if (await runIn(tab, writePageStorage, [ORIGIN, SESSIONSHIFT_PREFIX, entries, deadline])) {
        await patch({ pageStorageOwner: state.activeId, pageStorageDue: false, removedViewerId: null });
        return true;
      }
    }
    return false;
  }

  // Gives `use` the muse.ai frame of a hidden page, unless it doesn't load in time or
  // `signal` ends the wait.
  async function withHiddenPage(details, use, signal) {
    await closeHiddenPage(); // left over from work that was cut off
    if (signal?.aborted) return undefined;
    const giveUp = new Promise((resolve) => {
      setTimeout(resolve, pageTimeoutMs);
      signal?.addEventListener('abort', () => resolve());
    });
    const frame = new Promise((resolve) => (onFrame = resolve));
    try {
      const opened = api.offscreen.createDocument({ url: 'offscreen.html', ...details }).then(() => frame);
      opened.catch(() => {}); // when it fails after the timeout
      const port = await Promise.race([opened, giveUp]);
      return port && !signal?.aborted ? await use(port) : undefined;
    } finally {
      onFrame = null;
      await closeHiddenPage();
    }
  }

  // The side panel of the Muse extension shows muse.ai too, with the same page data.
  // When no tab could swap it, the hidden page does.
  async function syncForPanel() {
    if (!(await load()).pageStorageDue) return;
    await withHiddenPage(
      {
        reasons: ['LOCAL_STORAGE'],
        justification: 'Gives each account its own muse.ai page data while no muse.ai tab is open.',
      },
      (port) => syncPageStorage([{ url: PLAIN_URL, port }]),
    );
  }

  // Swaps the page data in the last step of a switch. When that fails, it stays due.
  // Muse has to be turned back on in any case.
  async function finishPageStorage(forPanel) {
    try {
      await syncPageStorage(await liveTabs());
      if (forPanel) await syncForPanel();
    } catch (error) {
      console.error('[account-switcher] could not swap the page data', error);
    }
  }

  // Swaps the page data if that is still due, and shows it in the tabs. While no
  // one is signed in, the tabs are left alone to not disturb a sign-in.
  async function refreshPageStorage(tabs) {
    const state = await load();
    if (!state.pageStorageDue) return;
    const owner = state.accounts.find((account) => account.id === state.pageStorageOwner);
    const swapped = await syncPageStorage(tabs);
    if (swapped && isSignedIn(await readCookies())) {
      await showNewAccount(owner?.viewerId, activeOf(state)?.viewerId);
    }
  }

  // ---- usage ---------------------------------------------------------------

  // Reads the code of the website, as text only, until it finds the ID of the function
  // that tells the usage. Returns null when the website doesn't have it any more, and
  // throws when that can't be told.
  async function findUsageAction(signal) {
    // Not cut off by `signal`, because the answer can hold a renewed login.
    const home = await fetchPage(`${ORIGIN}/`, {
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(pageTimeoutMs),
    });
    if (!home.ok) throw new Error(`the home page answered ${home.status}`);
    const page = await home.text();
    // The sign-in page never has the function, so it says nothing about the website.
    if (page.search(VIEWER_ID) < 0) throw new Error('the home page shows no account');
    const paths = [...new Set(page.match(SCRIPT_PATH))];
    signal.throwIfAborted();
    const found = new AbortController();
    const stop = AbortSignal.any([signal, found.signal, AbortSignal.timeout(pageTimeoutMs)]);
    let failure = null;
    let id = null;
    await Promise.all(
      paths.map(async (path) => {
        try {
          const response = await fetchPage(`${ORIGIN}${path}`, { credentials: 'omit', signal: stop });
          if (!response.ok) throw new Error(`${path} answered ${response.status}`);
          const match = USAGE_ACTION.exec(await response.text());
          if (!match) return;
          id = match[1];
          found.abort();
        } catch (error) {
          failure = error;
        }
      }),
    );
    if (!id && failure) throw failure;
    return id;
  }

  // Returns the usage of the login in Chrome, or null when it can't be read.
  async function askForUsage(state, signal) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const known = state.usageAction;
      if (!known?.id) {
        if (known && Date.now() - known.at < USAGE_RETRY_MS) return null;
        state.usageAction = { id: await findUsageAction(signal), at: Date.now() };
        await patch({ usageAction: state.usageAction });
        if (!state.usageAction.id) return null;
      }
      const answer = await withHiddenPage(
        {
          reasons: ['IFRAME_SCRIPTING'],
          justification: 'Asks muse.ai for the usage of the signed-in account, which it tells only its own pages.',
        },
        // Not cut off by `signal` either.
        (port) => runInFrame(port, requestUsage, [ORIGIN, state.usageAction.id, USAGE_TIMEOUT_MS], USAGE_TIMEOUT_MS + 500),
        signal,
      );
      if (!answer?.outdated) return answer?.usage ?? null;
      state.usageAction = attempt === 0 ? null : { id: null, at: Date.now() };
      await patch({ usageAction: state.usageAction });
    }
    return null;
  }

  const isFresh = (usage) =>
    Boolean(usage) &&
    Math.abs(Date.now() - usage.checkedAt) < USAGE_FRESH_MS &&
    (usage.unlimited || usage.resetsAt > Date.now());

  // Readings that wait or run. Everything else that the user does goes first.
  const readings = new Set();
  const endReadings = () => readings.forEach((reading) => reading.abort());

  // ---- switching -----------------------------------------------------------

  async function undo({ before, restartMuse }) {
    let restored = true;
    try {
      await replaceCookies(unexpired(before));
    } catch {
      restored = false;
    }
    let museBack = true;
    if (restartMuse) {
      museBack = await api.management.setEnabled(museId, true).then(
        () => true,
        () => false,
      );
    }
    // When this can't be saved, the next start of the worker does the same again.
    await patch(restored ? { pending: null } : { pending: null, activeId: null }).catch((error) =>
      console.error('[account-switcher]', error),
    );
    return (
      (restored
        ? 'Your previous account was restored.'
        : 'Your previous login couldn’t be restored either. Sign in again on muse.ai.') +
      (museBack ? '' : ' Muse couldn’t be turned back on. Turn it on in chrome://extensions.')
    );
  }

  // Puts the saved login of `next` into Chrome, or none. A late answer to a request
  // of the account before can still bring back that account's login, so the website
  // is asked whose login it is, before any page or the Muse extension can touch it.
  async function putLogin(state, next, leaving, pending) {
    const wanted = next ? unexpired(next.cookies) : [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await replaceCookies(wanted);
      if (!next) return { ended: false };
      const login = await readLogin();
      const replaced = !sameSession(login.cookies, wanted);
      const isLeaving = Boolean(leaving) && login.viewerId === leaving.viewerId;
      // Without an ID of `next`, a login that came instead of the saved one is taken for
      // its renewal only if it can't be of another saved account.
      const mayBeOther = state.accounts.some(
        (account) => account !== next && (!account.viewerId || account.viewerId === login.viewerId),
      );
      const isOther = next.viewerId ? login.viewerId !== next.viewerId : replaced && mayBeOther;
      if (!login.viewerId || !isOther) {
        if (login.viewerId) Object.assign(next, { viewerId: login.viewerId, cookies: login.cookies });
        return login;
      }
      if (!replaced) {
        throw new SwitchError(
          `The login saved as “${next.name}” belongs to another account. ` +
            `Click “Add another account” and sign in to “${next.name}” again.`,
        );
      }
      if (isLeaving) {
        // It is the newest login of that account.
        leaving.cookies = login.cookies;
        pending.before = login.cookies;
        await patch({ accounts: state.accounts, pending });
      }
    }
    throw new Error('another login kept coming back');
  }

  // Replaces the login with the saved one of `nextId`, or with none, and makes that
  // the active account. `pending` is written first, so an interrupted switch can be
  // undone later.
  async function swapLogin(nextId, showPages) {
    const muse = await getMuse();
    const restartMuse = Boolean(muse?.enabled);
    if (restartMuse && !muse.mayDisable) {
      throw new SwitchError('Muse is locked by your administrator, so it can’t be restarted. Nothing was changed.');
    }

    let refresh = reloadPages;
    onStep('swapping');
    await stopPages();
    try {
      // Checked again, because a sign-in may have finished until the pages stopped.
      const state = await load();
      const { signedIn } = await requireSavedLogin(state);
      if (signedIn && state.activeId === nextId) return {};
      const leaving = activeOf(state);
      const before = await readCookies();
      if (signedIn ? !sameSession(leaving.cookies, before) : isSignedIn(before)) {
        throw new SwitchError('The login on muse.ai just changed. Nothing was changed here. Try again.');
      }
      if (signedIn) leaving.cookies = before;
      const leavingId = leaving?.viewerId ?? null;
      const pending = { before, restartMuse, done: false };
      await patch({ accounts: state.accounts, pending });

      let login;
      let mustSignIn = false;
      try {
        if (restartMuse) await api.management.setEnabled(museId, false);
        // The side panel could still renew the login until now.
        const latest = await readCookies();
        if (!sameSession(latest, before)) {
          pending.before = latest;
          throw new SwitchError('The login on muse.ai just changed. Try again.');
        }
        const next = state.accounts.find((account) => account.id === nextId);
        login = await putLogin(state, next, leaving, pending);
        // The website itself has deleted the login, so it has ended for certain. The next
        // sign-in must not start with the cookies that it leaves.
        mustSignIn = Boolean(next) && login.ended && !isSignedIn(login.cookies);
        if (mustSignIn) await replaceCookies([]);
        await patch({
          accounts: state.accounts,
          activeId: nextId,
          expected: login.ended ? { id: nextId, until: Date.now() + EXPECT_LOGIN_MS } : null,
          pageStorageDue: true,
          pending: { restartMuse, done: true, leavingId },
        });
      } catch (error) {
        console.error('[account-switcher] switch failed', error);
        const reason = error instanceof SwitchError ? error.message : 'Couldn’t switch.';
        throw new SwitchError(`${reason} ${await undo(pending)}`);
      }

      onStep('showing');
      // The popup has to stay open while it still has to ask for access to meta.com.
      const askForMeta =
        mustSignIn && !(await load()).metaAsked && !(await api.permissions.contains(META_ACCESS).catch(() => false));
      refresh = async () => {
        if (!mustSignIn) return showPages(leavingId);
        await forgetTabs(leavingId);
        return openCleanSignIn(!askForMeta);
      };
      await finishPageStorage(restartMuse && nextId);
      await finish({ restartMuse });
      return login.ended ? { ended: true, askForMeta } : {};
    } finally {
      await refresh();
    }
  }

  async function finish({ restartMuse }) {
    try {
      if (restartMuse) await api.management.setEnabled(museId, true);
    } catch (error) {
      console.error('[account-switcher] could not enable Muse', error);
      throw new SwitchError(
        'The account was switched, but Muse couldn’t be turned back on. Turn it on in chrome://extensions.',
      );
    } finally {
      await patch({ pending: null });
    }
  }

  // The current login must be saved before it may be replaced.
  async function requireSavedLogin(state) {
    if (!isSignedIn(await readCookies())) return { signedIn: false };
    if (!(await recognize(state))) {
      throw new SwitchError(
        unanswered
          ? 'muse.ai didn’t answer, so the account you’re signed in to couldn’t be confirmed. Nothing was changed. Try again.'
          : 'The account you’re signed in to isn’t saved yet. Save it before switching. Nothing was changed.',
      );
    }
    return { signedIn: true };
  }

  const actions = {
    async agree() {
      await patch({ consent: CONSENT });
      return {};
    },

    async state() {
      const state = await load();
      if (!agreed(state)) {
        // Someone who agreed to an older notice: the logins are still kept up to date.
        const isUpdate = agreedToLogins(state);
        return { needsConsent: true, isUpdate, lastError: state.lastError };
      }
      const current = await recognize(state);
      const signedIn = isSignedIn(await readCookies());
      // The first tab only, because the popup is waiting.
      if (signedIn) await refreshPageStorage((await liveTabs()).slice(0, 1));
      const muse = await getMuse();
      return {
        accounts: state.accounts.map(({ id, name, viewerId, usage = null }) => ({
          id,
          name,
          identified: Boolean(viewerId),
          usage,
        })),
        sortByReset: state.sortByReset,
        askFirst: state.askFirst,
        metaAsked: state.metaAsked,
        activeId: current?.id ?? null,
        signedIn,
        // Why the account isn't known, unless the website named one that isn't saved.
        unconfirmed: signedIn && !current && unnamed ? (unanswered ? 'unanswered' : 'unnamed') : null,
        muse: muse ? (muse.enabled ? 'enabled' : 'disabled') : 'missing',
        lastError: state.lastError,
      };
    },

    // Brings the usage of the current account up to date and returns it. Other accounts
    // can't be asked, because Chrome holds one login at a time.
    async usage(message, signal) {
      const state = await load();
      if (signal.aborted || !isSignedIn(await readCookies())) return {};
      const account = await recognize(state);
      if (!account) return {};
      const { id } = account;
      if (isFresh(account.usage)) return { id, usage: account.usage };
      const usage = await askForUsage(state, signal).catch((error) => {
        if (!signal.aborted) console.warn('[account-switcher] could not read the usage', error);
        return null;
      });
      if (signal.aborted && !usage) return { id, usage: account.usage ?? null };
      if (!usage) return { id, usage: account.usage ?? null, failed: true };
      // The login may have changed until the answer came. Then it could be of someone else.
      if (!sameSession(account.cookies, await readCookies()) && (await recognize(state))?.id !== id) return {};
      const current = activeOf(state);
      current.usage = { ...usage, checkedAt: Date.now() };
      await patch({ accounts: state.accounts });
      return { id, usage: current.usage };
    },

    async switch({ id }) {
      const state = await load();
      const target = state.accounts.find((account) => account.id === id);
      if (!target) throw new SwitchError('That account no longer exists.');
      const { signedIn } = await requireSavedLogin(state);
      if (signedIn && state.activeId === id) return {};
      if (!isSignedIn(unexpired(target.cookies))) {
        throw new SwitchError(
          `The saved login for “${target.name}” has expired. Sign in and save it again. Nothing was changed.`,
        );
      }
      return swapLogin(id, showNewAccount);
    },

    // Clears the login in this browser only. Signing out on the website would
    // end the saved session on the server.
    async addAnother({ afterAsking = false } = {}) {
      const state = await load();
      if (afterAsking && !state.signInDue) return {}; // `metaAllowed` was faster
      if (state.signInDue) await patch({ signInDue: 0 });
      const { signedIn } = await requireSavedLogin(state);
      if (signedIn) {
        await swapLogin(null, async (leavingId) => {
          await forgetTabs(leavingId);
          await openCleanSignIn();
        });
        return {};
      }
      // Already signed out, but the website leaves the other cookies of a login that has
      // ended. The next account must not be saved with them.
      try {
        await stopPages();
        if (isSignedIn(await readCookies())) {
          throw new SwitchError('The login on muse.ai just changed. Nothing was changed here. Try again.');
        }
        await replaceCookies([]);
      } catch (error) {
        await reloadPages();
        throw error;
      }
      // The next login is not one that a switch waits for, and the page data of the
      // account before is put away.
      const pageStorageDue = state.pageStorageDue || Boolean(state.pageStorageOwner);
      await patch({ activeId: null, expected: null, pageStorageDue });
      await syncPageStorage(await liveTabs());
      await openCleanSignIn();
      return {};
    },

    // The popup does the asking. `signIn` tells whether the sign-in page has to open when
    // Chrome allows the access.
    async metaAsked({ signIn = false }) {
      await patch({ metaAsked: true, signInDue: signIn ? Date.now() + EXPECT_LOGIN_MS : 0 });
      return {};
    },

    async metaAllowed() {
      return Date.now() < (await load()).signInDue ? actions.addAnother() : {};
    },

    // `anyway` saves a login that the website doesn't seem to accept. It looks the same
    // when a new version of the website doesn't name the account any more.
    async save({ name, overwrite = false, anyway = false }) {
      const trimmed = String(name ?? '').trim();
      if (!trimmed) throw new SwitchError('Enter a name for this account.');
      const { cookies, viewerId, ended } = await readLogin();
      if (!isSignedIn(cookies)) {
        throw new SwitchError('You’re not signed in to muse.ai. Sign in first.');
      }
      if (ended && !anyway) return { confirmEnded: true };
      const state = await load();
      const same = state.accounts.find(
        (account) =>
          sameSession(account.cookies, cookies) || (viewerId !== null && account.viewerId === viewerId),
      );
      if (same && same.name !== trimmed) {
        throw new SwitchError(`This account is already saved as “${same.name}”.`);
      }
      let account = state.accounts.find((candidate) => candidate.name === trimmed);
      if (account && account !== same && !overwrite) return { confirmOverwrite: true };
      if (!account) {
        account = { id: crypto.randomUUID(), name: trimmed, pageStorage: {} };
        state.accounts.push(account);
      }
      // The name now stands for someone else, whose usage and page data these aren't.
      if (account !== same) delete account.usage;
      if (viewerId && account.viewerId && account.viewerId !== viewerId) {
        // The page data that may still be in the pages stays with the ID of the old one.
        if (state.pageStorageOwner === account.id) state.removedViewerId = account.viewerId;
        Object.assign(account, { id: crypto.randomUUID(), pageStorage: {} });
      }
      account.viewerId = viewerId ?? (account === same ? account.viewerId : null);
      account.cookies = cookies;
      account.savedAt = Date.now();
      claimPageStorage(state, account);
      const { accounts, pageStorageOwner, pageStorageDue, removedViewerId } = state;
      const activeId = account.id;
      await patch({ accounts, activeId, expected: null, pageStorageOwner, pageStorageDue, removedViewerId });
      await refreshPageStorage(await liveTabs());
      return {};
    },

    async reorder({ ids }) {
      const { accounts } = await load();
      // An account that the popup doesn't know about yet goes to the end.
      const place = ({ id }) => (ids.includes(id) ? ids.indexOf(id) : ids.length);
      await patch({ accounts: accounts.sort((a, b) => place(a) - place(b)) });
      return {};
    },

    async sortByReset({ on }) {
      await patch({ sortByReset: Boolean(on) });
      return {};
    },

    // The popup does the asking, because it needs the user's answer.
    async askFirst({ on }) {
      await patch({ askFirst: Boolean(on) });
      return {};
    },

    async remove({ id }) {
      const state = await load();
      const removed = state.accounts.find((account) => account.id === id);
      // `pageStorageOwner` stays, so that no other account gets the page data that is
      // still in the pages. The same account gets it back when it is saved again.
      if (removed && state.pageStorageOwner === id) state.removedViewerId = removed.viewerId ?? null;
      await patch({
        accounts: state.accounts.filter((account) => account.id !== id),
        activeId: state.activeId === id ? null : state.activeId,
        removedViewerId: state.removedViewerId,
      });
      return {};
    },
  };

  async function report(lastError) {
    // Without the key nothing can be saved, but the error still has to be shown.
    await patch({ lastError }).catch((error) => console.error('[account-switcher]', error));
    await api.action.setBadgeText({ text: lastError ? '!' : '' });
    if (lastError) await api.action.setBadgeBackgroundColor({ color: '#c0392b' });
  }

  return {
    handle(message) {
      const reading = new AbortController();
      if (message?.type === 'usage') readings.add(reading);
      else endReadings();
      return exclusive(async () => {
        try {
          const action = Object.hasOwn(actions, message?.type) ? actions[message.type] : null;
          if (!action) throw new SwitchError('Unknown action.');
          if (!['state', 'agree'].includes(message.type) && !agreed(await load())) {
            throw new SwitchError('Open the popup and agree to the notice first.');
          }
          if (message.type === 'state') return { ok: true, ...(await action(message)) };
          // It is not something that the user asked for, so it leaves the last error alone.
          if (message.type === 'usage') return { ok: true, ...(await action(message, reading.signal)) };
          // Settings can follow a switch that failed, and must not hide why it did.
          // Neither must a sign-in that has already been opened, see addAnother.
          const keepsError = ['reorder', 'sortByReset', 'askFirst'].includes(message.type) || message.afterAsking;
          if (!keepsError) await report(null);
          return { ok: true, ...(await action(message)) };
        } catch (error) {
          const expected = error instanceof SwitchError || error instanceof VaultError;
          if (!expected) console.error('[account-switcher]', error);
          const text = expected ? error.message : `Something went wrong: ${error.message}`;
          if (message?.type !== 'usage') await report(text);
          return { ok: false, error: text };
        } finally {
          readings.delete(reading);
        }
      });
    },

    recover() {
      return exclusive(async () => {
        let pending;
        let activeId;
        try {
          await vault.sealAll();
          ({ pending, activeId } = await load());
        } catch (error) {
          await report(error.message);
          return;
        }
        if (!pending) return;
        try {
          if (pending.done) {
            await finishPageStorage(pending.restartMuse && activeId);
            await finish(pending);
          } else await report(`The last switch was interrupted. ${await undo(pending)}`);
        } catch (error) {
          await report(error.message);
        }
        if (pending.done) await showNewAccount(pending.leavingId);
        else await reloadPages();
      });
    },

    // Follows what the website does with the login, never what a switch does:
    // those events are handled after the switch and match the saved login.
    async onCookieChanged({ cookie, removed, cause }) {
      if (cookie.name !== SESSION_COOKIE || !isMuseHost(cookie.domain)) return;
      if (removed && cause === 'overwrite') return; // the new value has its own event
      await exclusive(async () => {
        const state = await load();
        if (!agreedToLogins(state)) return;
        const active = activeOf(state);
        const isKnown = async () => {
          const current = await readCookies();
          if (active) return sameSession(active.cookies, current);
          return !isSignedIn(current) || sessionOf(current) === lookedUp;
        };
        if (await isKnown()) return;
        // muse.ai renews a login by deleting the cookie and setting a new one in
        // the same response, so only a login that stays gone is a sign-out.
        if (removed) {
          await new Promise((resolve) => setTimeout(resolve, signOutMs));
          if (await isKnown()) return;
        }
        // Signed out, or signed in as someone who can't be confirmed: no saved
        // login is changed, and the popup asks which account it is. The page is
        // still busy with the sign-in, so its data is swapped when it loads again.
        if (!(await recognize(state))) await patch({ activeId: null });
      });
    },

    // The muse.ai frame of the hidden page. Nobody else is given page data or asked for the usage.
    onConnect(port) {
      const { id, origin, tab } = port.sender ?? {};
      if (id !== api.runtime.id || origin !== ORIGIN || tab || port.name !== 'hidden-page') return;
      onFrame?.(port);
    },

    async onPageLoaded(tab) {
      if (!isMainPage(tab)) return;
      await exclusive(async () => {
        const state = await load();
        if (!agreedToLogins(state)) return;
        // Asked again, so that work of this account isn't taken for another one's.
        if (!activeOf(state) && unanswered) await recognize(state);
        await refreshPageStorage([tab]);
      });
    },
  };
}
