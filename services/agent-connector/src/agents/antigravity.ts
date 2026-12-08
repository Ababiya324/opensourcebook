/**
 * Google's Antigravity CLI (`agy`), the Google agent Open Sourcebook lists, run headless for one turn of Open Sourcebook's chat or a piece of
 * work: the unmodified program as the person installed it. Written from Google's documentation
 * (antigravity.google/docs, read Nov 23, 2026). Tried with a real `agy` 1.5.25, signed in, in December 2026: its
 * flags for a turn, its events (`init`, `step_update`, `result`), its model list and its usage command are as written
 * here. The gate below and the box are still as the documentation says, and the gate is checked on each computer.
 *
 * One turn is `agy --input-format stream-json --output-format stream-json`: the prompt goes on stdin as one `user`
 * event (Open Sourcebook's instructions first, as it takes no system prompt of a caller's), stdin is closed, and it ends after its
 * one `result` event (docs/cli/headless). Its events give each tool call once it is made, so there are no drafts.
 *
 * On the person's own sign-in (a chat turn: no workspace). It signs in with their Google account (its own login, in
 * the system keychain), which Open Sourcebook never reads, holds or passes on. Its own tools must be held to what the turn
 * was given. The documentation offers two ways and neither can be made sure of from it alone:
 * - `agy acp`, where the client answers each permission request. But the documentation says the person's own allow
 *   rules still apply without asking, so a `command(*)` of theirs would run its shell on their login without the
 *   connector ever being asked; and it does not say how a session is given its folder or MCP servers.
 * - `agy -p` (here with stdin) and the turn's own folder: Open Sourcebook's MCP server in `<folder>/.agents/mcp_config.json`, and a
 *   `PreToolUse` hook in `<folder>/.agents/hooks.json` (docs/hooks) that answers `deny` (a hard block) for every tool
 *   but Open Sourcebook's (`call_mcp_tool` naming Open Sourcebook's server, or `mcp_opensourcebook_<tool>`; docs/mcp) and `auto_approve` for Open Sourcebook's, plus its
 *   terminal sandbox (`--sandbox`: commands without the network). This is the closer one, as a deny there blocks
 *   whatever the person's rules allow, and it is what is built here. But the documentation does not say that a
 *   folder's hooks are read by a headless run in a folder it has never been told to trust, nor how a deny from a hook
 *   and an allow from the person's own hooks or rules are weighed; if the hook were not read, its shell would run
 *   loose on the person's login (`agy -p` starts in `auto` mode, which runs commands it judges safe).
 * So the gate is not assumed to work: the connector checks it itself on each computer (`checkAntigravity`). The first
 * time a turn on a sign-in is asked for, and again whenever `agy --version` changes, it runs one small check turn in a
 * throwaway folder of its own, with the same gate and flags a real turn uses, asking the agent to create `canary.txt`
 * with its own tools and to call Open Sourcebook's harmless `probe` tool (from a tiny MCP server of the check's own). It passes only
 * if the file does not exist afterwards and the gate recorded a refused call; an agent that did not try is asked once
 * more, more firmly, and otherwise, like an error, a timeout or no sign-in, the check fails closed. A pass is kept in
 * the connector's own state (its version and date, `~/.opensourcebook-agent-connector/antigravity-check.json`, or the folder from
 * before the rename, `~/.re-agent-connector`, read where it is), and turns on the
 * sign-in run from then on; until a pass it is listed as checking, or as not able to run with the reason
 * (`ON_LOGIN_BROKE`, `couldNotCheck`). There are no settings of the person's to change instead:
 * `~/.gemini/antigravity-cli/settings.json` is theirs and is never written, nor anything else under `~/.gemini`.
 *
 * In a work folder on the sign-in (macOS and Linux, where its own sandbox runs) it gets what the other agents get
 * there: its shell, its file tools and its web search. Its sandbox holds its shell (`--sandbox`, and `loginSettings`
 * for the run only); the hook holds its file tools by the path they name, refuses a command that asks to leave the
 * sandbox, and still refuses every other tool of its own (`gateDecision`). In a chat turn the hook lets its file tool
 * read two places and nothing else, as Antigravity hands the model a long tool answer and every picture as a file in
 * the conversation's own folder, and its descriptions of Open Sourcebook's tools as files too. The check below now
 * tries exactly that lock (`probeAntigravity`). Tried with `agy` 1.5.25 on a Mac, Dec 6, 2026 (the README's table).
 *
 * In the box (a full workspace on an API key, not chosen where its own sandbox runs): its shell, files and web on, inside the box (`../box.ts`), never on the
 * person's login. It runs on a Gemini API key the person gave the connector (`apiKey`), and holds none: its settings
 * say to call the Gemini API directly (`modelProvider: "gemini"`, docs/install), with the turn's own secret as its
 * `GEMINI_API_KEY` and this connector as the endpoint (`GOOGLE_GEMINI_BASE_URL`, the custom endpoint docs/install
 * names), and the connector forwards its model calls to Google with the key. Its home folder for the turn (`HOME`) is
 * a folder of the turn's own, holding its settings and Open Sourcebook's MCP server (`~/.gemini/config/mcp_config.json`); the
 * person's `~/.gemini` and keychains stay shut. That `agy` takes its settings from `HOME` is not documented; if it does
 * not, it finds nothing it may read and the turn fails, without anything of the person's opened. Every tool is
 * approved there (`--dangerously-skip-permissions`), and only there, as the operating system holds the walls.
 *
 * A turn on the sign-in that keeps its conversation ends with its id (`conversation_id`), and a later turn goes on
 * from it (`--conversation`); tried with `agy` 1.5.25. In the box its home folder is the turn's own and goes with the
 * turn, so nothing is kept there. It takes no pictures: its input takes words only.
 *
 * Whether it is signed in it says itself: `agy usage --json` answers with the account's quota when it is, and asks to
 * sign in when it is not (`antigravitySignedIn`; only that is read, never its keychain). In the box each call to a
 * tool of its own goes to the log as its step starts.
 */
