# Your agent and plan

Open Sourcebook does not have an AI of its own. The making is done by the AI you already use, on the plan you already pay for. It needs that AI's coding agent, installed and signed in the normal way. Open Sourcebook starts it on your computer and gives it the work.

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

All nine are supported. Claude Code and Codex are the ones used most; the others have been run less ([What works](../LIMITS.md#supported-agents)). If one fails for you, that is a bug worth reporting.

## More agents coming

Mistral Vibe, Gemini CLI and Qwen Code are coming in 0.3.1 ([Roadmap](../ROADMAP.md#031-fixes-now)). Want another one? Ask on [GitHub Issues](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues).

## Connecting it

The first-time setup has a Providers step. It shows which agents are on your computer, whether each is signed in, and a Sign in button for those that are not. You can change this later in Settings › Providers.

If you have several agents ready, Open Sourcebook asks which one to use rather than picking for you.

## Who makes what

Settings › What makes what is a table with a row for the chat and for each thing Open Sourcebook makes. For each one you choose the agent, the model and how hard it works (its effort), and for videos who reviews the cut. It also shows how long each usually takes on your computer, once you have made one.

A stronger model or a higher effort usually makes a better video, and takes much longer.

## Your login stays yours

Open Sourcebook never reads, stores or passes on your login. It runs your agent as it is installed and signed in, like you would.

## Local models

A model running on your own computer works through OpenCode. Add it as a provider in OpenCode's own settings (for example a model served by Ollama or LM Studio), then pick OpenCode as your agent: the models OpenCode offers show in Open Sourcebook's model picker.

This has not been tried with Open Sourcebook yet. A small local model may manage the chat, flashcards and quizzes, and is likely to struggle with videos, which are long, hard work. With a local model your agent's requests stay on your computer; the rest of what can leave is in [Privacy](../PRIVACY.md).

## No plan? A key works too

No API key is needed when your agent is signed in on a plan. A key of your own, or no plan and no key at all, works through OpenCode: [Free, and what it costs](cost.md).

## Your plan's limits

Your agent works within your plan's usage limits. A video is real work for it, and a big plan of many things takes a while. If your plan reaches its limit, the job waits and carries on later.
