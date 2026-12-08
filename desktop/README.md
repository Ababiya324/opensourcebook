# The desktop app

Open Sourcebook in its own window, opened like any other app. It starts the four programs when it opens and stops them when it quits, and it keeps them up to date by itself. It shows the same web app the browser shows, so nothing is built twice.

Desktop packaging supports macOS, Windows (beta) and Linux (beta). Each carries Node with npm, ffmpeg and ffprobe, so those programs need no separate install.

## What happens when it opens

1. **Programs in place.** The programs are files in the app data folder, not in the app. The first start puts in place the copy the app carries. A newer version downloaded earlier is put in place here, before anything starts. Both use the one-line install's own code (`install/package/lib/archive.mjs`), which changes only the files the last version brought, so projects and settings are never touched.
2. **Video and audio tools.** The carried ffmpeg and ffprobe are put on PATH before the programs start. The install library can fetch a missing tool into the app data folder as a fallback.
3. **The PATH.** An app opened from the Finder gets a bare PATH, so the person's agent would not be found. The app asks the person's login shell for its PATH once, adds `~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`, and puts its own Node, npm, ffmpeg and ffprobe first. Windows uses the person's PATH directly, with the carried programs added first.
4. **The programs.** It runs the launcher in the app data folder (`opensourcebook start --background --json`) with its own Node, and shows each line the launcher says on a plain starting page. The first start installs each program's packages and builds them once, which takes a few minutes. Later starts take seconds.
5. **The window.** It asks the launcher for the one-time address that lets this window in (`opensourcebook open --print`) and shows the web app. Links to other sites open in the person's own browser.

When a page in the window was let in by an earlier run of the programs and asks for a fresh one, the launcher asks the window instead of opening the browser: the app tells it a file to write the page in (`OPENSOURCEBOOK_REOPEN_FILE`, `reopen.json` in the app data folder), and on a change there the window gets its own new one-time address for that page and comes to the front. A plain `npm start` sets no such file, and the browser opens the page as before.

When something goes wrong the page says what, with **Try again** and **Show log**. Closing the window quits the app, and quitting stops every program (`opensourcebook stop`).

## Updates

About 20 seconds after the window shows Open Sourcebook, and every six hours after that, the app asks for the newest release: first the counter at `https://api.opensourcebook.app/v1/latest` (`install/counter`), sending only the version in place and the system (`mac`, `windows` or `linux`), and when that fails, GitHub directly for the repository named in `package.json` (`opensourcebook.releases`). Settings › Updates has **Check for updates automatically** (on unless turned off, kept in `state/update-settings.json`); off, nothing is asked in the background. When that release is newer than what is in place, it is downloaded into `updates/`, a notification says it is ready, and an **Update available** button appears at the top right of the window. The button opens the release's notes with **Update and restart**, which quits the app (stopping the programs) and opens it again with the new version put in place. Without it, the new version is used at the next start. Settings › Updates shows the version in place and has a **Check for updates** button. The window asks the app, not the launcher (`window.opensourcebook.updates` from `src/preload.cts`), and the launcher is told `OPENSOURCEBOOK_UPDATES=desktop` so it does not look for versions of its own. The archive is the release's `opensourcebook-app-<platform>-<arch>.tar.gz`, then `opensourcebook-app-<platform>.tar.gz`, then the shared `opensourcebook-app.tar.gz`, else the source archive of its tag. Only HTTPS download addresses are accepted. The release check also resolves the installer for this operating system and chip: a DMG, EXE or AppImage. A cut-off download is never put in place.

The programs update automatically on all three operating systems. To update the desktop window and its bundled Node and video tools, download the new installer for your operating system from the release. Replacing the app keeps your projects and settings in the app data folder.

## Where things are