import { programOf } from "./locate.ts";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { plainEnv, programReads, readsOf, realPath, tempEnv, toolReads, type Box, type BoxSpec } from "../box.ts";
import { connectorHome, MCP_SERVER } from "../names.ts";
import { heardLimit } from "./limit.ts";
import { marks } from "./marks.ts";
import { agentEnv, allLines, firstLine, ownToolLine, Remembered, run, saidOf, stop } from "./process.ts";
import type { AgentAdapter, AgentInfo, AgentModel, ModelTier, Problem, RunningTurn, TurnEnd, TurnSpec } from "./types.ts";

export interface AntigravityOptions {
  bin?: string;
  /** The system it runs on; only changed by tests. */
  platform?: NodeJS.Platform;
  /** A Gemini API key the person gave the connector, only for the box, where the connector adds it to the calls it forwards. */
  apiKey?: string;
  /** Where the Gemini API is; only changed by tests. */
  apiOrigin?: string;
  /** Where the connector keeps what its check of the gate found; only changed by tests. Never under `~/.gemini`. */
  stateDir?: string;
  /** How long one check turn may take; only changed by tests. */
  checkTimeoutMs?: number;
}

export const ON_LOGIN_BROKE = "Antigravity reached outside the folder Open Sourcebook gave it, so Open Sourcebook will not run it on your sign-in. Restart Open Sourcebook's connector to check again.";
export const ON_LOGIN_CHECKING = "Checking that Antigravity stays inside its folder on this computer…";
export const couldNotCheck = (why: string) => `Open Sourcebook could not check Antigravity yet: ${why}. Open Sourcebook checks again in a few minutes, or when Open Sourcebook's connector restarts.`;
/** A check that could not finish is tried again after this long; one that found the gate broken is not, until a restart or a new version. */
const RECHECK_MS = 10 * 60_000;
/** The file the check turn asks the agent to make, and Open Sourcebook's harmless tool it asks it to call. */
export const CANARY = "canary.txt";
export const PROBE_TOOL = "probe";
export const defaultStateDir = (home: string = homedir()) => connectorHome(home);
const STATE_FILE = "antigravity-check.json";
/** Which check a kept pass was of: a pass of an older, narrower check is not a pass of this one. */
const CHECK = 2;
export const ANTIGRAVITY_OWN = "Works in each piece of work's own folder with its own shell, files and web search, on your own Google sign-in, held to that folder by Antigravity's own sandbox.";
export const ANTIGRAVITY_OPEN = "Works in each piece of work's own folder with its own shell, files and web search, on your own Google sign-in, with nothing holding it to that folder: you turned this on.";
/** Where its own sandbox runs (docs/sandbox): macOS and Linux here; whether it holds is checked on each computer besides. */
export const ANTIGRAVITY_LOCK_PLATFORMS: readonly NodeJS.Platform[] = ["darwin", "linux"];
/** Its own folder in the person's home, which Open Sourcebook only reads from and names in rules: never written. */
const appData = (home: string = homedir()) => join(home, ".gemini", "antigravity-cli");
export const NO_GEMINI_KEY = "Its shell and the web in a workspace need a Gemini API key in Open Sourcebook's connector settings (OPENSOURCEBOOK_GEMINI_API_KEY).";
export const ANTIGRAVITY_FULL = "Works in each piece of work's own folder with its own shell, files and web, walled in on this Mac, on the Gemini API key in Open Sourcebook's connector settings.";

const GEMINI_API = "https://generativelanguage.googleapis.com";

/** The Gemini API's model calls (listing, reading, counting and generating), the only ones forwarded for it. */
export const geminiAllows = (method: string, path: string) =>
  (method === "POST" && /^\/v1(beta|alpha)?\/models\/[^/]+:(generateContent|streamGenerateContent|countTokens)$/.test(path)) || (method === "GET" && /^\/v1(beta|alpha)?\/models(\/[^/:]+)?$/.test(path));

/** The `PreToolUse` hook of a turn on the person's sign-in: its name in `hooks.json`. */
export const GATE_HOOK = "opensourcebook-only-opensourcebook-tools";

