# Privacy policy

**English** | [简体中文](PRIVACY.zh-CN.md)

Account Switcher for Muse ("the extension") · Effective January 1, 2027

The extension switches between your own muse.ai accounts and shows how much of its usage limit each one has left. To do that, it saves the logins of those accounts on your computer. The developer never receives any of your data.

## Your consent

Before the extension reads or saves anything, its popup lists the data and asks you to agree. If you don't agree, nothing is read or saved.

If an update handles other data, the popup asks again. Until you agree, the new data is not read. What you agreed to before continues: your saved logins and page data are kept up to date. To stop that, remove the extension. The usage limits were added in version 2.0.

## What the extension handles

| Data | Why |
| --- | --- |
| muse.ai cookies, including login cookies | To save the login of each account and put it back when you switch |
| The ID of your muse.ai account | To recognize which account is signed in |
| Page data that muse.ai keeps in your browser (localStorage), which can include settings and drafts | To keep the page data of your accounts apart |
| How much of its usage limit each account has used, when the limit resets, and when this was checked | To show it in the list |
| The names that you give your accounts, how you sort them, whether you want to be asked before a task is stopped, and whether you were asked about access to meta.com | To show the list the way you want it |
| The addresses of your open muse.ai tabs | To refresh those tabs after a switch. They are not saved |
| The titles of your tab groups, only if you choose “Ask me first” | To warn you before a switch stops a task that the Muse extension is doing in your browser. They are read at the moment you switch or add another account, and are not saved |
| The cookies of meta.com, only if you allow it | To delete them right before a sign-in, because signing in to one muse.ai account can end the login of another. They are not saved, and their content is not used |
| Whether the Muse extension is installed and turned on | To turn it off and on again in a switch, so that it uses the new account. Whether it was on is saved only until the switch is finished |

To find the account ID, the extension requests the muse.ai home page with your current login. It uses only the ID and does not save the page. When you switch while no muse.ai tab is open, a hidden page of the extension loads a small muse.ai page for a moment, to swap the page data.

When you open the popup and after a switch, such a hidden page also asks muse.ai for the usage of the account that you are signed in to. The answer describes your muse.ai subscription. The extension uses only the usage and the time of the reset. To ask, it looks up the ID of a function in the public code of muse.ai. It reads this code as text and never runs it.

The titles of the tab groups need a permission that is optional. Chrome asks you for it when you choose “Ask me first”. When you turn that setting off, the permission is given back.

Access to meta.com is optional too. The popup explains it and asks you the first time a sign-in could end the login of another account, and then Chrome asks you. Deleting these cookies signs you out of websites on meta.com. You can take the access back in the details of the extension in `chrome://extensions`.

The extension does not read your passwords. Apart from muse.ai and, if you allow it, meta.com, it has no access to the pages or cookies of websites. It never opens or reads pages of meta.com.

## Where the data is kept

The data is saved only in your Chrome profile on your computer. It is encrypted with AES-256-GCM. The key is created on your computer and is kept in the same Chrome profile. A person or program that can copy your whole profile may therefore still be able to use the saved logins, so don't use the extension on a shared computer.

## Who the data is shared with

Nobody. The extension has no server, no analytics and no advertising, and it does not sell or transfer data. It sends requests only to muse.ai, over HTTPS. The links in the popup open the Chrome Web Store or GitHub in a new tab when you click them, without any of your data. Your logins are sent there in the same way as when you use the website. What muse.ai does with your data is covered by Meta's own privacy policy.

## How long the data is kept

- The data of an account is kept until you remove the account in the popup. If you were signed in to it, its account ID is kept until the page data of another account takes the place of its own in your browser. This way it keeps its page data if you save it again.
- All data is deleted when you remove the extension from Chrome.

## Limited Use

The use of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the Limited Use requirements.

The extension uses your data only to switch between your accounts, to show you their usage, to warn you before a switch stops a task, and to keep your accounts signed in.

## Changes and contact

Changes to this policy are published on this page with a new date. If you have a question, open an [issue on GitHub](https://github.com/sherman-yang/account-switcher-for-muse/issues). Issues are public, so never include cookies or other login data.

This project is not affiliated with, endorsed by or sponsored by Meta.
