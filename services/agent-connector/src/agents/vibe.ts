/**
 * Mistral Vibe (`vibe`), Mistral's coding CLI, run headless (`-p --output streaming`, the prompt on stdin) for one turn
 * of Open Sourcebook's chat or a piece of work: the unmodified program, signed in by the person the normal way
 * (`vibe --setup`: their Mistral account in the browser, or a Mistral API key). Open Sourcebook only launches it and never
 * reads, holds or passes on what it signs in with.
 *
 * Boxed in, as tried with Vibe 3.2.1 against a stand-in model. Every setting of the turn goes in through its own
 * `VIBE_*` variables, which outrank the person's `~/.vibe/config.toml` and a folder's, and nothing is written to theirs:
 * - its own tools refused (`tools.<name>.permission = "never"` for each: shell, files, web, sub-agents, skills, its
 *   to-do list and questions). Its harness still lists some of them to the model, but a call to one is refused before
 *   it runs, from its TypeScript runner too;
 * - Open Sourcebook's MCP server added for the run, only its tools allowed (`--enabled-tools opensourcebook_*`) and each of
 *   them approved by name (`opensourcebook_<tool>`, from the server's own list, asked before the run starts). Its harness
 *   reaches MCP tools only from its TypeScript runner (`run_typescript`, found with `search_tool_functions`), so those
 *   two are approved too: the runner has no network, files or processes of its own (no `fetch`, `Deno`, `process` or
 *   `require`), only the tools, each call checked as above. Anything else would ask, and a headless run can't;
 * - no other MCP server, connector, skill, sub-agent, background process or project context of the folder, Open
 *   Sourcebook's system prompt in place of its own instructions (`--system-prompt-file`), the folder trusted for this
 *   run only (`--trust`), no update check, no telemetry and no session log in the person's `~/.vibe`.
 *
 * In a folder of its own (a turn that asks for a workspace), on the person's own sign-in: its file tools and the web.
 * Vibe has no sandbox. What holds a turn is its path rule (`outside_workdir = "deny"`), which refuses a file tool's
 * call to any path outside the folder by the path's real place (a `..` and a link that leads out are refused too).
 * That rule holds its file tools and nothing else: with its shell on, a command that names no path the rule can read
 * (`python3 -c "open(...)"`) wrote outside the folder and read a file in the home folder. Nothing in Vibe confines its
 * shell, so its shell stays refused, and so does everything that starts a process. What is on in the folder:
 * - `read_file`, `write_file` and `edit`, approved, held to the folder by the path rule;
 * - `web_fetch` and `web_search`, approved. They come with its Mistral connectors, which are turned on for this; only
 *   the tools named in `--enabled-tools` are active in a headless run, so the person's other connectors stay off (as
 *   its help says; not seen in a real turn, as it was not signed in here);
 * - what the caller named beside the folder (`TurnSpec.workspace.reach`: the sources, what was read from them, the
 *   note, and the real files the links lead to) opened to `read_file` alone, by its allowlist. A `*` there matches one
 *   level, so a folder is opened level by level, `READ_DEPTH` deep; deeper is refused. Writes there are refused.
 * In every turn, with a folder or not, the answers of a tool that are too long for its context (over 16,000
 * characters) it saves to a file under its temporary folder and tells the model the path. So the turn gets a temporary
 * folder of its own (`TMPDIR`) and `read_file` is opened to exactly those files. The saved file is one line of JSON and
 * `read_file` gives about 62,000 bytes of a line with no way to the rest, so an answer up to about that long is read
 * whole and a longer one only as far as that (the skills are files in a turn's folder, read page by page).
 * `read_file` hands a picture file to the model as a picture, and so does a picture in a tool's answer, when its
 * provider takes pictures in tool answers (seen with a stand-in provider set to; not seen on Mistral's own).
 * All of this was tried with Vibe 3.2.1 against a stand-in model, not in a turn on a real Mistral model.
 *
 * Open, when the person turned on its switch (nothing can hold Vibe, so the switch is its only way to its shell): the
 * same folder, settings and instructions, with its shell, its file tools and its web on and every call approved
 * (`--approval-policy auto-approve`). Nothing holds it to the folder then: its commands run anywhere as the person. Its
 * path rule asks instead of refusing (`outside_workdir = "ask"`), which the policy approves, so it can open the sources
 * beside the folder too. Sub-agents, its own skills and questions stay off, as in every turn.
 *
 * What the run ended with (its outcome, error, token use and cost) it writes to a folder of the turn's own
 * (`--output-dir`, `export.json`). A prompt that starts with `/` would be read as one of its commands, so such a prompt
 * is sent with a space before it. Whether it is signed in it says itself, through its own Agent Client Protocol program
 * (`vibeSignedIn`). Its events give each tool call once it is made, so there are no drafts.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import type { Reach } from "../box.ts";
import { heardLimit } from "./limit.ts";
import { programOf } from "./locate.ts";
import { marks } from "./marks.ts";
import { agentEnv, firstLine, run, saidOf, slashSafe, stop } from "./process.ts";
import type { AgentAdapter, AgentInfo, Problem, RunningTurn, TurnEnd, TurnSpec } from "./types.ts";

export interface VibeOptions {
  bin?: string;
  /** How long its own word on its sign-in may take; only changed by tests. */
  statusMs?: number;
}

