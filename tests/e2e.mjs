// End-to-end check in Chrome for Testing with a throwaway profile.
// All traffic goes to a local stand-in for muse.ai; nothing leaves this machine.
// Run: node tests/e2e.mjs [--without-muse]   (CHROME=/path/to/browser to choose the browser)
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const work = path.join(root, 'tests', '.tmp');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findBrowser() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache =
    process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library/Caches/ms-playwright')
      : path.join(os.homedir(), '.cache/ms-playwright');
  const builds = fs.existsSync(cache) ? fs.readdirSync(cache) : [];
  const newest = builds
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const build of newest) {
    for (const file of [
      'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      'chrome-linux64/chrome',
    ]) {
      const candidate = path.join(cache, build, file);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  throw new Error('Chrome for Testing not found. Set CHROME=/path/to/browser.');
}

// Chrome derives an unpacked extension's ID from its path.
const extensionId = (dir) =>
  [...createHash('sha256').update(dir).digest('hex').slice(0, 32)]
    .map((digit) => String.fromCharCode(97 + parseInt(digit, 16)))
    .join('');

// ---- stand-in for muse.ai ----------------------------------------------------

const sessions = new Map();
const visits = { signIn: 0, suggestions: 0 };
let signInCookies = null; // what the last sign-in page was asked for with
const website = {
  renewOnLoad: false,
  removesEnded: false, // whether a page removes a login that has ended, and only that
  signsInAgain: null,
  isDown: false, // whether the home page answers with an error
  // The function that tells the usage, and who has asked for it.
  action: `40${'a1'.repeat(20)}`,
  percentUsed: { A: 28, B: 82, C: 100 },
  usageRequests: [],
};
const withMuse = !process.argv.includes('--without-muse');
let museId = null;
function startServer() {
  const key = path.join(work, 'key.pem');
  const cert = path.join(work, 'cert.pem');
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=muse.ai', '-keyout', key, '-out', cert],
    { stdio: 'ignore' },
  );
  const issue = (user) => {
    const value = `${user}.${randomUUID()}`;
    sessions.set(value, user);
    return `hatch_sess=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=86400`;
  };
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    const url = new URL(req.url, 'https://muse.ai');
    const token = /(?:^|; )hatch_sess=([^;]*)/.exec(req.headers.cookie ?? '')?.[1];
    const user = sessions.get(token) ?? null;
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    if (req.method === 'POST' && req.headers['next-action']) {
      if (req.headers.origin !== 'https://muse.ai') return send(403, {});
      if (req.headers['next-action'] !== website.action) return send(409, {}, { 'x-nextjs-action-not-found': '1' });
      website.usageRequests.push(user);
      const usage = { state: 'METERED', percentUsed: website.percentUsed[user], resetsAt: Math.floor(Date.now() / 1000) + 450_030 };
      return send(200, `0:{"a":"$@1"}\n1:${JSON.stringify({ success: true, subscription: { usage } })}\n`, { 'content-type': 'text/x-component' });
    }
    if (url.pathname.startsWith('/_next/')) {
      return send(200, `// (0,b.createServerReference)("${website.action}",b.callServer,void 0,b.findSourceMapURL,"fetchSubscriptionAction")`, { 'content-type': 'text/javascript' });
    }
    if (website.isDown && url.pathname === '/') return send(503, {});
    if (url.pathname === '/whoami') return send(200, { user, cookies: req.headers.cookie ?? '' });
    if (url.pathname === '/api/hatch/extension-pairing') return user ? send(200, { user }) : send(401, {});
    if (url.pathname === '/login') {
      const who = url.searchParams.get('user');
      return send(200, {}, {
        'set-cookie': [
          issue(who),
          `domain_wide=${who}; Domain=muse.ai; Path=/; Secure; SameSite=Strict; Max-Age=86400`,
          `until_quit=${who}; Path=/; Secure`,
          `not_secure=${who}; Path=/; Max-Age=86400`,
          `split=${who}; Path=/; Secure; SameSite=None; Partitioned; Max-Age=86400`,
        ],
      });
    }
    if (url.pathname === '/renew') {
      sessions.delete(token);
      const renewed = { 'set-cookie': ['hatch_sess=; Path=/; Secure; HttpOnly; Max-Age=0', issue(user)] };
      return send(200, {}, renewed);
    }
    if (url.pathname === '/logout') {
      sessions.delete(token);
      return send(200, {}, { 'set-cookie': 'hatch_sess=; Path=/; Secure; HttpOnly; Max-Age=0' });
    }
    // Drops a login that has ended. A page then signs in again by itself.
    if (!user && website.signsInAgain) {
      const again = `<script>setTimeout(() => fetch('/login?user=${website.signsInAgain}').then(() => location.reload()), 2500)</script>`;
      return send(200, `<!doctype html>${again}`, {
        'content-type': 'text/html',
        'set-cookie': 'hatch_sess=; Path=/; Secure; HttpOnly; Max-Age=0',
      });
    }
    if (!user && req.headers['sec-fetch-dest'] === 'document') {
      visits.signIn += 1;
      if (!url.searchParams.has('aymh_complete')) visits.suggestions += 1;
      signInCookies = req.headers.cookie ?? '';
    }
    // The real page embeds its data as escaped JSON.
    const renew = website.renewOnLoad ? `<script>fetch('/renew')</script>` : '';
    const data = user ? `${renew}<script>self.data = "{\\"viewerId\\":\\"${1000 + user.charCodeAt(0)}\\"}"</script>` : '';
    // Tells the Muse extension whose page this is.
    const hello = user && withMuse && url.pathname === '/'
      ? `<script>setTimeout(() => { self.link = chrome.runtime.connect('${museId}'); link.postMessage({ type: 'link.hello', user: '${user}' }); }, 400)</script>`
      : '';
    const ended = !user && token && website.removesEnded ? { 'set-cookie': 'hatch_sess=; Path=/; Secure; HttpOnly; Max-Age=0' } : {};
    return send(200, `<!doctype html><title>muse</title><script src="/_next/static/chunks/usage.js"></script><p>muse${data}${hello}`, { 'content-type': 'text/html', ...ended });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---- stand-in extensions -----------------------------------------------------

function writeExtension(name, manifest, files) {
  const dir = path.join(work, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name, version: '1', ...manifest }));
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), text);
  return dir;
}

