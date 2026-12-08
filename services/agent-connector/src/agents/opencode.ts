/**
 * OpenCode (`opencode`), run headless (`opencode run --format json`) for one turn of Open Sourcebook's chat or a piece of work: the
 * unmodified program with the providers the person connected in it, or its own free models without an account. Open Sourcebook
 * only launches it and never reads, holds or passes on what it signs in with. It may ask OpenCode which accounts it has
 * connected, by name only (`auth list`), to show them and not offer a sign-in that is already done.
 *
 * Boxed in: a private server of its own for the run (`--standalone`, not the shared background one, which has its own
 * settings), an empty directory, an agent of Open Sourcebook's own (`opensourcebook`) whose rules refuse every tool except Open Sourcebook's
 * (`permissions`: deny all, then allow `opensourcebook_*`; the last rule that matches wins), only Open Sourcebook's MCP server added, no
 * project config, no sharing, no session title call, no update check, nothing read from Claude Code's folders, and
 * the session kept out of its lists (`--archived`). All of it goes in through `OPENCODE_CONFIG_CONTENT`; nothing is
 * written to the person's OpenCode settings. Open Sourcebook's system prompt is that agent's own, or is added to OpenCode's as an
 * instructions file when the caller keeps the agent's own. Either way it travels as a file in a folder of the turn's
 * own (the agent's own prompt as a `{file:...}` reference OpenCode reads itself), never inside the environment
 * variable, whose size a system prompt could push past what a process's environment holds (Windows holds 32,767
 * characters for a variable and 32,767 for the block).
 *
 * A turn that asks for a workspace gets, on a Mac, its shell, files and web there, on what OpenCode signs in with.
 * OpenCode has no sandbox of its own: its shell runs with everything the person can do, and its permission rules only
 * judge the words of a command. So the wall is this Mac's own sandbox (`../box.ts`) around all of OpenCode for the
 * turn: it writes only in the folder, its own temporary folder and OpenCode's own data, cache and state; it reads only
 * those, its settings, the programs on the PATH and what the caller named beside the folder (`reach`); the rest of the
 * home folder and the shared temporary folders are shut. Its private server talks to its client over this computer's
 * own address, which the box shuts, so the adapter starts that server itself on one free port with a password of the
 * turn's own (`opencode serve`), runs the turn against it (`run --server`), and opens that one port and the
 * connector's in the box: no other program on this computer can be reached, the person's own background OpenCode
 * neither. Its rules say the same as a second wall (`external_directory`). Sub-agents, its own skills and questions
 * stay refused.
 *
 * Where there is no such sandbox (anything but macOS) it gets its file tools only there (read, write, edit, search):
 * its rules allow those tools and refuse every path outside the folder (`external_directory`), and every other tool of
 * its own stays refused. OpenCode does not resolve links before that check, so such a turn whose folder holds a link
 * leading out of it is refused at the start; with no shell it can't make one itself.
 *
 * It keeps a long tool answer whole in a file of its own (`tool-output` in its data folder) and tells the model where;
 * both kinds of folder open that one folder to its read tool, never to its edits, so the model can read the rest.
 * Its JSON output gives each tool call once it is made, not while it is written, so there are no drafts; each call to
 * a tool of its own in a folder goes to the log once it is made (`tool_use`).
 *
 * Pictures for a turn are attached to the message (`--file`), sent with it and read by none of its tools. It keeps
 * every session (out of its lists, `--archived`), so a turn that asks ends with its id (`sessionID`) and a later turn
 * goes on from it (`--session`); an id it does not know starts a new session, whose id the turn then ends with.
 * OpenCode 2.4.1 takes both and its own record of the session shows the picture in the message; a model's answer to
 * one has not been seen yet (its free models were at their limit when tried).
 *
 * Its effort is a variant of the model it runs (`-m provider/model#variant`). Which variants a model has depends on
 * the model, and OpenCode does not list them without running a server of its own, so the common ones are offered and
 * one the model lacks ends the turn saying so in plain words (`variantUnavailable`). No effort names no variant.
 */