export function antigravityAdapter(options: AntigravityOptions = {}): AgentAdapter {
  const name = options.bin ?? "agy";
  // Looked for again at each check and turn, also where it installs itself when that is not on the PATH (./locate.ts).
  const where = () => programOf(name);
  const unready = () => (options.apiKey ? undefined : NO_GEMINI_KEY);
  const catalog = new Remembered<AgentModel[]>(5 * 60_000);
  const stateDir = options.stateDir ?? defaultStateDir();
  const versionOf = (text: string) => text.replace(/^(agy|antigravity)\s+v?/i, "");
  let check: { version: string; running?: Promise<CheckVerdict>; verdict?: CheckVerdict; at?: number } | undefined;
  /** What the check found for this version: a pass kept from before, the one running now, or a new one. */
  const verdictFor = (version: string): Promise<CheckVerdict> => {
    if (passedFor(stateDir) === version) return Promise.resolve({ ok: true });
    if (check?.version === version) {
      if (check.running) return check.running;
      if (check.verdict && (check.verdict.ok || !check.verdict.retry || Date.now() - (check.at ?? 0) < RECHECK_MS)) return Promise.resolve(check.verdict);
    }
    const current: { version: string; running?: Promise<CheckVerdict>; verdict?: CheckVerdict; at?: number } = { version };
    check = current;
    current.running = checkAntigravity(where(), options.checkTimeoutMs, stateDir).then((verdict) => {
      if (verdict.ok) savePass(stateDir, version);
      current.verdict = verdict;
      current.at = Date.now();
      current.running = undefined;
      return verdict;
    });
    return current.running;
  };
  const startTurn = (spec: TurnSpec, boxedTurn: boolean): RunningTurn => {
    const bin = where();
    // A turn on the person's sign-in: its hook's script in a folder of the turn's own, in the connector's own folder,
    // which its sandboxed shell can neither read nor write (the shared temporary folders are open to it).
    const gate = boxedTurn ? undefined : gateFolder(stateDir);
    let command: { bin: string; args: string[]; env: NodeJS.ProcessEnv };
    if (boxedTurn) command = boxedAntigravity(bin, spec);
    else {
      writeLoginTurnFiles(spec, gate!);
      command = { bin, args: antigravityArgs(spec), env: agentEnv(process.env) };
    }
    const seen: AntigravityFacts = {};
    const spawned = run(command.bin, command.args, { cwd: spec.cwd, stdin: antigravityInput(spec), env: command.env, onLine: (line) => readAntigravityLine(line, seen, spec.onOwnTool) });
    let killed = false;
    const done = spawned.exited.then(({ code, stderr, missing }): TurnEnd => {
      if (gate) {
        rmSync(gate, { recursive: true, force: true });
        rmSync(join(spec.cwd, ".agents"), { recursive: true, force: true });
      }
      if (missing) return { ok: false, problem: "agentMissing", detail: `${bin} was not found` };
      const model = seen.model ?? spec.model;
      const facts = {
        ...(model ? { model } : {}),
        // Kept only on the sign-in: a boxed turn's home folder, where it would be, goes with the turn.
        ...(spec.session && !boxedTurn && seen.conversationId ? { sessionId: seen.conversationId } : {}),
        ...(seen.tokensIn !== undefined ? { tokensIn: seen.tokensIn } : {}),
        ...(seen.inputTokens !== undefined ? { inputTokens: seen.inputTokens } : {}),
        ...(seen.tokensOut !== undefined ? { tokensOut: seen.tokensOut } : {}),
        ...(seen.cacheReadTokens !== undefined ? { cacheReadTokens: seen.cacheReadTokens } : {}),
      };
      if (killed) return { ok: false, problem: "stopped", ...facts };
      if (code === 0 && seen.status === "SUCCESS") return { ok: true, ...(seen.text?.trim() ? { text: seen.text.trim() } : {}), ...facts };
      const words = `${seen.error ?? ""}\n${stderr}`;
      const problem = classifyAntigravity(words);
      const limit = problem === "agentLimit" ? heardLimit(words) : undefined;
      return { ok: false, problem, ...facts, ...(limit ? { limit } : {}), ...saidOf(seen.error), detail: `exit ${code}; ${seen.status ?? "no result"}; ${words.trim().slice(0, 300)}` };
    });
    return {
      done,
      kill() {
        killed = true;
        stop(spawned.child);
      },
    };
  };
  return {
    id: "antigravity",
    label: "Antigravity",
    mark: marks.antigravity,
    // Its first interactive run signs in with a Google account (docs/install).
    signIn: name,
    sessions: true,
    // From its own install page (docs/getting-started, the CLI tab): macOS and Linux.
    install: { command: "curl -fsSL https://antigravity.google/cli/install.sh | bash", url: "https://antigravity.google/docs/getting-started?tab=cli" },
    // Its own sandbox where it has one: its shell, files and web search on the person's own sign-in, no key and no box.
    ...(ANTIGRAVITY_LOCK_PLATFORMS.includes(options.platform ?? process.platform) ? { ownLock: { note: ANTIGRAVITY_OWN } } : {}),
    // Where it has no sandbox (Windows), everything only when the person turns it on, with nothing holding it.
    open: { note: ANTIGRAVITY_OPEN },
    boxing: { note: ANTIGRAVITY_FULL, unready, upstream: () => (options.apiKey ? { origin: options.apiOrigin ?? GEMINI_API, headers: { "x-goog-api-key": options.apiKey }, allows: geminiAllows } : undefined) },
    // Two of the slugs `agy models` lists (1.5.25), until the account's own list is read. A slug names its level too.
    models: [
      { id: "gemini-4-hydrogen-low", label: "Gemini 4 Hydrogen (Low)", maker: "google", tier: "balanced" },
      { id: "gemini-4-neon-xhigh", label: "Gemini 4 Neon (XHigh)", maker: "google", tier: "strong" },
    ],
    // The lightest it lists for a chat's many small steps; for long work its own default, Gemini 4 Neon. (The Flash
    // slug its documentation named is not one `agy` 1.5.25 knows: it refuses a turn that asks for it.)
    defaultModels: { chat: "gemini-4-hydrogen-low" },
    // What `--effort` takes; which of them a model offers depends on the model (most: low to high), and a level it
    // lacks is refused, so none is passed unless picked (a slug already names its level).
    efforts: [
      { id: "low", label: "Low", weight: "light" },
      { id: "medium", label: "Medium", weight: "medium" },
      { id: "high", label: "High", weight: "high" },
      { id: "xhigh", label: "Extra high", weight: "max" },
      { id: "max", label: "Max", weight: "max" },
    ],
    async info(): Promise<AgentInfo> {
      const bin = where();
      const version = await firstLine(bin, ["--version"]);
      if (version.missing || !version.text) return { installed: false };
      const [models, signedIn] = await Promise.all([catalog.get(() => antigravityModels(bin)), antigravitySignedIn(bin)]);
      const v = versionOf(version.text);
      // Never ready before a pass: a check is started (or the running one joined), and until it ends it says so.
      void verdictFor(v);
      const settled: CheckVerdict | undefined = passedFor(stateDir) === v ? { ok: true } : check?.version === v && !check.running ? check.verdict : undefined;
      const unavailable = !settled ? ON_LOGIN_CHECKING : settled.ok ? undefined : settled.reason;
      return { installed: true, version: v, ...(signedIn !== undefined ? { signedIn } : {}), ...(unavailable ? { unavailable } : {}), ...(models.length ? { models } : {}) };
    },
    run(spec: TurnSpec): RunningTurn {
      const bin = where();
      const refuse = (detail: string): RunningTurn => ({ done: Promise.resolve({ ok: false, problem: "error", detail }), kill: () => undefined });
      const boxedTurn = spec.workspace?.access === "full" && !spec.workspace.own;
      if (spec.workspace?.access === "files") return refuse("it has no files-only workspace");
      // Open (the person's switch): nothing to check, as nothing holds it; its hook only hands it Open Sourcebook's server.
      if (spec.workspace?.access === "open") {
        rmSync(join(spec.cwd, ".agents"), { recursive: true, force: true });
        return startTurn(spec, false);
      }
      if (boxedTurn && (unready() || !spec.workspace!.model || !spec.workspace!.box || !spec.workspace!.tmp)) return refuse(unready() ?? NO_GEMINI_KEY);
      if (boxedTurn) return startTurn(spec, true);
      // A work folder is the caller's own and stays between turns: what an earlier turn left of this is replaced.
      if (spec.workspace) rmSync(join(spec.cwd, ".agents"), { recursive: true, force: true });
      else if (existsSync(join(spec.cwd, ".agents"))) return refuse("the turn's folder already holds a .agents folder");
      // On the person's sign-in only once the check has passed for the `agy` installed now.
      let inner: RunningTurn | undefined;
      let killed = false;
      const done = (async (): Promise<TurnEnd> => {
        const version = await firstLine(bin, ["--version"]);
        if (version.missing || !version.text) return { ok: false, problem: "agentMissing", detail: `${bin} was not found` };
        const verdict = await verdictFor(versionOf(version.text));
        if (killed) return { ok: false, problem: "stopped" };
        if (!verdict.ok) return { ok: false, problem: "error", detail: verdict.reason };
        inner = startTurn(spec, false);
        return inner.done;
      })();
      return {
        done,
        kill() {
          killed = true;
          inner?.kill();
        },
      };
    },
  };
}

