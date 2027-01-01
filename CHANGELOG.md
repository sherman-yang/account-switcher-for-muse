# Changelog

**English** | [简体中文](CHANGELOG.zh-CN.md)

What is new for users in each version.

## 2.3.4

- If muse.ai doesn't answer, the popup no longer says that a saved account isn't saved. It says what happened, and you can choose the account by its name.
- In a rare case, a login that arrived in the middle of a switch was saved under the wrong account. That no longer happens.
- If you replace a saved account with a different one, the new one no longer gets the drafts and settings of the old one.
- The popup asks before it saves a login that muse.ai doesn't accept.
- Before you remove the account you are signed in to, the popup tells you how to keep switching.
- A switch clears the temporary page data in all muse.ai tabs of the old account, not only in one.

## 2.3.3

- Signing in to one account no longer has to end the login of another. If you allow it, “Add another account” deletes Chrome's meta.com cookies right before the sign-in page opens. This needs access to meta.com. It is optional, and you are asked the first time you need it.
- If muse.ai has ended the login of an account, a click on that account opens a clean sign-in page for it.
- “Add another account” always opens a clean sign-in page. Until now, when the login of the account before had ended, some of its cookies stayed and were saved with the new account.
- A bar in the row of the account shows how far a switch has come.
- The version is shown at the top of the popup.

## 2.3.0

- At the bottom of the popup you can send an idea or a problem, rate the extension, and open the project on GitHub.
- The summary in the store and in Chrome's list of extensions also mentions the usage limit.

## 2.2.0

- The popup can warn you before a switch stops a task that Muse is doing in your own Chrome. It asks once whether you want that, and you can change it below the list.
- That warning needs a permission to see your tab groups. It is optional, and Chrome asks only if you choose the warning.

## 2.1.0

- The account whose limit resets soonest is at the top of the list. Untick "Soonest reset first" to use your own order.
- An account whose login has ended no longer keeps the usage of the others from being read.
- A switch no longer waits for a check of the usage.
- The reason why a switch failed stays visible when you sort the list.
- The notice after an update says exactly what goes on until you agree.

## 2.0.0

- Each account shows how much of its usage limit is left, when the limit resets and when this was checked.

## 1.5.1

- First version in the Chrome Web Store: switches the website and the Muse extension together, with encrypted logins.
