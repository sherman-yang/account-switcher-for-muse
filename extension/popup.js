import { META_ACCESS } from './meta-login.js';
import { museIsWorking, TAB_GROUPS } from './muse-tasks.js';
import { describeUsage, soonestResetFirst } from './usage-text.js';

const $ = (id) => document.getElementById(id);

const MUSE_NOTES = {
  disabled: 'The Muse extension is off, so only muse.ai will switch.',
  missing: 'The Muse extension isn’t installed, so only muse.ai will switch.',
};

const NO_ANSWER = { ok: false, error: 'The extension didn’t answer. Close this window and open it again.' };

const AVATAR_COLORS = [
  ['#f4c8ab', '#6b3418'],
  ['#f0d59a', '#5c430f'],
  ['#efc3bd', '#6e2c2a'],
  ['#d3dcbb', '#3d4b25'],
  ['#e3c9c6', '#5b3438'],
];

// Skips a leading “muse-”, which many account names would share.
const initialOf = (name) => [...(name.replace(/^muse[\s_-]+/i, '') || name)][0].toUpperCase();

// The same name always gets the same colors.
function avatarColors(name) {
  let sum = 0;
  for (const letter of name) sum += letter.codePointAt(0);
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
}

// The worker always answers, unless it was stopped.
const send = (type, details = {}) =>
  chrome.runtime.sendMessage({ type, ...details }).then(
    (answer) => answer ?? NO_ANSWER,
    () => NO_ANSWER,
  );

// How far the bar of a switch fills in each step, how long it takes to get there, and
// the text.
const STEPS = {
  checking: { fill: 20, ms: 500, text: 'Switching…' },
  swapping: { fill: 75, ms: 700, text: 'Switching…' },
  showing: { fill: 95, ms: 1200, text: 'Almost done…' },
};
let switching = null; // the row or button that shows the progress, and its text

function showStep(step) {
  if (!switching || !Object.hasOwn(STEPS, step)) return;
  const { fill, ms, text } = STEPS[step];
  const { element, label } = switching;
  element.style.setProperty('--fill', `${fill}%`);
  element.style.setProperty('--fill-time', `${ms}ms`);
  if (label) label.textContent = text;
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === chrome.runtime.id && message.type === 'step') showStep(message.step);
});

function setBusy(busy) {
  for (const element of document.querySelectorAll('button, input')) element.disabled = busy;
}

const UNCONFIRMED = {
  unanswered: 'muse.ai didn’t answer, so your account couldn’t be confirmed. Open this window again, or choose it yourself.',
  unnamed: 'muse.ai doesn’t tell which account this is. If its page shows that you’re signed in, choose the account yourself.',
};

const ENDED = 'muse.ai shows nobody signed in. Sign in there first, or click again to save anyway.';

function statusText({ activeId, signedIn, unconfirmed, accounts }) {
  if (activeId) return `Signed in as ${accounts.find((account) => account.id === activeId).name}`;
  if (unconfirmed && accounts.length > 0) return 'Couldn’t confirm your account';
  if (signedIn) return 'This account isn’t saved yet';
  return 'Not signed in to muse.ai';
}

const DRAG_START_PX = 6;

async function saveOrder() {
  const ids = [...$('accounts').children].map((row) => row.dataset.id);
  await send('reorder', { ids });
  await render();
}

// Lets the mouse drag a row to another place. A press that doesn't move stays a click.
function startDrag(row, press) {
  const list = $('accounts');
  const grabbedAt = press.clientY - row.getBoundingClientRect().top;
  const middle = (element) => element.offsetTop + element.offsetHeight / 2 - scrollY;
  const stop = new AbortController();
  const listen = (type, handler) => list.addEventListener(type, handler, { signal: stop.signal });
  let dragging = false;

  const move = ({ clientY, pointerId }) => {
    if (!dragging) {
      if (Math.abs(clientY - press.clientY) < DRAG_START_PX) return;
      dragging = true;
      // Captured by the list, because a row loses the pointer when it is moved.
      list.setPointerCapture(pointerId);
      row.classList.add('dragging');
    }
    while (row.previousElementSibling && clientY < middle(row.previousElementSibling)) {
      row.previousElementSibling.before(row);
    }
    while (row.nextElementSibling && clientY > middle(row.nextElementSibling)) {
      row.nextElementSibling.after(row);
    }
    row.style.transform = '';
    row.style.transform = `translateY(${clientY - grabbedAt - row.getBoundingClientRect().top}px)`;
  };
  const end = (save) => {
    stop.abort();
    if (!dragging) return;
    row.classList.remove('dragging');
    row.style.transform = '';
    if (save) saveOrder();
    else render();
  };
  listen('pointermove', move);
  listen('pointerup', () => end(true));
  listen('pointercancel', () => end(false));
}