import { programOf } from "./locate.ts";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { boxForPlatform, programReads, readsOf, tempEnv, toolReads, type Box, type BoxSpec } from "../box.ts";
import { linksOut } from "./folder.ts";
import { MCP_SERVER } from "../names.ts";
import { heardLimit } from "./limit.ts";
import { marks } from "./marks.ts";
import { agentEnv, allLines, firstLine, ownToolLine, Remembered, run, saidOf, stop, toolkitReads } from "./process.ts";
import type { AgentAdapter, AgentEffort, AgentInfo, AgentModel, ConnectedAccount, ConnectedWay, Problem, RunningTurn, SignInChoice, TurnEnd, TurnSpec } from "./types.ts";

/** Kept here too for the tests that read it from OpenCode's adapter. */
export { linksOut };

export interface OpenCodeOptions {
  bin?: string;
  /** The sandbox a full folder is held by; this computer's own by default, `null` for none. Only changed by tests. */
  box?: Box | null;
}

/** Its own file tools in a files-only folder, as its rules name them. */
export const FILE_ACTIONS = ["read", "edit", "glob", "grep"];
/** Its own tools in a full folder: its files, its shell, and the web. Sub-agents, its own skills and questions stay refused. */
export const FULL_ACTIONS = [...FILE_ACTIONS, "shell", "webfetch", "websearch"];
export const OPENCODE_OWN = "Works in each piece of work's own folder with its own shell, files and web, on what OpenCode signs in with, held to that folder by this Mac's own sandbox around OpenCode.";
export const OPENCODE_OPEN = "Works in each piece of work's own folder with its own shell, files and web, on what OpenCode signs in with, with nothing holding it to that folder: you turned this on.";
export const OPENCODE_FILES = "Works in each piece of work's own folder with its file tools only (read, write, search), on what OpenCode signs in with: no shell or web of its own.";
/** Its variants as most models name them, lightest first; a model may have only some of them, or none. */
export const OPENCODE_EFFORTS: readonly AgentEffort[] = [
  { id: "low", label: "Low", weight: "light" },
  { id: "medium", label: "Medium", weight: "medium" },
  { id: "high", label: "High", weight: "high" },
  { id: "xhigh", label: "Extra high", weight: "max" },
  { id: "max", label: "Max", weight: "max" },
];
export const OPENCODE_NOTE ="Answers with the models OpenCode offers on this computer: its free ones without an account, and more once you connect a provider in OpenCode.";

/** Open Sourcebook's own agent in OpenCode for a turn. */
const AGENT = MCP_SERVER;

export function openCodeAdapter(options: OpenCodeOptions = {}): AgentAdapter {
  const name = options.bin ?? "opencode";
  // Looked for again at each check and turn, also where it installs itself when that is not on the PATH (./locate.ts).
  const where = () => programOf(name, [".opencode/bin"]);
  const catalog = new Remembered<AgentModel[]>(5 * 60_000);
  const box = options.box === undefined ? boxForPlatform() : (options.box ?? undefined);
  return {
    id: "opencode",
    label: "OpenCode",
    mark: marks.opencode,
    signIn: `${name} auth login`,
    // Its sign-ins that finish in the browser with nothing typed back, one per account it can use (`auth login`, 2.4.1).
    signInChoices: openCodeSignIns(where),
    // From its own install page.
    install: { command: "curl -fsSL https://opencode.ai/v2/install | bash", url: "https://opencode.ai/docs" },
    filesOnly: { note: OPENCODE_FILES },
    // Its shell, files and web where this computer has a sandbox to hold all of OpenCode in (a Mac): it has none of its own.
    ...(box ? { ownLock: { note: OPENCODE_OWN, box: true } } : {}),
    // Where there is no box, everything only when the person turns it on, with nothing holding it.
    open: { note: OPENCODE_OPEN },
    images: true,
    sessions: true,
    // None by default: a variant only when one is picked, as not every model has one.
    efforts: OPENCODE_EFFORTS,
    async info(): Promise<AgentInfo> {
      const bin = where();
      const version = await firstLine(bin, ["--version"]);
      if (version.missing || !version.text) return { installed: false };
      const models = await catalog.get(() => openCodeModels(bin));
      // Its free models answer without an account, so it is never called signed out; which accounts it has connected is
      // asked apart, by name only (`connectedAccounts`).
      return { installed: true, version: version.text.replace(/^opencode\s+v?/i, ""), note: OPENCODE_NOTE, ...(models.length ? { models } : {}) };
    },
    connectedAccounts: () => openCodeConnected(where()),
    run(spec: TurnSpec): RunningTurn {
      return runOpenCode(where(), spec, box ? { box } : {});
    },
  };
}

