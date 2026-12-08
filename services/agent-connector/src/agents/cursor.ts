/**
 * Cursor's CLI agent (`cursor-agent`, also installed as `agent`), run headless (`--print --output-format
 * stream-json`, the prompt on stdin) for one turn of Open Sourcebook's chat or a piece of work: the unmodified program, signed in
 * by the person the normal way (`cursor-agent login`, their Cursor account, or a `CURSOR_API_KEY` of their own in the
 * environment it was started with). Open Sourcebook only launches it and never reads, holds or passes on what it signs in with.
 *
 * Boxed in: an empty directory, trusted for this run only (`--trust`), no settings of the folder's own read
 * (`--disable-project-configs`), and every setting of the turn in files of the turn's own folder, never in the
 * person's `~/.cursor`:
 * - its tools cut down to Open Sourcebook's for the run (`--allowed-tools`, by the names of its own tool calls: calling an MCP
 *   tool and listing them), so its shell, file tools, web, sub-agents and the rest are not offered at all;
 * - its settings for the run in a folder of the turn's own (`CURSOR_CONFIG_DIR`; its login is kept elsewhere, so it is
 *   still signed in): approvals by its allowlist only, Open Sourcebook's server's tools allowed and, as a second wall, its
 *   shell, the web and every file read and write refused (`Shell(*)`, `WebFetch(*)`, `Read(/**)`, …);
 * - Open Sourcebook's MCP server from a plugin of the turn's own (`--plugin-dir`, its `.mcp.json`), approved for the run
 *   (`--approve-mcps`); a model it is asked for is written to that folder's settings, not the person's. It names a
 *   plugin's server `plugin-<the plugin's folder>-<server>`, so that name is the one allowed (`cursorMcpRules`).
 *
 * That folder of the turn's own is in the connector's own folder in the person's home (`~/.opensourcebook-agent-connector/cursor`),
 * not in the temporary folder: its sandbox lets a command write the temporary folders, and a turn must never be able
 * to rewrite the settings that hold it. It is removed when the turn ends.
 *
 * It takes no system prompt of a caller's: its `--system-prompt` answers "Custom system prompt is not enabled for this
 * account", and a rule in the turn's plugin is not read (both tried, 2026.12.04). So Open Sourcebook's instructions open
 * the prompt it gets on stdin, beside its own.
 *
 * A turn that asks for a workspace gets, on a Mac or Linux, everything of its own there, held by its own lock (`ownLock`): its
 * shell, file tools and web search, with its sandbox on (`--sandbox enabled`, `sandbox.mode`; Seatbelt through its
 * own `cursorsandbox`). What a real turn showed on a Mac (2026.12.04, `composer-2.5-fast`):
 * - a command writes in the folder and the temporary folders and nowhere else (`operation not permitted` in the home
 *   folder and in what is named beside the folder); so does a command of a sub-agent; asked to run again outside the
 *   sandbox, the command is refused, as nobody is there to approve it; it can't make a `.cursor` folder in the folder;
 * - its file tool writes in the folder and nowhere else in the home folder (refused), also through a link a command
 *   made and through `..`. Only while no rule allows writes: `Write(**)` allows them anywhere, so no such rule is written;
 * - reads are not held: a command and its file tools read any file the person can. Its rule for that
 *   (`sandbox.readBoundary`) is behind a switch of Cursor's own that is off, and a refusal by path (`Read(/**)`)
 *   can't leave the folder out. The same as the other agents' own locks, which hold writes;
 * - the web: its web search answers and a command reaches the web; its page fetch tool is refused in a headless run
 *   whatever is allowed, so it is not offered.
 * A long answer of one of Open Sourcebook's tools it saves to a file in its own `~/.cursor/projects` and reads back
 * with its file tools, which it has there; with Open Sourcebook's tools only it has no tool to open that file.
 * On Linux the same settings are used without a real turn having tried them. On Windows, where its own code turns its
 * sandbox off, it gets its file tools only, as before: read, edit, list, search, its to-do
 * list; no shell, web or sub-agents. A folder holding a `.cursor` folder (settings, rules, hooks or MCP servers it
 * would read as the folder's own) is refused at the start, and with file tools only one holding a link that leads out.
 *
 * Pictures for a turn are attached to the prompt (`--image`, a flag its help hides), and a turn that keeps its session
 * ends with its id; a later turn goes on from it (`--resume`). It keeps a session in its settings folder (`chats`),
 * which is the turn's own, so the connector keeps that part between turns (`…/cursor/sessions/<id>`) and hands it back.
 * Both tried for real.
 *
 * It has no effort of its own to set: a model's effort is part of the model's id (`grok-4.7-low`, `grok-4.7-high`),
 * and `cursor-agent models` lists each, so picking the model picks it. The bracket form its help gives
 * (`--model 'name[effort=high]'`) was refused for every model on a real sign-in (2026.12.04), so it is not sent.
 *
 * Whether it is signed in it says itself (`cursor-agent status --format json`, reading only `isAuthenticated`). Its
 * JSON events give each tool call once it is made, not while it is written, so there are no drafts; each call to a
 * tool of its own in a folder goes to the log as it starts (`cursorOwnTool`).
 */
