/**
 * OpenCode (`opencode`), run headless (`opencode run --format json`) for one turn of Open Sourcebook's chat or a piece of work: the
 * unmodified program with the providers the person connected in it, or its own free models without an account. Open Sourcebook
 * only launches it and never reads, holds or passes on what it signs in with.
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
 * A turn that asks for a workspace gets its file tools only there (read, write, edit, search), on what OpenCode
 * signs in with: its rules allow those tools and refuse every path outside the folder (`external_directory`), and
 * every other tool of its own (its shell, the web, sub-agents) stays refused. OpenCode does not resolve links before
 * that check, so a turn whose folder holds a link leading out of it is refused at the start; with no shell it can't
 * make one itself. It has no box: its private server talks to itself over this computer's own address, which the
 * box shuts, so its own rules are the only wall. Its JSON output gives each tool call once it is made, not while it
 * is written, so there are no drafts; each call to a tool of its own in a folder goes to the log once it is made
 * (`tool_use`).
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
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linksOut } from "./folder.ts";
import { MCP_SERVER } from "../names.ts";
import { heardLimit } from "./limit.ts";
import { marks } from "./marks.ts";
import { agentEnv, allLines, firstLine, ownToolLine, Remembered, run, saidOf, stop } from "./process.ts";
import type { AgentAdapter, AgentEffort, AgentInfo, AgentModel, Problem, RunningTurn, TurnEnd, TurnSpec } from "./types.ts";

/** Kept here too for the tests that read it from OpenCode's adapter. */
export { linksOut };

export interface OpenCodeOptions {
  bin?: string;
}

/** Its own file tools in a files-only folder, as its rules name them. */
export const FILE_ACTIONS = ["read", "edit", "glob", "grep"];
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
  return {
    id: "opencode",
    label: "OpenCode",
    mark: marks.opencode,
    signIn: `${name} auth login`,
    // From its own install page.
    install: { command: "curl -fsSL https://opencode.ai/v2/install | bash", url: "https://opencode.ai/docs" },
    filesOnly: { note: OPENCODE_FILES },
    images: true,
    sessions: true,
    // None by default: a variant only when one is picked, as not every model has one.
    efforts: OPENCODE_EFFORTS,
    async info(): Promise<AgentInfo> {
      const bin = where();
      const version = await firstLine(bin, ["--version"]);
      if (version.missing || !version.text) return { installed: false };
      const models = await catalog.get(() => openCodeModels(bin));
      // Whether it is signed in to a provider is in its credential list, which Open Sourcebook does not read; its free models
      // answer without one, so it is not called signed out.
      return { installed: true, version: version.text.replace(/^opencode\s+v?/i, ""), note: OPENCODE_NOTE, ...(models.length ? { models } : {}) };
    },
    run(spec: TurnSpec): RunningTurn {
      return runOpenCode(where(), spec);
    },
  };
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
}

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
  let spawned: ReturnType<typeof run>;
  const seen: OpenCodeFacts = {};
  try {
    writeFileSync(promptFile, spec.systemPrompt, { mode: 0o600 });
    spawned = run(bin, openCodeArgs(turn), { cwd: spec.cwd, stdin: spec.prompt, env: openCodeEnv(spec, process.env, promptFile, extra), onLine: (line) => readOpenCodeLine(line, seen, { ...(spec.onOwnTool ? { onOwnTool: spec.onOwnTool } : {}), server: spec.mcp.name, ...(extra.unnamed ? { unnamed: true } : {}) }) });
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
      stop(spawned.child);
    },
  };
}

/**
 * The command line for one turn. The prompt goes on stdin; the settings go in through the environment (`openCodeEnv`).
 * The effort goes on the model as its variant (`provider/model#variant`).
 */
export function openCodeArgs(spec: TurnSpec): string[] {
  const model = spec.model ? `${modelName(spec.model)}${spec.effort ? `#${spec.effort}` : ""}` : undefined;
  return ["run", "--standalone", "--format", "json", "--agent", AGENT, "--archived", ...(spec.session?.resume ? ["--session", spec.session.resume] : []), ...(spec.images ?? []).flatMap((image) => ["--file", image.path]), ...(model ? ["-m", model] : [])];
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
export function openCodeConfig(spec: TurnSpec, promptFile: string): Record<string, unknown> {
  const server = spec.mcp.name;
  return {
    share: "disabled",
    snapshots: false,
    websearch: false,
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
          // A files-only folder: its file tools, and no path outside the folder (the last rule that matches wins).
          ...(spec.workspace?.access === "files"
            ? [
                ...FILE_ACTIONS.map((action) => ({ action, resource: "*", effect: "allow" })),
                { action: "external_directory", resource: "*", effect: "deny" },
                { action: "external_directory", resource: spec.cwd, effect: "allow" },
                { action: "external_directory", resource: `${spec.cwd}/*`, effect: "allow" },
              ]
            : []),
        ],
      },
    },
  };
}

/** The environment of a turn: the connector's own less Open Sourcebook's settings, and OpenCode's settings for the turn. */
export function openCodeEnv(spec: TurnSpec, env: NodeJS.ProcessEnv, promptFile: string, extra: OpenCodeExtra = {}): NodeJS.ProcessEnv {
  return agentEnv(env, {
    ...extra.env,
    OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...openCodeConfig(spec, promptFile), ...extra.config }),
    OPENCODE_DISABLE_PROJECT_CONFIG: "1",
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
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
