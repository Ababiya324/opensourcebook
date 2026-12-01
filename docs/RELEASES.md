# Releases

Each version of Open Sourcebook, newest first, with the notes its release page carries. `CHANGES.md` is the other list: the one `opensourcebook update` prints, one line at a time, to a person whose copy is behind. This page is for people deciding whether to try Open Sourcebook, and for anyone linking to a version.

A version is the `version` in the root `package.json`. Tag it as `v` and that number (`v0.3.0`) on the commit the notes describe, and publish a GitHub release for the tag with these notes: publishing it starts `.github/workflows/desktop-release.yml`, which builds the Mac, Windows and Linux apps and attaches them. Until 1.0, a new middle number (0.3.0) is a version with new things to make or do, and a new last number (0.3.1) is fixes only.

## Unreleased

Nothing yet. What lands on main after 0.3.0 goes here, one line each, and moves into the next version's notes when it is tagged.

## 0.3.0 (2026-12-01)

Better videos, and almost any kind of source. Videos now move like motion graphics instead of slides, in four styles that are each their own world. You can add papers, code, feeds, podcasts, email, notes and chat exports as sources, and the app tells you when a new version is out and updates itself.

**Videos and the 4 styles**

- Four styles are offered for now: Whiteboard, Blueprint, Flat illustrated and Documentary, each rebuilt as a whole world with its own space, light, camera and transitions. The other styles stay in the app, hidden, until they reach the same bar. The style picker always shows each style's current look, drawn from its own world.
- Each scene is designed around its idea instead of one repeated slide layout, objects carry over from scene to scene, and the camera plans its own moves. The agent designs its own pictures, can draw mechanisms whose parts move as one body, and rebuilds a source's tables, graphs, diagrams and equations as drawn parts it can animate (with the new `osb pdf`, `osb img` and `osb chart` tools).
- Scenes cut into each other the way the explanation moves: carry over, morph, match cut, dip or wipe.
- Whiteboard videos are one board that grows: nothing is wiped, a scene can go back to anything drawn earlier, and the last shot pulls back to show it all.
- Blueprint drawings have shaded parts, hidden edges, mounting details and hatched section views, with callouts that stay clear of the drawing as it moves. Flat illustrated scenes pick their own composition and motion.
- While it writes a video, the agent looks at each scene as phone-size frames with the words spoken at each, and says what it saw before moving on.
- Videos can show code in any language, coloured from the style's palette, and show it running line by line from the steps your agent recorded. Tables get their own look, and a new card shows a term, a number, a rule or a quote.
- Videos and guides can show the real figures from your PDFs, with caption, source and page. Videos can show real screenshots of websites and a few seconds of recorded use.
- A long quote read over a still picture is pointed out to the agent, with ways to keep the screen moving.
- Stop a video to change its brief, length or style and keep the saved draft, and approve its scene list before drawing starts if you like. Pick one style for all the videos of a plan.
- A video whose plan, notes or sources are very long no longer loses part of its instructions.

**Sources**

- Add papers by DOI, arXiv id, BibTeX or Zotero; GitHub repos and files, code files and Jupyter notebooks; RSS and Atom feeds and podcasts; ZIP bundles, email (EML and MBOX), subtitles, LaTeX, RTF and OpenDocument; exported notes and chats; older Word, PowerPoint and Excel files; and EPUB books.
- Scans, photos of notes, recordings and video links are read on your own computer: text in pictures, speech to text and a video's own captions.
- A web page is kept as the page and as Markdown, and a shared Google Docs, Slides, Sheets, Drive or Dropbox link is kept as the file itself.
- Adding sources has GitHub and Paper tabs, a "What can I add?" list, and a note that says what a link was taken for as you type.
- One reader for every kind of source, with a source's saved files and podcast audio in it, and a guide figure's link opens the source at its page.

**Voices**

- The free voice on your own computer (Kokoro) is timed to each word and has 28 voices to pick from.
- Settings › Voice shows each voice service as a card with what it needs and whether it is set up, a long voice list can be narrowed by language, and the voice a service uses when you have not picked one is shown as in use.

**The app**

- When a new version is out, an Update available button appears at the top right. It shows what is new, and Update and restart installs it and opens again, in the desktop app, the one-line install, `npx` and a git clone. Settings › Updates shows your version with Check for updates.
- Home has one New project button: open a folder, kept in sync, or pick sources from anywhere.
- Setup has a Sign in button for Claude Code and Codex when they are installed but not signed in, with no terminal.
- Project cards and the Library show a finished scene of each video, zoomed in on its drawing, or a good picture from the project's sources.

**Fixes**

- A crop on a card never cuts a line of text in half, a project made from a folder shows the folder's name, and the Library no longer lists things from archived projects.
- A copy that cannot update itself says why, with a Check again button.

**What is rough**

- The new videos have not yet been judged side by side with the old ones on many real topics.
- Windows and Linux are beta: built, installed, started and stopped automatically on each release, but few people have used them yet.
- The apps are unsigned, so the first open shows a warning; the release page says what to click.