import { programOf } from "./locate.ts";
import { cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { readsOf } from "../box.ts";
import { connectorHome } from "../names.ts";
import { linksOut } from "./folder.ts";
import { heardLimit } from "./limit.ts";
import { agentEnv, allLines, firstLine, ownToolLine, Remembered, run, saidOf, stop } from "./process.ts";
import { marks } from "./marks.ts";
import type { AgentAdapter, AgentInfo, AgentModel, Problem, RunningTurn, TurnEnd, TurnSpec } from "./types.ts";

export interface CursorOptions {
  bin?: string;
  /** The system it runs on, for whether its own sandbox has been seen to hold there; only changed by tests. */
  platform?: NodeJS.Platform;
  /** Where each turn's own settings and the sessions kept between turns live; only changed by tests. */
  home?: string;
}

export const CURSOR_NOTE = "Answers with the Cursor account (or Cursor API key) Cursor's CLI agent is signed in with on this computer.";
export const CURSOR_OWN = "Works in each piece of work's own folder with its own shell, files and web search, on what Cursor's agent signs in with, held to that folder by Cursor's own sandbox.";
export const CURSOR_OPEN = "Works in each piece of work's own folder with its own shell, files and web search, on what Cursor's agent signs in with, with nothing holding it to that folder: you turned this on.";
export const CURSOR_FILES = "Works in each piece of work's own folder with its file tools only (read, write, search), on what Cursor's agent signs in with: no shell or web of its own.";

/** Its tools in every turn, by the names of its own tool calls: calling one of Open Sourcebook's tools, and listing them. */
export const CURSOR_MCP_TOOLS = ["mcp_tool_call", "get_mcp_tools_tool_call"];

/**
 * Where its own sandbox holds a turn's writes: macOS (Seatbelt, tried on a real install) and Linux (its sandbox is built
 * for Linux too; not tried there with a real turn). Not Windows: its own code turns its sandbox off there
 * (`sandbox_force_disable_win32`), so nothing would hold its shell, and it gets its file tools only.
 */
export const CURSOR_LOCK_PLATFORMS: readonly NodeJS.Platform[] = ["darwin", "linux"];

/** Where the turns' own settings folders are: the connector's own folder in the person's home, never a temporary one. */
export const cursorHome = (home: string = homedir()) => join(connectorHome(home), "cursor");

/**
 * Its tools in a folder held by its own lock, beside its file tools: its shell (a command, typing into one that runs,
 * waiting for one) and its web search. Not its page fetch (refused in a headless run), sub-agents, file delete (a
 * command removes a file, inside the sandbox) or anything else it has.
 */
export const CURSOR_OWN_TOOLS = ["shell_tool_call", "write_shell_stdin_tool_call", "await_tool_call", "web_search_tool_call"];

/** Its file tools in a files-only folder, by the same names. */
export const CURSOR_FILE_TOOLS = ["read_tool_call", "edit_tool_call", "ls_tool_call", "glob_tool_call", "grep_tool_call", "update_todos_tool_call", "read_todos_tool_call"];

export function cursorAdapter(options: CursorOptions = {}): AgentAdapter {
  const name = options.bin ?? "cursor-agent";
  // Looked for again at each check and turn, also where it installs itself when that is not on the PATH (./locate.ts).
  const where = () => programOf(name);
  const catalog = new Remembered<AgentModel[]>(5 * 60_000);
  const home = options.home ?? cursorHome();
  return {
    id: "cursor",
    label: "Cursor",
    mark: marks.cursor,
    signIn: `${name} login`,
    // Its login opens the browser and ends by itself once the person has signed in there: nothing is typed back.
    signInCommand: () => ({ bin: where(), args: ["login"] }),
    // From its own install page.
    install: { command: "curl https://cursor.com/install -fsS | bash", url: "https://cursor.com/docs/cli/installation" },
    images: true,
    sessions: true,
    // Its own sandbox where it has one (tried on a Mac, not yet on Linux): its shell, files and web search on the person's own sign-in.
    ...(CURSOR_LOCK_PLATFORMS.includes(options.platform ?? process.platform) ? { ownLock: { note: CURSOR_OWN } } : {}),
    filesOnly: { note: CURSOR_FILES },
    // Where its sandbox is off (Windows), everything only when the person turns it on, with nothing holding it.
    open: { note: CURSOR_OPEN },
    async info(): Promise<AgentInfo> {
      const bin = where();
      const version = await firstLine(bin, ["--version"]);
      if (version.missing || !version.text) return { installed: false };
      const [signedIn, models] = await Promise.all([cursorSignedIn(bin), catalog.get(() => cursorModels(bin))]);
      return {
        installed: true,
        version: version.text.replace(/^(cursor-agent|agent)\s+v?/i, ""),
        ...(signedIn !== undefined ? { signedIn } : {}),
        note: CURSOR_NOTE,
        ...(models.length ? { models } : {}),
      };
    },
    run(spec: TurnSpec): RunningTurn {
      const bin = where();
      const held = cursorHeld(spec);
      // Everything of its own only where its sandbox holds it, and only when the turn says so; never in a box.
      if (spec.workspace?.access === "full" && !held) return { done: Promise.resolve({ ok: false, problem: "error", detail: "Cursor's agent has no box; a full workspace is its own lock's" }), kill: () => undefined };
      if (spec.workspace) {
        const refused = cursorFolderProblem(spec.cwd, !held && !cursorOpen(spec));
        if (refused) return { done: Promise.resolve({ ok: false, problem: "error", detail: refused }), kill: () => undefined };
      }
      mkdirSync(home, { recursive: true, mode: 0o700 });
      const own = mkdtempSync(join(home, "turn-"));
      const files = writeCursorFiles(spec, own);
      const kept = spec.session?.resume ? cursorSession(home, spec.session.resume) : undefined;
      // An earlier turn's session, back in the settings folder it is looked for in.
      if (kept && existsSync(kept)) cpSync(kept, join(files.config, "chats"), { recursive: true });
      const seen: CursorFacts = {};
      const spawned = run(bin, cursorArgs(spec, files.plugin), { cwd: spec.cwd, stdin: cursorPrompt(spec), env: cursorEnv(files.config), onLine: (line) => readCursorLine(line, seen, spec.onOwnTool) });
      let killed = false;
      const done = spawned.exited.then(({ code, stderr, missing }): TurnEnd => {
        // The session stays for a later turn; the rest of the turn's own folder goes.
        const keep = spec.session && seen.sessionId ? cursorSession(home, seen.sessionId) : undefined;
        if (keep && existsSync(join(files.config, "chats"))) {
          rmSync(keep, { recursive: true, force: true });
          mkdirSync(join(home, "sessions"), { recursive: true, mode: 0o700 });
          renameSync(join(files.config, "chats"), keep);
        }
        rmSync(own, { recursive: true, force: true });
        if (missing) return { ok: false, problem: "agentMissing", detail: `${bin} was not found` };
        const facts = {
          ...(seen.model ? { model: seen.model } : {}),
          ...(keep ? { sessionId: seen.sessionId } : {}),
          ...(seen.tokensIn !== undefined ? { tokensIn: seen.tokensIn } : {}),
          ...(seen.inputTokens !== undefined ? { inputTokens: seen.inputTokens } : {}),
          ...(seen.tokensOut !== undefined ? { tokensOut: seen.tokensOut } : {}),
          ...(seen.cacheReadTokens !== undefined ? { cacheReadTokens: seen.cacheReadTokens } : {}),
          ...(seen.cacheWriteTokens !== undefined ? { cacheWriteTokens: seen.cacheWriteTokens } : {}),
        };
        if (killed) return { ok: false, problem: "stopped", ...facts };
        if (code === 0 && seen.status === "success") {
          const text = (seen.text ?? seen.result)?.trim();
          return { ok: true, ...(text ? { text } : {}), ...facts };
        }
        // On failure it writes its own words to stderr, and no result event.
        const words = `${seen.error ?? ""}\n${stderr}`;
        const problem = classifyCursor(words);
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

/** True when the turn gets everything of its own in its folder, held by its own lock. */
const cursorHeld = (spec: TurnSpec) => spec.workspace?.access === "full" && !!spec.workspace.own;
/** True when the turn gets everything of its own with nothing holding it: the person's switch. */
const cursorOpen = (spec: TurnSpec) => spec.workspace?.access === "open";

/** Where a session kept between turns lives, by its id; undefined for an id that is not one of its own. */
export function cursorSession(home: string, id: string): string | undefined {
  return /^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/.test(id) ? join(home, "sessions", id) : undefined;
}

/**
 * Why a folder can't be used, or undefined when it can. A `.cursor` folder always; a link that leads out only with its
 * file tools alone (`links`), as held by its own lock its file tool follows a link to where it really leads and refuses.
 */
export function cursorFolderProblem(dir: string, links = true): string | undefined {
  if (existsSync(join(dir, ".cursor"))) return "the folder holds a .cursor folder, which Cursor's agent would read as settings of its own";
  if (!links) return undefined;
  const out = linksOut(dir);
  return out.length ? `the folder holds links that lead out of it: ${out.slice(0, 3).join(", ")}` : undefined;
}

/** The command line for one turn. The prompt goes on stdin; the settings in the folder the environment names. */
export function cursorArgs(spec: TurnSpec, pluginDir: string): string[] {
  const open = cursorOpen(spec);
  const held = cursorHeld(spec);
  const files = held || open || spec.workspace?.access === "files";
  return [
    "--print",
    "--output-format",
    "stream-json",
    "--trust",
    // No settings of the folder's own (`.cursor/cli.json`): the turn's are the only ones.
    "--disable-project-configs",
    "--approve-mcps",
    "--plugin-dir",
    pluginDir,
    "--allowed-tools",
    [...CURSOR_MCP_TOOLS, ...(files ? CURSOR_FILE_TOOLS : []), ...(held || open ? CURSOR_OWN_TOOLS : [])].join(","),
    // Its sandbox on whatever its settings say, where its shell is held; off where the person let it run open.
    ...(held ? ["--sandbox", "enabled"] : open ? ["--sandbox", "disabled"] : []),
    ...(spec.images ?? []).flatMap((image) => ["--image", image.path]),
    ...(spec.session?.resume ? ["--resume", spec.session.resume] : []),
    ...(spec.model ? ["--model", spec.model] : []),
  ];
}

/** The rules that allow Open Sourcebook's server's tools: by its name, and by the name Cursor gives a plugin's server. */
export function cursorMcpRules(server: string, pluginDir = "plugin"): string[] {
  return [`Mcp(${server}:*)`, `Mcp(plugin-${basename(pluginDir)}-${server}:*)`];
}

/**
 * Its settings for one turn (`cli-config.json` in `CURSOR_CONFIG_DIR`): only Open Sourcebook's tools allowed, the rest
 * refused. In a folder no rule allows a write: its file tool writes in the folder without one and is refused anywhere
 * else, while `Write(**)` would allow it everywhere. `own` is the turn's own settings folder, refused to its file tool
 * by name besides, with the folder's `.cursor` and, held by its own lock, what is named beside the folder to read.
 */
export function cursorConfig(spec: TurnSpec, own?: string): Record<string, unknown> {
  const open = cursorOpen(spec);
  const held = cursorHeld(spec);
  const files = held || open || spec.workspace?.access === "files";
  const closed = [".cursor/**", "**/.cursor/**", ...(own ? [`${own}/**`] : []), ...(held ? [...(spec.workspace?.reach?.folders ?? []).map((dir) => `${dir}/**`), ...(spec.workspace?.reach?.files ?? [])] : [])];
  return {
    version: 1,
    editor: { vimMode: false },
    // Only what the list allows runs; a headless turn can't be asked.
    approvalMode: "allowlist",
    // Its web search asks before it runs unless this says not to.
    ...(held || open ? { autoAcceptWebSearch: true } : {}),
    permissions: {
      // Open: its shell, and its file tools anywhere (only its own settings and the folder's .cursor stay shut to writes).
      allow: [...cursorMcpRules(spec.mcp.name), ...(open ? ["Shell(*)", "Read(**)", "Read(/**)", "Write(**)", "Write(/**)"] : [])],
      // Relative paths are the workspace's; `/**` is every absolute path. A refusal wins over anything allowed.
      deny: held || open ? closed.map((path) => `Write(${path})`) : ["Shell(*)", "WebFetch(*)", ...(files ? closed.map((path) => `Write(${path})`) : ["Read(**)", "Read(/**)", "Write(**)", "Write(/**)"])],
    },
    // Every command in its sandbox, which holds writes to the folder and lets it reach the web.
    ...(held ? { sandbox: { mode: "enabled", networkAccess: "allow_all" } } : {}),
    attribution: { attributeCommitsToAgent: false, attributePRsToAgent: false },
  };
}

/**
 * Its sandbox for a turn held by its own lock (`sandbox.json` in `CURSOR_CONFIG_DIR`): writes in the folder, the web
 * reached, and what is named beside the folder read only by name.
 */
export function cursorSandbox(spec: TurnSpec): Record<string, unknown> {
  const reads = readsOf(spec.workspace?.reach);
  return { type: "workspace_readwrite", networkPolicy: { default: "allow" }, ...(reads.length ? { additionalReadonlyPaths: reads } : {}) };
}

/** The plugin of the turn: its name, and Open Sourcebook's MCP server. */
export function cursorPlugin(spec: TurnSpec): { manifest: Record<string, unknown>; mcp: Record<string, unknown> } {
  return {
    manifest: { name: "opensourcebook-turn", description: "Open Sourcebook's tools for one turn." },
    mcp: { mcpServers: { [spec.mcp.name]: { url: spec.mcp.url, headers: spec.mcp.headers } } },
  };
}

interface CursorFiles {
  config: string;
  plugin: string;
}

function writeCursorFiles(spec: TurnSpec, own: string): CursorFiles {
  const files = { config: join(own, "config"), plugin: join(own, "plugin") };
  mkdirSync(files.config, { mode: 0o700 });
  mkdirSync(join(files.plugin, ".cursor-plugin"), { recursive: true, mode: 0o700 });
  writeFileSync(join(files.config, "cli-config.json"), JSON.stringify(cursorConfig(spec, own), null, 2), { mode: 0o600 });
  if (cursorHeld(spec)) writeFileSync(join(files.config, "sandbox.json"), JSON.stringify(cursorSandbox(spec), null, 2), { mode: 0o600 });
  const plugin = cursorPlugin(spec);
  writeFileSync(join(files.plugin, ".cursor-plugin", "plugin.json"), JSON.stringify(plugin.manifest, null, 2), { mode: 0o600 });
  writeFileSync(join(files.plugin, ".mcp.json"), JSON.stringify(plugin.mcp, null, 2), { mode: 0o600 });
  return files;
}

/** What it gets on stdin: Open Sourcebook's instructions first, as it takes no system prompt of a caller's, then the turn's prompt. */
export function cursorPrompt(spec: Pick<TurnSpec, "systemPrompt" | "prompt">): string {
  return `<instructions>\n${spec.systemPrompt}\n</instructions>\n\n${spec.prompt}`;
}

/** The environment of a turn: the connector's own less Open Sourcebook's settings, and where Cursor's agent finds the turn's. */
export function cursorEnv(configDir: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  // Never a browser opened for a sign-in from a headless run.
  return agentEnv(env, { CURSOR_CONFIG_DIR: configDir, NO_OPEN_BROWSER: "1" });
}

/** Whether it is signed in, from `status --format json`, reading only `isAuthenticated`; undefined when it can't say. */
export async function cursorSignedIn(bin: string): Promise<boolean | undefined> {
  const status = await allLines(bin, ["status", "--format", "json"]);
  if (status.missing) return undefined;
  try {
    const said = JSON.parse(status.lines.join("\n")) as { isAuthenticated?: unknown };
    return typeof said.isAuthenticated === "boolean" ? said.isAuthenticated : undefined;
  } catch {
    return undefined;
  }
}

/** The models it offers this account, from `models`: one per line, `id - Name`, maybe marked `(current, default)`. */
export async function cursorModels(bin: string): Promise<AgentModel[]> {
  const listed = await allLines(bin, ["models"], { timeoutMs: 20_000 });
  return listed.code === 0 ? parseCursorModels(listed.lines) : [];
}

export function parseCursorModels(lines: string[]): AgentModel[] {
  const models: AgentModel[] = [];
  for (const raw of lines) {
    // eslint-disable-next-line no-control-regex
    const line = raw.replace(/\u001b\[[0-9;]*m/g, "").trim();
    if (!line || /^(available models|tip:|no models)/i.test(line)) continue;
    const match = /^(\S+)(?:\s+-\s+(.+?))?(?:\s+\((?:current|default)(?:,\s*(?:current|default))*\))?$/.exec(line);
    if (match) models.push({ id: match[1]!, label: match[2]?.trim() || match[1]! });
  }
  return models;
}

interface CursorFacts {
  model?: string;
  /** Its own id for the session, from its first event. */
  sessionId?: string;
  /** The words it has said since its last tool call: its last words when the turn ends. */
  text?: string;
  /** Everything it said, from the result event. */
  result?: string;
  status?: "success" | "error";
  error?: string;
  tokensIn?: number;
  inputTokens?: number;
  tokensOut?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

/** One line of `cursor-agent --print --output-format stream-json`. Lines that are not JSON are ignored. */
export function readCursorLine(line: string, seen: CursorFacts, onOwnTool?: (what: string) => void): void {
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  if (event.type === "system" && event.subtype === "init" && typeof event.model === "string") seen.model = event.model;
  if (event.type === "system" && event.subtype === "init" && typeof event.session_id === "string") seen.sessionId = event.session_id;
  if (event.type === "assistant") {
    const content = ((event.message ?? {}) as { content?: unknown }).content;
    const words = Array.isArray(content) ? content.flatMap((part) => (part && typeof part === "object" && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string" ? [(part as { text: string }).text] : [])).join("") : "";
    if (words) seen.text = words;
  }
  if (event.type === "tool_call" && event.subtype === "started") {
    seen.text = undefined;
    const own = onOwnTool ? cursorOwnTool(event.tool_call) : undefined;
    if (own) onOwnTool!(own);
  }
  if (event.type === "result") {
    seen.status = event.subtype === "success" && event.is_error !== true ? "success" : "error";
    if (typeof event.result === "string") seen.result = event.result;
    if (seen.status === "error" && typeof event.result === "string" && event.result.trim()) seen.error = event.result;
    const usage = typeof event.usage === "object" && event.usage !== null ? (event.usage as Record<string, unknown>) : undefined;
    if (usage) {
      const num = (key: string) => (typeof usage[key] === "number" && Number.isFinite(usage[key] as number) ? (usage[key] as number) : undefined);
      const input = num("inputTokens");
      const cacheRead = num("cacheReadTokens");
      const cacheWrite = num("cacheWriteTokens");
      const output = num("outputTokens");
      if (input !== undefined) seen.inputTokens = input;
      if (cacheRead !== undefined) seen.cacheReadTokens = cacheRead;
      if (cacheWrite !== undefined) seen.cacheWriteTokens = cacheWrite;
      if (input !== undefined || cacheRead !== undefined || cacheWrite !== undefined) {
        seen.tokensIn = (input ?? 0) + (cacheRead ?? 0) + (cacheWrite ?? 0);
      }
      if (output !== undefined) seen.tokensOut = output;
    }
  }
}

/**
 * One short line for a call to a tool of its own, from a `tool_call` event: the call is an object with one key naming
 * the tool (`readToolCall`, `editToolCall`, `grepToolCall`, …) over its `args`. Calls to Open Sourcebook's tools
 * (`mcpToolCall`) and its listing of them give none.
 */
export function cursorOwnTool(call: unknown): string | undefined {
  if (typeof call !== "object" || call === null) return undefined;
  for (const [key, value] of Object.entries(call as Record<string, unknown>)) {
    const args = (typeof value === "object" && value !== null ? ((value as { args?: unknown }).args ?? {}) : {}) as Record<string, unknown>;
    if (/^(mcp|getMcpTools|listMcpResources|readMcpResource)ToolCall$/.test(key)) return undefined;
    if (key.endsWith("ToolCall")) return ownToolLine(key.slice(0, -"ToolCall".length), typeof args === "object" && args !== null ? args : {});
    // A tool it names itself: `{ function: { name, arguments } }`, the arguments as JSON text.
    if (key === "function" && typeof value === "object" && value !== null && typeof (value as { name?: unknown }).name === "string") {
      let input: Record<string, unknown> = {};
      try {
        input = JSON.parse(String((value as { arguments?: unknown }).arguments ?? "{}")) as Record<string, unknown>;
      } catch {
        // Its name alone.
      }
      return ownToolLine((value as { name: string }).name, input);
    }
  }
  return undefined;
}

/** Why a turn failed, from its own words. */
export function classifyCursor(said: string): Problem {
  if (/usage limit|rate limit|quota|too many requests|out of (fast )?requests|\b429\b/i.test(said)) return "agentLimit";
  if (/not (signed|logged) in|not authenticated|unauthenticated|authentication required|please (run )?.{0,20}login|invalid api key|\b401\b/i.test(said)) return "agentSignedOut";
  return "error";
}

function lastLine(text: string): string | undefined {
  return text.trim().split("\n").filter(Boolean).at(-1);
}
