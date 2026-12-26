# Muse Switcher

Chrome 插件：点一次账号名，muse.ai 普通标签页和 Muse 插件（Muse from Meta）一起换到这个账号。没有安装 Muse 插件时，只切换网页。

## 安装

1. 打开 `chrome://extensions`，开启右上角的"开发者模式"。
2. 点"加载已解压的扩展程序"，选择本项目里的 `extension` 文件夹。
3. 把 "Muse Switcher" 固定到工具栏。

修改代码后，在 `chrome://extensions` 里点这个插件的刷新按钮。

## 第一次使用

1. 打开 muse.ai。如果这个标签页用了 SessionShift，先在 SessionShift 里点 "Reset to default"。
2. 登录第一个账号，点插件图标，输入名称，点 "Save account"。
3. 点 "Add another account"，在打开的登录页登录第二个账号，再保存。更多账号重复这一步。

## 切换

点插件图标，再点账号名。muse.ai 标签页会自动刷新，如果用 Muse 插件，再按 Alt+Shift+C 重新打开侧边栏。

- 切换会中断 Muse 正在 Chrome 里执行的任务。
- 登录别的账号请用 "Add another account"。不要在网站上点退出，那可能让已保存的登录失效。
- 登录期间不要再打开别的 muse.ai 页面，否则登录页可能提示 "Your login session expired"，需要刷新后重试。
- 如果显示 "This account isn’t saved yet"，先看 muse.ai 网页上是哪个账号，再在 "Which account is this?" 下面点它的名称。选错会覆盖那个账号保存的登录。都不是，就起个新名称保存。
- 图标上出现红色 `!` 表示上一次操作失败，点开可以看到原因。

## 工作方式

Muse 插件用 Chrome 共享的 muse.ai cookie 登录，并把结果缓存在 `chrome.storage.session` 里。所以切换分两步：替换这些 cookie，再把 Muse 插件关闭后重新启用，清掉缓存。

muse.ai 随时会更换登录 cookie，所以插件用账号 ID 识别账号：cookie 与保存的不一致时，读取一次 muse.ai 首页，从中取出当前账号的 ID（`viewerId`），找到对应的账号并更新它保存的登录。账号 ID 在保存和切换时记下。

如果切换后发现保存的登录已经失效，而插件还没有这个账号的 ID，就把下一次登录对应到这个账号；如果 ID 属于另一个已保存的账号，则以 ID 为准。

点 "Add another account" 时，只在一个标签页打开登录页，其他 muse.ai 标签页会被卸载，点开时再重新加载。登录页会跳过建议账号列表；那份列表由 Muse 根据 Facebook、Instagram 和 Meta 的登录生成，插件不会改动它。

一次切换的顺序：

1. 识别当前登录的账号，确认它已经保存。没有保存就停止，不做任何改动。
2. 停止 muse.ai 页面的加载，更新当前账号保存的登录，并记下恢复所需的信息。
3. 关闭 Muse 插件，换成目标账号的 cookie，逐个核对，再读取账号 ID。
4. 换上目标账号自己的页面数据（localStorage），重新启用 Muse 插件（原本就停用或没有安装时跳过），刷新 muse.ai 标签页。

第 3 步更换 cookie 出错时会恢复原账号并显示原因。如果切换途中 Chrome 退出，下次启动时会自动恢复。

不会改动：SessionShift 的数据（`__ext_` 开头的条目）、其他网站的登录、Claude 和 Codex 插件。用 SessionShift 单独登录的 muse.ai 标签页会刷新，但账号不变。

## 登录信息

保存的登录在本机的 `chrome.storage.local` 里，没有加密。能读取这个 Chrome 配置文件夹的人或程序，就能使用这些登录。重启 Chrome 或更新插件不会丢失它们；移除插件，或者移动、重命名 `extension` 所在的文件夹，会丢失。插件只向 muse.ai 发送请求：读取首页，确认当前是哪个账号。

| 权限 | 用途 |
| --- | --- |
| `cookies`、`*://*.muse.ai/*` | 读取和替换 muse.ai 的登录，确认当前账号 |
| `management` | 重启 Muse 插件 |
| `scripting` | 在 muse.ai 页面里更换页面数据 |
| `storage`、`unlimitedStorage` | 在本机保存账号 |

## 限制

- 登录 cookie 的名称是 `hatch_sess`。如果 Muse 改了名称，插件会提示 "Not signed in to muse.ai"，不会保存错误的内容。
- 登录在服务器端失效时，切换后会看到登录页。重新登录即可，插件会按账号 ID 更新；认不出来时，再选择账号名称。
- 如果 Muse 改了首页，读不到账号 ID，插件就只能靠 cookie 识别账号，可能需要重新选择账号名称。
- 跳过建议账号列表依靠登录页的 `aymh_complete` 参数。如果 Muse 不再支持它，列表会重新出现，不影响登录。
- 在另一个窗口最前面的 muse.ai 标签页无法卸载，只会刷新，可能让登录页过期。登录前最好关掉它。
- IndexedDB 不会随账号切换。

## 测试

需要 Node.js 22 或更新版本。

```bash
node --test tests/switcher.test.mjs
```

```bash
node tests/e2e.mjs
```

```bash
node tests/e2e.mjs --without-muse
```

第一个测试逻辑和故障处理。第二个在 Chrome for Testing 里用临时配置和本地模拟的 muse.ai 实际切换，默认使用 Playwright 已下载的浏览器，也可以用 `CHROME=路径` 指定。第三个是没有安装 Muse 插件时的同一组检查。
