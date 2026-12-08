# Compare models: time and cost per video

How long a video takes and what it would cost depend on the agent, the model and its effort. Here is each one we measured, one real video each, per 1 minute of finished video so short and long videos compare.

## Short answer

- **Fastest on this version:** Claude Code with Sonnet 5.5 at medium, 3.3 minutes of making per minute of video. Codex with gpt-6.1-terra at low took 2.6, but that was on the previous version.
- **Cheapest on this version:** OpenCode with DeepSeek V4.1 Flash, $0.21 per minute of video, but slow at 12.6 minutes. Quick and cheap together: Claude Code with Haiku 5.5 at low, 4.0 minutes and $0.31. Codex with gpt-6-luna at low was $0.05, but that was on the previous version.

## Time and cost per 1 minute of video

**Reviewer off.** Every video here was made in one turn of the making agent: it plans, draws, watches its own frames, fixes them and finishes. No fresh viewer watched the cut and no fix-up turn followed. Every number here is also what you get by default, because a new video has the reviewer off. Turning it on takes longer and costs more. How much more is not measured yet.

"API equivalent" is an estimate: what the same tokens would cost at the provider's public API prices ([how](#how-it-was-measured)). On a plan you already pay for you are not charged this. It shows how much work the video was.

| Agent | Model | Effort | Minutes of making per 1 min of video | API equivalent per 1 min of video | Video length | Topic |
|---|---|---|---|---|---|---|
| Claude Code | Haiku 5.5 | low | 4.0 | $0.31 | 1:39 | How a heat pump works |
| Claude Code | Haiku 5.5 | medium | 4.1 | $0.41 | 1:44 | How a heat pump works |
| Claude Code | Haiku 5.5 | high (its default) | 7.3 | $0.72 | 1:33 | How a heat pump works |
| Claude Code | Sonnet 5.5 | low | 3.7 | $0.94 | 2:26 | Fall of the Western Roman Empire |
| Claude Code | Sonnet 5.5 | medium | 3.3 | $0.59 | 2:43 | Fall of the Western Roman Empire |
| Claude Code | Sonnet 5.5 | high (its default) | 9.3 | $1.18 | 3:34 | Fall of the Western Roman Empire |
| Claude Code | Opus 5.5 | low | 7.3 | $2.67 | 3:15 | Fourier transform |
| Codex (previous version) | gpt-6.2-sol | low | 4.6 | $0.58 | 2:11 | Attention Is All You Need |
| Codex (previous version) | gpt-6.1-terra | low | 2.6 | $0.17 | 1:25 | Compound interest |
| Codex (previous version) | gpt-6.1-terra | medium | 5.0 | $0.23 | 1:15 | Bretton Woods |
| Codex (previous version) | gpt-6-luna | low | 4.9 | $0.05 | 2:07 | Attention Is All You Need |
| Antigravity | Gemini 4 Hydrogen | low | 4.5 | $0.66 | 1:14 | Compound interest |
| Antigravity | Gemini 4 Hydrogen | medium | 5.8 | $0.66 | 1:51 | Dijkstra's shortest path |
| Antigravity | Gemini 4 Hydrogen | high | 17.0 | $2.42 | 2:05 | How a heat pump works |
| Antigravity | Gemini 4 Neon | low | 10.8 | $1.63 | 1:07 | Plate tectonics |
| Antigravity | Gemini 4 Neon | medium | 14.1 | $2.37 | 1:19 | How CRISPR-Cas9 works |
| Antigravity | Gemini 4 Neon | high | 23.3 | $3.85 | 1:21 | Bretton Woods |
| OpenCode | DeepSeek V4.1 Flash | default | 12.6 | $0.21 | 2:38 | Dijkstra's shortest path |
| OpenCode | DeepSeek V4.1 Flash | low | 23.0 | $0.22 | 2:22 | Dijkstra's shortest path |
| OpenCode | DeepSeek V4.1 Flash | max | 25.0 | $0.28 | 2:06 | Dijkstra's shortest path |
| Cursor | Grok 4.7 | low | 15.9 | $2.74 | 1:53 | Dijkstra's shortest path |
| Cursor | Grok 4.7 | medium | 10.4 | $2.21 | 2:03 | Dijkstra's shortest path |
| Cursor | Grok 4.7 | high | could not finish | | | Dijkstra's shortest path |

- Codex rows were made on the previous version of Open Sourcebook. Codex at the other efforts has no run yet.
- DeepSeek V4.1 Flash at high was not run: on OpenCode it is the same as its default.
- In Cursor the effort is part of the model's name. On OpenCode the effort is the model's variant, and "default" means none picked.
- GitHub Copilot, Gemini CLI, Qwen Code and Mistral Vibe have no measured videos yet.
- Share of a subscription is left out: it was not measured, and there is no solid public figure to estimate it from.

## Charts

Hover a bar to see that video's numbers. The table above has the same numbers.

<!-- chart: time, compare-models.json -->

<!-- chart: cost, compare-models.json -->

## The same topic at each effort

Four pairs of agent and model made the same video at each effort: the same source, the same request, only the effort changed. So those rows compare like with like.

