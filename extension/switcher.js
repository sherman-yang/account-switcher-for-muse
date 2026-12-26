// Switches the muse.ai login of Chrome's shared cookie store and restarts the
// Muse extension, which signs in with that login and then caches it.
//
// Every operation runs through one queue, so a cookie event or a second click
// can never interleave with a switch.

import { createVault, VaultError } from './vault.js';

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
// With this marker the sign-in page shows its form at once. Without it, the page
// first asks Facebook, Instagram and Meta which accounts to suggest.
const SIGN_IN_URL = `${ORIGIN}/?aymh_complete=1`;
const SUGGESTIONS_KEY = 'hatch_aymh_cards';
// The signed-in page names its account in embedded data: \"viewerId\":\"123\"
const VIEWER_ID = /viewerId\\*"\s*:\s*\\*"(\d+)/g;

// The version of the notice in the popup that the user has agreed to. Raise it when
// the extension starts to handle other data, so that the popup asks again.
const CONSENT = 1;

const EMPTY_STATE = {
  consent: null,
  accounts: [], // [{ id, name, viewerId, cookies, pageStorage, savedAt }]
  activeId: null, // the saved account that Chrome is signed in to, if known
  expected: null, // { id, until }: the account just switched to, if its saved login had ended
  pageStorageOwner: null, // the account that muse.ai's localStorage belongs to
  pageStorageDue: false, // localStorage still has to be swapped to activeId
  pending: null, // journal of a running switch, see swapLogin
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

// Runs inside a muse.ai page.
function forgetSuggestions(key) {
  sessionStorage.removeItem(key);
  localStorage.removeItem(key);
}

// Runs inside a muse.ai page. Returns the entries it replaced.
function replacePageStorage(keepPrefix, entries) {
  const previous = {};
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(keepPrefix)) continue;
    previous[key] = localStorage.getItem(key);
    localStorage.removeItem(key);
  }
  for (const key of Object.keys(sessionStorage)) {
    if (!key.startsWith(keepPrefix)) sessionStorage.removeItem(key);
  }
  for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  return previous;
}