/** Each of its sign-ins: the way's id, its name on screen, and the integration and method `auth login` takes. */
const OPENCODE_WAYS: readonly { id: string; label: string; integration: string; method: string; more?: string[] }[] = [
  { id: "opencode", label: "OpenCode account (Zen and Go)", integration: "opencode", method: "device" },
  { id: "chatgpt", label: "ChatGPT", integration: "openai", method: "chatgpt-browser" },
  { id: "github-copilot", label: "GitHub Copilot", integration: "github-copilot", method: "device", more: ["--answer", "deploymentType=github.com"] },
];

/**
 * OpenCode's own sign-ins, as `opencode auth login <integration> --method <id>` takes them (2.4.1: its integrations and
 * their methods, read in the program). Without a terminal each prints its page's address (and, for a device sign-in,
 * the code to enter on that page) and waits until the person has finished there; it opens no browser itself then, so
 * the launcher does (`printsOnly`). Its method that wants a code pasted back, and its API key method, need a terminal
 * and are not here. GitHub Copilot's asks which GitHub first, answered here as github.com; GitHub Enterprise stays in
 * the terminal. `--standalone` leaves no background server of its own running after.
 */
export function openCodeSignIns(where: () => string): SignInChoice[] {
  return OPENCODE_WAYS.map(({ id, label, integration, method, more = [] }) => ({
    id,
    label,
    command: () => ({ bin: where(), args: ["auth", "login", integration, "--method", method, ...more, "--standalone"], printsOnly: true }),
  }));
}

/** How long `auth list` may take before its answer is called unknown. */
const CONNECTED_MS = 15_000;

/**
 * Which accounts OpenCode has connected for each of its sign-ins, from its own list (`opencode auth list --format json
 * --standalone`, 2.4.1). Only each integration's id and each connection's label (and `active`, should it ever say so)
 * are read: never a connection's id, nor anything it signs in with (`auth export` is never run). Undefined when the
 * list can't be had or has a shape not expected.
 */
export async function openCodeConnected(bin: string): Promise<ConnectedWay[] | undefined> {
  try {
    const { lines, code, missing } = await allLines(bin, ["auth", "list", "--format", "json", "--standalone"], {
      timeoutMs: CONNECTED_MS,
      env: agentEnv(process.env, { OPENCODE_DISABLE_AUTOUPDATE: "1", OPENCODE_DISABLE_PROJECT_CONFIG: "1", OPENCODE_DISABLE_CLAUDE_CODE: "1" }),
      cwd: tmpdir(),
    });
    if (missing || code !== 0) return undefined;
    return readOpenCodeConnected(lines.join("\n"));
  } catch {
    return undefined;
  }
}

/** What `auth list --format json` printed, as each sign-in's accounts by label only; undefined for a shape not expected. */
export function readOpenCodeConnected(text: string): ConnectedWay[] | undefined {
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!Array.isArray(list)) return undefined;
  const byIntegration = new Map<string, ConnectedAccount[]>();
  for (const item of list as unknown[]) {
    if (typeof item !== "object" || item === null) return undefined;
    const { id, connections } = item as { id?: unknown; connections?: unknown };
    if (typeof id !== "string" || !Array.isArray(connections)) return undefined;
    const accounts: ConnectedAccount[] = [];
    for (const c of connections as unknown[]) {
      if (typeof c !== "object" || c === null) return undefined;
      const { label, active } = c as { label?: unknown; active?: unknown };
      accounts.push({ ...(typeof label === "string" && label.trim() ? { label: label.trim() } : {}), ...(typeof active === "boolean" ? { active } : {}) });
    }
    byIntegration.set(id, [...(byIntegration.get(id) ?? []), ...accounts]);
  }
  return OPENCODE_WAYS.map((w) => ({ way: w.id, accounts: byIntegration.get(w.integration) ?? [] }));
}

/** What a caller adds to a turn of OpenCode: settings of its own for this run, and more of the environment. */
export interface OpenCodeExtra {
  /** Merged over the turn's settings at the top level (e.g. `enabled_providers`). */
  config?: Record<string, unknown>;
  /** Added to the turn's environment (e.g. where OpenCode keeps its own files, a provider's key). */
  env?: NodeJS.ProcessEnv;
  /** The model as OpenCode names it, when the caller's pick names it another way. */
  model?: string;
  /** Words never to keep in what the turn reports (a key, should the program ever print it). */
  hide?: string[];
  /** The turn's words to the person leave OpenCode's name out (a turn on a pasted key, where it is not named on screen). */
  unnamed?: boolean;
  /** The sandbox a full folder is held by (`TurnSpec.workspace.own`); without one such a turn is not started. */
  box?: Box;
  /** More for the sandbox to open read only: where the program itself is installed, when that is not on the PATH. */
  reads?: string[];
}

