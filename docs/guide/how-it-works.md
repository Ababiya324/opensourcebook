# How it works

Open Sourcebook has no AI of its own. It is an app on your computer that hands the work to the AI you already use, and checks what comes back.

## The short version

1. You add your sources to a project: PDFs, notes, slides, links, a folder.
2. You ask for something in plain words: a video, flashcards, a quiz, audio, a guide or an answer.
3. Open Sourcebook starts your own agent (Claude Code, Codex, OpenCode and [the others](your-agent.md)) on your computer, or runs your pasted API key, and gives it the task, your sources and its tools.
4. The agent does the making. For a video it writes the scenes, draws them, looks at its own frames and fixes them.
5. Open Sourcebook checks every cite word for word against your sources, then shows you the result.

## Your agent, as you installed it

Open Sourcebook runs your agent's own program, the one you installed and signed in to, the same way you would run it yourself. It does not use a separate developer kit or a login of its own, and it never reads, stores or passes on your login. The work counts against your plan like any other use of your agent ([Your plan's limits](your-agent.md#your-plans-limits)).

The agent gets Open Sourcebook's tools (read a passage, write a card, build a scene, look at a frame) and guides to read on how to use them. For a video it works in that video's own folder with its own shell, files and web, held there by its own lock where it has one ([Full access, and the lock around it](your-agent.md#full-access-and-the-lock-around-it)).

## What runs on your computer

| Part | What it does |
|---|---|
| The engine | Keeps your projects and sources, plans the work and checks every cite. |
| The web app | The screens you use, in the app's window or your browser. |
| The agent connector | Starts your agent and passes it the work. |
| The scenes service | Draws, voices and renders videos and audio. |

The desktop app or the launcher starts all four together. There is no Open Sourcebook account, and no server of ours ever holds your projects: they live in a folder on your computer ([Where your things are kept](desktop-app.md#where-your-things-are-kept)). Open Sourcebook's own small server is asked only whether a new version is out, and receives usage counts only if you say yes.

Your agent still sends what it reads to its own company as it works. Everything that leaves your computer is listed in [Privacy](../PRIVACY.md).

## More detail

- How a video agent's work folder is laid out: [The job folder](../JOB-FOLDER.md).
- Where each part lives in the code: [Structure](../STRUCTURE.md).
- Why it is built this way: [Decisions](../DECISIONS.md).
