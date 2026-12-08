/**
 * Qwen Code (`qwen`), run headless (`--output-format stream-json`, the prompt on stdin) for one turn of Open Sourcebook's
 * chat or a piece of work: the unmodified program with the provider the person set up in it (its `/auth`: Qwen's own
 * sign-in, a coding plan, or an API key of theirs for Alibaba Cloud, OpenRouter, OpenAI and others). Open Sourcebook
 * only launches it and never reads, holds or passes on what it signs in with.
 *
 * Boxed in, as tried with Qwen Code 0.29.4 on a real provider:
 * - none of the person's hooks, extensions, skills, MCP servers or `QWEN.md` (`--safe-mode`), while their provider
 *   settings still apply, so it is still signed in;
 * - every tool of its own left out (`--exclude-tools`, the whole list it names, so its shell, files, web, sub-agents,
 *   skills and tool search are not offered at all), and anything that would still ask for approval refused, as a
 *   headless run can't ask (`--approval-mode default`);
 * - Open Sourcebook's MCP server added for the run from a file of the turn's own (`--mcp-config`), trusted, and the only one
 *   allowed (`--allowed-mcp-server-names`);
 * - Open Sourcebook's system prompt in place of its own (`QWEN_SYSTEM_MD`, a file of the turn's own), and the session
 *   not saved (`--chat-recording false`).
 *
 * It has no flag for effort: the effort a chat picks goes in its setting `model.reasoningEffort`, in a settings file of
 * the turn's own named as its system settings (`QWEN_CODE_SYSTEM_SETTINGS_PATH`). That layer is laid over the person's
 * own settings rather than in place of them, so their provider and model still apply, and it wins over an effort they
 * set themselves. Tried with Qwen Code 0.29.4 under `--safe-mode` against a stand-in server: the model call carried
 * `reasoning: { effort }` for low, medium, high and xhigh; max was sent as xhigh on an OpenAI-style provider (it lowers
 * an effort to what the route takes), and an unknown value was dropped. It is sent to any model, so a model without
 * reasoning gets it too and its provider decides. Two cases keep their own effort: a system settings file already in
 * place (an admin's; it is never put aside), and an effort the person saved for one model in Qwen's desktop app, which
 * wins over this setting. With no effort picked, nothing is added.
 *
 * A turn that asks for a workspace (a folder of its own, e.g. a video's) gets its shell, files and web there on a Mac,
 * on the provider the person set it up with, held by Qwen Code's own sandbox (`--sandbox sandbox-exec`: it starts
 * itself again inside macOS's Seatbelt, so its file tools, its shell and everything they start are held by the same
 * walls). Its built-in profiles hold writes but let everything on the computer be read, so the turn names a profile of
 * its own (`SEATBELT_PROFILE`), which Qwen Code reads from `.qwen/` in the folder it runs in (`qwenLockProfile`):
 * - it reads and writes in the folder, and reads what the caller named beside it (`TurnSpec.workspace.reach`);
 * - nothing else in the person's home folder, on other drives or in the shared temporary folders is read or written,
 *   but its own program, the tools on PATH, and Qwen Code's own folder (`~/.qwen`: its settings and sign-in), which
 *   is read only but for the file its own sign-in renews;
 * - its state for the run and its temporary files go to a folder of the turn's own (`QWEN_RUNTIME_DIR`, `TMPDIR`),
 *   where it also keeps a tool answer too long for the model, so it can open it again;
 * - `.qwen/` in the folder is shut to writes, as Qwen Code reads the profile there again if it starts itself again;
 * - it reaches the web, and on this computer only this connector.
 * Its tools for a shell, files and the web are approved (`--approval-mode yolo`, as a headless run can't ask); the rest
 * of its own stay left out. A turn is stopped if Qwen Code starts answering without having said it entered the sandbox.
 * Tried with Qwen Code 0.29.4 on a real provider on macOS: from its shell and from its file tools, a write beside the
 * folder, a write in the home folder, a write in a folder opened to read, and a read of a file in the home folder were
 * all refused by the system; a write in the folder, a read of a named folder and a web page worked; a 150 KB tool
 * answer was kept as a file and read to its last line. Elsewhere its sandbox is a container, or covers only tools and
 * not with MCP (Linux), so there it works with Open Sourcebook's tools only.
 *
 * On a turn that keeps the agent's own instructions (a piece of work), Open Sourcebook's are added to them
 * (`--append-system-prompt`); otherwise they replace them (`QWEN_SYSTEM_MD`).
 *
 * A prompt that starts with `/` would be read as one of its commands, so such a prompt is sent with a space before it.
 * It has no command that says whether it is signed in (its `auth` command was removed), so whether it can answer comes
 * from what it would use itself, as Qwen Code 0.29.4 decides it (`qwenSignIn`): the provider its settings name, and
 * whether that provider's key or sign-in is there, only by its presence. Its JSON events give each tool call once it is
 * made, not while it is written, so there are no drafts.
 */
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { programReads, readsOf, realPath, SANDBOX_EXEC, seatbeltProfile, toolReads, type Reach } from "../box.ts";
import { heardLimit } from "./limit.ts";
import { programOf } from "./locate.ts";
import { marks } from "./marks.ts";
import { envFileSets, envSet, filled, readSettings, setting, textSetting, type SignInFound } from "./present.ts";
import { agentEnv, firstLine, ownToolLine, run, saidOf, slashSafe, stop, toolkitReads } from "./process.ts";
import type { AgentAdapter, AgentInfo, Problem, RunningTurn, TurnEnd, TurnSpec } from "./types.ts";

