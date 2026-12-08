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
 * It has no command that says whether it is signed in, so whether it is comes from what it would use itself, as Gemini
 * CLI 0.72.0 decides it (`geminiSignIn`): the way of signing in its settings name, and whether what that way needs is
 * there, only by its presence. A turn that still finds no login makes it ask, on its output, to open a browser, and
 * that turn is stopped and called signed out.
 * Its JSON events give each tool call once it is made, not while it is written, so there are no drafts.
 *
 * A turn that asks for a workspace (a folder of its own, e.g. a video's) gets its shell, file tools and the web there on
 * the person's own sign-in, held by Gemini CLI's own lock, on macOS. All of it tried with Gemini CLI 0.72.0 on macOS
 * against a stand-in model that asked for each thing below (the CLI was not signed in, so no real model has run it):
 * - Its tool sandbox on (`security.toolSandboxing` in the turn's settings): every command its shell runs, in the
 *   background too, runs under macOS's Seatbelt with a profile the CLI writes for it. Writes went only to the folder and
 *   the temporary folders (`/tmp`, the system's own for the person, and the CLI's `~/.gemini/tmp`); a write beside the
 *   folder, through a link out of it, or to the person's home was refused. It has no network there: the web is its web
 *   tools' (`web_fetch`, `google_web_search`). The whole CLI is never put in a sandbox (`tools.sandbox` off): that would
 *   put its shell and its login in the same one.
 * - What its shell may read is the folder, the system's own folders, and the folder of each entry of its `PATH`; for an
 *   entry named `bin` the CLI opens the folder above it instead, so the usual `/bin` opens the whole disk. So the turn's
 *   `PATH` is its own (`geminiOwnPath`), set just before the program starts (`withOwnPath`): `/bin` is replaced by a
 *   folder of links to its programs and the toolkit's `osb` (`writeShellLinks`), entries in the person's home are left
 *   out (the folder above one may hold another program's logins), and the toolkit's files and what the caller named
 *   beside the folder (`TurnSpec.workspace.reach`) are added at the end, which opens them to read and not to write.
 *   With that, reading a file in the person's home, their `~/.gemini`, the folder beside the work folder or the rest of
 *   the toolkit's folder was refused; `sources/` could be read and not written, and `osb` ran (an image read with sharp).
 *   A program that looks at a folder above what is opened fails there (Homebrew's python, git looking for the person's
 *   `~/.gitconfig`); `/usr/bin/python3` ran.
 * - Its file tools (`read_file`, `write_file`, `replace`, `glob`, `grep_search`, `list_directory`) refuse any path whose
 *   real place is outside the folder (and its own `~/.gemini/tmp/<folder>`), a link out of it included. They do not
 *   open what is beside the folder, so its instructions say to read that with its shell or copy it in first.
 * - The policy allows those tools and its shell by name, with redirection; anything else of its own stays refused. A
 *   command that asks for more room (`additional_permissions`) was refused, as nobody is there to approve it.
 * - A long tool answer is cut for the model and saved under `~/.gemini/tmp/<folder>/tool-outputs/`, with the path said;
 *   `read_file` opened it. A picture in a tool's answer reached the model as the picture itself. The CLI keeps that
 *   folder, and its list of folders (`~/.gemini/projects.json`), as it does for any run; Open Sourcebook writes nothing
 *   under `~/.gemini`. Folders of the same name (every video's is `work`) share that `tmp` folder.
 * It is on wherever it is built, with no check of its own first: no real model has run it yet (the CLI was not signed in
 * where it was tried), so how a real model uses it is not verified. The person's own rules for the CLI's sandbox
 * (`~/.gemini/policies/sandbox.toml`) are theirs and still apply.
 * Not built for Linux or Windows, where the CLI's sandbox is another one that has not been tried.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { readsOf, realPath, within } from "../box.ts";
import { connectorHome } from "../names.ts";
import { heardLimit } from "./limit.ts";
import { programOf } from "./locate.ts";
import { marks } from "./marks.ts";
import { envFileSets, envSet, filled, firstFile, readSettings, textSetting, type SignInFound } from "./present.ts";
import { agentEnv, firstLine, ownToolLine, run, saidOf, slashSafe, stop, toolkitReads, toolkitRoot } from "./process.ts";
import type { AgentAdapter, AgentInfo, Problem, RunningTurn, TurnEnd, TurnSpec } from "./types.ts";

export interface GeminiOptions {
  bin?: string;
  /** Where a workspace turn's own files go (the connector's own folder); only changed by tests. */
  stateDir?: string;
  /** The system it runs on, for whether its lock is built there; only changed by tests. */
  platform?: NodeJS.Platform;
  /** The home folder and environment its sign-in is looked for in; only changed by tests. */
  home?: string;
  env?: NodeJS.ProcessEnv;
}

export const GEMINI_OWN = "Works in each piece of work's own folder with its own shell, files and web, on your own Gemini CLI sign-in, held to that folder by Gemini CLI's own sandbox.";

/** Where its lock is built and tried: macOS (Seatbelt). Its sandbox on Linux and Windows is another one, not tried. */
export const GEMINI_LOCK_PLATFORMS: readonly NodeJS.Platform[] = ["darwin"];

/** Its own tools a workspace turns on besides its shell; everything else of its own stays refused. */
export const OWN_TOOLS = ["read_file", "write_file", "replace", "glob", "grep_search", "list_directory", "web_fetch", "google_web_search"];
export const SHELL_TOOL = "run_shell_command";

export const GEMINI_OPEN = "Works in each piece of work's own folder with its own shell, files and web, on what Gemini CLI is signed in with, with nothing holding it to that folder: you turned this on.";

/** What an open turn (the person's switch) is told besides Open Sourcebook's instructions: how its own tools reach things here. */
export const GEMINI_OPEN_FOLDER_NOTE = "# Your own tools here\nYour file tools (read_file, write_file, replace, glob, grep_search, list_directory) open only what is in your current folder. To open a file beside it, such as one in sources/ or extracted/, read it with your shell, or copy it into your folder with your shell and open the copy. A tool answer too long to show in full is saved to a file and you are given its path: read that file to see the rest.";

/** What a turn in a workspace is told besides Open Sourcebook's instructions: how its own tools reach things here. */
export const GEMINI_FOLDER_NOTE = "# Your own tools here\nYour file tools (read_file, write_file, replace, glob, grep_search, list_directory) open only what is in your current folder. To open a file beside it, such as one in sources/ or extracted/, read it with your shell, or copy it into your folder with your shell and open the copy. Your shell has no network: use your web tools for the web. A tool answer too long to show in full is saved to a file and you are given its path: read that file to see the rest.";

export const GEMINI_NOTE = "Answers with what Gemini CLI is signed in with on this computer: a Gemini API key, Vertex AI or a Gemini Code Assist plan. A personal Google account uses Antigravity instead.";

/** What it prints when it has no login and would open a browser to get one: a headless turn can't answer it. */
const ASKS_TO_SIGN_IN = /Opening authentication page in your browser/i;

/** Its environment variables that would widen a run (approve every tool, change its sandbox). */
const WIDENING_ENV = ["GEMINI_YOLO", "GEMINI_SANDBOX"];

export function geminiAdapter(options: GeminiOptions = {}): AgentAdapter {
  const name = options.bin ?? "gemini";
  // Looked for again at each check and turn, also where it installs itself when that is not on the PATH (./locate.ts).
  const where = () => programOf(name);
  const stateDir = options.stateDir ?? connectorHome(homedir());
  const lockBuilt = GEMINI_LOCK_PLATFORMS.includes(options.platform ?? process.platform);
  return {
    id: "gemini",
    label: "Gemini CLI",
    mark: marks.gemini,
    maker: "google",
    // Its system prompt is always Open Sourcebook's (`GEMINI_SYSTEM_MD`); its tools come to the model as declarations,
    // not in that prompt, so they work without its own words (seen in the requests it sent a stand-in model).
    replacesWorkPrompt: true,
    // Its first run in a terminal asks how to sign in (an API key, Vertex AI or a Google account).
    signIn: name,
    signInNeeded: true,
    // Its Google sign-in, through its own Agent Client Protocol program (0.72.0): there it asks no Y/n first, opens the
    // browser itself and answers once the browser step is done (`authenticate` waits on its own sign-in), then keeps the
    // login and the choice of it itself.
    signInAcp: () => ({ bin: where(), args: ["--acp"], methodId: "oauth-personal" }),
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
    // Its own lock where it is built: its shell, files and web in a work folder, on the person's own sign-in.
    ...(lockBuilt ? { ownLock: { note: GEMINI_OWN } } : {}),
    // Where its lock is not built, everything only when the person turns it on, with nothing holding it.
    open: { note: GEMINI_OPEN },
    async info(): Promise<AgentInfo> {
      const version = await firstLine(where(), ["--version"]);
      if (version.missing || !version.text) return { installed: false };
      return { installed: true, version: version.text.replace(/^gemini\s+v?/i, ""), ...geminiSignIn(options.env ?? process.env, options.home ?? homedir()), note: GEMINI_NOTE };
    },
    run(spec: TurnSpec): RunningTurn {
      const bin = where();
      const ownTurn = spec.workspace?.access === "full" && !!spec.workspace.own;
      const openTurn = spec.workspace?.access === "open";
      if (spec.workspace && !(ownTurn && lockBuilt) && !openTurn) return { done: Promise.resolve({ ok: false, problem: "error", detail: "it has a workspace only under its own lock, on macOS, or open by the person's switch" }), kill: () => undefined };
      const seen: GeminiFacts = {};
      let killed = false;
      let askedToSignIn = false;
      let tail = "";
      let child: ReturnType<typeof run>["child"] | undefined;
      const done = (async (): Promise<TurnEnd> => {
        // A workspace turn's own files are kept where its shell cannot write: the connector's own folder, not a temporary one.
        const own = ownTurn ? ownFolder(stateDir, "gemini-turn-") : mkdtempSync(join(tmpdir(), "opensourcebook-gemini-"));
        try {
          const files = writeGeminiFiles(spec, own);
          const env = geminiEnv(files.systemPrompt);
          const command = ownTurn
            ? withOwnPath(foundOn(bin, process.env.PATH), geminiArgs(spec, files.policy), geminiOwnPath(env.PATH, homedir(), writeShellLinks(join(own, "shell"), env.PATH), [...toolkitOpens(), ...readsOf(spec.workspace?.reach)]))
            : { bin, args: geminiArgs(spec, files.policy) };
          const spawned = run(command.bin, command.args, {
            cwd: spec.cwd,
            stdin: slashSafe(spec.prompt),
            env,
            onLine: (line) => readGeminiLine(line, seen, spec.onOwnTool),
            // The question ends without a new line and waits for an answer that never comes.
            onOutput: (chunk) => {
              // A little of what came before, so the words are found even when split between two chunks.
              tail = (tail + chunk).slice(-400);
              if (askedToSignIn || !ASKS_TO_SIGN_IN.test(tail)) return;
              askedToSignIn = true;
              stop(spawned.child);
            },
          });
          child = spawned.child;
          const { code, stderr, missing } = await spawned.exited;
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
        } finally {
          rmSync(own, { recursive: true, force: true });
          rmSync(join(spec.cwd, ".gemini"), { recursive: true, force: true });
        }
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

/**
 * Whether it can answer, as Gemini CLI 0.72.0 decides how it signs in, read from what it reads and only by presence:
 * - the way named in its settings (`security.auth.selectedType` in `~/.gemini/settings.json`, its folder being
 *   `GEMINI_CLI_HOME` when that is set), else the one its environment names (`GOOGLE_GENAI_USE_GCA`,
 *   `GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_GEMINI_BASE_URL`, `GEMINI_API_KEY`); none is signed out, as it refuses to start;
 * - a Google account: its saved sign-in file (`oauth_creds.json`) or the credentials file `GOOGLE_APPLICATION_CREDENTIALS`
 *   names, there and not empty. Kept in the system keychain instead (`GEMINI_FORCE_ENCRYPTED_FILE_STORAGE`), it is not
 *   known, as the keychain is never asked;
 * - a Gemini API key: `GEMINI_API_KEY` set, in the environment or the `.env` file it reads (`~/.gemini/.env`, else
 *   `~/.env`), is a key; with none there it may be in its own keychain store, so not known;
 * - Vertex AI: a project and location, or `GOOGLE_API_KEY`, set as above; neither is signed out, as it refuses then;
 * - any other way (a cloud machine's own credentials, a gateway) is not known.
 * A `.env` file in a work folder is not looked at: its turns run in a folder of their own.
 */
export function geminiSignIn(env: NodeJS.ProcessEnv, home: string): SignInFound {
  const root = env.GEMINI_CLI_HOME?.trim() || home;
  const dir = join(root, ".gemini");
  const settings = readSettings(join(dir, "settings.json"));
  if ("broken" in settings) return {};
  const envFile = firstFile([join(dir, ".env"), join(root, ".env")]);
  const has = (name: string) => envSet(name, env) || (envFile !== undefined && envFileSets(envFile, name));
  const selected = "read" in settings ? textSetting(settings.read, ["security", "auth", "selectedType"]) : undefined;
  const way =
    selected ??
    (env.GOOGLE_GENAI_USE_GCA === "true"
      ? "oauth-personal"
      : env.GOOGLE_GENAI_USE_VERTEXAI === "true"
        ? "vertex-ai"
        : has("GOOGLE_GEMINI_BASE_URL")
          ? "gateway"
          : has("GEMINI_API_KEY")
            ? "gemini-api-key"
            : undefined);
  if (!way) return { signedIn: false };
  if (way === "oauth-personal") {
    if (envSet("GOOGLE_GENAI_USE_GCA", env) && envSet("GOOGLE_CLOUD_ACCESS_TOKEN", env)) return { signedIn: true };
    if (env.GEMINI_FORCE_ENCRYPTED_FILE_STORAGE === "true") return {};
    const credentials = env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
    return { signedIn: filled(join(dir, "oauth_creds.json")) || (!!credentials && filled(credentials)) };
  }
  if (way === "gemini-api-key") return has("GEMINI_API_KEY") ? { apiKey: true } : {};
  if (way === "vertex-ai") {
    if (has("GOOGLE_API_KEY")) return { apiKey: true };
    return { signedIn: has("GOOGLE_CLOUD_PROJECT") && has("GOOGLE_CLOUD_LOCATION") };
  }
  return {};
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

/**
 * The policy of a turn, at the top tier: every tool refused, Open Sourcebook's server's allowed. With `own` (a workspace
 * under its own lock) its file and web tools and its shell are allowed by name too; its shell with redirection and
 * command substitution, which the policy otherwise stops to ask about, and nobody is there to answer.
 */
export function geminiPolicy(server: string, own = false): string {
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
    ...(own
      ? [
          "# The agent's own tools in its folder, held there by its sandbox.",
          "[[rule]]",
          `toolName = [${OWN_TOOLS.map((tool) => `"${tool}"`).join(", ")}]`,
          'decision = "allow"',
          "priority = 200",
          "",
          "[[rule]]",
          `toolName = "${SHELL_TOOL}"`,
          'decision = "allow"',
          "priority = 200",
          "allowRedirection = true",
          "allowCommandSubstitution = true",
          "",
        ]
      : []),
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

/**
 * Its settings for one turn, in the turn's folder: Open Sourcebook's MCP server only, nothing else of its own on. In a
 * workspace under its own lock, its tool sandbox on, and never the whole CLI in a sandbox (which would hold its login too).
 */
export function geminiSettings(spec: Pick<TurnSpec, "mcp" | "effort" | "workspace">): Record<string, unknown> {
  const thinking = spec.effort ? GEMINI_THINKING[spec.effort] : undefined;
  const own = spec.workspace?.access === "full" && !!spec.workspace.own;
  return {
    ...(own ? { security: { toolSandboxing: true }, tools: { sandbox: false } } : {}),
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

type FilesSpec = Pick<TurnSpec, "cwd" | "mcp" | "effort" | "systemPrompt" | "workspace">;

/** A turn's own files: its policy and system prompt in `own`, its settings in the folder it runs in. */
function writeGeminiFiles(spec: FilesSpec, own: string): GeminiFiles {
  const ownTurn = spec.workspace?.access === "full" && !!spec.workspace.own;
  const openTurn = spec.workspace?.access === "open";
  const files = { policy: join(own, "policy"), systemPrompt: join(own, "system.md") };
  mkdirSync(files.policy, { mode: 0o700 });
  writeFileSync(join(files.policy, "opensourcebook.toml"), geminiPolicy(spec.mcp.name, ownTurn || openTurn), { mode: 0o600 });
  writeFileSync(files.systemPrompt, ownTurn ? `${spec.systemPrompt}\n\n${GEMINI_FOLDER_NOTE}` : openTurn ? `${spec.systemPrompt}\n\n${GEMINI_OPEN_FOLDER_NOTE}` : spec.systemPrompt, { mode: 0o600 });
  // A folder that stays between turns may still hold an earlier turn's settings, or whatever its shell left there.
  rmSync(join(spec.cwd, ".gemini"), { recursive: true, force: true });
  mkdirSync(join(spec.cwd, ".gemini"), { mode: 0o700 });
  writeFileSync(join(spec.cwd, ".gemini", "settings.json"), JSON.stringify(geminiSettings(spec), null, 2), { mode: 0o600 });
  return files;
}

/** A new folder of a turn's own in the connector's folder, which its shell can neither read nor write. */
function ownFolder(stateDir: string, prefix: string): string {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  return mkdtempSync(join(stateDir, prefix));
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

/**
 * The folder its sandbox opens to its shell for an entry of `PATH` (Gemini CLI 0.72.0): the entry's real path, or the
 * folder above it when it is named `bin`.
 */
export function pathOpens(entry: string, real: (path: string) => string = realPath): string {
  const path = real(entry);
  return basename(path) === "bin" ? dirname(path) : path;
}

/**
 * The `PATH` of a turn under its own lock, which is also what its shell may read: `links` first (the programs of `/bin`
 * by name, `writeShellLinks`), then each entry of the person's `PATH` that opens neither the whole disk, nor the
 * person's home or a folder in it, nor a folder that holds it, then `opens` (what is opened to read and nothing more:
 * what the caller named beside the folder, the toolkit's files). One of `opens` named `bin` is left out, as the folder
 * above it would be opened instead.
 */
export function geminiOwnPath(pathVar: string | undefined, home: string, links: string, opens: readonly string[], real: (path: string) => string = realPath): string {
  const realHome = real(home);
  const kept = (pathVar ?? "").split(delimiter).filter((entry) => {
    if (!entry || !isAbsolute(entry)) return false;
    const opened = pathOpens(entry, real);
    return dirname(opened) !== opened && !within(opened, realHome) && !within(realHome, opened);
  });
  const read = opens.map((path) => real(path)).filter((path) => basename(path) !== "bin");
  return [...new Set([links, ...kept, ...read])].join(delimiter);
}

/** A path as one word of a shell command. */
const word = (path: string) => `'${path.replace(/'/g, "'\\''")}'`;

/** The toolkit's files (`osb`) its shell may read, as they are in this copy; its `bin` stays shut (`writeShellLinks`). */
export function toolkitOpens(reads: readonly string[] = toolkitReads): string[] {
  return reads.filter((path) => basename(path) !== "bin" && existsSync(path));
}

/**
 * The toolkit's command for its shell: what its own `bin/osb` runs, without that script's look for its own real path,
 * and with node told not to resolve links, as its sandbox lets nothing above the opened folders be looked at.
 */
export function osbScript(root: string = toolkitRoot): string {
  return `#!/bin/sh\nexec node --preserve-symlinks --preserve-symlinks-main --experimental-strip-types --no-warnings ${word(join(root, "src", "toolkit", "cli.ts"))} "$@"\n`;
}

/**
 * A folder for a turn's `PATH`, in place of `/bin` (which, named there, would open the whole disk to its shell): a link
 * to each program of `/bin` by its name, the toolkit's `osb` (`osbScript`), and `node` as the connector runs it when no
 * entry that is kept has one. Returns the folder.
 */
export function writeShellLinks(dir: string, pathVar: string | undefined, home: string = homedir(), systemBin = "/bin"): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const link = (target: string, name: string) => {
    try {
      symlinkSync(target, join(dir, name));
    } catch {
      // Already there, or it cannot be linked: the program is then just not found by that name.
    }
  };
  let names: string[] = [];
  try {
    names = readdirSync(systemBin);
  } catch {
    // No such folder on this system.
  }
  for (const name of names) link(join(systemBin, name), name);
  writeFileSync(join(dir, "osb"), osbScript(), { mode: 0o700 });
  const kept = geminiOwnPath(pathVar, home, dir, []).split(delimiter).slice(1);
  if (!kept.some((entry) => existsSync(join(entry, "node")))) link(process.execPath, "node");
  return dir;
}

/** The program by its full path, found on the person's `PATH`: a turn's own `PATH` may no longer name its folder. */
export function foundOn(bin: string, pathVar: string | undefined): string {
  if (isAbsolute(bin)) return bin;
  return (pathVar ?? "").split(delimiter).filter(Boolean).map((dir) => join(dir, bin)).find((path) => existsSync(path)) ?? bin;
}

/**
 * The command that starts it with exactly `path` as its `PATH`. The connector's way of starting a program puts the
 * toolkit's `bin` first on every `PATH` (`./process.ts`), and its sandbox would then open the toolkit's whole folder to
 * its shell; so the program is started through `env`, which sets the `PATH` again just before it. `osb` is among the
 * shell's links instead.
 */
export function withOwnPath(bin: string, args: string[], path: string): { bin: string; args: string[] } {
  return { bin: "/usr/bin/env", args: [`PATH=${path}`, bin, ...args] };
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
export function readGeminiLine(line: string, seen: GeminiFacts, onOwnTool?: (what: string) => void): void {
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  if (event.type === "init" && typeof event.model === "string") seen.model = event.model;
  if (event.type === "message" && event.role === "assistant" && typeof event.content === "string") seen.text = (seen.text ?? "") + event.content;
  if (event.type === "tool_use") seen.text = undefined;
  // Its own tools (not Open Sourcebook's, which come as mcp_…): each call, as it makes it.
  if (onOwnTool && event.type === "tool_use" && typeof event.tool_name === "string" && !event.tool_name.startsWith("mcp_")) onOwnTool(ownToolLine(event.tool_name, (event.parameters ?? {}) as Record<string, unknown>));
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
