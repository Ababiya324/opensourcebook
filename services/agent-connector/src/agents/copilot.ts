/**
 * GitHub Copilot's CLI (`copilot`), run headless (`--output-format json`, the prompt piped on stdin) for one turn of
 * Open Sourcebook's chat or a piece of work: the unmodified program, signed in by the person the normal way (`copilot login`, or a
 * GitHub token of their own in the environment it was started with, as it reads one). Open Sourcebook only launches it and never
 * reads, holds or passes on what it signs in with.
 *
 * Boxed in: an empty directory, not trusted (so a folder's MCP servers, hooks and plugin settings are not read), and
 * on its command line:
 * - its own tools left off the model's list (`--excluded-tools`: its shell, file tools, web, sub-agents, skills, …),
 *   and, as a second wall that a tool it adds later still meets, refused by kind (`--deny-tool shell`, `url`,
 *   `memory`, `read`, `write`), which wins over every allow;
 * - Open Sourcebook's MCP server added for the run from a file of the turn's own (`--additional-mcp-config @…`) and its tools
 *   allowed (`--allow-tool opensourcebook`); its built-in GitHub servers off (`--disable-builtin-mcps`), and no plugins found on
 *   their own (`COPILOT_PLUGIN_DIR_ONLY`);
 * - no custom instructions (`--no-custom-instructions`: none of the person's `AGENTS.md`, `CLAUDE.md` or
 *   `copilot-instructions.md`), no question form (`--no-ask-user`), no temporary folder (`--disallow-temp-dir`), no
 *   update, and the session not synced to the person's GitHub account (`--sync-session=off`).
 *
 * It takes no system prompt of a caller's in place of its own, so Open Sourcebook's goes in beside it as a custom agent of the
 * turn's own (`--agent`), from a folder holding only that agent (`--add-dir`).
 *
 * A turn that asks for a workspace, on macOS, Linux or Windows, gets its shell, file tools and web there, on the person's
 * own sign-in, held by Copilot's own command sandbox (`--sandbox`, Seatbelt on macOS; `copilot help sandbox`):
 * - Its sandbox's rules are settings, and the person's are in their `~/.copilot`, which is never written. So such a
 *   turn runs with a settings folder of its own (`COPILOT_HOME`) holding only the turn's rules (`copilotLockSettings`):
 *   the work folder to write, what the caller named beside it to read only, the network on, and no way out for one
 *   command (`allowBypass` off), no masked GitHub sign-in for `git` or `gh` in its shell (`auth` off), no reading of
 *   the person's package-manager settings (`allowDevToolAccess` off) and no keychain. Copilot's sign-in is in the
 *   keychain, which the CLI itself still reads, so the turn is signed in as the person; the folder holds no token.
 *   Nothing of the person's `~/.copilot` is read there: none of their hooks, MCP servers, skills or settings.
 * - Its temporary folder is the turn's own (`TMPDIR`), the only other place it may write; a long tool answer it saves
 *   to a file lands there, where it may read it again.
 * - Every tool is approved (`--allow-all-tools`, `--allow-all-urls`): the sandbox and its path check are the wall, and
 *   a run with no one to ask refuses whatever would need asking. Sub-agents, skills, memory and its question form stay
 *   off. What is beside the folder is added to its path check (`--add-dir`, folders only, so a file's folder is added
 *   whole, read only) and every write there is refused twice: by rule (`--deny-tool write(…)`) and by the sandbox,
 *   which its file tools follow too. A folder added with `--add-dir` and not named read only would be writable by
 *   its shell, so every one added is named read only.
 * - A kept session lives in that settings folder, so it is one that stays: one for each work folder, in the
 *   connector's own folder in the person's home (`copilotLockHome`). A session from before, kept elsewhere, is not
 *   found there, and the turn starts a new one. Without a session the settings folder goes with the turn.
 * Tried for real with Copilot's CLI 1.0.121, signed in, on macOS 27 in December 2026: a shell command and a file tool
 * writing outside the folder, reading the person's home (`~/.gitconfig`, `~/.ssh`, `~/.copilot`), and writing what is
 * beside the folder or the turn's own settings were each refused; writing inside, reading what was named beside it, a
 * web fetch and a call to an MCP server on this computer worked; a 98 KB tool answer was saved to the temporary folder
 * and read to its last line; a picture in a tool answer was described correctly. With `--sandbox` on the command line
 * a computer that cannot run the sandbox fails every command (its help says so), so nothing runs loose.
 *
 * On Linux, Windows and macOS before 15 the same holds by its help only, not verified by a real turn. Anywhere else
 * such a turn gets its file tools only (view, create, edit,
 * search): they stay on the list and reads and writes are allowed, and its path check keeps them to the working
 * directory (and the agent's folder); its shell, the web and sub-agents stay off. A folder holding a link that leads
 * out of it is refused at the start.
 *
 * It has no command that says whether it is signed in, and its credentials are the keychain's or its own files, which
 * Open Sourcebook does not read. So whether it is signed in comes from the sign-ins it looks for itself, as Copilot's CLI
 * 1.0.121 does, each only by its presence (`copilotSignIn`): a token in its environment, an account it lists as signed
 * in, or GitHub CLI's own sign-in, which it falls back on. Hooks the person set up in their own
 * `~/.copilot` still run, as in every session of theirs: no flag turns them off for one run. Its JSON events give each
 * tool call once it is made, not while it is written, so there are no drafts; each call to a tool of its own in a
 * folder goes to the log as it starts (`tool.execution_start`).
 *
 * Pictures for a turn are attached to the prompt (`--attachment`), which needs none of its own tools. It keeps every
 * session, so a turn that asks ends with its id (`session.start`, and its result record) and a later turn goes on
 * from it (`--resume=<id>`), with a new agent file of its own each time. Both tried with Copilot's CLI 1.0.121.
 *
 * Checked against Copilot's CLI 1.0.121, signed in, in December 2026: its effort flag is `--reasoning-effort` (the
 * older `--effort` still works), and its routing model `auto` takes none, so none is passed with it. The models it
 * knows it prints in `copilot help config`, which is read for the list; which of them an account's plan offers it
 * says only inside a session, so a model the plan lacks ends the turn in its own words. It counts use in AI credits,
 * not money, so no cost is reported. In its usage file the input count holds the cached tokens too.
 */