export interface QwenOptions {
  bin?: string;
  /** The system it runs on, for whether its own sandbox is there; only changed by tests. */
  platform?: NodeJS.Platform;
  /** Whether macOS's sandbox program is there; only changed by tests. */
  sandboxExec?: boolean;
  /** The home folder and environment its sign-in is looked for in; only changed by tests. */
  home?: string;
  env?: NodeJS.ProcessEnv;
}

export const QWEN_NOTE = "Answers with the provider Qwen Code is set up with on this computer (its /auth): Qwen's own sign-in, a coding plan or an API key of yours.";

/** Every tool of its own, as Qwen Code 0.29 names them (its `ToolNames`), left out of a turn. */
export const QWEN_OWN_TOOLS = [
  "advisor", "agent", "artifact", "ask_user_question", "autofix_pr", "create_sub_session", "cron_create", "cron_delete", "cron_list",
  "display_image", "edit", "enter_plan_mode", "enter_worktree", "exec", "exit_plan_mode", "exit_worktree", "get_goal", "glob",
  "grep_search", "image_gen", "list_agents", "list_directory", "loop_wakeup", "lsp", "manage_memory", "monitor", "notebook_edit",
  "omni_caption_audio", "omni_caption_image", "omni_clip_audio", "omni_clip_image", "omni_clip_video", "omni_convert_image",
  "omni_downsample_audio", "omni_downsample_image", "omni_downscale_video", "omni_extract_audio", "omni_extract_keyframes",
  "omni_ocr_image", "omni_recall_media_memory", "omni_transcribe_audio", "omni_understand_video_segments", "propose_goal",
  "read_file", "read_mcp_resource", "record_artifact", "record_source", "report_findings", "request_shutdown", "run_shell_command",
  "save_memory", "search_memory", "send_message", "skill", "structured_output", "task_create", "task_list", "task_stop",
  "task_update", "team_create", "team_delete", "team_plan_approval", "todo_write", "tool_call", "tool_search", "update_goal",
  "web_fetch", "web_search", "workflow", "write_file", "zoom_image",
];

/** Its own tools that a workspace turns on: its shell, its file tools, the web and its to-do list. Everything else stays left out. */
export const QWEN_WORK_TOOLS = ["run_shell_command", "read_file", "write_file", "edit", "glob", "grep_search", "list_directory", "web_fetch", "web_search", "todo_write"];

export const QWEN_OWN = "Works in each piece of work's own folder with its own shell, files and web, on the provider Qwen Code is set up with, held to that folder by Qwen Code's own sandbox.";
export const QWEN_OPEN = "Works in each piece of work's own folder with its own shell, files and web, on the provider Qwen Code is set up with, with nothing holding it to that folder: you turned this on.";
export const QWEN_NO_LOCK = "Qwen Code's own tools in a workspace need its sandbox on a Mac; here it works with Open Sourcebook's tools only.";
export const QWEN_LOCK_BROKE = "Qwen Code did not say it had started inside its sandbox, so the turn was stopped before it could use its own tools.";