// Follows the public code of the Muse extension. It keeps its account until it is told
// or notices that the login changed: at every muse.ai page that loads, and when the
// website names the account of the page in the tab in front (`link.hello`).
const writeMuse = () =>
  writeExtension(
    'muse',
    {
      permissions: ['storage', 'tabs', 'sidePanel'],
      host_permissions: ['https://muse.ai/*'],
      externally_connectable: { matches: ['https://muse.ai/*'] },
      side_panel: { default_path: 'panel.html' },
      background: { service_worker: 'bg.js' },
    },
    {
      'bg.js': `
        let last = 0;
        let queue = Promise.resolve();
        const inTurn = (task) => (queue = queue.then(task).catch((error) => console.error(error)));
        const ask = async () => {
          const response = await fetch('https://muse.ai/api/hatch/extension-pairing', { method: 'POST', credentials: 'include', cache: 'no-store' });
          return response.ok ? (await response.json()).user : null;
        };
        const get = async () => (await chrome.storage.session.get({ user: null })).user;
        const set = (user) => chrome.storage.session.set({ user, known: true });
        const check = async () => {
          const user = await get();
          if (!user) return;
          const now = await ask();
          await inTurn(async () => {
            if ((await get()) === user && now !== user) await set(null);
          });
        };
        const setUp = async (forced) => {
          if (await get()) return check();
          if (!forced && last && Date.now() - last < 30000) return;
          last = Date.now();
          const now = await ask();
          await inTurn(async () => {
            if (!(await get())) await set(now);
          });
        };
        const link = (user) => inTurn(async () => {
          if ((await get()) !== user) await set(await ask());
        });
        chrome.tabs.onUpdated.addListener((id, info, tab) => {
          if (info.status === 'complete' && tab.url?.startsWith('https://muse.ai/')) setUp(false);
        });
        chrome.runtime.onConnect.addListener(() => setUp(true));
        chrome.runtime.onMessage.addListener(() => void check());
        chrome.runtime.onConnectExternal.addListener((port) => port.onMessage.addListener(async ({ user }) => {
          const { tab } = port.sender;
          if (!tab || tab.url.startsWith('chrome-extension:')) {
            const now = await get();
            if (now && now !== user) link(user);
          } else if ((await chrome.tabs.get(tab.id)).active) link(user);
        }));
        setUp(false);
      `,
      'panel.html': '<!doctype html><body><script src="panel.js"></script>',
      'panel.js': `
        chrome.runtime.connect({ name: 'muse-ui' });
        const state = () => chrome.storage.session.get({ user: null, known: false });
        window.account = async () => {
          await new Promise((resolve) => setTimeout(resolve, 300));
          return (await state()).user;
        };
        let shown = null;
        const show = async () => {
          const { user } = await state();
          if (user === shown) return;
          shown = user;
          document.querySelector('iframe')?.remove();
          if (!user) return;
          const frame = document.createElement('iframe');
          let loads = 0;
          frame.onload = () => ++loads > 1 && chrome.runtime.sendMessage('session.check');
          frame.src = 'https://muse.ai/';
          document.body.append(frame);
        };
        chrome.storage.session.onChanged.addListener(show);
        show();
      `,
    },
  );

// Gives one tab its own login the way SessionShift does.
const writeTabIsolator = () =>
  writeExtension(
    'isolator',
    { permissions: ['declarativeNetRequest'], host_permissions: ['<all_urls>'] },
    {
      'page.html': '<!doctype html><script src="page.js"></script>',
      'page.js': `window.isolate = (tabId, cookie) => chrome.declarativeNetRequest.updateSessionRules({ addRules: [{
        id: 1,
        action: { type: 'modifyHeaders', requestHeaders: [{ header: 'cookie', operation: 'set', value: cookie }] },
        condition: { tabIds: [tabId], resourceTypes: ['main_frame', 'xmlhttprequest'] },
      }] });`,
    },
  );

// ---- browser -----------------------------------------------------------------

async function connect(profile) {
  const portFile = path.join(profile, 'DevToolsActivePort');
  const written = () => fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').includes('/devtools/');
  for (let i = 0; i < 150 && !written(); i++) await sleep(100);
  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }));
  const waiting = new Map();
  let lastId = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const entry = waiting.get(message.id);
    if (!entry) return;
    waiting.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
  };
  const call = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++lastId;
      waiting.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const attach = async (targetId) => {
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    return {
      targetId,
      call: (method, params) => call(method, params, sessionId),
      async eval(expression) {
        const { result, exceptionDetails } = await call(
          'Runtime.evaluate',
          { expression: `(async () => (${expression}))()`, awaitPromise: true, returnByValue: true },
          sessionId,
        );
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      },
    };
  };
  const open = async (url) => {
    const page = await attach((await call('Target.createTarget', { url })).targetId);
    await until(() => page.eval(`location.href !== 'about:blank' && document.readyState === 'complete'`));
    return page;
  };
  return { call, open };
}

