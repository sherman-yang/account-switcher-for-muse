# Chrome Web Store listing

The texts and answers for the [developer dashboard](https://chrome.google.com/webstore/devconsole). `tests/store.test.mjs` checks them against the rules of the store.

## Package

`store/package.sh` creates `dist/account-switcher-for-muse-<version>.zip`. The name, the summary and the 128×128 icon come from that file. The summary is in `extension/_locales/`. The interface is in English only, and every translated text says so.

## Store listing

| Field | Value |
| --- | --- |
| Description, English (default) | `description.en.txt` |
| Description, other languages | `description.<language>.txt`, one for each folder in `extension/_locales/` |
| Category | Tools |
| Screenshots (1280×800), in this order | `images/1-switch.png`, `images/2-together.png`, `images/3-usage.png`, `images/4-ask-first.png`, `images/5-private.png` |
| Small promo tile (440×280) | `images/promo-small.png` |
| Marquee promo tile (1400×560) | `images/promo-marquee.png` |
| Homepage URL | `https://github.com/sherman-yang/account-switcher-for-muse` |
| Support URL | Empty, so that the Support section of the store page takes the messages |
| Account settings | Item support: Visibility on. Emails on for “Item support issue received”, “Item review completed” and “Item published” |
| Mature content | No |

`node store/render-images.mjs` creates all images from the current popup. Run it after every visible change, because the store requires up-to-date screenshots.

## Privacy

**Single purpose:**

> Switches between the user's own saved muse.ai accounts, on the website and in the Muse extension at the same time, and shows how much of its usage limit each account has left.

**Permission justifications:**

| Permission | Justification |
| --- | --- |
| `cookies` | A muse.ai login consists of cookies. The extension saves the muse.ai cookies of each account that the user adds, and puts them back when the user chooses that account. |
| `management` | The Muse extension caches the account it is signed in with. After a switch, it has to be turned off and on again so that it signs in with the new account. No other extension is read or changed. |
| `scripting` | Swaps the page data (localStorage) of the accounts inside muse.ai pages, stops those pages while the login changes, and reads the account ID that a page was loaded for. |
| `offscreen` | The side panel of the Muse extension uses the page data (localStorage) of muse.ai too. When the user switches while no muse.ai tab is open, a hidden page with a small muse.ai page swaps this data. The same hidden page asks muse.ai for the usage of the signed-in account, because muse.ai answers this request only from its own pages. It is closed right after. |
| `storage` | Saves the user's accounts on the computer, encrypted. |
| `unlimitedStorage` | Protects the saved accounts and their encryption key from being evicted when disk space is low, and leaves enough room for the page data of several accounts. |
| `tabGroups` | Optional, requested only when the user chooses “Ask me first” in the popup. The Muse extension shows the state of its task in the title of its tab group. Before a switch, or before another account is added, the extension reads the titles of the tab groups to warn the user if a task that Muse is doing in this browser would be stopped. The titles are not saved, and no tab group is changed. |
| Host permission `*://*.muse.ai/*` | The extension switches the accounts of muse.ai. It reads and sets its cookies, refreshes its tabs, reads the ID of the signed-in account from its home page, and asks for the usage of that account. `http` is included because Chrome handles cookies without the Secure attribute as `http`. Subdomains are included because the login uses them too. |
| Host permission `*://*.meta.com/*` | Optional, requested only when the user chooses “Allow” in the popup. Signing in to one muse.ai account can end the login of another one, but not when the cookies of meta.com are gone before the sign-in. The extension therefore deletes them right before it opens the sign-in page. They are not saved or sent, and no page of meta.com is read or changed. `http` and subdomains are included because the cookies can belong to them. |

The dashboard has one field for all host permissions. Paste both texts there, one after the other.

**Remote code:** No, I am not using remote code. All code is inside the package. To ask for the usage, the extension searches the public scripts of muse.ai for the ID of a function. It reads them as text and never runs them.

**Data usage:** select these types:

- Personally identifiable information: the account ID and the names that the user enters.
- Authentication information: the muse.ai login cookies. With the optional access, also the meta.com cookies, which are only deleted.
- Website content: the page data that muse.ai keeps in localStorage, and the usage that muse.ai reports for the account.

The titles of the tab groups, which are read only with the optional permission, are not saved and need no further type.

None of the types fits the check whether the Muse extension is installed and on. The privacy policy names it.

"Web history" doesn't apply: the extension looks only at the addresses of open muse.ai tabs to refresh them, and doesn't save them.

All three certifications apply: the data is not sold or transferred to third parties, it is not used for anything but the single purpose, and it is not used to determine creditworthiness or for lending.

**Consent:** before anything is read or saved, the popup lists this data and asks the user to agree. After an update that handles other data, it asks again, and the new data is not read before that. The meta.com cookies have a question of their own in the popup, at the first sign-in that needs it.

**Privacy policy URL:** `https://github.com/sherman-yang/account-switcher-for-muse/blob/main/PRIVACY.md`

## Distribution

Free of charge, visibility Public, all regions.

## Test instructions

At most 500 characters.

> Needs two muse.ai accounts. The Muse extension is optional.
>
> 1. Open the popup and click "Agree and continue".
> 2. Sign in to https://muse.ai. In the popup, enter a name and click "Save account".
> 3. Click "Add another account", then "Allow". Sign in to the second and save it.
> 4. Click the first account. muse.ai (and the Muse extension) now use it.
> 5. Each row shows the usage left, time to the reset and last check.
> 6. Optional: "Ask me first" (tabGroups) warns before a switch stops a Muse task.