import { programOf } from "./locate.ts";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, release, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { within, type Reach } from "../box.ts";
import { connectorHome } from "../names.ts";
import { linksOut } from "./folder.ts";
import { heardLimit } from "./limit.ts";
import { envSet, readSettings, setting, type SignInFound } from "./present.ts";
import { agentEnv, allLines, firstLine, ownToolLine, Remembered, run, saidOf, stop } from "./process.ts";
import { marks } from "./marks.ts";
import type { AgentAdapter, AgentInfo, AgentModel, Problem, RunningTurn, TurnEnd, TurnSpec } from "./types.ts";

export interface CopilotOptions {
  bin?: string;
  /** The system it runs on and its version (`os.release()`), for whether its own sandbox is there; only changed by tests. */
  platform?: NodeJS.Platform;
  release?: string;
  /** The connector's own folder, where the settings folders of kept sessions are; only changed by tests. */
  stateDir?: string;
  /** The home folder and environment its sign-in is looked for in, and GitHub CLI's program; only changed by tests. */
  home?: string;
  env?: NodeJS.ProcessEnv;
  gh?: string;
}

export const COPILOT_NOTE = "Answers with the GitHub account Copilot's CLI is signed in with on this computer, on that account's Copilot plan.";
export const COPILOT_OWN = "Works in each piece of work's own folder with its own shell, files and web, on your own Copilot sign-in, held to that folder by Copilot's own sandbox.";
export const COPILOT_FILES = "Works in each piece of work's own folder with its file tools only (read, write, search), on what Copilot's CLI signs in with: no shell or web of its own.";

/** Its own file tools in a files-only folder, by the names `--available-tools` and `--excluded-tools` take. */
export const COPILOT_FILE_TOOLS = ["view", "create", "edit", "apply_patch", "glob", "grep", "rg"];

