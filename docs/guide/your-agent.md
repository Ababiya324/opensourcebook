# Your agent and plan

Open Sourcebook does not have an AI of its own. The making is done by the AI you already use, on the plan you already pay for. It needs that AI's coding agent, installed and signed in the normal way, or an API key you paste in. Open Sourcebook starts it on your computer and gives it the work.

## Which agent goes with your plan

| If you pay for | The agent to install | Chat | Flashcards, quiz, audio and guide | Video |
|---|---|---|---|---|
| Claude | Claude Code | ✓ | ✓ | ✓ |
| ChatGPT | Codex | ✓ | ✓ | ✓ |
| Google (Gemini) | Antigravity | ✓ | ✓ | ✓ |
| Cursor | Cursor | ✓ | ✓ | ✓ |
| GitHub Copilot | GitHub Copilot | ✓ | ✓ | ✓ |
| Any provider, or none | OpenCode | ✓ | ✓ | ✓ |
| A Gemini API key, Vertex AI or Code Assist | Gemini CLI | ✓ | ✓ | ✓ |
| Qwen, a coding plan or an API key | Qwen Code | ✓ | ✓ | ✓ |
| Mistral | Mistral Vibe | ✓ | ✓ | ✓ |
| No plan, or you'd rather pay per use | Nothing: pick **API key** and paste one, or use the free models | ✓ | ✓ | ✓ |

All nine agents, and an API key, are supported. Claude Code and Codex are the ones used most; the others have been run less ([What works](../LIMITS.md#supported-agents)). If one fails for you, that is a bug worth reporting.

## More agents

Gemini CLI, Qwen Code, Mistral Vibe and the API key were added in 0.3.1. Want another one? Ask on [GitHub Issues](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues).

## Connecting it

The first-time setup has a Providers step. It shows which agents are on your computer and whether each is signed in. You can change this later in Settings › Providers.

- **Install.** An agent that is not on your computer has an **Install** button. It shows the exact line it will run (that agent's own installer, from its makers) and runs it only when you say yes. If it fails, it says what went wrong and gives you the line to run yourself. On Windows, Codex, Antigravity, Cursor and OpenCode have no such line, so setup points you to their own install page instead.
- **Sign in.** Claude Code, Codex, Cursor and GitHub Copilot have a **Sign in** button that opens your browser to sign in as usual; the page notices by itself. The others are signed in the way their own program says, once. Antigravity shows whether it is signed in.
- **API key.** Pick **API key**, choose who the key is from (OpenRouter, DeepSeek, OpenAI, Anthropic, Google Gemini, Mistral, Groq or xAI) and paste it, or pick **Free models to try (no key)**. The first time, Open Sourcebook sets up what runs it in its own folder, in a minute or two ([Use an API key](cost.md#use-an-api-key)).

If you have several agents ready, Open Sourcebook asks which one to use rather than picking for you.

## Full access, and the lock around it

When your agent makes a video, it works in that video's own folder with its own commands, files and web, and reads your sources beside it. Where something can hold it to that folder, it does, and you have nothing to set:

| Your computer | Runs inside a lock | No lock there |
|---|---|---|
| Mac | Claude Code, Codex, Antigravity, Cursor, GitHub Copilot, Gemini CLI, Qwen Code (their own lock); OpenCode and an API key (Open Sourcebook's lock) | Mistral Vibe |
| Linux | Claude Code, Codex, Antigravity, Cursor, GitHub Copilot | OpenCode, an API key, Gemini CLI, Qwen Code, Mistral Vibe |
| Windows | Codex, GitHub Copilot | every other agent |

An agent with no lock on your computer gets a **Full access** switch, in setup when you connect it and in Settings › Providers. It is off until you turn it on. While it is off, the agent works with less: no commands, and, for most, no web and no way to open your original sources (the PDF and its pictures); Open Sourcebook's tools, the skills and pictures still work. On, it gets everything the others get, with nothing holding it to the folder: it can run commands anywhere on your computer as you, the same as when you use that agent yourself, but with nobody approving each command. Settings › Providers shows "Runs inside its own lock" for an agent that has one.

## Who makes what

Settings › What makes what is a table with a row for the chat and for each thing Open Sourcebook makes. For each one you choose the agent, the model and how hard it works (its effort), and for videos who reviews the cut. It also shows how long each usually takes on your computer, once you have made one.

A stronger model or a higher effort usually makes a better video, and takes much longer.

## Your login stays yours

Open Sourcebook never reads, stores or passes on your login. It runs your agent as it is installed and signed in, like you would.

## Local models

A model running on your own computer works through OpenCode. Add it as a provider in OpenCode's own settings (for example a model served by Ollama or LM Studio), then pick OpenCode as your agent: the models OpenCode offers show in Open Sourcebook's model picker.

This has not been tried with Open Sourcebook yet. A small local model may manage the chat, flashcards and quizzes, and is likely to struggle with videos, which are long, hard work. With a local model your agent's requests stay on your computer; the rest of what can leave is in [Privacy](../PRIVACY.md).

## No plan? A key works too

No API key is needed when your agent is signed in on a plan. A key of your own, or no plan and no key at all, works with **API key** in setup, or through an OpenCode you set up yourself: [Free, and what it costs](cost.md).

## Your plan's limits

Your agent works within your plan's usage limits. A video is real work for it, and a big plan of many things takes a while. If your plan reaches its limit, the job waits and carries on later.
