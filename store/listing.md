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
| Screenshots (1280×800), in this order | `images/1-switch.png`, `images/2-together.png`, `images/3-save.png`, `images/4-consent.png`, `images/5-private.png` |
| Small promo tile (440×280) | `images/promo-small.png` |
| Marquee promo tile (1400×560) | `images/promo-marquee.png` |
| Homepage URL | `https://github.com/sherman-yang/account-switcher-for-muse` |
| Support URL | `https://github.com/sherman-yang/account-switcher-for-muse/issues` |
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
| Host permission `*://*.muse.ai/*` | The extension works only with muse.ai. It reads and sets its cookies, refreshes its tabs, reads the ID of the signed-in account from its home page, and asks for the usage of that account. `http` is included because Chrome handles cookies without the Secure attribute as `http`. Subdomains are included because the login uses them too. |

**Remote code:** No, I am not using remote code. All code is inside the package. To ask for the usage, the extension searches the public scripts of muse.ai for the ID of a function. It reads them as text and never runs them.

**Data usage:** select these types:

- Personally identifiable information: the account ID and the names that the user enters.
- Authentication information: the muse.ai login cookies.
- Website content: the page data that muse.ai keeps in localStorage, and the usage that muse.ai reports for the account.

None of the types fits the check whether the Muse extension is installed and on. The privacy policy names it.

"Web history" doesn't apply: the extension looks only at the addresses of open muse.ai tabs to refresh them, and doesn't save them.

All three certifications apply: the data is not sold or transferred to third parties, it is not used for anything but the single purpose, and it is not used to determine creditworthiness or for lending.

**Consent:** before anything is read or saved, the popup lists this data and asks the user to agree. After an update that handles other data, it asks again, and the new data is not read before that.

**Privacy policy URL:** `https://github.com/sherman-yang/account-switcher-for-muse/blob/main/PRIVACY.md`

## Distribution

Free of charge, visibility Public, all regions.

## Test instructions

> You need two muse.ai accounts. The Muse extension is optional.
>
> 1. Open the extension and click "Agree and continue".
> 2. Sign in to https://muse.ai with the first account. Open the extension, enter a name and click "Save account".
> 3. Click "Add another account". The sign-in page opens. Sign in with the second account, open the extension again and save it.
> 4. Open the extension and click the first account. The muse.ai tab opens the main chat of the first account. If the Muse extension is installed, it uses the first account too.
> 5. Each account shows how much of its usage limit is left, the time until it resets and when this was checked. Point at an account for the details. The account whose limit resets soonest is at the top, unless you untick "Soonest reset first".