const USAGE_REFRESH_MS = 30 * 1000;
let shown = { accounts: [], activeId: null, sortByReset: true, asksFirst: false, clearsMeta: false };
let usageStatus = null; // of the current account: 'checking', 'failed' or null
let lastReading = 0;

// Writes the bar, the short text and the details of one row.
function showUsage(row, account, isCurrent) {
  const { left, low, text, details } = describeUsage(account.usage, { status: isCurrent ? usageStatus : null, isCurrent });
  row.querySelector('.bar').classList.toggle('low', low);
  row.querySelector('.bar i').style.width = `${left ?? 0}%`;
  row.querySelector('.usage').textContent = text;
  row.title = [account.name, ...details].join('\n');
  row.querySelector('.account').setAttribute('aria-description', details.join(' '));
}

function showAllUsage() {
  for (const account of shown.accounts) {
    const row = document.querySelector(`#accounts [data-id="${account.id}"]`);
    if (row && row !== switching?.element) showUsage(row, account, account.id === shown.activeId);
  }
}

const inOrder = () => (shown.sortByReset ? soonestResetFirst(shown.accounts) : shown.accounts);

// Sorts the rows again after a reading. They stay where they are when the order is right.
function sortRows() {
  const list = $('accounts');
  const rows = [...list.children];
  const sorted = inOrder().map(({ id }) => rows.find((row) => row.dataset.id === id));
  if (sorted.every((row, i) => row === rows[i])) return;
  const focused = document.activeElement;
  list.append(...sorted);
  if (list.contains(focused)) focused.focus();
}

// Brings the usage of the current account up to date, while the popup stays usable.
async function readUsage() {
  if (!shown.activeId) return;
  const reading = ++lastReading;
  usageStatus = 'checking';
  showAllUsage();
  const { ok, id, usage, failed } = await send('usage');
  if (reading !== lastReading) return;
  usageStatus = !ok || failed || !id ? 'failed' : null;
  const account = shown.accounts.find((candidate) => candidate.id === id);
  if (account && usage) account.usage = usage;
  showAllUsage();
  sortRows();
}

function accountRow(account, isCurrent) {
  const row = document.createElement('li');
  row.dataset.id = account.id;
  row.addEventListener('pointerdown', (event) => {
    if (shown.sortByReset) return;
    if (event.button === 0 && event.pointerType === 'mouse' && !event.target.closest('.remove')) startDrag(row, event);
  });
  // The same with the keyboard.
  row.addEventListener('keydown', async (event) => {
    const up = event.key === 'ArrowUp';
    const neighbor = up ? row.previousElementSibling : row.nextElementSibling;
    if (shown.sortByReset || !event.altKey || !(up || event.key === 'ArrowDown') || !neighbor) return;
    event.preventDefault();
    if (up) neighbor.before(row);
    else neighbor.after(row);
    await saveOrder();
    document.querySelector(`[data-id="${account.id}"] .account`).focus();
  });
  if (isCurrent) row.className = 'current';

  const choose = document.createElement('button');
  choose.type = 'button';
  choose.className = 'account';
  choose.textContent = account.name;
  choose.dataset.initial = initialOf(account.name);
  const [background, text] = avatarColors(account.name);
  choose.style.setProperty('--avatar', background);
  choose.style.setProperty('--avatar-text', text);
  choose.disabled = isCurrent;
  if (isCurrent) choose.setAttribute('aria-current', 'true');
  choose.addEventListener('click', async () => {
    if (!(await mayStopTask(`Switching to ${account.name}`, 'Switch anyway'))) return;
    const { askForMeta } = await run(`Switching to ${account.name}…`, 'switch', { id: account.id }, ({ muse }, { ended }) => {
      if (ended) return `The saved login for ${account.name} had ended. If muse.ai asks, sign in to it again.`;
      return muse === 'enabled'
        ? `Switched to ${account.name}. Press Alt+Shift+C to reopen Muse.`
        : `Switched to ${account.name}.`;
    }, row);
    if (!askForMeta) return;
    const allowed = await askAboutMeta({ signIn: true });
    openSignIn(allowed, `Sign in to ${account.name} on muse.ai.`);
  });

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'remove';
  remove.append($('trash').content.cloneNode(true));
  remove.title = 'Remove';
  remove.setAttribute('aria-label', `Remove ${account.name}`);
  remove.addEventListener('click', () => {
    if (remove.classList.contains('confirm')) {
      run('Removing…', 'remove', { id: account.id });
    } else {
      remove.classList.add('confirm');
      remove.textContent = 'Remove?';
      remove.setAttribute('aria-label', `Confirm removing ${account.name}`);
      // One line, so that the button stays under the mouse.
      if (isCurrent && shown.accounts.length > 1) {
        $('status').textContent = 'Switch accounts first, or you’ll have to save it again.';
      }
    }
  });

  const bar = document.createElement('span');
  bar.className = 'bar';
  bar.append(document.createElement('i'));
  const usage = document.createElement('span');
  usage.className = 'usage';
  row.append(choose, bar, usage, remove);
  showUsage(row, account, isCurrent);
  return row;
}