export function createSwitcher(
  api,
  {
    museId = MUSE_EXTENSION_ID,
    vault = createVault(api.storage.local),
    settleMs = 250,
    signOutMs = 1000,
    fetchPage = (url, options) => fetch(url, options),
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
  const agreed = (state) => state.consent === CONSENT;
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

  // Throws unless Chrome ends up holding exactly this login.
  async function replaceCookies(wanted) {
    for (const cookie of await readCookies()) await removeCookie(cookie);
    for (const cookie of wanted) await setCookie(cookie);
    // A response that was already on its way could still overwrite the login.
    await settle();
    const stored = await readCookies();
    const values = new Map(stored.map((cookie) => [cookieKey(cookie), cookie.value]));
    const missing = wanted.filter((cookie) => values.get(cookieKey(cookie)) !== cookie.value);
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
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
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
      if (sameSession(cookies, after)) return { cookies: after, viewerId, ended };
      cookies = after;
    }
    return { cookies, viewerId: null, ended: !isSignedIn(cookies) };
  }

  // Finds the saved account that Chrome is signed in to and makes it the active
  // one. The website replaces its login cookie at any time, so when the cookie is
  // not known, the account ID decides and the saved login is brought up to date.
  async function recognize(state) {
    const activate = async (account) => {
      if (state.activeId !== account.id) {
        Object.assign(state, { activeId: account.id, pageStorageOwner: account.id, pageStorageDue: false });
      }
      if (account.viewerId) state.expected = null;
      const { accounts, activeId, expected, pageStorageOwner, pageStorageDue } = state;
      await patch({ accounts, activeId, expected, pageStorageOwner, pageStorageDue });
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
      if (!expected) return null;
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

  // Shows the new account in every tab. Spaces and chats belong to one account, so
  // a tab that shows one goes to the home page. A tab with a SessionShift login of
  // another account stays where it is.
  async function showNewAccount(leavingId) {
    await Promise.all(
      (await liveTabs()).map(async (tab) => {
        let home = new URL(tab.url).origin === ORIGIN && tab.url !== `${ORIGIN}/`;
        if (home && leavingId) {
          const shown = await runInTab(tab.id, pageAccount, [VIEWER_ID.source]);
          home = !shown || shown === leavingId;
        }
        const show = home ? api.tabs.update(tab.id, { url: `${ORIGIN}/` }) : api.tabs.reload(tab.id);
        await show.catch(() => {});
      }),
    );
  }

  // Opens the sign-in page in one tab only. Every sign-in page that loads takes
  // over the sign-in cookies, and the ones before it report an expired session.
  async function openSignIn() {
    const tabs = await liveTabs();
    const main = tabs.find((tab) => new URL(tab.url).origin === ORIGIN);
    if (!main) {
      await api.tabs.create({ url: SIGN_IN_URL });
      return;
    }
    await runInTab(main.id, forgetSuggestions, [SUGGESTIONS_KEY]);
    await api.tabs.update(main.id, { active: true });
    for (const tab of tabs) {
      if (tab.id === main.id) continue;
      const unloaded = await api.tabs.discard(tab.id).catch(() => undefined);
      // Chrome never unloads the tab in front of another window.
      if (!unloaded) await api.tabs.reload(tab.id).catch(() => {});
    }
    await api.tabs.update(main.id, { url: SIGN_IN_URL });
  }

  // Gives each account its own muse.ai page data. Needs an open muse.ai page,
  // so when there is none it stays due until the next one loads.
  async function syncPageStorage(tabs) {
    const state = await load();
    if (!state.pageStorageDue) return false;
    if (state.pageStorageOwner === state.activeId) {
      await patch({ pageStorageDue: false });
      return false;
    }
    for (const tab of tabs) {
      if (new URL(tab.url).origin !== ORIGIN) continue;
      const entries = activeOf(state)?.pageStorage ?? {};
      const previous = await runInTab(tab.id, replacePageStorage, [SESSIONSHIFT_PREFIX, entries]);
      if (!previous) continue;
      const owner = state.accounts.find((account) => account.id === state.pageStorageOwner);
      if (owner) owner.pageStorage = previous;
      await patch({
        accounts: state.accounts,
        pageStorageOwner: state.activeId,
        pageStorageDue: false,
      });
      return true;
    }
    return false;
  }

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
    await patch(restored ? { pending: null } : { pending: null, activeId: null });
    return (
      (restored
        ? 'Your previous account was restored.'
        : 'Your previous login couldn’t be restored either. Sign in again on muse.ai.') +
      (museBack ? '' : ' Muse couldn’t be turned back on. Turn it on in chrome://extensions.')
    );
  }

  // Replaces the login with `cookies` and makes `nextId` the active account.
  // `pending` is written first, so an interrupted switch can be undone later.
  async function swapLogin(cookies, nextId, showPages) {
    const muse = await getMuse();
    const restartMuse = Boolean(muse?.enabled);
    if (restartMuse && !muse.mayDisable) {
      throw new SwitchError('Muse is locked by your administrator, so it can’t be restarted. Nothing was changed.');
    }

    let refresh = reloadPages;
    await stopPages();
    try {
      const state = await load();
      const before = await readCookies();
      const leaving = activeOf(state);
      if (leaving && isSignedIn(before)) leaving.cookies = before;
      const leavingId = leaving?.viewerId ?? null;
      const pending = { before, restartMuse, done: false };
      await patch({ accounts: state.accounts, pending });

      try {
        if (restartMuse) await api.management.setEnabled(museId, false);
        await replaceCookies(cookies);
      } catch (error) {
        console.error('[account-switcher] switch failed', error);
        throw new SwitchError(`Couldn’t switch. ${await undo(pending)}`);
      }

      // Asked before any page or the Muse extension can touch the new login.
      const next = state.accounts.find((account) => account.id === nextId);
      const login = next ? await readLogin() : { ended: false };
      if (login.viewerId) Object.assign(next, { viewerId: login.viewerId, cookies: login.cookies });

      await patch({
        accounts: state.accounts,
        activeId: nextId,
        expected: login.ended ? { id: nextId, until: Date.now() + EXPECT_LOGIN_MS } : null,
        pageStorageDue: true,
        pending: { restartMuse, done: true, leavingId },
      });
      refresh = () => showPages(leavingId);
      await syncPageStorage(await liveTabs());
      await finish({ restartMuse });
      return login.ended ? { ended: true } : {};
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
        'The account you’re signed in to isn’t saved yet. Save it before switching. Nothing was changed.',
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
      if (!agreed(state)) return { needsConsent: true, lastError: state.lastError };
      const current = await recognize(state);
      const muse = await getMuse();
      return {
        accounts: state.accounts.map(({ id, name, viewerId }) => ({ id, name, identified: Boolean(viewerId) })),
        activeId: current?.id ?? null,
        signedIn: isSignedIn(await readCookies()),
        muse: muse ? (muse.enabled ? 'enabled' : 'disabled') : 'missing',
        lastError: state.lastError,
      };
    },

    async switch({ id }) {
      const state = await load();
      const target = state.accounts.find((account) => account.id === id);
      if (!target) throw new SwitchError('That account no longer exists.');
      const { signedIn } = await requireSavedLogin(state);
      if (signedIn && state.activeId === id) return {};
      const cookies = unexpired(target.cookies);
      if (!isSignedIn(cookies)) {
        throw new SwitchError(
          `The saved login for “${target.name}” has expired. Sign in and save it again. Nothing was changed.`,
        );
      }
      return swapLogin(cookies, id, showNewAccount);
    },

    // Clears the login in this browser only. Signing out on the website would
    // end the saved session on the server.
    async addAnother() {
      const state = await load();
      const { signedIn } = await requireSavedLogin(state);
      if (signedIn) await swapLogin([], null, openSignIn);
      else await openSignIn();
      return {};
    },

    async save({ name, overwrite = false }) {
      const trimmed = String(name ?? '').trim();
      if (!trimmed) throw new SwitchError('Enter a name for this account.');
      const { cookies, viewerId } = await readLogin();
      if (!isSignedIn(cookies)) {
        throw new SwitchError('You’re not signed in to muse.ai. Sign in in a regular tab first.');
      }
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
      account.viewerId = viewerId ?? (account === same ? account.viewerId : null);
      account.cookies = cookies;
      account.savedAt = Date.now();
      await patch({
        accounts: state.accounts,
        activeId: account.id,
        expected: null,
        pageStorageOwner: account.id,
        pageStorageDue: false,
      });
      return {};
    },

    async reorder({ ids }) {
      const { accounts } = await load();
      // An account that the popup doesn't know about yet goes to the end.
      const place = ({ id }) => (ids.includes(id) ? ids.indexOf(id) : ids.length);
      await patch({ accounts: accounts.sort((a, b) => place(a) - place(b)) });
      return {};
    },

    async remove({ id }) {
      const state = await load();
      await patch({
        accounts: state.accounts.filter((account) => account.id !== id),
        activeId: state.activeId === id ? null : state.activeId,
        pageStorageOwner: state.pageStorageOwner === id ? null : state.pageStorageOwner,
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
      return exclusive(async () => {
        try {
          const action = Object.hasOwn(actions, message?.type) ? actions[message.type] : null;
          if (!action) throw new SwitchError('Unknown action.');
          if (!['state', 'agree'].includes(message.type) && !agreed(await load())) {
            throw new SwitchError('Open the popup and agree to the notice first.');
          }
          if (message.type === 'state') return { ok: true, ...(await action(message)) };
          await report(null);
          return { ok: true, ...(await action(message)) };
        } catch (error) {
          const expected = error instanceof SwitchError || error instanceof VaultError;
          if (!expected) console.error('[account-switcher]', error);
          const text = expected ? error.message : `Something went wrong: ${error.message}`;
          await report(text);
          return { ok: false, error: text };
        }
      });
    },

    recover() {
      return exclusive(async () => {
        let pending;
        try {
          await vault.sealAll();
          ({ pending } = await load());
        } catch (error) {
          await report(error.message);
          return;
        }
        if (!pending) return;
        try {
          if (pending.done) await finish(pending);
          else await report(`The last switch was interrupted. ${await undo(pending)}`);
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
        // muse.ai renews a login by deleting the cookie and setting a new one in
        // the same response, so only a login that stays gone is a sign-out.
        if (removed) await new Promise((resolve) => setTimeout(resolve, signOutMs));
        const state = await load();
        if (!agreed(state)) return;
        const active = activeOf(state);
        if (!active && !expectedOf(state)) return;
        const current = await readCookies();
        if (active && sameSession(active.cookies, current)) return;
        // Signed out, or signed in as someone who can't be confirmed: no saved
        // login is changed, and the popup asks which account it is.
        if (!(await recognize(state))) await patch({ activeId: null });
      });
    },

    async onPageLoaded(tab) {
      if (!tab.url || !tab.url.startsWith(`${ORIGIN}/`)) return;
      await exclusive(async () => {
        if (!agreed(await load())) return;
        const swapped = await syncPageStorage([tab]);
        const { activeId } = await load();
        if (swapped && activeId) await api.tabs.reload(tab.id);
      });
    },
  };
}
