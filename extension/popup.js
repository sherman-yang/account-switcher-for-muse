const $ = (id) => document.getElementById(id);

const MUSE_NOTES = {
  disabled: 'The Muse extension is off, so only muse.ai will switch.',
  missing: 'The Muse extension isn’t installed, so only muse.ai will switch.',
};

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

const send = (type, details = {}) => chrome.runtime.sendMessage({ type, ...details });

function setBusy(busy) {
  for (const element of document.querySelectorAll('button, input')) element.disabled = busy;
}

function statusText({ activeId, signedIn, accounts }) {
  if (activeId) return `Signed in as ${accounts.find((account) => account.id === activeId).name}`;
  if (signedIn) return 'This account isn’t saved yet';
  return 'Not signed in to muse.ai';
}

function accountRow(account, isCurrent) {
  const row = document.createElement('li');
  if (isCurrent) row.className = 'current';

  const choose = document.createElement('button');
  choose.type = 'button';
  choose.className = 'account';
  choose.textContent = account.name;
  choose.title = account.name;
  choose.dataset.initial = initialOf(account.name);
  const [background, text] = avatarColors(account.name);
  choose.style.setProperty('--avatar', background);
  choose.style.setProperty('--avatar-text', text);
  choose.disabled = isCurrent;
  if (isCurrent) choose.setAttribute('aria-current', 'true');
  choose.addEventListener('click', () =>
    run('Switching…', 'switch', { id: account.id }, ({ muse }, { ended }) => {
      if (ended) return `The saved login for ${account.name} had ended. If muse.ai asks, sign in to it again.`;
      return muse === 'enabled'
        ? `Switched to ${account.name}. Press Alt+Shift+C to reopen Muse.`
        : `Switched to ${account.name}.`;
    }),
  );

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
    }
  });

  row.append(choose);
  if (isCurrent) {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = 'Active';
    row.append(tag);
  }
  row.append(remove);
  return row;
}

// One click for an account that is in the list but can't be recognized yet.
function knownName({ name }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = name;
  button.addEventListener('click', () => run('Saving…', 'save', { name, overwrite: true }));
  return button;
}

async function render(message) {
  const state = await send('state');
  setBusy(false);
  if (!state.ok) {
    $('status').textContent = 'Couldn’t load';
    $('error').textContent = state.error;
    $('error').hidden = false;
    return;
  }
  $('status').textContent = message?.(state) ?? statusText(state);
  $('error').textContent = state.lastError ?? '';
  $('error').hidden = !state.lastError;
  $('accounts').replaceChildren(
    ...state.accounts.map((account) => accountRow(account, account.id === state.activeId)),
  );
  $('save').hidden = !state.signedIn || state.activeId !== null;
  const candidates = state.accounts.filter((account) => !account.identified);
  $('known').hidden = candidates.length === 0;
  $('known-names').replaceChildren(...candidates.map(knownName));
  document.querySelector('label[for="name"]').textContent =
    candidates.length === 0 ? 'Name this account' : 'Or save it under a new name';
  $('save-button').textContent = 'Save account';
  delete $('save').dataset.overwrite;
  $('add').hidden = state.accounts.length === 0 || (state.signedIn && !state.activeId);
  $('note').textContent = MUSE_NOTES[state.muse] ?? '';
}

async function run(progress, type, details, done) {
  setBusy(true);
  $('status').textContent = progress;
  $('error').hidden = true;
  const result = await send(type, details);
  await render(result.ok && done ? (state) => done(state, result) : undefined);
  return result;
}

$('save').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('name').value;
  const overwrite = $('save').dataset.overwrite === name;
  const result = await run('Saving…', 'save', { name, overwrite });
  if (result.confirmOverwrite) {
    $('save').dataset.overwrite = name;
    $('save-button').textContent = `Replace the login saved as “${name.trim()}”`;
  } else if (result.ok) {
    $('name').value = '';
  }
});

$('add').addEventListener('click', () =>
  run('Opening the sign-in page…', 'addAnother', {}, () => 'Sign in on muse.ai, then come back here to save it.'),
);

render();