// Asks the user first if a task of Muse would be stopped. Resolves to whether to go on.
async function mayStopTask(action, goOn) {
  if (!shown.asksFirst) return true;
  setBusy(true);
  // If Chrome doesn't tell, the user is asked too.
  const working = await museIsWorking(chrome).catch((error) => {
    console.error('[account-switcher] could not look for a task of Muse', error);
    return null;
  });
  setBusy(false);
  if (working === false) return true;
  $('warning-title').textContent = working ? 'Muse is working in Chrome' : 'Muse may be working in Chrome';
  $('warning-text').textContent = working
    ? `${action} stops its task. The task can’t be resumed.`
    : `${action} would stop its task. The task couldn’t be resumed.`;
  $('stop-task').textContent = goOn;
  $('main').hidden = true;
  $('task-warning').hidden = false;
  $('keep-task').focus();
  const stop = await new Promise((resolve) => {
    $('keep-task').onclick = () => resolve(false);
    $('stop-task').onclick = () => resolve(true);
  });
  $('task-warning').hidden = true;
  $('main').hidden = false;
  if (!stop) await render(() => 'Nothing was changed.');
  return stop;
}

// Asks for access to the cookies of meta.com, see meta-login.js. Resolves to whether it
// is allowed now. `signIn` tells whether a sign-in follows.
async function askAboutMeta({ signIn }) {
  $('main').hidden = true;
  $('meta-question').hidden = false;
  $('allow-meta').focus();
  const allowed = await new Promise((resolve) => {
    $('skip-meta').onclick = async () => {
      setBusy(true);
      await send('metaAsked');
      resolve(false);
    };
    $('allow-meta').onclick = async () => {
      setBusy(true);
      // Saved before Chrome asks, because its window can close this popup. The worker
      // then opens the sign-in page.
      const saving = send('metaAsked', { signIn });
      const answer = await chrome.permissions.request(META_ACCESS).catch(() => false);
      await saving;
      resolve(answer);
    };
  });
  setBusy(false);
  $('meta-question').hidden = true;
  $('main').hidden = false;
  return allowed;
}

const openSignIn = (afterAsking, text = 'Sign in on muse.ai, then come back here to save it.') =>
  run('Opening the sign-in page…', 'addAnother', { afterAsking }, ({ lastError }) => (lastError ? null : text), $('add'));

// Saved before Chrome asks for the permission, because its window can close this popup.
// Without the permission, the choice counts as “Always switch”.
async function askFirst() {
  const saving = send('askFirst', { on: true });
  const allowed = await chrome.permissions.request(TAB_GROUPS).catch(() => false);
  await saving;
  if (allowed) return render();
  await send('askFirst', { on: false });
  return render(() => 'Chrome didn’t allow it, so a switch won’t ask first.');
}

async function alwaysSwitch() {
  await send('askFirst', { on: false });
  await chrome.permissions.remove(TAB_GROUPS).catch(() => {});
  await render();
}

// One click for an account that is in the list but can't be recognized yet.
function knownName({ name }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = name;
  button.addEventListener('click', () => save(name, true));
  return button;
}

let saveAnyway = null; // the name to save under although muse.ai shows nobody signed in

async function save(name, overwrite) {
  const anyway = saveAnyway === name;
  const result = await run('Saving…', 'save', { name, overwrite, anyway }, (state, { confirmEnded }) =>
    confirmEnded ? ENDED : statusText(state),
  );
  saveAnyway = result.confirmEnded || (anyway && result.confirmOverwrite) ? name : null;
  return result;
}