/** How long OpenCode's server may take to say it listens. */
export const SERVER_START_MS = 30_000;

/** One turn of OpenCode's `run`, boxed in as this file says, ended by its JSON events. */
export function runOpenCode(bin: string, spec: TurnSpec, extra: OpenCodeExtra = {}): RunningTurn {
  const out = spec.workspace?.access === "files" ? linksOut(spec.cwd) : [];
  if (out.length) return { done: Promise.resolve({ ok: false, problem: "error", detail: `the folder holds links that lead out of it: ${out.slice(0, 3).join(", ")}` }), kill: () => undefined };
  // Open Sourcebook's prompt goes in as a file, in a folder of the turn's own: added to OpenCode's own as an
  // instructions file, or as the agent's own prompt by a reference to the file. Never in the environment.
  const extraDir = mkdtempSync(join(tmpdir(), "opensourcebook-opencode-"));
  const promptFile = join(extraDir, "opensourcebook.md");
  const named = extra.model ?? (spec.model ? modelName(spec.model) : undefined);
  const turn = { ...spec, ...(named ? { model: named } : {}) };
  // An effort is a variant of a model, so it needs one named.
  if (spec.effort && !named) {
    rmSync(extraDir, { recursive: true, force: true });
    const said = extra.unnamed ? `The "${spec.effort}" effort needs a model picked: pick one of your key's models, or no effort.` : `OpenCode takes the "${spec.effort}" effort only with a model picked: pick one of its models, or no effort.`;
    return { done: Promise.resolve({ ok: false, problem: "error", said, detail: said }), kill: () => undefined };
  }
  const locked = spec.workspace?.access === "full";
  if (locked && !(spec.workspace!.own && extra.box)) {
    rmSync(extraDir, { recursive: true, force: true });
    return { done: Promise.resolve({ ok: false, problem: "error", detail: "a folder with its shell on needs this computer's sandbox around OpenCode, and there is none" }), kill: () => undefined };
  }
  let spawned: { exited: ReturnType<typeof run>["exited"]; kill(): void };
  const seen: OpenCodeFacts = {};
  const onLine = (line: string) => readOpenCodeLine(line, seen, { ...(spec.onOwnTool ? { onOwnTool: spec.onOwnTool } : {}), server: spec.mcp.name, ...(extra.unnamed ? { unnamed: true } : {}) });
  try {
    writeFileSync(promptFile, spec.systemPrompt, { mode: 0o600 });
    if (locked) spawned = runLocked(bin, turn, extra.box!, realpathSync(extraDir), promptFile, extra, onLine);
    else {
      const child = run(bin, openCodeArgs(turn), { cwd: spec.cwd, stdin: spec.prompt, env: openCodeEnv(spec, process.env, promptFile, extra), onLine });
      spawned = { exited: child.exited, kill: () => stop(child.child) };
    }
  } catch (error) {
    rmSync(extraDir, { recursive: true, force: true });
    throw error;
  }
  const hide = (text: string) => (extra.hide ?? []).filter((word) => word.length >= 4).reduce((t, word) => t.split(word).join("[hidden]"), text);
  let killed = false;
  const done = spawned.exited.then(({ code, stderr, missing }): TurnEnd => {
    rmSync(extraDir, { recursive: true, force: true });
    if (missing) return { ok: false, problem: "agentMissing", detail: `${bin} was not found` };
    const facts = {
      ...(named ? { model: named } : {}),
      ...(spec.session && seen.sessionId ? { sessionId: seen.sessionId } : {}),
      ...(seen.tokensIn !== undefined ? { tokensIn: seen.tokensIn } : {}),
      ...(seen.inputTokens !== undefined ? { inputTokens: seen.inputTokens } : {}),
      ...(seen.tokensOut !== undefined ? { tokensOut: seen.tokensOut } : {}),
      ...(seen.cacheReadTokens !== undefined ? { cacheReadTokens: seen.cacheReadTokens } : {}),
      ...(seen.cacheWriteTokens !== undefined ? { cacheWriteTokens: seen.cacheWriteTokens } : {}),
      ...(seen.costUsd !== undefined ? { costUsd: seen.costUsd } : {}),
    };
    if (killed) return { ok: false, problem: "stopped", ...facts };
    // It exits 0 even when the model refused the turn, so the turn is judged by its events.
    if (code === 0 && seen.steps && !seen.error) return { ok: true, ...(seen.text ? { text: seen.text } : {}), ...facts };
    const said = `${seen.error ?? ""}\n${stderr}`;
    const problem = seen.errorProblem ?? classifyOpenCode(said);
    const limit = problem === "agentLimit" ? heardLimit(said) : undefined;
    return { ok: false, problem, ...facts, ...(limit ? { limit } : {}), ...saidOf(seen.errorMessage === undefined ? undefined : hide(seen.errorMessage)), detail: hide(`exit ${code}; ${said.trim().slice(0, 300)}`) };
  });
  return {
    done,
    kill() {
      killed = true;
      spawned.kill();
    },
  };
}