export const VIBE_FILES = "Works in each piece of work's own folder with its file tools (read, write, edit) and web search and fetch, on your own Mistral sign-in, held to that folder by Vibe's own path rule; no shell, as Vibe has nothing to hold one.";

/** Its file tools, on in a folder of its own. */
export const VIBE_FILE_TOOLS = ["read_file", "write_file", "edit"];

/** Its shell and the tools that go with it, on only in an open folder (the person's switch). */
export const VIBE_SHELL_TOOLS = ["bash", "powershell", "git_bash", "grep", "todo"];

export const VIBE_OPEN = "Works in each piece of work's own folder with its own shell, files and web, on your own Mistral sign-in, with nothing holding it to that folder: you turned this on.";

/** Its web tools, on in a folder of its own. */
export const VIBE_WEB_TOOLS = ["web_fetch", "web_search"];

/** How many levels below a folder named beside the turn's own are opened to read (its allowlist's `*` is one level). */
export const READ_DEPTH = 6;

export const VIBE_NOTE = "Answers with the Mistral account or Mistral API key Vibe is signed in with on this computer.";

/** Its own tools, as Vibe 3.2 names them (the tools of its config), each refused in a turn. */
export const VIBE_OWN_TOOLS = [
  "ask_user_question", "bash", "bash_log_file", "bash_output", "bash_sessions", "bash_stdin", "edit", "git_bash", "git_bash_log_file",
  "git_bash_output", "git_bash_sessions", "git_bash_stdin", "grep", "powershell", "powershell_log_file", "powershell_output",
  "powershell_sessions", "powershell_stdin", "read_file", "skill", "task", "todo", "web_fetch", "web_search", "write_file",
];

/** Its harness's way to MCP tools: its TypeScript runner and its tool search, approved so Open Sourcebook's tools can be called. */
export const VIBE_RUNNER_TOOLS = ["run_typescript", "search_tool_functions"];

/** Its Agent Client Protocol program: beside `vibe` where that was found, else looked for by its own name. */
export function acpProgram(vibe: string): string {
  return vibe.includes("/") || vibe.includes("\\") ? join(dirname(vibe), `vibe-acp${extname(vibe)}`) : programOf("vibe-acp");
}

/** How long its own word on its sign-in may take: its program starts in a few seconds. */
const VIBE_STATUS_MS = 15_000;

/**
 * Whether it is signed in, in its own words: its Agent Client Protocol program (`vibe-acp`, 3.2.1) is started, asked
 * `initialize` and then its own `_auth/status`, and stopped. Only `authenticated` is read from the answer: true when it
 * has what it signs in with (a key its browser sign-in or its setup saved, in its keyring or its `.env`, or one in its
 * environment), false when it has none. It looks for that itself, the way it does on every start, so nothing of it is
 * read here. Undefined when it could not say (not there, too slow, an answer of another shape); never a throw.
 */
