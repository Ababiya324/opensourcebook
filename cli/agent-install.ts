/**
 * Installing an agent from the setup screen's and Settings' button, after the person said yes to the exact line. The
 * launcher runs the agent's own published install line, as its adapter gives it for this system (`install.command`,
 * or `install.windowsCommand` on Windows), and nothing else: the agent is picked by its id from the connector's
 * registry, and no part of the line ever comes from the request. It runs in a shell (PowerShell on Windows, where the
 * lines are PowerShell's), with the Node running this first on the PATH so an npm line works without an npm of the
 * person's own (cli/voice.ts), and without the launcher's own tokens (the connector's `agentEnv`). What it prints goes
 * to a log. After it ends, the agent is looked for again the way the status check looks; the person then signs in with
 * the agent's own sign-in as before, which Open Sourcebook never holds (cli/signin.ts).
 */
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { UnknownAgent } from "./signin.ts";
import { withOwnNode } from "./voice.ts";

/** The install was asked for without the person's yes to the exact line it runs. */
export class NotConfirmed extends Error {}

/** How long an install may run before it is stopped. */
const WAIT_MS = 20 * 60_000;

export type AgentInstallState = { agent: string; label: string; url?: string; command?: string; found?: boolean } & (
  /** This system has no install line for it, only its install page. */
  | { state: "unsupported" }
  | { state: "idle" }
  | { state: "installing"; since: string }
  | { state: "done" }
  | { state: "failed"; message: string }
);
type Own = { state: "idle" } | { state: "installing"; since: string } | { state: "done" } | { state: "failed"; message: string };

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

  private base(adapter: InstallAdapter): { agent: string; label: string; url?: string; command?: string } {
    const command = lineFor(adapter.install, this.o.platform);
    return { agent: adapter.id, label: adapter.label, ...(adapter.install?.url ? { url: adapter.install.url } : {}), ...(command ? { command } : {}) };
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
    const fail = (message: string) => this.states.set(id, { state: "failed", message });
    void this.run(line, log, source.agentEnv(this.o.env)).then(async (end) => {
      if (end === "timeout") return fail(`Installing ${adapter.label} took too long and was stopped. ${yourself}`);
      if (end !== 0) return fail(`Installing ${adapter.label} did not finish. What it said is in ${log}. ${yourself}`);
      this.states.set(id, { state: "done" });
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
