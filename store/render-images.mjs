// Creates the images of the store listing and the README from the current popup.
// Run: node store/render-images.mjs   (CHROME=/path/to/chrome-headless-shell to choose the browser)
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const root = path.resolve(import.meta.dirname, '..');
// Fonts with the SIL Open Font License. Mukta Mahee comes with macOS; install Mukta on
// Linux. The license of Apple's system font doesn't allow its use in these images.
const FONT = '"Mukta Mahee", Mukta';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'store-images-'));

function findBrowser() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Caches' : '.cache', 'ms-playwright');
  const files = fs.existsSync(cache) ? fs.readdirSync(cache, { recursive: true }) : [];
  const found = files.filter((file) => /chromium_headless_shell-\d+\/[^/]+\/(chrome-)?headless[_-]shell$/.test(file)).sort();
  if (found.length === 0) throw new Error('chrome-headless-shell not found. Set CHROME=/path/to/it.');
  return path.join(cache, found.at(-1));
}

// The real popup with made-up accounts. The part after # chooses what it shows.
fs.cpSync(path.join(root, 'extension'), path.join(work, 'popup'), { recursive: true });
fs.writeFileSync(
  path.join(work, 'popup/stub.js'),
  `const names = { list: ['Personal', 'Work', 'Testing'], usage: ['Personal', 'Work', 'Testing'], task: ['Personal', 'Work', 'Testing'] }[location.hash.slice(1)];
const hours = (count) => Date.now() + count * 60 * 60 * 1000;
const usage = [[28, 37.45, 0], [82, 62.55, -3.5], [45, 90.25, -1.5]].map(([percentUsed, reset, checked]) => ({ percentUsed, resetsAt: hours(reset), checkedAt: hours(checked) }));
const reply = {
  ok: true, signedIn: true, muse: 'enabled', lastError: null,
  needsConsent: false,
  sortByReset: true,
  askFirst: true,
  activeId: '0',
  accounts: names.map((name, i) => ({ id: String(i), name, identified: true, usage: usage[i] })),
};
window.chrome = { permissions: { contains: async () => true }, tabGroups: { query: async () => [{ title: '▶️ Muse\\u2060\\uFE09\\uFE0D\\uFE00\\uFE0A' }] }, runtime: { getManifest: () => ({}), onMessage: { addListener() {} }, sendMessage: async ({ type }) => (type === 'usage' ? { ok: true, id: '0', usage: usage[0] } : reply) } };
if (location.hash === '#task') addEventListener('load', () => setTimeout(() => document.querySelector('[data-id="1"] .account').click(), 100));`,
);
const popup = path.join(work, 'popup/popup.html');
fs.writeFileSync(popup, fs.readFileSync(popup, 'utf8').replace('<script type="module"', `<style>body { font-family: ${FONT} } #version { display: none }</style><script src="stub.js"></script><script type="module"`));

const icon = fs.readFileSync(path.join(root, 'assets/icon.svg'), 'utf8');
const light = { page: '#fbe6d8', text: '#3a2a22', muted: '#6b574b', scheme: 'light' };
const dark = { page: '#33261f', text: '#f8ece2', muted: '#d3beaf', scheme: 'dark' };
const base = (width, height, css, body) => `<!doctype html><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0 }
body { width: ${width}px; height: ${height}px; overflow: hidden; font-family: ${FONT} }
svg { display: block }
${css}</style>${body}`;

// The popup, enlarged. Its frame gets the height of its content.
const frame = (state, scale) =>
  `<div class="popup"><iframe src="popup/popup.html#${state}" data-scale="${scale}"></iframe></div>
<script>setTimeout(() => {
  for (const frame of document.querySelectorAll('iframe')) {
    const scale = Number(frame.dataset.scale);
    const height = Math.ceil(frame.contentDocument.body.getBoundingClientRect().height);
    Object.assign(frame.style, { height: height + 'px', transform: 'scale(' + scale + ')' });
    Object.assign(frame.parentElement.style, { width: 470 * scale + 'px', height: height * scale + 'px' });
  }
}, 600)</script>`;

