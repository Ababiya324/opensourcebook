/**
 * Google's Gemini CLI (`gemini`), run headless (`--output-format stream-json`, the prompt on stdin) for one turn of
 * Open Sourcebook's chat or a piece of work: the unmodified program, signed in by the person the normal way (its first
 * run in a terminal: a Gemini API key, Vertex AI, or a Google account on a Gemini Code Assist plan). Google moved
 * personal Google accounts to Antigravity in June 2026, so a person with a free, AI Pro or Ultra account has Antigravity
 * instead (`./antigravity.ts`). Open Sourcebook only launches it and never reads, holds or passes on what it signs in with.
 *
 * Boxed in, as tried with Gemini CLI 0.72.0 against a stand-in model:
 * - a policy file of the turn's own at the top (admin) tier (`--admin-policy`), which refuses every tool and allows
 *   only Open Sourcebook's server's (every tool of the MCP server `opensourcebook`); a tool refused there is not even
 *   offered to the model, and no rule of the person's (user or folder tier) can allow it again;
 * - its settings for the run in the turn's empty folder (`.gemini/settings.json`, read because that folder is trusted
 *   for this run only, `GEMINI_CLI_TRUST_WORKSPACE`; `--skip-trust` alone comes too late for a folder's settings), which
 *   outrank the person's own: Open Sourcebook's MCP server, the only one allowed
 *   (`mcp.allowed`, and `--allowed-mcp-server-names`), no hooks, no skills, no context files, no update;
 * - no extensions (`--extensions none`), and Open Sourcebook's system prompt in place of its own (`GEMINI_SYSTEM_MD`, a
 *   file of the turn's own). A system settings file would be stronger, but it is read only from a folder owned by root.
 *
 * It has no effort flag. An effort is set in the same settings as how hard its chat models think
 * (`modelConfigs.customOverrides`, added to its own): a thinking level for its Gemini 3 models, a thinking budget for its
 * Gemini 2.5 ones, which are what `pro` and `auto` fall back to without the newer models. Tried with Gemini CLI 0.72.0
 * against a stand-in model: each of `auto`, `flash-lite`, `flash`, `pro`, a Gemini 2.5 model and no model named sent the
 * picked level or budget. Gemini 3 Pro takes only low and high, so those are the two offered; high is its own default.
 *
 * A prompt that starts with `/` would be read as one of its commands, so such a prompt is sent with a space before it.
 * It has no command that says whether it is signed in, so that is left unsaid until a turn says otherwise; a turn
 * that finds no login makes it ask, on its output, to open a browser, and that turn is stopped and called signed out.
 * Its JSON events give each tool call once it is made, not while it is written, so there are no drafts.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { heardLimit } from "./limit.ts";
import { programOf } from "./locate.ts";
import { marks } from "./marks.ts";
import { agentEnv, firstLine, run, saidOf, slashSafe, stop } from "./process.ts";
import type { AgentAdapter, AgentInfo, Problem, RunningTurn, TurnEnd, TurnSpec } from "./types.ts";

export interface GeminiOptions {
  bin?: string;
}

export const GEMINI_NOTE = "Answers with what Gemini CLI is signed in with on this computer: a Gemini API key, Vertex AI or a Gemini Code Assist plan. A personal Google account uses Antigravity instead.";

/** What it prints when it has no login and would open a browser to get one: a headless turn can't answer it. */
const ASKS_TO_SIGN_IN = /Opening authentication page in your browser/i;

/** Its environment variables that would widen a run (approve every tool, change its sandbox). */
const WIDENING_ENV = ["GEMINI_YOLO", "GEMINI_SANDBOX"];

