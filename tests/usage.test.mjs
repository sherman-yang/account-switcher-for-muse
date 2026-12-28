// The usage of an account: reading it, keeping it and showing it. Run: node --test tests/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSwitcher } from '../extension/switcher.js';
import { describeUsage, soonestResetFirst } from '../extension/usage-text.js';

const { readUsageAnswer, requestUsage } = globalThis.museUsage;
const HOUR = 60 * 60 * 1000;
const ACTION = '40c985ea28ddf1a46e03882544f090568fddef8571';
const NEW_ACTION = `40${'ab'.repeat(20)}`;
const soon = () => Math.floor((Date.now() + 100 * HOUR) / 1000);

// ---- a website with accounts A and B, and Chrome signed in to one of them ----

const login = (user, version = '') => [
  { name: 'hatch_sess', value: `session-${user}${version}`, domain: 'muse.ai', hostOnly: true, path: '/', secure: true, httpOnly: true, sameSite: 'lax' },
];

async function setUp({ consent = 2 } = {}) {
  const world = {
    jar: login('A'),
    store: { consent },
    badge: '',
    hidden: [],
    requests: [], // the ID of the function in each request for the usage
    scripts: 0,
    action: ACTION,
    used: { A: 28, B: 82 },
    answer: null, // replaces the answer of the website
    beforeAnswer: async () => {},
    home: async () => {},
  };
  const user = () => /^session-([A-Z])/.exec(world.jar[0]?.value ?? '')?.[1];
  const chrome = {
    runtime: { id: 'self' },
    cookies: {
      getAll: async () => structuredClone(world.jar),
      remove: async () => void (world.jar = []),
      set: async ({ url, ...rest }) => void (world.jar = [{ ...rest, domain: 'muse.ai', hostOnly: true }]),
    },
    management: { get: async () => Promise.reject(new Error('not installed')) },
    tabs: { query: async () => [], create: async () => {}, reload: async () => {}, update: async () => {} },
    windows: { update: async () => {} },
    action: { setBadgeText: async ({ text }) => void (world.badge = text), setBadgeBackgroundColor: async () => {} },
    offscreen: {
      createDocument: async ({ reasons }) => {
        world.hidden.push(...reasons);
        const listeners = [];
        switcher.onConnect({
          name: 'hidden-page',
          sender: { id: 'self', origin: 'https://muse.ai' },
          onMessage: { addListener: (listener) => listeners.push(listener) },
          postMessage: async ({ run, args }) => {
            assert.equal(run, 'requestUsage');
            const asked = user();
            world.requests.push(args[1]);
            await world.beforeAnswer();
            const usage = { percentUsed: world.used[asked], resetsAt: soon() * 1000 };
            const result = world.answer ?? (args[1] === world.action ? { usage } : { outdated: true });
            for (const listener of listeners) listener({ result: result === 'none' ? undefined : result });
          },
        });
      },
      closeDocument: async () => void world.hidden.push('close'),
    },
  };
  const area = {
    get: async (defaults) => structuredClone({ ...defaults, ...world.store }),
    set: async (changes) => void Object.assign(world.store, structuredClone(changes)),
    sealAll: async () => {},
  };
  const fetchPage = async (url, { signal } = {}) => {
    if (world.offline) throw new Error('offline');
    if (url !== 'https://muse.ai/') {
      signal?.throwIfAborted();
      world.scripts += 1;
      const code = url.endsWith('usage.js') && world.action
        ? `let a=(0,b.createServerReference)("${world.action}",b.callServer,void 0,b.findSourceMapURL,"fetchSubscriptionAction")`
        : `(0,b.createServerReference)("${'1'.repeat(42)}",b.callServer,void 0,b.findSourceMapURL,"other")`;
      return { ok: !world.brokenScripts, status: world.brokenScripts ? 503 : 200, text: async () => code };
    }
    await world.home();
    const data = user() && !world.ended ? `{\\"viewerId\\":\\"${user().charCodeAt(0)}\\"}` : '';
    return { ok: true, text: async () => `<script src="/_next/static/chunks/other.js"></script><script src="/_next/static/chunks/usage.js"></script>${data}` };
  };
  const switcher = createSwitcher(chrome, { vault: area, settleMs: 0, signOutMs: 0, pageTimeoutMs: 40, fetchPage });
  const send = (type, details) => switcher.handle({ type, ...details });
  const account = (name) => world.store.accounts.find((candidate) => candidate.name === name);
  if (consent === 2) {
    await send('save', { name: 'A' });
    await send('addAnother');
    world.jar = login('B');
    await send('save', { name: 'B' });
    world.hidden.length = 0;
  }
  return { world, switcher, send, account };
}

