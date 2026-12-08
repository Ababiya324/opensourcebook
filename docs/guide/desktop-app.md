# Download the desktop app

The desktop app is Open Sourcebook in its own window, opened like any other app. It is the easiest way to start: no terminal, nothing else to install first. It carries what it needs to run (Node, and ffmpeg for videos) and keeps itself up to date.

| Your computer | Download | First open |
|---|---|---|
| Mac with Apple Silicon (M1 or newer) | [Open-Sourcebook-mac-arm64.dmg](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-mac-arm64.dmg) | [Mac](#mac) |
| Windows (beta) | [Open-Sourcebook-win-x64.exe](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-win-x64.exe) | [Windows](#windows) |
| Linux (beta) | [Open-Sourcebook-linux-x64.AppImage](https://github.com/Mikiyas-Meles-Assefa/opensourcebook/releases/latest/download/Open-Sourcebook-linux-x64.AppImage) | [Linux](#linux) |

The apps are not signed with a paid certificate yet, so your computer asks once before it opens one. That is the step under each system below. The Windows and Linux apps are in beta: they are built and checked by our automated release run, but have not been tried by hand on those systems yet. What is new in each version: [Releases](../RELEASES.md).

The first start sets everything up and takes a few minutes. Later starts take seconds.

## Mac

1. Open the `.dmg` and drag Open Sourcebook into Applications.
2. Open it. Your Mac says Apple could not verify it. Click **Done**.
3. Open **System Settings › Privacy & Security**, scroll down to the line about Open Sourcebook, and click **Open Anyway**. Confirm, with your Mac's password if it asks.

You do this once. The same steps are in `Open this first.txt` inside the `.dmg`.

**An Intel Mac.** There is no desktop app for an Intel Mac yet. [The one-line install](../INSTALL.md) is the way there; it has not been tried on an Intel Mac.

## Windows

1. Download the `.exe`. If your browser says it is not commonly downloaded, choose **Keep** (in Edge, it is in the ⋯ menu beside the download).
2. Open it. If a blue window says **Windows protected your PC**, click **More info**, then **Run anyway**.
3. It installs for your account only, with no administrator password, and adds a Start menu shortcut.

## Linux

The app is one file, an AppImage. It runs on most 64-bit Intel and AMD Linux systems.

1. Make it runnable: right-click it, open **Properties › Permissions** and tick **Allow executing file as program**. Or in a terminal: `chmod +x Open-Sourcebook-linux-x64.AppImage`.
2. Double-click it.

If it does not open and a terminal shows a message about FUSE, install your system's FUSE package (on Ubuntu 24.04 that is `libfuse2t64`), or start it with `./Open-Sourcebook-linux-x64.AppImage --appimage-extract-and-run`. Systems that limit app sandboxes, such as newer Ubuntu, are handled by the app itself.

## What happens next

Open Sourcebook opens on a short setup: connect [your agent](your-agent.md) (or install it from there, or paste an API key), pick [a voice](../VOICE.md) or skip it for now, say whether to share usage statistics, and try it. Then make [your first video](first-video.md).

## Updates

The app checks for a new version by itself, now and then while it is open. It asks Open Sourcebook's own small server, sending only the version you have and your system, and asks GitHub when that server does not answer. When one is ready, an **Update available** button appears at the top right; press it and choose **Update and restart**. Your projects and settings are kept.

Settings › Updates has **Check for updates automatically** to turn that off (the **Check for updates** button still works), and **Share usage statistics**, which setup asks about once. What each sends: [Privacy](../PRIVACY.md).

## Where your things are kept

Your projects and settings live in one folder on your computer, the app data folder: `~/Library/Application Support/Open Sourcebook` on a Mac, `%APPDATA%\Open Sourcebook` on Windows and `~/.local/share/Open Sourcebook` on Linux. The one-line install uses the same folder, so you never have them in two places.

Rather not use the app? [The one-line install](../INSTALL.md) does the same in your browser.