export function geminiAdapter(options: GeminiOptions = {}): AgentAdapter {
  const name = options.bin ?? "gemini";
  // Looked for again at each check and turn, also where it installs itself when that is not on the PATH (./locate.ts).
  const where = () => programOf(name);
  return {
    id: "gemini",
    label: "Gemini CLI",
    mark: marks.gemini,
    maker: "google",
    // Its first run in a terminal asks how to sign in (an API key, Vertex AI or a Google account).
    signIn: name,
    // From its own install page.
    install: { command: "npm install -g @google/gemini-cli", windowsCommand: "npm install -g @google/gemini-cli", url: "https://geminicli.com/docs/get-started/installation" },
    // Its own aliases (`--model`): `auto` lets it pick per request.
    models: [
      { id: "auto", label: "Auto" },
      { id: "flash-lite", label: "Gemini Flash-Lite", tier: "fast" },
      { id: "flash", label: "Gemini Flash", tier: "balanced" },
      { id: "pro", label: "Gemini Pro", tier: "strong" },
    ],
    defaultModels: { chat: "flash", work: "pro" },
    // Set in its settings for the turn (`geminiSettings`); none is passed unless picked.
    efforts: [
      { id: "low", label: "Low", weight: "light" },
      { id: "high", label: "High", weight: "high" },
    ],
    async info(): Promise<AgentInfo> {
      const version = await firstLine(where(), ["--version"]);
      if (version.missing || !version.text) return { installed: false };
      return { installed: true, version: version.text.replace(/^gemini\s+v?/i, ""), note: GEMINI_NOTE };
    },
    run(spec: TurnSpec): RunningTurn {
      const bin = where();
      const own = mkdtempSync(join(tmpdir(), "opensourcebook-gemini-"));
      const files = writeGeminiFiles(spec, own);
      const seen: GeminiFacts = {};
      let killed = false;
      let askedToSignIn = false;
      let tail = "";
      const spawned = run(bin, geminiArgs(spec, files.policy), {
        cwd: spec.cwd,
        stdin: slashSafe(spec.prompt),
        env: geminiEnv(files.systemPrompt),
        onLine: (line) => readGeminiLine(line, seen),
        // The question ends without a new line and waits for an answer that never comes.
        onOutput: (chunk) => {
          // A little of what came before, so the words are found even when split between two chunks.
          tail = (tail + chunk).slice(-400);
          if (askedToSignIn || !ASKS_TO_SIGN_IN.test(tail)) return;
          askedToSignIn = true;
          stop(spawned.child);
        },
      });
      const done = spawned.exited.then(({ code, stderr, missing }): TurnEnd => {
        rmSync(own, { recursive: true, force: true });
        rmSync(join(spec.cwd, ".gemini"), { recursive: true, force: true });
        if (missing) return { ok: false, problem: "agentMissing", detail: `${bin} was not found` };
        const facts = {
          ...(seen.model ? { model: seen.model } : {}),
          ...(seen.tokensIn !== undefined ? { tokensIn: seen.tokensIn } : {}),
          ...(seen.inputTokens !== undefined ? { inputTokens: seen.inputTokens } : {}),
          ...(seen.tokensOut !== undefined ? { tokensOut: seen.tokensOut } : {}),
          ...(seen.cacheReadTokens !== undefined ? { cacheReadTokens: seen.cacheReadTokens } : {}),
        };
        if (askedToSignIn) return { ok: false, problem: "agentSignedOut", ...facts, detail: "it asked to sign in in a browser" };
        if (killed) return { ok: false, problem: "stopped", ...facts };
        if (code === 0 && seen.status === "success") return { ok: true, ...(seen.text?.trim() ? { text: seen.text.trim() } : {}), ...facts };
        const words = `${seen.error ?? ""}\n${stderr}`;
        const problem = classifyGemini(code, seen.errorType, words);
        const limit = problem === "agentLimit" ? heardLimit(words) : undefined;
        return { ok: false, problem, ...facts, ...(limit ? { limit } : {}), ...saidOf(seen.error), detail: `exit ${code}; ${words.trim().slice(0, 300)}` };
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

/** The command line for one turn. The prompt goes on stdin; the settings in the turn's folder. */
export function geminiArgs(spec: Pick<TurnSpec, "mcp" | "model">, policyDir: string): string[] {
  return [
    "--output-format",
    "stream-json",
    "--skip-trust",
    "--approval-mode",
    "default",
    "--admin-policy",
    policyDir,
    "--extensions",
    "none",
    "--allowed-mcp-server-names",
    spec.mcp.name,
    ...(spec.model ? ["--model", spec.model] : []),
  ];
}

/** The policy of a turn, at the top tier: every tool refused, Open Sourcebook's server's allowed. */
export function geminiPolicy(server: string): string {
  return [
    "# Open Sourcebook's turn: only its own tools.",
    "[[rule]]",
    'toolName = "*"',
    'decision = "deny"',
    "priority = 100",
    "",
    "[[rule]]",
    'toolName = "*"',
    `mcpName = "${server}"`,
    'decision = "allow"',
    "priority = 200",
    "",
  ].join("\n");
}

/**
 * How hard it thinks at each effort: a thinking level for the models under its `chat-base-3` settings (Gemini 3), a
 * thinking budget in tokens for those under `chat-base-2.5` (Gemini 2.5; 24576 is the most every one of them takes).
 */
const GEMINI_THINKING: Record<string, { level: string; budget: number }> = {
  low: { level: "LOW", budget: 1024 },
  high: { level: "HIGH", budget: 24576 },
};

/** Its settings for one turn, in the turn's folder: Open Sourcebook's MCP server only, nothing else of its own on. */
export function geminiSettings(spec: Pick<TurnSpec, "mcp" | "effort">): Record<string, unknown> {
  const thinking = spec.effort ? GEMINI_THINKING[spec.effort] : undefined;
  return {
    ...(thinking
      ? {
          modelConfigs: {
            customOverrides: [
              { match: { model: "chat-base-3" }, modelConfig: { generateContentConfig: { thinkingConfig: { thinkingLevel: thinking.level } } } },
              { match: { model: "chat-base-2.5" }, modelConfig: { generateContentConfig: { thinkingConfig: { thinkingBudget: thinking.budget } } } },
            ],
          },
        }
      : {}),
    // Open Sourcebook's tools can take minutes (a render).
    mcpServers: { [spec.mcp.name]: { httpUrl: spec.mcp.url, headers: spec.mcp.headers, trust: true, timeout: 900_000 } },
    mcp: { allowed: [spec.mcp.name] },
    general: { enableAutoUpdate: false, enableAutoUpdateNotification: false },
    context: { fileName: [] },
    hooksConfig: { enabled: false },
    skills: { enabled: false },
  };
}

interface GeminiFiles {
  policy: string;
  systemPrompt: string;
}

function writeGeminiFiles(spec: TurnSpec, own: string): GeminiFiles {
  const files = { policy: join(own, "policy"), systemPrompt: join(own, "system.md") };
  mkdirSync(files.policy, { mode: 0o700 });
  writeFileSync(join(files.policy, "opensourcebook.toml"), geminiPolicy(spec.mcp.name), { mode: 0o600 });
  writeFileSync(files.systemPrompt, spec.systemPrompt, { mode: 0o600 });
  mkdirSync(join(spec.cwd, ".gemini"), { mode: 0o700 });
  writeFileSync(join(spec.cwd, ".gemini", "settings.json"), JSON.stringify(geminiSettings(spec), null, 2), { mode: 0o600 });
  return files;
}

/**
 * The environment of a turn: the connector's own less Open Sourcebook's settings and anything that would widen it, with
 * its system prompt, and the turn's own empty folder trusted so the settings there are read.
 */
export function geminiEnv(systemPrompt: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const base = agentEnv(env, { GEMINI_SYSTEM_MD: systemPrompt, GEMINI_CLI_TRUST_WORKSPACE: "true", NO_COLOR: "1" });
  for (const key of WIDENING_ENV) delete base[key];
  return base;
}

interface GeminiFacts {
  model?: string;
  /** The words it has said since its last tool call: its last words when the turn ends. */
  text?: string;
  status?: "success" | "error";
  error?: string;
  errorType?: string;
  tokensIn?: number;
  inputTokens?: number;
  tokensOut?: number;
  cacheReadTokens?: number;
}

/** One line of `gemini --output-format stream-json`: `init`, `message`, `tool_use`, `tool_result`, `error` and one `result`. */
export function readGeminiLine(line: string, seen: GeminiFacts): void {
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  if (event.type === "init" && typeof event.model === "string") seen.model = event.model;
  if (event.type === "message" && event.role === "assistant" && typeof event.content === "string") seen.text = (seen.text ?? "") + event.content;
  if (event.type === "tool_use") seen.text = undefined;
  if (event.type === "error" && typeof event.message === "string" && event.message.trim()) seen.error = event.message;
  if (event.type === "result") {
    seen.status = event.status === "success" ? "success" : "error";
    const error = (event.error ?? {}) as { type?: unknown; message?: unknown };
    if (typeof error.message === "string" && error.message.trim()) seen.error = error.message;
    if (typeof error.type === "string") seen.errorType = error.type;
    const stats = (event.stats ?? {}) as Record<string, unknown>;
    const num = (key: string) => (typeof stats[key] === "number" && Number.isFinite(stats[key] as number) ? (stats[key] as number) : undefined);
    const models = Object.keys((stats.models ?? {}) as Record<string, unknown>);
    // The model that answered, when only one did (it may route a turn's steps to several).
    if (models.length === 1) seen.model = models[0];
    if (num("input_tokens") !== undefined) seen.tokensIn = num("input_tokens");
    if (num("input") !== undefined) seen.inputTokens = num("input");
    if (num("cached") !== undefined) seen.cacheReadTokens = num("cached");
    if (num("output_tokens") !== undefined) seen.tokensOut = num("output_tokens");
  }
}

/** Why a turn failed, from its exit code (41 is its sign-in error), its error's kind and its words. */
export function classifyGemini(code: number | null, errorType: string | undefined, said: string): Problem {
  if (/quota|rate limit|resource_exhausted|resource exhausted|usage limit|\b429\b/i.test(said)) return "agentLimit";
  if (code === 41 || errorType === "FatalAuthenticationError") return "agentSignedOut";
  if (/not (signed|logged) in|authentication (required|consent)|please set an auth method|api key not valid|invalid api key|unauthenticated|\b401\b/i.test(said)) return "agentSignedOut";
  return "error";
}
