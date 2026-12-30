<p align="center">
  <img src="./icon.svg" alt="Session Title Studio logo" width="96" height="96">
</p>

<h1 align="center">Session Title Studio</h1>

<p align="center">
  <strong>English</strong> · <a href="./README.md">简体中文</a>
</p>

<p align="center">
  Give your DeepSeek Harness chats names you can find again.
</p>

<p align="center">
  <a href="#compatibility"><img alt="Supports DSH 0.2, 0.3 and 0.4" src="https://img.shields.io/badge/DSH-0.2%20%7C%200.3%20%7C%200.4-2563eb"></a>
  <a href="#compatibility"><img alt="Tested on DSH 0.4.0-rc.1" src="https://img.shields.io/badge/Tested-0.4.0--rc.1-brightgreen"></a>
  <a href="https://www.npmjs.com/package/@idealclover/dsh-session-title-studio"><img alt="npm version" src="https://img.shields.io/npm/v/@idealclover/dsh-session-title-studio"></a>
  <a href="https://api.npmjs.org/downloads/point/last-month/@idealclover%2Fdsh-session-title-studio"><img alt="npm downloads in the last 30 days" src="https://img.shields.io/npm/dm/@idealclover/dsh-session-title-studio"></a>
  <a href="./LICENSE"><img alt="MITNC-1.0 license" src="https://img.shields.io/badge/License-MITNC--1.0-blue"></a>
</p>

Three chats in your sidebar are called “Can you check this error?” **Which one had the fix for last week’s login bug?**

Session Title Studio uses what you wrote later in each chat to give it a more specific title. The next time you hit a 403, you can spot the right conversation without opening all three.

![Example: three identical titles now distinguish a login error, a build failure and a database timeout. A manually named chat keeps its title.](./docs/images/before-after.en.png)

## How do I clean up old titles?

**Try one first.** In the sidebar, choose **⋯ → Regenerate title** next to a chat. You don’t need to open it. If you named that chat yourself, Studio asks before replacing your title.

**For a whole batch**, open **Settings → Title Studio → Maintenance**, choose **All conversations (including unloaded history)**, then click **Rebuild titles…**.

You’ll see which chats would change and how many model requests to expect. Chats you named yourself are skipped by default. **No new titles have been generated yet.** Click **Confirm rebuild** when you’re ready. You can stop partway through and keep the changes already made. If a request fails, that chat keeps its old title.

## What if the conversation changes direction?

Say you start by asking how to set up a blog, then spend the next few turns troubleshooting DNS. After you pause, Studio can update the title to “Fix DNS resolution for the blog.”

A follow-up like “Still not working” usually won’t trigger a rewrite. Studio compares the wording of recent messages with earlier ones on your device. You can have it check every few turns, or turn off automatic refreshes and update titles yourself.

| Option | When does the title change? |
|---|---|
| DSH default | Once, based on your first message. |
| Official “Refresh titles as you chat” | Tries to update after each new message. |
| Session Title Studio | Names the chat up front, then checks whether it needs a new title on your schedule. |

## Can I use my own naming style?

If you skim the sidebar for icons and error codes, try adding this to **Settings → Title Studio → System prompt**:

> Start with one relevant emoji. Name the problem in a few words and keep any error codes.

You might get “🔑 Fix login callback 403” or “📦 Resolve npm ERESOLVE conflict.” Changing the prompt affects the next title Studio generates. It won’t rename your existing chats all at once.

## How many model calls does this take?

[Reviewing a batch](./docs/configuration.md#batch-rebuild) and [checking for topic changes](./docs/configuration.md#drift) take no model calls. **Generating a title does.** If the list shows 20 chats to rename, expect about 20 requests after you confirm, plus any retries by the provider.

Studio sends a selection of your messages to the title model. Your original chat stays intact. You can choose a less expensive model for titles without changing your chat model, set a minimum time between automatic updates and cap them per chat per day.

## Can I see a title before Together finishes replying?

Yes. Choose a separate [title model](./docs/configuration.md#title-model) in **Settings → Title Studio**. When you send the first message in a new chat, Studio generates a title while Codex or another external harness works on the reply. On Together versions without a pre-send hook, Studio waits until the first reply finishes.

<details>
<summary>See the sidebar menu and settings</summary>

![Sidebar menu](./docs/images/session-menu.png)
![Title style and model](./docs/images/recipe.png)
![Automatic update schedule and limits](./docs/images/policy.png)
![Topic change detection](./docs/images/drift.png)

The screenshots show example settings, not necessarily the defaults.

</details>

<a id="compatibility"></a>

## Installation

**Studio 0.10.1 supports DSH 0.2, 0.3 and 0.4**, starting at `0.2.1-rc.1`, `0.3.0-rc.1` and `0.4.0-rc.1` respectively. We ran regression tests for this release on `0.3.0-rc.4` and `0.4.0-rc.1`.

In DSH, open **Plugins → Add plugin → Install a third-party plugin** and paste this package name:

```text
@idealclover/dsh-session-title-studio@0.10.1
```

If you use **Refresh titles as you chat**, turn it off before enabling **Session Title Studio**. DSH can use only one title provider at a time. If the catalog is behind, use the [GitHub package](https://github.com/idealclover/dsh-session-title-studio/releases/download/v0.10.1/dsh-session-title-studio.tgz).

Open **Settings → Title Studio** to customize it. Wondering why a particular title hasn’t changed? Type `/` in that chat and select `title` to see the result of the last check.

[Community marketplace](https://awesome-dsh-plugin.com/p/idealclover/dsh-session-title-studio/) · [npm](https://www.npmjs.com/package/@idealclover/dsh-session-title-studio) · [Release notes](https://github.com/idealclover/dsh-session-title-studio/releases/latest) · [Settings guide](./docs/configuration.md)

<details>
<summary>Other installation options: community marketplace, Git or local folder</summary>

Add this community index to DSH and search for `dsh-session-title-studio`. A community listing is not official certification.

```text
https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json
```

You can also paste `git+https://github.com/idealclover/dsh-session-title-studio.git` into the third-party plugin installer.

For local development, clone the repository and paste the absolute path printed by `pwd` into the installer. No build is required. Restart DSH if prompted.

```bash
git clone https://github.com/idealclover/dsh-session-title-studio.git
cd dsh-session-title-studio
pwd
```

</details>

**For AI assistants:** Read the [configuration reference](./docs/configuration.md) or [简体中文参考](./docs/configuration.zh.md) before changing settings. Get the user’s consent before a batch rebuild and separate consent before replacing manually named titles.

<details>
<summary>Development and tests</summary>

```bash
npm test          # Run tests
npm run check     # Check syntax and run tests
```

Run these in the repository root. Without DSH dependencies, Node can still test formatting and refresh rules, but skips the integration tests that require DSH.

</details>

[MITNC-1.0](./LICENSE)
