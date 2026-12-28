// In the muse.ai frame of the hidden page (offscreen.html): does what the worker asks for.
if (globalThis.location?.ancestorOrigins?.[0] === `chrome-extension://${globalThis.chrome?.runtime?.id}`) {
  const functions = { ...globalThis.pageStorage, ...globalThis.museUsage };
  const port = chrome.runtime.connect({ name: 'hidden-page' });
  port.onMessage.addListener(async ({ run, args }) => port.postMessage({ result: await functions[run](...args) }));
}
