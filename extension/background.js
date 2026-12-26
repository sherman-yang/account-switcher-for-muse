import { createSwitcher } from './switcher.js';

const switcher = createSwitcher(chrome);

// Listeners must be registered synchronously so that Chrome can wake this worker for them.
chrome.cookies.onChanged.addListener((change) => {
  switcher.onCookieChanged(change);
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'complete') switcher.onPageLoaded(tab);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  switcher.handle(message).then(sendResponse);
  return true;
});

// Finishes or undoes a switch that was cut off, for example by quitting Chrome.
switcher.recover();