| Agent and model | Topic | Efforts |
|---|---|---|
| Claude Code, Haiku 5.5 | How a heat pump works | low, medium, high (its default) |
| Claude Code, Sonnet 5.5 | Fall of the Western Roman Empire | low, medium, high (its default) |
| Cursor, Grok 4.7 | Dijkstra's shortest path | low, medium (high could not finish) |
| OpenCode, DeepSeek V4.1 Flash | Dijkstra's shortest path | low, default, max |

The file name of each video is in [`compare-models.json`](compare-models.json), beside its row.

## What could not finish

- **Cursor with Grok 4.7 at high** did not finish in 60 minutes, so it was stopped. It has no time or cost in the table.

## The cheapest route

The cheapest route we measured is **OpenCode on its Go plan with DeepSeek V4.1 Flash** (the model `opencode-go/deepseek-v4.1-flash`). The Go plan is OpenCode's own subscription, which may be paid. The same tokens at DeepSeek's API prices would be $0.21 to $0.28 per minute of video. What it costs is time: 12.6 to 25 minutes of making for each minute of video, so a 2 minute video takes about 25 to 50 minutes.

A way to make videos for free, with free models and the free voice, is in [Free setup](free-setup.md). It was not timed for this page.

## What we learned

- **Start at low or medium.** The highest effort took about 2 to 4 times as long per minute of video: Haiku 5.5 went from 4.0 to 7.3 minutes, Sonnet 5.5 from 3.3 to 9.3, Gemini 4 Hydrogen from 4.5 to 17.0, Gemini 4 Neon from 10.8 to 23.3. It cost more too.
- **More effort is not always slower.** Grok 4.7 at medium was quicker and cheaper than at low, and Sonnet 5.5 at medium beat low. With one video each, take that as a sign, not a rule.
- **Cheap is not quick.** DeepSeek V4.1 Flash cost the least on this version and took the longest.
- **Small models were quick.** Haiku 5.5 and Gemini 4 Hydrogen at low or medium made a minute of video in about 4 to 6 minutes.
- **Big models cost the most.** Gemini 4 Neon, Opus 5.5 and Grok 4.7 cost about $1.60 to $3.90 per minute. Keep them for a video a smaller model got wrong.
- **The agent checks its own work.** On Antigravity and OpenCode, where each step is recorded, a quarter to a half of the tokens (25% to 52%) came after the first cut, as the agent watched it and fixed it. That is its own check, not the reviewer.

## How it was measured

- **One video each,** made on one Mac on 2026-12-06 and 2026-12-07.
- **Version:** Open Sourcebook at commit a7286a9, after 0.3.0. The Codex rows ran on commit 33606c0, an earlier copy from the same day.
- **Reviewer off** for every video: one turn of the making agent.
- **The request:** a portrait video with narration and captions from one web source, length left to fit the material, the ElevenLabs voice. Topics and styles differ from row to row.
- **Minutes of making:** from pressing the button to the finished file, divided by the video's length in minutes. It includes the agent's work, the drawing, the voice and the render.
- **API equivalent:** each kind of token the agent logged for that video, times that kind's public API price: fresh input, output, cache reads, and cache writes where the provider charges for them. Divided by the video's length in minutes. It is an estimate of the work, not what a subscriber pays.
- **Antigravity's fresh input:** the version measured logged it as 0, a bug fixed since. The fresh input in those rows comes from Antigravity's own records of the run.

Prices read from each provider's pricing page on 2026-12-08, per million tokens:

| Provider | Prices used | Page |
|---|---|---|
| Anthropic | Claude Code reports its own cost for each run, counting fresh input, output, cache reads and cache writes. Opus 5.5: $4 in, $20 out, $0.20 cache read, $5 cache write (5 minutes) or $8 (1 hour). Sonnet 5.5: $2, $10, $0.10, $2.50 or $4. Haiku 5.5: $0.10, $0.50, $0.01, $0.125 or $0.20 up to 100,000 tokens a request; $0.50, $2.50, $0.05, $0.625 or $1 above. | [Claude API pricing](https://platform.claude.com/docs/en/about-claude/pricing) |
| OpenAI | gpt-6.2-sol: $2 in, $0.10 cached, $10 out. gpt-6.1-terra: $1, $0.05, $5. gpt-6-luna: $0.10, $0.01, $0.50. Short-context rates (up to 272,000 tokens). Codex logged no cache writes. | [OpenAI API pricing](https://developers.openai.com/api/docs/pricing) |
| Google | Gemini 4 Neon: $3 in, $0.15 cached, $15 out. Gemini 4 Hydrogen: $1.50, $0.075, $7.50. Standard tier. No cache write price is listed. | [Gemini API pricing](https://aistudio.google.com/docs/pricing) |
| xAI | Grok 4.7: $2 in, $0.50 cached, $6 out, the rate for prompts under 200,000 tokens. Longer prompts cost twice as much, so this is the low end. No cache write price is listed. | [xAI models and pricing](https://docs.grok.com/docs/models) |
| DeepSeek | DeepSeek V4.1 Flash: $0.30 in, $0.006 cached, $1.20 out, the peak rate. Off-peak is half. No cache write price is listed. | [DeepSeek API pricing](https://api-docs.deepseek.com/quick_start/pricing) |

Prices change. Every row's tokens are in [`compare-models.json`](compare-models.json), so the costs can be worked out again.

On a plan you already pay for, the cost is your plan's usage, not money ([Your plan's limits](your-agent.md#your-plans-limits)). Settings › What makes what also shows how long each pick usually takes on your own computer, once you have made one.
