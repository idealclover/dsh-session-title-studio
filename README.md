<p align="center">
  <img src="./icon.svg" alt="Session Title Studio logo" width="96" height="96">
</p>

<h1 align="center">会话标题工坊 · Session Title Studio</h1>

<p align="center">
  <a href="./README.en.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  给 DeepSeek Harness 的对话起个好找的名字。
</p>

<p align="center">
  <a href="#compatibility"><img alt="支持 DSH 0.2、0.3 和 0.4" src="https://img.shields.io/badge/DSH-0.2%20%7C%200.3%20%7C%200.4-2563eb"></a>
  <a href="#compatibility"><img alt="实测 DSH 0.4.0-rc.1" src="https://img.shields.io/badge/Tested-0.4.0--rc.1-brightgreen"></a>
  <a href="https://www.npmjs.com/package/@idealclover/dsh-session-title-studio"><img alt="npm 版本" src="https://img.shields.io/npm/v/@idealclover/dsh-session-title-studio"></a>
  <a href="https://api.npmjs.org/downloads/point/last-month/@idealclover%2Fdsh-session-title-studio"><img alt="npm 近 30 天下载量" src="https://img.shields.io/npm/dm/@idealclover/dsh-session-title-studio"></a>
  <a href="./LICENSE"><img alt="MITNC-1.0 许可证" src="https://img.shields.io/badge/License-MITNC--1.0-blue"></a>
</p>

侧栏里有三条「帮我看下这个报错」。**上周解决登录问题的是哪一条？**

会话标题工坊会根据你后来聊的内容，给这些对话重新起名。下次再遇到 403，扫一眼侧栏就知道该点哪条了。

![整理效果示例：把「帮我看下这个报错」改为「修复登录回调 403」，手动命名的标题保持不变](./docs/images/before-after.zh.png)

## 旧对话太多，不想一条条改名

**先挑一条试试。** 在侧栏点这条对话旁的 **⋯ → 重新生成标题**，不用打开对话。你自己取的名字默认会保留，想换掉它需要再确认一次。

**批量改名**时，打开 **设置 → 会话标题工坊 → 维护**，选择 **全部对话（包含未加载历史）**，点 **批量重建标题…**。

这时你会看到待改名的对话清单和预计的模型调用次数，**还不会生成新标题**。你手动改过名字的对话，默认不在清单里。

看完清单再点 **确认重建**。中途可以停止，已经改好的标题会保留。哪条没改成功，就沿用原来的标题。

## 聊到一半换了话题，标题也会变吗？

会。比如你一开始问的是「怎么搭博客」，后来一直在查为什么域名打不开。等你停下来一会儿，工坊就可以把标题改成「排查博客域名解析失败」。

如果你只是补了一句「还是不行」，工坊通常会跳过这次更新。它在本地比较前后几条消息的用词，判断话题有没有变。你也可以让它每隔几轮检查一次，或者关掉自动刷新，只在需要时手动改。

| 方式 | 什么时候更新标题？ |
|---|---|
| DSH 默认 | 根据第一条消息起名，之后不再自动更新 |
| 官方「随对话更新的标题」 | 每收到一条新消息就尝试更新 |
| 会话标题工坊 | 先起一个标题，之后按你设的时间或轮数检查，再决定要不要改 |

## 标题能按我的习惯写吗？

比如你习惯看图标找对话，又想保留错误码，可以在 **设置 → 会话标题工坊 → 系统提示词** 里加一句：

> 用一个和话题相关的 Emoji 开头，后面用中文写清楚在解决什么问题。有错误码就保留。

这样生成的标题可能是「🔑 修复登录回调 403」或「📦 解决 npm 安装时的 ERESOLVE 冲突」。改设置只影响下次生成的标题，不会把旧对话全改一遍。

## 每发一条消息，都要调一次模型来起名吗？