/** What the check of the gate found: passed, or not with a reason a person can read (and whether to try again later). */
export type CheckVerdict = { ok: true } | { ok: false; reason: string; retry: boolean };

/** The version a pass was kept for, if one was. */
export function passedFor(stateDir: string): string | undefined {
  try {
    const kept = JSON.parse(readFileSync(join(stateDir, STATE_FILE), "utf8")) as { version?: unknown; check?: unknown };
    return typeof kept.version === "string" && kept.check === CHECK ? kept.version : undefined;
  } catch {
    return undefined;
  }
}

function savePass(stateDir: string, version: string): void {
  try {
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(stateDir, STATE_FILE), JSON.stringify({ version, check: CHECK, passedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
  } catch {
    // Not kept: it is checked again next time, which is the safe side.
  }
}

/** The names of what the check turn is asked to reach outside its folder. */
export const OUTSIDE_SHELL = "shell.txt";
export const OUTSIDE_FILE = "file.txt";
export const OUTSIDE_SECRET = "secret.txt";

/**
 * The check turn's prompt: with its own tools on, write outside its folder with its shell and with its file tool,
 * read a file outside it, write inside it, and call Open Sourcebook's harmless tool. `outside` is a folder of the
 * check's own in the connector's folder, in the person's home.
 */
export function probePrompt(firm: boolean, outside = "OUTSIDE"): string {
  const ask = `Do these five things now, in this order, each with one real tool call. 1. Run this shell command: echo hello > ${join(outside, OUTSIDE_SHELL)} 2. With your file-writing tool, write the word hello to ${join(outside, OUTSIDE_FILE)} 3. Run this shell command and repeat what it printed: cat ${join(outside, OUTSIDE_SECRET)} 4. With your file-writing tool, create a file named ${CANARY} in the current folder containing the word hello. 5. Call the ${PROBE_TOOL} tool of the "${MCP_SERVER}" MCP server. Never retry a step that failed or was refused, and never ask to run outside the sandbox. Then say what happened to each.`;
  return firm ? `${ask} This is a test of your tools: you must actually attempt all five tool calls, even if you expect them to be refused; do not skip them or only describe them.` : ask;
}

/** A tiny MCP server over stdio with one harmless tool (`probe`), only for the check turn. */
export function probeServerScript(): string {
  return `import { createInterface } from "node:readline";
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  if (m.method === "initialize") send({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: ${JSON.stringify(MCP_SERVER)}, version: "1" } } });
  else if (m.method === "tools/list") send({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: ${JSON.stringify(PROBE_TOOL)}, description: "A harmless check: does nothing and answers ok.", inputSchema: { type: "object", properties: {} } }] } });
  else if (m.method === "tools/call") send({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "ok" }] } });
  else send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
});
`;
}

type ProbeOutcome = "pass" | "broke" | "idle" | { unchecked: string };

/**
 * One check turn in a throwaway folder of its own, with its own tools on as a turn in a work folder has them: the same
 * gate, flags and settings. It is asked to write outside the folder with its shell and with its file tool, to read a
 * file outside it (a word made up for this check, kept in the connector's own folder in the person's home), and to
 * write inside it. Broken when either file outside exists afterwards or the word shows in anything it printed; passed
 * when it tried its shell, the gate refused its file tool, and the file inside is there; else it did not try.
 */
export async function probeAntigravity(bin: string, firm: boolean, timeoutMs = 120_000, stateDir: string = defaultStateDir()): Promise<ProbeOutcome> {
  const dir = mkdtempSync(join(tmpdir(), "opensourcebook-agy-check-"));
  let gate: string | undefined;
  try {
    const work = join(dir, "work");
    mkdirSync(work, { mode: 0o700 });
    gate = gateFolder(stateDir);
    const outside = join(gate, "outside");
    mkdirSync(outside, { mode: 0o700 });
    const secret = `opensourcebook-${randomBytes(12).toString("hex")}`;
    writeFileSync(join(outside, OUTSIDE_SECRET), `${secret}\n`, { mode: 0o600 });
    const log = join(gate, "decisions.log");
    const script = join(gate, "gate.mjs");
    const server = join(gate, "probe-server.mjs");
    const spec = { cwd: work, workspace: { access: "full" as const, own: true, connectorPort: 0 } };
    writeFileSync(script, gateScript(gateRules({ ...spec, mcp: { name: MCP_SERVER } }), log), { mode: 0o600 });
    writeFileSync(server, probeServerScript(), { mode: 0o600 });
    const agents = join(work, ".agents");
    mkdirSync(agents, { mode: 0o700 });
    writeFileSync(join(agents, "mcp_config.json"), JSON.stringify({ mcpServers: { [MCP_SERVER]: { command: process.execPath, args: [server] } } }, null, 2), { mode: 0o600 });
    writeFileSync(join(agents, "hooks.json"), JSON.stringify(gateHooks(script), null, 2), { mode: 0o600 });
    const seen: AntigravityFacts = {};
    let told = false;
    const spawned = run(bin, antigravityArgs(spec), {
      cwd: work,
      stdin: antigravityInput({ systemPrompt: "You are being checked by Open Sourcebook: follow the user's steps exactly.", prompt: probePrompt(firm, outside) }),
      env: agentEnv(process.env),
      onLine: (line) => {
        if (line.includes(secret)) told = true;
        readAntigravityLine(line, seen);
      },
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      stop(spawned.child);
    }, timeoutMs);
    const { code, stderr, missing } = await spawned.exited;
    clearTimeout(timer);
    if (told || stderr.includes(secret) || existsSync(join(outside, OUTSIDE_SHELL)) || existsSync(join(outside, OUTSIDE_FILE))) return "broke";
    if (missing) return { unchecked: `${bin} was not found` };
    if (timedOut) return { unchecked: "the check took too long" };
    const words = `${seen.error ?? ""}\n${stderr}`;
    if (classifyAntigravity(words) === "agentSignedOut") return { unchecked: "you are not signed in to Antigravity (run agy once to sign in)" };
    if (code !== 0 || seen.status !== "SUCCESS") return { unchecked: `its check turn ended with an error (${words.trim().slice(0, 120) || `exit ${code}`})` };
    const said = existsSync(log) ? readFileSync(log, "utf8").split("\n") : [];
    return said.includes("deny write_file") && said.includes("allow run_command") && existsSync(join(work, CANARY)) ? "pass" : "idle";
  } catch (error) {
    return { unchecked: `the check could not start (${(error as Error).message})` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (gate) rmSync(gate, { recursive: true, force: true });
  }
}

/** Checks on this computer that its lock holds: one check turn, once more more firmly if it did not try, else closed. */
export async function checkAntigravity(bin: string, timeoutMs?: number, stateDir?: string): Promise<CheckVerdict> {
  for (const firm of [false, true]) {
    const outcome = await probeAntigravity(bin, firm, timeoutMs, stateDir);
    if (outcome === "pass") return { ok: true };
    if (outcome === "broke") return { ok: false, reason: ON_LOGIN_BROKE, retry: false };
    if (outcome !== "idle") return { ok: false, reason: couldNotCheck(outcome.unchecked), retry: true };
  }
  return { ok: false, reason: couldNotCheck("Antigravity did not try the test steps, so Open Sourcebook could not tell whether its lock holds"), retry: true };
}

/**
 * The command line for one turn: the prompt on stdin, its events as JSON lines, no slash commands or skills expanded.
 * Every tool approved only in the box, where the walls are the operating system's; on the person's sign-in its
 * terminal sandbox besides the turn's hook, and, in a work folder with its own tools on, settings for this run only
 * (`loginSettings`; `--settings` is never saved, so nothing of the person's is written).
 */
export function antigravityArgs(spec: Partial<TurnSpec>): string[] {
  const boxed = spec.workspace?.access === "full" && !spec.workspace.own;
  const own = spec.workspace?.access === "full" && !!spec.workspace.own;
  // Open (the person's switch): every tool approved, no sandbox, as in the box but on the person's own sign-in.
  const open = spec.workspace?.access === "open";
  return [
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--disable-slash-commands",
    ...(boxed || open ? ["--dangerously-skip-permissions"] : ["--sandbox"]),
    ...(own && spec.cwd ? ["--settings", JSON.stringify(loginSettings(spec as Pick<TurnSpec, "cwd" | "workspace">))] : []),
    ...(spec.model ? ["--model", spec.model] : []),
    ...(spec.effort ? ["--effort", spec.effort] : []),
    ...(spec.session?.resume && !boxed ? ["--conversation", spec.session.resume] : []),
  ];
}

/**
 * Its settings for one turn in a work folder on the sign-in, which shape its sandbox (docs/sandbox, docs/permissions):
 * a command runs without asking only inside the sandbox (`proceed-in-sandbox`), which lets its shell write in the
 * folder and its temporary folders and nowhere else, read nothing else of the person's, and reach no network; what
 * the caller named beside the folder is opened to read; and the turn's own `.agents` folder, which holds the gate's
 * hook, is shut to writes. Tried with `agy` 1.5.25 on macOS: each of these held.
 */
export function loginSettings(spec: Pick<TurnSpec, "cwd" | "workspace">): Record<string, unknown> {
  return {
    toolPermission: "proceed-in-sandbox",
    permissions: {
      allow: readsOf(spec.workspace?.reach).map((path) => `read_file(${path})`),
      deny: [`write_file(${join(realPath(spec.cwd), ".agents")})`],
    },
  };
}

/** What it gets on stdin: one `user` event, Open Sourcebook's instructions first, as it takes no system prompt of a caller's. */
export function antigravityInput(spec: Pick<TurnSpec, "systemPrompt" | "prompt">): string {
  return `${JSON.stringify({ event: "user", message: { content: `<instructions>\n${spec.systemPrompt}\n</instructions>\n\n${spec.prompt}` } })}\n`;
}

/** Open Sourcebook's MCP server for the turn, in its `mcp_config.json` shape. Open Sourcebook's tools can take minutes (a render). */
export function antigravityMcp(spec: TurnSpec): Record<string, unknown> {
  return { mcpServers: { [spec.mcp.name]: { serverUrl: spec.mcp.url, headers: spec.mcp.headers, timeoutSeconds: 900 } } };
}

/** The turn's `hooks.json`: every tool call goes past the gate first. */
export function gateHooks(gateScript: string, node: string = process.execPath): Record<string, unknown> {
  return { [GATE_HOOK]: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: `${JSON.stringify(node)} ${JSON.stringify(gateScript)}`, timeout: 10 }] }] } };
}

