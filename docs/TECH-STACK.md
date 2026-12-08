# Tech stack

What each part of Open Sourcebook is built with. Every program is TypeScript on Node 24 unless the table says otherwise. How the parts talk to each other: [Architecture](ARCHITECTURE.md).

## The programs on your computer

| Part | Folder | Built with |
|---|---|---|
| Engine | `engine/` | Written for Cloudflare Workers (D1, R2 and Queues). On your computer it runs on Node 24, with SQLite (`node:sqlite`) for the database, plain files for stored files and a queue of its own (`engine/src/native/`). Reads PDFs with unpdf and web pages with Readability and linkedom. |
| Web app | `web/` | React, React Router and Vite. KaTeX for maths, pdf.js for PDFs, the Inter font. Served with a small `/api` proxy Worker in the local Workers runtime (Wrangler). |
| Agent connector | `services/agent-connector/` | Node 24 with no dependencies. It runs each agent's own command-line program. On a Mac, an agent's own tools run inside macOS's sandbox (`sandbox-exec`). |
| Scenes service | `services/scenes/` | Its own scene language, drawn and rendered with Remotion and React in headless Chrome, with ffmpeg. Sharp and canvas for pictures, KaTeX for maths, Vega-Lite for charts. |
| Voice | `services/scenes/src/` | ElevenLabs or Speechify with your key, or Kokoro (kokoro-js) on your computer with no key. |
| Launcher and `opensourcebook` command | `cli/` | Node 24. Starts the four programs, builds them after an update, and opens the door a phone on the same Wi-Fi comes in through. |
| Reading tools | `cli/local-tools.ts` | Used only when they are on your computer: macOS text recognition or Tesseract for scans, whisper for sound, yt-dlp for video pages, headless Chrome for pages built by scripts. |
| Desktop app | `desktop/` | Electron. Carries Node, ffmpeg and ffprobe, so nothing else needs installing. |
| iPhone app | `ios/` | SwiftUI and SwiftData, no third-party packages. Behind the web app for now ([The iPhone app](IPHONE.md)). |

## Outside your computer

| Part | Folder | Built with |
|---|---|---|
| Website and install script | `install/` | A Cloudflare Worker serving opensourcebook.app, the install lines and the docs. |
| Docs site | `docs-site/` | Next.js and Fumadocs, built from the Markdown in `docs/`. |
| Update check and usage counts | `install/counter/` | A Cloudflare Worker at api.opensourcebook.app. It answers the newest version, and keeps daily counts when you turn usage counts on. It never stores the address a request came from. |

## The AI

Open Sourcebook has no model of its own. It runs the agent you already have: Claude Code, Codex, OpenCode, Cursor, Antigravity, GitHub Copilot, Gemini CLI, Qwen Code or Mistral Vibe, on your plan or your key, or an API key pasted in the app, run through an OpenCode it installs in its own folder ([Your agent and plan](guide/your-agent.md)).

## Checks

Vitest in the engine and the web app, Node's own test runner elsewhere, ESLint and TypeScript's checker. Each program has its own checks ([`AGENTS.md`](../AGENTS.md)). Licences of everything shipped: [Third-party](THIRD-PARTY.md).