/** A port on this computer's own address that nothing listens on right now. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("no free port"))));
    });
  });
}

/**
 * One turn inside the sandbox: OpenCode's server on a free port with a password of the turn's own, then the turn
 * against it, both in the box with that one port open. The server is stopped when the turn ends.
 */
function runLocked(bin: string, spec: TurnSpec, box: Box, tmp: string, promptFile: string, extra: OpenCodeExtra, onLine: (line: string) => void): { exited: ReturnType<typeof run>["exited"]; kill(): void } {
  const password = randomBytes(32).toString("hex");
  // zsh keeps a here-document in a file named by TMPPREFIX (in /tmp unless told), not by TMPDIR.
  const env = { ...openCodeEnv(spec, process.env, promptFile, extra, tmp), ...tempEnv(tmp), TMPPREFIX: join(tmp, "zsh") };
  const children: Array<ReturnType<typeof run>["child"]> = [];
  let killed = false;
  const exited = (async () => {
    const port = await freePort();
    // Its own folders are there before the box, which lets it write in them but not make the folders above them.
    const own = openCodePaths({ ...process.env, ...extra.env });
    for (const folder of [own.data, own.cache, own.state]) mkdirSync(folder, { recursive: true });
    const wrap = (args: string[]) => lockedCommand(box, bin, args, openCodeBoxSpec(bin, spec, tmp, { ...process.env, ...extra.env }, homedir(), extra.reads), port);
    let listening: () => void = () => undefined;
    const up = new Promise<void>((resolve) => (listening = resolve));
    const serve = wrap(["serve", "--hostname", "127.0.0.1", "--port", String(port)]);
    const server = run(serve.bin, serve.args, { cwd: spec.cwd, env: { ...env, OPENCODE_SERVER_PASSWORD: password }, onLine: (line) => /listening/i.test(line) && listening() });
    children.push(server.child);
    let timer: NodeJS.Timeout | undefined;
    const started = await Promise.race([up.then(() => "up" as const), server.exited, new Promise<"late">((resolve) => (timer = setTimeout(() => resolve("late"), SERVER_START_MS)))]);
    clearTimeout(timer);
    if (started !== "up" || killed) {
      stop(server.child);
      const ended = started === "late" || started === "up" ? { code: null, stderr: "", missing: false } : started;
      return { ...ended, code: ended.code ?? 1, stderr: `OpenCode's server did not start in its sandbox. ${ended.stderr}`.trim() };
    }
    const client = wrap(openCodeArgs(spec, `http://127.0.0.1:${port}`));
    const turn = run(client.bin, client.args, { cwd: spec.cwd, stdin: spec.prompt, env: { ...env, OPENCODE_PASSWORD: password }, onLine });
    children.push(turn.child);
    if (killed) stop(turn.child);
    const end = await turn.exited;
    stop(server.child);
    return end;
  })().catch((error: unknown) => ({ code: 1, stderr: error instanceof Error ? error.message : String(error), missing: false }));
  return {
    exited,
    kill() {
      killed = true;
      for (const child of children) stop(child);
    },
  };
}

