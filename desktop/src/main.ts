/**
 * The desktop app: Open Sourcebook in its own window. Opening it puts the programs in place (first start, or a waiting
 * update), starts the four of them with the launcher in the app data folder, and shows the web app; quitting it stops
 * them. When a clone's `npm start` already runs them on the same folder, the window shows that copy and quitting leaves
 * it running. While it starts the window shows one plain line of what is happening; when something goes wrong it says what,
 * with "Try again" and "Show log".
 */
import { existsSync, appendFileSync, mkdirSync, statSync, truncateSync, readFileSync, watchFile } from "node:fs";
import { dirname, join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from "electron";
import { failure, openingTo, reopenRequest, runLauncher, runningCopy } from "./launcher.ts";
import { appDataRoot, carried as carriedIn, layout, APP_NAME } from "./paths.ts";
import { autoCheckOn, setAutoCheck } from "../../cli/update-settings.ts";
import { prepare } from "./prepare.ts";
import { resolvePath } from "./shell-path.ts";
import { checkAndDownload, compareVersions, desktopView, findLatest, pendingUpdate, readJson, type Installed, type Look, type Release } from "./update.ts";

const at = layout(appDataRoot());
const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "out", "resources");
const carried = carriedIn(resources);
const own = JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8")) as { opensourcebook?: { releases?: string } };

app.setName(APP_NAME);
try {
  mkdirSync(at.shell, { recursive: true });
  // The window's own browser data goes in a folder of its own, not loose in the app data folder beside the programs.
  app.setPath("userData", at.shell);
} catch {
  // A folder that cannot be made is said on the error screen, when the start tries to write in it.
}

function log(text: string): void {
  try {
    mkdirSync(dirname(at.log), { recursive: true });
    if ((statSync(at.log, { throwIfNoEntry: false })?.size ?? 0) > 5_000_000) truncateSync(at.log, 0);
    appendFileSync(at.log, text.endsWith("\n") ? text : `${text}\n`);
  } catch {
    // A log that cannot be written never stops the app.
  }
}

type Status = { kind: "progress"; line: string } | { kind: "error"; line: string; detail?: string };
let status: Status = { kind: "progress", line: "Starting Open Sourcebook" };
let window: BrowserWindow | undefined;
let env: NodeJS.ProcessEnv | undefined;
/** Whether programs of ours may be running, so quitting stops them. */
let started = false;
let starting = false;
let stopped = false;
let webOrigin = "";

function show(next: Status): void {
  status = next;
  log(`${new Date().toISOString()}  ${next.kind === "error" ? "error: " : ""}${next.line}${next.kind === "error" && next.detail ? ` (${next.detail})` : ""}`);
  if (window && !window.isDestroyed() && window.webContents.getURL().startsWith("file:")) window.webContents.send("status", next);
}

const statusPage = () => join(app.getAppPath(), "page", "index.html");

async function launcherEnv(): Promise<NodeJS.ProcessEnv> {
  if (env) return env;
  const { path, fromShell } = await resolvePath({ first: [dirname(carried.node), carried.ffmpeg, at.bin] });
  if (!fromShell) log("The login shell did not say its PATH; the usual folders are used.");
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("ELECTRON_") && k.toUpperCase() !== "PATH"));
  // The launcher asks this window, not the browser, for the fresh page a tab from an earlier run wants (reopen below).
  // The app keeps the programs up to date itself (below), so the launcher's own look for a newer version stays out of it.
  env = { ...clean, [pathKey]: path, OPENSOURCEBOOK_APP_DATA: at.root, OPENSOURCEBOOK_NO_OPEN: "1", OPENSOURCEBOOK_REOPEN_FILE: at.reopen, OPENSOURCEBOOK_UPDATES: "desktop" };
  return env;
}

