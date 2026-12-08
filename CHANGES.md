# What is new in Open Sourcebook

The newest first. `opensourcebook update` prints the lines here that your copy did not have yet, so each line is written for a person using Open Sourcebook: what they can now do or will notice, in a sentence. How to add one is in `CONTRIBUTING.md`.

The lines are kept under the day they landed and are never reordered, because an update compares them. Each version's notes, grouped and in short, are in [`docs/RELEASES.md`](docs/RELEASES.md): **0.3.0** (2026-12-01) is everything from 2026-12-01 down to the 0.2.0 lines of 2026-11-28.

## 2026-12-08

- An update that was cut off part way is finished by the next update or the next start, Update and restart says when an update failed, and a full disk ends with one plain line.
- The example on Home is now "How your eye sees colour": a web page, a YouTube lecture and a PDF, with a finished video, a quiz, flashcards and an audio walk-through that play with nothing downloaded, and chats that show a cited answer, things asked for in the chat and a study plan ready to start on your own agent.
- With "Check that cites support what they say" on (Settings › What makes what), flashcards, quizzes, guides and audio have each quote checked at the end too: the maker gets one go at fixing a cite that may not support its line, and what stays marked shows on the cite.
- Under a chat answer, "Check the cites" asks your agent, in a fresh turn, whether each quote supports the sentence it sits on, and marks the ones that may not with a reason. With Settings › What makes what › Check the cites of every answer on (off by default), each answer is checked before you see it, and your agent gets one go at fixing a flagged cite. Answers take longer.
- With no default for the chat set in Settings, a new chat starts on the agent, model and effort you last picked in a chat, and remembers it after a restart. A default you set still wins.
- The sounds a video can use are new and free for any use, commercial use included.
- A new video is no longer reviewed by a second look unless you turn it on (Settings › What makes what › Reviewed by, or the make sheet), so videos finish sooner.
- A finished video that wasn't reviewed has "Review this video": a fresh viewer watches it, then its maker fixes what they found and anything you asked for. The video before the review stays beside the reviewed one, and you keep whichever you like.
- In-app updates now download only from Open Sourcebook's own GitHub releases, and usage statistics send an agent, model or style only when it is a built-in one (anything else is sent as "other").
- In a copied project's chats, plans and things made in the original show as a plain note and can no longer change the original.
- A scene the agent draws with a lifted shadow, dashes, a clip or a tint is no longer refused.
- "Use my script" no longer refuses a scene over curly or straight quotes, "…" or "...", spacing around dashes or unusual spaces, and a script too short for a video is turned down at once with how many words it needs.
- A stopped video goes on with your script as it is now, and without it once Use my script is off. A stray `*` no longer shows up in a video's words or captions.
- Asking for a review of a finished video keeps how it sounds: one made without sound stays silent, and one made in a voice that is no longer set up is not spoken again in another voice. Stopping a review takes you back to Review this video, and the reviewer you pick shows by name.
- Installing an agent from the app runs only with your yes to the exact line shown, an install that takes too long is fully stopped, and the Install button can't start the same install twice.
- `opensourcebook source add --use-anyway` adds a link whose page says it is gone or broken, and a link you already saved is no longer questioned when its page has since gone.
- The model list no longer re-checks your agent on every ask after a failure, and signing out of Claude Code or Codex shows at once.
- French setup counts its steps right.
- Setting up ElevenLabs or Speechify now shows what it costs (with a link to its prices), numbered steps to get a key with the pages to open, and where to paste it, with the free voice on this computer and its Install button right beside it.

## 2026-12-07