/** Where OpenCode keeps its own files, as it finds them itself: its settings, data (sign-ins, sessions, long tool answers), cache and state. */
export function openCodePaths(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): { config: string; data: string; cache: string; state: string; toolOutput: string } {
  const data = join(env.XDG_DATA_HOME || join(home, ".local", "share"), "opencode");
  return {
    config: join(env.XDG_CONFIG_HOME || join(home, ".config"), "opencode"),
    data,
    cache: join(env.XDG_CACHE_HOME || join(home, ".cache"), "opencode"),
    state: join(env.XDG_STATE_HOME || join(home, ".local", "state"), "opencode"),
    toolOutput: join(data, "tool-output"),
  };
}

/**
 * The sandbox around a turn with a full folder: it writes in the folder, its own temporary folder (`tmp`) and
 * OpenCode's own data, cache and state; it reads its settings, the programs on the PATH, what the caller named beside
 * the folder and the pictures sent with the turn. Nothing else of the person's, and never the keychains.
 */
export function openCodeBoxSpec(bin: string, spec: TurnSpec, tmp: string, env: NodeJS.ProcessEnv = process.env, home: string = homedir(), reads: string[] = []): BoxSpec {
  const own = openCodePaths(env, home);
  return {
    workspace: spec.cwd,
    home,
    read: [...toolkitReads, ...toolReads(env.PATH, home), ...programReads(bin, env.PATH, home), own.config, ...readsOf(spec.workspace?.reach), ...(spec.images ?? []).map((image) => image.path), ...reads],
    write: [own.data, own.cache, own.state],
    connectorPort: spec.workspace!.connectorPort,
    tmp,
  };
}

/** `bin args` inside the box, with one more port on this computer's own address open: OpenCode's own server for the turn. */
export function lockedCommand(box: Box, bin: string, args: string[], spec: BoxSpec, port: number): { bin: string; args: string[] } {
  const command = box.wrap(bin, args, spec);
  return { bin: command.bin, args: command.args.map((arg, index) => (index === 1 && command.args[0] === "-p" ? `${arg}\n; OpenCode's own server for this turn.\n(allow network-outbound (remote ip "localhost:${port}"))` : arg)) };
}

/**
 * The command line for one turn. The prompt goes on stdin; the settings go in through the environment (`openCodeEnv`).
 * The effort goes on the model as its variant (`provider/model#variant`). With `server`, the turn runs against that
 * server of the adapter's own; without, against a private one OpenCode starts itself.
 */
export function openCodeArgs(spec: TurnSpec, server?: string): string[] {
  const model = spec.model ? `${modelName(spec.model)}${spec.effort ? `#${spec.effort}` : ""}` : undefined;
  return ["run", ...(server ? ["--server", server] : ["--standalone"]), "--format", "json", "--agent", AGENT, "--archived", ...(spec.session?.resume ? ["--session", spec.session.resume] : []), ...(spec.images ?? []).flatMap((image) => ["--file", image.path]), ...(model ? ["-m", model] : [])];
}

/**
 * OpenCode reads a `{file:PATH}` in its settings as that file's text, as it is. A path with forward slashes does for
 * Windows too, and the file's own text is never read for another reference.
 */
export const fileReference = (path: string) => `{file:${path.replace(/\\/g, "/")}}`;

/**
 * OpenCode's settings for one turn, as `OPENCODE_CONFIG_CONTENT` takes them. Open Sourcebook's prompt is in `promptFile`:
 * added to OpenCode's own as an instructions file when the caller keeps the agent's own, else the agent's own prompt.
 */
