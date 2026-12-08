# Privacy at Open Sourcebook

Open Sourcebook keeps your files, your projects and everything it makes on your computer. The project never receives them. This page covers this website and the app; [What leaves your computer](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/blob/main/docs/PRIVACY.md) has every detail.

## This website

- The site sets no cookies, runs no analytics or advertising scripts, and loads nothing from other hosts. Its pages are plain files.
- It is served by Cloudflare. Cloudflare counts visits in aggregate (pages, countries, totals), which is the only traffic data the project sees. The site's own server code does not log or store the address a request comes from.
- Cloudflare may share page-level insights about this public site (whether a page exists, whether it changed, how much interest it gets) with search and AI services so the pages can be found. No visitor's address or identity is part of that.

## The app

- **Without doing anything, the app sends nothing to the project.**
- **The update check** (on for everyone, can be turned off in Settings › Updates): the desktop app asks `api.opensourcebook.app` for the newest version and sends only the version you have and your system. No ID. Only a daily count by version and system is kept, the address a request came from is never read or stored, and logs are off.
- **Usage statistics** (only if you choose Share): one report each time a video is made or fails, with a random install ID, the agent, model and style, how long it took, a short error code, the version and the system. Never your files, text, prompts, titles, sources, name or address. Turn it off any time in Settings › Updates.

## Your own agent

Your agent sends what it reads from your sources to its own provider (Anthropic for Claude Code, OpenAI for Codex, and so on), as it does whenever you use it. That is under your agent's own terms, not Open Sourcebook's.

## Questions

[Contact](https://opensourcebook.app/contact) says how to reach the project. The [code is open](https://github.com/Mikiyas-Meles-Assefa/opensourcebook), so every statement here can be checked against it.