function screenshot(title, subtitle, right, colors = light) {
  return base(1280, 800, `
body { display: flex; align-items: center; justify-content: space-between; padding: 0 88px; background: ${colors.page}; color: ${colors.text} }
.text { width: 500px }
.text svg { width: 84px; height: 84px; margin-bottom: 28px }
h1 { font-size: 58px; line-height: 1.12; letter-spacing: -1px; text-wrap: balance }
p { margin-top: 24px; font-size: 28px; line-height: 1.4; color: ${colors.muted}; text-wrap: balance }
.popup { overflow: hidden; border-radius: 26px; box-shadow: 0 24px 70px #0004; flex: none }
iframe { width: 470px; border: 0; transform-origin: 0 0; color-scheme: ${colors.scheme} }
.right { display: flex; align-items: center; gap: 26px }
.arrows svg { width: 60px; height: 260px; fill: none; stroke: #cf5b4c; stroke-width: 7; stroke-linecap: round; stroke-linejoin: round }
.places { display: grid; gap: 40px }
.place { width: 190px; padding: 22px 0; border-radius: 22px; background: #fffdf9; box-shadow: 0 14px 40px #0002; text-align: center; font-size: 21px; font-weight: 600 }
.place i { display: grid; place-items: center; width: 60px; height: 60px; margin: 0 auto 12px; border-radius: 50%; background: #f0d59a; color: #5c430f; font: 700 28px ${FONT} }
.usage { display: grid; gap: 28px }
.parts { display: flex; justify-content: space-between }
.place b { font-size: 26px }
.place small { display: block; margin-top: 4px; color: #6b574b; font-size: 17px; font-weight: 400 }`,
  `<div class="text">${icon}<h1>${title}</h1><p>${subtitle}</p></div><div class="right">${right}</div>`);
}

const place = (name) => `<div class="place"><i>P</i>${name}<small>Personal</small></div>`;
const together = `${frame('list', 0.71)}
<div class="arrows"><svg viewBox="0 0 60 260"><path d="M4 130C40 130 20 50 52 50M40 38l13 12-13 12M4 130c36 0 16 80 48 80M40 198l13 12-13 12"/></svg></div>
<div class="places">${place('Website')}${place('Muse extension')}</div>`;

// The parts of the text that an account shows, here Work.
const part = (value, meaning) => `<div class="place"><b>${value}</b><small>${meaning}</small></div>`;
const explained = `<div class="usage">${frame('usage', 1.3)}
<div class="parts">${part('18% left', 'of its usage limit')}${part('62.5 h', 'until it resets')}${part('3 h ago', 'last checked')}</div></div>`;

// Two accounts and the arrows of the icon.
const artwork = (size) => `<div class="art"><b style="background:#fdeedd;color:#7a3a1f">P</b>
<svg viewBox="0 0 128 128"><g fill="none" stroke="#fff" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"><path d="M13 38H112M85 12l27 26-27 26"/><path d="M115 90H16M43 64l-27 26 27 26"/></g></svg>
<b style="background:#5b2a20;color:#fde3cf">W</b></div><style>
.art { display: flex; align-items: center; gap: ${size * 0.2}px }
.art b { display: grid; place-items: center; width: ${size}px; height: ${size}px; border-radius: 50%; font-size: ${size * 0.5}px; box-shadow: 0 ${size * 0.06}px ${size * 0.2}px #0003 }
.art svg { width: ${size * 0.72}px; height: ${size * 0.72}px }</style>`;
const banner = 'body { display: flex; align-items: center; justify-content: center; background: linear-gradient(120deg, #c4512f, #ea8342) }';

const images = {
  'store/images/1-switch.png': [1280, 800, 1, screenshot('Switch Muse accounts in one click', 'On the website and in the Muse extension together. See what each account has left.', frame('list', 1.24))],
  'store/images/2-together.png': [1280, 800, 1, screenshot('Website and extension in sync', 'Tools that change a single tab leave the extension behind. This one moves both.', together).replace('.text { width: 500px }', '.text { width: 430px }')],
  'store/images/3-usage.png': [1280, 800, 1, screenshot('See what each account has left', 'The usage limit that resets soonest comes first.', explained).replace('.text { width: 500px }', '.text { width: 440px }')],
  'store/images/4-ask-first.png': [1280, 800, 1, screenshot('Asks before it stops a task', 'If Muse is working in your Chrome, you decide first.', frame('task', 1.24))],
  'store/images/5-private.png': [1280, 800, 1, screenshot('Encrypted, and only on your computer', 'No server, no tracking, no ads.', frame('list', 1.24), dark)],
  'store/images/promo-small.png': [440, 280, 1, base(440, 280, banner, artwork(120))],
  'store/images/promo-marquee.png': [1400, 560, 1, base(1400, 560, `${banner} body { gap: 110px; color: #fff } h1 { font-size: 78px; line-height: 1.1; letter-spacing: -2px }`, `${artwork(210)}<h1>Account<br>Switcher</h1>`)],
  'assets/screenshot.png': [470, 332, 2, null],
};

try {
  const browser = findBrowser();
  await Promise.all(
    Object.entries(images).map(async ([file, [width, height, scale, html]], i) => {
      const page = path.join(work, `${i}.html`);
      if (html) fs.writeFileSync(page, html);
      await promisify(execFile)(browser, [
        `--user-data-dir=${path.join(work, `profile-${i}`)}`,
        '--allow-file-access-from-files',
        '--hide-scrollbars',
        `--force-device-scale-factor=${scale}`,
        `--window-size=${width},${height}`,
        '--virtual-time-budget=3000',
        `--screenshot=${path.join(root, file)}`,
        `file://${html ? page : `${popup}#list`}`,
      ]);
      console.log(file);
    }),
  );
} finally {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
