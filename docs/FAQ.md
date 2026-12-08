# Questions people ask

Short answers, each with a link to the page that has the rest.

## Getting it

### How do I install it?

Download the desktop app for your computer and open it: no terminal needed. Steps for each system, with the warning your computer shows the first time: [Mac](guide/desktop-app.md#mac), [Windows](guide/desktop-app.md#windows), [Linux](guide/desktop-app.md#linux). If you are happy pasting one line into a terminal, there is also [the one-line install](INSTALL.md).

### My Mac says Apple could not verify it

The app is not signed with a paid Apple certificate yet. Click Done, then open System Settings › Privacy & Security and click Open Anyway. You do this once ([Mac](guide/desktop-app.md#mac)).

### Windows says "Windows protected your PC"

Click More info, then Run anyway. The installer is not signed yet ([Windows](guide/desktop-app.md#windows)).

### The Linux app does not open

Make the AppImage runnable first, and install FUSE if it asks for it ([Linux](guide/desktop-app.md#linux)).

### Does it work on an Intel Mac?

There is no desktop app for an Intel Mac yet. The one-line install is the way there, untried so far ([Mac](guide/desktop-app.md#mac)).

## Cost

### Is it free?

Yes. Open Sourcebook is free and open source under MIT, with no paid tier and no account. You bring the AI: the plan you already have, a free option, or a key ([Free, and what it costs](guide/cost.md)).

### Can I use it without a paid AI plan?

Yes. In setup, pick **API key** and then **Free models to try (no key)**, and Kokoro as a free voice. Exactly what to click: [Free setup](guide/free-setup.md). OpenCode's own free models work too ([No paid plan? Use OpenCode](guide/cost.md#no-paid-plan-use-opencode)).

### Can I use OpenRouter?

Yes: pick **API key** in setup and choose OpenRouter, or connect it in OpenCode ([OpenRouter](guide/cost.md#openrouter)).

### Can I use an API key?

Yes. In Setup or Settings › Providers, pick API key, choose who it is from (OpenRouter, DeepSeek, OpenAI, Anthropic and others) and paste it; the app sets up the rest on its own and lists that key's models ([Use an API key](guide/cost.md#use-an-api-key)).

### How long does a video take, and how much of my plan does it use?

It depends a lot on the agent, the model and its effort. Measured minutes and cost per minute of video, for each: [Time and cost per video](guide/time-and-cost.md).

## Agents and models

### Which AI agents work?

Claude Code, Codex, OpenCode, Cursor, Antigravity, GitHub Copilot, Gemini CLI, Qwen Code and Mistral Vibe, or an API key pasted in the app ([Your agent and plan](guide/your-agent.md)). What has been run for real with each: [What works](LIMITS.md#supported-agents).

### Will Mistral Vibe, Gemini CLI or Qwen Code work?

Yes, from 0.3.1. Qwen Code has been run on a real provider; Gemini CLI and Mistral Vibe are connected but not yet run on a real model ([What works](LIMITS.md#supported-agents)).

### My agent is not installed yet

Press **Install** on its row in setup or Settings › Providers. It shows the exact line it will run, that agent's own installer, and runs it only when you say yes ([Connecting it](guide/your-agent.md#connecting-it)).

### What is the Full access switch?

An agent that nothing can hold to a video's folder on your computer gets a **Full access** switch, off until you turn it on. Off, it works with less. On, it can run commands anywhere on your computer as you, with nobody approving each one ([Full access, and the lock around it](guide/your-agent.md#full-access-and-the-lock-around-it)).

### Can I use a local model?

Through OpenCode, not yet tried with Open Sourcebook ([Local models](guide/your-agent.md#local-models)).

### Does it use my login, an SDK or the command line?

It runs your agent's own program, as you installed and signed in to it, and never reads or stores your login ([How it works](guide/how-it-works.md#your-agent-as-you-installed-it)).

## Privacy

### What leaves my computer?

Your files and projects stay on your computer. Your agent sends what it reads to its own company as it works, and a few other things can go out, all listed in [Privacy](PRIVACY.md).

### Does it send anything about how I use it?

Only if you say yes. Setup asks once whether to share usage statistics. Only anonymous numbers: which features are used, and how many people use Open Sourcebook. The desktop app's update check sends only your version and system. Both can be turned off in Settings › Updates ([Privacy](PRIVACY.md)).

### Is it fully local or offline?

No. The app and your files are on your computer, but your agent talks to its provider over the internet unless you run [a local model](guide/your-agent.md#local-models), and link sources are fetched from the web ([Privacy](PRIVACY.md)).

## Cites

### How does cite-checking work?

Each cite quotes a few words from one passage of your source, and Open Sourcebook checks those words are really in that passage before you see it. It proves the words are there, not that the claim is right: a number reworded from 1/4 to 25% is not flagged. What is checked, what happens when a cite fails, and what is not checked: [How cite-checking works](guide/cite-checking.md).

## Making things

### How do I make a video?

Add your sources, ask in the chat or press the video tile, and press the button on the sheet ([Your first video](guide/first-video.md)).

### Can it keep my script word for word?

Yes. On the video's sheet, turn on **Use my script** and paste your words. The video says them word for word, and your agent only splits them into scenes and draws them ([Video](guide/video.md#asking-for-one)).

### Can I have several chats on the same sources?

Yes: click the chat's title and choose New chat. You can also duplicate a project from its menu, with the same sources and, if you tick it, its chats ([Sources](guide/sources.md#the-same-sources-in-another-project)).

### The video is too busy. Can I pick a calmer look?

Yes. Each of the four styles looks very different; pick one on the sheet ([The four styles](guide/video.md#the-four-styles)). You can also remake one scene from a note ([Changing it](guide/video.md#changing-it)).

## Helping

### Can I translate it into my language?

Yes. French and Brazilian Portuguese are there already (Settings › Appearance › Language). Every word the app shows is in one English file; a new language is a copy of it with the words translated, and you do not need to code. The steps are in [Translating the app](TRANSLATING.md). Say which language you are taking on the [Translate the app](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/154) issue, so two people do not do the same one.

### Something broke, or I want a feature

On an error, press **Report this**: it fills in a short report (no text from your sources) and opens it on GitHub for you to send. Or open an issue on [GitHub](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues). A good bug report is the most useful thing you can give. To change it yourself: [`CONTRIBUTING.md`](../CONTRIBUTING.md).