/** Runs the launcher; its answer goes in the log unless it holds a secret (the one-time address that lets the window in). */
const launcher = async (args: string[], onLine?: (line: string) => void, logAnswer = true) =>
  runLauncher(args, { node: carried.node, app: at.app, env: await launcherEnv(), ...(onLine ? { onLine } : {}), ...(logAnswer ? { onLog: (text: string) => log(text) } : {}) });

/** What `running.json` in the shared state folder says, or undefined when there is none. */
function runningRecord(): string | undefined {
  try {
    return readFileSync(at.running, "utf8");
  } catch {
    return undefined;
  }
}

/**
 * Stops the programs the app started. A copy another program started on the same app data folder (a clone run with
 * `npm start`) is not the app's: the window only showed it, so it is left running.
 */
async function stopPrograms(): Promise<void> {
  if (!readJson(join(at.app, "package.json"))) return;
  if (runningCopy(runningRecord(), at.app) === "other") {
    log(`${new Date().toISOString()}  The Open Sourcebook running here was started by another copy, so it is left running.`);
    return;
  }
  const answer = await launcher(["stop", "--json"]);
  if (answer.json?.ok === false) log(`Stopping said: ${failure(answer)}`);
}

async function begin(): Promise<void> {
  if (starting || !window) return;
  starting = true;
  try {
    if (!window.webContents.getURL().startsWith("file:")) await window.loadFile(statusPage());
    show({ kind: "progress", line: "Starting Open Sourcebook" });
    const ready = await prepare({ at, carried, env: await launcherEnv(), say: (line) => show({ kind: "progress", line }), stopRunning: stopPrograms });
    if (ready.warning) log(`Note: ${ready.warning}`);
    if (ready.changed) log(`Updated to ${ready.changed.version}${ready.changed.notes ? `: ${ready.changed.notes}` : ""}`);
    show({ kind: "progress", line: "Starting the programs" });
    started = true;
    let answer = await launcher(["start", "--background", "--json", "--timeout", "60"], (line) => show({ kind: "progress", line }));
    // Another copy on this folder is still starting: asked again until it answers, for up to two minutes.
    for (let i = 0; i < 60 && answer.json?.ok === true && answer.json.already === true && !answer.json.url; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      answer = await launcher(["start", "--background", "--json", "--timeout", "60"]);
    }
    if (answer.json?.ok !== true) throw new Error(failure(answer));
    // Already running from another copy that shares this folder (a clone's `npm start`): the window shows that one.
    if (answer.json.already === true && runningCopy(runningRecord(), at.app) === "other") log(`${new Date().toISOString()}  Showing the Open Sourcebook already running from ${String(answer.json.root ?? "another copy")}; quitting the app leaves it running.`);
    const open = await launcher(["open", "--print", "--json"], undefined, false);
    const entry = open.json?.open;
    if (open.json?.ok !== true || typeof entry !== "string") throw new Error(failure(open));
    webOrigin = new URL(entry).origin;
    show({ kind: "progress", line: "Opening Open Sourcebook" });
    await window.loadURL(entry);
    if (ready.changed) notify(`Open Sourcebook was updated to ${ready.changed.version}.`, ready.changed.notes);
    watchForUpdates();
  } catch (error) {
    show({ kind: "error", line: "Open Sourcebook could not start.", detail: error instanceof Error ? error.message : String(error) });
  } finally {
    starting = false;
  }
}

/**
 * The window let in again: the launcher asked for a fresh page (the window, or a tab, was let in by an earlier run). It
 * gets its own new one-time address for that page and is brought to the front; with no window, a new one starts.
 */
async function reopen(): Promise<void> {
  let asked: { to: string; at: string } | undefined;
  try {
    asked = reopenRequest(readFileSync(at.reopen, "utf8"));
  } catch {
    return;
  }
  if (!asked) return;
  if (!window) return createWindow();
  if (starting) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  const open = await launcher(["open", "--print", "--json"], undefined, false);
  const entry = open.json?.open;
  if (open.json?.ok !== true || typeof entry !== "string") {
    log(`A fresh page was asked for, and could not be opened: ${failure(open)}`);
    return;
  }
  log(`${new Date().toISOString()}  Letting the window in again for ${asked.to}.`);
  await window.loadURL(openingTo(entry, asked.to)).catch((error: unknown) => log(`The fresh page did not load: ${error instanceof Error ? error.message : String(error)}`));
}