export async function vibeSignedIn(acp: string, timeoutMs: number = VIBE_STATUS_MS): Promise<boolean | undefined> {
  let answer: boolean | undefined;
  const send = (child: ReturnType<typeof run>["child"], id: number, method: string, params: Record<string, unknown>) => child.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  const spawned = run(acp, [], {
    cwd: tmpdir(),
    keepStdin: true,
    env: agentEnv(),
    onLine: (line) => {
      let message: { id?: unknown; result?: unknown };
      try {
        message = JSON.parse(line) as { id?: unknown; result?: unknown };
      } catch {
        return;
      }
      if (message.id === 1) {
        if (message.result && typeof message.result === "object") send(spawned.child, 2, "_auth/status", {});
        else stop(spawned.child);
      } else if (message.id === 2) {
        const said = message.result && typeof message.result === "object" ? (message.result as { authenticated?: unknown }).authenticated : undefined;
        if (typeof said === "boolean") answer = said;
        stop(spawned.child);
      }
    },
  });
  send(spawned.child, 1, "initialize", { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "opensourcebook", version: "1" } });
  const timer = setTimeout(() => stop(spawned.child), timeoutMs);
  await spawned.exited;
  clearTimeout(timer);
  return answer;
}

export function vibeAdapter(options: VibeOptions = {}): AgentAdapter {
  const name = options.bin ?? "vibe";
  // Looked for again at each check and turn, also where it installs itself when that is not on the PATH (./locate.ts).
  const where = () => programOf(name);
  return {
    id: "vibe",
    label: "Mistral Vibe",
    mark: marks.mistral,
    maker: "mistral",
    // Its own setup asks how to sign in (the browser or an API key) in a terminal.
    signIn: `${name} --setup`,
    signInNeeded: true,
    // Its browser sign-in, through its own Agent Client Protocol program (`vibe-acp`, installed beside it; 3.2.1): it
    // opens the browser itself, answers once the person has signed in there, and keeps the key that makes itself. A
    // setup whose provider has no browser sign-in does not offer the method, and the terminal line stays.
    signInAcp: () => ({ bin: acpProgram(where()), args: [], methodId: "browser-auth" }),
    // From its own install page (its README): the install script, or uv on Windows.
    install: { command: "curl -LsSf https://mistral.ai/vibe/install.sh | bash", windowsCommand: "uv tool install --python 3.14 mistral-vibe", url: "https://github.com/mistralai/mistral-vibe#installation" },
    // Its two built-in models (`--model` takes the alias); with none named for work, its own default (Mistral Large 4).
    models: [
      { id: "mistral-medium-3.5", label: "Mistral Medium 3.5", tier: "balanced" },
      { id: "mistral-large-4-0", label: "Mistral Large 4", tier: "strong" },
    ],
    defaultModels: { chat: "mistral-medium-3.5" },
    // What `--thinking` takes (its help, 3.2.1); which a model offers depends on the model, so none is passed unless picked.
    efforts: [
      { id: "low", label: "Low", weight: "light" },
      { id: "medium", label: "Medium", weight: "medium" },
      { id: "high", label: "High", weight: "high" },
      { id: "xhigh", label: "Extra high", weight: "max" },
      { id: "max", label: "Max", weight: "max" },
    ],
    // Its own rule holds what is named beside the folder to reading, with or without the box.
    filesOnly: { note: VIBE_FILES, ownReads: true, web: true },
    // Nothing in Vibe holds its shell, so its shell is on only when the person says so, with nothing holding it.
    open: { note: VIBE_OPEN },
    async info(): Promise<AgentInfo> {
      const version = await firstLine(where(), ["--version"]);
      if (version.missing || !version.text) return { installed: false };
      const signedIn = await vibeSignedIn(acpProgram(where()), options.statusMs);
      return { installed: true, version: version.text.replace(/^vibe\s+v?/i, ""), ...(signedIn !== undefined ? { signedIn } : {}), note: VIBE_NOTE };
    },
    run(spec: TurnSpec): RunningTurn {
      const bin = where();
      let killed = false;
      let child: ReturnType<typeof run>["child"] | undefined;
      if (spec.workspace && spec.workspace.access === "full") return { done: Promise.resolve({ ok: false, problem: "error", detail: "it has nothing to hold its shell, so it works in a folder with its file tools and web, no shell, unless the person turned its switch on" }), kill: () => undefined };
      const done = (async (): Promise<TurnEnd> => {
        // Its approvals name each tool, so Open Sourcebook's are asked for first.
        const tools = await mcpToolNames(spec.mcp);
        if (killed) return { ok: false, problem: "stopped" };
        const own = mkdtempSync(join(tmpdir(), "opensourcebook-vibe-"));
        const files = { systemPrompt: join(own, "system.md"), out: join(own, "out") };
        writeFileSync(files.systemPrompt, spec.systemPrompt, { mode: 0o600 });
        mkdirSync(files.out, { mode: 0o700 });
        // Its long answers land in a temporary folder of the turn's own, which `read_file` may open.
        const held: VibeHeld = { tmp: join(own, "tmp"), files: !!spec.workspace, ...(spec.workspace?.access === "open" ? { open: true } : {}), ...(spec.workspace?.reach ? { reach: spec.workspace.reach } : {}) };
        mkdirSync(held.tmp, { mode: 0o700 });
        const seen: VibeFacts = {};
        const spawned = run(bin, vibeArgs(spec, files, held), { cwd: spec.cwd, stdin: slashSafe(spec.prompt), env: vibeEnv(spec, tools, process.env, held), onLine: (line) => readVibeLine(line, seen, spec.workspace ? spec.onOwnTool : undefined) });
        child = spawned.child;
        const { code, stderr, missing } = await spawned.exited;
        const end = readVibeExport(join(files.out, "export.json"));
        rmSync(own, { recursive: true, force: true });
        if (missing) return { ok: false, problem: "agentMissing", detail: `${bin} was not found` };
        const facts = {
          ...(spec.model ? { model: spec.model } : {}),
          ...(end.tokensIn !== undefined ? { tokensIn: end.tokensIn } : {}),
          ...(end.inputTokens !== undefined ? { inputTokens: end.inputTokens } : {}),
          ...(end.tokensOut !== undefined ? { tokensOut: end.tokensOut } : {}),
          ...(end.cacheReadTokens !== undefined ? { cacheReadTokens: end.cacheReadTokens } : {}),
          ...(end.costUsd !== undefined ? { costUsd: end.costUsd } : {}),
        };
        if (killed) return { ok: false, problem: "stopped", ...facts };
        if (code === 0 && (end.outcome === undefined || end.outcome === "finished") && !end.error) return { ok: true, ...(seen.text?.trim() ? { text: seen.text.trim() } : {}), ...facts };
        const words = `${end.error ?? ""}\n${stderr}`;
        const problem = classifyVibe(words);
        const limit = problem === "agentLimit" ? heardLimit(words) : undefined;
        return { ok: false, problem, ...facts, ...(limit ? { limit } : {}), ...saidOf(end.error ?? lastLine(stderr)), detail: `exit ${code}; ${end.outcome ?? "no export"}; ${words.trim().slice(0, 300)}` };
      })();
      return {
        done,
        kill() {
          killed = true;
          if (child) stop(child);
        },
      };
    },
  };
}

