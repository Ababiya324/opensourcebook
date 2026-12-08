/**
 * Installing an agent from the setup screen's and Settings' button, after the person said yes to the exact line. The
 * launcher runs the agent's own published install line, as its adapter gives it for this system (`install.command`,
 * or `install.windowsCommand` on Windows), and nothing else: the agent is picked by its id from the connector's
 * registry, and no part of the line ever comes from the request. It runs in a shell (PowerShell on Windows, where the
 * lines are PowerShell's), with the Node running this first on the PATH so an npm line works without an npm of the
 * person's own (cli/voice.ts), and without the launcher's own tokens (the connector's `agentEnv`). What it prints goes
 * to a log; when it fails, the log's last lines are given back with a plain reason read from them (`installReason`).
 * After it ends, the agent is looked for again the way the status check looks; the person then signs in with
 * the agent's own sign-in as before, which Open Sourcebook never holds (cli/signin.ts).
 */
import { spawn } from "node:child_process";
import { closeSync, createWriteStream, fstatSync, mkdirSync, openSync, readSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { UnknownAgent } from "./signin.ts";
import { withOwnNode } from "./voice.ts";

/** The install was asked for without the person's yes to the exact line it runs. */
export class NotConfirmed extends Error {}

/** How long an install may run before it is stopped. */
const WAIT_MS = 20 * 60_000;

/** Why an install did not finish, read from how it ended and the last lines it printed (`installReason`). */
export type InstallReason = "offline" | "permission" | "missing-tool" | "timeout" | "other";

/**
 * A failed install: `message` says it in words (what an older web app shows); `reason` and `tool` say it as a code the
 * web app has its own words for; `tail` is the last lines the installer printed, for the person to look at.
 */
type Failed = { state: "failed"; message: string; reason: InstallReason; tool?: string; tail?: string };

/** `system`: the launcher's own system (`process.platform`), so a page seen from a phone still says this computer's steps. */
export type AgentInstallState = { agent: string; label: string; system: NodeJS.Platform; url?: string; command?: string; found?: boolean } & (
  /** This system has no install line for it, only its install page. */
  | { state: "unsupported" }
  | { state: "idle" }
  | { state: "installing"; since: string }
  | { state: "done" }
  | Failed
);
type Own = { state: "idle" } | { state: "installing"; since: string } | { state: "done" } | Failed;

/** How many of the log's last lines, and characters, a failed install gives back. */
export const TAIL_LINES = 12;
export const TAIL_CHARS = 2000;
/** How much of the end of the log is read to find them. */
const TAIL_READ = 64 * 1024;

/** A line as a terminal would show it: without colours and cursor moves, and only what a carriage return left last. */
export function plainLine(line: string): string {
  const clean = line
    .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "")
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b[@-Z\\-_]/g, "");
  const parts = clean.split("\r");
  return (parts.findLast((p) => p.trim() !== "") ?? "").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").trimEnd();
}

/** The last lines of what an install printed, plain, at most `lines` of them and `chars` characters; the line the launcher wrote first is left out. */
export function logTail(text: string, lines = TAIL_LINES, chars = TAIL_CHARS): string[] {
  const all = text.split("\n").map(plainLine);
  if (all[0]?.startsWith("$ ")) all.shift();
  const kept = all.filter((l) => l.trim() !== "").slice(-lines);
  while (kept.length && kept.join("\n").length > chars) {
    if (kept.length === 1) kept[0] = kept[0]!.slice(-chars);
    else kept.shift();
  }
  return kept;
}

/** A program's name as a person can read it: the last part of a path, letters, digits and a few signs, short. */
function programName(said: string | undefined): string | undefined {
  const name = said?.trim().replace(/^['"`‘’]+|['"`‘’:]+$/g, "").split(/[\\/]/).pop();
  return name && /^[A-Za-z0-9][A-Za-z0-9._+-]{0,31}$/.test(name) ? name : undefined;
}

/** Lines that say a program the line needs is not on this computer, each with where the program's name is. */
const NOT_FOUND: RegExp[] = [
  /^(?:\S*\/)?(?:ba|da|z|k|fi)?sh:(?: line \d+:| \d+:)? (\S+): (?:command )?not found$/i,
  /^(?:\S*\/)?zsh: command not found: (\S+)$/i,
  /^(?:\S*\/)?env: '?([^':\s]+)'?: No such file or directory$/i,
  /^'?(\S+?)'? is not recognized as an internal or external command/i,
  /^(?:\S+ : )?The term '([^']+)' is not recognized as (?:the )?name of a cmdlet/i,
];
/** Lines that say the network or the host could not be reached. */
const OFFLINE = /could not resolve host|getaddrinfo (?:enotfound|eai_again)|\benotfound\b|\beconnrefused\b|\beconnreset\b|\betimedout\b|\benetunreach\b|network is unreachable|failed to connect to|temporary failure in name resolution|name or service not known|no such host is known|unable to connect to the remote server|the remote name could not be resolved|npm err! network|\bcurl: \((?:6|7|28)\)/i;
/** Lines that say something could not be written for lack of permission: the error itself, not any line with the word in it. */
const PERMISSION = /\beacces\b|\beperm\b|permission denied|operation not permitted|access to the path .+ is denied|access is denied|are you root\?|requires? (?:elevated|administrator) (?:privileges|rights)/i;

