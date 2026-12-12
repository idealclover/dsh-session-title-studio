# 会话标题工坊：推广文案草稿

配图：[中文整理效果示例](../docs/images/before-after.zh.png) · [English example](../docs/images/before-after.en.png)。图中是虚构会话的整理前后对照，不是候选标题预览界面。

## 社区目录简介（替换现有条目的 description）

```yaml
description:
  en: Retitle historical chats in bulk after reviewing the target list and estimated request count, skip manually named chats by default, and use local topic detection to guide automatic title refreshes.
  zh: 批量整理历史会话标题，确认前可查看目标清单和预计请求数，默认跳过手动命名的会话。自动刷新时在本地判断话题变化。
```

## 社区短版

上周解决登录回调 403 的那段对话，侧栏里还叫「帮我看下这个报错」？

我做了个 DSH 插件「会话标题工坊」。点侧栏 **⋯ → 重新生成标题**，不用打开对话就能改一条。历史会话多的话，在设置里先看要改哪些、预计调几次模型，确认后再批量整理。手动起的名字默认保留。

之后聊到新话题，工坊会按你设的节奏在本地判断是否需要更新。判断和范围预览不调模型，生成标题才用模型，也可以单独选个便宜的。

开源仓库：https://github.com/idealclover/dsh-session-title-studio
安装：在「插件 → 添加插件 → 安装第三方插件」粘贴 `@idealclover/dsh-session-title-studio`。

## 长版 / V2EX 或 GitHub Discussion 草稿

### 标题

怎么找回那条「帮我看下这个报错」？给 DSH 做了个批量整理会话标题的插件

### 正文

假设侧栏里有三条「帮我看下这个报错」，一条解决了登录回调 403，一条修好了构建，另一条在查数据库超时。下次想找其中一个解决方案，还得挨个点开。

我做的 Session Title Studio（会话标题工坊）可以直接整理旧对话，也能让后续的标题跟着话题变。建议先试一条，再决定要不要处理历史记录。

**先试一条。** 在「设置 → 会话标题工坊」里选好语言和风格。比如给提示词加一句「用一个贴合主题的 Emoji 开头，接一个中文短标题，保留错误码」。回到侧栏，点会话的「⋯ → 重新生成标题」就能看效果。

**再整理历史。** 在「维护」里选「全部对话（包含未加载历史）」，点「批量重建标题…」。先看清单、跳过项和预计请求数，这一步不生成候选标题，也不调模型。确认后逐条处理，默认跳过手动起名的会话。中途可以停，已经改好的标题会保留。

**以后什么时候改？** 可以在空闲后、每 N 轮或定时检查，本地比较新旧消息的用词，减少同一话题下的重复请求。可以设自动刷新的最短间隔和每日上限，也可以只手动改。

生成标题会把抽取的用户消息发给标题模型，批量处理预计每条目标会话一次请求，服务重试另计。可以单独给标题选模型，不改主对话模型。生成失败保留旧标题，不改聊天原文。

项目与安装说明：https://github.com/idealclover/dsh-session-title-studio
发布包：https://github.com/idealclover/dsh-session-title-studio/releases/latest

你找旧会话时最想看到什么？项目名、错误码，还是最后的解决办法？欢迎分享你用得顺手的命名规则。

## English short version

Which “Can you check this error?” chat had the fix for that login callback 403?

I built Session Title Studio for DeepSeek Harness to make old chats easier to find. Try **⋯ → Regenerate title** on one sidebar entry, then review the target list and request estimate before retitling old chats in bulk. Manually named chats are skipped by default.

For ongoing conversations, local topic checks help avoid unnecessary refreshes. Checks and batch previews make no model calls. Generation sends sampled user messages to your chosen title model and may incur charges.

Source: https://github.com/idealclover/dsh-session-title-studio
Install: https://github.com/idealclover/dsh-session-title-studio/releases/latest
