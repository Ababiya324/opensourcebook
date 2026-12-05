[English](README.md) | 简体中文

# Open Sourcebook

**开源的 NotebookLM（现名 Gemini Notebook）替代品，还能生成讲解视频。**

读懂你要读的，讲清你所知道的。

<img src="docs/media/readme-front-door.gif" alt="A PDF goes in, a drawn explainer video comes out" width="100%">

**下载：** [Mac (Apple Silicon)](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-mac-arm64.dmg) · [Windows (beta)](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-win-x64.exe) · [Linux (beta)](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-linux-x64.AppImage) · [官网](https://opensourcebook.app)

如果觉得有用，点个 star 能帮更多人发现它。

https://github.com/user-attachments/assets/223dd11c-845d-4b7c-bb9a-24111f6be054

**产品导览，1 分 40 秒。**

## 用 Open Sourcebook 做出来的视频

下面每个视频都由应用根据其下方列出的资料自动生成，旁白也是它自己配的。

| 纪录片 | 白板 | 扁平插画 | 蓝图 |
|---|---|---|---|
| <video src="https://github.com/user-attachments/assets/ba3a50a7-d393-449d-ba6a-7f57d4d87773" controls muted width="180"></video> | <video src="https://github.com/user-attachments/assets/a48a3438-e2d1-481c-96f0-f124c3d3cc52" controls muted width="180"></video> | <video src="https://github.com/user-attachments/assets/f276b636-a56f-4ec8-a247-6cc7b83c6b97" controls muted width="180"></video> | <video src="https://github.com/user-attachments/assets/8932c478-4290-49fd-9992-8c1769c04f7a" controls muted width="180"></video> |
| **1919 年波士顿糖蜜洪灾。** 来自三篇 Wikipedia 文章。 | **心脏的电信号如何让它跳动。** 来自 OpenStax 教材中的两页。 | **指数基金是怎么运作的。** 来自 Investor.gov 的两个页面。 | **自注意力：每个词都要权衡其他所有词。** 来自论文《Attention Is All You Need》的 PDF。 |

视频放不出来？可以直接下载：[产品导览](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/download/v0.3.0/tour-v7-cinetic.mp4)、[15 秒短片](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/download/v0.3.0/tour-v7-doomscroll.mp4)、[纪录片](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/download/v0.3.0/made-molasses-flood-documentary.mp4)、[白板](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/download/v0.3.0/made-heart-signal-whiteboard.mp4)、[扁平插画](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/download/v0.3.0/made-index-fund-flat.mp4)、[蓝图](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/download/v0.3.0/made-self-attention-blueprint.mp4)。

## 这是什么

备考 · 啃一堆论文 · 带新同事快速上手 · 把一本手册变成大家愿意看的东西。

把你的 PDF、笔记、幻灯片、论文、代码仓库和链接加进来，Open Sourcebook 会把它们做成一段逐个场景手绘的短讲解视频，还能生成闪卡、测验、学习指南、音频和问答。每一处引用都会逐字对照你的原始资料进行核验。

免费且开源。它运行在你自己的电脑上，用的是你已有的 AI 订阅（Claude、ChatGPT、Gemini、Cursor、GitHub Copilot 等），也可以通过 OpenCode 使用 API key，你的文件始终留在你的电脑上。

官网：[opensourcebook.app](https://opensourcebook.app)

## 你能得到什么

| | |
|---|---|
| **为你的资料量身绘制的讲解视频** | 每个场景都围绕一个知识点来设计，动起来像动态图形，而不是幻灯片翻页。Agent 在制作过程中会查看自己渲染出的画面并修正问题，成片在交给你之前，还会由一个全新的“观众”再审一遍。自带字幕；设置好声音后，还有旁白、音乐和音效。 |
| **四种风格，时长最长 30 分钟** | 白板、蓝图、扁平插画和纪录片，每种风格都有自己独立的空间、镜头和转场，由画面本身来挑选。可以要 30 秒的短片，也可以要一段完整讲解，或者让时长随资料内容而定。 |
| **用你的订阅，或者用 API key** | 直接用你已有的 AI 订阅，不管是 Claude、ChatGPT、Gemini、Cursor 还是 GitHub Copilot，都不需要 API key。用 key 也可以，通过 OpenCode 接入任意服务商，它就能跑通所有功能，包括视频。 |
| **九个 Agent，支持它们提供的任意模型** | Claude Code、Codex、OpenCode、Cursor、Antigravity、GitHub Copilot、Gemini CLI、Qwen Code 和 Mistral Vibe。每类内容由谁来做、用哪个模型、推理强度多少，都可以自己选。 |
| **一句话生成一整套** | “帮我准备周五的考试”或者“让新同事尽快看懂这份运维手册”，会变成一份按顺序排好的计划，包含视频、闪卡、测验、音频和学习指南。先看一遍，改一改，再开始。 |
| **会回来找你的闪卡** | 九种卡片，从填空到看图标注都有。答错的卡片会在本轮再次出现，之后几天也会继续出现，直到你记住为止。 |
| **连解题过程一起批改的测验** | 选择题、分步骤的计算题、排序题、配对题，还有在图上画线的题。可以只做三道题，也可以来一场计时模拟考。 |
| **几乎支持所有资料来源** | PDF、幻灯片、Word、Excel 和 EPUB 文件，扫描件和笔记照片（文字在你的电脑上本地识别），网页、YouTube 和播客，通过 DOI、arXiv id 或 Zotero 导入的论文，GitHub 仓库、代码和 notebook，订阅源、邮件，以及导出的笔记和聊天记录。也可以直接打开一个文件夹，内容会保持同步。 |
| **可以核查的答案** | 每一处引用都会逐字对照原始资料进行核验，点开就能跳到对应的原文段落（[核验机制说明](docs/guide/cite-checking.md)）。 |
| **声音** | 可以用语音服务的 key，也可以用在你电脑上本地运行的免费语音，有 28 种英文声音可以试听挑选。 |
| **音频、学习指南和思维导图** | 一段带你过一遍资料的语音讲解，每个论点都附引用、可以留着复习的笔记，以及在聊天中画出的资料核心思想导图。 |
| **随时追问** | 针对视频里的某个瞬间、某张卡片或某道测验题提问，或者直接说“再短一点”。视频中的单个场景也可以根据一条备注重新生成。 |
| **手机上也能看** | 扫一下二维码，同一 Wi-Fi 下的手机就能打开你的项目，所有生成的内容会变成一条可以刷的信息流。 |
| **完全属于你** | 它运行在你自己的电脑上，文件留在本地，代码以 MIT 协议开源。有新版本时，应用会提示你，点一下按钮就能自动更新。 |

每项功能的详细说明以及怎么提需求：[`docs/USING.md`](docs/USING.md)。哪些功能经过了真实运行、哪些还比较粗糙：[`docs/LIMITS.md`](docs/LIMITS.md)。

## 安装

下载桌面应用（[更新内容](docs/RELEASES.md)）：

| [Mac (Apple Silicon)](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-mac-arm64.dmg) | [Windows (beta)](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-win-x64.exe) | [Linux (beta)](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-linux-x64.AppImage) |
|---|---|---|

应用目前还没有签名。在 Mac 上，如果提示 Apple 无法验证，请打开“系统设置 › 隐私与安全性”，选择“仍要打开”；在 Windows 上，选择“更多信息 › 仍要运行”。各系统（包括 Linux）的详细步骤：[`docs/guide/desktop-app.md`](docs/guide/desktop-app.md)。

也可以用一行命令安装。在 Mac 或 Linux 上，把下面这行粘贴到终端：

```bash
curl -fsSL https://opensourcebook.app/install | sh
```

在 Windows 上，粘贴到 PowerShell：

```powershell
irm https://opensourcebook.app/install.ps1 | iex
```

这行命令会把 Open Sourcebook 下载到你主目录下的 `.opensourcebook` 文件夹中，全程不会要你输入密码，几分钟后会在浏览器中打开。你的项目和设置与程序本身分开存放，位于应用数据文件夹（Mac 上是 `~/Library/Application Support/Open Sourcebook`），桌面应用和克隆仓库运行时用的都是这同一个文件夹，所以数据不会分散在两处。你需要自己装好一个 Agent 并正常登录：Claude Code 配 Claude 订阅、Codex 配 ChatGPT 订阅、Antigravity 配 Google 订阅，或者 Cursor、GitHub Copilot、OpenCode。不需要 API key，当然用 key 也可以（[`docs/INSTALL.md`](docs/INSTALL.md#an-api-key-instead-of-a-plan)）。视频和音频用的声音需要单独设置：可以用语音服务的 key，也可以用在你电脑上本地运行的免费语音（[`docs/VOICE.md`](docs/VOICE.md)）。

Open Sourcebook 是在 Mac 上开发和使用的，安装流程在 Mac 上用本地文件测试过，还没有通过公开地址测试。Linux 和 Windows 的安装命令已经写好，但尚未验证。详情见：[`docs/INSTALL.md`](docs/INSTALL.md)。

## 做出你的第一个视频

1. Open Sourcebook 会在浏览器中打开一个简短的设置流程：先连接你已有的 Agent，再选一个声音，或者先跳过。
2. 点击“新建项目”，打开一个文件夹，或者选择文件和链接：一份 PDF、你的笔记、幻灯片、一篇论文或一个代码仓库。
3. 在项目的聊天框里，用你自己的话提要求：“根据第 7 章做一个讲三羧酸循环原理的短视频”、“讲解一下这篇论文的方法”，或者“做一个 2 分钟的视频，带新同事过一遍这份运维手册”。随后会弹出一个已经填好的表单。
4. 点击表单上的按钮。一个视频需要几分钟起，具体取决于你选的模型；生成期间你可以继续使用 Open Sourcebook。

## 支持的 Agent

| Agent | 运行方式 | 聊天 | 闪卡、测验、音频和学习指南 | 视频 |
|---|---|---|---|---|
| Claude Code | 你的 Claude 订阅 | ✓ | ✓ | ✓ |
| Codex | 你的 ChatGPT 订阅 | ✓ | ✓ | ✓ |
| OpenCode | 在其中接入的任意服务商，或它自带的模型 | ✓ | ✓ | ✓ |
| Cursor | 你的 Cursor 订阅 | ✓ | ✓ | ✓ |
| Antigravity | 你的 Google (Gemini) 订阅 | ✓ | ✓ | ✓ |
| GitHub Copilot | 你的 Copilot 订阅 | ✓ | ✓ | ✓ |
| Gemini CLI | Gemini API key、Vertex AI 或 Code Assist 订阅 | ✓ | ✓ | ✓ |
| Qwen Code | Qwen 自己的登录、coding plan 或 API key | ✓ | ✓ | ✓ |
| Mistral Vibe | 你的 Mistral 账号或 API key | ✓ | ✓ | ✓ |

用得最多的是 Claude Code 和 Codex。如果某个 Agent 在你那里跑不起来，请提 issue，会尽快修复。每个 Agent 在哪些系统上经过了真实运行：[`docs/LIMITS.md`](docs/LIMITS.md)。

## 哪些数据会离开你的电脑

- 你的文件、项目以及生成的所有内容都留在你的电脑上。Open Sourcebook 没有接收这些数据的服务器。
- 你的 Agent 会把它从资料中读到的内容发送给它自己的服务商，这和你平时使用它时一样。
- Open Sourcebook 会抓取你添加为资料的链接；视频 Agent 在制作视频时也可能会搜索网络、打开网页。
- 如果你添加了云端语音服务的 key，旁白文本会发送给该服务。在你电脑上本地运行的语音则不会发送任何内容。

完整清单：[`docs/PRIVACY.md`](docs/PRIVACY.md)。

## 给 Agent 看的

Open Sourcebook 是一个运行在用户自己电脑上的应用，能把用户的资料变成视频、闪卡、测验、音频、学习指南和带引用的回答。应用里的每个操作都对应一条 `opensourcebook` 命令，所以你可以在自己的会话里直接驱动它。

用上面那行命令安装（`curl -fsSL https://opensourcebook.app/install | sh`），然后：

```bash
opensourcebook start --background                 # start it; `opensourcebook status` says whether it answers
opensourcebook project make "Onboarding"          # a project, used by the commands after it ("Cell biology", "Thesis reading")
opensourcebook source add runbook.pdf https://example.com/page
opensourcebook chat ask "What does this paper's method assume?"  # an answer with cites
opensourcebook make video "a 2-minute walk through the deploy runbook for a new teammate" --wait   # or flashcards, quiz, audio, guide
opensourcebook plan make "get me ready for Friday's exam"        # several things, as a plan to start
opensourcebook item get <item>                    # a video's file, or flashcards or a quiz as JSON
```

`opensourcebook help` 会列出所有命令，每条命令都支持 `--json`。教 Agent 使用这些命令的 skill 在 [`skills/opensourcebook`](skills/opensourcebook) 里，运行 `opensourcebook skill install` 会把它复制到你的 Agent 查找 skill 的位置。更多内容：[`docs/COMMAND.md`](docs/COMMAND.md) 和 [`llms.txt`](llms.txt)。

## 我是怎么做出来的

我是 Mikiyas，Open Sourcebook 由我一个人开发。开发过程中，我在 T3 Code 里通过 Claude Code 使用了 Fable 5.1、Fable 5.2 和 Opus 5.5。项目的来龙去脉写在 [`docs/STORY.md`](docs/STORY.md) 里。

## 参与贡献

欢迎所有人参与，非常鼓励提 pull request。修复坏掉的地方，补上你觉得缺少的东西（一种风格、一类内容、一个 Agent、一种声音、针对你所用系统的修复），或者报告 bug 都可以。具体方式：[`CONTRIBUTING.md`](CONTRIBUTING.md)。

## 文档

全部文档（按类别整理）：[`docs/`](docs/README.md)，也可以在 [opensourcebook.app/docs](https://opensourcebook.app/docs/) 上搜索。常见问题：[`docs/FAQ.md`](docs/FAQ.md)。

- 使用：[`docs/guide/how-it-works.md`](docs/guide/how-it-works.md)、[`docs/guide/cost.md`](docs/guide/cost.md)、[`docs/USING.md`](docs/USING.md)、[`docs/INSTALL.md`](docs/INSTALL.md)、[`docs/VOICE.md`](docs/VOICE.md)、[`docs/PHONE.md`](docs/PHONE.md)、[`docs/COMMAND.md`](docs/COMMAND.md)。
- 当前现状：[`docs/LIMITS.md`](docs/LIMITS.md)、[`docs/PRIVACY.md`](docs/PRIVACY.md)、[`SECURITY.md`](SECURITY.md)、[`CHANGES.md`](CHANGES.md)。
- 修改与开发：[`docs/DEVELOPING.md`](docs/DEVELOPING.md)、[`docs/EXTENDING.md`](docs/EXTENDING.md)、[`docs/STRUCTURE.md`](docs/STRUCTURE.md)、[`AGENTS.md`](AGENTS.md)、[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)。
- 未来方向与设计理由：[`docs/PLAN.md`](docs/PLAN.md)、[`docs/VISION.md`](docs/VISION.md)、[`docs/DECISIONS.md`](docs/DECISIONS.md)。

## 贡献者

感谢每一位帮助打造 Open Sourcebook 的人。

[![Contributors](https://contrib.rocks/image?repo=Mikiyas-Meles-Assefa/opensourcebook)](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/graphs/contributors)

## 许可证

MIT，详见 [`LICENSE`](LICENSE)。视频使用 [Remotion](https://www.remotion.dev) 绘制，它有自己的许可证：个人、非营利组织以及员工不超过三人的公司可以免费使用，规模更大的公司需要自行购买 Remotion 许可证。Open Sourcebook 附带或依赖的这些以及其他所有组件：[`docs/THIRD-PARTY.md`](docs/THIRD-PARTY.md)。