- A link whose page came back as not found or with a server error now asks "Use it anyway?" before it is added, and a page where only a little text could be read says so when you add it.
- When a Reddit post link is added and Reddit only lets us read its title, the app now says so and suggests pasting the post's text instead.
- When your agent stops before the video is drawn, Open Sourcebook tells it once what is missing (like a plan it has to fix) and lets it carry on, instead of failing straight away.
- A drawing the agent writes with a setting the video can't show, or a circle or arc given a name, is now turned back with the right way to write it, and the agent sees a note when words may be hard to read on the colour behind them.
- Antigravity's usage now shows its real fresh input tokens instead of 0 when most of the prompt came from cache.
- Models no longer vanish from the picker when the list can't be loaded for a moment; the last list stays and it tries again.
- An agent that isn't on your computer yet has an Install button in setup and in Settings › Providers: it shows the exact line it will run, runs that agent's own installer once you say yes, and if it fails it says what went wrong and the line you can run yourself.
- When making a video, turn on Use my script and paste your own words: the video says them word for word, and your agent only splits them into scenes and draws them.
- A plan can download all its finished videos at once, as one zip named after the plan with each video under its own title, and it says how many were included and how many are not finished yet.
- A project can be duplicated from its menu into "<name> (copy)" with the same sources, and its chats too if you tick "Also copy the chats"; the original stays as it was.
- Open Sourcebook now speaks Brazilian Portuguese, thanks to @MrN3wbi3.
- Open Sourcebook can now be shown in French, thanks to @devrajbando.
- Every error has a "Report this" button that shows the short report first (app version, system, agent and error code, nothing from your sources) and opens it as a new GitHub issue in your browser for you to send.
- Open Sourcebook now asks once whether to share usage statistics. Only anonymous numbers: which features are used, and how many people use Open Sourcebook. Settings › Updates has switches for that and for checking for updates automatically.
- The desktop app looks for a newer version through Open Sourcebook's own small server, sending only the version and the system, and goes to GitHub as before when that server does not answer.
- The docs now have measured time and cost per minute of video for each agent and model, a free setup with exactly what to click, a page on what leaves your computer, and pages on how Open Sourcebook is built, with a picture of how the parts connect.
- The time and cost page is now Compare models: a short answer first, one table of every agent, model and effort, two charts you can hover, the same topic at each effort to watch side by side, and what we learned.

## 2026-12-06