test('reads the usage of the current account and keeps it', async () => {
  const { world, send, account } = await setUp();
  const { ok, id, usage } = await send('usage');
  assert.equal(ok, true);
  assert.equal(id, account('B').id);
  assert.equal(usage.percentUsed, 82);
  assert.deepEqual(account('B').usage, usage);
  assert.equal(account('A').usage, undefined);
  assert.deepEqual(world.hidden, ['close', 'IFRAME_SCRIPTING', 'close']);
  const { accounts } = await send('state');
  assert.deepEqual(accounts.map(({ name, usage: value }) => [name, value?.percentUsed ?? null]), [['A', null], ['B', 82]]);
});

test('every account keeps its own usage after a switch', async () => {
  const { send, account } = await setUp();
  await send('usage');
  await send('switch', { id: account('A').id });
  assert.equal((await send('usage')).usage.percentUsed, 28);
  assert.equal(account('A').usage.percentUsed, 28);
  assert.equal(account('B').usage.percentUsed, 82);
});

test('asks at most once a minute, and again when the limit was reset', async () => {
  const { world, send, account } = await setUp();
  await send('usage');
  await send('usage');
  assert.equal(world.requests.length, 1);
  account('B').usage.resetsAt = Date.now() - 1;
  await send('usage');
  assert.equal(world.requests.length, 2);
  account('B').usage.checkedAt = Date.now() - 61_000;
  await send('usage');
  assert.equal(world.requests.length, 3);
});

test('reads the code of the website only once, and again after it has changed', async () => {
  const { world, send, account } = await setUp();
  const again = async () => {
    delete account('B').usage;
    return send('usage');
  };
  await again();
  const first = world.scripts;
  await again();
  assert.equal(world.scripts, first);
  world.action = NEW_ACTION;
  assert.equal((await again()).usage.percentUsed, 82);
  assert.deepEqual(world.requests, [ACTION, ACTION, ACTION, NEW_ACTION]);
  assert.equal(world.store.usageAction.id, NEW_ACTION);
});

test('waits an hour when the website no longer has the function', async () => {
  const { world, send } = await setUp();
  world.action = null;
  assert.equal((await send('usage')).failed, true);
  const { scripts } = world;
  assert.equal((await send('usage')).failed, true);
  assert.equal(world.scripts, scripts);
  assert.equal(world.badge, '');
  world.store.usageAction.at -= HOUR;
  world.action = ACTION;
  assert.equal((await send('usage')).usage.percentUsed, 82);
});

test('an account whose login has ended does not stop the readings of the others', async () => {
  const { world, send } = await setUp();
  // The sign-in page names no account and doesn't have the function.
  Object.assign(world, { ended: true, action: null });
  assert.equal((await send('usage')).failed, true);
  assert.equal(world.store.usageAction ?? null, null);
  Object.assign(world, { ended: false, action: ACTION });
  assert.equal((await send('usage')).usage.percentUsed, 82);
});

test('a reading that was ended early never opens the hidden page', async () => {
  const { world, send } = await setUp();
  await send('usage');
  // End it at every point on the way.
  for (let steps = 0; steps < 80; steps += 1) {
    delete world.store.accounts.at(-1).usage;
    world.hidden.length = 0;
    world.requests.length = 0;
    const reading = send('usage');
    for (let step = 0; step < steps; step += 1) await null;
    const opened = world.hidden.includes('IFRAME_SCRIPTING');
    const next = send('state');
    await Promise.all([reading, next]);
    if (!opened) assert.equal(world.hidden.includes('IFRAME_SCRIPTING'), false, `ended after ${steps} steps`);
  }
});

test('sorting does not hide why a switch failed', async () => {
  const { world, send, account } = await setUp();
  const failed = await send('switch', { id: 'gone' });
  assert.equal(failed.ok, false);
  await send('reorder', { ids: [account('B').id, account('A').id] });
  await send('sortByReset', { on: false });
  assert.equal((await send('state')).lastError, failed.error);
  assert.equal(world.badge, '!');
  await send('switch', { id: account('A').id });
  assert.equal((await send('state')).lastError, null);
});

test('tries again at once after a failure of the network', async () => {
  const { world, send } = await setUp();
  world.brokenScripts = true;
  assert.equal((await send('usage')).failed, true);
  world.brokenScripts = false;
  assert.equal((await send('usage')).usage.percentUsed, 82);
});

test('keeps the last numbers with their time when a reading fails', async () => {
  const { world, send, account } = await setUp();
  await send('usage');
  account('B').usage.checkedAt -= 5 * HOUR;
  const before = structuredClone(account('B').usage);
  for (const answer of ['none', { usage: null }]) {
    world.answer = answer;
    const result = await send('usage');
    assert.equal(result.failed, true);
    assert.deepEqual(result.usage, before);
    assert.deepEqual(account('B').usage, before);
  }
  assert.equal(world.badge, '');
  assert.equal(world.store.lastError, null);
});