function notify(title: string, body?: string): void {
  if (Notification.isSupported()) new Notification({ title, ...(body ? { body } : {}) }).show();
}

/*
 * Updates inside the app. The window's Settings and its Update available button ask here (preload.cts), and are told
 * of each change. A look runs 20 seconds after the window shows Open Sourcebook and every six hours, while "Check for
 * updates automatically" is on (it asks the counter with only the version and the system, else GitHub); a newer release is
 * downloaded into `updates/` as soon as it is found, so "Update and restart" only has to quit and open again: the next
 * start puts it in place before the programs start (prepare.ts), and quitting stops them first.
 */
let look: Look = { state: "idle" };
let looking: Promise<void> | undefined;
let downloading: Promise<unknown> | undefined;
let watching = false;
const told = new Set<string>();
const SIX_HOURS = 6 * 60 * 60_000;

const updateView = () => desktopView(readJson<Installed>(at.installed), look, autoCheckOn(at.state));

function tellUpdates(): void {
  if (window && !window.isDestroyed() && webOrigin && window.webContents.getURL().startsWith(webOrigin)) window.webContents.send("updates", updateView());
}

/** Downloads the newer release into `updates/` once; a second ask waits for the first. */
function download(release: Release): Promise<unknown> {
  const repo = own.opensourcebook?.releases;
  if (!repo) return Promise.resolve(undefined);
  const waiting = pendingUpdate(at.updates);
  if (waiting && compareVersions(waiting.version, release.version) >= 0) return Promise.resolve(waiting);
  downloading ??= checkAndDownload({ repo, updates: at.updates, installed: readJson<Installed>(at.installed) })
    .then((ready) => {
      if (!ready) return;
      log(`Downloaded ${ready.version}; Update and restart puts it in place, or the next time Open Sourcebook opens.`);
      if (!told.has(ready.version)) {
        told.add(ready.version);
        notify(`Open Sourcebook ${ready.version} is ready`, "Choose Update available at the top right to restart with it, or it is used the next time you open Open Sourcebook.");
      }
    })
    .finally(() => (downloading = undefined));
  return downloading;
}

/** Looks for a newer release. Quiet: the look in the background, which keeps what it found before when it is offline. */
function checkUpdates(quiet: boolean): Promise<void> {
  const repo = own.opensourcebook?.releases;
  if (!repo) {
    look = { state: "failed", message: "This app does not say where its new versions come from, so it cannot look for one." };
    return Promise.resolve();
  }
  looking ??= (async () => {
    if (look.state !== "updating") look = { ...look, state: "checking" };
    tellUpdates();
    const found = await findLatest(repo, fetch, 15_000, process.platform, process.arch, readJson<Installed>(at.installed)?.version);
    const checkedAt = new Date().toISOString();
    const installed = readJson<Installed>(at.installed);
    if (found.failed) {
      look = quiet && look.release ? { ...look, state: "available" } : { ...look, state: "failed", message: found.failed, checkedAt };
    } else if (!found.release || compareVersions(found.release.version, installed?.version) <= 0) {
      look = { state: "current", checkedAt };
    } else {
      const { run: _run, ...rest } = look;
      look = { ...rest, state: look.state === "updating" ? "updating" : "available", release: found.release, checkedAt };
      void download(found.release);
    }
    tellUpdates();
  })().finally(() => (looking = undefined));
  return looking;
}

