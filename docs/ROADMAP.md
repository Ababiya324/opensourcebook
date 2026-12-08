# Roadmap

Where Open Sourcebook is going, release by release. Each line links to its issue, which has the details and the plan. ✅ done · 🟡 partly done · ⬜ not started. Updated 2026-12-08.

Want to help? Pick a ⬜ line whose issue has no one assigned, and say so on the issue.

## 0.2: Using it (released, [v0.2.0](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/tag/v0.2.0))

- ✅ The desktop app in its own window, with downloads for Mac, Windows and Linux; Windows and Linux are beta ([#11](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/11), [#9](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/9), [#12](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/12))
- ✅ New project: open a folder on your computer, which stays in sync, or pick sources from anywhere
- ✅ Backups, and one place for all your data
- ✅ Setup shows what your computer has and lacks, with a Sign in button for agents ([#62](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/62), steps 1 and 2)

## 0.3: Better videos, and almost every kind of source (released, [v0.3.0](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/tag/v0.3.0))

**Videos that move like motion graphics, not slides** ([#58](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/58), [#3](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/3))

All twelve steps are built (style worlds for 4 styles so far), each behind its own switch in `services/scenes/engine/core/features.ts`, so any one can be turned off to find what broke a video. They haven't yet been judged on real videos.

| | Step |
|---|---|
| ✅ | Tools for the agent: read, crop and render PDF pages, pictures and charts (`osb pdf`, `osb img`, `osb chart`) |
| ✅ | Design each scene from its idea, not from a template |
| ✅ | A list of cheap, repeated layouts the agent avoids |
| ✅ | Ready-made pieces become building blocks |
| ✅ | Things transform instead of just appearing |
| ✅ | Each scene carries on from the last |
| ✅ | Better ways to point at something |
| 🟡 | Each style is its own world, with its own space, light, camera and transitions: 4 of 14 so far (blueprint, documentary, flat, whiteboard) |
| ✅ | Words that move |
| ✅ | A camera that plans its own moves |
| ✅ | Figures rebuilt as shapes that can be drawn and moved |
| ✅ | Craft checks that report problems in each scene |

✅ **Follow-ups, merged** ([#87](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/87)): deeper blueprint drawings, one growing board for whiteboard videos, transitions picked on their own (carry, morph, match cut, wipe, iris and more), the agent inventing visuals for each video, parts that move like mechanisms, and the agent looking at each beat's frames before moving on.

**Next for videos**

- ✅ Offer only the 4 styles with a world (blueprint, documentary, flat, whiteboard); the other 10 are hidden until each has its own world ([#87](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/87))
- ✅ Real figures from your PDFs in videos and guides ([#70](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/70))

**More for videos**

- ✅ Long quotes with something moving on screen ([#29](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/29))
- ✅ Code blocks in any language, with syntax colours, shown without running ([#59](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/59)); more looks for tables and cards
- ✅ Code shown running, in any language: the agent runs the code with its own tools and the video shows its real steps, line by line with its variables and output, through the trace display (no interpreters inside the video engine)
- ✅ New style pictures for the 4 styles with a world: each picture is drawn from its style's own world and drawn again whenever the style changes, so the picker never shows an old look
- ✅ Real screenshots of websites: a whole page or scrolled, and a few seconds of recorded use ([#28](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/28)). An app on your own computer comes in as your own screen recording or screenshots, added as a source
- ✅ Better free voices, timed to each word ([#30](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/30), [#10](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/10))
- ✅ Approve the scene list before drawing; change a stopped video ([#27](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/27))
- ✅ One style for a whole plan ([#38](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/38))

**Updates inside the app**

- ✅ Settings shows the version you have, with a Check for updates button
- ✅ When a new version is out, the app says so on its own, the way most apps do: an "Update available" button appears at the top right of every screen, and opening it shows the release notes with Update and restart, which installs it and opens again. Not only in Settings. In the desktop app, in a copy installed with the one-line install or `npx`, and in a git clone

**Sources.** Every source becomes a real file in the project's sources folder. Each issue has a table of how it's read and how it's shown.

- ✅ PDFs, scans and photos of notes; Word, PowerPoint and Excel; EPUB; YouTube and other video sites; video files and recordings ([#64](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/64))
- ✅ Papers by arXiv id, DOI, BibTeX or Zotero ([#94](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/94))
- ✅ GitHub repos, code files and Jupyter notebooks ([#93](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/93))
- ✅ Web pages saved as files; Google Docs, Slides and Sheets links; Dropbox links ([#89](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/89))
- ✅ Zip files, email and subtitles ([#95](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/95)); LaTeX ([#91](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/91)); RTF and OpenDocument ([#98](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/98))
- ✅ Notes from Notion, Obsidian, Kindle, Google Keep, Bear and Logseq ([#97](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/97))
- ✅ Chat exports from ChatGPT, Claude, WhatsApp and Telegram ([#96](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/96))
- ✅ RSS feeds and podcasts ([#92](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/92))

## 0.3.1: Fixes (now)

- ✅ A blocked web page (an "Access Denied" page, say) is saved as if it were read, instead of failing ([#137](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/137))
- ✅ Web page sources don't keep their figures and pictures ([#151](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/151))
- ⬜ The voice pauses mid-sentence, and narration pace should fit each video
- ✅ The reviewer setting is ignored when a stopped video is resumed: it is sent only on the first start ([#152](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/152))
- ✅ In a browser, the path box of Open a folder reloads the page ([#136](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/136))
- ✅ A one-item plan made outside Make shows as a plan, not as the thing it made ([#155](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/155))
- ✅ Use an API key: paste a key from OpenRouter, DeepSeek, OpenAI, Anthropic or others, and the app sets up what it needs on its own, with that key's models in the picker ([#31](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/31))
- ✅ More agents: Mistral Vibe, Gemini CLI and Qwen Code ([#157](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/157))
- ✅ All the app’s words in one English file, so anyone can translate it ([#153](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/153), [how](TRANSLATING.md))
- ✅ A docs page on how cite-checking works: what is checked, what happens when a cite fails, and what isn't checked ([#150](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/150))
- ✅ Docs answer the questions people asked, each with a heading to link to ([#158](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/pull/158))
- ✅ Every agent gets its own shell, files and web in a video's folder, held by its own lock, with a Full access switch where nothing can hold it
- ✅ An Install button for an agent that is not on your computer, running its own installer once you say yes ([#62](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/62), step 3)
- ✅ Use my script: the video says your own words, word for word ([#164](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/164))
- ✅ Download all of a plan's videos as one zip, and duplicate a project
- ✅ Brazilian Portuguese, the first translation
- ✅ French
- ✅ Report this on every error, and usage statistics only if you say yes
- ✅ Measured time and cost per minute of video for each agent and model ([time and cost](guide/time-and-cost.md))

## 0.3.x: Loose ends

- ⬜ Make test videos and fix what they show, one round at a time, then compare with the old videos side by side
- ⬜ Landscape videos ([#47](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/47))
- 🟡 Setup with no terminal: the Install button is done; the free voice by default, a guided voice key and ffmpeg included are next ([#62](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/62))
- ⬜ Use Open Sourcebook from any app that supports MCP ([#63](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/63))
- ⬜ Safer folder sync: ask before removing many files, a Trash, files that cloud drives keep online only
- 🟡 Videos on every agent: each has the same tools now, and five have made a full video ([#8](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/8))
- ⬜ Export flashcards to Anki
- 🟡 Reddit links read only the title; the app now says so and suggests pasting the post ([#90](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/90))
- ⬜ Windows and Linux out of beta ([#9](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/9), [#12](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/12))
- ✅ Release notes for each version ([`docs/RELEASES.md`](RELEASES.md))
- ⬜ Slack and Teams exports ([#96](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/96)); Evernote and Anki decks ([#97](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/97))

## 0.4: More than videos

- ⬜ A podcast with two or more voices talking ([#68](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/68))
- ⬜ Slide decks, infographics and data tables ([#69](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/69))
- ⬜ Better guides and mind maps ([#67](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/67))
- ⬜ Search across all your sources by meaning ([#65](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/65))
- ⬜ A feed that doesn't mix videos, quizzes and guides ([#61](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/61))
- ⬜ Mark every line that isn't from your sources ([#5](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/5))
- ⬜ Edit your files safely: revised copies with versions, your original never touched
- ⬜ Harder sources: math in PDFs ([#91](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/91)); Pages, Keynote, Numbers and old Office files ([#98](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/98)); OneDrive and Spotify links

## 0.5: Learning actively

- ⬜ Explain this: a short drawn explanation of a passage you select ([#1](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/1))
- ⬜ Explain it back out loud ([#2](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/2))
- ⬜ A whiteboard to think on, with the agent drawing alongside ([#72](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/72))

## Later, when there's time

- ⬜ Worlds for the other 10 styles, one at a time: atlas, chalkboard, collage, comic, ink, kinetic, neon, plate, sketchnote, terminal ([#3](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/3))

## 1.0: Everywhere, and stable

- ⬜ The iPhone app: flashcards, audio and guides ([#4](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/4))
- ⬜ Signed apps, with no warning on first open
- ⬜ The video engine as a project of its own

## Always

- Agents run end to end and fixed where they break ([#6](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/6), [#7](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/7))
- What the README claims, tried for real ([#31](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/issues/31))
