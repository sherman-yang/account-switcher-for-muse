// Asks muse.ai how much of its limit the signed-in account has used. Runs in the
// muse.ai frame of the hidden page (offscreen.html), because the website answers
// only its own pages. The worker loads it for the name of the function.

// Finds the numbers in the answer, which has one numbered value per line.
// Returns null when they are missing or don't make sense.
function readUsageAnswer(text) {
  for (const line of text.split('\n')) {
    let usage;
    try {
      usage = JSON.parse(line.slice(line.indexOf(':') + 1))?.subscription?.usage;
    } catch {
      continue;
    }
    if (!usage) continue;
    if (usage.state === 'UNLIMITED') return { unlimited: true };
    const { state, percentUsed, resetsAt } = usage;
    // The time is in seconds. A value in another unit would be far in the future.
    const isTime = Number.isFinite(resetsAt) && resetsAt > 0 && resetsAt < Date.now() / 100;
    if (state !== 'METERED' || !Number.isFinite(percentUsed) || percentUsed < 0 || !isTime) return null;
    return { percentUsed, resetsAt: resetsAt * 1000 };
  }
  return null;
}

// `action` is the ID of the function of the website that its own settings page uses.
// Returns undefined without an answer. `outdated` means that the ID is no longer valid.
async function requestUsage(origin, action, timeoutMs) {
  if (location.origin !== origin) return undefined;
  try {
    const response = await fetch('/', {
      method: 'POST',
      headers: { Accept: 'text/x-component', 'Content-Type': 'text/plain;charset=UTF-8', 'Next-Action': action },
      body: '[{"includeAgreement":false}]',
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.headers.get('x-nextjs-action-not-found') || [404, 409].includes(response.status)) {
      return { outdated: true };
    }
    return { usage: response.ok ? readUsageAnswer(await response.text()) : null };
  } catch {
    return undefined;
  }
}

globalThis.museUsage = { requestUsage, readUsageAnswer };