async function render(message, failure) {
  const isAllowed = (permission) => chrome.permissions.contains(permission).catch(() => false);
  const [state, seesTabGroups, clearsMeta] = await Promise.all([send('state'), isAllowed(TAB_GROUPS), isAllowed(META_ACCESS)]);
  setBusy(false);
  // Also shown when loading fails, so that a problem can be reported.
  $('feedback').hidden = Boolean(state.needsConsent);
  if (!state.ok) {
    $('status').textContent = 'Couldn’t load';
    $('error').textContent = state.error;
    $('error').hidden = false;
    return;
  }
  const error = state.lastError ?? failure;
  $('error').textContent = error ?? '';
  $('error').hidden = !error;
  $('consent').hidden = !state.needsConsent;
  if (state.needsConsent) {
    $('consent-new').hidden = state.isUpdate;
    $('consent-update').hidden = !state.isUpdate;
    $('status').textContent = 'One click between your accounts';
    return;
  }
  $('status').textContent = message?.(state) ?? statusText(state);
  lastReading += 1; // an answer that is still on its way is for the rows before
  usageStatus = null;
  const withMuse = state.muse === 'enabled';
  shown = { ...state, asksFirst: withMuse && state.askFirst === true && seesTabGroups, clearsMeta };
  $('accounts').replaceChildren(
    ...inOrder().map((account) => accountRow(account, account.id === state.activeId)),
  );
  $('by-reset').checked = state.sortByReset;
  $('sorting').hidden = state.accounts.length < 2;
  // Without the Muse extension, there is no task that a switch could stop.
  $('task-question').hidden = !withMuse || state.askFirst !== null;
  $('asking').hidden = !withMuse || state.askFirst === null;
  $('ask-first').checked = shown.asksFirst;
  $('save').hidden = !state.signedIn || state.activeId !== null;
  const candidates = state.unconfirmed ? state.accounts : state.accounts.filter((account) => !account.identified);
  $('unconfirmed').textContent = UNCONFIRMED[state.unconfirmed] ?? '';
  $('known').hidden = candidates.length === 0;
  $('known-names').replaceChildren(...candidates.map(knownName));
  document.querySelector('label[for="name"]').textContent =
    candidates.length === 0 ? 'Name this account' : 'Or save it under a new name';
  $('save-button').textContent = 'Save account';
  delete $('save').dataset.overwrite;
  // Someone who starts with this extension may not be signed in yet.
  const isNew = state.accounts.length === 0;
  $('add').hidden = state.signedIn && (isNew || !state.activeId);
  $('add-label').textContent = isNew ? 'Sign in to muse.ai' : 'Add another account';
  $('meta-note').hidden = isNew || clearsMeta || !state.metaAsked || $('add').hidden;
  $('note').textContent = MUSE_NOTES[state.muse] ?? '';
  readUsage();
}

// `element` shows how far a switch has come.
async function run(progress, type, details, done, element) {
  setBusy(true);
  $('status').textContent = progress;
  $('error').hidden = true;
  if (element) {
    switching = { element, label: element.querySelector('.usage') };
    element.style.removeProperty('--fill');
    element.style.removeProperty('--fill-time');
    element.classList.add('switching');
    element.getBoundingClientRect(); // so that the bar starts at zero
    showStep('checking');
  }
  const result = await send(type, details);
  switching = null;
  element?.classList.remove('switching');
  await render(result.ok && done ? (state) => done(state, result) : undefined, result.error);
  return result;
}

$('save').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('name').value;
  const overwrite = $('save').dataset.overwrite === name;
  const result = await save(name, overwrite);
  if (result.confirmOverwrite) {
    $('save').dataset.overwrite = name;
    $('save-button').textContent = `Replace the login saved as “${name.trim()}”`;
  } else if (result.ok) {
    $('name').value = '';
  }
});

$('agree').addEventListener('click', () => run('Starting…', 'agree'));

$('add').addEventListener('click', async () => {
  // Muse is restarted only if an account is signed in.
  if (shown.signedIn && !(await mayStopTask('Adding another account', 'Continue anyway'))) return;
  const mustAsk = shown.accounts.length > 0 && !shown.clearsMeta && !shown.metaAsked;
  openSignIn(mustAsk && (await askAboutMeta({ signIn: true })));
});

$('prevent').addEventListener('click', async () => {
  await askAboutMeta({ signIn: false });
  await render();
});

$('choose-ask').addEventListener('click', askFirst);
$('choose-switch').addEventListener('click', alwaysSwitch);
$('ask-first').addEventListener('change', async ({ target }) => {
  await (target.checked ? askFirst() : alwaysSwitch());
  target.focus();
});

$('by-reset').addEventListener('change', async ({ target }) => {
  await send('sortByReset', { on: target.checked });
  await render();
  target.focus();
});

$('version').textContent = `v${chrome.runtime.getManifest().version}`;

// Keeps the times right while the popup stays open.
setInterval(showAllUsage, USAGE_REFRESH_MS);

render();