/** Its own tools as Copilot's CLI 1.0 names them, left off the model's list. A tool added later meets the deny rules. */
export const COPILOT_OWN_TOOLS = [
  ...COPILOT_FILE_TOOLS,
  "bash",
  "powershell",
  "list_bash",
  "read_bash",
  "stop_bash",
  "write_bash",
  "list_powershell",
  "read_powershell",
  "stop_powershell",
  "write_powershell",
  "web_fetch",
  "web_search",
  "task",
  "list_agents",
  "read_agent",
  "write_agent",
  "skill",
  "ask_user",
  "store_memory",
  "sql",
  "lsp",
];

/** Its own tools that stay off the model's list in a full workspace: sub-agents, skills, its question form, memory and the rest. */
export const COPILOT_LOCKED_OFF = COPILOT_OWN_TOOLS.filter((tool) => !COPILOT_FILE_TOOLS.includes(tool) && !/bash|powershell|^web_/.test(tool));

/**
 * Where Copilot's own sandbox holds a turn, as its help names them: macOS (Seatbelt), Linux (bubblewrap) and Windows
 * (BaseContainer). Tried by a real turn only on macOS 27; Linux, Windows and macOS before 15 are taken from its help,
 * which says a run started with `--sandbox` on a computer that cannot run it fails every command, so nothing runs loose.
 */
export function copilotLocks(platform: NodeJS.Platform = process.platform, _version: string = release()): boolean {
  return platform === "darwin" || platform === "linux" || platform === "win32";
}

/** The variables it takes a GitHub token from, in its order (`copilot login --help`). */
const COPILOT_TOKEN_VARS = ["COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"];

/** How long GitHub CLI's own status may take; it asks GitHub whether its sign-in still works. */
const GH_STATUS_MS = 8_000;

/**
 * Whether it is signed in, from the sign-ins Copilot's CLI 1.0.121 looks for, in its order, each only by its presence:
 * - a GitHub token in its environment (`COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_TOKEN`) is signed in; a model
 *   provider of the person's own (`COPILOT_PROVIDER_BASE_URL`) answers without GitHub, as on a key;
 * - an account it lists as signed in (`loggedInUsers` in `config.json` in its folder, `COPILOT_HOME` or `~/.copilot`):
 *   only the list is looked at, never the token kept in the keychain or beside it;
 * - GitHub CLI's own sign-in, which it falls back on (`gh auth token`): asked with GitHub CLI's own status
 *   (`gh auth status --hostname`, for the host it signs in to), which says signed in or not and is never asked for a
 *   token. No GitHub CLI, or one that says it is not signed in, is signed out; an answer that says neither (no network,
 *   a sign-in GitHub refused, too slow) is not known.
 */
export async function copilotSignIn(env: NodeJS.ProcessEnv, home: string, gh: string): Promise<SignInFound> {
  if (COPILOT_TOKEN_VARS.some((name) => envSet(name, env))) return { signedIn: true };
  if (envSet("COPILOT_PROVIDER_BASE_URL", env)) return { apiKey: true };
  const own = env.COPILOT_HOME?.trim() || join(home, ".copilot");
  const config = readSettings(join(own, "config.json"));
  const users = "read" in config ? setting(config.read, ["loggedInUsers"]) : undefined;
  if (Array.isArray(users) && users.length > 0) return { signedIn: true };
  const host = (env.COPILOT_GH_HOST?.trim() || env.GH_HOST?.trim() || "github.com").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const said = await ghSignedIn(gh, host, env);
  // A config file it could not read may still list an account: then only a yes is an answer.
  if ("broken" in config && said !== true) return {};
  return said === undefined ? {} : { signedIn: said };
}

/** GitHub CLI's own word on whether it is signed in to `host`: its exit code, and its words when it says it is not. */
async function ghSignedIn(gh: string, host: string, env: NodeJS.ProcessEnv): Promise<boolean | undefined> {
  const spawned = run(gh, ["auth", "status", "--hostname", host], { env: agentEnv(env, { GH_PROMPT_DISABLED: "1", NO_COLOR: "1" }) });
  const timer = setTimeout(() => stop(spawned.child), GH_STATUS_MS);
  const { code, stderr, missing } = await spawned.exited;
  clearTimeout(timer);
  if (missing) return false;
  if (code === 0) return true;
  if (code !== null && /not logged in/i.test(stderr)) return false;
  return undefined;
}

