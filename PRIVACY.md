# Privacy policy

**English** | [简体中文](PRIVACY.zh-CN.md)

Account Switcher for Muse ("the extension") · Effective December 25, 2026

The extension switches between your own muse.ai accounts. To do that, it saves the logins of those accounts on your computer. The developer never receives any of your data.

## Your consent

Before the extension reads or saves anything, its popup lists the data and asks you to agree. If you don't agree, nothing is read or saved.

## What the extension handles

| Data | Why |
| --- | --- |
| muse.ai cookies, including login cookies | To save the login of each account and put it back when you switch |
| The ID of your muse.ai account | To recognize which account is signed in |
| Page data that muse.ai keeps in your browser (localStorage), which can include settings and drafts | To keep the page data of your accounts apart |
| The names that you give your accounts | To show them in the list |
| The addresses of your open muse.ai tabs | To refresh those tabs after a switch. They are not saved |

To find the account ID, the extension requests the muse.ai home page with your current login. It uses only the ID and does not save the page.

The extension does not read your passwords, and it has no access to the pages or cookies of other websites.

## Where the data is kept

The data is saved only in your Chrome profile on your computer. It is encrypted with AES-256-GCM. The key is created on your computer and is kept in the same Chrome profile. A person or program that can copy your whole profile may therefore still be able to use the saved logins, so don't use the extension on a shared computer.

## Who the data is shared with

Nobody. The extension has no server, no analytics and no advertising, and it does not sell or transfer data. It sends requests only to muse.ai, over HTTPS. Your logins are sent there in the same way as when you use the website. What muse.ai does with your data is covered by Meta's own privacy policy.

## How long the data is kept

- The data of an account is kept until you remove the account in the popup.
- All data is deleted when you remove the extension from Chrome.

## Limited Use

The use of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the Limited Use requirements.

The extension uses your data only to switch between your accounts.

## Changes and contact

Changes to this policy are published on this page with a new date. If you have a question, open an [issue on GitHub](https://github.com/sherman-yang/account-switcher-for-muse/issues). Issues are public, so never include cookies or other login data.

This project is not affiliated with, endorsed by or sponsored by Meta.
