import { createSwitcher } from './switcher.js';

const switcher = createSwitcher(chrome);
const logError = (error) => console.error('[account-switcher]', error);
const POPUP_URL = chrome.runtime.getURL('popup.html');

// Saved logins are for this worker and the popup, never for code inside a web page.
chrome.storage.local
  .setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
  .catch((error) => console.error('[account-switcher] could not restrict the storage', error));

// Listeners must be registered synchronously so that Chrome can wake this worker for them.
chrome.cookies.onChanged.addListener((change) => {
  switcher.onCookieChanged(change).catch(logError);
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'complete') switcher.onPageLoaded(tab).catch(logError);
});

chrome.runtime.onConnect.addListener((port) => switcher.onConnect(port));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || sender.url !== POPUP_URL) return false;
  switcher.handle(message).then((answer) => {
    sendResponse(answer);
    // Also when the popup is closed by now. If it is open, it asks for the same.
    if (message.type === 'switch' && answer.ok) switcher.handle({ type: 'usage' });
  });
  return true;
});

// Encrypts what an older version has saved, then finishes or undoes a switch that
// was cut off, for example by quitting Chrome.
switcher.recover().catch(logError);