/** "Update and restart": the newer release downloaded if it is not yet, then the app quits and opens again with it. */
async function applyUpdate(): Promise<void> {
  const release = look.release;
  if (look.state !== "available" || !release) return;
  look = { ...look, state: "updating" };
  tellUpdates();
  await download(release);
  const ready = pendingUpdate(at.updates);
  if (!ready || compareVersions(ready.version, release.version) < 0) {
    look = { ...look, state: "available", run: { state: "failed", at: new Date().toISOString(), message: "The new version could not be downloaded. Check the internet connection and try again." } };
    tellUpdates();
    return;
  }
  log(`${new Date().toISOString()}  Update and restart: opening again with ${ready.version}.`);
  app.relaunch();
  app.quit();
}

function watchForUpdates(): void {
  if (watching) return;
  watching = true;
  // Read at each turn, so switching it in Settings takes effect without a restart.
  const quietLook = () => {
    if (autoCheckOn(at.state)) void checkUpdates(true);
  };
  setTimeout(quietLook, 20_000);
  setInterval(quietLook, SIX_HOURS);
}

function createWindow(): void {
  window = new BrowserWindow({
    autoHideMenuBar: true,
    ...(process.platform !== "darwin" && existsSync(join(resources, "icon.png")) ? { icon: join(resources, "icon.png") } : {}),
    width: 1280,
    height: 860,
    minWidth: 720,
    minHeight: 520,
    title: APP_NAME,
    show: false,
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.once("ready-to-show", () => window?.show());
  // Links to other sites open in the person's own browser; the web app's own pages stay in this window.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (webOrigin && url.startsWith(webOrigin)) return { action: "allow" };
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith("file:") || (webOrigin && url.startsWith(webOrigin))) return;
    event.preventDefault();
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
  });
  window.on("closed", () => (window = undefined));
  void begin();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (!window) return createWindow();
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  ipcMain.handle("status", () => status);
  ipcMain.handle("retry", () => void begin());
  ipcMain.handle("show-log", () => shell.openPath(at.log));
  // A folder picked in the system's dialog, for the web app's own page only; undefined when the person cancels.
  // Updates inside the app, for the web app's own page only.
  const fromWeb = (event: Electron.IpcMainInvokeEvent) => Boolean(webOrigin && event.senderFrame?.url.startsWith(webOrigin));
  ipcMain.handle("updates", (event) => (fromWeb(event) ? updateView() : undefined));
  ipcMain.handle("updates-check", async (event) => {
    if (!fromWeb(event)) return undefined;
    void checkUpdates(false);
    return updateView();
  });
  ipcMain.handle("updates-auto", (event, on: unknown) => {
    if (!fromWeb(event) || typeof on !== "boolean") return undefined;
    setAutoCheck(at.state, on);
    tellUpdates();
    return updateView();
  });
  ipcMain.handle("updates-apply", (event) => {
    if (!fromWeb(event)) return undefined;
    void applyUpdate();
    return updateView();
  });
  ipcMain.handle("pick-folder", async (event) => {
    if (!window || !webOrigin || !event.senderFrame?.url.startsWith(webOrigin)) return undefined;
    const picked = await dialog.showOpenDialog(window, { properties: ["openDirectory", "createDirectory"] });
    return picked.canceled ? undefined : picked.filePaths[0];
  });
  app.whenReady().then(() => {
    createWindow();
    // The launcher writes here when a page asks for a fresh one; only a change counts, never a request left from before.
    watchFile(at.reopen, { interval: 1000 }, (now, before) => {
      if (now.mtimeMs > before.mtimeMs) void reopen();
    });
  });
  app.on("activate", () => {
    if (!window) createWindow();
  });
  // The programs the app started belong to the window: closing it quits, and quitting stops them first (stopPrograms
  // leaves a copy another program started running).
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (event) => {
    if (!started || stopped) return;
    event.preventDefault();
    stopped = true;
    log(`${new Date().toISOString()}  Quitting: stopping the programs.`);
    void stopPrograms().finally(() => app.quit());
  });
}

if (process.platform !== "win32") {
  process.on("SIGTERM", () => app.quit());
  process.on("SIGINT", () => app.quit());
}