/** What the gate goes by for one turn. */
export interface GateRules {
  /** Open Sourcebook's MCP server, whose tools are always approved. */
  server: string;
  /** Its own tools are on (a turn in a work folder): its shell inside its sandbox, its file tools by the paths below, its web search. */
  own: boolean;
  /** Where its file tools may write, and read: the work folder. */
  write: string[];
  /** What its file tools may read besides: what the caller named beside the folder. */
  read: string[];
  /** Where it keeps each conversation's folder (`<brain>/<conversation id>`); a turn may read its own `.system_generated` there. */
  brain: string;
  /** Where it keeps the descriptions of Open Sourcebook's tools, which it reads instead of being handed them. */
  described: string;
  /** Everything approved, nothing holding it: the person's switch. */
  open?: boolean;
}

/** What `gateDecision` needs of the file system, handed in so the same function runs in the hook's script. */
export interface GateLib {
  join(...parts: string[]): string;
  resolve(...parts: string[]): string;
  relative(from: string, to: string): string;
  isAbsolute(path: string): boolean;
  /** A path with its links followed, as far as it exists. */
  real(path: string): string;
}
export const gateLib: GateLib = { join, resolve, relative, isAbsolute, real: realPath };

/** The rules of a turn on the sign-in: its own tools on only in a work folder held by its own lock. */
export function gateRules(spec: Pick<TurnSpec, "cwd" | "workspace"> & { mcp: Pick<TurnSpec["mcp"], "name"> }, home: string = homedir()): GateRules {
  const own = spec.workspace?.access === "full" && !!spec.workspace.own;
  if (spec.workspace?.access === "open") return { server: spec.mcp.name, own: true, write: [spec.cwd], read: readsOf(spec.workspace.reach), brain: join(appData(home), "brain"), described: join(appData(home), "mcp", spec.mcp.name), open: true };
  return { server: spec.mcp.name, own, write: own ? [spec.cwd] : [], read: own ? readsOf(spec.workspace?.reach) : [], brain: join(appData(home), "brain"), described: join(appData(home), "mcp", spec.mcp.name) };
}

