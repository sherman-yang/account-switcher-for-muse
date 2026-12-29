# 参与贡献

[English](CONTRIBUTING.md) | **简体中文**

谢谢你来看这个项目。不写代码也能帮忙：一个想法、一个问题，或一份清楚的故障说明，都同样有用。

## 想法和问题

- [提一个想法](https://github.com/sherman-yang/account-switcher-for-muse/issues/new?template=idea.yml)。请说说你上次什么时候需要它，这比完整的解决方案更有帮助。
- [报告问题](https://github.com/sherman-yang/account-switcher-for-muse/issues/new?template=problem.yml)。
- 其他任何事都可以在[讨论区](https://github.com/sherman-yang/account-switcher-for-muse/discussions)提问或聊。

用任何语言写都可以。不要附上 cookie、邮箱地址或其他登录数据，截图里也不要有。如果发现安全问题，请不要公开描述，写信到[商店页面](https://chromewebstore.google.com/detail/account-switcher-for-muse/dkbbjpmjhicnpilpefmabmigaamjpken)上的联系地址。

## 你的第一次改动

1. 选一个 [good first issue](https://github.com/sherman-yang/account-switcher-for-muse/labels/good%20first%20issue)，或者改一个让你觉得麻烦的地方。改动较大时，请先开一个 issue，以免白忙。
2. Fork 本仓库，在 `chrome://extensions` 用 **Load unpacked** 加载 `extension` 文件夹。没有构建步骤，也不用安装任何东西。
3. 修改代码，点插件的刷新按钮试用。
4. 运行逻辑测试。需要 Node.js 22 或更新版本，几秒钟就能完成：

   ```bash
   node --test tests/*.test.mjs
   ```

5. 提交 pull request，说明对用户来说有什么变化。没做完也可以，注明就行。

[README](README.zh-CN.md#开发) 介绍了各个文件夹、端到端检查，以及怎样生成图片。

## 什么样的改动容易被接受

- 只做一件事。
- 修复问题时，附上一个没有这个修复就会失败的测试。
- 不向任何人发送数据，也不需要新的权限。如果确实需要，请说明原因。
- README 与新的行为一致。不会写英文没关系，英文部分可以留给我。