test('discards an answer when another account signed in meanwhile', async () => {
  const { world, send, account } = await setUp();
  world.beforeAnswer = async () => void (world.jar = login('A'));
  assert.deepEqual(await send('usage'), { ok: true });
  assert.equal(account('A').usage, undefined);
  assert.equal(account('B').usage, undefined);
});

test('keeps an answer, and the login, when the login was renewed meanwhile', async () => {
  const { world, send, account } = await setUp();
  world.beforeAnswer = async () => void (world.jar = login('B', '2'));
  assert.equal((await send('usage')).usage.percentUsed, 82);
  assert.equal(account('B').usage.percentUsed, 82);
  assert.equal(account('B').cookies[0].value, 'session-B2');
});

test('a switch goes first: it ends a reading that has not asked yet', async () => {
  const { world, send, account } = await setUp();
  let release;
  world.home = () => new Promise((resolve) => (release = resolve));
  const reading = send('usage');
  await new Promise((resolve) => setTimeout(resolve, 5));
  const switching = send('switch', { id: account('A').id });
  world.home = async () => {};
  release();
  assert.equal((await reading).failed, undefined);
  assert.deepEqual(await switching, { ok: true });
  assert.deepEqual(world.requests, []);
  assert.equal(world.jar[0].value, 'session-A');
});

test('a switch waits for an answer that is on its way, which can hold a renewed login', async () => {
  const { world, send, account } = await setUp();
  world.beforeAnswer = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    world.jar = login('B', '2');
  };
  const reading = send('usage');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(await send('switch', { id: account('A').id }), { ok: true });
  assert.equal((await reading).usage.percentUsed, 82);
  assert.equal(account('B').cookies[0].value, 'session-B2');
});

test('a hidden page that never loads does not stop anything', async () => {
  const { world, switcher, send, account } = await setUp();
  switcher.onConnect = () => {};
  assert.equal((await send('usage')).failed, true);
  assert.equal(world.hidden.at(-1), 'close');
  assert.deepEqual(await send('switch', { id: account('A').id }), { ok: true });
});

test('asks nothing without a saved account that is signed in', async () => {
  const { world, send } = await setUp();
  world.jar = [];
  assert.deepEqual(await send('usage'), { ok: true });
  world.jar = login('C');
  assert.deepEqual(await send('usage'), { ok: true });
  assert.deepEqual(world.requests, []);
});

test('asks to agree again after an update, and keeps the accounts', async () => {
  const { world, switcher, send, account } = await setUp();
  world.store.consent = 1;
  const { needsConsent, isUpdate } = await send('state');
  assert.deepEqual([needsConsent, isUpdate], [true, true]);
  assert.equal((await send('usage')).ok, false);
  assert.deepEqual(world.requests, []);
  assert.equal(world.badge, '');
  // The older notice covers the logins, so a renewed one is still saved.
  world.jar = login('B', '2');
  await switcher.onCookieChanged({ cookie: world.jar[0], removed: false, cause: 'explicit' });
  assert.equal(account('B').cookies[0].value, 'session-B2');
  await send('agree');
  assert.equal((await send('usage')).usage.percentUsed, 82);
});

test('a name that is given to another account does not keep the old usage', async () => {
  const { world, send, account } = await setUp();
  await send('usage');
  world.jar = login('C');
  await send('save', { name: 'B', overwrite: true });
  assert.equal(account('B').usage, undefined);
});

// ---- the answer of the website ----

const answer = (usage) => `0:{"a":"$@1","f":"","b":"x"}\n1:${JSON.stringify({ success: true, subscription: { usage } })}\n`;

test('understands the answer of the website, and nothing that it is not sure of', () => {
  const resetsAt = soon();
  const metered = { state: 'METERED', percentUsed: 28, resetsAt, quotaStatus: 'SUFFICIENT' };
  assert.deepEqual(readUsageAnswer(answer(metered)), { percentUsed: 28, resetsAt: resetsAt * 1000 });
  assert.deepEqual(readUsageAnswer(answer({ state: 'UNLIMITED' })), { unlimited: true });
  for (const change of [
    { state: 'UNKNOWN' },
    { percentUsed: null },
    { percentUsed: '28' },
    { percentUsed: -1 },
    { resetsAt: null },
    { resetsAt: resetsAt * 1000 },
  ]) {
    assert.equal(readUsageAnswer(answer({ ...metered, ...change })), null, JSON.stringify(change));
  }
  for (const text of ['', '<!doctype html>', '1:null', '1:{"success":false}']) assert.equal(readUsageAnswer(text), null);
});