export function openCodeConfig(spec: TurnSpec, promptFile: string, env: NodeJS.ProcessEnv = process.env, tmp?: string): Record<string, unknown> {
  const server = spec.mcp.name;
  const access = spec.workspace?.access;
  const { toolOutput } = openCodePaths(env);
  const reach = spec.workspace?.reach;
  // Its rules open folders, never a single file: a file named beside the folder opens the folder that holds it to
  // these rules, and the sandbox, which opens that one file alone, holds the rest of it shut.
  const beside = [...new Set([...(reach?.folders ?? []), ...(reach?.files ?? []).map((file) => dirname(file))])];
  const allow = (path: string) => ({ action: "external_directory", resource: path, effect: "allow" });
  const under = (path: string) => [allow(path), allow(`${path}/*`)];
  return {
    share: "disabled",
    snapshots: false,
    // Its web search only in a full or open folder.
    ...(access === "full" || access === "open" ? {} : { websearch: false }),
    ...(spec.keepAgentPrompt ? { instructions: [promptFile] } : {}),
    mcp: {
      servers: {
        // Its tools straight on the model's list (`codemode: false`); Open Sourcebook's tools can take minutes (a render).
        [server]: { type: "remote", url: spec.mcp.url, headers: spec.mcp.headers, oauth: false, codemode: false, timeout: { execution: 900_000 } },
      },
    },
    agents: {
      // No extra model call to name the session.
      title: { disabled: true },
      [AGENT]: {
        mode: "primary",
        ...(spec.keepAgentPrompt ? {} : { system: fileReference(promptFile) }),
        permissions: [
          { action: "*", resource: "*", effect: "deny" },
          { action: `${server}_*`, resource: "*", effect: "allow" },
          // A folder: its file tools (and its shell and the web in a full one, inside the sandbox), and no path outside
          // the folder but where it keeps long tool answers, and in a full one its temporary folder and what the caller
          // named beside the folder; none of those to edit except the temporary folder (the last rule that matches wins).
          // Open (the person's switch): its shell, files and web anywhere, nothing holding them.
          ...(access === "open"
            ? [...FULL_ACTIONS.map((action) => ({ action, resource: "*", effect: "allow" })), { action: "external_directory", resource: "*", effect: "allow" }]
            : access
            ? [
                ...(access === "full" ? FULL_ACTIONS : FILE_ACTIONS).map((action) => ({ action, resource: "*", effect: "allow" })),
                { action: "external_directory", resource: "*", effect: "deny" },
                ...under(spec.cwd),
                ...under(toolOutput),
                ...(access === "full" ? [...(tmp ? under(tmp) : []), ...beside.flatMap(under)] : []),
                ...[toolOutput, ...(access === "full" ? beside : [])].map((folder) => ({ action: "edit", resource: `${folder}/*`, effect: "deny" })),
                // The folder itself may sit inside one of those.
                { action: "edit", resource: `${spec.cwd}/*`, effect: "allow" },
              ]
            : []),
        ],
      },
    },
  };
}

/** The environment of a turn: the connector's own less Open Sourcebook's settings, and OpenCode's settings for the turn. */
export function openCodeEnv(spec: TurnSpec, env: NodeJS.ProcessEnv, promptFile: string, extra: OpenCodeExtra = {}, tmp?: string): NodeJS.ProcessEnv {
  return agentEnv(env, {
    ...extra.env,
    OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...openCodeConfig(spec, promptFile, { ...env, ...extra.env }, tmp), ...extra.config }),
    OPENCODE_DISABLE_PROJECT_CONFIG: "1",
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
    // OpenCode goes to the folder this names before anything else, so it names the turn's own, not the connector's.
    PWD: spec.cwd,
  });
}

interface OpenCodeFacts {
  /** Its own id for the session, which every event carries. */
  sessionId?: string;
  steps?: number;
  text?: string;
  error?: string;
  errorProblem?: Problem;
  /** The error's own message, for the person (`TurnEnd.said`). */
  errorMessage?: string;
  tokensIn?: number;
  inputTokens?: number;
  tokensOut?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd?: number;
}