/** The names of the tools Open Sourcebook's MCP server offers this turn (its `tools/list`); none when it can't say. */
export async function mcpToolNames(mcp: TurnSpec["mcp"], fetchImpl: typeof fetch = fetch): Promise<string[]> {
  try {
    const response = await fetchImpl(mcp.url, {
      method: "POST",
      headers: { ...mcp.headers, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await response.json()) as { result?: { tools?: Array<{ name?: unknown }> } };
    return (body.result?.tools ?? []).flatMap((tool) => (typeof tool.name === "string" ? [tool.name] : []));
  } catch {
    return [];
  }
}

/** The command line for one turn. The prompt goes on stdin; the rest of its settings in its environment. */
export function vibeArgs(spec: Pick<TurnSpec, "mcp" | "model" | "effort">, files: { systemPrompt: string; out: string }, held?: VibeHeld): string[] {
  return [
    "-p",
    "--output",
    "streaming",
    "--trust",
    "--approval-policy",
    // Open (the person's switch): every call approved. Otherwise anything not approved by name is asked, and refused.
    held?.open ? "auto-approve" : "ask",
    "--system-prompt-file",
    files.systemPrompt,
    "--output-dir",
    files.out,
    "--enabled-tools",
    `${spec.mcp.name}_*`,
    ...(held ? (held.files ? [...VIBE_FILE_TOOLS, ...VIBE_WEB_TOOLS, ...(held.open ? VIBE_SHELL_TOOLS : [])] : ["read_file"]).flatMap((tool) => ["--enabled-tools", tool]) : []),
    ...(spec.model ? ["--model", spec.model] : []),
    ...(spec.effort ? ["--thinking", spec.effort] : []),
  ];
}

/**
 * Its settings for one turn, as its `VIBE_*` variables (each a key of its `config.toml`, JSON where it is a list or
 * table), with `tools` the names of Open Sourcebook's tools this turn.
 */
export function vibeSettings(spec: Pick<TurnSpec, "mcp">, tools: readonly string[], held?: VibeHeld): Record<string, string> {
  const server = {
    name: spec.mcp.name,
    transport: "streamable-http",
    url: spec.mcp.url,
    auth: { type: "static", headers: spec.mcp.headers },
    // Open Sourcebook's tools can take minutes (a render).
    tool_timeout_sec: 900,
  };
  const permissions = {
    ...Object.fromEntries(VIBE_OWN_TOOLS.map((tool) => [tool, { permission: "never" }])),
    // Held by its path rule (below): reading its own saved long answers in every turn, and its file tools in a folder.
    ...(held ? { read_file: { permission: "always", allowlist: vibeReads(held) } } : {}),
    ...(held?.files ? Object.fromEntries(["write_file", "edit", ...VIBE_WEB_TOOLS].map((tool) => [tool, { permission: "always" }])) : {}),
    // Open: its shell and file tools anywhere, nothing holding them.
    ...(held?.open ? Object.fromEntries(["read_file", ...VIBE_SHELL_TOOLS].map((tool) => [tool, { permission: "always" }])) : {}),
    ...Object.fromEntries(VIBE_RUNNER_TOOLS.map((tool) => [tool, { permission: "always" }])),
    ...Object.fromEntries(tools.map((tool) => [`${spec.mcp.name}_${tool}`, { permission: "always" }])),
  };
  return {
    VIBE_MCP_SERVERS: JSON.stringify([server]),
    VIBE_TOOLS: JSON.stringify(permissions),
    // A file tool's call to a path outside the folder is refused, not asked about; open, it is asked, and approved.
    VIBE_OUTSIDE_WORKDIR: held?.open ? "ask" : "deny",
    VIBE_ENABLED_SKILLS: "[]",
    // Its web tools come with its connectors; `--enabled-tools` keeps every other connector's tools off.
    VIBE_ENABLE_CONNECTORS: held?.files ? "true" : "false",
    VIBE_ENABLE_SUBAGENTS: "false",
    VIBE_ENABLE_BACKGROUND_PROCESSES: "false",
    VIBE_INCLUDE_PROJECT_CONTEXT: "false",
    VIBE_ENABLE_UPDATE_CHECKS: "false",
    VIBE_ENABLE_AUTO_UPDATE: "false",
    VIBE_ENABLE_TELEMETRY: "false",
    VIBE_SESSION_LOGGING: JSON.stringify({ enabled: false }),
  };
}

/** The environment of a turn: the connector's own less Open Sourcebook's settings and any `VIBE_*` of the person's, with the turn's. */
export function vibeEnv(spec: Pick<TurnSpec, "mcp">, tools: readonly string[], env: NodeJS.ProcessEnv = process.env, held?: VibeHeld): NodeJS.ProcessEnv {
  const base = agentEnv(env, { NO_COLOR: "1" });
  // Its settings by variable are the turn's alone; where it keeps its login (`VIBE_HOME`) stays the person's.
  for (const key of Object.keys(base)) if (/^VIBE_/i.test(key) && key.toUpperCase() !== "VIBE_HOME") delete base[key];
  return { ...base, ...vibeSettings(spec, tools, held), ...(held ? { TMPDIR: held.tmp } : {}) };
}

/** What a turn whose path rule was checked gets: a temporary folder of its own, and its file tools in a folder. */
export interface VibeHeld {
  /** The turn's own temporary folder, where Vibe saves a tool's long answer. */
  tmp: string;
  /** Its file tools on in the folder it runs in. */
  files: boolean;
  /** Its shell too, and nothing holding it to the folder: the person's switch. */
  open?: boolean;
  /** What it may read beside the folder. */
  reach?: Reach;
}

/** A path as a pattern of its allowlist that matches only itself. */
const literal = (path: string) => path.replace(/[[\]*?]/g, (c) => `[${c}]`);

/** A path as given and as it really is (a temporary folder is a link on macOS). */
function bothPaths(path: string): string[] {
  try {
    return [...new Set([path, realpathSync(path)])];
  } catch {
    return [path];
  }
}

/**
 * What `read_file` may open outside the folder, as its allowlist: the long answers Vibe saved in the turn's temporary
 * folder (`<tmp>/<its folder>/unified/<session>/tool-results/<file>`), and what the caller named beside the folder,
 * each file by itself and each folder level by level, `READ_DEPTH` deep. Never a write: only `read_file` has it.
 */
export function vibeReads(held: VibeHeld): string[] {
  const saved = bothPaths(held.tmp).map((tmp) => `${literal(tmp)}/*/unified/*/tool-results/*`);
  if (!held.files || !held.reach) return saved;
  const folders = held.reach.folders.flatMap((folder) => [literal(folder), ...Array.from({ length: READ_DEPTH }, (_, level) => `${literal(folder)}${"/*".repeat(level + 1)}`)]);
  return [...saved, ...folders, ...held.reach.files.map(literal)];
}

interface VibeFacts {
  /** The words it has said since its last tool call: its last words when the turn ends. */
  text?: string;
  /** The tool calls already told to the caller, by their entry's id. */
  told?: Set<string>;
}

/** One line of `vibe -p --output streaming`: one entry of its session a line (a `message`, or an `effect`: a tool call). */
export function readVibeLine(line: string, seen: VibeFacts, onOwnTool?: (what: string) => void): void {
  let entry: Record<string, unknown>;
  try {
    entry = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  if (entry.type === "effect") {
    seen.text = undefined;
    // One of its own file tools, told once it has ended (a call is listed again as it goes on).
    const detail = (entry.detail ?? {}) as { kind?: unknown; input?: { filePath?: unknown } };
    const status = (entry.state as { status?: unknown } | undefined)?.status;
    const path = detail.input?.filePath;
    const id = typeof entry.id === "string" ? entry.id : undefined;
    if (onOwnTool && typeof path === "string" && (status === "completed" || status === "failed") && !(id && seen.told?.has(id))) {
      const did = detail.kind === "file_read" ? "read" : detail.kind === "file_write" ? "wrote" : detail.kind === "file_edit" ? "changed" : undefined;
      if (did) {
        if (id) (seen.told ??= new Set()).add(id);
        onOwnTool(`${did} ${path.slice(0, 200)}${status === "failed" ? " (refused)" : ""}`);
      }
    }
  }
  if (entry.type === "message" && entry.role === "assistant") {
    const content = Array.isArray(entry.content) ? (entry.content as Array<Record<string, unknown>>) : [];
    const words = content.flatMap((part) => (part?.type === "text" && typeof part.text === "string" ? [part.text] : [])).join("");
    if (words) seen.text = words;
  }
}

/** What a run ended with, from the `export.json` it writes to `--output-dir`; empty when it wrote none. */
export function readVibeExport(path: string): { outcome?: string; error?: string; tokensIn?: number; inputTokens?: number; tokensOut?: number; cacheReadTokens?: number; costUsd?: number } {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
  const usage = (data.usage ?? {}) as Record<string, unknown>;
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
  const input = num(usage.input_tokens);
  const cached = num(usage.cached_input_tokens);
  const output = num(usage.output_tokens);
  const cost = num(data.cost_usd);
  const raw = data.error as unknown;
  const error = typeof raw === "string" ? raw : raw && typeof raw === "object" && typeof (raw as { message?: unknown }).message === "string" ? (raw as { message: string }).message : undefined;
  return {
    ...(typeof data.outcome === "string" ? { outcome: data.outcome } : {}),
    ...(error?.trim() ? { error } : {}),
    ...(input !== undefined ? { tokensIn: input, inputTokens: input - (cached ?? 0) } : {}),
    ...(output !== undefined ? { tokensOut: output } : {}),
    ...(cached !== undefined ? { cacheReadTokens: cached } : {}),
    ...(cost !== undefined ? { costUsd: cost } : {}),
  };
}

/** Why a turn failed, from its own words. */
export function classifyVibe(said: string): Problem {
  if (/rate limit|usage limit|quota|too many requests|capacity exceeded|\b429\b/i.test(said)) return "agentLimit";
  if (/missing mistral_api_key|api key|not (signed|logged) in|unauthori[sz]ed|sign in|\b401\b/i.test(said)) return "agentSignedOut";
  return "error";
}

function lastLine(text: string): string | undefined {
  return text.trim().split("\n").filter(Boolean).at(-1);
}