async function until(check, what = 'condition') {
  for (let i = 0; i < 100; i++) {
    if (await Promise.resolve(check()).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

// ---- the checks --------------------------------------------------------------

async function main() {
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work);
  const server = await startServer();
  const museDir = writeMuse();
  museId = extensionId(museDir);
  const isolatorDir = writeTabIsolator();
  const switcherDir = path.join(work, 'switcher');
  fs.cpSync(path.join(root, 'extension'), switcherDir, { recursive: true });
  const code = path.join(switcherDir, 'switcher.js');
  fs.writeFileSync(
    code,
    fs.readFileSync(code, 'utf8').replace('jnakhhjmpmoohbjgfccbccfoifnmbdjd', extensionId(museDir)),
  );

  // Chrome's question about the optional permission can't be answered from here, so it is given at once.
  const manifestFile = path.join(switcherDir, 'manifest.json');
  const { optional_permissions: optional, ...manifest } = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  fs.writeFileSync(manifestFile, JSON.stringify({ ...manifest, permissions: [...manifest.permissions, ...optional] }, null, 2));

  const profile = path.join(work, 'profile');
  const launch = () => spawn(
    findBrowser(),
    [
      '--headless=new',
      `--user-data-dir=${profile}`,
      '--remote-debugging-port=0',
      '--no-first-run',
      '--no-default-browser-check',
      '--use-mock-keychain',
      '--ignore-certificate-errors',
      `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`,
      '--disable-features=DisableLoadExtensionCommandLineSwitch',
      `--load-extension=${[...(withMuse ? [museDir] : []), isolatorDir, switcherDir].join(',')}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let browser = launch();
  const quit = async () => {
    browser.kill();
    await new Promise((resolve) => (browser.exitCode === null ? browser.once('exit', resolve) : resolve()));
  };

  let failed = 0;
  // To save time, --panel runs only the checks of the side panel, and --no-panel the others.
  const panelOnly = process.argv.includes('--panel');
  const check = async (name, body) => {
    if (process.argv.includes(/side panel/.test(name) ? '--no-panel' : '--panel')) return;
    const started = Date.now();
    try {
      await body();
      console.log(`ok    ${name}${process.env.TIMES ? ` (${((Date.now() - started) / 1000).toFixed(1)} s)` : ""}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL  ${name}\n      ${error.message.split('\n').slice(0, 6).join('\n      ')}`);
    }
  };

  try {
    const { call, open } = await connect(profile);
    const popupUrl = `chrome-extension://${extensionId(switcherDir)}/popup.html`;
    const web = await open('https://muse.ai/');
    const popup = await open(popupUrl);

    const visit = (route) => web.eval(`fetch('${route}').then((response) => response.json())`);
    const webUser = async () => (await visit('/whoami')).user;
    // Without the Muse extension, only the website is left to check.
    const museUser = async () => {
      if (!withMuse) return webUser();
      const panel = await open(`chrome-extension://${extensionId(museDir)}/panel.html`);
      const user = await panel.eval('window.account()');
      await call('Target.closeTarget', { targetId: panel.targetId });
      return user;
    };
    const panelTarget = async () =>
      (await call('Target.getTargets', { filter: [{}] })).targetInfos.find(({ url }) => url === `chrome-extension://${museId}/panel.html`);
    // Opens Muse's own side panel, which needs a click. Returns a function that runs code in it.
    const openPanel = async () => {
      const helper = await open(`chrome-extension://${museId}/panel.html?helper`);
      await helper.call('Runtime.evaluate', {
        userGesture: true,
        awaitPromise: true,
        expression: `chrome.windows.getCurrent().then(({ id }) => chrome.sidePanel.open({ windowId: id }))`,
      });
      await until(panelTarget, 'the side panel');
      await call('Target.closeTarget', { targetId: helper.targetId });
      const { sessionId } = await call('Target.attachToTarget', { targetId: (await panelTarget()).targetId, flatten: true });
      return async (expression) =>
        (await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result.value;
    };
    const text = (id) => popup.eval(`document.getElementById('${id}').textContent`);
    const idle = () => until(() => popup.eval(`!document.getElementById('name').disabled && !/…$/.test(document.getElementById('status').textContent)`), 'popup');
    const refresh = async () => {
      await popup.call('Page.reload');
      await sleep(300);
      await idle();
    };
    const click = async (selector) => {
      await popup.eval(`document.querySelector(${JSON.stringify(selector)}).click()`);
      await idle();
      await sleep(300);
      await until(() => web.eval(`document.readyState === 'complete'`));
    };
    const save = async (name) => {
      await refresh();
      await popup.eval(`document.getElementById('name').value = '${name}'`);
      await click('#save-button');
    };
    const choose = async (name) => {
      await refresh();
      const index = await popup.eval(`[...document.querySelectorAll('.account')].findIndex((button) => button.textContent === '${name}')`);
      assert.notEqual(index, -1, `${name} is not offered`);
      await click(`li:nth-child(${index + 1}) .account`);
    };
    // Reads and writes the encrypted data the way the extension does.
    const openVault = `import('./vault.js').then(({ createVault }) => createVault(chrome.storage.local))`;
    const stored = (key) => popup.eval(`${openVault}.then((vault) => vault.get({ ${key}: null })).then((state) => state.${key})`);
    const editAccounts = (edit) => popup.eval(`${openVault}.then(async (vault) => {
      const { accounts } = await vault.get({ accounts: [] });
      ${edit}
      await vault.set({ accounts });
    })`);
    const allSealed = `chrome.storage.local.get(null).then((state) => Object.values(state).length > 3 && Object.values(state).every((value) => value?.sealed === 1))`;
    const jar = async () =>
      (await popup.eval(`chrome.cookies.getAll({ domain: 'muse.ai', partitionKey: {} })`))
        .map(({ expirationDate, ...rest }) => ({ ...rest, expires: Boolean(expirationDate) }))
        .sort((a, b) => a.name.localeCompare(b.name));

    const shown = (id) => popup.eval(`document.getElementById('${id}').checkVisibility()`);
    // A click that counts as one of the user, which Chrome wants for permissions.
    const press = async (selector) => {
      await popup.call('Runtime.evaluate', { userGesture: true, expression: `document.querySelector('${selector}').click()` });
      await sleep(300);
    };

    // The cookies of other websites, as Chrome holds them.
    const META = `{ origins: ['*://*.meta.com/*'] }`;
    const others = async () =>
      [...new Set((await call('Storage.getCookies')).cookies.filter(({ domain }) => !/(^|\.)muse\.ai$/.test(domain)).map(({ name }) => name))].sort();
    const signInToMeta = async () => {
      const cookie = (name, domain, extra) => ({ name, value: 'x', domain, path: '/', secure: true, expires: Date.now() / 1000 + 86400, ...extra });
      await call('Storage.setCookies', {
        cookies: [
          cookie('meta_all', '.meta.com'),
          cookie('meta_auth', 'auth.meta.com', { httpOnly: true }),
          cookie('meta_plain', 'www.meta.com', { secure: false }),
          cookie('meta_split', 'auth.meta.com', { sameSite: 'None', partitionKey: { topLevelSite: 'https://facebook.com', hasCrossSiteAncestor: true } }),
          cookie('other_1', '.facebook.com'),
          cookie('other_2', '.notmeta.com'),
        ],
      });
    };
    const WITH_META = ['meta_all', 'meta_auth', 'meta_plain', 'meta_split', 'other_1', 'other_2'];
    const WITHOUT_META = ['other_1', 'other_2'];
    // Nobody can answer Chrome's question about the access to meta.com here. After this,
    // Chrome counts it as allowed before and removed by the extension, and then doesn't ask.
    const settings = await open('chrome://extensions/');
    await settings.eval(`chrome.developerPrivate.addHostPermission('${extensionId(switcherDir)}', '*://*.meta.com/*')`);
    await call('Target.closeTarget', { targetId: settings.targetId });
    await popup.eval(`chrome.permissions.remove(${META})`);
    assert.equal(await popup.eval(`chrome.permissions.contains(${META})`), false);

    if (panelOnly) {
      await click('#agree');
      await visit('/login?user=A');
      await web.eval(`localStorage.setItem('draft', 'from A')`);
      await save('A');
      await click('#add');
      await click('#skip-meta');
      await visit('/login?user=B');
      await save('B');
      await web.eval(`localStorage.setItem('draft', 'from B')`);
    }

    await check('asks a new user to agree before it reads or saves anything', async () => {
      await idle();
      assert.equal(await shown('consent'), true);
      for (const id of ['save', 'add', 'feedback']) assert.equal(await shown(id), false, id);
      assert.deepEqual(await popup.eval('chrome.storage.local.get(null)'), {});
      await click('#agree');
      assert.equal(await shown('consent'), false);
      assert.equal(await shown('feedback'), true);
      await refresh();
      assert.equal(await shown('consent'), false);
    });

    await check('the popup stays usable when the extension does not answer', async () => {
      await popup.eval(`void (chrome.runtime.sendMessage = () => Promise.reject(new Error('stopped')))`);
      await click('#add');
      assert.match(await text('error'), /didn’t answer/);
      assert.equal(await popup.eval(`document.getElementById('add').disabled`), false);
      await refresh();
      assert.equal(await shown('error'), false);
    });

    await check('leads a new user to the sign-in page', async () => {
      assert.equal(await text('status'), 'Not signed in to muse.ai');
      assert.equal(await text('add-label'), 'Sign in to muse.ai');
      const before = visits.signIn;
      await click('#add');
      await until(() => visits.signIn > before);
    });

    let jarA;
    await check('saves account A', async () => {
      await visit('/login?user=A');
      await web.eval(`localStorage.setItem('draft', 'from A') ?? localStorage.setItem('__ext_p1_token', 'SessionShift data')`);
      jarA = await jar();
      assert.equal(jarA.length, 5);
      await save('A');
      assert.equal(await text('status'), 'Signed in as A');
      assert.equal(await museUser(), 'A');
    });

    await check('code inside a web page can neither read the logins nor give commands', async () => {
      const inPage = (body) => popup.eval(`chrome.tabs.query({ url: 'https://muse.ai/*' }).then(([tab]) => chrome.scripting.executeScript({ target: { tabId: tab.id }, func: ${body} })).then(([{ result }]) => result)`);
      assert.equal(await inPage(`() => chrome.storage.local.get().then(() => 'readable', () => 'blocked')`), 'blocked');
      assert.equal(await inPage(`() => chrome.runtime.sendMessage({ type: 'state' }).then((reply) => (reply ? 'answered' : 'ignored'), () => 'ignored')`), 'ignored');
    });

    await check('asks once for access to meta.com, signs out locally and saves account B', async () => {
      await signInToMeta();
      assert.deepEqual(await others(), WITH_META);
      assert.equal(await shown('meta-note'), false);
      await click('#add');
      assert.equal(await shown('meta-question'), true);
      assert.equal(await shown('main'), false);
      assert.equal(await popup.eval('document.activeElement.id'), 'allow-meta');
      assert.equal(await webUser(), 'A');
      await click('#skip-meta');
      assert.equal(await shown('meta-question'), false);
      assert.equal(await shown('meta-note'), true);
      assert.match(await text('status'), /^Sign in on muse\.ai/);
      assert.deepEqual(await others(), WITH_META);
      assert.equal(await webUser(), null);
      assert.equal(await museUser(), null);
      assert.equal(await web.eval(`localStorage.getItem('draft')`), null);
      await visit('/login?user=B');
      await web.eval(`localStorage.setItem('draft', 'from B')`);
      await save('B');
      assert.equal(await museUser(), 'B');
    });

    const rowOf = (name) => popup.eval(`(() => {
      const row = [...document.querySelectorAll('#accounts li')].find((item) => item.querySelector('.account').textContent === '${name}');
      const { x, y, width, height } = row.querySelector('.usage').getBoundingClientRect();
      const bar = row.querySelector('.bar');
      return {
        text: row.querySelector('.usage').textContent,
        details: row.title,
        low: bar.classList.contains('low'),
        filled: Math.round((100 * bar.firstChild.getBoundingClientRect().width) / bar.clientWidth),
        clickable: document.elementFromPoint(x + width / 2, y + height / 2).matches('.account, li.current *, li.current'),
        fits: row.querySelector('.usage').scrollWidth <= row.querySelector('.usage').clientWidth && document.documentElement.scrollWidth <= innerWidth,
      };
    })()`);

    await check('shows how much of its limit each account has left', async () => {
      await until(async () => (await rowOf('B')).text === '18% left, 125.0 h, now', 'the usage of B');
      assert.equal((await rowOf('A')).text, '72% left, 125.0 h, now');
      const b = await rowOf('B');
      assert.deepEqual([b.low, b.filled], [true, 18]);
      assert.match(b.details, /^B\nUsage limit: 18% left, 82% used\nResets in 125\.0 h \(.+\)\nChecked now \(.+\)$/);
      const a = await rowOf('A');
      assert.deepEqual([a.low, a.filled, a.clickable, a.fits], [false, 72, true, true]);
      assert.deepEqual(website.usageRequests, ['A', 'B']);
    });

    await check('finds the usage again after a new version of the website', async () => {
      website.action = `40${'b2'.repeat(20)}`;
      website.percentUsed.B = 85;
      await editAccounts(`for (const { usage } of accounts) usage.checkedAt -= 3 * 60 * 60 * 1000;`);
      await refresh();
      await until(async () => (await rowOf('B')).text === '15% left, 125.0 h, now', 'the new usage of B');
      assert.equal((await rowOf('A')).text, '72% left, 125.0 h, 3 h ago');
      // An answer that can't be read keeps the last one, with its time.
      website.percentUsed.B = null;
      await editAccounts(`for (const { usage } of accounts) usage.checkedAt -= 60 * 60 * 1000;`);
      await refresh();
      await until(async () => /Couldn’t be updated/.test((await rowOf('B')).details), 'the failure');
      assert.equal((await rowOf('B')).text, '15% left, 125.0 h, 1 h ago');
      assert.equal(await shown('error'), false);
      website.percentUsed.B = 82;
    });

    // The files that Chrome keeps the extension's data in.
    const onDisk = () => {
      const folder = path.join(profile, 'Default', 'Local Extension Settings', extensionId(switcherDir));
      return Buffer.concat(fs.readdirSync(folder).map((file) => fs.readFileSync(path.join(folder, file)))).toString('latin1');
    };

    await check('saved logins are encrypted, also in the files of the profile', async () => {
      assert.equal(await popup.eval(allSealed), true);
      const files = onDisk();
      assert.match(files, /accounts/);
      for (const [token] of sessions) assert.ok(!files.includes(token), 'a login is readable on the disk');
      assert.equal((await stored('accounts')).length, 2);
      assert.equal(await popup.eval(`new Promise((resolve) => {
        const opening = indexedDB.open('vault');
        opening.onsuccess = () => {
          const reading = opening.result.transaction('keys').objectStore('keys').get('main');
          reading.onsuccess = () => { opening.result.close(); resolve(reading.result.extractable); };
        };
      })`), false);
    });

    await check('encrypts the accounts of an older version on the first start', async () => {
      // The popup reads the usage again, which has its own check.
      const accounts = async () => (await stored('accounts')).map(({ usage, ...account }) => account);
      const before = await accounts();
      await popup.eval(`(async () => {
        const { consent, ...plain } = await (await ${openVault}).get(null);
        await chrome.storage.local.remove('consent');
        await chrome.storage.local.set(plain);
        await new Promise((resolve, reject) => Object.assign(indexedDB.deleteDatabase('vault'), { onsuccess: resolve, onerror: reject, onblocked: reject }));
      })()`);
      assert.equal(await popup.eval(allSealed), false);
      await popup.call('ServiceWorker.enable');
      await popup.call('ServiceWorker.stopAllWorkers');
      await refresh();
      assert.equal(await popup.eval(allSealed), true);
      // That version had no notice either.
      assert.equal(await shown('consent'), true);
      await click('#agree');
      assert.equal(await text('status'), 'Signed in as B');
      assert.deepEqual(await accounts(), before);
    });

    await check('asks again after an update, and says what goes on until then', async () => {
      const setConsent = (consent) => popup.eval(`${openVault}.then((vault) => vault.set({ consent: ${consent} })).then(() => 1)`);
      const asked = website.usageRequests.length;
      await setConsent(1);
      await refresh();
      assert.deepEqual([await shown('consent'), await shown('consent-new'), await shown('consent-update')], [true, false, true]);
      assert.equal(website.usageRequests.length, asked);
      await click('#agree');
      assert.equal(await text('status'), 'Signed in as B');
      await setConsent(null);
      await refresh();
      assert.deepEqual([await shown('consent-new'), await shown('consent-update')], [true, false]);
      await click('#agree');
      assert.equal(await text('status'), 'Signed in as B');
    });

    if (withMuse) await check('problem reproduced: a login change alone does not bring Muse to the new account', async () => {
      const token = [...sessions].find(([, user]) => user === 'A')[0];
      const swap = (value) => popup.eval(`chrome.cookies.set({ url: 'https://muse.ai/', name: 'hatch_sess', value: '${value}', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: Date.now() / 1000 + 86400 }).then(() => 1)`);
      const tokenB = (await jar()).find((item) => item.name === 'hatch_sess').value;
      await swap(token);
      assert.equal(await webUser(), 'A');
      assert.notEqual(await museUser(), 'A');
      await swap(tokenB);
      await sleep(300);
    });

    await check('one click switches the website and Muse to A', async () => {
      await choose('A');
      assert.match(await text('status'), withMuse ? /^Switched to A\. Press Alt\+Shift\+C to reopen Muse\.$/ : /^Switched to A\.$/);
      assert.equal(await webUser(), 'A');
      assert.equal(await museUser(), 'A');
    });

    const mouse = (type, { x, y }) =>
      popup.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const middleOf = (name) => popup.eval(`(() => {
      const { x, y, width, height } = [...document.querySelectorAll('.account')].find((button) => button.textContent === '${name}').getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    })()`);
    const drag = async (name, target) => {
      const from = await middleOf(name);
      const to = await middleOf(target);
      const past = { x: to.x, y: to.y + Math.sign(to.y - from.y) * 8 };
      await mouse('mousePressed', from);
      for (const part of [0.3, 0.7, 1]) await mouse('mouseMoved', { x: from.x, y: from.y + (past.y - from.y) * part });
      await mouse('mouseReleased', past);
      await sleep(300);
      await idle();
    };
    const order = () => popup.eval(`[...document.querySelectorAll('.account')].map((button) => button.textContent).join()`);

    await check('accounts can be dragged into another order, which is kept', async () => {
      // Chrome delivers mouse events to a tab in the background very slowly.
      await popup.call('Page.bringToFront');
      const setResets = (a, b) => editAccounts(`for (const account of accounts) account.usage = { percentUsed: 5, checkedAt: Date.now(), resetsAt: Date.now() + (account.name === 'A' ? ${a} : ${b}) * 60 * 60 * 1000 };`);
      const ticked = () => popup.eval(`document.getElementById('by-reset').checked`);
      await setResets(50, 9);
      await refresh();
      assert.deepEqual([await ticked(), await order()], [true, 'B,A']);
      // A reading that brings another time sorts the list again: A resets first now.
      await editAccounts(`for (const account of accounts) {
        if (account.name === 'A') account.usage.checkedAt -= 60 * 60 * 1000;
        else account.usage.resetsAt = Date.now() + 200 * 60 * 60 * 1000;
        if (account.name === 'A') account.usage.resetsAt = Date.now() + 300 * 60 * 60 * 1000;
      }`);
      await refresh();
      await until(async () => (await order()) === 'A,B', 'the new order');
      await setResets(50, 9);
      await refresh();
      await drag('A', 'B');
      assert.equal(await order(), 'B,A', 'no dragging while the list is sorted');
      assert.equal(await webUser(), 'A');
      await click('#by-reset');
      await until(async () => (await order()) === 'A,B', 'the own order');
      await refresh();
      assert.deepEqual([await ticked(), await order()], [false, 'A,B']);
      await drag('B', 'A');
      assert.equal(await order(), 'B,A');
      await refresh();
      assert.equal(await order(), 'B,A');
      assert.equal(await webUser(), 'A', 'a drag must not switch');
      // The active account can be dragged as well.
      await drag('A', 'B');
      await refresh();
      assert.equal(await order(), 'A,B');
      assert.equal(await webUser(), 'A');
    });

    await check('a plain mouse click still switches', async () => {
      const point = await middleOf('B');
      await mouse('mousePressed', point);
      await mouse('mouseReleased', point);
      await until(async () => (await webUser()) === 'B');
      await web.call('Page.bringToFront');
      await sleep(500);
      await choose('A');
      assert.equal(await webUser(), 'A');
    });

    if (!withMuse) await check('says nothing about tasks without the Muse extension', async () => {
      await refresh();
      for (const id of ['task-question', 'asking', 'task-warning']) assert.equal(await shown(id), false, id);
    });

    // A click that counts as one of the user, which Chrome wants for a permission.
    if (withMuse) await check('asks once whether to warn before a task of Muse is stopped', async () => {
      await refresh();
      assert.equal(await shown('task-question'), true);
      await refresh(); // closed without an answer
      assert.equal(await shown('task-question'), true);
      assert.equal(await shown('asking'), false);
      // The user refuses the permission.
      await popup.eval(`void Object.assign(chrome.permissions, { request: async () => false })`);
      await press('#choose-ask');
      assert.match(await text('status'), /didn’t allow it/);
      assert.equal(await stored('askFirst'), false);
      await refresh();
      assert.equal(await shown('task-question'), false);
      assert.equal(await shown('asking'), true);
      assert.equal(await popup.eval(`document.getElementById('ask-first').checked`), false);
      // The user changes the setting and allows it.
      await press('#ask-first');
      await idle();
      assert.equal(await popup.eval(`document.getElementById('ask-first').checked`), true);
      assert.equal(await stored('askFirst'), true);
    });

    if (withMuse) await check('warns before a switch stops a task of Muse, and only then', async () => {
      const taskTab = await popup.eval(`chrome.tabs.create({ url: 'about:blank', active: false }).then(({ id }) => id)`);
      const taskGroup = await popup.eval(`chrome.tabs.group({ tabIds: [${taskTab}] })`);
      const group = (title) => popup.eval(`chrome.tabGroups.update(${taskGroup}, { title: ${JSON.stringify(title)} }).then(() => 1)`);
      const mark = '\u2060\uFE09\uFE0D\uFE00\uFE0A';
      const start = async (name) => {
        await refresh();
        const index = await popup.eval(`[...document.querySelectorAll('.account')].findIndex((button) => button.textContent === '${name}')`);
        await press(`li:nth-child(${index + 1}) .account`);
      };
      const enabled = () => popup.eval(`chrome.management.get('${museId}').then((muse) => muse.enabled)`);
      await choose('A');
      await group(`▶️ Muse${mark}`);

      await start('B');
      assert.equal(await shown('task-warning'), true);
      assert.equal(await shown('main'), false);
      assert.equal(await text('warning-title'), 'Muse is working in Chrome');
      assert.equal(await text('warning-text'), 'Switching to B stops its task. The task can’t be resumed.');
      assert.equal(await popup.eval('document.activeElement.id'), 'keep-task');
      assert.equal(await webUser(), 'A');
      await click('#keep-task');
      assert.equal(await shown('task-warning'), false);
      assert.equal(await text('status'), 'Nothing was changed.');
      assert.equal(await webUser(), 'A');
      assert.equal(await enabled(), true);

      await press('#add');
      assert.equal(await text('warning-text'), 'Adding another account stops its task. The task can’t be resumed.');
      await click('#keep-task');
      assert.equal(await webUser(), 'A');

      await start('B');
      await click('#stop-task');
      assert.equal(await webUser(), 'B');
      assert.equal(await museUser(), 'B');

      for (const [title, name] of [[`✅ Muse${mark}`, 'A'], ['▶️ Videos', 'B']]) {
        await group(title);
        await choose(name);
        assert.equal(await shown('task-warning'), false, title);
        assert.equal(await webUser(), name, title);
      }

      // Chrome doesn't tell.
      await refresh();
      await popup.eval(`void Object.assign(chrome.tabGroups, { query: async () => { throw new Error('no') } })`);
      const index = await popup.eval(`[...document.querySelectorAll('.account')].findIndex((button) => button.textContent === 'A')`);
      await press(`li:nth-child(${index + 1}) .account`);
      assert.equal(await text('warning-title'), 'Muse may be working in Chrome');
      await click('#keep-task');

      // “Always switch”
      await group(`⏸️ Muse${mark}`);
      await refresh();
      await press('#ask-first');
      await idle();
      assert.equal(await stored('askFirst'), false);
      await choose('A');
      assert.equal(await webUser(), 'A');
      await popup.eval(`chrome.tabs.remove(${taskTab})`);
    });

    await check('restores every cookie exactly as it was', async () => {
      assert.deepEqual(await jar(), jarA);
    });

    await check('gives A its own page data and keeps SessionShift data', async () => {
      assert.equal(await web.eval(`localStorage.getItem('draft')`), 'from A');
      assert.equal(await web.eval(`localStorage.getItem('__ext_p1_token')`), 'SessionShift data');
    });

    await check('a renewed login is kept for the next switch', async () => {
      await visit('/renew');
      await sleep(1800);
      await refresh();
      assert.equal(await text('status'), 'Signed in as A');
      await choose('B');
      assert.equal(await museUser(), 'B');
      await choose('A');
      assert.equal(await webUser(), 'A');
      assert.equal(await museUser(), 'A');
    });

    await check('an account that was signed out and in again is recognized', async () => {
      await visit('/logout');
      await sleep(1800);
      await visit('/login?user=A');
      await refresh();
      assert.equal(await text('status'), 'Signed in as A');
      await choose('B');
      assert.equal(await webUser(), 'B');
      await choose('A');
      assert.equal(await webUser(), 'A');
    });

    // Accounts saved by a version that did not know account IDs yet.
    const forgetIds = () => editAccounts('for (const account of accounts) delete account.viewerId;');

    await check('switches back and forth while every page load replaces the login', async () => {
      await forgetIds();
      website.renewOnLoad = true;
      for (const name of ['B', 'A', 'B', 'A']) {
        await choose(name);
        await sleep(600);
        assert.equal(await webUser(), name);
        assert.equal(await museUser(), name);
      }
      website.renewOnLoad = false;
      await sleep(1500);
    });

    await check('shows the progress of a switch', async () => {
      await refresh();
      await popup.eval(`[...document.querySelectorAll('.account')].find((button) => button.textContent === 'B').click()`);
      assert.equal(await popup.eval(`document.querySelector('.switching .usage')?.textContent`), 'Switching…');
      await until(async () => /^Switched to B/.test(await text('status')), 'the switch');
      assert.equal(await popup.eval(`document.querySelectorAll('.switching').length`), 0);
      assert.equal(await webUser(), 'B');
      await choose('A');
      assert.equal(await webUser(), 'A');
    });

    await check('adds an account without any cookie of one whose login has ended', async () => {
      await choose('B');
      await visit('/logout');
      await sleep(1800);
      assert.ok((await jar()).length > 0);
      signInCookies = null;
      await click('#add');
      await until(() => signInCookies !== null, 'the sign-in page');
      assert.equal(signInCookies, '');
      assert.deepEqual(await jar(), []);
      await visit('/login?user=B');
      await refresh();
      assert.equal(await text('status'), 'Signed in as B');
      await choose('A');
      assert.equal(await webUser(), 'A');
    });

    const endLogin = (name) => {
      for (const [value, user] of sessions) if (user === name) sessions.delete(value);
      website.removesEnded = true;
      Object.assign(visits, { signIn: 0, suggestions: 0 });
      signInCookies = null;
    };
    // Signs in to B on the page that is open, and goes back to A.
    const signInToB = async () => {
      website.removesEnded = false;
      await visit('/login?user=B');
      await refresh();
      assert.equal(await text('status'), 'Signed in as B');
      await choose('A');
      assert.equal(await webUser(), 'A');
    };

    await check('deletes the Meta login before a sign-in, and only then', async () => {
      await refresh();
      await signInToMeta();
      assert.equal(await shown('meta-note'), true);
      await press('#prevent');
      assert.equal(await shown('meta-question'), true);
      await press('#allow-meta');
      await idle();
      assert.equal(await popup.eval(`chrome.permissions.contains(${META})`), true);
      assert.equal(await shown('meta-note'), false);
      assert.equal(await webUser(), 'A');
      await choose('B');
      await choose('A');
      assert.deepEqual(await others(), WITH_META);
      await click('#add');
      assert.equal(await shown('meta-question'), false);
      assert.deepEqual(await others(), WITHOUT_META);
      await signInToB();
    });

    await check('opens a clean sign-in page for an account whose login has ended', async () => {
      await signInToMeta();
      endLogin('B');
      await choose('B');
      assert.match(await text('status'), /The saved login for B had ended/);
      await until(() => signInCookies !== null, 'the sign-in page');
      assert.equal(signInCookies, '');
      assert.deepEqual(visits, { signIn: 1, suggestions: 0 });
      assert.deepEqual(await others(), WITHOUT_META);
      await signInToB();
    });

    await check('asks for access when the login of an account has ended', async () => {
      const forget = () => popup.eval(`chrome.permissions.remove(${META}).then(() => ${openVault}).then((vault) => vault.set({ metaAsked: false }))`);
      await forget();
      await signInToMeta();
      endLogin('B');
      await choose('B');
      assert.equal(await shown('meta-question'), true);
      assert.deepEqual(await others(), WITH_META);
      await press('#allow-meta');
      await idle();
      assert.equal(await text('status'), 'Sign in to B on muse.ai.');
      assert.deepEqual(await others(), WITHOUT_META);
      assert.equal(visits.suggestions, 0);
      await signInToB();

      // Chrome's question has closed the popup, so nobody but the worker can go on.
      await forget();
      await signInToMeta();
      Object.assign(visits, { signIn: 0, suggestions: 0 });
      await popup.eval(`chrome.runtime.sendMessage({ type: 'metaAsked', signIn: true })`);
      await popup.call('Runtime.evaluate', { userGesture: true, expression: `void chrome.permissions.request(${META})` });
      await until(() => visits.signIn > 0, 'the sign-in page');
      assert.deepEqual(await others(), WITHOUT_META);
      await sleep(500);
      assert.deepEqual(visits, { signIn: 1, suggestions: 0 });
      await signInToB();
    });

    await check('the popup shows the version', async () => {
      assert.equal(await text('version'), `v${await popup.eval('chrome.runtime.getManifest().version')}`);
    });

    await check('switches on after a saved login had ended and the website signed in again', async () => {
      await forgetIds();
      for (const [value, user] of sessions) if (user === 'B') sessions.delete(value);
      website.signsInAgain = 'B';
      await choose('B');
      assert.match(await text('status'), /The saved login for B had ended/);
      await until(async () => (await webUser()) === 'B');
      await sleep(1500);
      website.signsInAgain = null;
      await refresh();
      assert.equal(await text('status'), 'Signed in as B');
      await choose('A');
      assert.equal(await webUser(), 'A');
      await choose('B');
      assert.equal(await webUser(), 'B');
      await choose('A');
    });

    await check('one click names a login that is not recognized', async () => {
      await forgetIds();
      await visit('/logout');
      await sleep(1800);
      await visit('/login?user=A');
      await refresh();
      assert.equal(await text('status'), 'This account isn’t saved yet');
      if (process.env.SCREENSHOT) {
        await popup.call('Emulation.setDeviceMetricsOverride', { width: 470, height: 440, deviceScaleFactor: 2, mobile: false });
        fs.writeFileSync(`${process.env.SCREENSHOT}-which.png`, Buffer.from((await popup.call('Page.captureScreenshot')).data, 'base64'));
        await popup.call('Emulation.clearDeviceMetricsOverride');
      }
      const names = await popup.eval(`[...document.querySelectorAll('#known-names button')].map((button) => button.textContent)`);
      assert.deepEqual(names, ['A', 'B']);
      await click('#known-names button');
      assert.equal(await text('status'), 'Signed in as A');
      await choose('B');
      await choose('A');
      assert.equal(await webUser(), 'A');
    });

    await check('names the saved accounts when muse.ai does not answer, and asks before saving an ended login', async () => {
      const names = () => popup.eval(`[...document.querySelectorAll('#known-names button')].map((button) => button.textContent)`);
      const sessionNow = async () => (await jar()).find(({ name }) => name === 'hatch_sess')?.value;
      website.isDown = true;
      await visit('/renew');
      await sleep(1800);
      await refresh();
      assert.equal(await text('status'), 'Couldn’t confirm your account');
      assert.match(await text('unconfirmed'), /^muse\.ai didn’t answer/);
      assert.deepEqual([await shown('known'), await names()], [true, ['A', 'B']]);
      website.isDown = false;
      await refresh();
      assert.equal(await text('status'), 'Signed in as A');
      assert.equal(await shown('known'), false);
      // muse.ai has ended the login, but leaves its cookie.
      const token = await sessionNow();
      sessions.delete(token);
      await popup.eval(`chrome.cookies.set({ url: 'https://muse.ai/', name: 'hatch_sess', value: 'ended', secure: true, httpOnly: true, sameSite: 'lax' }).then(() => 1)`);
      await sleep(500);
      await refresh();
      assert.match(await text('unconfirmed'), /^muse\.ai doesn’t tell/);
      await click('#known-names button');
      assert.match(await text('status'), /nobody signed in.*click again/);
      assert.equal((await stored('accounts')).find(({ name }) => name === 'A').cookies.find(({ name }) => name === 'hatch_sess').value, token);
      sessions.set(token, 'A');
      await popup.eval(`chrome.cookies.set({ url: 'https://muse.ai/', name: 'hatch_sess', value: '${token}', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: Date.now() / 1000 + 86400 }).then(() => 1)`);
      await refresh();
      assert.equal(await text('status'), 'Signed in as A');
    });

    await check('says how to go on before the current account is removed', async () => {
      const top = () => popup.eval(`document.querySelector('li.current .remove').getBoundingClientRect().top`);
      const before = await top();
      await popup.eval(`document.querySelector('li.current .remove').click()`);
      assert.match(await text('status'), /^Switch accounts first/);
      assert.equal(await top(), before, 'the button stays under the mouse');
      await refresh();
      assert.equal(await popup.eval(`document.querySelectorAll('.account').length`), 2);
    });

    await check('opens one sign-in page only, without account suggestions', async () => {
      const { targetId } = await call('Target.createTarget', { url: 'https://muse.ai/second', background: true });
      const tabs = () => popup.eval(`chrome.tabs.query({ url: 'https://muse.ai/*' }).then((tabs) => tabs.map(({ id, discarded }) => ({ id, discarded })))`);
      await until(async () => (await tabs()).length === 2);
      await sleep(500);
      const ids = (await tabs()).map(({ id }) => id).sort();
      Object.assign(visits, { signIn: 0, suggestions: 0 });
      await refresh();
      await click('#add');
      await sleep(500);
      assert.deepEqual(visits, { signIn: 1, suggestions: 0 });
      assert.deepEqual((await tabs()).map(({ id }) => id).sort(), ids);
      assert.equal((await tabs()).filter(({ discarded }) => discarded).length, 1);
      await choose('A');
      assert.equal(await webUser(), 'A');
      await call('Target.closeTarget', { targetId }).catch(() => {});
      await popup.eval(`chrome.tabs.query({ url: 'https://muse.ai/second' }).then((tabs) => Promise.all(tabs.map((tab) => chrome.tabs.remove(tab.id))))`);
    });

    const show = async (route) => {
      await web.call('Page.navigate', { url: `https://muse.ai${route}` });
      await sleep(300);
      await until(() => web.eval(`document.readyState === 'complete' && location.pathname === '${route}'`));
    };
    const route = () => web.eval('location.pathname');

    await check('page data follows a sign-in on the website itself', async () => {
      const draft = () => web.eval(`localStorage.getItem('draft')`);
      assert.equal(await draft(), 'from A');
      // Signed out in the browser only, so that the login of A stays valid.
      await popup.eval(`chrome.cookies.remove({ url: 'https://muse.ai/', name: 'hatch_sess' })`);
      await sleep(1800);
      await visit('/login?user=B');
      await sleep(500);
      assert.equal(await draft(), 'from A', 'the page is not disturbed during the sign-in');
      await show('/');
      await until(async () => (await draft()) === 'from B', 'the page data of B');
      await refresh();
      assert.equal(await text('status'), 'Signed in as B');
      await choose('A');
      assert.equal(await draft(), 'from A');
    });

    await check(withMuse ? 'the Muse side panel alone can be switched, without a muse.ai page' : 'switches without a muse.ai page', async () => {
      const cookieUser = async () => sessions.get((await jar()).find((item) => item.name === 'hatch_sess')?.value);
      const webUserBefore = cookieUser();
      await web.call('Page.navigate', { url: 'about:blank' });
      await until(() => web.eval(`location.href === 'about:blank'`));
      assert.equal(await popup.eval(`chrome.tabs.query({ url: '*://*.muse.ai/*' }).then((tabs) => tabs.length)`), 0);
      const newTabs = `chrome.storage.session.get({ created: 0 }).then(({ created }) => created)`;
      const watch = `chrome.tabs.onCreated.addListener(async () => chrome.storage.session.set({ created: (await chrome.storage.session.get({ created: 0 })).created + 1 }))`;
      for (const name of (await webUserBefore) === 'B' ? ['A', 'B', 'A', 'B'] : ['B', 'A', 'B']) {
        await refresh();
        await popup.eval(`chrome.storage.session.set({ created: 0 })`);
        await popup.eval(`(${watch}, 1)`);
        const row = await popup.eval(`[...document.querySelectorAll('.account')].findIndex((button) => button.textContent === '${name}')`);
        await click(`li:nth-child(${row + 1}) .account`);
        assert.equal(await popup.eval(newTabs), 0, 'no tab is opened for the switch');
        assert.match(await text('status'), new RegExp(`^Switched to ${name}\\.`));
        assert.equal(await cookieUser(), name);
        if (withMuse) assert.equal(await museUser(), name);
        // The panel shares the page data, so it can't wait for a page.
        assert.equal(await stored('pageStorageDue'), !withMuse && name !== 'A');
      }
      assert.equal(await popup.eval(`chrome.tabs.query({ url: '*://*.muse.ai/*' }).then((tabs) => tabs.length)`), 0, 'no page stays open');
      // A page that is opened later shows the same account and its own data.
      await show('/');
      assert.equal(await webUser(), 'B');
      await until(() => web.eval(`localStorage.getItem('draft') === 'from B'`), 'the page data of B');
      await choose('A');
      assert.equal(await web.eval(`localStorage.getItem('draft')`), 'from A');
    });

    if (withMuse) await check('five quick switches bring the real side panel along, once it is opened again', async () => {
      await show('/');
      const tabs = () => popup.eval(`chrome.tabs.query({}).then((all) => all.length)`);
      const before = await tabs();
      const names = (await webUser()) === 'A' ? ['B', 'A', 'B', 'A', 'B', 'A'] : ['A', 'B', 'A', 'B', 'A'];
      for (const name of names) {
        const panel = await openPanel();
        await choose(name);
        assert.match(await text('status'), /Press Alt\+Shift\+C to reopen Muse/);
        await until(async () => !(await panelTarget()), 'the side panel to close');
        assert.equal(await webUser(), name);
        assert.equal(await tabs(), before, 'no tab appears');
        assert.notEqual(panel, null);
      }
      await until(async () => (await (await openPanel())('window.account()')) === names.at(-1), 'the panel to show the account');
    });

    await check('leaves a page of the old account for the home page', async () => {
      await show('/library/artifacts/space-of-A');
      await choose('B');
      await until(async () => (await route()) === '/');
      assert.equal(await webUser(), 'B');
      await choose('A');
      assert.equal(await webUser(), 'A');
    });

    await check('a tab with its own SessionShift login stays on it', async () => {
      const tokenB = [...sessions].findLast(([, user]) => user === 'B')[0];
      const isolated = await open('https://muse.ai/isolated');
      const helper = await open(`chrome-extension://${extensionId(isolatorDir)}/page.html`);
      await helper.eval(`chrome.tabs.query({ url: 'https://muse.ai/isolated' }).then(([tab]) => window.isolate(tab.id, 'hatch_sess=${tokenB}'))`);
      const isolatedUser = () => isolated.eval(`fetch('/whoami').then((response) => response.json()).then(({ user }) => user)`);
      assert.equal(await isolatedUser(), 'B');
      assert.equal(await webUser(), 'A');
      await isolated.call('Page.reload');
      await sleep(500);
      await choose('B');
      await until(() => isolated.eval(`document.readyState === 'complete'`));
      assert.equal(await isolated.eval('location.pathname'), '/isolated');
      await choose('A');
      await until(() => isolated.eval(`document.readyState === 'complete'`));
      assert.equal(await webUser(), 'A');
      assert.equal(await isolatedUser(), 'B');
      await call('Target.closeTarget', { targetId: isolated.targetId });
    });

    await check('a failed switch puts the old account back', async () => {
      await show('/library/artifacts/space-of-A');
      const before = await jar();
      await editAccounts(`accounts.find((account) => account.name === 'B').cookies.push({ name: 'broken', value: 'x', domain: 'other.example', hostOnly: true, path: '/', secure: true, httpOnly: false, sameSite: 'lax' });`);
      await choose('B');
      assert.match(await text('error'), /Couldn’t switch. Your previous account was restored/);
      assert.equal(await route(), '/library/artifacts/space-of-A');
      await show('/');
      assert.deepEqual(await jar(), before);
      assert.equal(await webUser(), 'A');
      assert.equal(await museUser(), 'A');
      await editAccounts(`accounts.find((account) => account.name === 'B').cookies.pop();`);
    });

    await check('a switch cut off half way is undone on the next start', async () => {
      const before = await jar();
      const activeId = await stored('activeId');
      await popup.eval(`(async () => {
        const before = await chrome.cookies.getAll({ domain: 'muse.ai', partitionKey: {} });
        ${withMuse ? `await chrome.management.setEnabled('${extensionId(museDir)}', false);` : ''}
        for (const { name, partitionKey } of before) {
          await chrome.cookies.remove({ url: 'https://muse.ai/', name, ...(partitionKey && { partitionKey }) });
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
        await (await ${openVault}).set({ activeId: '${activeId}', pending: { before, restartMuse: ${withMuse}, done: false } });
      })()`);
      assert.deepEqual(await jar(), []);
      await popup.call('ServiceWorker.enable');
      await popup.call('ServiceWorker.stopAllWorkers');
      await refresh();
      assert.match(await text('error'), /was interrupted. Your previous account was restored/);
      assert.deepEqual(await jar(), before);
      assert.equal(await museUser(), 'A');
    });

    await check('signing out and in as someone else never overwrites a saved account', async () => {
      const tokenA = (await jar()).find((item) => item.name === 'hatch_sess').value;
      await visit('/logout');
      await sleep(1800);
      await visit('/login?user=C');
      await sleep(300);
      await refresh();
      assert.equal(await text('status'), 'This account isn’t saved yet');
      const savedA = (await stored('accounts')).find((account) => account.name === 'A');
      assert.equal(savedA.cookies.find((item) => item.name === 'hatch_sess').value, tokenA);
      await choose('B');
      assert.match(await text('error'), /isn’t saved yet/);
      assert.equal(await webUser(), 'C');
    });

    if (withMuse) await check('leaves Muse off when you turned it off yourself', async () => {
      await save('C');
      const enabled = () => popup.eval(`chrome.management.get('${extensionId(museDir)}').then((muse) => muse.enabled)`);
      await popup.eval(`chrome.management.setEnabled('${extensionId(museDir)}', false)`);
      await choose('B');
      assert.equal(await webUser(), 'B');
      assert.equal(await enabled(), false);
    });

    if (process.env.SCREENSHOT) {
      if (withMuse) await popup.eval(`chrome.management.setEnabled('${extensionId(museDir)}', true)`);
      for (const scheme of ['light', 'dark']) {
        await popup.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
        await popup.call('Emulation.setDeviceMetricsOverride', { width: 470, height: 420, deviceScaleFactor: 2, mobile: false });
        await refresh();
        const { data } = await popup.call('Page.captureScreenshot');
        fs.writeFileSync(`${process.env.SCREENSHOT}-${scheme}.png`, Buffer.from(data, 'base64'));
      }
    }

    await check('keeps the accounts after Chrome restarts and the extension is updated', async () => {
      // The website has ended A's login in an earlier check, so B and C are used.
      if ((await text('status')) === 'This account isn’t saved yet') await save('C');
      await choose('B');
      assert.equal(await webUser(), 'B');
      const before = await stored('accounts');
      await call('Browser.close').catch(() => {});
      await quit();
      const manifest = path.join(switcherDir, 'manifest.json');
      fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace(/"version": "[^"]*"/, '"version": "99.0"'));
      fs.rmSync(path.join(profile, 'DevToolsActivePort'), { force: true });
      browser = launch();
      const again = await connect(profile);
      const page = await again.open('https://muse.ai/');
      const panel = await again.open(popupUrl);
      const read = (expression) => panel.eval(expression);
      const names = `${openVault}.then((vault) => vault.get({ accounts: [] })).then(({ accounts }) => accounts)`;
      const after = await read(names);
      assert.equal(await read('chrome.runtime.getManifest().version'), '99.0');
      assert.equal(await read(allSealed), true);
      assert.deepEqual(after.map(({ name, viewerId }) => [name, viewerId]), before.map(({ name, viewerId }) => [name, viewerId]));
      for (const name of ['C', 'B']) {
        const { id } = after.find((account) => account.name === name);
        assert.deepEqual(await read(`chrome.runtime.sendMessage({ type: 'switch', id: '${id}' })`), { ok: true });
        await sleep(800);
        assert.equal(await page.eval(`fetch('/whoami').then((response) => response.json()).then(({ user }) => user)`), name);
      }
    });
  } finally {
    await quit();
    server.closeAllConnections();
    server.close();
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exitCode = failed ? 1 : 0;
}

await main();