/** One line of `opencode run --format json`. Lines that are not JSON are ignored. */
export function readOpenCodeLine(line: string, seen: OpenCodeFacts, hear: { onOwnTool?: (what: string) => void; server?: string; unnamed?: boolean } = {}): void {
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  const part = (event.part ?? {}) as Record<string, unknown>;
  if (typeof event.sessionID === "string" && event.sessionID) seen.sessionId = event.sessionID;
  if (event.type === "text" && typeof part.text === "string" && part.text.trim()) seen.text = part.text;
  // A tool of its own (Open Sourcebook's are named after its server): its name and what it touched.
  if (event.type === "tool_use" && hear.onOwnTool && typeof part.tool === "string" && !part.tool.startsWith(`${hear.server ?? MCP_SERVER}_`)) {
    const state = (part.state ?? {}) as { input?: unknown };
    hear.onOwnTool(ownToolLine(part.tool, (typeof state.input === "object" && state.input !== null ? state.input : {}) as Record<string, unknown>));
  }
  if (event.type === "step_finish") {
    seen.steps = (seen.steps ?? 0) + 1;
    const tokens = typeof part.tokens === "object" && part.tokens !== null ? (part.tokens as Record<string, unknown>) : undefined;
    if (tokens) {
      const cache = typeof tokens.cache === "object" && tokens.cache !== null ? (tokens.cache as Record<string, unknown>) : undefined;
      const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
      const input = num(tokens.input);
      const read = num(cache?.read);
      const write = num(cache?.write);
      const output = num(tokens.output);
      const reasoning = num(tokens.reasoning);
      if (input !== undefined) seen.inputTokens = (seen.inputTokens ?? 0) + input;
      if (read !== undefined) seen.cacheReadTokens = (seen.cacheReadTokens ?? 0) + read;
      if (write !== undefined) seen.cacheWriteTokens = (seen.cacheWriteTokens ?? 0) + write;
      if (input !== undefined || read !== undefined || write !== undefined) {
        seen.tokensIn = (seen.tokensIn ?? 0) + (input ?? 0) + (read ?? 0) + (write ?? 0);
      }
      if (output !== undefined || reasoning !== undefined) {
        seen.tokensOut = (seen.tokensOut ?? 0) + (output ?? 0) + (reasoning ?? 0);
      }
    }
    if (typeof part.cost === "number" && Number.isFinite(part.cost)) {
      seen.costUsd = Math.round(((seen.costUsd ?? 0) + part.cost) * 1e9) / 1e9;
    }
  }
  if (event.type === "error") {
    const error = (event.error ?? {}) as Record<string, unknown>;
    const kind = typeof error.type === "string" ? error.type : "";
    seen.error = `${kind}: ${typeof error.message === "string" ? error.message : "error"}`;
    if (typeof error.message === "string" && error.message.trim()) seen.errorMessage = variantUnavailable(error.message, hear.unnamed) ?? error.message;
    const status = typeof error.status === "number" ? error.status : undefined;
    if (status === 429 || /limit/i.test(kind)) seen.errorProblem = "agentLimit";
    else if (status === 401 || status === 403 || /auth/i.test(kind)) seen.errorProblem = "agentSignedOut";
  }
}

/**
 * OpenCode's words when the model has no such variant (`Variant unavailable for provider/model: variant`), said
 * plainly with the effort and the model; undefined for any other message.
 */
export function variantUnavailable(message: string, unnamed = false): string | undefined {
  const found = /Variant unavailable for ([^\s/]+)\/(\S+): (\S+)/.exec(message);
  if (!found) return undefined;
  const [, provider, model, variant] = found;
  return `${unnamed ? "The" : "OpenCode's"} model ${model} (${provider}) has no "${variant}" effort. Pick another effort for it, or no effort.`;
}

export function classifyOpenCode(said: string): Problem {
  if (/usage limit|rate limit|free-limit|quota|429/i.test(said)) return "agentLimit";
  if (/401|unauthori[sz]ed|invalid api key|not authenticated|no provider|connect a provider/i.test(said)) return "agentSignedOut";
  return "error";
}

/** The models OpenCode offers on this computer (`opencode models`, one `provider/model` a line), or none when it can't say. */
export async function openCodeModels(bin: string): Promise<AgentModel[]> {
  const { lines, code } = await openCodeModelLines(bin);
  return code === 0 ? readOpenCodeModels(lines) : [];
}

/** What `opencode models` prints, one `provider/model` a line, with `env` added to its environment. */
export function openCodeModelLines(bin: string, env: NodeJS.ProcessEnv = {}): Promise<{ lines: string[]; code: number | null }> {
  return allLines(bin, ["models", "--standalone"], { timeoutMs: 30_000, env: agentEnv(process.env, { ...env, OPENCODE_DISABLE_AUTOUPDATE: "1", OPENCODE_DISABLE_PROJECT_CONFIG: "1", OPENCODE_DISABLE_CLAUDE_CODE: "1" }), cwd: tmpdir() });
}

/**
 * OpenCode names a model `provider/model`; a pick names it with letters, digits, `.`, `_` and `-` only, so the slash
 * goes as `__` (`opencode/big-pickle` is `opencode__big-pickle`). A name that can't be said that way is left out.
 */
export const modelId = (name: string) => name.replace("/", "__");
export const modelName = (id: string) => (id.includes("/") ? id : id.replace("__", "/"));

export function readOpenCodeModels(lines: string[]): AgentModel[] {
  return lines
    .filter((line) => /^[^\s/#]+\/[^\s#]+$/.test(line))
    .map((name) => ({ id: modelId(name), label: name.slice(name.indexOf("/") + 1) }))
    .filter((model) => /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(model.id));
}
