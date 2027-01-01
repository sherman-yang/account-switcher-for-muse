# Security

Account Switcher for Muse handles the logins of muse.ai accounts, so every report of a security problem is welcome.

## Report a problem in private

Use [Report a vulnerability](https://github.com/sherman-yang/account-switcher-for-muse/security/advisories/new) on GitHub. Only you and the maintainer can read it. You can write in any language, 中文也可以.

Please tell what somebody could do with the problem, the steps to see it, and the versions of the extension and of Chrome. Use made-up accounts, and never include real cookies or other login data. Don't describe the problem in an issue, a discussion or a review in the store before a fixed version is out.

## Which versions get fixes

Only the newest version in the [Chrome Web Store](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken). Chrome updates the extension by itself. If you installed it from source, get the latest code.

## What is known

The key that encrypts the saved logins is kept in the same Chrome profile. A person or program that can copy the whole profile may therefore be able to use the logins. The [README](README.md#privacy-and-security) explains what is saved, where, and who can read it.