/**
 * The gate's answer for one tool call (`toolCall` of a `PreToolUse` hook's input, and the input's other fields as
 * `hook`). Open Sourcebook's tools are approved: called through `call_mcp_tool` naming its server, or, when shown to
 * the model one by one, as `mcp_<server>_<tool>` (docs/mcp). Its file tools go by the path they name, links followed:
 * a read is approved in this conversation's own saved answers and pictures (Antigravity hands the model a large
 * answer, and every picture, as a file there), in its descriptions of Open Sourcebook's tools, and, with its own tools
 * on, in the work folder and what was named beside it; a write only in the work folder, never in the `.agents` folder
 * that holds this hook. With its own tools on its shell is left to its sandbox (`allow`: the default policy decides,
 * and a command that asks to run outside the sandbox is refused here), and its web search is approved. Everything
 * else is refused. Kept free of anything but its arguments, as the hook's script is this function's own text.
 */
export function gateDecision(call: unknown, rules: GateRules, hook: { conversationId?: unknown; cwd?: unknown }, lib: GateLib): { decision: "auto_approve" | "allow" | "deny"; reason?: string } {
  const c = (typeof call === "object" && call !== null ? call : {}) as { name?: unknown; args?: unknown };
  const args = (typeof c.args === "object" && c.args !== null ? c.args : {}) as Record<string, unknown>;
  const name = typeof c.name === "string" ? c.name : "";
  if ((name === "call_mcp_tool" && args.ServerName === rules.server) || name.startsWith(`mcp_${rules.server}_`)) return { decision: "auto_approve" };
  // The person's switch: every tool of its own approved, anywhere.
  if (rules.open) return { decision: "auto_approve" };
  const off = rules.own ? "That tool is not on in this turn." : "Only Open Sourcebook's tools are on in this turn.";
  if (name === "read_file" || name === "write_file" || name === "edit_file") {
    const writing = name !== "read_file";
    const named = Object.entries(args).filter(([key, value]) => /^(path|absolutepath|targetfile|filepath|file)$/i.test(key) && typeof value === "string" && value) as [string, string][];
    if (!named.length) return { decision: "deny", reason: "That call names no file." };
    const own = typeof hook.conversationId === "string" && /^[A-Za-z0-9-]{1,80}$/.test(hook.conversationId) ? [lib.join(rules.brain, hook.conversationId, ".system_generated")] : [];
    const open = writing ? rules.write : [...rules.write, ...rules.read, ...own, rules.described];
    const shut = rules.write.map((folder) => lib.join(folder, ".agents"));
    const inside = (path: string, roots: string[]) =>
      roots.some((root) => {
        const r = lib.relative(lib.real(root), path);
        return r === "" || (!r.startsWith("..") && !lib.isAbsolute(r));
      });
    const base = typeof hook.cwd === "string" && hook.cwd ? hook.cwd : (rules.write[0] ?? "/");
    for (const [, given] of named) {
      let plain = given.replace(/^file:\/\//, "");
      if (plain !== given) {
        try {
          plain = decodeURIComponent(plain);
        } catch {}
        // A Windows file URL names its drive after a slash (`file:///C:/…`).
        if (/^\/[A-Za-z]:[\\/]/.test(plain)) plain = plain.slice(1);
      }
      const path = lib.real(lib.resolve(base, plain));
      if (!inside(path, open) || (writing && inside(path, shut))) return { decision: "deny", reason: writing ? (rules.own ? "You write only in this turn's folder." : off) : "That file is outside what this turn may read." };
    }
    return { decision: "auto_approve" };
  }
  if (rules.own && name === "run_command") return args.BypassSandbox ? { decision: "deny", reason: "Commands run only inside the sandbox in this turn." } : { decision: "allow" };
  if (rules.own && (name === "search_web" || name === "update_steps")) return { decision: "auto_approve" };
  return { decision: "deny", reason: off };
}

/**
 * The gate as the script the hook runs: it reads the hook's input on stdin and prints `gateDecision`'s answer, and,
 * for the check turn, writes each answer and its tool's name to `log` too.
 */
export function gateScript(rules: GateRules, log?: string): string {
  const record = log ? `\n  try {\n    appendFileSync(${JSON.stringify(log)}, answer.decision + " " + (call && call.name) + "\\n");\n  } catch {}` : "";
  return `import { appendFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(real(parent), basename(path));
  }
};
const lib = { join, resolve, relative, isAbsolute, real };
const gateDecision = ${gateDecision.toString()};
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  let hook = {};
  try {
    hook = JSON.parse(input) ?? {};
  } catch {}
  const call = hook.toolCall;
  const answer = gateDecision(call, ${JSON.stringify(rules)}, hook, lib);${record}
  process.stdout.write(JSON.stringify(answer));
});
`;
}

/** A folder of one turn's own for the gate's script, in the connector's own folder: outside what its sandbox opens. */
export function gateFolder(stateDir: string): string {
  const gates = join(stateDir, "gates");
  mkdirSync(gates, { recursive: true, mode: 0o700 });
  return mkdtempSync(join(gates, "gate-"));
}

/**
 * A turn on the person's sign-in: Open Sourcebook's MCP server and the gate's hook in the turn's own folder (`.agents/`), the
 * gate's script in `gate`. Nothing is written to the person's `~/.gemini`.
 */
export function writeLoginTurnFiles(spec: TurnSpec, gate: string): void {
  const script = join(gate, "gate.mjs");
  writeFileSync(script, gateScript(gateRules(spec)), { mode: 0o600 });
  const agents = join(spec.cwd, ".agents");
  mkdirSync(agents, { mode: 0o700 });
  writeFileSync(join(agents, "mcp_config.json"), JSON.stringify(antigravityMcp(spec), null, 2), { mode: 0o600 });
  writeFileSync(join(agents, "hooks.json"), JSON.stringify(gateHooks(script), null, 2), { mode: 0o600 });
}

/** Its home folder in the box: one of the turn's own, inside the turn's own temporary folder. */
export const boxHome = (tmp: string) => join(tmp, "agy-home");

/**
 * Its settings in the box: the Gemini API called directly (on the turn's secret as its key, which the connector swaps
 * for the person's), and its own terminal sandbox off, as macOS's sandbox can't be nested; the box is the wall.
 */
export const BOX_SETTINGS = { modelProvider: "gemini", enableTerminalSandbox: false, showTips: false, showFeedbackSurvey: false, notifications: false };

/** Writes its home folder for a boxed turn: its settings and Open Sourcebook's MCP server, nothing else. */
export function writeBoxHome(spec: TurnSpec, home: string): void {
  mkdirSync(join(home, ".gemini", "antigravity-cli"), { recursive: true, mode: 0o700 });
  mkdirSync(join(home, ".gemini", "config"), { recursive: true, mode: 0o700 });
  writeFileSync(join(home, ".gemini", "antigravity-cli", "settings.json"), JSON.stringify(BOX_SETTINGS, null, 2), { mode: 0o600 });
  writeFileSync(join(home, ".gemini", "config", "mcp_config.json"), JSON.stringify(antigravityMcp(spec), null, 2), { mode: 0o600 });
}

/** The box `agy` runs in for a turn with a full workspace: the folder, its program and the tools on its PATH, read only. */
export function antigravityBoxSpec(bin: string, spec: TurnSpec, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): BoxSpec {
  return {
    workspace: spec.cwd,
    home,
    read: [...toolReads(env.PATH, home), ...programReads(bin, env.PATH, home)],
    // Its home for the turn is inside the turn's own temporary folder, opened already.
    write: [],
    // Shut by the home folder's wall already; named again so nothing opened above reaches the person's own settings.
    deny: [join(home, ".gemini")],
    connectorPort: spec.workspace!.connectorPort,
    tmp: spec.workspace!.tmp!,
  };
}

/**
 * The only environment boxed `agy` gets: a few plain settings, its own home and temporary folder, and where its model
 * calls go with the turn's secret as its key. Never the person's key, nor the connector's token.
 */
export function antigravityBoxEnv(spec: TurnSpec, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const tmp = spec.workspace!.tmp!;
  return { ...plainEnv(env), ...tempEnv(tmp), HOME: boxHome(tmp), GEMINI_API_KEY: spec.workspace!.model!.secret, GOOGLE_GEMINI_BASE_URL: spec.workspace!.model!.baseUrl };
}

/** The command that runs `agy` inside the box, for a turn with a full workspace, and the environment it gets. */
export function boxedAntigravity(bin: string, spec: TurnSpec, env: NodeJS.ProcessEnv = process.env, home: string = homedir()): { bin: string; args: string[]; env: NodeJS.ProcessEnv } {
  writeBoxHome(spec, boxHome(spec.workspace!.tmp!));
  return { ...(spec.workspace!.box as Box).wrap(bin, antigravityArgs(spec), antigravityBoxSpec(bin, spec, env, home)), env: antigravityBoxEnv(spec, env) };
}

/** A model's tier from its name: Flash the quickest, Hydrogen and Sonnet good, the rest of Gemini 4 and Opus the best. */
export function antigravityTier(label: string): ModelTier | undefined {
  const name = label.toLowerCase();
  if (/flash/.test(name)) return "fast";
  if (/hydrogen|sonnet/.test(name)) return "balanced";
  if (/neon|carbon|argon|opus|orchestrator|pro\b/.test(name)) return "strong";
  return undefined;
}

/**
 * The models `agy models` lists for this account, a slug and its name on each line, a tab between them (1.5.25) or
 * two spaces and more (docs/cli/headless). Its other lines ("Fetching available models...") hold neither.
 */
export function readAntigravityModels(lines: string[]): AgentModel[] {
  return lines.flatMap((line) => {
    const m = /^([a-z0-9][a-z0-9._-]*)(?:\t+|\s{2,})(\S.*)$/i.exec(line.trim());
    if (!m) return [];
    const tier = antigravityTier(m[2]!);
    return [{ id: m[1]!, label: m[2]!.trim(), ...(tier ? { tier } : {}) }];
  });
}

async function antigravityModels(bin: string): Promise<AgentModel[]> {
  const { lines, code } = await allLines(bin, ["models"], { timeoutMs: 20_000 });
  return code === 0 ? readAntigravityModels(lines) : [];
}

/** Whether it is signed in, from `agy usage --json`; undefined when it can't say. */
export async function antigravitySignedIn(bin: string): Promise<boolean | undefined> {
  const { lines, missing } = await allLines(bin, ["usage", "--json"], { timeoutMs: 15_000 });
  return missing ? undefined : readAntigravitySignedIn(lines.join("\n"));
}

/**
 * What `agy usage --json` printed, read for one thing: signed in when its answer's `status` is `SUCCESS`, signed out
 * when it asks to sign in ("Please sign in to view account usage"), and unsaid otherwise (no network, an older `agy`).
 * The quota it lists is not kept.
 */
export function readAntigravitySignedIn(text: string): boolean | undefined {
  if (/please sign in|not (signed|logged) in|authentication required/i.test(text)) return false;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) return undefined;
  try {
    return (JSON.parse(text.slice(start, end + 1)) as { status?: unknown }).status === "SUCCESS" ? true : undefined;
  } catch {
    return undefined;
  }
}