/** The name of the turn's sandbox profile, and where Qwen Code looks for a profile by that name: in the folder it runs in. */
export const QWEN_LOCK_PROFILE = "opensourcebook";
export const qwenLockFile = (cwd: string) => join(cwd, ".qwen", `sandbox-macos-${QWEN_LOCK_PROFILE}.sb`);
/** What Qwen Code writes before it starts itself again inside the sandbox. */
const ENTERED_LOCK = `using macos seatbelt (profile: ${QWEN_LOCK_PROFILE})`;

/**
 * Its environment variables that would widen a run (trust every folder), or that decide about its sandbox in place of
 * the turn: `SANDBOX` makes it believe it is already inside one, `QWEN_SANDBOX` wins over the flag, and the others
 * change the profile, add a proxy command outside the sandbox, or build a container.
 */
const WIDENING_ENV = ["QWEN_CODE_TRUSTED_FOLDERS_PATH", "QWEN_SANDBOX", "SANDBOX", "SEATBELT_PROFILE", "QWEN_SANDBOX_PROXY_COMMAND", "QWEN_SANDBOX_NET", "QWEN_SANDBOX_IMAGE", "BUILD_SANDBOX", "QWEN_RUNTIME_DIR"];

/** The variable each of its providers reads its key from when its model's settings name none (its `DEFAULT_ENV_KEYS`). */
const QWEN_KEY_VARS: Record<string, string> = { openai: "OPENAI_API_KEY", "openai-responses": "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY", "vertex-ai": "GOOGLE_API_KEY" };

/**
 * Whether it can answer, as Qwen Code 0.29.4 decides it before a headless run, read from what it reads and only by
 * presence (its folder is `QWEN_HOME` when that is set, else `~/.qwen`):
 * - the provider named in its settings (`security.auth.selectedType`), else the one its environment names; none is
 *   signed out, as it refuses to start;
 * - Qwen's paid subscription: its own sign-in file (`subscription_credentials.json`) there and not empty;
 * - Qwen's own free sign-in: signed out, as Qwen ended it on 2026-04-15 and refuses it;
 * - a provider on a key (OpenAI-style, Anthropic, Gemini, Vertex AI): the variable its model's settings name
 *   (`modelProviders`), else the provider's usual one, set in the environment, in its settings' `env`, or in a `.env`
 *   file it reads (its folder's, `~/.env`), or a key in its settings (`security.auth.apiKey`), is a key; none is signed
 *   out, as it refuses then. Vertex AI without a key but with a project is signed in;
 * - any other provider is not known.
 * A `.env` file in a work folder is not looked at: its turns run in a folder of their own.
 */
export function qwenSignIn(env: NodeJS.ProcessEnv, home: string): SignInFound {
  const own = env.QWEN_HOME?.trim() ? resolve(env.QWEN_HOME.trim()) : join(home, ".qwen");
  const read = readSettings(join(own, "settings.json"));
  if ("broken" in read) return {};
  const settings = "read" in read ? read.read : {};
  const envFiles = [...new Set([join(own, ".env"), join(home, ".qwen", ".env"), join(home, ".env")])];
  const has = (name: string) => envSet(name, env) || textSetting(settings, ["env", name]) !== undefined || envFiles.some((file) => envFileSets(file, name));
  const way = textSetting(settings, ["security", "auth", "selectedType"]) ?? qwenWayFromEnv(has, env);
  if (!way) return { signedIn: false };
  if (way === "qwen-subscription") return { signedIn: filled(join(own, "subscription_credentials.json")) };
  if (way === "qwen-oauth") return { signedIn: false };
  const usual = QWEN_KEY_VARS[way];
  if (!usual) return {};
  const named = qwenModelKeyVar(settings, way);
  if (named) return has(named) ? { apiKey: true } : { signedIn: false };
  if (has(usual) || textSetting(settings, ["security", "auth", "apiKey"]) !== undefined) return { apiKey: true };
  if (way === "vertex-ai" && has("GOOGLE_CLOUD_PROJECT")) return { signedIn: true };
  return { signedIn: false };
}

