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
 * What the run ended with (its outcome, error, token use and cost) it writes to a folder of the turn's own
 * (`--output-dir`, `export.json`). A prompt that starts with `/` would be read as one of its commands, so such a prompt
 * is sent with a space before it. It has no command that says whether it is signed in, so that is left unsaid until a
 * turn says otherwise. Its events give each tool call once it is made, so there are no drafts.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { heardLimit } from "./limit.ts";
import { programOf } from "./locate.ts";
import { marks } from "./marks.ts";
import { agentEnv, firstLine, run, saidOf, slashSafe, stop } from "./process.ts";
import type { AgentAdapter, AgentInfo, Problem, RunningTurn, TurnEnd, TurnSpec } from "./types.ts";

export interface VibeOptions {
  bin?: string;
}

export const VIBE_NOTE = "Answers with the Mistral account or Mistral API key Vibe is signed in with on this computer.";

/** Its own tools, as Vibe 3.2 names them (the tools of its config), each refused in a turn. */
export const VIBE_OWN_TOOLS = [
  "ask_user_question", "bash", "bash_log_file", "bash_output", "bash_sessions", "bash_stdin", "edit", "git_bash", "git_bash_log_file",
  "git_bash_output", "git_bash_sessions", "git_bash_stdin", "grep", "powershell", "powershell_log_file", "powershell_output",
  "powershell_sessions", "powershell_stdin", "read_file", "skill", "task", "todo", "web_fetch", "web_search", "write_file",
];

/** Its harness's way to MCP tools: its TypeScript runner and its tool search, approved so Open Sourcebook's tools can be called. */
export const VIBE_RUNNER_TOOLS = ["run_typescript", "search_tool_functions"];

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
    async info(): Promise<AgentInfo> {
      const version = await firstLine(where(), ["--version"]);
      if (version.missing || !version.text) return { installed: false };
      return { installed: true, version: version.text.replace(/^vibe\s+v?/i, ""), note: VIBE_NOTE };
    },
    run(spec: TurnSpec): RunningTurn {
      const bin = where();
      let killed = false;
      let child: ReturnType<typeof run>["child"] | undefined;
      const done = (async (): Promise<TurnEnd> => {
        // Its approvals name each tool, so Open Sourcebook's are asked for first.
        const tools = await mcpToolNames(spec.mcp);
        if (killed) return { ok: false, problem: "stopped" };
        const own = mkdtempSync(join(tmpdir(), "opensourcebook-vibe-"));
        const files = { systemPrompt: join(own, "system.md"), out: join(own, "out") };
        writeFileSync(files.systemPrompt, spec.systemPrompt, { mode: 0o600 });
        mkdirSync(files.out, { mode: 0o700 });
        const seen: VibeFacts = {};
        const spawned = run(bin, vibeArgs(spec, files), { cwd: spec.cwd, stdin: slashSafe(spec.prompt), env: vibeEnv(spec, tools), onLine: (line) => readVibeLine(line, seen) });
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
export function vibeArgs(spec: Pick<TurnSpec, "mcp" | "model" | "effort">, files: { systemPrompt: string; out: string }): string[] {
  return [
    "-p",
    "--output",
    "streaming",
    "--trust",
    "--approval-policy",
    "ask",
    "--system-prompt-file",
    files.systemPrompt,
    "--output-dir",
    files.out,
    "--enabled-tools",
    `${spec.mcp.name}_*`,
    ...(spec.model ? ["--model", spec.model] : []),
    ...(spec.effort ? ["--thinking", spec.effort] : []),
  ];
}

/**
 * Its settings for one turn, as its `VIBE_*` variables (each a key of its `config.toml`, JSON where it is a list or
 * table), with `tools` the names of Open Sourcebook's tools this turn.
 */
export function vibeSettings(spec: Pick<TurnSpec, "mcp">, tools: readonly string[]): Record<string, string> {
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
    ...Object.fromEntries(VIBE_RUNNER_TOOLS.map((tool) => [tool, { permission: "always" }])),
    ...Object.fromEntries(tools.map((tool) => [`${spec.mcp.name}_${tool}`, { permission: "always" }])),
  };
  return {
    VIBE_MCP_SERVERS: JSON.stringify([server]),
    VIBE_TOOLS: JSON.stringify(permissions),
    VIBE_ENABLED_SKILLS: "[]",
    VIBE_ENABLE_CONNECTORS: "false",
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
export function vibeEnv(spec: Pick<TurnSpec, "mcp">, tools: readonly string[], env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const base = agentEnv(env, { NO_COLOR: "1" });
  // Its settings by variable are the turn's alone; where it keeps its login (`VIBE_HOME`) stays the person's.
  for (const key of Object.keys(base)) if (/^VIBE_/i.test(key) && key.toUpperCase() !== "VIBE_HOME") delete base[key];
  return { ...base, ...vibeSettings(spec, tools) };
}

interface VibeFacts {
  /** The words it has said since its last tool call: its last words when the turn ends. */
  text?: string;
}

/** One line of `vibe -p --output streaming`: one entry of its session a line (a `message`, or an `effect`: a tool call). */
export function readVibeLine(line: string, seen: VibeFacts): void {
  let entry: Record<string, unknown>;
  try {
    entry = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  if (entry.type === "effect") seen.text = undefined;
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