- An agent with no lock on your computer (Mistral Vibe everywhere; OpenCode, an API key, Gemini CLI and Qwen Code off a Mac; most agents on Windows) now has a Full access switch, in setup and in Settings › Providers. It is off until you turn it on; on, the agent works in a video's folder with its own commands, files and web, like the others, with nothing holding it there. Settings shows "Runs inside its own lock" for an agent that has one.
- Antigravity now makes videos the way Claude Code and Codex do: it works in each video's own folder with its own shell, files and web search on your Google sign-in, held to that folder by Antigravity's own sandbox, and it can now read the skills, long answers and preview pictures it was missing before. The first time, Open Sourcebook checks on your computer that the sandbox holds (about a minute).
- A video no longer stalls after one scene is changed: the scenes after it are built again by Open Sourcebook itself when the video renders, and only a scene that really stops building is sent back, with the reason.
- When a scene points at something an earlier scene drew, the answer now says once what to do (write that thing's line again under `@0 carry`), instead of one "not on the board" line for every part.
- A camera that cuts off what it frames now says why and gives a zoom that works; before, following its advice could be refused again.
- In a Dijkstra map, the distance beside a town no longer lands on a road's number, and each road's number sits clear of its own road and the other roads.
- A scene that shows only words when its plan asked for drawings is now told so in the first line of the answer.
- A drawing placed where the captions are written is now sent back when the scene is built, with the thing, the seconds and the fix (move it up), so captions no longer cover part of the picture.
- Every refusal a video's agent got is kept in full in the video's folder (`refusals.log`), so a run that went wrong can be read back.
- More agents take the effort you pick: an API key (as OpenCode does), Qwen Code and Gemini CLI (low or high), and Mistral Vibe offers extra high and max too. GitHub Copilot's effort goes by the flag its CLI names today.
- Cursor and GitHub Copilot can be signed in from the app's sign-in button, and Antigravity now shows whether it is signed in.
- Antigravity's chat no longer asks for a model it does not have, and the model picker shows the models your account really lists.
- GitHub Copilot's model picker shows the models its CLI knows, and its token counts no longer count cached input twice.
- A file an agent reads with its own tools now counts for OpenCode, an API key, Cursor, GitHub Copilot and Antigravity, as it did for Claude Code and Codex, so their videos are not stopped before the first beat for a skill they did read.
- Under the hood, a turn can now hand the agent pictures and go on from the agent's earlier session (Claude Code, Codex, OpenCode, an API key, GitHub Copilot; sessions on Antigravity too). The chat does not use these yet.
- The effort you pick for OpenCode now reaches it, as the model's own variant. A model without that effort stops and says which effort and which model, so you can pick another.
- Cursor now makes videos with its own shell, files and web search in each video's own folder on a Mac or Linux, held to that folder by Cursor's own sandbox, and it takes pictures and goes on from its earlier session. On Windows it keeps its file tools only.
- Qwen Code works in a video's own folder with its own shell, files and web on a Mac, held there by its own sandbox.
- GitHub Copilot works in a video's own folder with its own shell, files and web on your Copilot sign-in, held there by Copilot's own sandbox (tried on a Mac; Linux and Windows by its help).
- OpenCode and an API key work in a video's own folder with their shell, files and web on a Mac, held there by Open Sourcebook's own sandbox around OpenCode; elsewhere they keep their file tools only.
- Mistral Vibe works in a video's own folder with its file tools and web search, and reads the video's sources beside it; its shell stays off, as nothing in Vibe holds one.
- Gemini CLI works in a video's own folder with its own shell, files and web on a Mac, held there by its own tool sandbox (not yet tried on a real model).

## 2026-12-05

- Every word the app shows is now in one file, so the app can be translated: a new language is a copy of that file with the words translated (docs/TRANSLATING.md says how). Once there is more than one language, Settings › Appearance has a Language list to pick from.
- You can use an API key instead of a coding agent: in Setup or Settings › Providers pick API key, choose who it is from (OpenRouter, DeepSeek, OpenAI, Anthropic and more) and paste it, or try free models with no key; Open Sourcebook sets up the rest by itself and the pickers list that key's models.
- Chat and every maker now run only through your agent; the old setting for a model API key on the engine is gone. A key of your own still works through OpenCode.
- A plan of one thing made outside Make, from the chat say, now shows as the thing it made (a video, a quiz, a guide) in Made here, the chat, the Library and the player, once it has started.
- A stopped video that you start again now uses the reviewer you have picked for it then, not only the one it started with.
- The docs have a Questions people ask page, a How it works page, a Free, and what it costs page, install steps for each system with what to click the first time, and a note on local models, so most questions have a heading to link to.
- A web page you add keeps its figures and pictures: they are saved beside the page and its Markdown, which point to them, and videos and guides can show them like a PDF's figures.
- A new docs page, How cite-checking works, says exactly what the word-for-word check on a cite compares, what happens when a cite fails in the chat and in each thing made, and what the check does not prove.
- Open Sourcebook on your computer now runs the engine and the web app as plain Node programs, so starting no longer needs the Workers local runtime.
- Large PDFs, spreadsheets and uploads are read further: figures from long PDFs, every sheet and row of a spreadsheet, and files up to 512 MB; long sources keep up to a million characters, and makers still read a compact outline rather than the whole text at once.
- A video with many passages no longer drops ones past the old limit; the writing prompt summarises each source instead of listing every preview line.
- Oversized pictures from a tool call are shrunk to fit the agent instead of being dropped silently; the original file on disk is left alone.
- Three more agents can be yours: Gemini CLI, Qwen Code and Mistral Vibe, each on the sign-in or key you set up in it, with only Open Sourcebook's tools.

## 2026-12-03

- A blocked web page ("Access Denied", "Just a moment…", and the like) is no longer saved as if it were read; the source says the page could not be opened.
- In a browser, typing a folder path in New project › Open a folder and pressing Enter or Use picks the folder instead of reloading the page.
- Page titles and feed text now show curly quotes, dashes and other numbered characters as themselves, instead of keeping codes such as `&#8217;`.

## 2026-12-01

- Project cards and the Library zoom a video's picture in on its drawing, so a tall or dark video fills its card, and a crop never cuts a line of text in half. A project made from a folder shows the folder's name (its whole path on hover), a project with nothing made shows its own name clearly on a soft panel, and the Library no longer lists things from archived projects.
- Settings › Voice now ticks the voice a service speaks with when you have not picked one (Heart for the voice on this computer), so it no longer looks as if no voice is chosen.
- Project cards and the Library now show a finished scene of each video, drawn in full, instead of its first second; a tall video fills more of a wide card, and pictures appear faster and at once when you come back. A project shows its best thing made, a video before a newer quiz; one with nothing made yet shows a good picture from its own sources, or a plain soft panel when they have none. Quizzes, flashcards, guides and audio show their first words over their mark.
- Settings › Updates can start Update and restart from its own row, and a copy that cannot update itself says why with a Check again button.
- Settings › Voice shows each voice service as a card with what it needs and whether it is set up, and a long voice list shows five at a time and can be narrowed by language.

## 2026-11-30

- A guide figure's source link opens the source at the figure's page.
- A source's saved files and kept podcast audio now appear in its reader.
- Adding sources has GitHub and Paper beside YouTube, Google Drive, Link and Paste text, a "What can I add?" list of everything a source can be, and a small note in the link field that says what a link was taken for (an arXiv paper, a DOI, a GitHub repo, a podcast) as you type. New project now opens on Pick sources, or on whichever way you used last.
- Add a paper by its DOI, arXiv id, BibTeX file or Zotero link, a GitHub repo or file, a code file, a Jupyter notebook, an RSS or Atom feed, or a podcast link as a source; code in a source is shown with syntax colours.
- A web page you add is kept as the page and its text as Markdown, and a Google Docs, Slides, Sheets, Drive or Dropbox link shared with anyone who has it is read and kept as the file itself.
- Older Word, PowerPoint and Excel files (.doc, .ppt, .xls) and EPUB books are read with no key, and with the launcher running, scans, photos of notes, recordings and video links are read on your own computer: text in pictures, speech to text and a video's own captions.
- Add ZIP bundles, EML email and MBOX mailboxes, SRT and VTT subtitles, LaTeX, RTF and OpenDocument files as sources; supported files in a bundle and email attachments become separate sources.
- Add exported notes and chats as sources: notes, highlights, checklists and conversations become individual readable files, with bundled media kept beside them.
- Videos can show code in any language, coloured from the style's own palette, and show it running line by line from the steps your agent recorded when it ran it. Tables get their own look (plain, ruled, grid, striped, boxed or banded), and a new card shows a term, a number, a rule or a quote.
- A long quote read over a still picture is pointed out to the agent while it works, with ways to move it along with the voice.
- Guides and videos can show the real figures from your PDFs, with their caption, source and page under them.
- The style picker always shows each style's current look: its picture is drawn from its own world and drawn again whenever the style changes.
- Videos can show real screenshots of websites, a whole page, a scrolled screen or one part of it, and a few seconds of recorded use.
- Stop a video to change its brief, length or style while keeping the saved draft, and optionally approve its scene list before drawing starts.
- Before starting a plan, pick one style for all its videos; each video can still have its own style.
- When a newer version of Open Sourcebook is out, an Update available button appears at the top right of every screen. It shows what is new, and Update and restart installs it and opens Open Sourcebook again, in the desktop app, the one-line install, `npx` and a git clone. Settings › Updates shows the version you have, with a Check for updates button.
- Four styles are offered for now: Whiteboard, Blueprint, Flat illustrated and Documentary, the ones rebuilt as whole worlds. The other styles stay in the app, hidden, until they reach the same bar.
- While it writes a video, the agent now sees each scene as phone-size frames at its key moments, with the words spoken at each and what was measured, and says what it saw before it moves on, so a title over a picture or an empty lower half is caught as it works rather than only in the finished video.
- Scenes now cut into each other the way the explanation moves: a subject that continues carries over, a shape that becomes another morphs, a visual rhyme matches, a jump of time dips, and a list advance wipes, with the same choice used less often in a row.
- Whiteboard videos are one board: nothing is wiped between scenes, each scene draws where it chooses and can go back to, morph, grow from or erase anything drawn earlier, and the last shot pulls back to show the whole board.
- Videos now design their own pictures from the idea, with a page the agent opens while planning on drawing mechanisms whose parts move and on rebuilding the tables, graphs and equations a source cites as they are said.
- A program-drawn mechanism can now be animated as one body, with named actions you can trigger again and again and a pose that continues from one beat to the next.
- Blueprint drawings now default to shaded parts, hidden edges, mounting details and monospaced callouts, with hatched section views that can be pulled out and enlarged.
- Technical callouts now move clear of part outlines and other writing as the drawing and camera move.
- Flat illustrated scenes now let each idea choose its own composition, custom drawn motion and rhythm instead of fixed layout or animation presets, with subjects that can run past an edge and an optional moving depth background.
- A video whose plan, notes or sources grow very long no longer loses part of its instructions: the extra is kept whole and the agent opens it in pages when it needs it, and long instructions reach Codex without the command-line limit getting in the way.
- Home now has one New project button beside the Projects heading. It opens on Open a folder: choose a folder, the name is taken from it, and Keep in sync (on at first) keeps the project in step with the folder; turn it off to read the files once. Pick sources is the other tab, with files, YouTube, Google Drive, a link or pasted text, as before.

## 2026-11-28

- Videos now design scenes directly around the idea instead of falling back to one repeated slide layout, carry objects smoothly across scenes instead of starting every scene blank, plan automatic camera moves, rebuild source diagrams and charts as editable drawn parts with the new `osb` inspection tools (`pdf`, `img`, `chart`), check bold stroke and spacing legibility for phones, and give Whiteboard, Blueprint, Flat illustrated, and Documentary distinct motion worlds (also fixing stray `\N` text escapes in uppercase styles).
- The website now offers desktop downloads for Mac (Apple Silicon), Windows and Linux, with instructions for opening the unsigned apps. Windows and Linux builds are beta: each release is installed, started and stopped on those systems automatically, but few people have used them yet.
- Starting a local copy now uses the same database configuration every time, so a separate deploy configuration cannot hide your projects. If just one earlier database has projects, they are recovered into the shared database with the earlier file kept as a backup; if several have projects, Open Sourcebook names them and leaves them untouched.
- Desktop packages now include Node and ffmpeg for their system, and app updates choose the matching download while keeping your projects and settings.
- A Copy button now shows it worked: it turns green with a check and says Copied for a moment.
- When a coding agent is installed but you are not signed in, setup now has a Sign in button: it opens your browser, you sign in there as usual, and this page notices by itself and connects the agent, with no terminal. It is there for Claude Code and Codex. The voice in the list of what your computer needs is now grey and says it is set up in the next step, instead of red.
- A clone started with `npm start` now keeps your projects and settings in the same app data folder as the desktop app (`~/Library/Application Support/Open Sourcebook` on a Mac), so you see the same projects in both. The first start moves a clone's own folders there once when that folder has no projects yet; when it has some, nothing is moved and one line says which old folders you can delete. With both open they share one running copy, and quitting the desktop app leaves a clone's copy running. `--data <folder>` starts a private copy with its own projects.
- Setting a video's reviewer to off now stops its fresh viewer turn, and a reviewer you picked watches the finished video on that agent, model and effort.

## 2026-11-27

- On Windows, setup now shows the Windows install line for each agent instead of the Mac and Linux one; an agent with no Windows line shows its install page instead.
- First-time setup now starts with a short list of what your computer has and what it still needs: Node, ffmpeg, a coding agent, its sign-in and a voice. Each row says where it stands, and Check again looks once more after you change something.

## 2026-11-26

- Settings > Backups saves every project in one file, with its sources, chats, plans and everything made, videos included, and restores it here or on another computer. A project you have already is never changed unless you choose: keep both, or replace yours. Files of a linked folder stay where they are; the backup keeps where they were.
- Settings > Backups can back up every project once a week into the Backups folder of your library, keeping the newest few (four unless you pick another number), and says when the last one was made. It is off until you turn it on, because each backup holds every video you made and goes into your own folder. `opensourcebook backup` makes one now.
- In the desktop app, a page that asks for a fresh one after Open Sourcebook was started again shows it in the app's own window, not in your browser.
- Home has two ways to start a project. Open a folder turns a folder on your computer into a project named after it, its files the project's sources: while Open Sourcebook runs, a file you add, change or remove there shows in the project on its own within a few seconds, and its card shows the folder and Synced. New project picks files and links from anywhere, as before, and is not kept in step with them.
- You can now drag a video's progress line to rewind or skip ahead; it follows your pointer while you drag and moves the video when you let go.
- Open Sourcebook no longer slows your computer down while it reads a web page, and videos play without pausing every few seconds. The engine had kept trying to download a whole browser (about 150 MB) in the background, and every video seek read the whole video file again; now pages are read without that browser and a video sends only the part being played. Run `opensourcebook update` to get it.

## 2026-11-24

- A video can be downloaded: the download button in the bar above it saves the file to your computer, named after the video's title.
- Videos work on a copy installed with the one-line install. Before, every video failed at once with "Something went wrong while making this video", because the folder a video is made in sits inside `~/.opensourcebook` and was refused. Run `opensourcebook update` to get it; if you had set `SCENES_DATA_DIR` to get around it, you can keep it or take it out.
- Videos have more styles to pick from: twelve instead of four, among them Comic, Neon, Whiteboard, Collage, Kinetic type, Textbook plate, Map and timeline and Documentary. Each shows its picture when you choose.
- The iPhone app's code is now in one folder, `ios/`, under the name Open Sourcebook. If you build the app yourself, open `ios/OpenSourcebook.xcodeproj`, and move your own `Config/Local.xcconfig` to `ios/Config/Local.xcconfig`. Its ids did not change, so a build installs over the app you have.
- The name is now Open Sourcebook everywhere, not only in the web app. You have nothing to do: your projects, sources, paired phones, voice and settings are found as they are. The folder that keeps them inside your copy, `.re`, is renamed to `.opensourcebook` once, the first time you start after updating.
- The command is now `opensourcebook`, with no short form. `npm start` works as before. If you made `re` a command with `npm link`, run `npm link` once more in the folder to get `opensourcebook`; the `re` you already have keeps working until you remove it.
- Settings you wrote yourself under the old names (`RE_...` in an `.env` or `.dev.vars` file or in your shell) are still read. New files use `OPENSOURCEBOOK_...`.
- If you installed the skill for your own agent, run `opensourcebook skill install` once more: it takes away the old copy it wrote and puts the new one in its place.
- The licence is now MIT (it was Apache 2.0). The fonts, Remotion and the other things it ships or depends on keep their own licences, listed in `docs/THIRD-PARTY.md`.

## 2026-11-23

- The web app is redesigned and shows the name Open Sourcebook. Home is only your projects; a fresh install opens first-time setup (connect your agents, give videos a voice, try it); a project has Sources, the chat, and Make with Made here; on a phone Home shows your projects and Library is the feed.
- Every way of asking for one thing, a tile, a word in the chat or a plan item, opens the same make sheet, filled in, and nothing is made until you press its button. If you used to type `/quiz ...` and have it made at once, the sheet now opens first; `opensourcebook make` in a terminal still makes at once.
- Settings > What makes what is the one place for defaults: who answers the chat, who makes and who reviews each shape, and the voice. Picking something on a make sheet or a plan item now changes only that one thing and no longer becomes the next default.
- Nothing is preferred. Agents are listed A to Z, and when several are ready and none is picked, the app asks which one instead of choosing, and makes nothing until you pick.
- Each pick says how long it usually takes, from runs on your computer with the same agent, model and effort, and says "no time yet" when there are none, never a guess.
- The voice is set up in the app (first-time setup or Settings > Voice): a service, its key (kept in `.opensourcebook/voice.json`, never shown again but its last four characters) and a voice with a sample. It wins over `services/scenes/.env`, which still works.
- On a video's talk thread, Remake this scene makes one scene again from a note of yours, and the new video takes the old one's place.
- A made thing or a plan can be removed from Made here or the Library (it asks first), and one item of a running plan can be stopped while the rest goes on.
- Sources can be a whole folder or a Google Drive, Docs, Slides or Sheets link shared with anyone who has the link.
- The database gains new tables the first time Open Sourcebook starts after updating; your projects are kept.
- `opensourcebook makers` shows who answers the chat and who makes and reviews each shape, and `opensourcebook makers set`, `set-all` and `review` pick them; when several agents could do something and none is picked, Open Sourcebook says which thing needs a pick and the command that sets it.
- Starting Open Sourcebook no longer installs packages again just because the files are new (a fresh checkout), and it never installs into a `node_modules` that is a link to another folder.
- While a video's scenes are drawn, the step says "Drawing scene 3", and "of 5" only once the video is put together whole.
- Settings > Advanced > See what the agents are doing opens Activity: what is being made right now with its live step, and every agent turn with what it was for, how long it took, its tokens read and written and its tool calls, with totals for today and the last 7 days.

## 2026-11-22

- Projects now fill the full width under a top bar with Projects, Library and search, with a plus card in the grid to start a project from files, a link or text.
- Videos default to a balanced work model at high effort while chat and quick makers stay fast, and you can pick and remember the agent, model and effort for any video with rough time and plan usage shown.

## 2026-11-21

- Every agent turn now appends its token counts, cache tokens, reported cost, duration and tool calls to `.opensourcebook/logs/usage.jsonl`.

## 2026-11-20

- The chat's model picker and Settings show each agent's real logo (Claude Code, Codex, OpenCode), and each model shows the logo of the company that made it, such as Anthropic, OpenAI or Google.
- A quiz can be a practice exam: give it a time limit and the format your real exam has, in your own words, and it is written to match. It opens on a Start screen, counts down, ends as it stands when the time runs out, and gives your mark with a breakdown by topic.
- A quiz can now ask you to put things in order, match pairs, fill in the gaps of a worked solution, draw a line on a graph, or name the marked parts of a picture from your sources. Pick which kinds a quiz uses in its settings; `opensourcebook quiz show` and `opensourcebook quiz answer` take them too.
- Flashcards can now ask you to name the marked parts of a picture from your sources, or to draw a line on a grid, and the card marks itself by your answer.
- Give a plan's stages days: say "quiz me on this by Friday" or set a day on a stage, and Home lists what is due today, this week and what you missed. Missed a day? One press moves the days on from today. Turn on reminders in Settings to get a notification while Open Sourcebook is open.
- A new thing to make: a **guide**, a page or a few of notes from your sources with a cite at every claim. Print it, or change any point, heading or section yourself; a point you change keeps the original words so you can put them back. Ask for one with `/guide` in the chat, from the Studio, or `opensourcebook make guide`.
- Videos and audio can have a voice from Speechify, whose free account reads a few hours of narration a month: put `SPEECHIFY_API_KEY` in `services/scenes/.env`. An ElevenLabs key, when set, still wins.
- Videos and audio can have a voice with no key: Kokoro, a free voice that runs on your own computer and sends nothing anywhere. Run `npm run voice:kokoro` in `services/scenes` once, then set `SCENES_VOICE=kokoro` in `services/scenes/.env`. It is less natural than ElevenLabs.

## 2026-11-19

- `npm run update` (or `opensourcebook update`) gets the newest version of Open Sourcebook, installs again only what changed, restarts Open Sourcebook if it was running and says what is new. Your projects stay as they are.
- Open Sourcebook says at start, in one quiet line, when a newer version is out.