/** The provider its environment names when its settings name none (its `getAuthTypeFromEnv`). */
function qwenWayFromEnv(has: (name: string) => boolean, env: NodeJS.ProcessEnv): string | undefined {
  if (has("QWEN_OAUTH")) return "qwen-oauth";
  const responses = env.OPENAI_WIRE_API?.trim().toLowerCase() === "responses";
  if (has("OPENAI_API_KEY") && (has("OPENAI_MODEL") || has("QWEN_MODEL")) && (has("OPENAI_BASE_URL") || responses)) return responses ? "openai-responses" : "openai";
  if (has("GEMINI_API_KEY") && has("GEMINI_MODEL")) return "gemini";
  if ((has("GOOGLE_API_KEY") || has("GOOGLE_CLOUD_PROJECT")) && has("GOOGLE_MODEL")) return "vertex-ai";
  if (has("ANTHROPIC_API_KEY") && has("ANTHROPIC_MODEL") && has("ANTHROPIC_BASE_URL")) return "anthropic";
  return undefined;
}

/** The variable the settings of its chosen model name for its key (`modelProviders`, matched by id and address); undefined when none does. */
function qwenModelKeyVar(settings: Record<string, unknown>, way: string): string | undefined {
  const model = textSetting(settings, ["model", "name"]);
  if (!model) return undefined;
  const address = textSetting(settings, ["model", "baseUrl"]);
  const lists = setting(settings, ["modelProviders"]);
  if (!lists || typeof lists !== "object") return undefined;
  const all = Object.entries(lists as Record<string, unknown>);
  // Its own provider's list first, then the others, as a model may be listed under a related one.
  const ordered = [...all.filter(([kind]) => kind === way), ...all.filter(([kind]) => kind !== way)];
  const entries = ordered.flatMap(([, list]) => (Array.isArray(list) ? list : [])).filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === "object");
  const match = entries.find((entry) => entry.id === model && (!address || entry.baseUrl === address)) ?? entries.find((entry) => entry.id === model);
  return match && typeof match.envKey === "string" && match.envKey.trim() ? match.envKey.trim() : undefined;
}

/** Where Qwen Code's own sandbox can hold a workspace: a Mac with the system's sandbox program. */
export function qwenLockHere(platform: NodeJS.Platform = process.platform, exists: (path: string) => boolean = existsSync): boolean {
  return platform === "darwin" && exists(SANDBOX_EXEC);
}

