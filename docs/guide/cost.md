# Free, and what it costs

Open Sourcebook itself is free and open source under MIT. There is no paid tier, no account and no subscription. What does the making is the AI you bring, and that is where any cost is.

## What you need, and what it costs

| Part | Free way | Paid way |
|---|---|---|
| Open Sourcebook | Always free | None |
| The AI that makes things | [OpenCode's free models](#no-paid-plan-use-opencode) | The plan you already pay for (Claude, ChatGPT, Gemini, Cursor, GitHub Copilot), or [an API key through OpenCode](#use-an-api-key) |
| A voice for videos and audio | Kokoro, a free voice on your computer | An ElevenLabs or Speechify key ([A voice](../VOICE.md)) |

On a plan you already pay for, Open Sourcebook adds no extra charge: the work counts against your plan's usage like anything else your agent does ([Your plan's limits](your-agent.md#your-plans-limits)).

## No paid plan? Use OpenCode

OpenCode is an agent that comes with free models you can use without an account. Install it, pick OpenCode as your agent in Open Sourcebook, and it can make everything, videos included. Pair it with Kokoro for a free voice.

OpenCode has been run less with Open Sourcebook than Claude Code and Codex ([What works](../LIMITS.md#supported-agents)). How good a video is depends a lot on the model.

## OpenRouter

OpenRouter works through OpenCode. Connect OpenRouter inside OpenCode with your own OpenRouter key, then pick OpenCode as your agent in Open Sourcebook. The models you connect in OpenCode show in Open Sourcebook's model picker, and OpenCode makes everything, videos included.

## Use an API key

You do not need a key when your agent is signed in on a plan. A key of your own works too, billed to you by its provider as API use. It makes everything, videos included.

1. In Setup, or Settings › Providers, pick **API key**.
2. Choose who your key is from (OpenRouter, DeepSeek, OpenAI, Anthropic, Google Gemini, Mistral, Groq or xAI) and paste it. No key yet? The link beside the box opens the provider's page for making one. Or pick **Free models to try**, which need no key.
3. Save. The first time, Open Sourcebook sets up what runs the key on its own, in a minute or two. Then the model pickers list that key's models.

Your key is kept in a file on your computer that only you can read, and is sent only to the provider it is from. Behind the scenes it runs through OpenCode, which Open Sourcebook installs in its own folder: nothing to install yourself, and an OpenCode of your own is left alone. A real answer on a real key has not been run for the record yet ([What works](../LIMITS.md#supported-agents)).

If you already use OpenCode with a provider connected, picking OpenCode as your agent works as well, as in [OpenRouter](#openrouter) above.

## Local models

Running a model on your own computer is covered in [Your agent › Local models](your-agent.md#local-models).

## Time and cost per video

How long a video takes and how much of a plan it uses depend on the agent, the model, its effort and the video's length. Measured numbers for each are coming soon, on this page.
