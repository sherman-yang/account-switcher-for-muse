# Contributing

**English** | [简体中文](CONTRIBUTING.zh-CN.md)

Thank you for looking at this. You don't have to write code to help: an idea, a question or a clear report of a problem is just as useful.

## Ideas and problems

- [Suggest an idea](https://github.com/sherman-yang/account-switcher-for-muse/issues/new?template=idea.yml). Tell when you last needed it. That helps more than a finished solution.
- [Report a problem](https://github.com/sherman-yang/account-switcher-for-muse/issues/new?template=problem.yml).
- Ask or talk about anything else in the [discussions](https://github.com/sherman-yang/account-switcher-for-muse/discussions).

You can write in any language. Never include cookies, email addresses or other login data, also not in screenshots. If you found a security problem, don't describe it in public. Write to the contact address on the [store page](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken).

## Your first change

1. Pick a [good first issue](https://github.com/sherman-yang/account-switcher-for-muse/labels/good%20first%20issue), or something that annoys you. For a larger change, open an issue first, so that nobody works for nothing.
2. Fork the repository and load the `extension` folder in `chrome://extensions` with **Load unpacked**. There is no build step and nothing to install.
3. Change the code, and click the refresh button of the extension to try it.
4. Run the logic tests. They need Node.js 22 or later and take a few seconds:

   ```bash
   node --test tests/*.test.mjs
   ```

5. Open a pull request and say what changes for the user. Unfinished is fine, just say so.

The [README](README.md#development) describes the folders, the end-to-end checks and how to create the images.

## What makes a change easy to accept

- It does one thing.
- A fix has a test that fails without it.
- It sends no data to anyone, and needs no new permission. If it does need one, explain why.
- The README matches the new behavior. Leave the Chinese texts to me if you don't write Chinese.