/** Its environment variables that would widen a run (allow everything, trust the folder, add instructions or skills). */
const WIDENING_ENV = ["COPILOT_ALLOW_ALL", "COPILOT_ASSISTED_APPROVAL", "COPILOT_PLAN_THEN_AUTOPILOT", "COPILOT_CUSTOM_INSTRUCTIONS_DIRS", "COPILOT_SKILLS_DIRS"];

/** The models named here when its own list can't be read, and the name and tier of those it does list. `auto` lets it pick from what the plan offers. */
export const COPILOT_MODELS: readonly AgentModel[] = [
  { id: "auto", label: "Auto" },
  { id: "claude-haiku-5.5", label: "Claude Haiku 5.5", tier: "fast" },
  { id: "claude-sonnet-5.5", label: "Claude Sonnet 5.5", tier: "balanced" },
  { id: "claude-opus-5.5", label: "Claude Opus 5.5", tier: "strong" },
  { id: "gpt-6.1-sol", label: "GPT-6.1 Sol", tier: "balanced" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", tier: "fast" },
];

export function copilotAdapter(options: CopilotOptions = {}): AgentAdapter {
  const name = options.bin ?? "copilot";
  // Looked for again at each check and turn, also where it installs itself when that is not on the PATH (./locate.ts).
  const where = () => programOf(name);
  const catalog = new Remembered<AgentModel[]>(5 * 60_000);
  return {
    id: "copilot",
    label: "GitHub Copilot",
    mark: marks.githubcopilot,
    // Its own sign-in: a GitHub account in the browser.
    signIn: `${name} login`,
    signInNeeded: true,
    // Its login opens the browser and takes the answer back by itself: nothing is typed back.
    signInCommand: () => ({ bin: where(), args: ["login"] }),
    // From its own install page.
    install: {
        command: "npm install -g @github/copilot",
      windowsCommand: "npm install -g @github/copilot",
        url: "https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli",
    },
    // Its own sandbox where it was tried: its shell, files and web on the person's own sign-in, no key and no box.
    ...(copilotLocks(options.platform, options.release) ? { ownLock: { note: COPILOT_OWN } } : {}),
    filesOnly: { note: COPILOT_FILES },
    images: true,
    sessions: true,
    // A few from its own docs' list (November 2026), until its own list is read (`copilotModels`).
    models: COPILOT_MODELS,
    // A fast one for a chat's many small steps; the middle one with high effort for long work such as a video.
    defaultModels: { chat: "claude-haiku-5.5", work: "claude-sonnet-5.5" },
    defaultEfforts: { work: "high" },
    // What `--reasoning-effort` takes (`max` only on Anthropic's models, so left out).
    efforts: [
      { id: "low", label: "Low", weight: "light" },
      { id: "medium", label: "Medium", weight: "medium" },
      { id: "high", label: "High", weight: "high" },
      { id: "xhigh", label: "Extra high", weight: "max" },
    ],
    async info(): Promise<AgentInfo> {
      const bin = where();
      const version = await firstLine(bin, ["--version"]);
      if (version.missing || !version.text) return { installed: false };
      const number = /\d+\.\d+\.\d+(?:-[\w.]+)?/.exec(version.text)?.[0] ?? version.text;
      const [models, signIn] = await Promise.all([catalog.get(() => copilotModels(bin)), copilotSignIn(options.env ?? process.env, options.home ?? homedir(), options.gh ?? programOf("gh"))]);
      return { installed: true, version: number, ...signIn, note: COPILOT_NOTE, ...(models.length ? { models } : {}) };
    },
    run(spec: TurnSpec): RunningTurn {
      const bin = where();
      if (spec.workspace?.access === "files") {
        const out = linksOut(spec.cwd);
        if (out.length) return { done: Promise.resolve({ ok: false, problem: "error", detail: `the folder holds links that lead out of it: ${out.slice(0, 3).join(", ")}` }), kill: () => undefined };
      }
      const own = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-copilot-")));
      const files = writeCopilotFiles(spec, own, options.stateDir);
      const seen: CopilotFacts = {};
      const spawned = run(bin, copilotArgs(spec, files), { cwd: spec.cwd, stdin: spec.prompt, env: copilotEnv(process.env, files.lock), onLine: (line) => readCopilotLine(line, seen, spec.onOwnTool) });
      let killed = false;
      const done = spawned.exited.then(({ code, stderr, missing }): TurnEnd => {
        const usage = readUsage(files.usage);
        rmSync(own, { recursive: true, force: true });
        if (missing) return { ok: false, problem: "agentMissing", detail: `${bin} was not found` };
        const model = seen.model ?? usage.model;
        const facts = {
          ...(model ? { model } : {}),
          ...(spec.session && seen.sessionId ? { sessionId: seen.sessionId } : {}),
          ...(usage.tokensIn !== undefined ? { tokensIn: usage.tokensIn } : {}),
          ...(usage.inputTokens !== undefined ? { inputTokens: usage.inputTokens } : {}),
          ...(usage.tokensOut !== undefined ? { tokensOut: usage.tokensOut } : {}),
          ...(usage.cacheReadTokens !== undefined ? { cacheReadTokens: usage.cacheReadTokens } : {}),
          ...(usage.cacheWriteTokens !== undefined ? { cacheWriteTokens: usage.cacheWriteTokens } : {}),
        };
        if (killed) return { ok: false, problem: "stopped", ...facts };
        if (code === 0 && (seen.exitCode === undefined || seen.exitCode === 0)) return { ok: true, ...(seen.text?.trim() ? { text: seen.text.trim() } : {}), ...facts };
        const words = `${seen.error ?? ""}\n${stderr}`;
        const problem = classifyCopilot(seen.errorType, words);
        const limit = problem === "agentLimit" ? heardLimit(words) : undefined;
        return { ok: false, problem, ...facts, ...(limit ? { limit } : {}), ...saidOf(seen.error ?? lastLine(stderr)), detail: `exit ${code}; ${words.trim().slice(0, 300)}` };
      });
      return {
        done,
        kill() {
          killed = true;
          stop(spawned.child);
        },
      };
    },
  };
}

interface CopilotFiles {
  /** Open Sourcebook's MCP server for the run. */
  mcp: string;
  /** The folder holding only the turn's agent, added with `--add-dir`. */
  agentRoot: string;
  /** The agent's id: its file's name, unique to the turn so no agent of the person's can stand in for it. */
  agent: string;
  /** Where it writes its usage when the run ends. */
  usage: string;
  /** A turn held by its own sandbox: its settings folder and its temporary folder. */
  lock?: CopilotLock;
}

export interface CopilotLock {
  /** Its settings folder for the turn (`COPILOT_HOME`), holding the sandbox's rules; never the person's `~/.copilot`. */
  home: string;
  /** The turn's own temporary folder (`TMPDIR`). */
  tmp: string;
}

/** True for a turn that gets a full workspace held by Copilot's own sandbox. */
const locked = (spec: Pick<TurnSpec, "workspace">) => spec.workspace?.access === "full" && spec.workspace.own === true;

/**
 * What a locked turn may read beside its folder, as Copilot can say it: `dirs` for its path check, which takes folders
 * only and follows a link to where it leads (so a file's folder is added whole), and `readOnly` for its sandbox, which
 * takes the files too. Every folder added is read only, also one that holds the work folder: the work folder inside it
 * stays writable.
 */
export function copilotReach(reach: Reach | undefined): { dirs: string[]; readOnly: string[]; denied: string[] } {
  if (!reach) return { dirs: [], readOnly: [], denied: [] };
  const dirs = [...new Set([...reach.folders, ...reach.files.map((file) => dirname(file))])];
  const holdsWork = (dir: string) => reach.write.some((w) => within(w, dir));
  const denied = [...reach.folders.map((dir) => `${rulePath(dir)}/**`), ...reach.files.map(rulePath), ...dirs.filter((dir) => !holdsWork(dir) && !reach.folders.includes(dir)).map((dir) => `${rulePath(dir)}/**`)];
  return { dirs, readOnly: [...new Set([...dirs, ...reach.files])], denied: [...new Set(denied)].map((path) => `write(${path})`) };
}

/** A path in a permission rule, where `*`, `?` and `[` are patterns unless in brackets. */
const rulePath = (path: string) => path.replace(/[*?[]/g, "[$&]");

/**
 * The settings of a turn held by Copilot's own sandbox (`sandbox` in its `settings.json`; `copilot help sandbox` and
 * `copilot help config`, CLI 1.0.121): writes to the work folder and the temporary folder only, what is named beside
 * the folder read only, the network on (Open Sourcebook's MCP server is on this computer), and off: one command asking
 * to run outside it, a masked GitHub sign-in for `git` and `gh`, the person's package-manager settings, the keychain.
 * `alsoReadOnly` is for the turn's agent folder: added to its path check, so named read only like every folder added.
 */
export function copilotLockSettings(reach: Reach | undefined, alsoReadOnly: string[] = []): Record<string, unknown> {
  return {
    sandbox: {
      enabled: true,
      addCurrentWorkingDirectory: true,
      allowDevToolAccess: false,
      allowBypass: false,
      auth: { git: false, gh: false },
      userPolicy: {
        filesystem: { readwritePaths: reach?.write ?? [], readonlyPaths: [...alsoReadOnly, ...copilotReach(reach).readOnly], deniedPaths: [] },
        network: { allowOutbound: true, allowLocalNetwork: true },
        seatbelt: { keychainAccess: false },
      },
    },
  };
}

/** The settings folder that stays for the kept sessions of one work folder, in the connector's own folder. */
export function copilotLockHome(cwd: string, stateDir: string = connectorHome(homedir())): string {
  return join(stateDir, "copilot", createHash("sha256").update(cwd).digest("hex").slice(0, 16));
}

/** The command line for one turn. The prompt is piped on stdin. */
export function copilotArgs(spec: TurnSpec, files: CopilotFiles): string[] {
  const filesOnly = spec.workspace?.access === "files";
  const lock = locked(spec) ? files.lock : undefined;
  const beside = copilotReach(lock ? spec.workspace?.reach : undefined);
  const excluded = lock ? COPILOT_LOCKED_OFF : COPILOT_OWN_TOOLS.filter((tool) => !(filesOnly && COPILOT_FILE_TOOLS.includes(tool)));
  const denied = lock ? ["memory", ...beside.denied] : ["shell", "url", "memory", ...(filesOnly ? [] : ["read", "write"])];
  // A kept session is gone on from only where it is: a locked turn's settings folder may not hold one from before.
  const resume = spec.session?.resume && (!lock || existsSync(join(lock.home, "session-state", spec.session.resume))) ? spec.session.resume : undefined;
  return [
    "--output-format",
    "json",
    "--no-auto-update",
    "--no-custom-instructions",
    "--no-ask-user",
    "--disable-builtin-mcps",
    "--disallow-temp-dir",
    "--sync-session=off",
    "--additional-mcp-config",
    `@${files.mcp}`,
    "--add-dir",
    files.agentRoot,
    "--agent",
    files.agent,
    "--excluded-tools",
    excluded.join(","),
    "--allow-tool",
    spec.mcp.name,
    ...(filesOnly ? ["--allow-tool", "read,write"] : []),
    // Held by its own sandbox: every tool approved, the turn's temporary folder and what is beside the folder added.
    ...(lock ? ["--sandbox", "--allow-all-tools", "--allow-all-urls", ...[lock.tmp, ...beside.dirs].flatMap((dir) => ["--add-dir", dir])] : []),
    ...denied.flatMap((kind) => ["--deny-tool", kind]),
    "--usage-output-file",
    files.usage,
    ...(resume ? [`--resume=${resume}`] : []),
    ...(spec.images ?? []).flatMap((image) => ["--attachment", image.path]),
    ...(spec.model ? ["--model", spec.model] : []),
    // Its routing model takes no effort, and refuses a turn that names one.
    ...(spec.effort && spec.model !== "auto" ? ["--reasoning-effort", spec.effort] : []),
  ];
}

/** The models it knows, from `copilot help config` (the ids listed under its `model` setting), `auto` first; none when it can't say. */
export async function copilotModels(bin: string): Promise<AgentModel[]> {
  const { lines, code } = await allLines(bin, ["help", "config"], { timeoutMs: 15_000 });
  return code === 0 ? readCopilotModels(lines) : [];
}

/**
 * The model ids under the `model` setting in what `copilot help config` prints: the quoted ids on the lines that follow
 * it, up to the next setting. Each gets the name and tier this file knows for it, else its id as its name.
 */
export function readCopilotModels(lines: string[]): AgentModel[] {
  const start = lines.findIndex((line) => /^`model`:/.test(line.trim()));
  if (start < 0) return [];
  const ids: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const id = /^-\s+"([a-z0-9][a-z0-9._-]{0,63})"$/i.exec(line.trim())?.[1];
    if (id) ids.push(id);
    else if (line.trim() && ids.length) break;
  }
  if (!ids.length) return [];
  const known = new Map(COPILOT_MODELS.map((model) => [model.id, model]));
  return ["auto", ...ids.filter((id) => id !== "auto")].map((id) => known.get(id) ?? { id, label: id });
}

/** Open Sourcebook's MCP server for the run, in the shape its MCP config takes. */
export function copilotMcpConfig(spec: TurnSpec): Record<string, unknown> {
  // Open Sourcebook's tools can take minutes (a render).
  return { mcpServers: { [spec.mcp.name]: { type: "http", url: spec.mcp.url, headers: spec.mcp.headers, tools: ["*"], timeout: 900_000 } } };
}

/** The turn's custom agent: Open Sourcebook's system prompt, beside Copilot's own. */
export function copilotAgent(spec: Pick<TurnSpec, "systemPrompt">): string {
  return `---\nname: Open Sourcebook\ndescription: Open Sourcebook's agent for one turn.\ninfer: false\n---\n${spec.systemPrompt}\n`;
}

function writeCopilotFiles(spec: TurnSpec, own: string, stateDir?: string): CopilotFiles {
  const agent = `opensourcebook-turn-${randomBytes(6).toString("hex")}`;
  const files: CopilotFiles = { mcp: join(own, "mcp.json"), agentRoot: join(own, "agent"), agent, usage: join(own, "usage.json") };
  if (locked(spec)) {
    // The settings folder stays only for a kept session; the turn's rules are written new each time.
    const home = spec.session ? copilotLockHome(spec.cwd, stateDir) : join(own, "home");
    files.lock = { home, tmp: join(own, "tmp") };
    mkdirSync(home, { recursive: true, mode: 0o700 });
    mkdirSync(files.lock.tmp, { mode: 0o700 });
    writeFileSync(join(home, "settings.json"), JSON.stringify(copilotLockSettings(spec.workspace?.reach, [files.agentRoot]), null, 2), { mode: 0o600 });
  }
  writeFileSync(files.mcp, JSON.stringify(copilotMcpConfig(spec), null, 2), { mode: 0o600 });
  mkdirSync(join(files.agentRoot, ".github", "agents"), { recursive: true, mode: 0o700 });
  writeFileSync(join(files.agentRoot, ".github", "agents", `${agent}.agent.md`), copilotAgent(spec), { mode: 0o600 });
  return files;
}

/** The environment of a turn: the connector's own less Open Sourcebook's settings and anything that would widen the run. */
export function copilotEnv(env: NodeJS.ProcessEnv = process.env, lock?: CopilotLock): NodeJS.ProcessEnv {
  const base = agentEnv(env, { COPILOT_AUTO_UPDATE: "false", COPILOT_PLUGIN_DIR_ONLY: "true", NO_COLOR: "1" });
  for (const key of WIDENING_ENV) delete base[key];
  // Held by its own sandbox: the turn's settings folder, never the person's, and its own temporary folder.
  if (lock) Object.assign(base, { COPILOT_HOME: lock.home, TMPDIR: lock.tmp });
  return base;
}

/** The tokens and model of a run, from the usage file it writes when it ends (`--usage-output-file`). */
export function readUsage(path: string): { model?: string; tokensIn?: number; inputTokens?: number; tokensOut?: number; cacheReadTokens?: number; cacheWriteTokens?: number } {
  let usage: { modelMetrics?: Record<string, { usage?: Record<string, unknown> }> };
  try {
    usage = JSON.parse(readFileSync(path, "utf8")) as typeof usage;
  } catch {
    return {};
  }
  const models = Object.entries(usage.modelMetrics ?? {});
  if (!models.length) return {};
  let tokensIn: number | undefined;
  let inputTokens: number | undefined;
  let tokensOut: number | undefined;
  let cacheReadTokens: number | undefined;
  let cacheWriteTokens: number | undefined;
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
  const add = (cur: number | undefined, value: number | undefined) => (value !== undefined ? (cur ?? 0) + value : cur);
  for (const [, metric] of models) {
    const counts = metric.usage ?? {};
    const inp = num(counts.inputTokens);
    const read = num(counts.cacheReadTokens);
    const write = num(counts.cacheWriteTokens);
    // Its input count holds the tokens read from and written to the cache too (its `tokenDetails` splits them).
    tokensIn = add(tokensIn, inp);
    inputTokens = add(inputTokens, inp === undefined ? undefined : Math.max(0, inp - (read ?? 0) - (write ?? 0)));
    cacheReadTokens = add(cacheReadTokens, read);
    cacheWriteTokens = add(cacheWriteTokens, write);
    tokensOut = add(tokensOut, num(counts.outputTokens));
  }
  return {
    ...(models.length === 1 ? { model: models[0]![0] } : {}),
    ...(tokensIn !== undefined ? { tokensIn } : {}),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(tokensOut !== undefined ? { tokensOut } : {}),
    ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
  };
}

interface CopilotFacts {
  /** Its own id for the session, from its start or its result record. */
  sessionId?: string;
  model?: string;
  /** The words it has said since its last tool call: its last words when the turn ends. */
  text?: string;
  /** The exit code its final result record gives. */
  exitCode?: number;
  error?: string;
  errorType?: string;
}

/** One line of `copilot --output-format json`: one session event per line, and a result record at the end. */
export function readCopilotLine(line: string, seen: CopilotFacts, onOwnTool?: (what: string) => void): void {
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  // A sub-agent's events carry its id; only the main agent's words are the turn's.
  if (typeof event.agentId === "string") return;
  const data = (event.data ?? {}) as Record<string, unknown>;
  if (event.type === "session.start" && typeof data.selectedModel === "string") seen.model ??= data.selectedModel;
  if ((event.type === "session.start" || event.type === "session.resume") && typeof data.sessionId === "string") seen.sessionId = data.sessionId;
  if (event.type === "result" && typeof event.sessionId === "string") seen.sessionId = event.sessionId;
  if (event.type === "session.model_change" && typeof data.newModel === "string") seen.model = data.newModel;
  if (event.type === "assistant.message") {
    if (typeof data.model === "string") seen.model = data.model;
    const asks = Array.isArray(data.toolRequests) && data.toolRequests.length > 0;
    if (typeof data.content === "string" && data.content.trim()) seen.text = data.content;
    if (asks) seen.text = undefined;
  }
  if (event.type === "tool.execution_start") {
    seen.text = undefined;
    // A tool of its own (Open Sourcebook's carry their MCP server's name): its name and what it touched.
    if (onOwnTool && typeof data.toolName === "string" && typeof data.mcpServerName !== "string") onOwnTool(ownToolLine(data.toolName, (typeof data.arguments === "object" && data.arguments !== null ? data.arguments : {}) as Record<string, unknown>));
  }
  if (event.type === "session.error") {
    if (typeof data.message === "string" && data.message.trim()) seen.error = data.message;
    if (typeof data.errorType === "string") seen.errorType = data.errorType;
  }
  if (event.type === "result" && typeof event.exitCode === "number") seen.exitCode = event.exitCode;
}

/** Why a turn failed, from its error's category and its words. */
export function classifyCopilot(errorType: string | undefined, said: string): Problem {
  if (errorType === "quota" || errorType === "rate_limit") return "agentLimit";
  if (errorType === "authentication") return "agentSignedOut";
  if (/quota|rate limit|usage limit|premium requests|ai credits|\b429\b/i.test(said)) return "agentLimit";
  if (/no authentication information found|not (signed|logged) in|unauthenticated|copilot login|\/login|\b401\b/i.test(said)) return "agentSignedOut";
  return "error";
}

function lastLine(text: string): string | undefined {
  return text.trim().split("\n").filter(Boolean).at(-1);
}