test('the request goes to the page itself and names the function', async (t) => {
  const calls = [];
  let response = new Response(answer({ state: 'METERED', percentUsed: 5, resetsAt: soon() }));
  t.mock.method(globalThis, 'fetch', async (...args) => {
    calls.push(args);
    if (response instanceof Error) throw response;
    return response;
  });
  globalThis.location = { origin: 'https://muse.ai' };
  t.after(() => delete globalThis.location);
  const ask = () => requestUsage('https://muse.ai', ACTION, 1000);
  assert.equal((await ask()).usage.percentUsed, 5);
  assert.equal(calls[0][0], '/');
  assert.equal(calls[0][1].headers['Next-Action'], ACTION);
  response = new Response('', { status: 409, headers: { 'x-nextjs-action-not-found': '1' } });
  assert.deepEqual(await ask(), { outdated: true });
  response = new Response('', { status: 500 });
  assert.deepEqual(await ask(), { usage: null });
  response = new Error('offline');
  assert.equal(await ask(), undefined);
  globalThis.location = { origin: 'https://other.example' };
  const { length } = calls;
  assert.equal(await ask(), undefined);
  assert.equal(calls.length, length);
});

// ---- the texts ----

const now = new Date(2026, 11, 27, 21, 20).getTime();
const usage = (percentUsed, resetsIn, checkedAgo) => ({ percentUsed, resetsAt: now + resetsIn, checkedAt: now - checkedAgo });

test('shows percentage, time to the reset and time of the reading', () => {
  const text = (...args) => describeUsage(usage(...args), { now }).text;
  assert.equal(text(28, 137.49 * HOUR, 5000), '72% left, 137.4 h, now');
  assert.equal(text(82, 62.5 * HOUR, 3.9 * HOUR), '18% left, 62.5 h, 3 h ago');
  assert.equal(text(100, 40.9 * 60_000, 26 * HOUR), '0% left, 40 min, 26 h ago');
  assert.equal(text(0, HOUR, 12 * 60_000), '100% left, 1.0 h, 12 min ago');
  assert.equal(text(120, 20_000, 0), '0% left, 1 min, now');
  assert.equal(text(27.5, HOUR, 0), '72% left, 1.0 h, now');
});

test('never shows a percentage after the reset or without a reading', () => {
  const passed = describeUsage(usage(82, -HOUR, 30 * HOUR), { now });
  assert.equal(passed.text, 'reset, 30 h ago');
  assert.equal(passed.left, null);
  assert.match(passed.details.join('\n'), /Switch to this account/);
  for (const [status, text] of [[null, 'not checked'], ['checking', 'checking…'], ['failed', 'unavailable']]) {
    const result = describeUsage(undefined, { status, now });
    assert.equal(result.text, text);
    assert.equal(result.left, null);
  }
  assert.equal(describeUsage({ unlimited: true, checkedAt: now - HOUR }, { now }).text, 'unlimited, 1 h ago');
});

test('sorts by the soonest reset, and puts accounts without one last', () => {
  const account = (name, value) => ({ name, usage: value });
  const accounts = [
    account('not checked', null),
    account('late', usage(0, 100 * HOUR, 0)),
    account('unlimited', { unlimited: true, checkedAt: now }),
    account('soon', usage(100, HOUR, 50 * HOUR)),
    account('passed', usage(10, -HOUR, 50 * HOUR)),
    account('middle', usage(50, 9 * HOUR, 0)),
  ];
  const before = [...accounts];
  const names = soonestResetFirst(accounts, now).map(({ name }) => name);
  assert.deepEqual(names, ['soon', 'middle', 'late', 'not checked', 'unlimited', 'passed']);
  assert.deepEqual(accounts, before);
});

test('sorting by the reset is on until it is turned off, and keeps the own order', async () => {
  const { world, send, account } = await setUp();
  assert.equal((await send('state')).sortByReset, true);
  const ids = [account('B').id, account('A').id];
  await send('reorder', { ids });
  await send('sortByReset', { on: false });
  const state = await send('state');
  assert.equal(state.sortByReset, false);
  assert.deepEqual(state.accounts.map(({ id }) => id), ids);
  await send('sortByReset', { on: true });
  assert.deepEqual(world.store.accounts.map(({ id }) => id), ids);
  assert.equal((await send('state')).sortByReset, true);
});

test('the bar changes color below 20%', () => {
  assert.equal(describeUsage(usage(80, HOUR, 0), { now }).low, false);
  assert.equal(describeUsage(usage(81, HOUR, 0), { now }).low, true);
});

test('the details hold the exact numbers and times', () => {
  const { details } = describeUsage(usage(82, 62.5 * HOUR, 3 * HOUR), { now, status: 'failed' });
  assert.deepEqual(details, [
    'Usage limit: 18% left, 82% used',
    'Resets in 62.5 h (Wed, Dec 30, 11:50 AM)',
    'Checked 3 h ago (Sun, Dec 27, 6:20 PM)',
    'Couldn’t be updated just now.',
  ]);
});
