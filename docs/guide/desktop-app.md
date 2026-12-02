# Download the desktop app

The desktop app is Open Sourcebook in its own window, opened like any other app. It is the easiest way to start: no terminal, nothing else to install first. It carries what it needs to run (Node, and ffmpeg for videos) and keeps itself up to date.

## Download

- [Mac (Apple Silicon)](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-mac-arm64.dmg)
- [Windows (beta)](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-win-x64.exe)
- [Linux (beta)](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-linux-x64.AppImage)

The Windows and Linux apps are in beta: they are built, but have not been tried on those systems yet. What is new in each version: [Releases](../RELEASES.md).

## Opening it the first time

The apps are not signed yet, so your computer asks before it opens one the first time.

- **Mac.** Open the `.dmg` and drag Open Sourcebook to Applications, then open it. If macOS says Apple could not verify it, click Done, open System Settings › Privacy & Security, and choose Open Anyway.
- **Windows.** If it says "Windows protected your PC", click More info, then Run anyway.
- **Linux.** Make the file runnable, then open it: `chmod +x Open-Sourcebook-linux-x64.AppImage`.

The first start sets everything up and takes a few minutes. Later starts take seconds.

## What happens next

Open Sourcebook opens on a short setup: connect [your agent](your-agent.md), pick [a voice](../VOICE.md) or skip it for now, and try it. Then make [your first video](first-video.md).

## Updates

The app checks for a new version by itself. When one is ready, an **Update available** button appears at the top right; press it and choose **Update and restart**. Your projects and settings are kept.

## Where your things are kept

Your projects and settings live in one folder on your computer, the app data folder: `~/Library/Application Support/Open Sourcebook` on a Mac, `%APPDATA%\Open Sourcebook` on Windows and `~/.local/share/Open Sourcebook` on Linux. The one-line install uses the same folder, so you never have them in two places.

Rather not use the app? [The one-line install](../INSTALL.md) does the same in your browser.