不用。[判断话题有没有变](./docs/configuration.zh.md#drift)和[查看批量清单](./docs/configuration.zh.md#batch-rebuild)都不需要调用模型。只有生成标题时才需要。比如清单里有 20 条对话要改名，确认后预计会调用 20 次，模型服务重试另计。

起名时，工坊会把你发过的部分消息交给标题模型，不会改动聊天原文。你可以单独给标题选个便宜的模型，聊天还用原来的。你也可以规定每条对话每天最多自动改几次名、两次之间至少隔多久。

## 用 Together 调用其他内核，能在回复前看到标题吗？

可以。在 **设置 → 会话标题工坊** 里单独选一个[标题模型](./docs/configuration.zh.md#title-model)。新对话发出第一条消息后，工坊就能在 Codex 等外部内核处理请求的同时起名。如果 Together 的版本不支持发送前回调，工坊会等首轮回复结束再起名。

<details>
<summary>看看侧栏菜单和设置页</summary>

![侧栏会话菜单](./docs/images/session-menu.png)
![设置标题样式和模型](./docs/images/recipe.png)
![设置自动刷新的时间和次数](./docs/images/policy.png)
![设置如何判断话题变化](./docs/images/drift.png)

截图中的设置仅作示例。

</details>

<a id="compatibility"></a>

## 怎么安装？

**工坊 0.10.1 支持 DSH 0.2、0.3 和 0.4。** 各版本最低要求为 `0.2.1-rc.1`、`0.3.0-rc.1` 和 `0.4.0-rc.1`。本版已在 `0.3.0-rc.4` 和 `0.4.0-rc.1` 上做过回归测试。

在 DSH 里打开 **插件 → 添加插件 → 安装第三方插件**，粘贴下面的包名并安装：

```text
@idealclover/dsh-session-title-studio@0.10.1
```

如果你开了官方的「随对话更新的标题」，先关掉它，再启用 **会话标题工坊**。DSH 同一时间只能用一个插件起标题。如果市场还没同步，可以直接用 [GitHub 安装包](https://github.com/idealclover/dsh-session-title-studio/releases/download/v0.10.1/dsh-session-title-studio.tgz)。

启用后，在 **设置 → 会话标题工坊** 里调整选项。想知道某条对话为什么没改名？在这条对话的输入框里键入 `/`，选择 `title`，就能看到上次检查的结果。

[社区插件市场](https://awesome-dsh-plugin.com/zh/p/idealclover/dsh-session-title-studio/) · [npm](https://www.npmjs.com/package/@idealclover/dsh-session-title-studio) · [版本更新](https://github.com/idealclover/dsh-session-title-studio/releases/latest) · [详细设置说明](./docs/configuration.zh.md)

<details>
<summary>其他安装方式：社区市场、Git 或本地目录</summary>

在 DSH 里添加下面的社区插件索引，然后搜索 `dsh-session-title-studio`。该目录由社区维护，不代表官方认证。

```text
https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json
```

也可以在第三方插件安装框里直接粘贴 `git+https://github.com/idealclover/dsh-session-title-studio.git`。

本地开发时，先克隆仓库，再把 `pwd` 输出的完整目录粘贴到安装框。无需构建；如果 DSH 提示重启，请按提示操作。

```bash
git clone https://github.com/idealclover/dsh-session-title-studio.git
cd dsh-session-title-studio
pwd
```

</details>

**给 AI 助手：** 配置前先读[中文配置参考](./docs/configuration.zh.md)或 [English reference](./docs/configuration.md)。批量改名或覆盖用户手动设置的标题前，请分别征得用户确认。

<details>
<summary>开发与测试</summary>

```bash
npm test          # 运行测试
npm run check     # 语法检查 + 测试
```

在仓库根目录运行。没有安装 DSH 依赖时，Node 仍能测试标题格式和刷新规则，但会跳过依赖 DSH 的集成测试。

</details>

[MITNC-1.0](./LICENSE)
