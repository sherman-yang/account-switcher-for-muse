// Rules of the Chrome Web Store that can be checked by a program. Run: node --test tests/store.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const manifest = JSON.parse(read('extension/manifest.json'));
const listing = read('store/listing.md');
const locales = fs.readdirSync(path.join(root, 'extension/_locales')).filter((name) => !name.startsWith('.'));
const repository = 'https://github.com/sherman-yang/account-switcher-for-muse';

function png(file) {
  const data = fs.readFileSync(path.join(root, file));
  assert.equal(data.toString('latin1', 1, 4), 'PNG', file);
  return { size: `${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`, alpha: [4, 6].includes(data[25]) };
}

test('name and summary fit, in every language', () => {
  assert.ok(manifest.name.length <= 75);
  assert.equal(manifest.description, '__MSG_description__');
  assert.ok(locales.includes(manifest.default_locale));
  for (const locale of locales) {
    const { message } = JSON.parse(read(`extension/_locales/${locale}/messages.json`)).description;
    assert.ok(message.length <= 132, `${locale}: ${message.length} characters`);
  }
});

const KEYWORDS =
  /muse|chrome|账号|切换|登录|插件|侧边栏|帳號|切換|登入|擴充功能|側邊欄|アカウント|切り替え|ログイン|拡張機能|サイドパネル|계정|전환|로그인|확장 프로그램|사이드 패널|cuentas?|cambi\w+|sesión|extensión|contas?|troca\w*|login|extensão|konto|konten|wechsel\w*|erweiterung|anmeldung|comptes?|change\w*|connexion|extension/gi;

test('there is a description for every language, without keyword spam', () => {
  const stopWords = new Set('a an and are as at be by for if in is it no not of on one or out so that the this to with you your'.split(' '));
  for (const locale of locales) {
    const full = read(`store/description.${locale}.txt`);
    assert.match(full, /Meta/);
    assert.ok(full.includes(repository), `${locale}: no link to the repository`);
    const text = full.replace(repository, '');
    const counts = new Map();
    // Every word of the English text, and in the other languages the ones people search for.
    const words = locale === 'en' ? text.toLowerCase().match(/[a-z]+/g) : text.match(KEYWORDS);
    for (const word of words) {
      const stem = word.replace(/(?<=[a-z]{4})(es|s|er|ing)$/, '');
      if (!stopWords.has(word)) counts.set(stem, (counts.get(stem) ?? 0) + 1);
    }
    const spam = [...counts].filter(([, count]) => count > 5);
    assert.deepEqual(spam, [], locale);
  }
});

test('images have the required sizes', () => {
  assert.deepEqual(png('extension/icons/128.png'), { size: '128x128', alpha: true });
  const shots = fs.readdirSync(path.join(root, 'store/images')).filter((file) => /^\d/.test(file));
  assert.equal(shots.length, 5);
  for (const file of shots) assert.deepEqual(png(`store/images/${file}`), { size: '1280x800', alpha: false }, file);
  assert.deepEqual(png('store/images/promo-small.png'), { size: '440x280', alpha: false });
  assert.deepEqual(png('store/images/promo-marquee.png'), { size: '1400x560', alpha: false });
  for (const file of fs.readdirSync(path.join(root, 'store/images'))) assert.ok(listing.includes(`images/${file}`), file);
});

test('every permission is justified, and none that is not requested', () => {
  const rows = [...listing.matchAll(/^\| (?:Host permission )?`([^`]+)` \| (.+) \|$/gm)].map((match) => match[1]);
  const hosts = [...manifest.host_permissions, ...manifest.optional_host_permissions];
  assert.deepEqual(rows.sort(), [...manifest.permissions, ...manifest.optional_permissions, ...hosts].sort());
});

test('the listing leads to the repository', () => {
  assert.equal(manifest.homepage_url, repository);
  assert.ok(listing.includes(`| Homepage URL | \`${repository}\` |`));
  // With an address there, the store page has no support section of its own.
  assert.match(listing, /^\| Support URL \| Empty,/m);
});

test('the popup leads to the support section, the reviews and the repository', () => {
  const popup = read('extension/popup.html');
  const store = `https://chromewebstore.google.com/detail/account-switcher-for-muse/${JSON.parse(read('store/release.json')).store_id}`;
  for (const url of [`${store}/support`, `${store}/reviews`, repository]) {
    assert.ok(popup.includes(`href="${url}" target="_blank"`), url);
  }
});

test('the issue forms ask for no more than three answers and warn about login data', () => {
  const forms = fs.readdirSync(path.join(root, '.github/ISSUE_TEMPLATE')).filter((file) => file !== 'config.yml');
  assert.deepEqual(forms.sort(), ['idea.yml', 'problem.yml']);
  for (const file of forms) {
    const form = read(`.github/ISSUE_TEMPLATE/${file}`);
    assert.equal(form.match(/^  - type: (textarea|input|dropdown)$/gm).length, 3, file);
  }
  assert.match(read('.github/ISSUE_TEMPLATE/problem.yml'), /no cookies/);
});

test('the test instructions fit', () => {
  const lines = listing.split('## Test instructions')[1].match(/^>.*$/gm).map((line) => line.replace(/^> ?/, ''));
  assert.ok(lines.length > 5);
  assert.ok(lines.join('\n').length <= 500);
});

test('all code is in the package', () => {
  const files = fs.readdirSync(path.join(root, 'extension'));
  for (const file of files.filter((name) => /\.(js|html)$/.test(name))) {
    const code = read(`extension/${file}`);
    assert.doesNotMatch(code, /\beval\(|new Function\(|import\(|importScripts|<script[^>]+src="(https?:)?\/\//, file);
  }
  for (const icon of Object.values({ ...manifest.icons, ...manifest.action.default_icon })) {
    assert.ok(fs.existsSync(path.join(root, 'extension', icon)), icon);
  }
});

test('the privacy policy has the required statements and is linked from the popup', () => {
  const policy = read('PRIVACY.md');
  assert.match(policy, /will adhere to the \[Chrome Web Store User Data Policy\]\([^)]+\), including the Limited Use requirements/);
  const url = /Privacy policy URL:\*\* `([^`]+)`/.exec(listing)[1];
  assert.ok(read('extension/popup.html').includes(url));
});