/**
 * Why an install did not finish, from how it ended and the last lines it printed: the last line that says a known
 * cause decides it (the cause is usually what is printed last). A warning, or a line that only mentions permissions,
 * the network or a program without saying it failed, decides nothing, and when nothing is sure the answer is `other`.
 */
export function installReason(end: number | null | "timeout", tail: readonly string[]): { reason: InstallReason; tool?: string } {
  if (end === "timeout") return { reason: "timeout" };
  for (const line of [...tail].reverse()) {
    const text = line.trim();
    // A warning is not why it stopped.
    if (/^(?:npm )?warn(?:ing)?\b/i.test(text)) continue;
    for (const pattern of NOT_FOUND) {
      const found = pattern.exec(text);
      if (found) {
        const tool = programName(found[1]);
        return { reason: "missing-tool", ...(tool ? { tool } : {}) };
      }
    }
    if (OFFLINE.test(text)) return { reason: "offline" };
    if (PERMISSION.test(text)) return { reason: "permission" };
  }
  // The shell's own exit for a program it could not find.
  if (end === 127) return { reason: "missing-tool" };
  return { reason: "other" };
}

/** The end of the file at `path`, as text; empty when it cannot be read. */
export function readEnd(path: string, bytes = TAIL_READ): string {
  try {
    const fd = openSync(path, "r");
    try {
      const size = fstatSync(fd).size;
      const length = Math.min(size, bytes);
      const buffer = Buffer.alloc(length);
      readSync(fd, buffer, 0, length, size - length);
      const text = buffer.toString("utf8");
      // Read from the middle: the first line is only part of one.
      return length < size ? text.slice(text.indexOf("\n") + 1) : text;
    } finally {
      closeSync(fd);
    }
  } catch {
    return "";
  }
}

/** What this needs of an agent's adapter (services/agent-connector/src/agents/types.ts). */
export interface InstallAdapter {
  id: string;
  label: string;
  install?: { command?: string; windowsCommand?: string; url: string };
  info(): Promise<{ installed: boolean }>;
}
export interface InstallSource {
  adapter(id: string): InstallAdapter | undefined;
  /** The environment an agent's program gets: this one without the launcher's own settings. */
  agentEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
}

/** The connector's own registry, read from this copy of Open Sourcebook, so an agent's install line is written only in its own file. */
export async function connectorInstalls(root: string, env: NodeJS.ProcessEnv): Promise<InstallSource> {
  const dir = join(root, "services", "agent-connector", "src", "agents");
  const registry = (await import(pathToFileURL(join(dir, "registry.ts")).href)) as {
    agentBins(env: NodeJS.ProcessEnv): Record<string, string | undefined>;
    createDefaultAgents(bins: Record<string, string | undefined>): { get(id: string): InstallAdapter | undefined };
  };
  const process = (await import(pathToFileURL(join(dir, "process.ts")).href)) as { agentEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv };
  // Made again at each ask, so an agent installed a moment ago is looked for again (./locate.ts).
  return { adapter: (id) => registry.createDefaultAgents(registry.agentBins(env)).get(id), agentEnv: process.agentEnv };
}

/** The install line for `platform`: the Windows line on Windows, the usual one elsewhere; none when that system has none. */
export function lineFor(install: InstallAdapter["install"], platform: NodeJS.Platform): string | undefined {
  return platform === "win32" ? install?.windowsCommand : install?.command;
}

