// The texts of the popup about the usage of an account, and the order by its reset.

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const LOW_PERCENT = 20;

const minutes = (ms) => `${Math.max(1, Math.floor(ms / MINUTE))} min`;

// Rounded down, so that it never promises more than there is.
const until = (ms) => (ms < HOUR ? minutes(ms) : `${(Math.floor(ms / (HOUR / 10)) / 10).toFixed(1)} h`);

function since(ms) {
  if (ms < MINUTE) return 'now';
  return `${ms < HOUR ? minutes(ms) : `${Math.floor(ms / HOUR)} h`} ago`;
}

const exact = (time) =>
  new Date(time).toLocaleString('en', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// The accounts whose limit resets soonest come first. Those without a coming reset
// (unknown, already passed, or no limit) follow, in the order that they had.
export function soonestResetFirst(accounts, now = Date.now()) {
  const reset = ({ usage }) => (usage?.resetsAt > now ? usage.resetsAt : Infinity);
  return accounts.toSorted((a, b) => (reset(a) === reset(b) ? 0 : reset(a) - reset(b)));
}

// `status` is 'checking' or 'failed' while the account is read or after that didn't work.
// Returns the short text, the lines with all details, and for the bar the percentage
// that is left (null when it isn't known) and whether that is low.
export function describeUsage(usage, { status, isCurrent, now = Date.now() } = {}) {
  const failed = status === 'failed' ? ['Couldn’t be updated just now.'] : [];
  if (!usage) {
    const nothing = { left: null, low: false };
    if (status === 'checking') return { ...nothing, text: 'checking…', details: ['Checking the usage…'] };
    if (failed.length) return { ...nothing, text: 'unavailable', details: ['The usage couldn’t be read.'] };
    return { ...nothing, text: 'not checked', details: ['Usage not checked yet. Switch to this account to check it.'] };
  }
  const checked = since(now - usage.checkedAt);
  const checkedLine = `Checked ${checked} (${exact(usage.checkedAt)})`;
  if (usage.unlimited) {
    return { left: 100, low: false, text: `unlimited, ${checked}`, details: ['No usage limit', checkedLine, ...failed] };
  }
  if (usage.resetsAt <= now) {
    return {
      left: null,
      low: false,
      text: `reset, ${checked}`,
      details: [
        `The limit was reset ${since(now - usage.resetsAt)} (${exact(usage.resetsAt)}).`,
        ...(isCurrent ? [] : ['Switch to this account to update it.']),
        checkedLine,
        ...failed,
      ],
    };
  }
  const left = Math.max(0, Math.floor(100 - usage.percentUsed));
  const resets = until(usage.resetsAt - now);
  return {
    left,
    low: left < LOW_PERCENT,
    text: `${left}% left, ${resets}, ${checked}`,
    details: [
      `Usage limit: ${left}% left, ${100 - left}% used`,
      `Resets in ${resets} (${exact(usage.resetsAt)})`,
      checkedLine,
      ...failed,
    ],
  };
}