Thanks to @AMAN240310 for the Sign in button in Setup (#85).

## 0.2.0 (2026-11-28)

Desktop apps for Mac, Windows and Linux, and one shared database for the desktop app and a clone.

- Each desktop app includes Node and ffmpeg for its system, and updates download the file for the system they run on. Your projects and settings are kept.
- `npm start` in a clone and the desktop app see the same projects. If one earlier database has projects, they are copied in and the old file is kept as a backup. If more than one has projects, nothing is touched and each one is named.
- A Copy button shows it worked.
- Turning a video's reviewer off stops its review, and a reviewer you pick uses the agent, model and effort you chose.

Thanks to liyusha7 for Remake this scene asking first (#39), the Speechify fix (#41), the clean Mac check (#49), the viewer's model and effort (#50) and the rising end card (#80); Am3n120 for downloading a video (#48); @TariQMah for the draggable progress line (#74); @daocuong11 for the Windows install line (#75) and the reviewer-off fix (#77); and @AMAN240310 for the setup check (#76).

## 0.1.0 (never tagged)

The notes for the first version, kept as they were written. 0.1.0 was never tagged on its own, so all of it first shipped in 0.2.0.

Open Sourcebook turns your notes, slides and PDFs into a video to watch, flashcards to swipe, a quiz to check, audio to listen to and a guide to keep, all made from your own sources by the coding agent you already have. Ask it a question and every claim in the answer shows the exact words it came from. It runs on your own computer, with no server of ours and no new account.

**What it makes**

- **Cited answers.** Each claim in a chat reply carries a cite, checked word for word against your source, and a cite opens the passage it came from.
- **Videos.** Short explainers drawn scene by scene in a style you pick, from a shelf of 50 pieces (timelines, number lines, graphs, flows, loops, maps and more). With no length asked, a video is about a minute.
- **Flashcards.** Cards you flip and mark. A card you miss comes back in the same sitting, and every card comes back on later days until it sticks. A card can also ask you to label a picture from your sources or draw a line on a grid.
- **Quizzes.** Graded questions with feedback, each tied to the passage it tests. A question can be a choice, a problem worked in steps, things to put in order, pairs to match, working to fill in, a line to draw on a graph or a picture to label.
- **Practice exams.** A quiz with a time limit and the format of your real exam, in your own words. It counts down and gives your mark by topic.
- **Audio.** One voice walking you through your sources.
- **Guides.** A page or a few of notes with a cite at every claim, to print or change by hand.
- **Plans.** An ordered path of videos, flashcards, quizzes, audio and guides through your sources, made for your goal and your time. Give its stages days and Home lists what is due; a missed day moves on with one press, and reminders can be turned on.

**Learning from it**

- **Explain it back.** Say an idea in your own words (`/teachback`) and Open Sourcebook checks it against your sources: what you got right, what you left out and what the sources say differently, each with a cite.
- **Mind map.** `/mindmap` draws the main ideas of your sources in the chat and how they link, and each idea opens its cites.
- **Talk back to anything.** Open a thread on a video's moment, a card or a quiz answer, and Open Sourcebook answers about that spot with cites, or makes it again with your change.

**How you use it**

- A word in the chat (`/video`, `/flashcards`, `/quiz`, `/audio`, `/guide`, `/plan`), a tile in the Studio, or the `opensourcebook` command from a terminal or your own agent's session.
- Your agent: Claude Code, Codex, OpenCode, Antigravity, Cursor or GitHub Copilot, signed in the normal way. The model picker shows each agent's and each model maker's logo.
- A voice: an ElevenLabs key, a Speechify key (its free account reads a few hours a month), or Kokoro, a free voice that runs on your own computer.
- A phone on the same Wi-Fi can open Open Sourcebook as a feed of everything you made, or of one project (`npm start -- --phone`).
- `npm start` checks your computer, installs what is needed and starts everything. `npm run update` moves your copy forward and says what is new.
- Settings > What makes what is one table of who makes and who reviews each shape, with which model and effort, and the voice.

**Fixes before the first tag**

- The chat says truthfully what of Open Sourcebook reaches the web.
- A caption never breaks inside a number, between a number and its unit, or inside a range.
- Sound and stills are made without the video service stopping to answer.
- Small grey text is easier to read, and screen readers find each screen's main part and heading, and hear a cite's words without the source's formatting marks.
- The first start lists the agents you don't have in one line, the `opensourcebook` command remembers the project you named, and something made on its own no longer opens as "1 of 1" in a plan.

**What is rough**

- Claude Code is proven end to end. Codex and OpenCode are less proven. Cursor and GitHub Copilot are built and tested against stand-ins, but not yet tried for real. Antigravity is built and has never been run on a real install.
- Tried on a Mac. Linux is only partly tried. Windows has its own automated checks, but they have not run yet, and it is not tested by hand (help wanted).
- Videos are good, not great, and take minutes to make. Twelve of the fourteen styles in the repo are offered; eight of them have not yet had a finished video watched, and any that fall short will be dropped. Sketchnote and Terminal are kept back until the pieces draw cleanly in them.
- Without a voice, videos have no sound and audio cannot be made. Speechify has been tested against a stand-in, not a real key. Kokoro sounds less natural than ElevenLabs and is tried on Linux only.
- A real phone has not been tried yet.

What works where, in full: https://github.com/Mikiyas-Meles-Assefa/opensourcebook/blob/main/docs/LIMITS.md#what-works-where
