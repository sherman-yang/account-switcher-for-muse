# Account Switcher for Muse

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/dkbbjpmjhicnpilpefmabmigaamjpken)](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**English** | [简体中文](README.zh-CN.md)

A Chrome extension that switches between your [muse.ai](https://muse.ai) accounts in one click, **on the website and in the Muse extension (Muse from Meta) at the same time**. It also shows how much of its usage limit each account has left.

> Unofficial. This project is not affiliated with, endorsed by or sponsored by Meta.

**[Install it from the Chrome Web Store](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken)**, free and open source.

<img src="assets/screenshot.png" alt="The popup with three saved accounts, with the usage that each one has left" width="470">

## Features

- **Website and Muse extension together:** one click moves all normal muse.ai tabs and the Muse extension to the same account.
- **Usage at a glance:** see how much of its usage limit each account has left and when it resets.
- **Works without the Muse extension:** it then switches only the website.
- **Recognizes accounts by ID:** a login that muse.ai renews stays linked to its account.
- **Safe switching:** if a switch fails or is cut off, your previous account is put back.
- **Protects a running task:** you can be asked first when a switch would stop a task that Muse is doing in your Chrome.
- **Separate page data:** each account keeps its own muse.ai page data.
- **Sorted for you:** the account whose limit resets soonest comes first. Or drag the accounts into your own order.
- **Local and encrypted:** saved logins stay on your computer, encrypted with AES-256. There is no server and no tracking.

## Why not switch single tabs?

Some tools give a single tab its own login. The Muse extension doesn't use the login of a tab, but the one of the whole browser, so it stays on its old account.

| | Tools that switch a single tab | Account Switcher for Muse |
| --- | --- | --- |
| muse.ai website | One tab at a time | All normal tabs together |
| Muse extension | Stays on the old account | Switches too |
| Two accounts side by side in different tabs | Yes | No |

## Requirements

- Chrome 137 or later
- muse.ai in a tab, the Muse side panel, or both. You can sign in to an account in either of them

## Installation

### From the Chrome Web Store (recommended)

1. Open [Account Switcher for Muse](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken) in the Chrome Web Store.
2. Click **Add to Chrome** and confirm.
3. Pin the extension to the toolbar.

Chrome keeps it up to date. Removing the extension deletes your saved accounts.

### From source

1. Download this repository, or clone it:

   ```bash
   git clone https://github.com/sherman-yang/account-switcher-for-muse.git
   ```

2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Pin the extension to the toolbar.

To update, get the latest code and click the refresh button of the extension in `chrome://extensions`. Don't remove the extension and don't move or rename its folder, because that deletes your saved accounts.

Use only one of the two versions at a time. They don't share saved accounts, so after changing from one to the other, save your accounts again.

## Usage

### Add your accounts

1. Click the extension icon, read which data is saved and click **Agree and continue**.
2. Sign in to muse.ai in a normal tab or in the Muse side panel. If you use SessionShift, click "Reset to default" in that tab first.
3. Click the extension icon, enter a name and click **Save account**.
4. Click **Add another account** and answer the question about [your other accounts](#keep-your-other-accounts-signed-in). Then sign in to the next account on the page that opens, and save it too.

### Switch

Click the extension icon, then an account. This works on any page:

| You use | What happens |
| --- | --- |
| muse.ai in a tab | The muse.ai tabs open the main chat of that account |
| Only the Muse side panel | The panel closes. Press Alt+Shift+C to reopen it with that account |
| Both | Both of the above |

**The Muse side panel closes when you switch, and you have to open it again:** press Alt+Shift+C or click the icon of the Muse extension. Chrome doesn't let one extension open the side panel of another, so this can't happen by itself.

**Did it work?** Then [give this repository a star](https://github.com/sherman-yang/account-switcher-for-muse). Many rankings on GitHub depend on stars, so each one helps other people with two Muse accounts to find it.

### Keep a task from being stopped

If Muse is working in your own Chrome through its extension, switching stops that task, and it can't be resumed. The popup asks once what you want:

| Choice | What happens |
| --- | --- |
| **Ask me first** | Chrome asks you to allow this extension to see your tab groups. From then on, the popup warns you before a switch, or **Add another account**, stops a task. If no task is running, it switches at once |
| **Always switch** | Accounts are switched at once, and a task is stopped without a warning |

You can change this at any time with **Ask before stopping a Muse task** below the list. If you turn it off, the permission is given back. None of this is shown when the Muse extension is off or not installed, because then no task can be interrupted.

Tasks on Muse's remote computer are not stopped by a switch.

### Keep your other accounts signed in

Signing in to one muse.ai account can end the login of another one in the same Chrome. In our tests, this didn't happen when the cookies of meta.com were deleted right before the sign-in. The extension can do that for you. The popup asks once, when you first need it:

| Choice | What happens |
| --- | --- |
| **Allow** | Chrome asks you to allow access to meta.com. From then on, its cookies are deleted right before this extension opens the sign-in page. That also signs you out of websites on meta.com |
| **Continue without** | The sign-in page opens at once. You may have to sign in to another account again later |

If you continued without it, **Prevent this** below the list asks you again. To take the access back, open the details of this extension in `chrome://extensions`.

A normal switch never deletes these cookies. Neither does a sign-in that you start yourself, on the website or in the side panel, so use **Add another account** for that.

### See the usage

Each account shows a bar and a short text such as `72% left, 137.4 h, 3 h ago`: what is left of its usage limit, the time until the limit resets, and when this was checked. Point at the account for the exact times. The bar turns orange below 20%.

Only the account that you are signed in to can be checked. That happens when you open the popup, at most once a minute, and after a switch. The other accounts show their last numbers, which can be out of date if you use them elsewhere or if Muse runs scheduled tasks for them.

| Text | Meaning |
| --- | --- |
| `reset, 30 h ago` | The limit was reset after the last check. Switch to the account to see the new numbers |
| `not checked` | The account hasn't been checked yet. Switch to it once |
| `unavailable` | muse.ai didn't tell the usage. Switching works as usual |

### Sort

**Soonest reset first** is ticked by default. The list is sorted when the popup opens and again when the usage of the current account has been read. Accounts without a coming reset are at the end: already reset, not checked or without a limit.

Untick it to use your own order. Drag an account up or down with the mouse, or select an account that is not active and press Alt+↑ or Alt+↓. Your order is saved, and comes back whenever you untick the option.

### Good to know

- Don't sign out on the website, because that can end the saved login. Use **Add another account** instead.
- Don't open other muse.ai pages while you sign in. The sign-in page may otherwise report "Your login session expired" and need a refresh.
- If you see "Couldn’t confirm your account", muse.ai didn’t answer or didn’t tell whose login it is. Open the popup again. If that doesn’t help, check which account muse.ai shows, then click its name under "Which account is this?". A wrong choice replaces the saved login of that account.
- If you see "This account isn’t saved yet", save it under a name. If names are shown under "Which account is this?" and it is one of them, click that name instead.
- Before you remove the account you are signed in to, switch to another one. Otherwise you can’t switch until you have saved it again.
- To rename the account you are signed in to, remove it and save it again right away under the new name.
- A red `!` on the icon means that the last action failed. Open the popup to see why.

## Questions

### How do I switch between multiple Muse accounts in Chrome?

Install Account Switcher for Muse, save each account once under a name, and click a name to switch. The muse.ai tabs and the Muse extension move to that account together, and you don't have to sign out. See [Usage](#usage).

### Why does the Muse extension stay on my old account?

The Muse extension signs in with the muse.ai cookies that all of Chrome shares, and then remembers the account. We tested it: changing only the login cookie leaves the extension on the old account until it is restarted. Tools that give a single tab its own login don't change the shared cookies at all. That is why this extension replaces the cookies and restarts the Muse extension.

### Can I see how much of my Muse usage limit is left?

Account Switcher for Muse shows how much of its usage limit each saved account has left, when the limit resets and when that was checked. Only the account you are signed in to can be checked, so the others show their last numbers.

### Does switching stop a task that Muse is working on?

Only if Muse is working in your own Chrome through its extension. You can be asked before that happens. A switch doesn't stop tasks on Muse's remote computer.

### Why do I have to sign in to an account again?

muse.ai has ended its saved login. That can happen when you sign in to another account in the same Chrome. Click the account and sign in on the page that opens. If no sign-in page opens, click **Add another account** and sign in to it there. The saved login is then updated. To avoid it, see [Keep your other accounts signed in](#keep-your-other-accounts-signed-in).

### Where are my logins saved?

Only in Chrome on your computer, encrypted with AES-256. There is no server, and the developer never receives them. Don't use the extension on a shared computer, because the key is kept in the same Chrome profile.

### Can I use two Muse accounts at the same time?

To use two Muse accounts at the same time, use two Chrome profiles, each with its own login. With Account Switcher for Muse, all normal muse.ai tabs and the Muse extension use one account at a time.

## How it works

The Muse extension signs in with Chrome's shared muse.ai cookies and caches the result. A switch therefore replaces those cookies and then restarts the Muse extension:

1. Identify the current account and make sure that it is saved. If it isn't, stop without changing anything.
2. Stop the muse.ai pages and check the account once more. Update its saved login and note what is needed to undo the switch.
3. Turn off the Muse extension, put in the cookies of the new account, check each one and read the account ID. If a late answer has brought back the old account, try once more.
4. Swap the page data (localStorage), turn the Muse extension back on and open the muse.ai home page in the muse.ai tabs. Spaces and chats belong to one account, so the new account couldn't open the old page. The Muse extension is left alone if it was off or is not installed.

If step 3 fails, the previous account is restored, the tabs stay on their pages and the reason is shown. If Chrome quits during a switch, the switch is undone at the next start.

**Account ID.** muse.ai can replace its login cookie at any time. When the cookie doesn't match a saved login, the extension reads the muse.ai home page once and takes the account ID (`viewerId`) from it. If a saved login has ended and its account has no ID yet, the next login within 2 minutes is linked to that account, unless its ID belongs to another saved account. When an account can't be confirmed, no saved login is changed and the popup asks you.

**Page data.** The page data of the old account is saved before that of the new one is put in. This needs a loaded muse.ai page. If there is none and the Muse extension is on, a hidden page of this extension loads a small one (`robots.txt`) for a moment, because the side panel uses the same page data. Without the Muse extension it happens when the next page loads.

**Usage.** A hidden page of this extension loads `robots.txt` of muse.ai and calls the same function as the settings page of the website (`fetchSubscriptionAction`). The ID of that function changes with new versions of the website. The extension looks it up in the public code of the website, which it reads as text and never runs. An answer is discarded if another account has signed in meanwhile, and numbers that can't be read are never estimated. A switch goes first: a check that hasn't sent its request yet is dropped.

**Tasks of Muse.** The Muse extension keeps the tabs that it works in in a tab group. The title of that group starts with a sign for the state of the task (⏳ ▶️ ⏸️ while it isn't finished, ✅ ❌ ⏹️ afterwards) and ends with an invisible mark. If you chose **Ask me first**, the popup reads the titles of your tab groups when you click an account or **Add another account**, and warns you if one of them shows an unfinished task. If Chrome doesn't give the titles, it warns you as well.

**Signing in.** Add another account opens the sign-in page in one tab and unloads the other muse.ai tabs, which load again when you open them. The sign-in page skips the list of suggested accounts. Muse builds that list from your Facebook, Instagram and Meta logins, and this extension doesn't change it. The cookies of muse.ai are cleared first, and with your permission also those of meta.com. If they can't be deleted, the sign-in page isn't opened and the popup says so. The same page opens when you click an account whose login muse.ai has deleted.

**Not touched:** the data of SessionShift (entries that start with `__ext_`), other extensions, and logins of other websites, except those of meta.com if you allowed that. A muse.ai tab with its own SessionShift login keeps its account. It reloads the same page, or opens the home page if it shows the account that you switch away from.

## Privacy and security

See also the [privacy policy](PRIVACY.md).

- **Your consent:** nothing is read or saved before you agree in the popup. The popup asks again if the extension starts to handle other data. Until you agree to that, the new data is not read, and what you agreed to before continues: saved logins and page data are kept up to date.
- **Tab groups:** their titles are read only if you chose **Ask me first**, only at the moment you switch or add another account, and are never saved.
- **Cookies of meta.com:** they are looked up only if you allowed it, only to delete them right before a sign-in, and are never saved or sent.
- **What is saved:** the names you enter, account IDs, muse.ai cookies, muse.ai page data, and the usage of each account with the time of the check.
- **Where:** in `chrome.storage.local` on your computer. It survives restarts and updates of the extension, and is deleted when you remove the extension.
- **Encryption:** everything is encrypted with AES-256-GCM. The key is made on your computer, and code can't export it. It is kept in the IndexedDB of the extension, in the same Chrome profile, so a person or program that can copy your whole profile may still be able to use the saved logins. Don't use this extension on a shared computer.
- **If the key is missing or damaged:** the popup says so and nothing is changed. The saved accounts can't be recovered then. Remove the extension, add it again and save your accounts again.
- **Who can read it in Chrome:** only the background worker and the popup of this extension, not scripts inside web pages.
- **Network:** the extension contacts only muse.ai. It reads the home page to find out which account is signed in, opens the home page or the sign-in page in tabs, loads `robots.txt` in a hidden page, and asks for the usage of that account.

| Permission | Used for |
| --- | --- |
| `cookies`, `*://*.muse.ai/*` | Read and replace the muse.ai login, identify the account |
| `management` | See whether the Muse extension is installed and on, and restart it |
| `scripting` | Swap the page data inside muse.ai pages |
| `offscreen` | Ask for the usage in a hidden page, and swap the page data there when no muse.ai tab is open |
| `storage`, `unlimitedStorage` | Save the accounts on your computer |
| `tabGroups` (optional) | Notice a task that Muse is doing in your Chrome. Chrome asks you only if you choose **Ask me first** |
| `*://*.meta.com/*` (optional) | Delete the cookies of meta.com right before a sign-in. Chrome asks you only if you choose **Allow** |

## Limitations

- The extension relies on details of muse.ai that are not documented and can change at any time:
  - The login cookie is called `hatch_sess`. If that changes, the popup shows "Not signed in to muse.ai" and nothing wrong is saved.
  - If the account ID can't be read from the home page, you have to choose the account name again each time the cookie changes.
  - The usage comes from an internal function of the website. If that changes, the usage is missing or keeps its old time, and switching still works.
  - The sign-in page skips suggested accounts because of its `aymh_complete` parameter. If that stops working, the list appears again, and signing in still works.
  - A running task is noticed by the title of Muse's tab group. If that changes, there is no warning. A task that has only just started and has no tab yet isn't noticed either.
- When a saved login has ended on the server, sign in again. The saved login is then updated.
- How a sign-in ends the login of another account is not documented. Deleting the cookies of meta.com prevented it in our tests, but Meta can change that at any time.
- Chrome can't unload a muse.ai tab that is in front in another window. It is reloaded instead, which can make the sign-in page expire. Close it before you sign in.
- If you sign out and sign in to another account on muse.ai itself, its page data is swapped at the next load of a muse.ai tab. If you do that in the side panel without a muse.ai tab, it is swapped at the next switch. Until then both accounts share the page data of the old one, and it stays with the old one. **Add another account** avoids this.
- A muse.ai tab that Chrome has unloaded keeps its address. If that is a space of another account, it shows "Space isn’t available yet" when you open it.
- The IndexedDB data of muse.ai is not switched.
- Accounts that a version before 1.4.0 has saved are encrypted at the first start. Chrome may keep the old, readable copies in its files until it cleans them up. Versions before 1.4.0 can't read the encrypted accounts.

## Versions

What is new in each version is in the [changelog](CHANGELOG.md).

## Development

The extension is plain JavaScript without a build step.

| Path | Content |
| --- | --- |
| `extension/` | The extension: background worker, switching logic, usage, notice of running tasks, encryption and popup |
| `tests/` | Logic tests and end-to-end checks |
| `assets/` | Source of the icon and the screenshot |
| `store/` | Chrome Web Store listing, its images and the scripts that create the images and the ZIP file |

The tests need Node.js 22 or later. The end-to-end checks also need `openssl` and Chrome for Testing. They use the browser that Playwright has downloaded (`npx playwright install chromium`), or the one in `CHROME=/path/to/browser`. They run with a temporary profile and a local stand-in for muse.ai, so your own accounts are not used.

Logic, usage, running tasks, encryption, failure cases and the rules of the Chrome Web Store:

```bash
node --test tests/*.test.mjs
```

GitHub runs these for every pull request and every push to `main`.

End-to-end checks:

```bash
node tests/e2e.mjs
```

End-to-end checks without the Muse extension:

```bash
node tests/e2e.mjs --without-muse
```

To save time, run the end-to-end checks in two parts, each in its own copy of the repository: `--no-panel` leaves out the side panel, and `--panel` checks only that.

Images of the store listing and this page, needed after every visible change. They need the headless browser of Playwright (`npx playwright install chromium`):

```bash
node store/render-images.mjs
```

ZIP file for the Chrome Web Store, saved in `dist/`:

```bash
store/package.sh
```

## Support this project

- Give this repository a star, so that others find it.
- [Rate it and leave an honest review](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken/reviews) in the Chrome Web Store.
- Talk about ideas and vote on what comes next in the [discussions](https://github.com/sherman-yang/account-switcher-for-muse/discussions).
- Ask questions and send problems, feedback or ideas in the [Support section of the store](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken/support).
- Share the [store page](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken) with a friend.

## Make it your own

Fork it and change what you like. The MIT license allows that, also for your own product. To use it for another website, start with the parts that are specific to Muse:

| Part | Where |
| --- | --- |
| Website and its login cookie | `HOST` and `SESSION_COOKIE` in `extension/switcher.js`, `host_permissions` and `content_scripts` in `extension/manifest.json`, the frame in `extension/offscreen.html` |
| Sign-in page, and how an account is recognized | `SIGN_IN_URL` and `VIEWER_ID` in `extension/switcher.js` |
| The extension that is restarted | `MUSE_EXTENSION_ID` in `extension/switcher.js` |
| Usage | `extension/usage.js`, and `USAGE_ACTION` in `extension/switcher.js` |
| Notice of running tasks | `extension/muse-tasks.js` |
| Cookies that are deleted before a sign-in | `extension/meta-login.js` |

Putting the old account back after a failed switch, the encryption (`extension/vault.js`) and the popup mostly don't depend on Muse. Read the terms of the other website first, and give your version its own name and icon.

Did you build something with it? Show it in [Show and tell](https://github.com/sherman-yang/account-switcher-for-muse/discussions/categories/show-and-tell).

## Contributing

Every idea, question and pull request is welcome, also a first one. The [contribution guide](CONTRIBUTING.md) shows how to start in a few minutes. Small tasks are labeled [good first issue](https://github.com/sherman-yang/account-switcher-for-muse/labels/good%20first%20issue).

- [Suggest an idea](https://github.com/sherman-yang/account-switcher-for-muse/issues/new?template=idea.yml)
- [Report a problem](https://github.com/sherman-yang/account-switcher-for-muse/issues/new?template=problem.yml)

Never include cookies or other login data in an issue. Report a security problem [in private](SECURITY.md).

## License

Released under the [MIT License](LICENSE).

Muse, Meta, Facebook and Instagram are trademarks of Meta. They are used here only to describe what the extension works with. Other names belong to their owners.