export function qwenAdapter(options: QwenOptions = {}): AgentAdapter {
  const name = options.bin ?? "qwen";
  const lockHere = options.sandboxExec ?? qwenLockHere(options.platform);
  // Looked for again at each check and turn, also where it installs itself when that is not on the PATH (./locate.ts).
  const where = () => programOf(name);
  return {
    id: "qwen",
    label: "Qwen Code",
    mark: marks.qwen,
    // Its own sign-in: `/auth` in its first run in a terminal.
    signIn: name,
    signInNeeded: true,
    // From its own install page (its README): a standalone install, or npm.
    install: {
      command: "curl -fsSL https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.sh | bash",
      windowsCommand: "irm https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation/install-qwen-standalone.ps1 | iex",
      url: "https://github.com/QwenLM/qwen-code#installation",
    },
    // Its own effort tiers (its `/effort`), lightest first.
    efforts: [
      { id: "low", label: "Low", weight: "light" },
      { id: "medium", label: "Medium", weight: "medium" },
      { id: "high", label: "High", weight: "high" },
      { id: "xhigh", label: "Extra high", weight: "max" },
      { id: "max", label: "Max", weight: "max" },
    ],
    // Its own sandbox, on a Mac: no key and no box.
    ...(lockHere ? { ownLock: { note: QWEN_OWN } } : {}),
    // Where its sandbox can't hold it, everything only when the person turns it on, with nothing holding it.
    open: { note: QWEN_OPEN },
    // Its models are the provider's the person set up, so none is listed: its own default is used.
    async info(): Promise<AgentInfo> {
      const version = await firstLine(where(), ["--version"]);
      if (version.missing || !version.text) return { installed: false };
      return { installed: true, version: version.text.replace(/^qwen(\s+code)?\s+v?/i, ""), ...qwenSignIn(options.env ?? process.env, options.home ?? homedir()), note: QWEN_NOTE };
    },
    run(spec: TurnSpec): RunningTurn {
      const bin = where();
      const locked = spec.workspace?.access === "full" && !!spec.workspace.own;
      // Its own tools only inside its own sandbox, or where the person turned its switch on: a workspace it can't be held
      // in is otherwise refused, never run loose.
      if (spec.workspace && !(locked && lockHere) && spec.workspace.access !== "open") return { done: Promise.resolve({ ok: false, problem: "error", detail: QWEN_NO_LOCK }), kill: () => undefined };
      const own = realpathSync(mkdtempSync(join(tmpdir(), "opensourcebook-qwen-")));
      const files = { mcp: join(own, "mcp.json"), systemPrompt: join(own, "system.md") };
      writeFileSync(files.mcp, JSON.stringify(qwenMcpConfig(spec), null, 2), { mode: 0o600 });
      // Its own instructions kept: Open Sourcebook's go on the command line, added to them.
      if (!spec.keepAgentPrompt) writeFileSync(files.systemPrompt, spec.systemPrompt, { mode: 0o600 });
      const settings = spec.effort && !qwenSystemSettingsInPlace() ? join(own, "settings.json") : undefined;
      if (settings) writeFileSync(settings, JSON.stringify(qwenEffortSettings(spec.effort!), null, 2), { mode: 0o600 });
      let env = qwenEnv(spec.keepAgentPrompt ? undefined : files.systemPrompt, process.env, settings);
      if (locked) {
        try {
          const state = { runtime: join(own, "runtime"), tmp: join(own, "tmp") };
          mkdirSync(state.runtime, { mode: 0o700 });
          mkdirSync(state.tmp, { mode: 0o700 });
          const lock = qwenLockFile(spec.cwd);
          mkdirSync(join(spec.cwd, ".qwen"), { recursive: true });
          writeFileSync(lock, qwenLockProfile({ bin, cwd: spec.cwd, own, reach: spec.workspace!.reach, connectorPort: spec.workspace!.connectorPort, env }));
          env = { ...env, ...qwenLockEnv(state) };
        } catch (error) {
          rmSync(own, { recursive: true, force: true });
          return { done: Promise.resolve({ ok: false, problem: "error", detail: `Qwen Code's sandbox profile could not be written (${(error as Error).message})` }), kill: () => undefined };
        }
      }
      const seen: QwenFacts = {};
      let killed = false;
      let lockBroke = false;
      let entered = false;
      const spawned = run(bin, qwenArgs(spec, files.mcp), {
        cwd: spec.cwd,
        stdin: slashSafe(spec.prompt),
        env,
        onLine: (line) => {
          // It says it entered the sandbox before it starts itself again inside, so before its first event: an event
          // without that is a run outside the sandbox, stopped here (a moment is left for the two streams to arrive).
          if (locked && !entered && !lockBroke) {
            setTimeout(() => {
              if (entered || lockBroke) return;
              lockBroke = true;
              stop(spawned.child);
            }, 250);
          }
          readQwenLine(line, seen, spec.onOwnTool);
        },
      });
      if (locked) {
        let said = "";
        spawned.child.stderr?.on("data", (chunk: string) => {
          if (entered) return;
          said = (said + chunk).slice(-2_000);
          if (said.includes(ENTERED_LOCK)) entered = true;
        });
      }
      const done = spawned.exited.then(({ code, stderr, missing }): TurnEnd => {
        rmSync(own, { recursive: true, force: true });
        if (missing) return { ok: false, problem: "agentMissing", detail: `${bin} was not found` };
        const facts = {
          ...(seen.model ? { model: seen.model } : {}),
          ...(seen.tokensIn !== undefined ? { tokensIn: seen.tokensIn } : {}),
          ...(seen.inputTokens !== undefined ? { inputTokens: seen.inputTokens } : {}),
          ...(seen.tokensOut !== undefined ? { tokensOut: seen.tokensOut } : {}),
          ...(seen.cacheReadTokens !== undefined ? { cacheReadTokens: seen.cacheReadTokens } : {}),
        };
        if (lockBroke || (locked && !entered && seen.status === "success")) return { ok: false, problem: "error", ...facts, detail: QWEN_LOCK_BROKE };
        if (killed) return { ok: false, problem: "stopped", ...facts };
        if (code === 0 && seen.status === "success") {
          const text = (seen.text ?? seen.result)?.trim();
          return { ok: true, ...(text ? { text } : {}), ...facts };
        }
        const words = `${seen.error ?? ""}\n${stderr}`;
        const problem = classifyQwen(words);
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

/**
 * The command line for one turn. The prompt goes on stdin. With a workspace held by its own lock, its sandbox is on and
 * its shell, file and web tools are approved; without one, every tool of its own is left out and nothing is approved.
 */
export function qwenArgs(spec: Pick<TurnSpec, "mcp" | "model" | "workspace" | "keepAgentPrompt" | "systemPrompt">, mcpConfig: string): string[] {
  const locked = spec.workspace?.access === "full" && !!spec.workspace.own;
  // Open (the person's switch): the same tools, approved, with no sandbox around them.
  const open = spec.workspace?.access === "open";
  return [
    "--output-format",
    "stream-json",
    "--safe-mode",
    "--approval-mode",
    locked || open ? "yolo" : "default",
    "--chat-recording",
    "false",
    ...(locked ? ["--sandbox", "sandbox-exec"] : []),
    "--mcp-config",
    mcpConfig,
    "--allowed-mcp-server-names",
    spec.mcp.name,
    "--exclude-tools",
    (locked || open ? QWEN_OWN_TOOLS.filter((tool) => !QWEN_WORK_TOOLS.includes(tool)) : QWEN_OWN_TOOLS).join(","),
    ...(spec.keepAgentPrompt ? ["--append-system-prompt", spec.systemPrompt] : []),
    ...(spec.model ? ["--model", spec.model] : []),
  ];
}

/**
 * The sandbox profile of a turn held by Qwen Code's own lock, which it reads from `.qwen/` in the turn's folder
 * (`qwenLockFile`): the same walls as the box (`seatbeltProfile`), with Qwen Code's own folder opened to read (its
 * settings and sign-in, which it reaches the way it always does), only the file its sign-in renews opened to write
 * there, and `.qwen/` in the turn's folder shut to writes, so nothing run in the turn can change the profile or leave
 * settings for a later one.
 */
export function qwenLockProfile(turn: { bin: string; cwd: string; own: string; reach?: Reach; connectorPort: number; env?: NodeJS.ProcessEnv; home?: string }): string {
  const env = turn.env ?? process.env;
  const home = turn.home ?? homedir();
  const qwenHome = env.QWEN_HOME || join(home, ".qwen");
  const walls = seatbeltProfile({
    workspace: turn.cwd,
    home,
    read: [...programReads(turn.bin, env.PATH, home), ...toolReads(env.PATH, home), ...toolkitReads, ...readsOf(turn.reach), qwenHome],
    write: [turn.own],
    own: [join(qwenHome, "oauth_creds.")],
    connectorPort: turn.connectorPort,
  });
  const quoted = join(realPath(turn.cwd), ".qwen").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return [walls, "; Qwen Code's own folder in the work folder holds this profile: read, never written.", `(deny file-write* (subpath "${quoted}"))`].join("\n");
}

/** What a turn held by its own lock adds to its environment: the profile's name, and its state and temporary files in the turn's own folder. */
export function qwenLockEnv(state: { runtime: string; tmp: string }): NodeJS.ProcessEnv {
  return { SEATBELT_PROFILE: QWEN_LOCK_PROFILE, QWEN_RUNTIME_DIR: state.runtime, TMPDIR: `${state.tmp}/`, TMP: state.tmp, TEMP: state.tmp };
}

/** Open Sourcebook's MCP server for the run, in the shape its MCP config takes. */
export function qwenMcpConfig(spec: Pick<TurnSpec, "mcp">): Record<string, unknown> {
  // Open Sourcebook's tools can take minutes (a render).
  return { mcpServers: { [spec.mcp.name]: { httpUrl: spec.mcp.url, headers: spec.mcp.headers, trust: true, timeout: 900_000 } } };
}

/**
 * The environment of a turn: the connector's own less Open Sourcebook's settings and anything that would widen it, with
 * its system prompt when Open Sourcebook's replaces its own, and the turn's effort settings as its system settings when
 * there are any.
 */
export function qwenEnv(systemPrompt: string | undefined, env: NodeJS.ProcessEnv = process.env, settings?: string): NodeJS.ProcessEnv {
  const base = agentEnv(env);
  for (const key of [...WIDENING_ENV, "QWEN_SYSTEM_MD"]) delete base[key];
  return { ...base, ...(systemPrompt ? { QWEN_SYSTEM_MD: systemPrompt } : {}), NO_COLOR: "1", ...(settings ? { QWEN_CODE_SYSTEM_SETTINGS_PATH: settings } : {}) };
}

/** The settings of a turn with an effort: only the effort, laid over the person's own. */
export function qwenEffortSettings(effort: string): Record<string, unknown> {
  return { model: { reasoningEffort: effort } };
}

/** Whether a system settings file of Qwen Code's is already in place (named, or at its own path), which a turn's own must not put aside. */
export function qwenSystemSettingsInPlace(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (path: string) => boolean = existsSync): boolean {
  if (env.QWEN_CODE_SYSTEM_SETTINGS_PATH) return true;
  const path = platform === "darwin" ? "/Library/Application Support/QwenCode/settings.json" : platform === "win32" ? "C:\\ProgramData\\qwen-code\\settings.json" : "/etc/qwen-code/settings.json";
  return exists(path);
}

interface QwenFacts {
  model?: string;
  /** The words it has said since its last tool call: its last words when the turn ends. */
  text?: string;
  /** Its last words, from the result event. */
  result?: string;
  status?: "success" | "error";
  error?: string;
  tokensIn?: number;
  inputTokens?: number;
  tokensOut?: number;
  cacheReadTokens?: number;
}

/** One line of `qwen --output-format stream-json`: a `system` start, `assistant` and `user` messages, and one `result`. */
export function readQwenLine(line: string, seen: QwenFacts, onOwnTool?: (what: string) => void): void {
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  // A sub-agent's messages carry the call they belong to; only the main agent's words are the turn's.
  if (typeof event.parent_tool_use_id === "string") return;
  if (event.type === "system" && event.subtype === "init" && typeof event.model === "string") seen.model = event.model;
  if (event.type === "assistant") {
    const message = (event.message ?? {}) as { model?: unknown; content?: unknown };
    if (typeof message.model === "string") seen.model = message.model;
    const parts = Array.isArray(message.content) ? (message.content as Array<Record<string, unknown>>) : [];
    const words = parts.flatMap((part) => (part?.type === "text" && typeof part.text === "string" ? [part.text] : [])).join("");
    if (words) seen.text = words;
    // Its own tools (not Open Sourcebook's, which come as mcp__…): each call, as it makes it.
    if (onOwnTool) {
      for (const part of parts) {
        if (part?.type === "tool_use" && typeof part.name === "string" && !part.name.startsWith("mcp__")) onOwnTool(ownToolLine(part.name, (part.input ?? {}) as Record<string, unknown>));
      }
    }
    // Words beside a tool call come before its work: not the turn's last words.
    if (parts.some((part) => part?.type === "tool_use")) seen.text = undefined;
  }
  if (event.type === "result") {
    seen.status = event.subtype === "success" && event.is_error !== true ? "success" : "error";
    if (typeof event.result === "string") seen.result = event.result;
    const error = (event.error ?? {}) as { message?: unknown };
    if (typeof error.message === "string" && error.message.trim()) seen.error = error.message;
    else if (seen.status === "error" && typeof event.result === "string" && event.result.trim()) seen.error = event.result;
    const usage = (event.usage ?? {}) as Record<string, unknown>;
    const num = (key: string) => (typeof usage[key] === "number" && Number.isFinite(usage[key] as number) ? (usage[key] as number) : undefined);
    const input = num("input_tokens");
    const cached = num("cache_read_input_tokens");
    if (input !== undefined) {
      seen.tokensIn = input;
      seen.inputTokens = input - (cached ?? 0);
    }
    if (cached !== undefined) seen.cacheReadTokens = cached;
    if (num("output_tokens") !== undefined) seen.tokensOut = num("output_tokens");
  }
}

/** Why a turn failed, from its own words. */
export function classifyQwen(said: string): Problem {
  if (/quota|rate limit|usage limit|too many requests|insufficient balance|\b429\b/i.test(said)) return "agentLimit";
  if (/no auth type is selected|not (signed|logged) in|unauthori[sz]ed|invalid api key|api key (is )?(missing|not set)|authentication|\b401\b/i.test(said)) return "agentSignedOut";
  return "error";
}
