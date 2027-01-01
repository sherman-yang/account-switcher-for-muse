# Account Switcher for Muse

[![Chrome 应用商店](https://img.shields.io/chrome-web-store/v/dkbbjpmjhicnpilpefmabmigaamjpken)](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken)
[![许可证：MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) | **简体中文**

一个 Chrome 插件，点一下就能切换你的 [muse.ai](https://muse.ai) 账号，**网页和 Muse 插件（Muse from Meta）同时切换**，还会显示每个账号的剩余额度。

> 非官方项目，与 Meta 没有关联，也未获得 Meta 的认可或赞助。

**[从 Chrome 应用商店安装](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken)**，免费并开源。

<img src="assets/screenshot.png" alt="弹窗中有三个已保存的账号，以及各自的剩余额度" width="470">

## 功能

- **网页和 Muse 插件同时切换：** 点一下，所有普通 muse.ai 标签页和 Muse 插件就会换到同一个账号。
- **额度一目了然：** 查看每个账号还剩多少额度、什么时候重置。
- **没装 Muse 插件也能用：** 这时只切换网页。
- **按 ID 识别账号：** muse.ai 更新登录后，仍能对应到原来的账号。
- **安全切换：** 切换失败或中断时，会恢复到原来的账号。
- **保护正在运行的任务：** 如果切换会中断 Muse 正在你的 Chrome 里做的任务，可以先问你。
- **页面数据分开：** 每个账号保留自己的 muse.ai 页面数据。
- **自动排序：** 额度最快重置的账号排在最前面。也可以拖动成你自己的顺序。
- **只在本机并加密：** 保存的登录只留在你的电脑上，并用 AES-256 加密。没有服务器，也没有跟踪。

## 为什么不只切换单个标签页？

有些工具会给单个标签页单独的登录。而 Muse 插件使用的不是标签页的登录，而是整个浏览器的登录，所以会停留在原来的账号。

| | 只切换单个标签页的工具 | Account Switcher for Muse |
| --- | --- | --- |
| muse.ai 网页 | 一次一个标签页 | 所有普通标签页一起切换 |
| Muse 插件 | 停留在原来的账号 | 一起切换 |
| 在不同标签页同时使用两个账号 | 可以 | 不可以 |

## 环境要求

- Chrome 137 或更新版本
- 在标签页里使用 muse.ai、使用 Muse 侧边栏，或两者都用。在其中任意一处都可以登录账号

## 安装

### 从 Chrome 应用商店安装（推荐）

1. 在 Chrome 应用商店打开 [Account Switcher for Muse](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken)。
2. 点**添加至 Chrome**并确认。
3. 把插件固定到工具栏。

Chrome 会自动更新它。移除插件会删除已保存的账号。

### 从源代码安装

1. 下载本仓库，或者克隆：

   ```bash
   git clone https://github.com/sherman-yang/account-switcher-for-muse.git
   ```

2. 打开 `chrome://extensions`，开启**开发者模式**。
3. 点**加载已解压的扩展程序**，选择 `extension` 文件夹。
4. 把插件固定到工具栏。

更新时，先获取最新代码，再到 `chrome://extensions` 里点这个插件的刷新按钮。不要移除插件，也不要移动或重命名它的文件夹，否则已保存的账号会被删除。

两个版本同一时间只用一个。它们不共用已保存的账号，所以换用另一个版本后，需要重新保存账号。

## 使用

### 添加账号

1. 点插件图标，查看会保存哪些数据，然后点 **Agree and continue**。
2. 在普通标签页或 Muse 侧边栏里登录 muse.ai。如果你使用 SessionShift，先在这个标签页里点 "Reset to default"。
3. 点插件图标，输入名称，点 **Save account**。
4. 点 **Add another account**，回答关于[其他账号](#让其他账号保持登录)的提问，然后在打开的页面上登录下一个账号，同样保存。

### 切换

点插件图标，再点账号。在任何网页上都可以操作：

| 你在使用 | 切换后 |
| --- | --- |
| 标签页里的 muse.ai | muse.ai 标签页会打开该账号的主对话 |
| 只用 Muse 侧边栏 | 侧边栏会关闭，按 Alt+Shift+C 重新打开，就是该账号 |
| 两者都用 | 以上两项都会发生 |

**切换时 Muse 侧边栏会关闭，需要你重新打开：** 按 Alt+Shift+C，或点 Muse 插件的图标。Chrome 不允许一个插件打开另一个插件的侧边栏，所以无法自动打开。

**切换成功了？** 那就[给本仓库点个星](https://github.com/sherman-yang/account-switcher-for-muse)。GitHub 的很多排名取决于星数，每一颗都能帮助其他有两个 Muse 账号的人找到它。

### 避免任务被中断

如果 Muse 正在通过它的插件操作你本机的 Chrome，切换会中断该任务，而且无法恢复。弹窗会问你一次想怎么处理：

| 选择 | 结果 |
| --- | --- |
| **Ask me first**（先问我） | Chrome 会请你允许本插件查看标签页分组。之后，如果切换或 **Add another account** 会中断任务，弹窗会先提醒你。没有任务在运行时，直接切换 |
| **Always switch**（直接切换） | 立即切换账号，任务会被中断，不会提醒 |

以后随时可以用列表下方的 **Ask before stopping a Muse task** 更改。关闭后，这项权限会交还。Muse 插件已停用或没有安装时，不会显示这些内容，因为不会有任务被中断。

在 Muse 远程电脑上运行的任务不会因切换而中断。

### 让其他账号保持登录

在同一个 Chrome 里登录一个 muse.ai 账号，可能让另一个账号的登录失效。在我们的测试中，如果登录之前先删除 meta.com 的 cookie，就没有出现这种情况。本插件可以替你做这件事。第一次需要时，弹窗会问你一次：

| 选择 | 结果 |
| --- | --- |
| **Allow**（允许） | Chrome 会请你允许访问 meta.com。之后，本插件每次打开登录页之前都会删除它的 cookie。你也会因此退出 meta.com 上的网站 |
| **Continue without**（不允许，继续） | 立即打开登录页。之后你可能需要重新登录另一个账号 |

如果当时没有允许，点列表下方的 **Prevent this** 会再次询问。要收回这项权限，请在 `chrome://extensions` 里打开本插件的详情页。

普通切换从不删除这些 cookie。你自己在网站或侧边栏里登录时也不会删除，所以登录请用 **Add another account**。

### 查看额度

每个账号都有一个进度条和一段简短文字，例如 `72% left, 137.4 h, 3 h ago`：依次是剩余额度、距重置的时间，以及多久前检查的。鼠标指向账号可以看到准确时间。低于 20% 时进度条变为橙色。

只能检查当前登录的账号。检查发生在打开弹窗时（最多每分钟一次）和切换之后。其他账号显示上次的数字；如果你在别处使用它们，或者 Muse 正在为它们执行定时任务，这些数字可能已经过时。

| 文字 | 含义 |
| --- | --- |
| `reset, 30 h ago` | 上次检查之后额度已经重置。切换到该账号即可看到新数字 |
| `not checked` | 这个账号还没有检查过。切换到它一次即可 |
| `unavailable` | muse.ai 没有给出额度。切换功能照常使用 |

### 排序

**Soonest reset first**（最快重置的在前）默认选中。打开弹窗时会排序，读到当前账号的额度后再排一次。没有未来重置时间的账号排在最后：已经重置、还没检查或没有限额的。

取消勾选就使用你自己的顺序。用鼠标上下拖动账号，或选中一个非当前账号，按 Alt+↑ 或 Alt+↓。你的顺序会保存，以后每次取消勾选都会恢复。

### 注意事项

- 不要在网站上退出登录，那可能让保存的登录失效。请改用 **Add another account**。
- 登录时不要打开其他 muse.ai 页面，否则登录页可能提示 "Your login session expired"，需要刷新。
- 如果看到 "Couldn’t confirm your account"，说明 muse.ai 没有响应，或没有说明这是谁的登录。请重新打开弹窗。如果还是这样，先看 muse.ai 上显示的是哪个账号，再在 "Which account is this?" 下面点它的名称。选错会替换那个账号保存的登录。
- 如果看到 "This account isn’t saved yet"，给它起个名称并保存。如果 "Which account is this?" 下面列出了名称，而它就是其中之一，请改点那个名称。
- 移除当前登录的账号之前，先切换到另一个账号。否则要重新保存它，才能再切换。
- 要给当前登录的账号改名，先移除它，再马上用新名称保存。
- 图标上出现红色 `!` 表示上一次操作失败。打开弹窗可以看到原因。

## 常见问题

### 怎样在 Chrome 里切换多个 Muse 账号？

安装 Account Switcher for Muse，给每个账号起个名称并保存一次，以后点名称就能切换。muse.ai 标签页和 Muse 插件会一起换到该账号，不需要退出登录。见[使用](#使用)。

### 为什么 Muse 插件还停留在原来的账号？

Muse 插件用整个 Chrome 共享的 muse.ai cookie 登录，然后记住这个账号。我们测试过：只更换登录 cookie，插件会一直停留在原来的账号，直到重启。而给单个标签页单独登录的工具，根本不会改变共享的 cookie。所以本插件会替换这些 cookie，并重启 Muse 插件。

### 能看到 Muse 额度还剩多少吗？

Account Switcher for Muse 会显示每个已保存的账号还剩多少额度、什么时候重置，以及何时检查的。只能检查当前登录的账号，其他账号显示上次的数字。

### 切换会中断 Muse 正在做的任务吗？

只有 Muse 正在通过它的插件操作你本机的 Chrome 时才会。你可以选择在中断之前先提醒。在 Muse 远程电脑上运行的任务不会因切换而中断。

### 为什么要重新登录某个账号？

muse.ai 已经让它保存的登录失效了。在同一个 Chrome 里登录另一个账号时，可能出现这种情况。点这个账号，在打开的页面上登录即可。如果没有打开登录页，就点 **Add another account**，在那里登录它，保存的登录会随之更新。如何避免，见[让其他账号保持登录](#让其他账号保持登录)。

### 我的登录保存在哪里？

只保存在你电脑上的 Chrome 里，并用 AES-256 加密。没有服务器，开发者也不会收到。密钥存放在同一个 Chrome 配置文件里，所以不要在共用的电脑上使用。

### 能同时使用两个 Muse 账号吗？

要同时使用两个 Muse 账号，请用两个 Chrome 配置文件，各自登录。使用 Account Switcher for Muse 时，所有普通 muse.ai 标签页和 Muse 插件同一时间使用一个账号。

## 工作原理

Muse 插件用 Chrome 共享的 muse.ai cookie 登录，并缓存结果。所以切换时要替换这些 cookie，再重启 Muse 插件：

1. 识别当前账号，确认它已经保存。如果没有保存就停止，不做任何改动。
2. 停止 muse.ai 页面，再确认一次当前账号。更新它保存的登录，并记下撤销切换所需的信息。
3. 关闭 Muse 插件，放入新账号的 cookie，逐个核对，并读取账号 ID。如果迟到的响应又换回了原来的账号，就再试一次。
4. 更换页面数据（localStorage），重新启用 Muse 插件，并在 muse.ai 标签页里打开 muse.ai 首页。space 和对话只属于一个账号，所以新账号打不开原来的页面。如果 Muse 插件原本就停用或没有安装，则不做处理。

如果第 3 步失败，会恢复原来的账号，标签页留在原页面，并显示原因。如果切换途中 Chrome 退出，下次启动时会撤销这次切换。

**账号 ID。** muse.ai 随时可能更换登录 cookie。当 cookie 与保存的登录不一致时，插件会读取一次 muse.ai 首页，从中取出账号 ID（`viewerId`）。如果保存的登录已失效，而该账号还没有 ID，2 分钟内的下一次登录会对应到这个账号，除非它的 ID 属于另一个已保存的账号。无法确认账号时，不会改动任何保存的登录，而是在弹窗里询问你。

**页面数据。** 先保存原账号的页面数据，再放入新账号的。这需要一个已加载的 muse.ai 页面。如果没有，而 Muse 插件已启用，本插件的隐藏页面就会短暂加载一个很小的页面（`robots.txt`），因为侧边栏使用同一份页面数据。没有 Muse 插件时，则等下一个页面加载时再做。

**额度。** 本插件的隐藏页面会加载 muse.ai 的 `robots.txt`，并调用网站设置页所用的同一个函数（`fetchSubscriptionAction`）。这个函数的 ID 会随网站新版本改变。插件会在网站的公开代码里查找它，只当作文本读取，从不运行。如果期间登录了另一个账号，就丢弃结果；读不到的数字绝不估算。切换优先：还没有发出请求的检查会被取消。

**Muse 的任务。** Muse 插件会把它操作的标签页放进一个标签页分组。分组标题以任务状态符号开头（未完成时是 ⏳ ▶️ ⏸️，结束后是 ✅ ❌ ⏹️），以一个看不见的标记结尾。如果你选了 **Ask me first**，点账号或 **Add another account** 时，弹窗会读取标签页分组的标题，发现未完成的任务就提醒你。如果 Chrome 没有给出标题，也会提醒你。

**登录。** Add another account 会在一个标签页里打开登录页，并卸载其他 muse.ai 标签页，等你打开时再加载。登录页会跳过建议账号列表。这份列表由 Muse 根据你的 Facebook、Instagram 和 Meta 登录生成，本插件不会改动它。打开之前会先清除 muse.ai 的 cookie，如果你允许，也会清除 meta.com 的。如果无法删除，就不会打开登录页，弹窗会说明原因。点一个登录已被 muse.ai 删除的账号时，打开的也是这个页面。

**不会改动：** SessionShift 的数据（以 `__ext_` 开头的条目）、其他插件，以及其他网站的登录（如果你允许了，meta.com 的登录除外）。使用独立 SessionShift 登录的 muse.ai 标签页账号不变。它会重新加载同一页面；如果显示的正是你要切走的账号，则打开首页。

## 隐私与安全

另见[隐私政策](PRIVACY.zh-CN.md)。

- **你的同意：** 在弹窗里同意之前，不会读取或保存任何内容。如果插件以后要处理其他数据，弹窗会再次询问。在你同意之前，不会读取新的数据；你之前同意过的部分会继续：已保存的登录和页面数据仍会保持更新。
- **标签页分组：** 只有选了 **Ask me first** 才会读取标题，而且只在你切换或添加另一个账号的那一刻读取，从不保存。
- **meta.com 的 cookie：** 只有你允许了才会查找，而且只是为了在登录之前删除它们，从不保存或发送。
- **保存什么：** 你输入的名称、账号 ID、muse.ai cookie、muse.ai 页面数据，以及每个账号的额度和检查时间。
- **存在哪里：** 你电脑上的 `chrome.storage.local`。重启和更新插件后仍会保留，移除插件时会删除。
- **加密：** 所有内容都用 AES-256-GCM 加密。密钥在你的电脑上生成，代码无法导出。它存放在插件的 IndexedDB 里，位于同一个 Chrome 配置文件中，所以能复制你整个配置文件的人或程序，仍可能使用保存的登录。不要在共用的电脑上使用本插件。
- **如果密钥丢失或损坏：** 弹窗会提示，并且不做任何改动。这时无法恢复已保存的账号，需要移除插件，重新添加，再重新保存账号。
- **Chrome 里谁能读取：** 只有本插件的后台和弹窗，网页里的脚本不能读取。
- **网络：** 本插件只连接 muse.ai。它读取首页，确认当前登录的是哪个账号，在标签页里打开首页或登录页，在隐藏页面里加载 `robots.txt`，并查询该账号的额度。

| 权限 | 用途 |
| --- | --- |
| `cookies`、`*://*.muse.ai/*` | 读取和替换 muse.ai 的登录，识别账号 |
| `management` | 查看 Muse 插件是否已安装并启用，以及重启它 |
| `scripting` | 在 muse.ai 页面里更换页面数据 |
| `offscreen` | 在隐藏页面里查询额度；没有打开 muse.ai 标签页时，也在那里更换页面数据 |
| `storage`、`unlimitedStorage` | 在你的电脑上保存账号 |
| `tabGroups`（可选） | 发现 Muse 正在你的 Chrome 里做的任务。只有选择 **Ask me first** 时，Chrome 才会询问你 |
| `*://*.meta.com/*`（可选） | 在登录之前删除 meta.com 的 cookie。只有选择 **Allow** 时，Chrome 才会询问你 |

## 限制

- 本插件依赖 muse.ai 未公开的细节，这些细节随时可能变化：
  - 登录 cookie 的名称是 `hatch_sess`。如果名称变了，弹窗会显示 "Not signed in to muse.ai"，不会保存错误的内容。
  - 如果无法从首页读取账号 ID，每次 cookie 更换后都要重新选择账号名称。
  - 额度来自网站的内部函数。如果它变了，额度会缺失，或一直显示旧的检查时间，但切换仍然正常。
  - 登录页依靠 `aymh_complete` 参数跳过建议账号。如果它不再有效，列表会重新出现，但仍可登录。
  - 正在运行的任务是通过 Muse 标签页分组的标题发现的。如果它变了，就不会提醒。刚开始、还没有标签页的任务也发现不了。
- 保存的登录在服务器端失效后，需要重新登录。之后保存的登录会随之更新。
- 登录一个账号如何让另一个账号的登录失效，没有公开说明。在我们的测试中，删除 meta.com 的 cookie 可以避免，但 Meta 随时可能改变这一点。
- 如果 muse.ai 标签页在另一个窗口的最前面，Chrome 无法卸载它，只会重新加载，这可能让登录页过期。登录前请关掉它。
- 如果你在 muse.ai 上退出并登录另一个账号，它的页面数据会在下次加载 muse.ai 标签页时更换。如果是在侧边栏里这样做，又没有 muse.ai 标签页，就要等到下次切换时才更换。在此之前两个账号共用原账号的页面数据，这些数据之后仍归原账号。使用 **Add another account** 可以避免这种情况。
- 被 Chrome 卸载的 muse.ai 标签页会保留原地址。如果那是其他账号的 space，打开时会显示 "Space isn’t available yet"。
- muse.ai 的 IndexedDB 数据不会随账号切换。
- 1.4.0 之前的版本保存的账号会在第一次启动时加密。Chrome 可能会在自己的文件里保留旧的可读副本，直到它自行清理。1.4.0 之前的版本无法读取加密后的账号。

## 版本

每个版本的新内容见[更新日志](CHANGELOG.zh-CN.md)。

## 开发

本插件是纯 JavaScript，没有构建步骤。

| 路径 | 内容 |
| --- | --- |
| `extension/` | 插件本身：后台、切换逻辑、额度、运行中任务的提醒、加密和弹窗 |
| `tests/` | 逻辑测试和端到端检查 |
| `assets/` | 图标源文件和截图 |
| `store/` | Chrome 应用商店的介绍资料、图片，以及生成图片和 ZIP 文件的脚本 |

测试需要 Node.js 22 或更新版本。端到端检查还需要 `openssl` 和 Chrome for Testing，默认使用 Playwright 下载的浏览器（`npx playwright install chromium`），也可以用 `CHROME=/path/to/browser` 指定。检查使用临时配置和本地模拟的 muse.ai，不会用到你自己的账号。

逻辑、额度、运行中的任务、加密、故障情况和 Chrome 应用商店的规定：

```bash
node --test tests/*.test.mjs
```

每个 pull request 和每次推送到 `main` 时，GitHub 都会运行这些测试。

端到端检查：

```bash
node tests/e2e.mjs
```

没有安装 Muse 插件时的端到端检查：

```bash
node tests/e2e.mjs --without-muse
```

为节省时间，可以把端到端检查分成两部分，各在一份仓库副本里运行：`--no-panel` 跳过侧边栏，`--panel` 只检查侧边栏。

生成商店页面和本页的图片，每次界面有变化后都需要运行。需要 Playwright 的无界面浏览器（`npx playwright install chromium`）：

```bash
node store/render-images.mjs
```

生成 Chrome 应用商店用的 ZIP 文件，保存在 `dist/`：

```bash
store/package.sh
```

## 支持这个项目

- 给本仓库点个星，让更多人找到它。
- 在 Chrome 应用商店[评分，并如实写下评价](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken/reviews)。
- 在[讨论区](https://github.com/sherman-yang/account-switcher-for-muse/discussions)讨论想法，并投票决定下一步做什么。
- 有问题、故障、反馈或想法，请写在[商店的“支持”区](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken/support)。
- 把[商店页面](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken)分享给朋友。

## 改成你自己的

欢迎 fork，随意修改。MIT 许可证允许这样做，用在你自己的产品里也可以。如果想用于别的网站，请从 Muse 专用的部分开始：

| 部分 | 位置 |
| --- | --- |
| 网站和它的登录 cookie | `extension/switcher.js` 里的 `HOST` 和 `SESSION_COOKIE`，`extension/manifest.json` 里的 `host_permissions` 和 `content_scripts`，`extension/offscreen.html` 里的框架 |
| 登录页，以及如何识别账号 | `extension/switcher.js` 里的 `SIGN_IN_URL` 和 `VIEWER_ID` |
| 需要重启的插件 | `extension/switcher.js` 里的 `MUSE_EXTENSION_ID` |
| 额度 | `extension/usage.js`，以及 `extension/switcher.js` 里的 `USAGE_ACTION` |
| 运行中任务的提醒 | `extension/muse-tasks.js` |
| 登录之前删除的 cookie | `extension/meta-login.js` |

切换失败后恢复原账号、加密（`extension/vault.js`）和弹窗基本不依赖 Muse。请先阅读对方网站的条款，并给你的版本取自己的名称、换自己的图标。

用它做出了什么？欢迎在 [Show and tell](https://github.com/sherman-yang/account-switcher-for-muse/discussions/categories/show-and-tell) 里展示。

## 参与贡献

欢迎任何想法、问题和 pull request，第一次参与也没关系。[贡献指南](CONTRIBUTING.zh-CN.md)会告诉你怎样在几分钟内开始。小任务带有 [good first issue](https://github.com/sherman-yang/account-switcher-for-muse/labels/good%20first%20issue) 标签。

- [提一个想法](https://github.com/sherman-yang/account-switcher-for-muse/issues/new?template=idea.yml)
- [报告问题](https://github.com/sherman-yang/account-switcher-for-muse/issues/new?template=problem.yml)

不要在 issue 里附上 cookie 或其他登录数据。安全问题请[私下报告](SECURITY.md)。

## 许可证

本项目以 [MIT 许可证](LICENSE)发布。

Muse、Meta、Facebook 和 Instagram 是 Meta 的商标，这里仅用于说明本插件配合哪些产品使用。其他名称归各自所有者所有。
