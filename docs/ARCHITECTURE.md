# Architecture

How the parts of Open Sourcebook fit together. What each is built with: [Tech stack](TECH-STACK.md). Where each lives in the code: [Structure](STRUCTURE.md).

![How the parts of Open Sourcebook connect](architecture.svg)

## The parts

Open Sourcebook runs on your own computer as four programs, started together by the launcher or the desktop app.

| Part | What it does | Talks to |
|---|---|---|
| Web app (`web/`) | The screens you use, in the app's window or your browser | the engine, through its `/api` proxy |
| Engine (`engine/`) | Keeps projects, sources, plans and everything made. Plans the work and checks every cite word for word | the web app, the connector, the scenes service |
| Agent connector (`services/agent-connector/`) | Starts your own agent for a chat turn or a piece of work, gives it Open Sourcebook's tools, and sends each tool call back | the engine, the scenes service, your agent |
| Scenes service (`services/scenes/`) | Builds, voices and renders videos and audio, with headless Chrome and ffmpeg | the engine, the connector |
| Launcher (`cli/`) and desktop app (`desktop/`) | Start, stop and update the four programs, and open the web app | all four |
| Your agent | Claude Code, Codex, OpenCode or another of the nine, installed and signed in by you, or an API key pasted in the app | its own provider, or the one the key is from |

The phone app (`ios/`) is separate and behind the web app. Today a phone opens the web app itself, by QR code ([On your phone](PHONE.md)).

## Who listens where

- The four programs listen on `127.0.0.1` only, so nothing else on your network can reach them.
- The programs reach each other with tokens the launcher made once on your computer and keeps in a private file (`cli/secrets.ts`).
- The one door to the network is the launcher's (`cli/door.ts`), and it is open only while you have the phone turned on. It passes a paired phone's requests to the web app and nothing else.

## A chat answer

1. You ask in a project's chat. The web app sends it to the engine.
2. The engine picks the passages from your sources and asks the connector for a turn.
3. The connector starts your agent with Open Sourcebook's tools. Each tool the agent calls goes back to the engine.
4. The engine checks every cite against your sources, word for word, and the answer shows in the chat.

Flashcards, quizzes, audio scripts and guides are made the same way, as a piece of work instead of a chat turn.

## A video

1. The engine asks the scenes service for a video, with the brief, the style, the length and the passages.
2. The scenes service asks the connector for a video turn. Your agent writes the script and every scene, looks at frames, renders and watches its own cut.
3. Only when the reviewer is turned on (it is off by default), a second, fresh turn watches the finished video and gives notes, and the maker gets one turn to polish.
4. The scenes service hands the mp4 back to the engine.

Each step in full: [The video engine](VIDEO-ENGINE.md).

## What leaves your computer

Your projects and files stay in the app data folder on your computer. Your agent sends what it reads to its own provider. Links you add are fetched, and a video agent may search the web. A hosted voice gets the narration's text. The app asks api.opensourcebook.app for the newest version, and sends counts only if you turn usage counts on. The full list: [Privacy](PRIVACY.md).
