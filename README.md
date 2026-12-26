# Account Switcher for Muse

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**English** | [简体中文](README.zh-CN.md)

A Chrome extension that switches between your [muse.ai](https://muse.ai) accounts in one click. The website and the Muse extension (Muse from Meta) change to the same account together.

> Unofficial. This project is not affiliated with, endorsed by or sponsored by Meta.

<img src="assets/screenshot.png" alt="The popup with three saved accounts" width="320">

## Features

- **One click:** switches all normal muse.ai tabs and the Muse extension together.
- **Works without the Muse extension:** it then switches only the website.
- **Recognizes accounts by ID:** a login that muse.ai renews stays linked to its account.
- **Safe switching:** if a switch fails or is cut off, your previous account is put back.
- **Separate page data:** each account keeps its own muse.ai page data.
- **Local only:** saved logins stay on your computer. There is no server and no tracking.

## Requirements

- Chrome 137 or later
- The Muse extension is optional

## Installation

1. Download this repository, or clone it:

   ```bash
   git clone https://github.com/sherman-yang/account-switcher-for-muse.git
   ```

2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Pin the extension to the toolbar.

To update, get the latest code and click the refresh button of the extension in `chrome://extensions`. Don't remove the extension and don't move or rename its folder, because that deletes your saved accounts.

## Usage

### Add your accounts

1. Sign in to muse.ai in a normal tab. If you use SessionShift, click "Reset to default" in that tab first.
2. Click the extension icon, enter a name and click **Save account**.
3. Click **Add another account**, sign in to the next account on the page that opens, and save it too.

### Switch

Click the extension icon, then an account. The muse.ai tabs open the main chat of that account. If you use the Muse extension, press Alt+Shift+C to reopen its side panel.

### Good to know

- Switching stops any task that Muse is running in Chrome.
- Don't sign out on the website, because that can end the saved login. Use **Add another account** instead.
- Don't open other muse.ai pages while you sign in. The sign-in page may otherwise report "Your login session expired" and need a refresh.
- If you see "This account isn’t saved yet", check which account muse.ai shows, then click its name under "Which account is this?". A wrong choice replaces the saved login of that account. If it is none of them, save it under a new name.
- A red `!` on the icon means that the last action failed. Open the popup to see why.

## How it works

The Muse extension signs in with Chrome's shared muse.ai cookies and caches the result. A switch therefore replaces those cookies and then restarts the Muse extension:

1. Identify the current account and make sure that it is saved. If it isn't, stop without changing anything.
2. Stop the muse.ai pages, update the saved login of the current account and note what is needed to undo the switch.
3. Turn off the Muse extension, put in the cookies of the new account, check each one and read the account ID.
4. Swap the page data (localStorage), turn the Muse extension back on and open the muse.ai home page in the muse.ai tabs. Spaces and chats belong to one account, so the new account couldn't open the old page. The Muse extension is left alone if it was off or is not installed.

If replacing the cookies fails, the previous account is restored, the tabs stay on their pages and the reason is shown. If Chrome quits during a switch, the switch is undone at the next start.

**Account ID.** muse.ai can replace its login cookie at any time. When the cookie doesn't match a saved login, the extension reads the muse.ai home page once and takes the account ID (`viewerId`) from it. If a saved login has ended and its account has no ID yet, the next login within 2 minutes is linked to that account, unless its ID belongs to another saved account. When an account can't be confirmed, no saved login is changed and the popup asks you.

**Signing in.** Add another account opens the sign-in page in one tab and unloads the other muse.ai tabs, which load again when you open them. The sign-in page skips the list of suggested accounts. Muse builds that list from your Facebook, Instagram and Meta logins, and this extension doesn't change it.

**Not touched:** the data of SessionShift (entries that start with `__ext_`), logins of other websites and other extensions. A muse.ai tab with its own SessionShift login keeps its account. It reloads the same page, or opens the home page if it shows the account that you switch away from.

## Privacy and security

- **What is saved:** the names you enter, account IDs, muse.ai cookies and muse.ai page data.
- **Where:** in `chrome.storage.local` on your computer. It survives restarts and updates of the extension, and is deleted when you remove the extension.
- **Not encrypted:** a person or program that can read your Chrome profile folder can use the saved logins. Don't use this extension on a shared computer.
- **Who can read it in Chrome:** only the background worker and the popup of this extension, not scripts inside web pages.
- **Network:** the extension sends requests only to muse.ai, to read the home page and find out which account is signed in.

| Permission | Used for |
| --- | --- |
| `cookies`, `*://*.muse.ai/*` | Read and replace the muse.ai login, identify the account |
| `management` | Restart the Muse extension |
| `scripting` | Swap the page data inside muse.ai pages |
| `storage`, `unlimitedStorage` | Save the accounts on your computer |

## Limitations

- The extension relies on details of muse.ai that are not documented and can change at any time:
  - The login cookie is called `hatch_sess`. If that changes, the popup shows "Not signed in to muse.ai" and nothing wrong is saved.
  - If the account ID can't be read from the home page, you have to choose the account name again each time the cookie changes.
  - The sign-in page skips suggested accounts because of its `aymh_complete` parameter. If that stops working, the list appears again, and signing in still works.
- When a saved login has ended on the server, sign in again. The saved login is then updated.
- Chrome can't unload a muse.ai tab that is in front in another window. It is reloaded instead, which can make the sign-in page expire. Close it before you sign in.
- A muse.ai tab that Chrome has unloaded keeps its address. If that is a space of another account, it shows "Space isn’t available yet" when you open it.
- IndexedDB is not switched.

## Development

The extension is plain JavaScript without a build step.

| Path | Content |
| --- | --- |
| `extension/` | The extension: background worker, switching logic and popup |
| `tests/` | Logic tests and end-to-end checks |
| `assets/` | Source of the icon and the screenshot |

The tests need Node.js 22 or later. The end-to-end checks also need `openssl` and Chrome for Testing. They use the browser that Playwright has downloaded (`npx playwright install chromium`), or the one in `CHROME=/path/to/browser`. They run with a temporary profile and a local stand-in for muse.ai, so your own accounts are not used.

Logic and failure cases:

```bash
node --test tests/switcher.test.mjs
```

End-to-end checks:

```bash
node tests/e2e.mjs
```

End-to-end checks without the Muse extension:

```bash
node tests/e2e.mjs --without-muse
```

## Contributing

Issues and pull requests are welcome. Please run the tests before you open a pull request, and never include cookies or other login data in an issue.

## License

Released under the [MIT License](LICENSE).

Muse, Meta, Facebook and Instagram are trademarks of Meta. They are used here only to describe what the extension works with.