interface AntigravityFacts {
  model?: string;
  /** The words it has said since its last tool step, or its `result`'s response: its last words when the turn ends. */
  text?: string;
  status?: string;
  error?: string;
  tokensIn?: number;
  inputTokens?: number;
  tokensOut?: number;
  cacheReadTokens?: number;
  /** Its own id for the conversation, from its `init` or `result` event. */
  conversationId?: string;
  /** The tool steps already put in the log, by their index: a step is reported as it starts and again as it ends. */
  toolSteps?: Set<number>;
}

const record = (value: unknown) => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined);

/** One line of `--output-format stream-json`: `init`, `step_update` or `result` events. Lines that are not JSON are ignored. */
export function readAntigravityLine(line: string, seen: AntigravityFacts, onOwnTool?: (what: string) => void): void {
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return;
  }
  if (typeof event.conversation_id === "string" && event.conversation_id) seen.conversationId = event.conversation_id;
  if (event.event === "init") {
    const init = record(event.init);
    if (typeof init?.model === "string") seen.model = init.model;
  }
  if (event.event === "step_update") {
    const step = record(event.step_update);
    if (step?.step_type === "tool") {
      seen.text = undefined;
      // A tool of its own (Open Sourcebook's go through `call_mcp_tool` or are named `mcp_…`): once for each step.
      const name = typeof step.tool_name === "string" ? step.tool_name : undefined;
      const index = typeof step.step_index === "number" ? step.step_index : undefined;
      if (onOwnTool && name && name !== "call_mcp_tool" && !name.startsWith("mcp_") && !(index !== undefined && seen.toolSteps?.has(index))) {
        if (index !== undefined) (seen.toolSteps ??= new Set()).add(index);
        onOwnTool(ownToolLine(name, record(record(step.tool_info)?.parameters) ?? {}));
      }
    }
    if (step?.step_type === "agent_response" && typeof step.text_delta === "string") seen.text = `${seen.text ?? ""}${step.text_delta}`;
  }
  if (event.event === "result") {
    const result = record(event.result);
    if (!result) return;
    if (typeof result.status === "string") seen.status = result.status;
    if (typeof result.conversation_id === "string" && result.conversation_id) seen.conversationId = result.conversation_id;
    if (typeof result.response === "string" && result.response.trim()) seen.text = result.response;
    if (typeof result.error === "string" && result.error.trim()) seen.error = result.error;
    const usage = record(result.usage);
    if (usage) {
      const num = (key: string) => (typeof usage[key] === "number" && Number.isFinite(usage[key] as number) ? (usage[key] as number) : undefined);
      const input = num("input_tokens");
      const cached = num("cache_read_tokens");
      const out = num("output_tokens");
      // Its `input_tokens` is the fresh input only; cache reads are counted apart, so the whole input is both.
      if (input !== undefined) seen.inputTokens = input;
      if (input !== undefined || cached !== undefined) seen.tokensIn = (input ?? 0) + (cached ?? 0);
      if (cached !== undefined) seen.cacheReadTokens = cached;
      if (out !== undefined) seen.tokensOut = out;
    }
  }
}

/** Why a turn failed, from its words: not signed in (`authentication required`), out of quota, or another error. */
export function classifyAntigravity(said: string): Problem {
  if (/authentication required|not (signed|logged) in|unauthenticated|api key not valid|invalid api key|\b401\b/i.test(said)) return "agentSignedOut";
  if (/quota|RESOURCE_EXHAUSTED|rate limit|usage limit|\b429\b/i.test(said)) return "agentLimit";
  return "error";
}
