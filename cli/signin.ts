/**
 * Signing in to an agent from the setup screen's button. The launcher starts the agent's own sign-in program, the
 * unmodified CLI as its adapter says (`signInCommand`), which opens the person's browser and ends by itself once they
 * have signed in there. Open Sourcebook never reads, stores or passes on the login (decision 68). All it keeps is whether
 * the program ended well, whether the agent then says it is signed in (asked the way the status check asks), and the
 * address the program printed for the browser, so a person whose browser did not open can open it by hand. What the
 * program says is never kept, and it runs without the launcher's own tokens (the connector's `agentEnv`).
 */
import type { ChildProcess } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** How long the browser is waited for. */
const WAIT_MS = 10 * 60_000;

export type SignInState = { agent: string } & (
  | { state: "idle" }
  /** This agent's sign-in needs a terminal (it asks something there), so it has no button. */
  | { state: "unsupported" }
  | { state: "waiting"; since: string; url?: string }
  | { state: "done" }
  | { state: "failed"; message: string }
);
type Own = SignInState extends infer S ? (S extends { state: string } ? Omit<S, "agent"> : never) : never;

/** What this needs of an agent's adapter (services/agent-connector/src/agents/types.ts). */
export interface SignInAdapter {
  id: string;
  label: string;
  signIn?: string;
  signInCommand?: () => { bin: string; args: string[] };
  info(): Promise<{ installed: boolean; signedIn?: boolean; apiKey?: boolean; unavailable?: string }>;
}
/** The connector's way of running a program, with the environment it gives an agent. */
export interface SignInRunner {
  run(bin: string, args: string[], options: { env?: NodeJS.ProcessEnv; onLine?: (line: string) => void }): { child: ChildProcess; exited: Promise<{ code: number | null; stderr: string; missing: boolean }> };
  stop(child: ChildProcess): void;
  agentEnv(env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
}
export interface SignInSource {
  adapter(id: string): SignInAdapter | undefined;
  runner: SignInRunner;
}

/** The connector's own registry and runner, read from this copy of Open Sourcebook, so nothing about an agent is written twice. */
export async function connectorSource(root: string, env: NodeJS.ProcessEnv): Promise<SignInSource> {
  const dir = join(root, "services", "agent-connector", "src", "agents");
  const registry = (await import(pathToFileURL(join(dir, "registry.ts")).href)) as {
    agentBins(env: NodeJS.ProcessEnv): Record<string, string | undefined>;
    createDefaultAgents(bins: Record<string, string | undefined>): { get(id: string): SignInAdapter | undefined };
  };
  const runner = (await import(pathToFileURL(join(dir, "process.ts")).href)) as SignInRunner;
  const agents = registry.createDefaultAgents(registry.agentBins(env));
  return { adapter: (id) => agents.get(id), runner };
}

/** The first https address in a line the program printed, if it is one a browser can open. */
export function addressIn(line: string): string | undefined {
  const found = /https:\/\/[^\s"'<>)\]]+/.exec(line)?.[0];
  if (!found || found.length > 2000) return undefined;
  try {
    return new URL(found).protocol === "https:" ? found : undefined;
  } catch {
    return undefined;
  }
}

export class UnknownAgent extends Error {}

/** The sign-ins the launcher runs for the setup screen, one per agent at a time. */
export class AgentSignIns {
  private readonly states = new Map<string, Own>();
  private readonly o: { root: string; env: NodeJS.ProcessEnv; waitMs: number; source: () => Promise<SignInSource> };

  constructor(options: { root: string; env?: NodeJS.ProcessEnv; waitMs?: number; source?: () => Promise<SignInSource> }) {
    const env = options.env ?? process.env;
    this.o = { root: options.root, env, waitMs: options.waitMs ?? WAIT_MS, source: options.source ?? (() => connectorSource(options.root, env)) };
  }

  private async adapter(id: string): Promise<{ adapter: SignInAdapter; source: SignInSource }> {
    const source = await this.o.source();
    const adapter = source.adapter(id);
    if (!adapter) throw new UnknownAgent(`"${id}" is not an agent Open Sourcebook knows.`);
    return { adapter, source };
  }

  async state(id: string): Promise<SignInState> {
    const { adapter } = await this.adapter(id);
    if (!adapter.signInCommand) return { agent: id, state: "unsupported" };
    return { agent: id, ...(this.states.get(id) ?? { state: "idle" }) } as SignInState;
  }

  /** Starts the agent's own sign-in unless one is waiting already; answers with where it stands. */
  async start(id: string): Promise<SignInState> {
    const { adapter, source } = await this.adapter(id);
    if (!adapter.signInCommand) return { agent: id, state: "unsupported" };
    const now = this.states.get(id);
    if (now?.state === "waiting") return { agent: id, ...now } as SignInState;
    const fail = (message: string): SignInState => {
      this.states.set(id, { state: "failed", message });
      return { agent: id, state: "failed", message };
    };
    const info = await adapter.info();
    if (!info.installed) return fail(`${adapter.label} isn't installed on this computer yet.`);
    const terminal = adapter.signIn ? ` You can run \`${adapter.signIn}\` in a terminal instead.` : "";
    const command = adapter.signInCommand();
    const waiting: Own = { state: "waiting", since: new Date().toISOString() };
    this.states.set(id, waiting);
    const { child, exited } = source.runner.run(command.bin, command.args, {
      env: source.runner.agentEnv(this.o.env),
      onLine: (line) => {
        const url = addressIn(line);
        const current = this.states.get(id);
        if (url && current?.state === "waiting" && !current.url) this.states.set(id, { ...current, url });
      },
    });
    const timer = setTimeout(() => {
      source.runner.stop(child);
      this.states.set(id, { state: "failed", message: `The sign-in was not finished in time.${terminal}` });
    }, this.o.waitMs);
    timer.unref();
    void exited.then(async (end) => {
      clearTimeout(timer);
      if (this.states.get(id)?.state === "failed") return;
      if (end.missing) return void fail(`${adapter.label}'s program was not found, so it could not be started.${terminal}`);
      if (end.code !== 0) return void fail(`The sign-in did not finish.${terminal}`);
      const after = await adapter.info().catch(() => undefined);
      if (after && after.signedIn === false && !after.apiKey) return void fail(`The sign-in finished, but ${adapter.label} still says it is not signed in.${terminal}`);
      this.states.set(id, { state: "done" });
    });
    return { agent: id, ...waiting } as SignInState;
  }
}