/** The shell a line runs in: PowerShell on Windows (its lines are PowerShell's), sh elsewhere. */
export function shellFor(line: string, platform: NodeJS.Platform): { bin: string; args: string[] } {
  return platform === "win32"
    ? { bin: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", line] }
    : { bin: "/bin/sh", args: ["-c", line] };
}

/** Stops a process and everything it started: the whole group on Unix, the tree with taskkill on Windows. */
export function stopTree(pid: number | undefined, windows: boolean, fallback: () => void): void {
  if (pid === undefined) return fallback();
  if (windows) {
    const kill = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    kill.once("error", fallback);
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    fallback();
  }
}

export class AgentInstalls {
  private readonly states = new Map<string, Own>();
  private readonly o: { root: string; home: string; env: NodeJS.ProcessEnv; platform: NodeJS.Platform; waitMs: number; source: () => Promise<InstallSource>; shell: typeof shellFor };

  constructor(options: { root: string; home: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; waitMs?: number; source?: () => Promise<InstallSource>; shell?: typeof shellFor }) {
    const env = options.env ?? process.env;
    this.o = {
      root: options.root,
      home: options.home,
      env,
      platform: options.platform ?? process.platform,
      waitMs: options.waitMs ?? WAIT_MS,
      source: options.source ?? (() => connectorInstalls(options.root, env)),
      shell: options.shell ?? shellFor,
    };
  }

  private async adapter(id: string): Promise<{ adapter: InstallAdapter; source: InstallSource }> {
    const source = await this.o.source();
    const adapter = source.adapter(id);
    if (!adapter) throw new UnknownAgent(`"${id}" is not an agent Open Sourcebook knows.`);
    return { adapter, source };
  }

  private base(adapter: InstallAdapter): { agent: string; label: string; system: NodeJS.Platform; url?: string; command?: string } {
    const command = lineFor(adapter.install, this.o.platform);
    return { agent: adapter.id, label: adapter.label, system: this.o.platform, ...(adapter.install?.url ? { url: adapter.install.url } : {}), ...(command ? { command } : {}) };
  }

  /** Where it stands; unless it is installing, whether the agent is found now, looked for again each time (Check again). */
  async state(id: string): Promise<AgentInstallState> {
    const { adapter } = await this.adapter(id);
    const base = this.base(adapter);
    const own = this.states.get(id) ?? { state: "idle" };
    if (own.state === "installing") return { ...base, ...own };
    const found = await adapter.info().then((i) => i.installed, () => false);
    if (!base.command) return { ...base, found, state: "unsupported" };
    return { ...base, found, ...own };
  }

  /**
   * Runs the agent's own install line unless it is running already; answers with where it stands. `yes` is the line the
   * person said yes to: it must be this system's line exactly, or nothing runs (NotConfirmed), so a request alone,
   * or a yes to a line that has changed since, installs nothing.
   */
  async start(id: string, yes?: string): Promise<AgentInstallState> {
    const { adapter, source } = await this.adapter(id);
    const base = this.base(adapter);
    const line = base.command;
    if (!line) return { ...base, state: "unsupported" };
    if (yes !== line) throw new NotConfirmed(`Installing ${adapter.label} needs a yes to the exact line it runs: ${line}`);
    const now = this.states.get(id);
    if (now?.state === "installing") return { ...base, ...now };
    const started: Own = { state: "installing", since: new Date().toISOString() };
    this.states.set(id, started);
    const log = join(this.o.home, "logs", `agent-${id}-install.log`);
    const yourself = `You can run this yourself in a terminal: ${line}`;
    void this.run(line, log, source.agentEnv(this.o.env)).then(async (end) => {
      if (end === 0) return void this.states.set(id, { state: "done" });
      const tail = logTail(readEnd(log));
      const message =
        end === "timeout" ? `Installing ${adapter.label} took too long and was stopped. ${yourself}` : `Installing ${adapter.label} did not finish. What it said is in ${log}. ${yourself}`;
      this.states.set(id, { state: "failed", message, ...installReason(end, tail), ...(tail.length ? { tail: tail.join("\n") } : {}) });
    });
    return { ...base, ...started };
  }

  /** Runs `line` in the shell, its output to `log`; resolves with its exit code, or "timeout". */
  private run(line: string, log: string, env: NodeJS.ProcessEnv): Promise<number | null | "timeout"> {
    mkdirSync(dirname(log), { recursive: true });
    const out = createWriteStream(log, { flags: "w" });
    out.on("error", () => undefined);
    out.write(`$ ${line}\n`);
    const shell = this.o.shell(line, this.o.platform);
    return new Promise((resolve) => {
      let timedOut = false;
      // Its own process group on Unix, so a stop reaches everything the line started, not only the shell.
      const windows = process.platform === "win32";
      const child = spawn(shell.bin, shell.args, { env: withOwnNode(env), stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: !windows });
      child.stdout.on("data", (chunk: Buffer) => out.write(chunk));
      child.stderr.on("data", (chunk: Buffer) => out.write(chunk));
      const timer = setTimeout(() => {
        timedOut = true;
        stopTree(child.pid, windows, () => child.kill("SIGKILL"));
      }, this.o.waitMs);
      timer.unref();
      // Answered once, after the log is written out, whether the shell could not start or ended.
      let ended = false;
      const end = (result: number | null | "timeout", last = "") => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        out.end(last, () => resolve(result));
      };
      child.once("error", (error) => end(null, `\n${error.message}\n`));
      child.once("close", (code) => end(timedOut ? "timeout" : code));
    });
  }
}