| Folder | What is in it |
| --- | --- |
| `~/Library/Application Support/Open Sourcebook/` (Windows `%APPDATA%\Open Sourcebook`, Linux `~/.local/share/Open Sourcebook`) | Everything. `OPENSOURCEBOOK_APP_DATA` names another folder, and the launcher is told this folder in the same setting. A clone started with `npm start` uses the same folder (the rule is `cli/app-data.ts`), so while it runs the app shows that copy and quitting leaves it running |
| `app/` | The programs (the repo's files), and the launcher runs from here. `app.manifest` lists the files the last version brought |
| `installed.json` | Which version is in `app/`, and whether it came with the app or from a release |
| `updates/` | A downloaded version waiting for the next start |
| `bin/`, `tools/` | ffmpeg and ffprobe, when the app fetched them |
| `window/` | The window's own browser data (its cookie, its cache) |
| `desktop.log` | What the app did and what the launcher said. **Show log** opens it |
| `reopen.json` | The page the launcher last asked the window to show again, and when; it holds no address that lets anything in |

Nothing is ever written inside the app itself, so it also runs from the disk image or from a read-only place.

## What the app carries

| Inside `Open Sourcebook.app/Contents/Resources/` | Why |
| --- | --- |
| `node/` | Node 24 with npm, from nodejs.org, checked against its checksum when the app is built. The launcher needs Node 24 and npm, and a person may have neither |
| `ffmpeg/` | ffmpeg and ffprobe, with the available package licence and readme files |
| `icon.png` | The window icon on Windows and Linux |
| `installer/` | The one-line install's library (`install/package/lib`) |
| `payload/` | The programs, as the archive of the commit the app was built from, and which version that is |

Node, npm, ffmpeg and ffprobe are carried on every system. Node is checked against nodejs.org's published SHA-256 sums. Video tools use the same npm packages and binary paths as the one-line installer. Resource staging copies real files and rejects symbolic links in the carried Node and video tools. The Electron runtime has its own Node without npm, so it does not replace the carried one.

## Run it and build it

```bash
npm install                # Electron and the packager (about 400 MB with Electron's download)
npm test                   # the PATH, the app data folders, the update check, putting versions in place
npm run typecheck
npm run resources          # stages node/, ffmpeg/, installer/ and payload/ in out/resources, for npm start
npm start                  # builds the main process and opens the app from this folder
npm run package            # makes this operating system's installer in out/
npm run smoke              # checks an artifact installed under RUNNER_TEMP (as in the release workflow)
```

`npm run package` builds for the host system and chip:

- macOS: `out/Open-Sourcebook-mac-arm64.dmg` (or `x64`). The app is signed ad hoc and verified, without a paid Apple certificate. The disk image holds the app, a link to Applications and `Open this first.txt`.
- Windows (beta): `out/Open-Sourcebook-win-x64.exe`. NSIS must be installed. The unsigned installer runs for the current account, supports `/S` and `/D=`, creates shortcuts and an uninstaller, and leaves app data alone.
- Linux (beta): `out/Open-Sourcebook-linux-x64.AppImage`. The build uses appimagetool from PATH or downloads it into the build cache. AppRun handles systems that restrict unprivileged user namespaces.

Every build also makes `out/opensourcebook-app.tar.gz` for in-app updates. The payload comes from the last commit (`git archive HEAD`), so files that are not committed are not in it.

The release workflow, [desktop-release.yml](../.github/workflows/desktop-release.yml), builds on all three systems, installs or opens each artifact in a clean app data folder, checks all four programs and HTTP health, then verifies quitting removes the running record, stops the recorded processes and frees their ports. Windows also checks uninstall preserves app data. The workflow uploads build artifacts and SHA-256 sums. Published releases receive the files automatically; a manual run can name an existing release tag, or leave it empty to build without attaching files.

## Opening it the first time

The app is not signed with a paid Apple Developer ID, so the first open is one extra step, written in the disk image:

1. Drag Open Sourcebook into Applications and open it. The Mac says it cannot check it: click Done.
2. System Settings, then Privacy & Security: click **Open Anyway** beside Open Sourcebook, then confirm.

On Windows, SmartScreen may say **Windows protected your PC**: choose **More info**, then **Run anyway**. On Linux, make the AppImage executable (`chmod +x Open-Sourcebook-linux-*.AppImage`) and open it. Windows and Linux builds are unsigned beta releases.

After that it opens like any other app.

## Files

| File | What it does |
| --- | --- |
| `src/main.ts` | The app: the window, the start, quitting, the update check and Update and restart |
| `src/prepare.ts` | Putting the right version in place and ffmpeg, with the install's library |
| `src/update.ts` | Versions, which one goes in place at a start, the release check and download |
| `src/shell-path.ts` | The PATH from the login shell |
| `src/paths.ts` | The app data folder and what the app carries |
| `src/launcher.ts` | Running `opensourcebook` and reading its answers |
| `src/preload.cts`, `page/` | The starting and error page; for the web app, picking a folder and updates |
| `scripts/smoke.cjs` | Checking an installed or unpacked artifact, its carried tools, service health and clean shutdown |
| `scripts/resources.ts`, `scripts/package.ts` | Staging what the app carries; the app and its installer |
